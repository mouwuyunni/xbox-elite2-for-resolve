use super::*;
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::{COLORREF, LRESULT, WPARAM},
        System::{StationsAndDesktops::*, Threading::GetCurrentThreadId},
        UI::WindowsAndMessaging::*,
    },
};

struct PrivateDesktop {
    original: HDESK,
    desktop: HDESK,
}

impl Drop for PrivateDesktop {
    fn drop(&mut self) {
        unsafe {
            let _ = SetThreadDesktop(self.original);
            let _ = CloseDesktop(self.desktop);
        }
    }
}

struct TestWindow(HWND);
impl TestWindow {
    fn new(title: PCWSTR, style: WINDOW_STYLE, ex: WINDOW_EX_STYLE, owner: Option<HWND>) -> Self {
        Self(
            unsafe {
                CreateWindowExW(
                    ex,
                    w!("Elite2HitTestFrame"),
                    title,
                    style | WS_VISIBLE,
                    50,
                    50,
                    600,
                    400,
                    owner,
                    None,
                    None,
                    None,
                )
            }
            .unwrap(),
        )
    }

    fn target(&self) -> Target {
        Target {
            hwnd: self.0,
            pid: std::process::id(),
        }
    }
}
impl Drop for TestWindow {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.0) };
    }
}

#[test]
fn native_hit_testing_ignores_transparent_halo_and_blocks_covering_windows() {
    // Never switch the user's input desktop or move the physical pointer.
    std::thread::spawn(|| unsafe {
        let original = GetThreadDesktop(GetCurrentThreadId()).unwrap();
        let name = HSTRING::from(format!("Elite2HitTest{}", std::process::id()));
        let desktop = CreateDesktopW(
            &name,
            None,
            None,
            DESKTOP_CONTROL_FLAGS(0),
            DESKTOP_CREATEWINDOW.0
                | DESKTOP_READOBJECTS.0
                | DESKTOP_WRITEOBJECTS.0
                | DESKTOP_ENUMERATE.0,
            None,
        )
        .unwrap();
        let _private = PrivateDesktop { original, desktop };
        SetThreadDesktop(desktop).unwrap();
        unsafe extern "system" fn window_proc(
            hwnd: HWND,
            message: u32,
            wp: WPARAM,
            lp: LPARAM,
        ) -> LRESULT {
            unsafe { DefWindowProcW(hwnd, message, wp, lp) }
        }
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            lpszClassName: w!("Elite2HitTestFrame"),
            ..Default::default()
        };
        assert_ne!(RegisterClassW(&class), 0);
        let main = TestWindow::new(
            w!("DaVinci Resolve Studio - Project"),
            WS_OVERLAPPEDWINDOW,
            WINDOW_EX_STYLE(0),
            None,
        );
        let point = POINT { x: 200, y: 200 };
        assert!(
            main.target().hits_editing_client(point),
            "main={:?}, hit={:?}, frame={}, rect={:?}",
            main.0,
            WindowFromPoint(point),
            main.target().is_editing_frame(),
            main.target().client_rect()
        );
        assert!(!main.target().hits_editing_client(POINT { x: 800, y: 900 }));
        {
            let halo = TestWindow::new(
                w!("Cursor Halo"),
                WS_POPUP,
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_NOACTIVATE,
                None,
            );
            SetLayeredWindowAttributes(halo.0, COLORREF(0), 180, LWA_ALPHA).unwrap();
            assert!(
                main.target().hits_editing_client(point),
                "main={:?}, hit={:?}, frame={}, rect={:?}",
                main.0,
                WindowFromPoint(point),
                main.target().is_editing_frame(),
                main.target().client_rect()
            );
        }
        {
            let popup = TestWindow::new(
                w!("Preferences"),
                WS_POPUP,
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                Some(main.0),
            );
            assert!(!main.target().hits_editing_client(point));
            assert!(!popup.target().hits_editing_client(point));
            assert_eq!(popup.target().editing_window(), Some(main.0));
            assert!(!popup.target().is_fullscreen_viewer());
            use windows::Win32::Graphics::Gdi::*;
            let monitor = MonitorFromWindow(main.0, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            assert!(GetMonitorInfoW(monitor, &mut info).as_bool());
            let r = info.rcMonitor;
            SetWindowPos(
                popup.0,
                None,
                r.left - 1,
                r.top - 1,
                r.right - r.left + 2,
                r.bottom - r.top + 2,
                SWP_NOACTIVATE | SWP_NOZORDER,
            )
            .unwrap();
            assert!(popup.target().is_fullscreen_viewer());
        }
        let second = TestWindow::new(
            w!("DaVinci Resolve - Second"),
            WS_OVERLAPPEDWINDOW,
            WS_EX_TOPMOST,
            None,
        );
        assert!(!second.target().hits_editing_client(point));

        // Exercise the telemetry gate on a real HWND without touching the input desktop.
        let window = crate::windows_ui::MainWindow::new(main.0 .0);
        assert!(window.is_presented());
        let _ = ShowWindow(main.0, SW_HIDE);
        assert!(!window.is_presented());
        let _ = ShowWindow(main.0, SW_SHOWMINNOACTIVE);
        assert!(IsWindowVisible(main.0).as_bool() && IsIconic(main.0).as_bool());
        assert!(!window.is_presented());
        let _ = ShowWindow(main.0, SW_RESTORE);
        assert!(window.is_presented());
    })
    .join()
    .unwrap();
}

#[test]
#[ignore = "requires the interactive input desktop"]
fn desktop_patch_latency() {
    let point = POINT { x: 200, y: 200 };
    let mut timings = [std::time::Duration::ZERO; 64];
    for t in &mut timings {
        let before = std::time::Instant::now();
        assert!(sample_panel_patch(point).is_some());
        *t = before.elapsed();
    }
    timings.sort();
    eprintln!(
        "9x9 patch interactive desktop median={:?} p95={:?} max={:?}",
        timings[32], timings[60], timings[63]
    );
}
