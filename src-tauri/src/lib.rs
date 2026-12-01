mod backend;
mod commands;
mod input;
mod instance;
mod output;
mod resolve;
mod state;
mod updates;
mod windows_ui;

use std::{io, sync::Arc};
use tauri::{Manager, RunEvent, WindowEvent};

use backend::{Backend, BackendSlot};
use state::profile::ProfileStore;
use windows_ui::{configure_tray, OverlayWindows};

pub fn run() {
    let Some(instance) = instance::Session::enter().expect("无法取得映射输出权") else {
        return;
    };
    let activate = Arc::clone(&instance.activate);
    let mut session = Some(instance);
    // Tauri can start a configured webview before the user setup callback finishes.
    let backend_slot = BackendSlot::default();
    tauri::Builder::default()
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
        ])
        .setup(move |app| {
            let backend = (|| -> Result<Backend, Box<dyn std::error::Error>> {
                let overlays = OverlayWindows::configure(app)?;
                configure_tray(app)?;
                let store = ProfileStore::in_app_data(app.path().app_data_dir()?);
                let backend = Backend::start(app.handle().clone(), overlays, store, activate)
                    .map_err(io::Error::other)?;
                backend.install_panic_hook(app.handle());
                Ok(backend)
            })()
            .map_err(|error| error.to_string());
            let result = backend
                .as_ref()
                .map(|_| ())
                .map_err(|error| io::Error::other(error.clone()));
            let _ = backend_slot.set(backend);
            result.map_err(Into::into)
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && window.hide().is_ok() {
                    api.prevent_close();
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
                drop(session.take());
            }
        });
}
