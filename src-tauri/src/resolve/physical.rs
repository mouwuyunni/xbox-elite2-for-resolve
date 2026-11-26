use std::cell::Cell;
use windows::{
    core::{w, PCWSTR},
    Win32::{
        Foundation::{HWND, POINT},
        UI::{
            Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
            Input::{
                GetRawInputData, KeyboardAndMouse::VK_ESCAPE, RegisterRawInputDevices, HRAWINPUT,
                RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RIDEV_INPUTSINK, RIDEV_REMOVE, RID_INPUT,
                RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
            },
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, PeekMessageW,
                EVENT_SYSTEM_FOREGROUND, HWND_MESSAGE, MSG, PM_REMOVE, RIM_INPUT, RI_KEY_BREAK,
                RI_MOUSE_LEFT_BUTTON_DOWN, WINDOW_EX_STYLE, WINDOW_STYLE, WINEVENT_OUTOFCONTEXT,
                WM_INPUT,
            },
        },
    },
};

use super::window_pid;

#[derive(Clone, Copy, Default)]
pub(crate) struct ForegroundChanges {
    first_pid: Option<u32>,
    multiple: bool,
}

impl ForegroundChanges {
    pub(crate) fn left_process(self, pid: u32) -> bool {
        self.multiple || self.first_pid.is_some_and(|first| first != pid)
    }
}

thread_local! {
    static CHANGES: Cell<ForegroundChanges> = const { Cell::new(ForegroundChanges {
        first_pid: None, multiple: false,
    }) };
}

unsafe extern "system" fn foreground_changed(
    _: HWINEVENTHOOK,
    _: u32,
    hwnd: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    let pid = window_pid(hwnd);
    let _ = CHANGES.try_with(|changes| {
        let previous = changes.get();
        changes.set(ForegroundChanges {
            first_pid: previous.first_pid.or(Some(pid)),
            multiple: previous.left_process(pid),
        });
    });
}

#[derive(Default)]
pub(crate) struct PhysicalEvents {
    pub moved: bool,
    pub left_click: Option<POINT>,
    pub escape: bool,
    pub foreground: ForegroundChanges,
}

/// A message-only window receives hardware input even while Resolve is foreground.
/// No input is swallowed, and synthetic cursor warps do not count as takeover.
pub(crate) struct PhysicalInput {
    hwnd: HWND,
    hook: HWINEVENTHOOK,
}

impl PhysicalInput {
    pub(crate) fn new() -> windows::core::Result<Self> {
        let hwnd = unsafe {
            CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("STATIC"),
                PCWSTR::null(),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                None,
                None,
            )?
        };
        let hook = unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(foreground_changed),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        let monitor = Self { hwnd, hook };
        if hook.0.is_null() {
            return Err(windows::core::Error::from_win32());
        }
        let devices = [2, 6].map(|usage| RAWINPUTDEVICE {
            usUsagePage: 1,
            usUsage: usage,
            dwFlags: RIDEV_INPUTSINK,
            hwndTarget: hwnd,
        });
        unsafe { RegisterRawInputDevices(&devices, size_of::<RAWINPUTDEVICE>() as u32)? };
        Ok(monitor)
    }

    pub(crate) fn drain(&self) -> PhysicalEvents {
        let mut events = PhysicalEvents::default();
        let mut msg = MSG::default();
        // Bound each drain even with a high-rate mouse so the controller can still be polled.
        for _ in 0..256 {
            if !unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE) }.as_bool() {
                break;
            }
            if msg.hwnd == self.hwnd && msg.message == WM_INPUT {
                read_raw(&msg, &mut events);
                if msg.wParam.0 as u32 & 0xff == RIM_INPUT {
                    unsafe { DefWindowProcW(msg.hwnd, msg.message, msg.wParam, msg.lParam) };
                }
            } else {
                unsafe { DispatchMessageW(&msg) };
            }
        }
        events.foreground = CHANGES.with(|changes| changes.take());
        events
    }
}

fn read_raw(msg: &MSG, events: &mut PhysicalEvents) {
    let mut input = RAWINPUT::default();
    let mut size = size_of::<RAWINPUT>() as u32;
    let bytes = unsafe {
        GetRawInputData(
            HRAWINPUT(msg.lParam.0 as _),
            RID_INPUT,
            Some((&mut input as *mut RAWINPUT).cast()),
            &mut size,
            size_of::<RAWINPUTHEADER>() as u32,
        )
    };
    if bytes == u32::MAX
        || bytes < size_of::<RAWINPUTHEADER>() as u32
        || input.header.hDevice.0.is_null()
    {
        return;
    }
    if input.header.dwType == RIM_TYPEMOUSE.0 {
        let mouse = unsafe { input.data.mouse };
        events.moved |= mouse.lLastX != 0 || mouse.lLastY != 0;
        let flags = u32::from(unsafe { mouse.Anonymous.Anonymous.usButtonFlags });
        if flags & RI_MOUSE_LEFT_BUTTON_DOWN != 0 {
            events.left_click.get_or_insert(msg.pt);
        }
    } else if input.header.dwType == RIM_TYPEKEYBOARD.0 {
        let key = unsafe { input.data.keyboard };
        events.escape |= key.VKey == VK_ESCAPE.0 && u32::from(key.Flags) & RI_KEY_BREAK == 0;
    }
}

impl Drop for PhysicalInput {
    fn drop(&mut self) {
        let devices = [2, 6].map(|usage| RAWINPUTDEVICE {
            usUsagePage: 1,
            usUsage: usage,
            dwFlags: RIDEV_REMOVE,
            hwndTarget: HWND::default(),
        });
        unsafe {
            let _ = RegisterRawInputDevices(&devices, size_of::<RAWINPUTDEVICE>() as u32);
            if !self.hook.0.is_null() {
                let _ = UnhookWinEvent(self.hook);
            }
            let _ = DestroyWindow(self.hwnd);
        }
    }
}
