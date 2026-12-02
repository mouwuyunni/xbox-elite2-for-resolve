mod physical;
pub(crate) const INPUT_TAG: u32 = 0x58445253;
#[cfg(test)]
mod window_tests;

pub(crate) use physical::{ForegroundChanges, PhysicalInput};

use std::{
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, OwnedHandle},
    },
    path::Path,
};
use windows::{
    core::{w, Error, BOOL, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, HWND, LPARAM, POINT, RECT},
        Graphics::Gdi::ClientToScreen,
        Security::{
            GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, IsValidSid,
            TokenIntegrityLevel, TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
        },
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
                PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
        UI::{
            Shell::ShellExecuteW,
            WindowsAndMessaging::{
                EnumWindows, GetAncestor, GetClassNameW, GetClientRect, GetForegroundWindow,
                GetWindow, GetWindowLongW, GetWindowTextW, GetWindowThreadProcessId,
                IsWindowVisible, WindowFromPoint, GA_ROOT, GWL_EXSTYLE, GWL_STYLE, GW_OWNER,
                SW_SHOWNORMAL, WS_CAPTION, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX,
            },
        },
    },
};

use crate::{input::xinput::own_handle, state::profile::RelativePoint};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Target {
    pub hwnd: HWND,
    pub pid: u32,
}

impl Target {
    pub(crate) fn foreground() -> Option<Self> {
        let hwnd = unsafe { GetForegroundWindow() };
        let pid = window_pid(hwnd);
        (pid != 0).then_some(Self { hwnd, pid })
    }

    /// Resolve also creates top-level viewers and dialogs in the same PID. Only its
    /// branded, resizable editing frame supplies the coordinate space for a profile.
    fn is_editing_frame(self) -> bool {
        let mut title = [0u16; 512];
        let mut class = [0u16; 128];
        unsafe {
            let title_len = GetWindowTextW(self.hwnd, &mut title) as usize;
            let class_len = GetClassNameW(self.hwnd, &mut class) as usize;
            editing_frame(
                &String::from_utf16_lossy(&title[..title_len]),
                &String::from_utf16_lossy(&class[..class_len]),
                GetWindowLongW(self.hwnd, GWL_STYLE) as u32,
                GetWindowLongW(self.hwnd, GWL_EXSTYLE) as u32,
                GetWindow(self.hwnd, GW_OWNER).is_ok(),
            )
        }
    }

