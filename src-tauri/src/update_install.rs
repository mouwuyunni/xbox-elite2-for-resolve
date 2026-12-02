use crate::{backend::BackendSlot, external_url::repository_url, release_session};
use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};
use tauri::{
    async_runtime::{channel, Mutex},
    AppHandle, Emitter, Manager, State,
};
use tauri_plugin_updater::{Update, UpdaterExt};

pub(crate) struct Candidate {
    update: Update,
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
            if let Some(Ok(backend)) = owner.state::<BackendSlot>().get() {
                backend.stop(&owner);
            }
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

#[tauri::command]
pub(crate) async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    // A duplicate request must not interrupt the active download's event stream.
    let pending = pending.try_lock().map_err(|_| "更新操作正在进行中")?;
    let mut downloaded = 0;
    let mut total = None;
    let result: Result<(), String> = async {
        let candidate = pending
            .as_ref()
            .ok_or("请先检查更新并确认有可安装的签名包")?;
        report(&app, "downloading", 0, None, None);
        let bytes = candidate
            .update
            .download(
                |chunk, length| {
                    downloaded += chunk as u64;
                    total = length;
                    report(&app, "downloading", downloaded, total, None);
                },
                || {},
            )
            .await
            .map_err(|e| e.to_string())?;
        candidate.verified_size.store(downloaded, Ordering::Relaxed);
        report(&app, "installing", downloaded, total, None);
        let update = candidate.update.clone();
        let (sender, mut receiver) = channel(1);
        app.run_on_main_thread(move || {
            let _ = sender.try_send(update.install(bytes).map_err(|e| e.to_string()));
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
        report(&app, "error", downloaded, total, Some(&error));
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(can_auto_install("v2.0.0", "2.0.0", url, &key, &signature));
        assert!(!can_auto_install("v2.0.1", "2.0.0", url, &key, &signature));
        assert!(!can_auto_install(
            "v2.0.0", "2.0.0", url, &other, &signature
        ));
        assert!(!can_auto_install("v2.0.0", "2.0.0", url, &key, ""));
    }
}
