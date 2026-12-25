use std::sync::Arc;
use tauri::{AppHandle, State};

use crate::{
    backend::{backend_when_ready, Backend, BackendSlot},
    instance::launch_successor,
    state::{
        profile::{default_profile, AppProfile},
        runtime::RuntimeState,
    },
};

type BackendState<'a> = State<'a, BackendSlot>;

async fn with_backend<T: Send + 'static>(
    backend: BackendState<'_>,
    job: impl FnOnce(&Backend) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let slot = Arc::clone(&backend);
    tauri::async_runtime::spawn_blocking(move || job(backend_when_ready(&slot)?))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn get_runtime_state(backend: BackendState<'_>) -> Result<RuntimeState, String> {
    with_backend(backend, |backend| {
        backend.call(|engine| engine.runtime_state())
    })
    .await
}

#[tauri::command]
pub(crate) async fn get_profile(backend: BackendState<'_>) -> Result<AppProfile, String> {
    with_backend(backend, |backend| backend.call(|engine| engine.profile())).await
}

#[tauri::command]
pub(crate) async fn save_profile(
    backend: BackendState<'_>,
    profile: AppProfile,
) -> Result<(), String> {
    with_backend(backend, move |backend| backend.save_profile(profile)).await
}

#[tauri::command]
pub(crate) async fn reset_default_profile(backend: BackendState<'_>) -> Result<AppProfile, String> {
    with_backend(backend, |backend| {
        let profile = default_profile();
        backend.save_profile(profile.clone())?;
        Ok(profile)
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_suspended(
    backend: BackendState<'_>,
    suspended: bool,
) -> Result<(), String> {
    with_backend(backend, move |backend| {
        backend.call(move |engine| {
            engine.set_suspended(suspended);
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn start_coord_pick(
    backend: BackendState<'_>,
    target_id: String,
    label: String,
) -> Result<(), String> {
    with_backend(backend, move |backend| {
        backend.call(move |engine| engine.start_coord_pick(target_id, label))
    })
    .await
}

#[tauri::command]
pub(crate) async fn cancel_coord_pick(backend: BackendState<'_>) -> Result<(), String> {
    with_backend(backend, |backend| {
        backend.call(|engine| engine.cancel_coord_pick())
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_telemetry_enabled(
    backend: BackendState<'_>,
    enabled: bool,
) -> Result<(), String> {
    with_backend(backend, move |backend| {
        backend.call(move |engine| engine.set_telemetry_enabled(enabled))
    })
    .await
}

#[tauri::command]
pub(crate) async fn restart_as_admin(
    app: AppHandle,
    backend: BackendState<'_>,
) -> Result<(), String> {
    with_backend(backend, move |backend| {
        static RESTART: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = RESTART.try_lock().map_err(|_| "已在交接输出权")?;
        let was_suspended = backend.call(|engine| engine.set_suspended(true))?;
        match launch_successor() {
            Ok(()) => {
                backend.stop(&app).map_err(restart_stop_error)?;
                app.exit(0);
                Ok(())
            }
            Err(error) => {
                let _ = backend.call(move |engine| engine.set_suspended(was_suspended));
                Err(error)
            }
        }
    })
    .await
}

fn restart_stop_error(error: String) -> String {
    format!("管理员重启未完成，映射已停止。{error}请从托盘选择「安全退出」，若未自动重启，请手动以管理员身份启动 XD Resolve。")
}

#[cfg(test)]
mod tests {
    #[test]
    fn restart_failure_preserves_cause_and_explains_recovery() {
        let message = super::restart_stop_error("输入释放失败。".into());
        for part in ["输入释放失败", "映射已停止", "安全退出", "以管理员身份启动"]
        {
            assert!(message.contains(part));
        }
    }
}
