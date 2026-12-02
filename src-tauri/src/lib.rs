mod backend;
mod commands;
mod diagnostics;
mod external_url;
mod input;
mod instance;
mod output;
mod resolve;
mod startup;
mod state;
mod update_install;
mod updates;
mod windows_ui;

use std::{
    io,
    sync::{Arc, Mutex},
};
use tauri::{Listener, Manager, RunEvent, WindowEvent};

use backend::{Backend, BackendSlot};
use state::profile::ProfileStore;
use windows_ui::{configure_tray, OverlayWindows};

type SessionSlot = Mutex<Option<instance::Session>>;

pub fn run() {
    let Some(instance) = instance::Session::enter().expect("无法取得映射输出权") else {
        return;
    };
    let activate = Arc::clone(&instance.activate);
    // Tauri can start a configured webview before the user setup callback finishes.
    let backend_slot = BackendSlot::default();
    tauri::Builder::default()
        .manage(Mutex::new(Some(instance)))
        .manage(update_install::PendingUpdate::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Arc::clone(&backend_slot))
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_state,
            commands::get_profile,
            commands::save_profile,
            commands::reset_default_profile,
            commands::set_suspended,
            commands::start_coord_pick,
            commands::cancel_coord_pick,
            commands::set_telemetry_enabled,
            commands::restart_as_admin,
            updates::check_for_updates,
            update_install::install_update,
            external_url::open_external_url,
            diagnostics::export_diagnostics,
            diagnostics::open_logs_dir,
        ])
        .setup(move |app| {
            let backend = (|| -> Result<Backend, Box<dyn std::error::Error>> {
                let data_dir = app.path().app_data_dir()?;
                app.manage(diagnostics::Logs::new(data_dir.join("logs"))?);
                diagnostics::record(
                    app.handle(),
                    &format!("启动 XD Resolve {}", app.package_info().version),
                );
                let handle = app.handle().clone();
                app.listen("watchdog_alert", move |event| {
                    diagnostics::record(&handle, &format!("watchdog {}", event.payload()));
                });
                let store = ProfileStore::in_app_data(data_dir);
                let profile = store.load()?;
                let hidden = profile.startup.unwrap_or_default().start_minimized_to_tray
                    || std::env::args_os().skip(1).any(|arg| arg == "--minimized");
                let overlays = OverlayWindows::configure(app)?;
                configure_tray(app)?;
                let backend =
                    Backend::start(app.handle().clone(), overlays, store, profile, activate)
                        .map_err(io::Error::other)?;
                backend.install_panic_hook(app.handle());
                if !hidden {
                    windows_ui::show_main(app.handle());
                }
                Ok(backend)
            })()
            .map_err(|error| {
                diagnostics::record(app.handle(), &format!("启动失败：{error}"));
                error.to_string()
            });
            let result = backend
                .as_ref()
                .map(|_| ())
                .map_err(|error| io::Error::other(error.clone()));
            let _ = backend_slot.set(backend);
            result.map_err(Into::into)
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    // A failed installer launch can return after the tray and
                    // session were released. Closing that window must exit.
                    if window
                        .state::<SessionSlot>()
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .is_none()
                    {
                        window.app_handle().exit(0);
                    } else if window.hide().is_ok() {
                        api.prevent_close();
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build XD Resolve")
        .run(move |app, event| {
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
                if let Some(slot) = app.try_state::<BackendSlot>() {
                    if let Some(Ok(backend)) = slot.get() {
                        backend.stop(app);
                    }
                }
            }
            if matches!(event, RunEvent::Exit) {
                release_session(app);
            }
        });
}

// ReleaseMutex must run on the thread that acquired the session at startup.
fn release_session(app: &tauri::AppHandle) {
    app.state::<SessionSlot>()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .take();
}
