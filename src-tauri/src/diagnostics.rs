use crate::backend::{backend_when_ready, BackendSlot};
use serde::Serialize;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    path::PathBuf,
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

const LIMIT: u64 = 1024 * 1024;
const FILES: [&str; 3] = ["xd-resolve.log", "xd-resolve.1.log", "xd-resolve.2.log"];

fn timestamp() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .expect("valid UTC timestamp")
}

pub(crate) struct Logs {
    dir: PathBuf,
    lock: Mutex<()>,
}

impl Logs {
    pub(crate) fn new(dir: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&dir)?;
        Ok(Self {
            dir,
            lock: Mutex::new(()),
        })
    }

    fn append(&self, message: &str) -> io::Result<()> {
        let line: String = message
            .chars()
            .take(2048)
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        let line = format!("{} {line}\n", timestamp());
        let active = self.dir.join(FILES[0]);
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        if fs::metadata(&active).is_ok_and(|m| m.len() + line.len() as u64 > LIMIT) {
            for pair in FILES.windows(2).rev() {
                match fs::rename(self.dir.join(pair[0]), self.dir.join(pair[1])) {
                    Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                    result => result?,
                }
            }
        }
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(active)?
            .write_all(line.as_bytes())
    }

    fn recent(&self) -> io::Result<String> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut lines = Vec::new();
        for name in FILES {
            let mut file = match File::open(self.dir.join(name)) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                other => other?,
            };
            let start = file.metadata()?.len().saturating_sub(16 * 1024);
            file.seek(SeekFrom::Start(start))?;
            let mut bytes = Vec::new();
            file.take(16 * 1024).read_to_end(&mut bytes)?;
            let text = String::from_utf8_lossy(&bytes);
            let complete = if start > 0 {
                text.split_once('\n').map_or("", |(_, tail)| tail)
            } else {
                &text
            };
            lines.extend(
                complete
                    .lines()
                    .rev()
                    .take(40 - lines.len())
                    .map(str::to_owned),
            );
            if lines.len() == 40 {
                break;
            }
        }
        lines.reverse();
        Ok(lines.join("\n"))
    }
}

pub(crate) fn record(app: &AppHandle, message: &str) {
    if let Some(logs) = app.try_state::<Logs>() {
        if let Err(error) = logs.append(message) {
            eprintln!("无法写入日志：{error}");
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsReport {
    generated_at: String,
    app_version: String,
    log_dir: String,
    summary_text: String,
}

#[tauri::command]
pub(crate) async fn export_diagnostics(app: AppHandle) -> Result<DiagnosticsReport, String> {
    tauri::async_runtime::spawn_blocking(move || build_report(&app))
        .await
        .map_err(|e| e.to_string())?
}

fn build_report(app: &AppHandle) -> Result<DiagnosticsReport, String> {
    let logs = app.try_state::<Logs>().ok_or("日志目录尚未就绪")?;
    let generated_at = timestamp();
    let app_version = app.package_info().version.to_string();
    let os = windows_version::OsVersion::current();
    let screens = match app.available_monitors() {
        Ok(monitors) => monitors
            .iter()
            .enumerate()
            .map(|(i, m)| {
                format!(
                    "显示器 {}：{}×{}，缩放 {:.0}%，DPI {:.0}",
                    i + 1,
                    m.size().width,
                    m.size().height,
                    m.scale_factor() * 100.0,
                    m.scale_factor() * 96.0
                )
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Err(error) => format!("显示器信息不可用：{error}"),
    };
    let snapshot = backend_when_ready(&app.state::<BackendSlot>()).and_then(|backend| backend.call(|engine| {
            let state = engine.runtime_state();
            let profile = engine.profile();
            let startup = profile.startup.unwrap_or_default();
            format!("Resolve 前台={}，UIPI 不匹配={}，手柄已连接={}，模式={:?}\n布局={} ({})，配置 v{}，槽位页数={}，登录自启={}，静默启动={}",
                state.is_resolve_focused, state.uipi_mismatch, state.controller_connected, state.mode,
                state.active_layout_name, state.active_layout_id, profile.version, profile.pages.len(),
                startup.launch_on_boot, startup.start_minimized_to_tray)
        })).unwrap_or_else(|error| format!("映射引擎不可用：{error}"));
    let recent = logs
        .recent()
        .unwrap_or_else(|e| format!("读取日志失败：{e}"));
    let summary_text = format!("XD Resolve {app_version} · {generated_at}\nWindows {}.{} build {} ({})\n{screens}\n{snapshot}\n\n最近日志\n{recent}",
            os.major, os.minor, os.build, std::env::consts::ARCH);
    Ok(DiagnosticsReport {
        generated_at,
        app_version,
        log_dir: logs.dir.display().to_string(),
        summary_text,
    })
}

#[tauri::command]
pub(crate) fn open_logs_dir(app: AppHandle) -> Result<(), String> {
    let logs = app.try_state::<Logs>().ok_or("日志目录尚未就绪")?;
    fs::create_dir_all(&logs.dir).map_err(|e| e.to_string())?;
    let dir = HSTRING::from(logs.dir.as_os_str());
    let status = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &dir,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    }
    .0 as isize;
    if status <= 32 {
        return Err(format!("打开日志目录失败（ShellExecuteW {status}）"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotation_keeps_three_files_and_reads_recent_lines_in_order() {
        let dir = std::env::temp_dir().join(format!("xd-log-test-{}", std::process::id()));
        let logs = Logs::new(dir.clone()).unwrap();
        for i in 0..4 {
            logs.append(&format!("marker{i}")).unwrap();
            if i < 3 {
                let mut file = OpenOptions::new()
                    .write(true)
                    .open(dir.join(FILES[0]))
                    .unwrap();
                file.set_len(LIMIT - 12).unwrap();
                file.seek(SeekFrom::End(0)).unwrap();
                writeln!(file, "\nend{i}").unwrap();
            }
        }
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);
        let tail = logs.recent().unwrap();
        assert!(tail.starts_with("end1\nend2\n"));
        assert!(tail.ends_with("marker3"));
        for name in FILES {
            fs::remove_file(dir.join(name)).unwrap();
        }
        fs::remove_dir(dir).unwrap();
    }
}
