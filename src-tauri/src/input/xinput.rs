use std::{
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    time::Duration,
};
use windows::{
    core::{Error, PCWSTR},
    Win32::{
        Foundation::{ERROR_DEVICE_NOT_CONNECTED, HANDLE, WAIT_FAILED},
        Media::{timeBeginPeriod, timeEndPeriod},
        System::Threading::{
            CreateEventW, CreateWaitableTimerExW, SetEvent, SetWaitableTimer,
            WaitForMultipleObjects, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, INFINITE,
            TIMER_ALL_ACCESS,
        },
        UI::Input::XboxController::*,
    },
};

use super::curve::Vector;

pub(crate) const POLL_INTERVAL: Duration = Duration::from_millis(4);

const LT_MASK: u16 = 0x0400;
const RT_MASK: u16 = 0x0800;
const BUTTONS: [(u16, &str); 16] = [
    (XINPUT_GAMEPAD_DPAD_UP.0, "DPAD_UP"),
    (XINPUT_GAMEPAD_DPAD_DOWN.0, "DPAD_DOWN"),
    (XINPUT_GAMEPAD_DPAD_LEFT.0, "DPAD_LEFT"),
    (XINPUT_GAMEPAD_DPAD_RIGHT.0, "DPAD_RIGHT"),
    (XINPUT_GAMEPAD_START.0, "MENU"),
    (XINPUT_GAMEPAD_BACK.0, "VIEW"),
    (XINPUT_GAMEPAD_LEFT_THUMB.0, "LS"),
    (XINPUT_GAMEPAD_RIGHT_THUMB.0, "RS"),
    (XINPUT_GAMEPAD_LEFT_SHOULDER.0, "LB"),
    (XINPUT_GAMEPAD_RIGHT_SHOULDER.0, "RB"),
    (XINPUT_GAMEPAD_A.0, "A"),
    (XINPUT_GAMEPAD_B.0, "B"),
    (XINPUT_GAMEPAD_X.0, "X"),
    (XINPUT_GAMEPAD_Y.0, "Y"),
    (LT_MASK, "LT"),
    (RT_MASK, "RT"),
];
pub(crate) fn supports_button(name: &str) -> bool {
    BUTTONS.iter().any(|(_, button)| *button == name)
}

const BUTTON_MASK: u16 = 0xF3FF;

#[derive(Clone, Copy, Default)]
pub(crate) struct ControllerSample {
    pub left: Vector,
    pub right: Vector,
    pub lt: f64,
    pub rt: f64,
    buttons: u16,
    trigger_pressure: [u8; 2],
}

impl From<XINPUT_GAMEPAD> for ControllerSample {
    fn from(gamepad: XINPUT_GAMEPAD) -> Self {
        Self {
            left: Vector {
                x: normalize(gamepad.sThumbLX),
                y: normalize(gamepad.sThumbLY),
            },
            right: Vector {
                x: normalize(gamepad.sThumbRX),
                y: normalize(gamepad.sThumbRY),
            },
            lt: f64::from(gamepad.bLeftTrigger) / 255.0,
            rt: f64::from(gamepad.bRightTrigger) / 255.0,
            buttons: gamepad.wButtons.0 & BUTTON_MASK,
            trigger_pressure: [gamepad.bLeftTrigger, gamepad.bRightTrigger],
        }
    }
}

fn normalize(value: i16) -> f64 {
    f64::from(value) / if value < 0 { 32768.0 } else { 32767.0 }
}

#[derive(Default)]
pub(crate) struct ControllerEdges {
    previous: u16,
    ignored: u16,
}

impl ControllerEdges {
    pub(crate) fn begin(&mut self, sample: ControllerSample) {
        self.previous = button_mask(sample, 0);
        self.ignored = self.previous;
    }

    pub(crate) fn update(
        &mut self,
        sample: ControllerSample,
    ) -> impl Iterator<Item = (&'static str, bool)> {
        let current = button_mask(sample, self.previous);
        let changed = (current ^ self.previous) & !self.ignored;
        self.ignored &= current;
        self.previous = current;
        // Release previously captured bindings before applying new presses in the same frame.
        [false, true].into_iter().flat_map(move |down| {
            BUTTONS.into_iter().filter_map(move |(mask, name)| {
                (changed & mask != 0 && (current & mask != 0) == down).then_some((name, down))
            })
        })
    }
}

fn button_mask(sample: ControllerSample, previous: u16) -> u16 {
    let mut buttons = sample.buttons;
    for (pressure, bit) in sample.trigger_pressure.into_iter().zip([LT_MASK, RT_MASK]) {
        let threshold = if previous & bit == 0 { 30 } else { 24 };
        if pressure >= threshold {
            buttons |= bit;
        }
    }
    buttons
}

