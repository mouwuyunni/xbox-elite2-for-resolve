//! The UI thread owns the session mutex until the input worker has stopped.
//! On elevation the successor opens that same object before acknowledging readiness.
use crate::{
    input::xinput::own_handle,
    resolve::{relaunch_elevated, window_pid},
};
use std::{
    os::windows::io::{AsRawHandle, OwnedHandle},
    sync::Arc,
};
use windows::{
    core::{w, Error, HSTRING, PCWSTR},
    Win32::{
        Foundation::{
            GetLastError, LocalFree, ERROR_ALREADY_EXISTS, HANDLE, HLOCAL, WAIT_ABANDONED,
            WAIT_OBJECT_0, WAIT_TIMEOUT,
        },
        Security::{
            Authorization::{
                ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
            },
            PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES,
        },
        System::Threading::{
            CreateEventExW, CreateMutexExW, ReleaseMutex, SetEvent, WaitForSingleObject,
            CREATE_EVENT, CREATE_MUTEX_INITIAL_OWNER, EVENT_MODIFY_STATE, MUTEX_MODIFY_STATE,
        },
        UI::WindowsAndMessaging::{AllowSetForegroundWindow, FindWindowW},
    },
};

const MUTEX: PCWSTR = w!("Local\\io.github.mouwuyunni.resolve.output");
const ACTIVATE: PCWSTR = w!("Local\\io.github.mouwuyunni.resolve.show");
const SYNCHRONIZE: u32 = 0x0010_0000;
const HANDOFF_ARG: &str = "--take-output-from";

pub(crate) fn start_hidden(
    preference: bool,
    args: impl IntoIterator<Item = impl AsRef<std::ffi::OsStr>>,
) -> bool {
    let mut hidden = preference;
    for arg in args {
        if arg.as_ref() == HANDOFF_ARG {
            return false;
        }
        hidden |= arg.as_ref() == "--minimized";
    }
    hidden
}

fn native(handle: &OwnedHandle) -> HANDLE {
    HANDLE(handle.as_raw_handle())
}

// Medium integrity lets a normal desktop launch signal an elevated instance.
// The Local namespace isolates logon sessions. Interactive clients receive only
// wait/signal rights, never WRITE_DAC or ownership of the descriptor.
struct ObjectSecurity(PSECURITY_DESCRIPTOR);
impl ObjectSecurity {
    fn new() -> windows::core::Result<Self> {
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                w!("D:(A;;0x00100003;;;IU)(A;;GA;;;SY)S:(ML;;NW;;;ME)"),
                SDDL_REVISION_1,
                &mut descriptor,
                None,
            )?;
        }
        Ok(Self(descriptor))
    }

    fn attributes(&self) -> SECURITY_ATTRIBUTES {
        SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: self.0 .0,
            ..Default::default()
        }
    }
}

impl Drop for ObjectSecurity {
    fn drop(&mut self) {
        unsafe {
            LocalFree(Some(HLOCAL(self.0 .0)));
        }
    }
}

pub(crate) struct Signal(OwnedHandle);

impl Signal {
    fn create(name: PCWSTR) -> windows::core::Result<Self> {
        let security = ObjectSecurity::new()?;
        unsafe {
            CreateEventExW(
                Some(&security.attributes()),
                name,
                CREATE_EVENT(0),
                SYNCHRONIZE | EVENT_MODIFY_STATE.0,
            )
        }
        .map(own_handle)
        .map(Self)
    }

    fn set(&self) -> windows::core::Result<()> {
        unsafe { SetEvent(native(&self.0)) }
    }

    pub(crate) fn requested(&self) -> bool {
        unsafe { WaitForSingleObject(native(&self.0), 0) == WAIT_OBJECT_0 }
    }
}

pub(crate) struct Session {
    mutex: OwnedHandle,
    pub(crate) activate: Arc<Signal>,
}

impl Session {
    pub(crate) fn enter() -> Result<Option<Self>, String> {
        let args: Vec<_> = std::env::args().skip(1).collect();
        let minimized = args.iter().any(|arg| arg == "--minimized");
        let parent: Vec<_> = args
            .into_iter()
            .filter(|arg| arg != "--minimized")
            .collect();
        let handoff = match parent.as_slice() {
            [flag, pid] if flag == HANDOFF_ARG => {
                Some(pid.parse::<u32>().map_err(|_| "无效的交接进程")?)
            }
            _ => None,
        };
        Self::acquire(MUTEX, ACTIVATE, handoff, !minimized, || {
            // A launcher started from Explorer may transfer its activation allowance.
            let window = unsafe { FindWindowW(None, w!("XD Resolve")) }
                .or_else(|_| unsafe { FindWindowW(None, w!("Xbox Elite 2 for Resolve")) });
            if let Ok(hwnd) = window {
                let _ = unsafe { AllowSetForegroundWindow(window_pid(hwnd)) };
            }
        })
    }

