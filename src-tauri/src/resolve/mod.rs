mod physical;

pub(crate) use physical::{ForegroundChanges, PhysicalInput};

use std::{
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, OwnedHandle},
    },
    path::Path,
};
use windows::{
    core::{w, Error, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, HWND, POINT, RECT},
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
                GetClientRect, GetForegroundWindow, GetWindowThreadProcessId, SW_SHOWNORMAL,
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
        })
    }

    pub(crate) fn refresh(&mut self, now_ms: u64) -> (Option<Target>, bool) {
        let active = Target::foreground();
        if active != self.observed {
            self.observed = active;
            self.resolve = None;
            if let Some(target) = active {
                if let Some(process) = open_process(target.pid).ok().filter(is_resolve_process) {
                    self.resolve = Some(target);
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

pub(crate) fn relaunch_elevated() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("runas"),
            PCWSTR(path.as_ptr()),
            PCWSTR::null(),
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
