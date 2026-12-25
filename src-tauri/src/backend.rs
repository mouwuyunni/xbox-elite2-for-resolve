use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex, OnceLock,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

use crate::{
    input::{
        curve::{
            curved_velocity, displacement, normalize_deadzone, response_ratio, SnapbackFilter,
            Vector,
        },
        xinput::{
            ControllerEdges, ControllerSample, Motors, PollClock, WakeEvent, XInput, POLL_INTERVAL,
        },
    },
    output::win32::{DragRequest, Executor, InputSafety, OutputError, Progress},
    resolve::{FocusTracker, ForegroundChanges, PhysicalInput, Target},
    state::{
        machine::{Action, Feedback, Machine, SafetyReason},
        profile::{
            AppProfile, KeyRepeatConfig, PanelSample, ProfileStore, RelativePoint, RepeatAxis,
            StickCurveConfig,
        },
        runtime::{CursorLockOwner, RuntimeState, TelemetryFrame},
    },
    windows_ui::{show_main, OverlayWindows},
};

type Job = Box<dyn FnOnce(&mut Engine) + Send>;
pub(crate) type BackendSlot = Arc<OnceLock<Result<Backend, String>>>;

pub(crate) fn backend_when_ready(slot: &BackendSlot) -> Result<&Backend, String> {
    slot.wait().as_ref().map_err(Clone::clone)
}
const OWNERS: [CursorLockOwner; 3] = [
    CursorLockOwner::LeftStick,
    CursorLockOwner::RightStick,
    CursorLockOwner::Trigger,
];
const TELEMETRY_PERIOD: Duration = Duration::from_nanos(33_333_334);
const WORKER_STOPPED: &str = "映射线程已停止";

#[derive(Default)]
struct Shutdown {
    worker: Option<JoinHandle<()>>,
    released: bool,
}

// ExitRequested, Exit and explicit handoffs can all stop the same instance.
// Only a successful input release is final. A failed release must be retried.
fn stop_once(
    state: &Mutex<Shutdown>,
    release: impl FnOnce(Option<JoinHandle<()>>) -> bool,
    notify: impl FnOnce(bool),
) -> Result<(), String> {
    let mut state = state.lock().unwrap_or_else(|error| error.into_inner());
    if state.released {
        return Ok(());
    }
    let released = release(state.worker.take());
    state.released = released;
    drop(state);
    notify(released);
    if released {
        Ok(())
    } else {
        Err("Windows 拒绝释放部分输入。请返回普通桌面后重试。".into())
    }
}

pub(crate) struct Backend {
    jobs: mpsc::Sender<Job>,
    wake: Arc<WakeEvent>,
    safety: Arc<InputSafety>,
    shutdown: Mutex<Shutdown>,
    motors: Arc<Motors>,
    store: Arc<ProfileStore>,
    // Serializes atomic file replacements. A full IPC save supersedes layout
    // snapshots queued by the previous profile, even if the disk writer lags.
    profile_write: Arc<Mutex<u64>>,
}

impl Backend {
    pub(crate) fn start(
        app: AppHandle,
        overlays: OverlayWindows,
        store: ProfileStore,
        profile: AppProfile,
        activate: Arc<crate::instance::Signal>,
    ) -> Result<Self, String> {
        let machine = Machine::new(profile).map_err(|error| error.to_string())?;
        let store = Arc::new(store);
        let profile_write = Arc::new(Mutex::new(0));
        let layout_store = Arc::clone(&store);
        let layout_epoch = Arc::clone(&profile_write);
        let wake = Arc::new(WakeEvent::new().map_err(|error| error.to_string())?);
        let safety = Arc::new(InputSafety::default());
        let (jobs, inbox) = mpsc::channel::<Job>();
        let (ready, startup) = mpsc::sync_channel(0);
        let worker_safety = Arc::clone(&safety);
        let worker_wake = Arc::clone(&wake);
        let motors = Arc::new(Motors::default());
        let worker_motors = Arc::clone(&motors);
        let worker = thread::Builder::new()
            .name("resolve-controller".into())
            .spawn(move || {
                let started = (|| -> windows::core::Result<_> {
                    Ok((
                        PollClock::new()?,
                        PhysicalInput::new()?,
                        FocusTracker::new()?,
                    ))
                })();
                let (clock, physical, focus) = match started {
                    Ok(resources) => resources,
                    Err(error) => {
                        let _ = ready.send(Err(error.to_string()));
                        return;
                    }
                };
                let (layout_tx, layout_rx) = mpsc::channel::<(u64, AppProfile)>();
                let writer_app = app.clone();
                let writer = thread::Builder::new()
                    .name("resolve-layout-save".into())
                    .spawn(move || {
                        write_layouts(&layout_store, &layout_epoch, layout_rx, |error| {
                            post(
                                &writer_app,
                                "watchdog_alert",
                                WatchdogAlert {
                                    code: "layout_save_failed".into(),
                                    message: format!("当前布局尚未保存：{error}"),
                                },
                            );
                        });
                    });
                let writer = match writer {
                    Ok(writer) => writer,
                    Err(error) => {
                        let _ = ready.send(Err(error.to_string()));
                        return;
                    }
                };
                let mut engine = Engine::new(
                    app,
                    machine,
                    focus,
                    Arc::clone(&worker_safety),
                    overlays,
                    Arc::clone(&worker_motors),
                    layout_tx,
                );
                if ready.send(Ok(())).is_err() {
                    return;
                }
                if let Err(error) = engine.run(&clock, &physical, &worker_wake, &inbox, &activate) {
                    worker_safety.shutdown();
                    engine.alert("worker_failed", &error.to_string());
                }
                worker_motors.shutdown();
                if worker_safety.releases_pending() {
                    worker_safety.release_all();
                }
                // Close unanswered IPC jobs before draining the writer. An IPC
                // caller can be waiting for its reply while holding profile_write.
                drop(inbox);
                drop(engine);
                let _ = writer.join();
            })
            .map_err(|error| error.to_string())?;
        if let Err(error) = startup
            .recv()
            .unwrap_or_else(|_| Err(WORKER_STOPPED.into()))
        {
            let _ = worker.join();
            return Err(error);
        }
        Ok(Self {
            jobs,
            wake,
            safety,
            shutdown: Mutex::new(Shutdown {
                worker: Some(worker),
                released: false,
            }),
            motors,
            store,
            profile_write,
        })
    }