    fn is_fullscreen_viewer(self) -> bool {
        use windows::Win32::{
            Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            },
            UI::WindowsAndMessaging::{GetWindowRect, WS_DISABLED},
        };
        let mut class = [0u16; 128];
        let mut rect = RECT::default();
        let mut monitor = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        unsafe {
            let len = GetClassNameW(self.hwnd, &mut class) as usize;
            let style = GetWindowLongW(self.hwnd, GWL_STYLE) as u32;
            String::from_utf16_lossy(&class[..len]) != "#32770"
                && style & WS_DISABLED.0 == 0
                && GetWindowRect(self.hwnd, &mut rect).is_ok()
                && GetMonitorInfoW(
                    MonitorFromWindow(self.hwnd, MONITOR_DEFAULTTONEAREST),
                    &mut monitor,
                )
                .as_bool()
                && rect.left <= monitor.rcMonitor.left + 2
                && rect.top <= monitor.rcMonitor.top + 2
                && rect.right >= monitor.rcMonitor.right - 2
                && rect.bottom >= monitor.rcMonitor.bottom - 2
        }
    }

    pub(crate) fn panel_color(self, pos: RelativePoint) -> Option<[u8; 3]> {
        let p = self.client_rect()?.screen_point(pos)?;
        if Self::foreground() != Some(self) {
            return None;
        }
        sample_panel_patch(p)
    }

    pub(crate) fn editing_window(self) -> Option<HWND> {
        if self.is_editing_frame() {
            return Some(self.hwnd);
        }
        // Resolve may focus a dialog or detached viewer on a different monitor.
        unsafe extern "system" fn find(hwnd: HWND, data: LPARAM) -> BOOL {
            let (pid, frame) = unsafe { &mut *(data.0 as *mut (u32, Option<HWND>)) };
            if window_pid(hwnd) == *pid
                && unsafe { IsWindowVisible(hwnd) }.as_bool()
                && (Target { hwnd, pid: *pid }).is_editing_frame()
            {
                *frame = Some(hwnd);
                return BOOL(0);
            }
            BOOL(1)
        }
        let mut search = (self.pid, None::<HWND>);
        let _ = unsafe { EnumWindows(Some(find), LPARAM((&mut search as *mut _) as isize)) };
        search.1
    }

    pub(crate) fn hits_editing_client(self, point: POINT) -> bool {
        if !self.is_editing_frame()
            || self
                .client_rect()
                .and_then(|rect| rect.relative_point(point))
                .is_none()
        {
            return false;
        }
        // Some Qt auxiliary windows are unowned. If two visible windows could
        // supply the profile coordinate space, refuse both until unambiguous.
        unsafe extern "system" fn exclude_other_frames(hwnd: HWND, data: LPARAM) -> BOOL {
            let target = unsafe { &*(data.0 as *const Target) };
            let other = Target {
                hwnd,
                pid: window_pid(hwnd),
            };
            BOOL::from(
                hwnd == target.hwnd
                    || other.pid != target.pid
                    || !unsafe { IsWindowVisible(hwnd) }.as_bool()
                    || !other.is_editing_frame(),
            )
        }
        let unique = unsafe {
            EnumWindows(
                Some(exclude_other_frames),
                LPARAM((&self as *const Target) as isize),
            )
        }
        .is_ok();
        let hit = unsafe { WindowFromPoint(point) };
        unique && window_pid(hit) == self.pid && unsafe { GetAncestor(hit, GA_ROOT) } == self.hwnd
    }

    pub(crate) fn client_rect(self) -> Option<ClientRect> {
        let mut rect = RECT::default();
        unsafe { GetClientRect(self.hwnd, &mut rect) }.ok()?;
        let mut start = POINT {
            x: rect.left,
            y: rect.top,
        };
        let mut end = POINT {
            x: rect.right,
            y: rect.bottom,
        };
        if !unsafe { ClientToScreen(self.hwnd, &mut start) }.as_bool()
            || !unsafe { ClientToScreen(self.hwnd, &mut end) }.as_bool()
        {
            return None;
        }
        ClientRect::new(start, end)
    }
}

fn editing_frame(title: &str, class: &str, style: u32, extended: u32, owned: bool) -> bool {
    !owned
        && class != "#32770"
        && extended & WS_EX_TOOLWINDOW.0 == 0
        && style & WS_CAPTION.0 == WS_CAPTION.0
        && style & WS_MAXIMIZEBOX.0 != 0
        && title.to_ascii_lowercase().contains("davinci resolve")
}

