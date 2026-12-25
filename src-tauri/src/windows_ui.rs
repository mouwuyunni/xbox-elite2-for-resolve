use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    App, AppHandle, Manager, WebviewWindow,
};
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO,
        MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
    },
    UI::WindowsAndMessaging::{
        GetWindowRect, IsIconic, IsWindowVisible, SetWindowPos, ShowWindowAsync,
        SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_SHOWNOACTIVATE,
    },
};

use crate::{
    backend::{backend_when_ready, BackendSlot},
    output::win32::cursor_position,
    resolve::Target,
    state::{
        profile::HudPosition,
        runtime::{RuntimeMode, RuntimeState},
    },
};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};

// Query the HWND directly. A synchronous WebviewWindow query from the input
// worker could block while the UI thread is joining that same worker.
#[derive(Clone, Copy)]
pub(crate) struct MainWindow(usize);

impl MainWindow {
    pub(crate) fn new(handle: *mut std::ffi::c_void) -> Self {
        Self(handle as usize)
    }

    pub(crate) fn is_presented(self) -> bool {
        let hwnd = native(self.0);
        unsafe { IsWindowVisible(hwnd).as_bool() && !IsIconic(hwnd).as_bool() }
    }
}

pub(crate) struct OverlayWindows {
    pub(crate) main: MainWindow,
    hud: usize,
    halo: usize,
    hud_visible: bool,
    last_dock: Option<(Option<usize>, HudPosition, Instant)>,
    halo_visible: bool,
    halo_position: Option<(i32, i32)>,
}

impl OverlayWindows {
    pub(crate) fn configure(app: &App) -> tauri::Result<Self> {
        let main = app
            .get_webview_window("main")
            .ok_or(tauri::Error::WindowNotFound)?;
        let hud = configure_overlay(app, "hud", 360.0, 48.0)?;
        let halo = configure_overlay(app, "cursor-halo", 64.0, 64.0)?;
        Ok(Self {
            main: MainWindow::new(main.hwnd()?.0),
            hud,
            halo,
            hud_visible: false,
            last_dock: None,
            halo_visible: false,
            halo_position: None,
        })
    }

    pub(crate) fn sync(
        &mut self,
        state: &RuntimeState,
        target: Option<Target>,
        position: HudPosition,
    ) {
        let hud = state.mode == RuntimeMode::Calibrating
            || (state.is_resolve_focused && position != HudPosition::Hidden);
        if hud {
            let window_id = target.map(|target| target.hwnd.0 as usize);
            let now = Instant::now();
            if self
                .last_dock
                .is_none_or(|(last_target, last_position, due)| {
                    last_target != window_id || last_position != position || now >= due
                })
            {
                dock_hud(native(self.hud), target, position);
                self.last_dock = Some((window_id, position, now + Duration::from_millis(120)));
            }
        } else {
            self.last_dock = None;
        }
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

fn dock_point(work: RECT, window: RECT, position: HudPosition, centered: bool) -> (i32, i32) {
    let free_x = (work.right - work.left - (window.right - window.left)).max(0);
    let free_y = (work.bottom - work.top - (window.bottom - window.top)).max(0);
    if let HudPosition::Custom { x, y } = position {
        if !centered {
            return (
                work.left + (i64::from(free_x) * i64::from(x) / 1000) as i32,
                work.top + (i64::from(free_y) * i64::from(y) / 1000) as i32,
            );
        }
    }
    let margin = 16.min(free_y / 2);
    let y = if centered {
        free_y / 2
    } else if position == HudPosition::Top {
        margin
    } else {
        free_y - margin
    };
    (work.left + free_x / 2, work.top + y)
}

fn dock_hud(hwnd: HWND, target: Option<Target>, position: HudPosition) {
    let monitor = unsafe {
        match target {
            Some(target) => MonitorFromWindow(
                target.editing_window().unwrap_or(target.hwnd),
                MONITOR_DEFAULTTONEAREST,
            ),
            None => MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY),
        }
    };
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let mut rect = RECT::default();
    unsafe {
        if !GetMonitorInfoW(monitor, &mut info).as_bool() || GetWindowRect(hwnd, &mut rect).is_err()
        {
            return;
        }
        let (x, y) = dock_point(info.rcWork, rect, position, target.is_none());
        if (rect.left, rect.top) != (x, y) {
            let flags = SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS;
            let _ = SetWindowPos(hwnd, None, x, y, 0, 0, flags);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn main_window_has_a_minimum_size_below_its_initial_size() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let main = config["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|w| w["label"] == "main")
            .unwrap();
        assert_eq!(main["minWidth"], 880);
        assert_eq!(main["minHeight"], 620);
        assert!(main["width"].as_u64().unwrap() >= 880);
        assert!(main["height"].as_u64().unwrap() >= 620);
    }

    #[test]
    fn hud_uses_work_area_origin_actual_size_and_calibration_fallback() {
        let work = RECT {
            left: -1920,
            top: -100,
            right: 0,
            bottom: 940,
        };
        let hud = RECT {
            left: 100,
            top: 10,
            right: 640,
            bottom: 82,
        };
        assert_eq!(
            dock_point(work, hud, HudPosition::Custom { x: 1000, y: 0 }, false),
            (-540, -100)
        );
        assert_eq!(dock_point(work, hud, HudPosition::Top, false), (-1230, -84));
        assert_eq!(
            dock_point(work, hud, HudPosition::Bottom, false),
            (-1230, 852)
        );
        assert_eq!(
            dock_point(work, hud, HudPosition::Hidden, true),
            (-1230, 384)
        );
    }
}