    pub(crate) fn call<T: Send + 'static>(
        &self,
        job: impl FnOnce(&mut Engine) -> T + Send + 'static,
    ) -> Result<T, String> {
        if self.safety.stopped() {
            return Err(WORKER_STOPPED.into());
        }
        let (reply, response) = mpsc::sync_channel(1);
        self.jobs
            .send(Box::new(move |engine| {
                let result = job(engine);
                engine.publish_state();
                let _ = reply.send(result);
            }))
            .map_err(|_| WORKER_STOPPED.to_string())?;
        self.wake.signal();
        response.recv().map_err(|_| WORKER_STOPPED.into())
    }

    pub(crate) fn save_profile(&self, mut profile: AppProfile) -> Result<(), String> {
        profile.validate().map_err(|error| error.to_string())?;
        profile.sync_layout();
        let mut epoch = self
            .profile_write
            .lock()
            .map_err(|error| error.to_string())?;
        if self.safety.stopped() {
            return Err(WORKER_STOPPED.into());
        }
        let updated_epoch = epoch.wrapping_add(1);
        let profile = self.call(move |engine| {
            merge_panel_samples(
                &mut profile,
                engine.machine.profile(),
                engine.picked_sample.as_ref(),
            );
            profile
        })?;
        let runtime_profile = profile.clone();
        crate::startup::save_with_registration(profile.startup.unwrap_or_default(), || {
            self.store.save_then(&profile, || {
                self.call(move |engine| {
                    engine.profile_epoch = updated_epoch;
                    let actions = apply_saved_profile(
                        &mut engine.machine,
                        runtime_profile,
                        &mut engine.picked_sample,
                    );
                    engine.pending_panel = None;
                    engine.dispatch(actions);
                })
                .map_err(std::io::Error::other)
            })
        })
        .map_err(|error| error.to_string())?;
        *epoch = updated_epoch;
        Ok(())
    }

    pub(crate) fn install_panic_hook(&self, app: &AppHandle) {
        let safety = Arc::downgrade(&self.safety);
        let motors = Arc::downgrade(&self.motors);
        let wake = Arc::downgrade(&self.wake);
        let app = app.clone();
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            if let Some(motors) = motors.upgrade() {
                motors.shutdown();
            }
            if let Some(safety) = safety.upgrade() {
                let released = safety.finish_shutdown();
                if let Some(wake) = wake.upgrade() {
                    wake.signal();
                }
                let (code, message) = reason_message(SafetyReason::Panic);
                enqueue_alert(&app, code, message, released);
                crate::diagnostics::record(&app, &format!("panic: {info}"));
            }
            previous(info);
        }));
    }

    pub(crate) fn stop(&self, app: &AppHandle) -> Result<(), String> {
        stop_once(
            &self.shutdown,
            |worker| {
                if let Some(thread) = worker {
                    self.motors.shutdown();
                    self.safety.shutdown();
                    self.wake.signal();
                    let _ = thread.join();
                }
                // Let an IPC save finish its registry/file rollback before releasing the session.
                drop(
                    self.profile_write
                        .lock()
                        .unwrap_or_else(|error| error.into_inner()),
                );
                self.safety.finish_shutdown()
            },
            |released| {
                let _ = app.emit(
                    "watchdog_alert",
                    WatchdogAlert {
                        code: "app_exit".into(),
                        message: release_message("应用退出，已执行输入释放", released),
                    },
                );
            },
        )
    }
}

fn merge_panel_samples(
    profile: &mut AppProfile,
    previous: &AppProfile,
    picked: Option<&PanelSample>,
) {
    let layouts = profile.layouts.as_deref().unwrap_or_default();
    let referenced = |sample: &PanelSample| {
        layouts.iter().any(|layout| {
            layout.id == sample.layout_id
                && layout
                    .coords
                    .values()
                    .any(|c| c.panel_switch_pos == Some(sample.pos))
        })
    };
    let same_point =
        |a: &PanelSample, b: &PanelSample| a.layout_id == b.layout_id && a.pos == b.pos;
    profile.panel_samples.retain(referenced);
    // Older drafts can lack acknowledged samples. Never replace an explicit import.
    for sample in previous.panel_samples.iter().filter(|s| referenced(s)) {
        if !profile.panel_samples.iter().any(|s| same_point(s, sample)) {
            profile.panel_samples.push(sample.clone());
        }
    }
    if let Some(sample) =
        picked.filter(|s| s.layout_id == profile.active_layout_id && referenced(s))
    {
        profile.panel_samples.retain(|s| !same_point(s, sample));
        profile.panel_samples.push(sample.clone());
    }
}

fn apply_saved_profile(
    machine: &mut Machine,
    profile: AppProfile,
    picked: &mut Option<PanelSample>,
) -> Vec<Action> {
    let actions = machine.replace_profile(profile);
    // Consume only after persistence succeeds, so a failed save can be retried.
    *picked = None;
    actions
}

fn write_layouts(
    store: &ProfileStore,
    current_epoch: &Mutex<u64>,
    snapshots: mpsc::Receiver<(u64, AppProfile)>,
    report_error: impl Fn(std::io::Error),
) {
    while let Ok(first) = snapshots.recv() {
        let (epoch, profile) = snapshots.try_iter().last().unwrap_or(first);
        let result = {
            let current = current_epoch
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            if epoch != *current {
                continue;
            }
            store.save(&profile)
        };
        if let Err(error) = result {
            report_error(error);
        }
    }
}

#[derive(Clone, serde::Serialize)]
struct WatchdogAlert {
    code: String,
    message: String,
}

fn enqueue_alert(app: &AppHandle, code: &str, message: &str, released: bool) {
    post(
        app,
        "watchdog_alert",
        WatchdogAlert {
            code: code.into(),
            message: release_message(message, released),
        },
    );
}

fn release_message(message: &str, released: bool) -> String {
    if released {
        message.into()
    } else {
        format!("{message}。Windows 拒绝了部分释放事件")
    }
}

// Wry may block a cross-thread eval while the UI is busy. Schedule emits on the UI thread.
fn post<T: serde::Serialize + Clone + Send + 'static>(
    app: &AppHandle,
    event: &'static str,
    payload: T,
) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = handle.emit(event, payload);
    });
}

#[derive(Default)]
struct RepeatPhase {
    last: Option<(bool, u64)>,
    fraction: f64,
}

impl RepeatPhase {
    fn pulse(
        &mut self,
        input: f64,
        now_ms: u64,
        config: &KeyRepeatConfig,
        curve: &StickCurveConfig,
        scale: f64,
    ) -> bool {
        if input.abs() <= curve.deadzone {
            *self = Self::default();
            return false;
        }
        let positive = input > 0.0;
        let Some((previous, last_ms)) = self.last.replace((positive, now_ms)) else {
            return true;
        };
        if previous != positive {
            *self = Self::default();
            return false;
        }
        let magnitude = (input.abs() - curve.deadzone) / (1.0 - curve.deadzone);
        let u = response_ratio(magnitude, curve);
        let rate = ((config.min_rate_hz + (config.max_rate_hz - config.min_rate_hz) * u) * scale)
            .min(60.0);
        let cycles = self.fraction + rate * (now_ms.saturating_sub(last_ms) as f64 / 1000.0);
        if cycles >= 1.0 {
            // Emit at most one chord per polling tick and discard overdue whole cycles.
            self.fraction = if cycles.is_finite() {
                cycles.fract()
            } else {
                0.0
            };
            true
        } else {
            self.fraction = cycles;
            false
        }
    }
}

const PANEL_SAMPLE_DELAY: Duration = Duration::from_millis(120);