pub(crate) fn window_pid(hwnd: HWND) -> u32 {
    let mut pid = 0;
    if !hwnd.0.is_null() {
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    }
    pid
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct ClientRect {
    origin: POINT,
    pub width: u32,
    pub height: u32,
}

impl ClientRect {
    fn new(start: POINT, end: POINT) -> Option<Self> {
        let width = u32::try_from(i64::from(end.x) - i64::from(start.x)).ok()?;
        let height = u32::try_from(i64::from(end.y) - i64::from(start.y)).ok()?;
        (width != 0 && height != 0).then_some(Self {
            origin: start,
            width,
            height,
        })
    }

    pub(crate) fn bounds(self) -> RECT {
        RECT {
            left: self.origin.x,
            top: self.origin.y,
            right: (i64::from(self.origin.x) + i64::from(self.width)) as i32,
            bottom: (i64::from(self.origin.y) + i64::from(self.height)) as i32,
        }
    }

    pub(crate) fn screen_point(self, relative: RelativePoint) -> Option<POINT> {
        if !relative.is_valid() {
            return None;
        }
        Some(POINT {
            x: (f64::from(self.origin.x) + (f64::from(self.width - 1) * relative.rel_x).round())
                as i32,
            y: (f64::from(self.origin.y) + (f64::from(self.height - 1) * relative.rel_y).round())
                as i32,
        })
    }

    pub(crate) fn relative_point(self, screen: POINT) -> Option<RelativePoint> {
        let x = u32::try_from(i64::from(screen.x) - i64::from(self.origin.x)).ok()?;
        let y = u32::try_from(i64::from(screen.y) - i64::from(self.origin.y)).ok()?;
        if x >= self.width || y >= self.height {
            return None;
        }
        Some(RelativePoint {
            rel_x: f64::from(x) / f64::from((self.width - 1).max(1)),
            rel_y: f64::from(y) / f64::from((self.height - 1).max(1)),
        })
    }
}

pub(crate) struct FocusTracker {
    own_integrity: u32,
    observed: Option<Target>,
    resolve: Option<Target>,
    mismatch: bool,
    pub(crate) fullscreen_viewer: bool,
    next_background_check_ms: u64,
}

impl FocusTracker {
    pub(crate) fn new() -> windows::core::Result<Self> {
        Ok(Self {
            own_integrity: integrity_level(unsafe { GetCurrentProcess() })?,
            observed: None,
            resolve: None,
            mismatch: false,
            next_background_check_ms: 0,
            fullscreen_viewer: false,
        })
    }

    pub(crate) fn refresh(&mut self, now_ms: u64) -> (Option<Target>, bool) {
        let active = Target::foreground();
        if active != self.observed {
            self.observed = active;
            self.resolve = None;
            if let Some(target) = active {
                if let Some(process) = open_process(target.pid).ok().filter(is_resolve_process) {
                    let editor = target.is_editing_frame();
                    self.fullscreen_viewer = !editor && target.is_fullscreen_viewer();
                    if editor || self.fullscreen_viewer {
                        self.resolve = Some(target);
                    }
                    self.mismatch = integrity_level(HANDLE(process.as_raw_handle()))
                        .map_or(true, |level| level > self.own_integrity);
                }
            }
        }
        if self.resolve.is_none() && now_ms >= self.next_background_check_ms {
            self.mismatch = background_mismatch(self.own_integrity);
            self.next_background_check_ms = now_ms.saturating_add(2_000);
        }
        (self.resolve, self.mismatch)
    }
}

fn sample_panel_patch(p: POINT) -> Option<[u8; 3]> {
    use windows::Win32::Graphics::Gdi::*;
    unsafe {
        let dc = GetDC(None);
        if dc.0.is_null() {
            return None;
        }
        // Transfer the patch once. Bright strokes carry the state of a hollow icon.
        let mem = CreateCompatibleDC(Some(dc));
        let mut rgb = None;
        if !mem.0.is_null() {
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: 9,
                    biHeight: -9,
                    biPlanes: 1,
                    biBitCount: 32,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits = std::ptr::null_mut();
            if let Ok(bitmap) =
                CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0)
            {
                let old = SelectObject(mem, bitmap.into());
                if !old.0.is_null() {
                    if BitBlt(mem, 0, 0, 9, 9, Some(dc), p.x - 4, p.y - 4, SRCCOPY).is_ok()
                        && GdiFlush().as_bool()
                        && !bits.is_null()
                    {
                        // The 32-bit top-down DIB has 81 contiguous BGRA pixels.
                        let mut pixels = *bits.cast::<[[u8; 4]; 81]>();
                        pixels.sort_unstable_by_key(|[b, g, r, _]| {
                            u16::from(*r) * 3 + u16::from(*g) * 6 + u16::from(*b)
                        });
                        rgb = Some([2, 1, 0].map(|i| {
                            (pixels[61..].iter().map(|px| u16::from(px[i])).sum::<u16>() / 20) as u8
                        }));
                    }
                    SelectObject(mem, old);
                }
                let _ = DeleteObject(bitmap.into());
            }
            let _ = DeleteDC(mem);
        }
        ReleaseDC(None, dc);
        rgb
    }
}

fn open_process(pid: u32) -> windows::core::Result<OwnedHandle> {
    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.map(own_handle)
}

fn is_resolve_process(process: &OwnedHandle) -> bool {
    let mut path = vec![0u16; 32_768];
    let mut len = path.len() as u32;
    let result = unsafe {
        QueryFullProcessImageNameW(
            HANDLE(process.as_raw_handle()),
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut len,
        )
    };
    if result.is_err() {
        return false;
    }
    let path = String::from_utf16_lossy(&path[..len as usize]);
    Path::new(&path)
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("Resolve.exe"))
}

