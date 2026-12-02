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
    first_hwnd: Option<HWND>,
    multiple_windows: bool,
    first_pid: Option<u32>,
    multiple: bool,
}

impl ForegroundChanges {
    pub(crate) fn visited_other_window(self, hwnd: HWND) -> bool {
        self.multiple_windows || self.first_hwnd.is_some_and(|first| first != hwnd)
    }

    pub(crate) fn left_process(self, pid: u32) -> bool {
        self.multiple || self.first_pid.is_some_and(|first| first != pid)
    }
}

thread_local! {
    static CHANGES: Cell<ForegroundChanges> = const { Cell::new(ForegroundChanges {
        first_pid: None, multiple: false, first_hwnd: None, multiple_windows: false,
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
            first_hwnd: previous.first_hwnd.or(Some(hwnd)),
            multiple_windows: previous.visited_other_window(hwnd),
            first_pid: previous.first_pid.or(Some(pid)),
            multiple: previous.left_process(pid),
        });
    });
}

#[derive(Default)]
pub(crate) struct PhysicalEvents {
    pub moved: bool,
    pub left_click: Option<POINT>,
    pub click_time: u32,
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
    if bytes == u32::MAX || bytes < size_of::<RAWINPUTHEADER>() as u32 {
        return;
    }
    let first = events.left_click.is_none();
    collect_input(&input, msg.pt, events);
    if first && events.left_click.is_some() {
        events.click_time = msg.time;
    }
}

fn collect_input(input: &RAWINPUT, point: POINT, events: &mut PhysicalEvents) {
    if input.header.dwType == RIM_TYPEMOUSE.0 {
        let mouse = unsafe { input.data.mouse };
        // Precision touchpads may have no hDevice. Exclude our tagged injections.
        if mouse.ulExtraInformation == super::INPUT_TAG {
            return;
        }
        thread_local! { static DELTA: Cell<(i64,i64)> = const { Cell::new((0,0)) }; }
        DELTA.with(|delta| {
            let (x, y) = delta.get();
            let next = (x + i64::from(mouse.lLastX), y + i64::from(mouse.lLastY));
            if next.0.abs().max(next.1.abs()) > 1 {
                events.moved = true;
                delta.set((0, 0));
            } else {
                delta.set(next);
            }
        });
        let flags = u32::from(unsafe { mouse.Anonymous.Anonymous.usButtonFlags });
        if flags & RI_MOUSE_LEFT_BUTTON_DOWN != 0 {
            events.left_click.get_or_insert(point);
        }
    } else if input.header.dwType == RIM_TYPEKEYBOARD.0 {
        let key = unsafe { input.data.keyboard };
        if key.ExtraInformation == super::INPUT_TAG {
            return;
        }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn touchpad_with_null_handle_counts_and_our_mouse_packets_do_not() {
        let mut packet = RAWINPUT::default();
        packet.header.dwType = RIM_TYPEMOUSE.0;
        packet.data.mouse.lLastX = 1;
        packet.data.mouse.Anonymous.Anonymous.usButtonFlags = RI_MOUSE_LEFT_BUTTON_DOWN as u16;
        let point = POINT { x: 12, y: 23 };
        let mut events = PhysicalEvents::default();
        collect_input(&packet, point, &mut events);
        assert!(!events.moved);
        collect_input(&packet, point, &mut events);
        assert!(events.moved);
        assert_eq!(events.left_click, Some(point));
        packet.data.mouse.ulExtraInformation = super::super::INPUT_TAG;
        let mut events = PhysicalEvents::default();
        collect_input(&packet, point, &mut events);
        assert!(!events.moved && events.left_click.is_none());
    }
}