fn poll_panel_sample(
    focused: bool,
    now: Instant,
    due: Instant,
    read: impl FnOnce() -> Option<[u8; 3]>,
) -> Result<Option<[u8; 3]>, WatchdogAlert> {
    if focused {
        if now < due {
            return Ok(None);
        }
        if let Some(rgb) = read() {
            return Ok(Some(rgb));
        }
    }
    Err(WatchdogAlert {
        code: "panel_sample_failed".into(),
        message: "切页图标激活态采样中断，请在点击后保持达芬奇前台约 0.2 秒重试。".into(),
    })
}

struct PanelCheck {
    hwnd: usize,
    pid: u32,
    pos: RelativePoint,
    rgb: [u8; 3],
    reply: mpsc::Sender<bool>,
}

fn panel_worker() -> mpsc::SyncSender<PanelCheck> {
    let (tx, rx) = mpsc::sync_channel::<PanelCheck>(3);
    thread::spawn(move || {
        for check in rx {
            let matches = Target::foreground()
                .filter(|target| target.hwnd.0 as usize == check.hwnd && target.pid == check.pid)
                .and_then(|target| target.panel_color(check.pos))
                .is_some_and(|rgb| rgb.iter().zip(check.rgb).all(|(a, b)| a.abs_diff(b) <= 16));
            let _ = check.reply.send(matches);
        }
    });
    tx
}

#[derive(Default)]
struct Axis {
    filter: SnapbackFilter,
    repeat: RepeatPhase,
    needs_neutral: bool,
    centered_at: Option<u64>,
    pushing_blocked_slot: bool,
    panel_reply: Option<mpsc::Receiver<bool>>,
}

impl Axis {
    fn repeat_keys<'a>(
        &mut self,
        raw: Vector,
        now_ms: u64,
        config: &'a KeyRepeatConfig,
        curve: &StickCurveConfig,
        scale: f64,
    ) -> Option<&'a [String]> {
        let input = match config.axis.unwrap_or_default() {
            RepeatAxis::X => raw.x,
            RepeatAxis::Y => raw.y,
        };
        if !self.accept(input.abs() <= curve.deadzone) {
            return None;
        }
        let filtered = self
            .filter
            .sample(
                Vector { x: input, y: 0.0 },
                now_ms,
                curve.snapback_window_ms,
            )
            .input
            .x;
        if !self.repeat.pulse(filtered, now_ms, config, curve, scale) {
            return None;
        }
        Some(if filtered > 0.0 {
            &config.positive_keys
        } else {
            &config.negative_keys
        })
    }

    fn panel_ready(
        &mut self,
        worker: &mpsc::SyncSender<PanelCheck>,
        target: Target,
        sample: &PanelSample,
    ) -> bool {
        if let Some(rx) = &self.panel_reply {
            match rx.try_recv() {
                Ok(true) => {
                    self.panel_reply = None;
                    return true;
                }
                Err(mpsc::TryRecvError::Empty) => return false,
                _ => self.rearm(),
            }
        } else {
            let (reply, rx) = mpsc::channel();
            let job = PanelCheck {
                hwnd: target.hwnd.0 as usize,
                pid: target.pid,
                pos: sample.pos,
                rgb: sample.rgb,
                reply,
            };
            if worker.try_send(job).is_ok() {
                self.panel_reply = Some(rx);
            } else {
                self.rearm();
            }
        }
        false
    }

    fn rearm(&mut self) {
        self.panel_reply = None;
        self.repeat = RepeatPhase::default();
        self.needs_neutral = true;
        self.centered_at = None;
    }

    fn accept(&mut self, neutral: bool) -> bool {
        if neutral {
            self.panel_reply = None;
            self.needs_neutral = false;
        }
        !self.needs_neutral
    }
}

struct TelemetryTimer {
    due: Instant,
    sleeping: bool,
}

impl TelemetryTimer {
    fn tick(&mut self, now: Instant, presented: impl FnOnce() -> bool) -> bool {
        if now < self.due {
            return false;
        }
        self.due = now + TELEMETRY_PERIOD;
        self.sleeping = !presented();
        !self.sleeping
    }

    fn deadline(&self) -> Option<Instant> {
        // While hidden, piggyback on controller polls without adding timer wakeups.
        (!self.sleeping).then_some(self.due)
    }
}

pub(crate) struct Engine {
    app: AppHandle,
    machine: Machine,
    profile_epoch: u64,
    coordinate_revision: u64,
    pick_epoch: Arc<AtomicU64>,
    pick_started: u32,
    pending_panel: Option<(Instant, Target, RelativePoint, u32, u32)>,
    picked_sample: Option<PanelSample>,
    ordered_macro: Option<u64>,
    layout_tx: mpsc::Sender<(u64, AppProfile)>,
    xinput: XInput,
    edges: ControllerEdges,
    connected: bool,
    focus: FocusTracker,
    target: Option<Target>,
    inspection_viewer: bool,
    safety: Arc<InputSafety>,
    executor: Executor,
    overlays: OverlayWindows,
    axes: [Axis; 3],
    panel_worker: mpsc::SyncSender<PanelCheck>,
    was_virtual: bool,
    next_blocked_alert_ms: u64,
    moving: bool,
    last_state: Option<RuntimeState>,
    latest_telemetry: (ControllerSample, Vector),
    telemetry: Option<TelemetryTimer>,
    telemetry_generation: Arc<AtomicU64>,
}

impl Engine {
    fn new(
        app: AppHandle,
        machine: Machine,
        focus: FocusTracker,
        safety: Arc<InputSafety>,
        overlays: OverlayWindows,
        motors: Arc<Motors>,
        layout_tx: mpsc::Sender<(u64, AppProfile)>,
    ) -> Self {
        Self {
            app,
            machine,
            layout_tx,
            profile_epoch: 0,
            coordinate_revision: 0,
            pick_epoch: Default::default(),
            pick_started: 0,
            pending_panel: None,
            picked_sample: None,
            ordered_macro: None,
            focus,
            overlays,
            xinput: XInput::new(motors),
            next_blocked_alert_ms: 0,
            edges: ControllerEdges::default(),
            connected: false,
            target: None,
            inspection_viewer: false,
            executor: Executor::new(Arc::clone(&safety)),
            safety,
            axes: Default::default(),
            panel_worker: panel_worker(),
            was_virtual: false,
            moving: false,
            last_state: None,
            latest_telemetry: (ControllerSample::default(), Vector::ZERO),
            telemetry: None,
            telemetry_generation: Arc::new(AtomicU64::new(0)),
        }
    }