fn background_mismatch(own_integrity: u32) -> bool {
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }).map(own_handle)
    else {
        return false;
    };
    let handle = HANDLE(snapshot.as_raw_handle());
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut result = unsafe { Process32FirstW(handle, &mut entry) };
    while result.is_ok() {
        let len = entry
            .szExeFile
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(entry.szExeFile.len());
        if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case("Resolve.exe") {
            if let Ok(process) = open_process(entry.th32ProcessID) {
                if integrity_level(HANDLE(process.as_raw_handle()))
                    .is_ok_and(|level| level > own_integrity)
                {
                    return true;
                }
            }
        }
        result = unsafe { Process32NextW(handle, &mut entry) };
    }
    false
}

fn integrity_level(process: HANDLE) -> windows::core::Result<u32> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token)? };
    let owned_token = own_handle(token);
    let token = HANDLE(owned_token.as_raw_handle());
    let mut required = 0;
    let probe = unsafe { GetTokenInformation(token, TokenIntegrityLevel, None, 0, &mut required) };
    if required < size_of::<TOKEN_MANDATORY_LABEL>() as u32 {
        return Err(probe.err().unwrap_or_else(|| {
            Error::from_hresult(windows::core::HRESULT(0x80004005_u32 as i32))
        }));
    }
    // TOKEN_MANDATORY_LABEL contains a pointer, so the backing buffer needs pointer alignment.
    let mut buffer = vec![0usize; (required as usize).div_ceil(size_of::<usize>())];
    unsafe {
        GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            required,
            &mut required,
        )?;
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        if IsValidSid(sid).as_bool() {
            let count = *GetSidSubAuthorityCount(sid);
            if count > 0 {
                return Ok(*GetSidSubAuthority(sid, u32::from(count - 1)));
            }
        }
    }
    Err(Error::new(
        windows::core::HRESULT(0x80004005_u32 as i32),
        "Missing integrity SID",
    ))
}

pub(crate) fn relaunch_elevated(arguments: &str) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
    let arguments = windows::core::HSTRING::from(arguments);
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("runas"),
            PCWSTR(path.as_ptr()),
            &arguments,
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    let status = result.0 as isize;
    if status <= 32 {
        return Err(format!("无法以管理员身份重启（ShellExecuteW {status}）"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editing_frame_excludes_dialogs_tools_and_secondary_viewers() {
        let style = WS_CAPTION.0 | WS_MAXIMIZEBOX.0;
        let title = "DaVinci Resolve Studio - Test Project";
        assert!(editing_frame(title, "QtWindow", style, 0, false));
        assert!(!editing_frame(title, "QtWindow", style, 0, true));
        assert!(!editing_frame(title, "#32770", style, 0, false));
        assert!(!editing_frame(
            title,
            "QtWindow",
            style,
            WS_EX_TOOLWINDOW.0,
            false
        ));
        assert!(!editing_frame("Video Scopes", "QtWindow", style, 0, false));
    }

    #[test]
    fn physical_client_pixels_round_trip_on_a_negative_origin_monitor() {
        let client = ClientRect::new(POINT { x: -1920, y: -400 }, POINT { x: 0, y: 680 }).unwrap();
        assert_eq!((client.width, client.height), (1920, 1080));
        for point in [
            POINT { x: -1920, y: -400 },
            POINT { x: -1, y: 679 },
            POINT { x: -751, y: 42 },
        ] {
            assert_eq!(
                client.screen_point(client.relative_point(point).unwrap()),
                Some(point)
            );
        }
        assert_eq!(
            client.relative_point(POINT { x: -1, y: 679 }),
            Some(RelativePoint {
                rel_x: 1.0,
                rel_y: 1.0
            })
        );
        assert!(client.relative_point(POINT { x: 0, y: 680 }).is_none());
        assert!(client
            .screen_point(RelativePoint {
                rel_x: f64::NAN,
                rel_y: 0.0
            })
            .is_none());
    }

    #[test]
    fn rejects_empty_client_and_handles_a_single_physical_pixel() {
        let origin = POINT { x: 20, y: -50 };
        assert!(ClientRect::new(origin, origin).is_none());
        let client = ClientRect::new(origin, POINT { x: 21, y: -49 }).unwrap();
        assert_eq!(
            client.relative_point(origin),
            Some(RelativePoint {
                rel_x: 0.0,
                rel_y: 0.0
            })
        );
        assert_eq!(
            client.screen_point(RelativePoint {
                rel_x: 1.0,
                rel_y: 1.0
            }),
            Some(origin)
        );
    }
}
