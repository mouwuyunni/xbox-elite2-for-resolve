use crate::{backend::BackendSlot, external_url::repository_url, release_session};
use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tauri::{
    async_runtime::{channel, Mutex},
    AppHandle, Emitter, Manager, State,
};
use tauri_plugin_updater::{Update, UpdaterExt};

pub(crate) struct Candidate {
    update: Update,
    public_key: PublicKey,
    verified_size: Arc<AtomicU64>,
}
pub(crate) type PendingUpdate = Mutex<Option<Candidate>>;

fn decode_text(encoded: &str) -> Option<String> {
    String::from_utf8(BASE64_STANDARD.decode(encoded.trim()).ok()?).ok()
}

fn can_auto_install(
    latest: &str,
    version: &str,
    url: &str,
    key: &PublicKey,
    signature: &str,
) -> bool {
    latest.strip_prefix('v') == Some(version)
        && repository_url(url).is_some_and(|url| url.path().to_ascii_lowercase().ends_with(".exe"))
        && decode_text(signature)
            .and_then(|text| Signature::decode(&text).ok())
            .is_some_and(|signature| key.verify_stream(&signature).is_ok())
}

pub(crate) async fn signed_candidate(app: &AppHandle, latest: &str) -> Option<Candidate> {
    let config = app.config().plugins.0.get("updater")?;
    let key = PublicKey::decode(&decode_text(config.get("pubkey")?.as_str()?)?).ok()?;
    let verified_size = Arc::new(AtomicU64::new(0));
    let size = Arc::clone(&verified_size);
    let owner = app.clone();
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(8))
        .on_before_exit(move || {
            // install() runs on the Windows mutex owner's thread. This hook runs
            // after verification and extraction, immediately before ShellExecuteW.
            release_session(&owner);
            let bytes = size.load(Ordering::Relaxed);
            report(&owner, "restarting", bytes, Some(bytes), None);
            owner.cleanup_before_exit();
        })
        .build()
        .ok()?;
    let update = updater.check().await.ok()??;
    can_auto_install(
        latest,
        &update.version,
        update.download_url.as_str(),
        &key,
        &update.signature,
    )
    .then_some(Candidate {
        update,
        public_key: key,
        verified_size,
    })
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress<'a> {
    stage: &'a str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<&'a str>,
}

fn report(
    app: &AppHandle,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    message: Option<&str>,
) {
    if stage != "downloading" || downloaded_bytes == 0 {
        crate::diagnostics::record(
            app,
            &format!(
                "更新 {stage} {downloaded_bytes} bytes {}",
                message.unwrap_or_default()
            ),
        );
    }
    let _ = app.emit_to(
        "main",
        "update_progress",
        UpdateProgress {
            stage,
            downloaded_bytes,
            total_bytes,
            message,
        },
    );
}

const PACKAGE_LIMIT: usize = 256 * 1024 * 1024;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(60);

struct DownloadProgress {
    downloaded: u64,
    total: Option<u64>,
    reported: u64,
    last_report: Instant,
}

impl DownloadProgress {
    fn new() -> Self {
        Self {
            downloaded: 0,
            total: None,
            reported: 0,
            last_report: Instant::now(),
        }
    }

    fn should_report(&mut self, now: Instant, eof: bool) -> bool {
        if self.downloaded == self.reported {
            return false;
        }
        if eof
            || Some(self.downloaded) == self.total
            || now.duration_since(self.last_report) >= PROGRESS_INTERVAL
        {
            self.reported = self.downloaded;
            self.last_report = now;
            return true;
        }
        false
    }
}