    fn run(
        &mut self,
        clock: &PollClock,
        physical: &PhysicalInput,
        wake: &WakeEvent,
        inbox: &mpsc::Receiver<Job>,
        activate: &crate::instance::Signal,
    ) -> windows::core::Result<()> {
        let started = Instant::now();
        let mut next_poll = started;
        let mut last_ms = 0;
        let mut pointer_since_poll = false;
        while !self.safety.stopped() {
            let now = Instant::now();
            let now_ms = now.duration_since(started).as_millis() as u64;
            if activate.requested() {
                let app = self.app.clone();
                let _ = self.app.run_on_main_thread(move || show_main(&app));
            }
            for _ in 0..16 {
                match inbox.try_recv() {
                    Ok(job) if !self.safety.stopped() => job(self),
                    Ok(_) | Err(mpsc::TryRecvError::Disconnected) => return Ok(()),
                    Err(mpsc::TryRecvError::Empty) => break,
                }
            }

            let input = physical.drain();
            self.update_foreground(now_ms, input.foreground);
            let manual_pointer =
                self.target.is_some() && (input.moved || input.left_click.is_some());
            pointer_since_poll |= manual_pointer;
            if self.safety.releases_pending() {
                self.safety.release_all();
            }
            if self.machine.calibration_target().is_some() {
                if input.escape {
                    self.cancel_coord_pick();
                } else if let Some((due, target, pos, w, h)) = self.pending_panel {
                    let focused = self.target == Some(target)
                        && !input.foreground.visited_other_window(target.hwnd);
                    match poll_panel_sample(focused, now, due, || target.panel_color(pos)) {
                        Ok(None) => {}
                        Ok(Some(rgb)) => {
                            self.pending_panel = None;
                            self.picked_sample = Some(PanelSample {
                                layout_id: self.machine.profile().active_layout_id.clone(),
                                pos,
                                rgb,
                            });
                            if let Some(action) = self.machine.pick_coordinate(pos, w, h) {
                                self.dispatch(vec![action]);
                            }
                        }
                        Err(alert) => {
                            post(&self.app, "watchdog_alert", alert);
                            self.cancel_coord_pick();
                        }
                    }
                } else if let Some(point) = input
                    .left_click
                    .filter(|_| (input.click_time.wrapping_sub(self.pick_started) as i32) > 0)
                {
                    if let Some(rect) = self
                        .target
                        .filter(|target| target.hits_editing_client(point))
                        .and_then(Target::client_rect)
                    {
                        if let Some(relative) = rect.relative_point(point) {
                            if self
                                .machine
                                .calibration_target()
                                .is_some_and(|t| t.target_id.ends_with("::panelSwitchPos"))
                            {
                                // The calibration UI persists relative points to four decimals.
                                let rounded = |v: f64| (v * 10000.0).round() / 10000.0;
                                let relative = RelativePoint {
                                    rel_x: rounded(relative.rel_x),
                                    rel_y: rounded(relative.rel_y),
                                };
                                self.pending_panel = self.target.map(|t| {
                                    (
                                        now + PANEL_SAMPLE_DELAY,
                                        t,
                                        relative,
                                        rect.width,
                                        rect.height,
                                    )
                                });
                            } else if let Some(action) =
                                self.machine
                                    .pick_coordinate(relative, rect.width, rect.height)
                            {
                                self.dispatch(vec![action]);
                            }
                        }
                    }
                }
            } else if manual_pointer {
                if self.moving
                    || self.axes.iter().any(|axis| axis.repeat.last.is_some())
                    || self.executor.has_activity()
                    || self.machine.has_pending_bindings()
                {
                    let actions = self.machine.physical_mouse_moved();
                    self.dispatch(actions);
                } else {
                    self.reset_axes();
                }
            }

            let actions = self.machine.tick(now_ms);
            self.dispatch(actions);
            if now >= next_poll {
                let sample = self.xinput.poll(now_ms);
                self.xinput.tick_motors(now);
                let motion = self.update_controller(
                    sample,
                    now_ms,
                    (now_ms - last_ms).min(12),
                    std::mem::take(&mut pointer_since_poll),
                );
                self.latest_telemetry = (sample.unwrap_or_default(), motion);
                last_ms = now_ms;
                next_poll += POLL_INTERVAL;
                if next_poll <= now {
                    next_poll = now + POLL_INTERVAL;
                }
            }
            if !self.safety.releases_pending() {
                loop {
                    match self.executor.advance(self.target) {
                        Ok(Progress::Idle) => break,
                        Ok(Progress::VirtualButtonChanged) => self.publish_state(),
                        Ok(Progress::Ordered(step)) => {
                            self.ordered_macro = Some(step.macro_id);
                            let actions = self.machine.run_ordered_step(step);
                            self.dispatch(actions);
                            self.ordered_macro = None;
                        }
                        Err(error) => {
                            self.handle_output(Err(error));
                            break;
                        }
                    }
                }
            }
            self.publish_state();
            self.overlays.follow_cursor();
            self.publish_telemetry();

            let deadline = self
                .executor
                .deadline()
                .into_iter()
                .chain(self.telemetry.as_ref().and_then(TelemetryTimer::deadline))
                .fold(next_poll, Instant::min);
            clock.wait(wake, deadline.saturating_duration_since(Instant::now()))?;
        }
        Ok(())
    }

    pub(crate) fn runtime_state(&self) -> RuntimeState {
        self.machine
            .runtime_state(self.executor.virtual_button_down())
    }

    pub(crate) fn profile(&self) -> AppProfile {
        self.machine.profile().clone()
    }

    pub(crate) fn set_suspended(&mut self, value: bool) -> bool {
        let previous = self.machine.suspended();
        let actions = self.machine.set_suspended(value);
        self.dispatch(actions);
        previous
    }

    pub(crate) fn toggle_suspended(&mut self) {
        self.set_suspended(!self.machine.suspended());
    }

    pub(crate) fn start_coord_pick(&mut self, id: String, label: String) {
        self.cancel_coord_pick();
        self.pick_started = unsafe { windows::Win32::System::SystemInformation::GetTickCount() };
        let actions = self.machine.start_calibration(id, label);
        self.dispatch(actions);
    }

    pub(crate) fn cancel_coord_pick(&mut self) {
        self.pick_epoch.fetch_add(1, Ordering::SeqCst);
        self.pending_panel = None;
        self.picked_sample = None;
        self.machine.cancel_calibration();
    }

    pub(crate) fn set_telemetry_enabled(&mut self, enabled: bool) {
        if enabled != self.telemetry.is_some() {
            self.telemetry_generation.fetch_add(1, Ordering::SeqCst);
            self.telemetry = enabled.then(|| TelemetryTimer {
                due: Instant::now(),
                sleeping: false,
            });
        }
    }

    fn publish_telemetry(&mut self) {
        let main = self.overlays.main;
        if !self
            .telemetry
            .as_mut()
            .is_some_and(|timer| timer.tick(Instant::now(), || main.is_presented()))
        {
            return;
        }
        let generation = Arc::clone(&self.telemetry_generation);
        let epoch = generation.load(Ordering::SeqCst);
        let app = self.app.clone();
        let (sample, motion) = self.latest_telemetry;
        let payload = frame(sample, motion, self.edges.pressed_buttons());
        let _ = self.app.run_on_main_thread(move || {
            if generation.load(Ordering::SeqCst) == epoch && main.is_presented() {
                let _ = app.emit_to("main", "telemetry_frame", payload);
            }
        });
    }