    fn acquire(
        mutex_name: PCWSTR,
        show_name: PCWSTR,
        handoff: Option<u32>,
        show_existing: bool,
        grant_foreground: impl FnOnce(),
    ) -> Result<Option<Self>, String> {
        let activate = Arc::new(Signal::create(show_name).map_err(|e| e.to_string())?);
        let security = ObjectSecurity::new().map_err(|e| e.to_string())?;
        let (mutex, existed) = unsafe {
            let handle = CreateMutexExW(
                Some(&security.attributes()),
                mutex_name,
                CREATE_MUTEX_INITIAL_OWNER,
                SYNCHRONIZE | MUTEX_MODIFY_STATE.0,
            )
            .map_err(|e| e.to_string())?;
            (own_handle(handle), GetLastError() == ERROR_ALREADY_EXISTS)
        };
        if existed {
            if let Some(parent) = handoff {
                let name = ready_name(parent);
                // Opening (never creating) the acknowledgement also rejects stale handoffs.
                let ready = unsafe {
                    windows::Win32::System::Threading::OpenEventW(EVENT_MODIFY_STATE, false, &name)
                }
                .map(own_handle)
                .map_err(|e| e.to_string())?;
                unsafe { SetEvent(native(&ready)) }.map_err(|e| e.to_string())?;
                match unsafe { WaitForSingleObject(native(&mutex), 30_000) } {
                    WAIT_OBJECT_0 | WAIT_ABANDONED => {}
                    // The parent keeps ownership if Windows refuses to release input.
                    WAIT_TIMEOUT => return Ok(None),
                    _ => return Err(Error::from_win32().to_string()),
                }
            } else {
                if show_existing {
                    grant_foreground();
                    activate.set().map_err(|e| e.to_string())?;
                }
                return Ok(None);
            }
        }
        Ok(Some(Self { mutex, activate }))
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = unsafe { ReleaseMutex(native(&self.mutex)) };
    }
}

fn ready_name(parent: u32) -> HSTRING {
    HSTRING::from(format!(
        r"Local\io.github.mouwuyunni.resolve.ready.{parent}"
    ))
}

pub(crate) fn launch_successor() -> Result<(), String> {
    let parent = std::process::id();
    let name = ready_name(parent);
    let ready = Signal::create(PCWSTR(name.as_ptr())).map_err(|e| e.to_string())?;
    relaunch_elevated(&format!("{HANDOFF_ARG} {parent}"))?;
    match unsafe { WaitForSingleObject(native(&ready.0), 15_000) } {
        WAIT_OBJECT_0 => Ok(()),
        WAIT_TIMEOUT => Err("提权实例未确认接管，保留当前实例".into()),
        _ => Err(Error::from_win32().to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::mpsc, thread};

    #[test]
    fn elevation_always_shows_main_but_normal_launch_respects_tray_settings() {
        assert!(!start_hidden(false, Vec::<String>::new()));
        assert!(start_hidden(true, Vec::<String>::new()));
        assert!(start_hidden(false, ["--minimized"]));
        assert!(!start_hidden(true, [HANDOFF_ARG, "42"]));
        assert!(!start_hidden(true, ["--minimized", HANDOFF_ARG, "42"]));
        assert!(!start_hidden(false, [HANDOFF_ARG, "42", "--minimized"]));
    }

    #[test]
    fn duplicate_wakes_owner_and_successor_waits_for_explicit_release() {
        let pid = std::process::id();
        let mutex = HSTRING::from(format!(r"Local\elite2.test.output.{pid}"));
        let show = HSTRING::from(format!(r"Local\elite2.test.show.{pid}"));
        let acquire = |handoff| {
            Session::acquire(
                PCWSTR(mutex.as_ptr()),
                PCWSTR(show.as_ptr()),
                handoff,
                true,
                || {},
            )
        };
        let owner = acquire(None).unwrap().unwrap();
        assert!(Session::acquire(
            PCWSTR(mutex.as_ptr()),
            PCWSTR(show.as_ptr()),
            None,
            false,
            || panic!("silent launch requested focus")
        )
        .unwrap()
        .is_none());
        assert!(!owner.activate.requested());
        assert!(acquire(None).unwrap().is_none());
        assert!(owner.activate.requested());
        assert!(!owner.activate.requested());

        let name = ready_name(pid);
        let ready = Signal::create(PCWSTR(name.as_ptr())).unwrap();
        let (acquired, notification) = mpsc::channel();
        thread::scope(|scope| {
            scope.spawn(|| {
                let _successor = acquire(Some(pid)).unwrap().unwrap();
                acquired.send(()).unwrap();
            });
            assert_eq!(
                unsafe { WaitForSingleObject(native(&ready.0), 3_000) },
                WAIT_OBJECT_0
            );
            assert!(notification.try_recv().is_err());
            // A normal launch during the handoff must still go to the existing owner.
            assert!(acquire(None).unwrap().is_none());
            drop(owner);
            notification
                .recv_timeout(std::time::Duration::from_secs(3))
                .unwrap();
        });
        assert!(acquire(None).unwrap().is_some());
    }
}
