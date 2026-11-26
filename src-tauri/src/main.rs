#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod input;
mod output;
mod resolve;
mod state;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    Manager, WindowEvent,
};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            for config in &app.config().app.windows {
                if matches!(config.label.as_str(), "hud" | "cursor-halo") {
                    let overlay = app
                        .get_webview_window(&config.label)
                        .expect("missing overlay");
                    // Windows can clamp the initial width before size constraints take effect.
                    overlay.set_size(tauri::LogicalSize::new(config.width, config.height))?;
                    overlay.set_ignore_cursor_events(true)?;
                }
            }
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let tray = app
                .tray_by_id("main-tray")
                .expect("missing configured tray");
            tray.set_menu(Some(Menu::with_items(app, &[&quit])?))?;
            tray.set_show_menu_on_left_click(false)?;
            tray.on_menu_event(|app, event| {
                if event.id() == "quit" {
                    app.exit(0);
                }
            });
            tray.on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    if let Some(main) = tray.app_handle().get_webview_window("main") {
                        let _ = main.show();
                        let _ = main.unminimize();
                        let _ = main.set_focus();
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if window.hide().is_ok() {
                        api.prevent_close();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run Xbox Elite 2 for Resolve");
}