    fn publish_state(&mut self) {
        let state = self.runtime_state();
        self.overlays.sync(
            &state,
            self.target,
            self.machine.profile().hud_position.unwrap_or_default(),
        );
        if self.last_state.as_ref() != Some(&state) {
            post(&self.app, "state_changed", state.clone());
            self.last_state = Some(state);
        }
    }

    fn update_foreground(&mut self, now_ms: u64, changes: ForegroundChanges) {
        let previous = self.target;
        let (target, mismatch) = self.focus.refresh(now_ms);
        let target = target.filter(|candidate| {
            !self.focus.fullscreen_viewer
                || (previous.is_some_and(|old| old.pid == candidate.pid)
                    && (self.machine.axes_locked()
                        || (self.inspection_viewer && self.executor.has_hold())))
        });
        if let Some(previous) = previous {
            if target.is_none_or(|new| new.pid != previous.pid)
                || changes.left_process(previous.pid)
                || (target == Some(previous)
                    && changes.visited_other_window(previous.hwnd)
                    && !self.machine.axes_locked()
                    && !self.inspection_viewer)
                || (target != Some(previous)
                    && !self.machine.axes_locked()
                    && !self.inspection_viewer
                    && !self.focus.fullscreen_viewer)
            {
                self.target = None;
                let actions = self.machine.set_focus(false);
                self.dispatch(actions);
            } else if target != Some(previous) {
                // Full-screen Resolve windows can change HWND in the same process.
                // Keyboard macros continue, but a drag belongs to its original client area.
                self.target = target;
                self.reset_axes();
                let release = self.machine.release_virtual_hold();
                self.dispatch(release);
                let owner = self.machine.cursor_lock_owner();
                let actions = self.machine.release_drag(owner);
                self.dispatch(actions);
            }
        }
        self.inspection_viewer = self.focus.fullscreen_viewer && target.is_some();
        self.safety.set_resolve_active(target.is_some());
        let entering = self.target.is_none() && target.is_some();
        self.target = target;
        let actions = self.machine.set_focus(target.is_some());
        self.dispatch(actions);
        let actions = self.machine.set_uipi_mismatch(mismatch);
        if actions.is_empty() && entering && mismatch {
            self.feedback(Feedback::Safety);
        }
        self.dispatch(actions);
    }

    fn update_controller(
        &mut self,
        sample: Option<ControllerSample>,
        now_ms: u64,
        elapsed_ms: u64,
        manual_pointer: bool,
    ) -> Vector {
        let connected = sample.is_some();
        if connected != self.connected {
            self.connected = connected;
            let actions = self.machine.set_connected(connected);
            self.dispatch(actions);
            let app = self.app.clone();
            let _ = self.app.run_on_main_thread(move || {
                crate::diagnostics::record(
                    &app,
                    if connected {
                        "手柄已连接"
                    } else {
                        "手柄已断开"
                    },
                );
            });
            self.reset_axes();
            if let Some(sample) = sample {
                self.edges.begin(sample);
                if self.focused_uipi_block() {
                    self.feedback(Feedback::Safety);
                }
            } else {
                self.edges = ControllerEdges::default();
            }
        }
        let Some(sample) = sample else {
            return Vector::ZERO;
        };
        for (key, pressed) in self.edges.update(sample) {
            let actions = if manual_pointer {
                self.machine.pointer_button(key, pressed, now_ms)
            } else {
                self.machine.button(key, pressed, now_ms)
            };
            self.dispatch(actions);
        }
        if manual_pointer || self.safety.releases_pending() {
            Vector::ZERO
        } else {
            self.update_axes(sample, now_ms, elapsed_ms)
        }
    }

    fn update_axes(&mut self, sample: ControllerSample, now_ms: u64, elapsed_ms: u64) -> Vector {
        let virtual_cursor = self.machine.virtual_cursor_enabled();
        if virtual_cursor != self.was_virtual {
            self.reset_axes();
            self.executor.clear_virtual_motion();
            self.was_virtual = virtual_cursor;
        }
        let raw = [
            sample.left,
            sample.right,
            Vector {
                x: sample.rt - sample.lt,
                y: 0.0,
            },
        ];
        let mut motion = [Vector::ZERO; 3];
        for (index, owner) in OWNERS.into_iter().enumerate() {
            if let Some((config, curve, scale)) = self.machine.repeat_settings(owner) {
                let axis = &mut self.axes[index];
                if let Some(keys) = axis.repeat_keys(raw[index], now_ms, config, curve, scale) {
                    if let Some(target) = self.target {
                        match self.executor.repeat_chord(target, keys) {
                            Ok(true) => {}
                            // Retry on the next live sample without queuing a stale chord.
                            Ok(false) => axis.repeat = RepeatPhase::default(),
                            Err(error) => self.handle_output(Err(error)),
                        }
                    }
                }
                continue;
            }
            let Some((curve, scale)) = self.machine.axis_settings(owner) else {
                let pushed = self
                    .machine
                    .blocked_anchor_deadzone(owner)
                    .is_some_and(|deadzone| {
                        normalize_deadzone(raw[index], deadzone) != Vector::ZERO
                    });
                if pushed
                    && !self.axes[index].pushing_blocked_slot
                    && now_ms >= self.next_blocked_alert_ms
                {
                    self.feedback(Feedback::Safety);
                    self.next_blocked_alert_ms = now_ms.saturating_add(500);
                }
                self.axes[index].pushing_blocked_slot = pushed;
                self.axes[index].rearm();
                let actions = self.machine.release_drag(owner);
                self.dispatch(actions);
                continue;
            };
            let axis = &mut self.axes[index];
            axis.pushing_blocked_slot = false;
            let neutral = if owner == CursorLockOwner::Trigger {
                sample.lt.max(sample.rt) <= curve.deadzone
            } else {
                normalize_deadzone(raw[index], curve.deadzone) == Vector::ZERO
            };
            if !axis.accept(neutral) {
                continue;
            }
            let filtered = axis
                .filter
                .sample(raw[index], now_ms, curve.snapback_window_ms);
            let velocity = curved_velocity(filtered.input, curve, scale);
            let is_centered = velocity == Vector::ZERO;
            if is_centered || filtered.end_drag {
                axis.panel_reply = None;
                let centered_at = axis.centered_at.get_or_insert(now_ms);
                if filtered.end_drag
                    || now_ms.saturating_sub(*centered_at) >= curve.release_debounce_ms
                {
                    let actions = self.machine.release_drag(owner);
                    self.dispatch(actions);
                    if filtered.end_drag {
                        // Snapback itself gates the rebound even if the origin was crossed between samples.
                        self.axes[index].needs_neutral = false;
                    }
                }
                continue;
            }
            axis.centered_at = None;
            if !virtual_cursor && self.machine.cursor_lock_owner() != owner {
                if let Some(sample) = self.machine.panel_sample(owner) {
                    if !self
                        .target
                        .is_some_and(|t| axis.panel_ready(&self.panel_worker, t, sample))
                    {
                        continue;
                    }
                }
            }
            motion[index] = displacement(
                Vector {
                    x: velocity.x,
                    y: -velocity.y,
                },
                elapsed_ms,
            );
            if !virtual_cursor {
                let actions = self.machine.request_drag(owner);
                self.dispatch(actions);
            }
        }

        self.moving = motion.iter().any(|delta| *delta != Vector::ZERO);
        let output = if virtual_cursor {
            self.target.map_or(Ok(Vector::ZERO), |target| {
                self.executor.move_virtual(target, motion[0])
            })
        } else {
            let current = self.machine.cursor_lock_owner();
            owner_index(current).map_or(Ok(Vector::ZERO), |index| {
                self.executor.move_drag(current, motion[index])
            })
        };
        match output {
            Ok(output) => output,
            Err(error) => {
                self.handle_output(Err(error));
                Vector::ZERO
            }
        }
    }