#[derive(Default)]
pub(crate) struct XInput {
    active_slot: Option<u32>,
    next_scan_ms: u64,
}

impl XInput {
    pub(crate) fn poll(&mut self, now_ms: u64) -> Option<ControllerSample> {
        if let Some(slot) = self.active_slot {
            if let Some(sample) = read_slot(slot) {
                return Some(sample);
            }
            // Report the disconnect for one frame even if a different controller is ready.
            self.active_slot = None;
            self.next_scan_ms = now_ms;
            return None;
        }
        if now_ms < self.next_scan_ms {
            return None;
        }
        self.next_scan_ms = now_ms.saturating_add(100);
        let (slot, sample) =
            (0..4).find_map(|slot| read_slot(slot).map(|sample| (slot, sample)))?;
        self.active_slot = Some(slot);
        Some(sample)
    }
}

fn read_slot(slot: u32) -> Option<ControllerSample> {
    let mut state = XINPUT_STATE::default();
    match unsafe { XInputGetState(slot, &mut state) } {
        0 => Some(state.Gamepad.into()),
        code if code == ERROR_DEVICE_NOT_CONNECTED.0 => None,
        _ => None,
    }
}

pub(crate) fn own_handle(handle: HANDLE) -> OwnedHandle {
    // The callers transfer a newly opened, valid handle.
    unsafe { OwnedHandle::from_raw_handle(handle.0) }
}

fn native(handle: &OwnedHandle) -> HANDLE {
    HANDLE(handle.as_raw_handle())
}

pub(crate) struct WakeEvent(OwnedHandle);

impl WakeEvent {
    pub(crate) fn new() -> windows::core::Result<Self> {
        unsafe { CreateEventW(None, false, false, PCWSTR::null()) }
            .map(|handle| Self(own_handle(handle)))
    }

    pub(crate) fn signal(&self) {
        let _ = unsafe { SetEvent(native(&self.0)) };
    }
}

pub(crate) struct PollClock {
    timer: OwnedHandle,
    raised_resolution: bool,
}

impl PollClock {
    pub(crate) fn new() -> windows::core::Result<Self> {
        let create = |flags| unsafe {
            CreateWaitableTimerExW(None, PCWSTR::null(), flags, TIMER_ALL_ACCESS.0)
        };
        if let Ok(timer) = create(CREATE_WAITABLE_TIMER_HIGH_RESOLUTION) {
            return Ok(Self {
                timer: own_handle(timer),
                raised_resolution: false,
            });
        }
        let timer = own_handle(create(0)?);
        if unsafe { timeBeginPeriod(1) } != 0 {
            return Err(Error::new(
                windows::core::HRESULT(0x80004005_u32 as i32),
                "Could not raise the Windows timer resolution",
            ));
        }
        Ok(Self {
            timer,
            raised_resolution: true,
        })
    }

    pub(crate) fn wait(&self, wake: &WakeEvent, duration: Duration) -> windows::core::Result<()> {
        let relative_100ns = -(duration.as_nanos().div_ceil(100).clamp(1, i64::MAX as u128) as i64);
        let timer = native(&self.timer);
        unsafe {
            SetWaitableTimer(timer, &relative_100ns, 0, None, None, false)?;
            if WaitForMultipleObjects(&[native(&wake.0), timer], false, INFINITE) == WAIT_FAILED {
                return Err(Error::from_win32());
            }
        }
        Ok(())
    }
}

impl Drop for PollClock {
    fn drop(&mut self) {
        if self.raised_resolution {
            unsafe { timeEndPeriod(1) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalized_stick_reaches_both_endpoints() {
        assert_eq!(normalize(i16::MIN), -1.0);
        assert_eq!(normalize(i16::MAX), 1.0);
        assert_eq!(normalize(0), 0.0);
    }

    #[test]
    fn hotplug_waits_for_release_and_trigger_edges_have_hysteresis() {
        let mut edges = ControllerEdges::default();
        let sample = |pressure| ControllerSample {
            trigger_pressure: [0, pressure],
            ..ControllerSample::default()
        };
        edges.begin(sample(255));
        assert_eq!(edges.update(sample(0)).count(), 0);
        assert_eq!(edges.update(sample(29)).count(), 0);
        assert_eq!(edges.update(sample(31)).collect::<Vec<_>>(), [("RT", true)]);
        assert_eq!(edges.update(sample(26)).count(), 0);
        assert_eq!(
            edges.update(sample(23)).collect::<Vec<_>>(),
            [("RT", false)]
        );
    }
}
