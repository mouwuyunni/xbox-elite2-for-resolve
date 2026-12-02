use std::{
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc,
    },
    time::{Duration, Instant},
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
use crate::state::{machine::Feedback, profile::HapticsConfig};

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
    pub(crate) fn pressed_buttons(&self) -> Vec<String> {
        BUTTONS
            .iter()
            .filter(|(mask, _)| self.previous & mask != 0)
            .map(|(_, name)| (*name).to_owned())
            .collect()
    }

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
struct PulseTrain {
    pattern: Option<(Instant, u16, bool)>,
}

impl PulseTrain {
    fn start(&mut self, now: Instant, feedback: Feedback, config: HapticsConfig) {
        let enabled = match feedback {
            Feedback::Layer => config.on_layer_switch,
            Feedback::Slot { .. } => config.on_slot_switch,
            Feedback::Safety => config.on_safety_alert,
        };
        if enabled && config.enabled && config.intensity > 0.0 {
            let double = matches!(feedback, Feedback::Slot { first: true } | Feedback::Safety);
            self.pattern = Some((
                now,
                (config.intensity * f64::from(u16::MAX)).round() as u16,
                double,
            ));
        }
    }

    fn speed(&mut self, now: Instant) -> u16 {
        let Some((start, speed, double)) = self.pattern else {
            return 0;
        };
        match now.saturating_duration_since(start).as_millis() {
            0..24 => speed,
            24..56 if double => 0,
            56..80 if double => speed,
            _ => {
                self.pattern = None;
                0
            }
        }
    }
}

// Encoded slot (1..=4, zero means disconnected) is also readable by the panic hook.
// A concurrent write that races shutdown compensates with a final zero.
#[derive(Default)]
pub(crate) struct Motors {
    slot: AtomicU32,
    stopped: AtomicBool,
}

impl Motors {
    fn write(&self, speed: u16) -> bool {
        if let Some(slot) = self.slot.load(Ordering::SeqCst).checked_sub(1) {
            let send = |speed| unsafe {
                XInputSetState(
                    slot,
                    &XINPUT_VIBRATION {
                        wLeftMotorSpeed: speed,
                        wRightMotorSpeed: speed,
                    },
                )
            };
            let stopped = self.stopped.load(Ordering::SeqCst);
            let result = send(if stopped { 0 } else { speed });
            if speed != 0 && self.stopped.load(Ordering::SeqCst) {
                send(0);
                return false;
            }
            return result == 0;
        }
        speed == 0
    }

    pub(crate) fn shutdown(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.write(0);
    }
}

#[derive(Default)]
pub(crate) struct XInput {
    motors: Arc<Motors>,
    pulse: PulseTrain,
    applied_speed: Option<u16>,
    active_slot: Option<u32>,
    next_scan_ms: u64,
}

impl XInput {
    pub(crate) fn new(motors: Arc<Motors>) -> Self {
        Self {
            motors,
            ..Default::default()
        }
    }

    pub(crate) fn feedback(&mut self, cue: Feedback, config: HapticsConfig) {
        if self.active_slot.is_some() {
            let now = Instant::now();
            self.pulse.start(now, cue, config);
            self.tick_motors(now);
        }
    }

    pub(crate) fn tick_motors(&mut self, now: Instant) {
        let speed = self.pulse.speed(now);
        if self.applied_speed != Some(speed) {
            self.applied_speed = self.motors.write(speed).then_some(speed);
        }
    }

    pub(crate) fn silence(&mut self) {
        self.pulse = PulseTrain::default();
        self.applied_speed = self.motors.write(0).then_some(0);
    }

    pub(crate) fn poll(&mut self, now_ms: u64) -> Option<ControllerSample> {
        if let Some(slot) = self.active_slot {
            if let Some(sample) = read_slot(slot) {
                return Some(sample);
            }
            // Report the disconnect for one frame even if a different controller is ready.
            self.silence();
            self.motors.slot.store(0, Ordering::SeqCst);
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
        self.motors.slot.store(slot + 1, Ordering::SeqCst);
        self.silence();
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
    fn feedback_obeys_master_switch_event_switches_and_intensity() {
        let now = Instant::now();
        let muted = HapticsConfig {
            enabled: false,
            ..Default::default()
        };
        let selective = HapticsConfig {
            on_layer_switch: false,
            on_slot_switch: false,
            intensity: 1.0,
            ..Default::default()
        };
        let mut train = PulseTrain::default();
        for (cue, config) in [
            (Feedback::Safety, muted),
            (Feedback::Slot { first: true }, selective),
            (Feedback::Layer, selective),
            (
                Feedback::Safety,
                HapticsConfig {
                    on_safety_alert: false,
                    ..selective
                },
            ),
            (
                Feedback::Safety,
                HapticsConfig {
                    intensity: 0.,
                    ..selective
                },
            ),
        ] {
            train.start(now, cue, config);
            assert_eq!(train.speed(now), 0);
        }
        train.start(now, Feedback::Safety, selective);
        assert_eq!(train.speed(now), u16::MAX);
    }

    #[test]
    fn pulses_end_in_zero_and_cancel_during_the_gap() {
        let now = Instant::now();
        for (cue, expected) in [
            (Feedback::Slot { first: false }, [true, false, false, false]),
            (Feedback::Layer, [true, false, false, false]),
            (Feedback::Slot { first: true }, [true, false, true, false]),
            (Feedback::Safety, [true, false, true, false]),
        ] {
            let mut train = PulseTrain::default();
            train.start(now, cue, Default::default());
            assert_eq!(
                [0, 24, 56, 80].map(|ms| train.speed(now + Duration::from_millis(ms)) != 0),
                expected
            );
            assert!(train.pattern.is_none());
        }
        let mut pad = XInput::default();
        pad.pulse.start(now, Feedback::Safety, Default::default());
        pad.tick_motors(now + Duration::from_millis(24));
        pad.silence();
        pad.tick_motors(now + Duration::from_millis(56));
        assert_eq!(pad.applied_speed, Some(0));
    }

    #[test]
    fn normalized_stick_reaches_both_endpoints() {
        assert_eq!(normalize(i16::MIN), -1.0);
        assert_eq!(normalize(i16::MAX), 1.0);
        assert_eq!(normalize(0), 0.0);
    }

    #[test]
    fn pressed_buttons_report_held_keys_and_latched_triggers() {
        let mut edges = ControllerEdges::default();
        let sample = |buttons, trigger_pressure| ControllerSample {
            buttons,
            trigger_pressure,
            ..ControllerSample::default()
        };
        assert!(edges.pressed_buttons().is_empty());
        let chord = XINPUT_GAMEPAD_LEFT_SHOULDER.0 | XINPUT_GAMEPAD_A.0;
        edges.begin(sample(chord, [29, 30]));
        assert_eq!(edges.pressed_buttons(), ["LB", "A", "RT"]);
        edges.update(sample(BUTTON_MASK, [30, 24])).for_each(drop);
        assert_eq!(
            edges.pressed_buttons(),
            [
                "DPAD_UP",
                "DPAD_DOWN",
                "DPAD_LEFT",
                "DPAD_RIGHT",
                "MENU",
                "VIEW",
                "LS",
                "RS",
                "LB",
                "RB",
                "A",
                "B",
                "X",
                "Y",
                "LT",
                "RT"
            ]
        );
        edges.update(sample(0, [24, 23])).for_each(drop);
        assert_eq!(edges.pressed_buttons(), ["LT"]);
        edges.update(sample(0, [23, 0])).for_each(drop);
        assert!(edges.pressed_buttons().is_empty());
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