    fn reset_axes(&mut self) {
        for axis in &mut self.axes {
            axis.rearm();
            axis.filter.reset();
        }
        self.moving = false;
    }

    fn focused_uipi_block(&self) -> bool {
        self.target.is_some() && self.machine.uipi_mismatch()
    }

    fn feedback(&mut self, cue: Feedback) {
        if self.target.is_some() && !self.machine.suspended() && !self.safety.stopped() {
            self.xinput
                .feedback(cue, self.machine.profile().haptics.unwrap_or_default());
        }
    }

    fn dispatch(&mut self, actions: Vec<Action>) {
        let mut actions = actions.into_iter().peekable();
        let mut interrupted = false;
        while let Some(action) = actions.next() {
            let result = match action {
                Action::ReleaseAllInputs(reason) => {
                    interrupted = true;
                    let had_activity = self.executor.has_activity();
                    self.xinput.silence();
                    let can_restore = self.target.is_some()
                        && !matches!(
                            reason,
                            SafetyReason::FocusLost
                                | SafetyReason::UipiMismatch
                                | SafetyReason::Panic
                        );
                    let released = self.executor.interrupt(can_restore);
                    self.reset_axes();
                    let (code, message) = reason_message(reason);
                    enqueue_alert(&self.app, code, message, released);
                    if matches!(
                        reason,
                        SafetyReason::PhysicalMouse
                            | SafetyReason::UipiMismatch
                            | SafetyReason::Calibration
                    ) || (reason == SafetyReason::ProfileChanged && had_activity)
                    {
                        self.feedback(Feedback::Safety);
                    }
                    Ok(())
                }
                Action::Macro(steps) => self.executor.macro_steps(steps),
                Action::ActivateLayout(id) => {
                    self.machine.activate_layout(id);
                    if self
                        .layout_tx
                        .send((self.profile_epoch, self.profile()))
                        .is_err()
                    {
                        self.alert("layout_save_failed", "布局保存线程已停止");
                    }
                    Ok(())
                }
                Action::OrderedStep(step) => {
                    self.executor.ordered_step(step);
                    Ok(())
                }
                Action::StartVirtualHold => {
                    self.executor.start_virtual_hold();
                    Ok(())
                }
                Action::EndVirtualHold => self.executor.end_virtual_hold(),
                Action::HeldMacro { key, restore, body } => {
                    let immediate = !body.iter().any(|action| match action {
                        Action::Macro(steps) => steps
                            .iter()
                            .any(|s| !matches!(s, crate::state::profile::MacroStep::Wait { .. })),
                        Action::MouseDown(_)
                        | Action::StartVirtualHold
                        | Action::OrderedStep(_) => true,
                        _ => false,
                    });
                    self.executor.begin_hold(key, restore, immediate);
                    self.dispatch(body);
                    self.executor.finish_hold();
                    Ok(())
                }
                Action::StartDrag {
                    owner,
                    anchor,
                    panel_switch,
                    horizontal_only,
                    button,
                    handshake_delay_ms,
                } => {
                    self.executor.enqueue_drag(DragRequest {
                        recenter: self.machine.profile().recenter_drag.unwrap_or_default(),
                        owner,
                        anchor,
                        panel_switch,
                        horizontal_only,
                        button,
                        handshake_delay_ms,
                    });
                    Ok(())
                }
                Action::MouseDown(button) => {
                    self.executor.mouse_button(button, true);
                    Ok(())
                }
                Action::MouseUp(button)
                    if !matches!(actions.peek(), Some(Action::ResetAxis(_))) =>
                {
                    self.executor.mouse_button(button, false);
                    Ok(())
                }
                // Machine pairs drag ups with ResetAxis. Cancel the old handshake and release it
                // immediately, before a successor is allowed to warp the cursor.
                Action::MouseUp(_) => Ok(()),
                Action::CancelRepeat(owner) => {
                    if let Some(index) = owner_index(owner) {
                        self.axes[index].rearm();
                        self.axes[index].filter.reset();
                    }
                    Ok(())
                }
                Action::ResetAxis(owner) => {
                    if let Some(index) = owner_index(owner) {
                        self.axes[index].rearm();
                    }
                    self.executor.stop_drag(owner, self.target, !interrupted)
                }
                Action::OpenMainWindow => {
                    let app = self.app.clone();
                    let _ = self.app.run_on_main_thread(move || show_main(&app));
                    Ok(())
                }
                Action::CoordPicked(pick) => {
                    let epoch = self.pick_epoch.clone();
                    let expected = epoch.load(Ordering::SeqCst);
                    let app = self.app.clone();
                    let _ = self.app.run_on_main_thread(move || {
                        if epoch.load(Ordering::SeqCst) == expected {
                            let _ = app.emit("coord_picked", pick);
                        }
                    });
                    Ok(())
                }
            };
            if result.is_err() {
                self.handle_output(result);
                break;
            }
        }
        if self.coordinate_revision != self.machine.coordinate_revision {
            for axis in &mut self.axes {
                if axis.panel_reply.is_some() {
                    axis.rearm();
                }
            }
            self.executor.invalidate_points(self.ordered_macro);
            self.coordinate_revision = self.machine.coordinate_revision;
        }
        if let Some(cue) = self.machine.feedback.take() {
            self.feedback(cue);
        }
    }

    fn handle_output(&mut self, result: Result<(), OutputError>) {
        match result {
            Ok(()) => {}
            Err(OutputError::AnchorAtEdge) => {
                let actions = self.machine.physical_mouse_moved();
                self.dispatch(actions);
                self.alert(
                    "anchor_at_edge",
                    "锚点在边界上，向外无拖拽行程。请将锚点向控件内侧移动后重新标定。",
                );
            }
            Err(OutputError::PointerMiss) => {
                let actions = self.machine.physical_mouse_moved();
                self.dispatch(actions);
            }
            Err(OutputError::FocusChanged) => {
                self.target = None;
                let actions = self.machine.set_focus(false);
                self.dispatch(actions);
                self.safety.set_resolve_active(false);
            }
            Err(OutputError::Stopped) => {
                self.executor.discard();
            }
            Err(OutputError::Failed(message)) => {
                // An ordinary failure may leave independent outer holds to unwind.
                // A failed recovery must not enter an endless retry loop.
                let restore = self.target.is_some() && !self.executor.restoring();
                let released = self.executor.interrupt(restore);
                self.reset_axes();
                self.machine.emergency_stop();
                self.xinput.silence();
                enqueue_alert(&self.app, "output_failed", &message, released);
            }
        }
    }