async fn read_package(
    response: reqwest::Response,
    limit: usize,
    state: &mut DownloadProgress,
    mut progress: impl FnMut(u64, Option<u64>),
) -> Result<Vec<u8>, String> {
    let mut response = response.error_for_status().map_err(|e| e.to_string())?;
    let total = response.content_length();
    state.total = total;
    if total.is_some_and(|n| n > limit as u64) {
        return Err("更新包超过大小限制".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if chunk.len() > limit - bytes.len() {
            return Err("更新包超过大小限制".into());
        }
        bytes
            .try_reserve(chunk.len())
            .map_err(|_| "无法分配更新包缓冲区")?;
        bytes.extend_from_slice(&chunk);
        state.downloaded = bytes.len() as u64;
        if state.should_report(Instant::now(), false) {
            progress(state.downloaded, total);
        }
    }
    // Chunked responses may have no Content-Length. Flush the final bytes once.
    if state.should_report(Instant::now(), true) {
        progress(state.downloaded, total);
    }
    Ok(bytes)
}

fn verify_package(key: &PublicKey, encoded: &str, bytes: &[u8]) -> Result<(), String> {
    let signature = Signature::decode(&decode_text(encoded).ok_or("签名编码无效")?)
        .map_err(|e| e.to_string())?;
    let mut verifier = key.verify_stream(&signature).map_err(|e| e.to_string())?;
    verifier.update(bytes);
    verifier
        .finalize()
        .map_err(|e| format!("更新包签名验证失败：{e}"))
}

#[tauri::command]
pub(crate) async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    // A duplicate request must not interrupt the active download's event stream.
    let pending = pending.try_lock().map_err(|_| "更新操作正在进行中")?;
    let mut progress = DownloadProgress::new();
    let result: Result<(), String> = async {
        if app
            .state::<crate::SessionSlot>()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_none()
        {
            return Err("当前实例已经交出输出权，请重新启动后检查更新".into());
        }
        let candidate = pending
            .as_ref()
            .ok_or("请先检查更新并确认有可安装的签名包")?;
        report(&app, "downloading", 0, None, None);
        let client = reqwest::Client::builder()
            .https_only(true)
            .user_agent(concat!("XD-Resolve/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(600))
            .build()
            .map_err(|e| e.to_string())?;
        let response = client
            .get(candidate.update.download_url.clone())
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let bytes = read_package(response, PACKAGE_LIMIT, &mut progress, |size, length| {
            report(&app, "downloading", size, length, None);
        })
        .await?;
        verify_package(&candidate.public_key, &candidate.update.signature, &bytes)?;
        candidate
            .verified_size
            .store(progress.downloaded, Ordering::Relaxed);
        report(
            &app,
            "installing",
            progress.downloaded,
            progress.total,
            None,
        );
        let update = candidate.update.clone();
        let (sender, mut receiver) = channel(1);
        let owner = app.clone();
        app.run_on_main_thread(move || {
            let result = (|| {
                let slot = owner.state::<BackendSlot>();
                let backend = slot
                    .get()
                    .ok_or("映射引擎尚未就绪")?
                    .as_ref()
                    .map_err(Clone::clone)?;
                backend.stop(&owner)?;
                update.install(bytes).map_err(|e| {
                    format!("安装失败：{e}。映射已停止，可重试安装或从托盘退出后重启。")
                })
            })();
            let _ = sender.try_send(result);
        })
        .map_err(|e| e.to_string())?;
        receiver.recv().await.ok_or("安装线程已退出")?
    }
    .await;
    if let Err(mut error) = result {
        if app
            .state::<crate::SessionSlot>()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_none()
        {
            error.push_str("。安装器未启动，映射已停止。请关闭主窗口并重新打开 XD Resolve。");
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
        }
        report(
            &app,
            "error",
            progress.downloaded,
            progress.total,
            Some(&error),
        );
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_progress_throttles_bursts_and_flushes_once() {
        for total in [Some(1002), None] {
            let mut progress = DownloadProgress::new();
            progress.total = total;
            let start = progress.last_report;
            for size in 1..=1000 {
                progress.downloaded = size;
                assert!(!progress.should_report(start + Duration::from_millis(59), false));
            }
            progress.downloaded += 1;
            assert!(progress.should_report(start + Duration::from_millis(60), false));
            progress.downloaded += 1;
            let end = start + Duration::from_millis(61);
            assert_eq!(progress.should_report(end, false), total.is_some());
            assert_eq!(progress.should_report(end, true), total.is_none());
            assert!(!progress.should_report(end, true));
        }
    }

    #[test]
    fn download_bounds_unknown_length_and_fails_on_stalled_body() {
        use std::{
            io::{BufRead, BufReader, Write},
            net::TcpListener,
        };
        fn fetch(headers: &str, body: &[u8], stall: bool) -> Result<Vec<u8>, String> {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            std::thread::scope(|threads| {
                threads.spawn(move || {
                    let (mut socket, _) = listener.accept().unwrap();
                    let mut reader = BufReader::new(&socket);
                    let mut line = String::new();
                    loop {
                        line.clear();
                        if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                            break;
                        }
                    }
                    write!(
                        socket,
                        "HTTP/1.1 200 OK\r\nConnection: close\r\n{headers}\r\n"
                    )
                    .unwrap();
                    socket.write_all(body).unwrap();
                    if stall {
                        std::thread::sleep(Duration::from_millis(300));
                    }
                });
                tauri::async_runtime::block_on(async {
                    let client = reqwest::Client::builder()
                        .no_proxy()
                        .read_timeout(Duration::from_millis(120))
                        .timeout(Duration::from_secs(2))
                        .build()
                        .unwrap();
                    let response = client
                        .get(format!("http://{addr}/"))
                        .send()
                        .await
                        .map_err(|e| e.to_string())?;
                    let mut progress = DownloadProgress::new();
                    let mut events = vec![];
                    let result = read_package(response, 4, &mut progress, |n, total| {
                        events.push((n, total))
                    })
                    .await;
                    if result.is_ok() {
                        assert_eq!(events.last(), Some(&(4, progress.total)));
                    } else if stall {
                        assert_eq!((progress.downloaded, progress.total), (1, Some(4)));
                    }
                    result
                })
            })
        }
        assert_eq!(fetch("", b"test", false).unwrap(), b"test");
        assert_eq!(
            fetch("Content-Length: 4\r\n", b"test", false).unwrap(),
            b"test"
        );
        assert!(fetch("", b"extra", false).unwrap_err().contains("大小"));
        assert!(fetch("Content-Length: 5\r\n", b"extra", false)
            .unwrap_err()
            .contains("大小"));
        assert!(fetch("Content-Length: 4\r\n", b"a", true).is_err());
    }

    #[test]
    fn auto_install_requires_the_displayed_version_and_matching_signer() {
        // Public test vector from tauri-plugin-updater, for the payload "test".
        let key =
            PublicKey::from_base64("RWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe")
                .unwrap();
        let other =
            PublicKey::from_base64("RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3")
                .unwrap();
        let signature = BASE64_STANDARD.encode(concat!(
            "untrusted comment: signature from tauri secret key\n",
            "RUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\n",
            "trusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\n",
            "DDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA=="));
        let url = "https://github.com/mouwuyunni/xbox-elite2-for-resolve/releases/download/v2.0.0/app-setup.exe";
        verify_package(&key, &signature, b"test").unwrap();
        assert!(verify_package(&key, &signature, b"changed").is_err());
        assert!(can_auto_install("v2.0.0", "2.0.0", url, &key, &signature));
        assert!(!can_auto_install("v2.0.1", "2.0.0", url, &key, &signature));
        assert!(!can_auto_install(
            "v2.0.0", "2.0.0", url, &other, &signature
        ));
        assert!(!can_auto_install("v2.0.0", "2.0.0", url, &key, ""));
    }
}
