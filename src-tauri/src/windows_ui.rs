use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    App, AppHandle, Manager, WebviewWindow,
};
use windows::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::{
        GetWindowRect, SetWindowPos, ShowWindowAsync, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE,
        SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_SHOWNOACTIVATE,
    },
};

use crate::{
    backend::{backend_when_ready, BackendSlot},
    output::win32::cursor_position,
    state::runtime::{RuntimeMode, RuntimeState},
};
use std::sync::Arc;

pub(crate) struct OverlayWindows {
    hud: usize,
    halo: usize,
    hud_visible: bool,
    halo_visible: bool,
    halo_position: Option<(i32, i32)>,
}

impl OverlayWindows {
    pub(crate) fn configure(app: &App) -> tauri::Result<Self> {
        let hud = configure_overlay(app, "hud", 360.0, 48.0)?;
        let halo = configure_overlay(app, "cursor-halo", 64.0, 64.0)?;
        Ok(Self {
            hud,
            halo,
            hud_visible: false,
            halo_visible: false,
            halo_position: None,
        })
    }

    pub(crate) fn sync(&mut self, state: &RuntimeState) {
        let hud = state.is_resolve_focused || state.mode == RuntimeMode::Calibrating;
        let halo = state.mode == RuntimeMode::Cursor;
        if hud != self.hud_visible {
            self.hud_visible = hud;
            show_overlay(native(self.hud), hud);
        }
        if halo != self.halo_visible {
            self.halo_visible = halo;
            self.halo_position = None;
            if halo {
                self.follow_cursor();
            }
            show_overlay(native(self.halo), halo);
        }
    }

    pub(crate) fn follow_cursor(&mut self) {
        if !self.halo_visible {
            return;
        }
        let Some(cursor) = cursor_position() else {
            return;
        };
        let hwnd = native(self.halo);
        let mut rect = RECT::default();
        if unsafe { GetWindowRect(hwnd, &mut rect) }.is_err() {
            return;
        }
        let x = cursor.x - (rect.right - rect.left) / 2;
        let y = cursor.y - (rect.bottom - rect.top) / 2;
        if self.halo_position == Some((x, y)) {
            return;
        }
        let flags = SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS;
        if unsafe { SetWindowPos(hwnd, None, x, y, 0, 0, flags) }.is_ok() {
            self.halo_position = Some((x, y));
        }
    }
}

fn configure_overlay(app: &App, label: &str, width: f64, height: f64) -> tauri::Result<usize> {
    let window = app
        .get_webview_window(label)
        .ok_or(tauri::Error::WindowNotFound)?;
    // Windows can clamp the initial width before Tauri applies the window constraints.
    window.set_size(tauri::LogicalSize::new(width, height))?;
    window.set_focusable(false)?;
    window.set_ignore_cursor_events(true)?;
    Ok(window.hwnd()?.0 as usize)
}

fn native(handle: usize) -> HWND {
    HWND(handle as _)
}

fn show_overlay(hwnd: HWND, visible: bool) {
    let command = if visible { SW_SHOWNOACTIVATE } else { SW_HIDE };
    let _ = unsafe { ShowWindowAsync(hwnd, command) };
}

pub(crate) fn configure_tray(app: &App) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle_main", "打开 / 隐藏配置台", true, None::<&str>)?;
    let suspend = MenuItem::with_id(app, "toggle_suspend", "挂起 / 恢复映射", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "安全退出", true, None::<&str>)?;
    let tray = app
        .tray_by_id("main-tray")
        .ok_or_else(|| std::io::Error::other("missing main-tray configuration"))?;
    tray.set_menu(Some(Menu::with_items(app, &[&toggle, &suspend, &quit])?))?;
    tray.set_show_menu_on_left_click(false)?;
    tray.on_menu_event(|app, event| match event.id().as_ref() {
        "toggle_main" => toggle_main(app),
        "toggle_suspend" => {
            let slot = Arc::clone(&app.state::<BackendSlot>());
            tauri::async_runtime::spawn_blocking(move || {
                backend_when_ready(&slot)?.call(|engine| engine.toggle_suspended())
            });
        }
        "quit" => app.exit(0),
        _ => {}
    });
    tray.on_tray_icon_event(|tray, event| {
        if matches!(
            event,
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
        ) {
            toggle_main(tray.app_handle());
        }
    });
    Ok(())
}

fn restore(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        restore(&main);
    }
}

fn toggle_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) && !main.is_minimized().unwrap_or(false) {
            let _ = main.hide();
        } else {
            restore(&main);
        }
    }
}