    fn alert(&self, code: &str, message: &str) {
        enqueue_alert(&self.app, code, message, !self.safety.releases_pending());
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.xinput.silence();
        self.safety.finish_shutdown();
        if self
            .last_state
            .as_ref()
            .is_some_and(|state| state.is_virtual_mouse_down)
        {
            self.machine.emergency_stop();
            self.executor.discard();
            post(&self.app, "state_changed", self.runtime_state());
        }
    }
}

fn owner_index(owner: CursorLockOwner) -> Option<usize> {
    OWNERS.iter().position(|&current| current == owner)
}

fn frame(sample: ControllerSample, motion: Vector, pressed_buttons: Vec<String>) -> TelemetryFrame {
    TelemetryFrame {
        raw_lx: sample.left.x,
        raw_ly: sample.left.y,
        raw_rx: sample.right.x,
        raw_ry: sample.right.y,
        raw_lt: sample.lt,
        raw_rt: sample.rt,
        out_dx: motion.x,
        out_dy: motion.y,
        pressed_buttons,
    }
}

fn reason_message(reason: SafetyReason) -> (&'static str, &'static str) {
    match reason {
        SafetyReason::FocusLost => ("focus_lost", "达芬奇失焦，已执行输入释放"),
        SafetyReason::ControllerDisconnected => {
            ("controller_disconnected", "手柄断开，已执行输入释放")
        }
        SafetyReason::PhysicalMouse => ("physical_mouse", "物理鼠标接管，已执行输入释放"),
        SafetyReason::Suspended => ("suspended", "映射已挂起，已执行输入释放"),
        SafetyReason::EmergencyStop => ("emergency_stop", "映射急停，已执行输入释放"),
        SafetyReason::Panic => ("panic", "映射发生异常，已执行输入释放"),
        SafetyReason::Calibration => ("calibration", "进入标定，已执行输入释放"),
        SafetyReason::UipiMismatch => ("uipi_mismatch", "达芬奇权限高于本工具，已执行输入释放"),
        SafetyReason::ProfileChanged => ("profile_changed", "配置已切换，已执行输入释放"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn panel_pick_waits_for_activation_and_alerts_on_focus_loss_or_read_failure() {
        let start = Instant::now();
        let due = start + PANEL_SAMPLE_DELAY;
        let early = start + Duration::from_millis(119);
        assert!(matches!(
            poll_panel_sample(true, early, due, || panic!()),
            Ok(None)
        ));
        assert!(matches!(
            poll_panel_sample(true, due, due, || Some([1, 2, 3])),
            Ok(Some([1, 2, 3]))
        ));
        for alert in [
            poll_panel_sample(false, early, due, || panic!()).unwrap_err(),
            poll_panel_sample(true, due, due, || None).unwrap_err(),
        ] {
            assert_eq!(alert.code, "panel_sample_failed");
            assert!(alert.message.contains("0.2 秒重试"));
        }
    }

    #[test]
    fn saved_pick_is_consumed_once_and_same_point_import_wins() {
        let mut profile = crate::state::profile::default_profile();
        let pos = RelativePoint {
            rel_x: 0.25,
            rel_y: 0.5,
        };
        profile.layouts.as_mut().unwrap()[0]
            .coords
            .get_mut("primary_lift")
            .unwrap()
            .panel_switch_pos = Some(pos);
        profile.sync_layout();
        let mut machine = Machine::new(profile.clone()).unwrap();
        let mut picked = Some(PanelSample {
            layout_id: "default".into(),
            pos,
            rgb: [10; 3],
        });
        merge_panel_samples(&mut profile, machine.profile(), picked.as_ref());
        assert_eq!(profile.panel_samples, [picked.clone().unwrap()]);
        let dir = std::env::temp_dir().join(format!("xd-panel-pick-{}", std::process::id()));
        let store = ProfileStore::in_app_data(&dir);
        let mut invalid = profile.clone();
        invalid.version = 0;
        assert!(store
            .save_then(&invalid, || panic!("failed save cannot apply"))
            .is_err());
        assert!(picked.is_some());
        store
            .save_then(&profile, || {
                apply_saved_profile(&mut machine, profile.clone(), &mut picked);
                Ok(())
            })
            .unwrap();
        assert!(picked.is_none());
        let mut imported = store.load().unwrap();
        assert_eq!(&imported, machine.profile());
        imported.panel_samples[0].rgb = [99; 3];
        merge_panel_samples(&mut imported, machine.profile(), picked.as_ref());
        assert_eq!(imported.panel_samples.len(), 1);
        assert_eq!(imported.panel_samples[0].rgb, [99; 3]);
        std::fs::remove_file(dir.join("profile.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn samples_follow_layout_and_survive_only_while_a_slot_references_them() {
        let mut profile = crate::state::profile::default_profile();
        let pos = RelativePoint {
            rel_x: 0.1,
            rel_y: 0.2,
        };
        let layouts = profile.layouts.as_mut().unwrap();
        for coords in layouts[0].coords.values_mut().take(2) {
            coords.panel_switch_pos = Some(pos);
        }
        layouts[1].coords = layouts[0].coords.clone();
        for layout in layouts.iter().take(2) {
            profile.panel_samples.push(PanelSample {
                layout_id: layout.id.clone(),
                pos,
                rgb: [1; 3],
            });
        }
        let previous = profile.clone();
        profile.layouts.as_mut().unwrap().remove(1);
        profile.layouts.as_mut().unwrap()[0]
            .coords
            .values_mut()
            .next()
            .unwrap()
            .panel_switch_pos = None;
        merge_panel_samples(&mut profile, &previous, None);
        assert_eq!(profile.panel_samples, previous.panel_samples[..1]);
        profile.panel_samples.clear();
        merge_panel_samples(&mut profile, &previous, None);
        assert_eq!(profile.panel_samples, previous.panel_samples[..1]);
        for coords in profile.layouts.as_mut().unwrap()[0].coords.values_mut() {
            coords.panel_switch_pos = None;
        }
        merge_panel_samples(&mut profile, &previous, previous.panel_samples.first());
        assert!(profile.panel_samples.is_empty());
    }

    #[test]
    fn telemetry_sleeps_without_extra_wakeups_and_resumes_at_30hz() {
        let start = Instant::now();
        let mut timer = TelemetryTimer {
            due: start,
            sleeping: false,
        };
        assert!(timer.tick(start, || true));
        assert_eq!(timer.deadline(), Some(start + TELEMETRY_PERIOD));
        assert!(!timer.tick(start + Duration::from_millis(33), || panic!("too early")));
        for n in 1..=3 {
            assert!(!timer.tick(start + n * TELEMETRY_PERIOD, || false));
            assert_eq!(timer.deadline(), None);
        }
        let restored = start + 4 * TELEMETRY_PERIOD;
        assert!(timer.tick(restored, || true));
        assert_eq!(timer.deadline(), Some(restored + TELEMETRY_PERIOD));
        assert!(!timer.tick(restored, || true));
    }

    #[test]
    fn shutdown_retries_failures_but_success_only_notifies_once() {
        let state = Mutex::new(Shutdown {
            worker: Some(thread::spawn(|| {})),
            released: false,
        });
        let mut alerts = vec![];
        assert!(stop_once(
            &state,
            |worker| {
                worker.unwrap().join().unwrap();
                false
            },
            |ok| alerts.push(ok)
        )
        .is_err());
        for _ in 0..3 {
            stop_once(
                &state,
                |worker| {
                    assert!(worker.is_none());
                    true
                },
                |ok| alerts.push(ok),
            )
            .unwrap();
        }
        assert_eq!(alerts, [false, true]);
    }

    #[test]
    fn pending_panel_check_is_one_shot_and_neutral_discards_the_reply() {
        let (worker, jobs) = mpsc::sync_channel(1);
        let mut axis = Axis::default();
        let t = Target {
            hwnd: Default::default(),
            pid: 0,
        };
        let sample = PanelSample {
            layout_id: "default".into(),
            pos: RelativePoint {
                rel_x: 0.5,
                rel_y: 0.5,
            },
            rgb: [128; 3],
        };
        assert!(!axis.panel_ready(&worker, t, &sample));
        let job = jobs.try_recv().unwrap();
        assert!(!axis.panel_ready(&worker, t, &sample));
        assert!(jobs.try_recv().is_err());
        axis.accept(true);
        assert!(job.reply.send(true).is_err());
        assert!(!axis.panel_ready(&worker, t, &sample));
        jobs.try_recv().unwrap().reply.send(false).unwrap();
        assert!(!axis.panel_ready(&worker, t, &sample));
        assert!(!axis.accept(false));
        assert!(axis.accept(true));
        assert!(!axis.panel_ready(&worker, t, &sample));
        jobs.try_recv().unwrap().reply.send(true).unwrap();
        assert!(axis.panel_ready(&worker, t, &sample));
    }

    #[test]
    fn repeat_samples_only_the_selected_axis_and_suppresses_its_rebound() {
        let mut config = KeyRepeatConfig {
            negative_keys: vec!["Left".into()],
            positive_keys: vec!["Right".into()],
            min_rate_hz: 2.0,
            max_rate_hz: 10.0,
            axis: None,
        };
        let curve = StickCurveConfig::default();
        for direction in [None, Some(RepeatAxis::Y)] {
            config.axis = direction;
            let raw = |value| match direction {
                None => Vector { x: value, y: 1.0 },
                Some(_) => Vector { x: 1.0, y: value },
            };
            let mut axis = Axis::default();
            let mut sample = |v, ms| axis.repeat_keys(raw(v), ms, &config, &curve, 1.0);
            assert!(sample(0.1, 0).is_none());
            assert_eq!(sample(0.9, 4), Some(config.positive_keys.as_slice()));
            assert!(sample(0.0, 8).is_none());
            assert!(sample(-0.25, 12).is_none());
            assert_eq!(sample(-0.25, 53), Some(config.negative_keys.as_slice()));
            axis.rearm();
            assert!(axis
                .repeat_keys(raw(-0.9), 100, &config, &curve, 1.0)
                .is_none());
        }
    }

    #[test]
    fn repeat_phase_tracks_deflection_curve_scale_and_gesture_boundaries() {
        use crate::state::profile::CurveControlPoint;
        let config = KeyRepeatConfig {
            negative_keys: vec!["Left".into()],
            positive_keys: vec!["Right".into()],
            min_rate_hz: 2.0,
            max_rate_hz: 10.0,
            axis: None,
        };
        let curve = StickCurveConfig {
            deadzone: 0.2,
            control_points: Some(vec![CurveControlPoint { x: 0.5, y: 0.25 }]),
            ..Default::default()
        };
        let mut phase = RepeatPhase::default();
        let mut pulse = |x, ms, scale| phase.pulse(x, ms, &config, &curve, scale);
        assert!(!pulse(0.2, 0, 1.0));
        assert!(pulse(0.6, 1, 1.0)); // first crossing, four pulses per second
        assert!(!pulse(0.6, 250, 1.0));
        assert!(pulse(0.6, 252, 1.0));
        assert!(!pulse(1.0, 350, 1.0));
        assert!(pulse(1.0, 352, 1.0));
        assert!(!pulse(1.0, 550, 0.5));
        assert!(pulse(1.0, 553, 0.5));
        assert!(!pulse(1.0, 640, 1.0));
        assert!(!pulse(-1.0, 641, 1.0)); // discard positive remainder
        assert!(pulse(-1.0, 645, 1.0));
        assert!(!pulse(-1.0, 740, 1.0));
        assert!(!pulse(0.0, 741, 1.0));
        assert!(!pulse(0.0, 3000, 1.0));
        assert!(pulse(-1.0, 3001, 1.0));
        assert!(pulse(-1.0, 6001, 1.0)); // overdue cycles do not spill into later ticks
        assert!(!pulse(-1.0, 6005, 1.0));
    }

    #[test]
    fn layout_writer_drains_latest_switch_and_rejects_stale_profile_snapshots() {
        let dir = std::env::temp_dir().join(format!("elite2-layout-writer-{}", std::process::id()));
        let store = ProfileStore::in_app_data(&dir);
        let epoch = Mutex::new(1);
        let mut profile = crate::state::profile::default_profile();
        let (tx, rx) = mpsc::channel();
        for id in ["gallery_open", "scopes_open"] {
            profile.active_layout_id = id.into();
            profile.sync_layout();
            tx.send((1, profile.clone())).unwrap();
        }
        drop(tx);
        write_layouts(&store, &epoch, rx, |err| panic!("{err}"));
        assert_eq!(store.load().unwrap(), profile);

        // A full profile import finished while an old controller save was pending.
        let (tx, rx) = mpsc::channel();
        tx.send((0, crate::state::profile::default_profile()))
            .unwrap();
        drop(tx);
        write_layouts(&store, &epoch, rx, |err| panic!("{err}"));
        assert_eq!(store.load().unwrap(), profile);
        std::fs::remove_file(dir.join("profile.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn a_preempted_axis_cannot_steal_back_the_lock_until_it_returns_to_neutral() {
        let mut axis = Axis::default();
        assert!(axis.accept(false));
        axis.rearm();
        assert!(!axis.accept(false));
        assert!(!axis.accept(false));
        assert!(axis.accept(true));
        assert!(axis.accept(false));
    }
}
