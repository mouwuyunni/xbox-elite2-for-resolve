use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::POINT,
    UI::{
        Input::KeyboardAndMouse::*,
        WindowsAndMessaging::{GetCursorPos, SetCursorPos},
    },
};

use crate::{
    input::curve::Vector,
    resolve::Target,
    state::{
        machine::OrderedStep,
        profile::{MacroStep, MouseButton, RelativePoint},
        runtime::CursorLockOwner,
    },
};

#[derive(Debug)]
pub(crate) enum OutputError {
    FocusChanged,
    PointerMiss,
    Stopped,
    Failed(String),
}

type OutputResult<T> = Result<T, OutputError>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ScanCode {
    code: u16,
    extended: bool,
}

impl ScanCode {
    fn from_virtual_key(vk: u16) -> Option<Self> {
        let scan = unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC_EX) };
        let code = (scan & 0xff) as u16;
        let prefix = scan >> 8;
        // Some layouts return the base scan for dedicated navigation keys. E0
        // distinguishes them from the corresponding numeric-pad keys.
        let extended = prefix == 0xe0
            || matches!(
                VIRTUAL_KEY(vk),
                VK_HOME
                    | VK_END
                    | VK_PRIOR
                    | VK_NEXT
                    | VK_INSERT
                    | VK_DELETE
                    | VK_LEFT
                    | VK_RIGHT
                    | VK_UP
                    | VK_DOWN
                    | VK_RCONTROL
                    | VK_RMENU
                    | VK_LWIN
                    | VK_RWIN
            );
        (code != 0 && matches!(prefix, 0 | 0xe0)).then_some(Self { code, extended })
    }

    fn index(self) -> usize {
        usize::from(self.code) + if self.extended { 256 } else { 0 }
    }

    fn from_index(index: usize) -> Self {
        Self {
            code: (index & 0xff) as u16,
            extended: index >= 256,
        }
    }

    fn input(self, down: bool) -> INPUT {
        let mut flags = KEYEVENTF_SCANCODE;
        if self.extended {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if !down {
            flags |= KEYEVENTF_KEYUP;
        }
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wScan: self.code,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        }
    }
}

#[derive(Default)]
pub(crate) struct InputSafety {
    gate: Mutex<()>,
    stopped: AtomicBool,
    retry_release: AtomicBool,
    keys: [AtomicU64; 8],
    buttons: AtomicU8,
}

impl InputSafety {
    pub(crate) fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    pub(crate) fn mouse_held(&self) -> bool {
        self.buttons.load(Ordering::SeqCst) != 0
    }

    pub(crate) fn releases_pending(&self) -> bool {
        self.retry_release.load(Ordering::SeqCst)
    }

    // Panic can run on the worker while it owns the gate. The atomic ledger stays readable.
    // If a different thread is injecting at the same time, it releases again after the call.
    pub(crate) fn shutdown(&self) -> bool {
        if self.stopped.swap(true, Ordering::SeqCst) {
            return !self.releases_pending();
        }
        let _gate = self.gate.try_lock();
        self.release_unchecked()
    }

    pub(crate) fn release_all(&self) -> bool {
        let _gate = self.gate.lock().unwrap_or_else(|error| error.into_inner());
        self.release_unchecked()
    }

    fn release_unchecked(&self) -> bool {
        let mut inputs = [INPUT::default(); 514];
        let mut codes = [0; 512];
        inputs[0] = button_input(MouseButton::Left, false);
        inputs[1] = button_input(MouseButton::Middle, false);
        let mut count = 2;
        for (word_index, word) in self.keys.iter().enumerate() {
            let mut bits = word.load(Ordering::SeqCst);
            while bits != 0 {
                let bit = bits.trailing_zeros() as usize;
                let index = word_index * 64 + bit;
                codes[count - 2] = index;
                inputs[count] = ScanCode::from_index(index).input(false);
                count += 1;
                bits &= bits - 1;
            }
        }

        let inserted = send(&inputs[..count]);
        if inserted > 0 {
            self.buttons
                .fetch_and(!button_bit(MouseButton::Left), Ordering::SeqCst);
        }
        if inserted > 1 {
            self.buttons
                .fetch_and(!button_bit(MouseButton::Middle), Ordering::SeqCst);
        }
        for &index in &codes[..inserted.saturating_sub(2)] {
            self.update_key(index, false);
        }
        let released = inserted == count;
        self.retry_release.store(!released, Ordering::SeqCst);
        released
    }

    fn update_key(&self, index: usize, down: bool) {
        let mask = 1 << (index % 64);
        let word = &self.keys[index / 64];
        if down {
            word.fetch_or(mask, Ordering::SeqCst);
        } else {
            word.fetch_and(!mask, Ordering::SeqCst);
        }
    }

    fn checked_target(&self, expected: Target, exact_window: bool) -> OutputResult<Target> {
        if self.stopped() || self.releases_pending() {
            return Err(OutputError::Stopped);
        }
        Target::foreground()
            .filter(|active| active.pid == expected.pid && (!exact_window || *active == expected))
            .ok_or(OutputError::FocusChanged)
    }

    fn inject(
        &self,
        target: Target,
        exact_window: bool,
        input: INPUT,
        tracked: Tracked,
    ) -> OutputResult<()> {
        let _gate = self.gate.lock().unwrap_or_else(|error| error.into_inner());
        match tracked {
            Tracked::Key(_, false) | Tracked::Mouse(_, false) => {}
            Tracked::Mouse(_, true) | Tracked::Wheel => {
                self.checked_target(target, true)?;
                require_pointer_hit(target)?;
                self.checked_target(target, true)?;
            }
            _ => {
                self.checked_target(target, exact_window)?;
            }
        }
        if send(&[input]) != 1 {
            return Err(failure("SendInput 未能注入输入"));
        }
        match tracked {
            Tracked::Key(code, down) => self.update_key(code.index(), down),
            Tracked::Mouse(button, true) => {
                self.buttons.fetch_or(button_bit(button), Ordering::SeqCst);
            }
            Tracked::Mouse(button, false) => {
                self.buttons
                    .fetch_and(!button_bit(button), Ordering::SeqCst);
            }
            Tracked::None | Tracked::Wheel => {}
        }
        if self.stopped() {
            self.release_unchecked();
            return Err(OutputError::Stopped);
        }
        Ok(())
    }

    fn key(&self, target: Target, code: ScanCode, down: bool) -> OutputResult<()> {
        self.inject(target, false, code.input(down), Tracked::Key(code, down))
    }

    fn button(
        &self,
        target: Target,
        exact_window: bool,
        button: MouseButton,
        down: bool,
    ) -> OutputResult<()> {
        self.inject(
            target,
            exact_window,
            button_input(button, down),
            Tracked::Mouse(button, down),
        )
    }

    fn move_relative(
        &self,
        target: Target,
        exact_window: bool,
        dx: i32,
        dy: i32,
    ) -> OutputResult<()> {
        self.inject(
            target,
            exact_window,
            mouse_input(MOUSEEVENTF_MOVE | MOUSEEVENTF_MOVE_NOCOALESCE, dx, dy, 0),
            Tracked::None,
        )
    }

    fn scroll(&self, target: Target, delta: i32) -> OutputResult<()> {
        self.inject(
            target,
            false,
            mouse_input(MOUSEEVENTF_WHEEL, 0, 0, delta as u32),
            Tracked::Wheel,
        )
    }

    fn warp(&self, target: Target, point: POINT) -> OutputResult<()> {
        let _gate = self.gate.lock().unwrap_or_else(|error| error.into_inner());
        self.checked_target(target, true)?;
        unsafe { SetCursorPos(point.x, point.y) }
            .map_err(|error| failure(format!("SetCursorPos: {error}")))
    }
}

fn send(inputs: &[INPUT]) -> usize {
    // SendInput can report zero when UIPI blocks it without posting a meaningful last error.
    (unsafe { SendInput(inputs, size_of::<INPUT>() as i32) }) as usize
}

enum Tracked {
    None,
    Wheel,
    Mouse(MouseButton, bool),
    Key(ScanCode, bool),
}

fn button_bit(button: MouseButton) -> u8 {
    match button {
        MouseButton::Left => 1,
        MouseButton::Middle => 2,
    }
}

fn button_input(button: MouseButton, down: bool) -> INPUT {
    let flags = match (button, down) {
        (MouseButton::Left, true) => MOUSEEVENTF_LEFTDOWN,
        (MouseButton::Left, false) => MOUSEEVENTF_LEFTUP,
        (MouseButton::Middle, true) => MOUSEEVENTF_MIDDLEDOWN,
        (MouseButton::Middle, false) => MOUSEEVENTF_MIDDLEUP,
    };
    mouse_input(flags, 0, 0, 0)
}

fn mouse_input(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, mouse_data: u32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: mouse_data,
                dwFlags: flags,
                ..Default::default()
            },
        },
    }
}

pub(crate) fn cursor_position() -> Option<POINT> {
    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point) }.ok().map(|()| point)
}

fn require_pointer_hit(target: Target) -> OutputResult<()> {
    cursor_position()
        .filter(|point| target.hits_editing_client(*point))
        .map(|_| ())
        .ok_or(OutputError::PointerMiss)
}

fn failure(message: impl Into<String>) -> OutputError {
    OutputError::Failed(message.into())
}

/// Fractional motion stays with its gesture, including across stationary samples.
#[derive(Default)]
struct FractionalMotion(Vector);

impl FractionalMotion {
    fn push(&mut self, delta: Vector) -> (i32, i32) {
        fn accumulate(remainder: &mut f64, input: f64) -> i32 {
            if !input.is_finite() {
                return 0;
            }
            let total = (*remainder + input).clamp(f64::from(i32::MIN), f64::from(i32::MAX));
            let pixels = total.trunc() as i32;
            *remainder = total - f64::from(pixels);
            pixels
        }
        (
            accumulate(&mut self.0.x, delta.x),
            accumulate(&mut self.0.y, delta.y),
        )
    }
}

#[derive(Debug)]
enum Stage {
    BeginHold {
        key: String,
        inverse: Vec<MacroStep>,
        applied: bool,
    },
    CloseHold(String),
    FinishHold,
    CommitChord,
    Key(ScanCode, bool),
    Wait(Duration),
    Click(RelativePoint, MouseButton),
    Scroll(i32),
    Button(MouseButton, bool),
    StartDrag(DragRequest),
    Ordered(OrderedStep),
    StartVirtualHold,
}

#[derive(Debug)]
pub(crate) struct DragRequest {
    pub owner: CursorLockOwner,
    pub anchor: RelativePoint,
    pub panel_switch: Option<RelativePoint>,
    pub horizontal_only: bool,
    pub button: MouseButton,
    pub handshake_delay_ms: u64,
}

struct Drag {
    target: Target,
    request: DragRequest,
    origin: POINT,
    phase: DragPhase,
    motion: FractionalMotion,
}

enum DragPhase {
    SwitchingPanel(Instant),
    Handshake(Instant),
    Active,
}

impl DragPhase {
    fn deadline(&self) -> Option<Instant> {
        match self {
            Self::SwitchingPanel(deadline) | Self::Handshake(deadline) => Some(*deadline),
            Self::Active => None,
        }
    }
}

/// Nested holds are ordered by actual execution. Each inverse retains only its
/// outstanding keyboard steps; watchdog recovery never replays pointer or internal actions.
#[derive(Debug)]
struct HeldEffect {
    key: String,
    applied: bool,
    inverse: VecDeque<MacroStep>,
}

#[derive(Clone, Copy)]
enum HoldPhase {
    Opening,
    Closing,
}

pub(crate) enum Progress {
    Idle,
    Ordered(OrderedStep),
    VirtualButtonChanged,
}

pub(crate) struct Executor {
    safety: Arc<InputSafety>,
    queue: VecDeque<Stage>,
    // While the machine handles an ordered step, its generated output goes
    // ahead of this tail. Both queues share the same cancellation boundary.
    continuation: VecDeque<Stage>,
    virtual_button: Option<Target>,
    waiting_until: Option<Instant>,
    drag: Option<Drag>,
    virtual_motion: FractionalMotion,
    holds: Vec<HeldEffect>,
    recording: Option<(usize, HoldPhase)>,
    recovering_only: bool,
}

impl Executor {
    pub(crate) fn new(safety: Arc<InputSafety>) -> Self {
        Self {
            safety,
            queue: VecDeque::new(),
            continuation: VecDeque::new(),
            virtual_button: None,
            waiting_until: None,
            drag: None,
            virtual_motion: FractionalMotion::default(),
            holds: Vec::new(),
            recording: None,
            recovering_only: false,
        }
    }

    pub(crate) fn macro_steps(&mut self, steps: Vec<MacroStep>) -> OutputResult<()> {
        self.recovering_only = false;
        let mut stages = VecDeque::new();
        for step in steps {
            match step {
                MacroStep::KeyChord { keys } => append_chord(&mut stages, &keys)?,
                MacroStep::Wait { ms } => stages.push_back(Stage::Wait(Duration::from_millis(ms))),
                MacroStep::ClickPoint { pos, button } => {
                    stages.push_back(Stage::Click(pos, button))
                }
                MacroStep::Scroll { delta } => stages.push_back(Stage::Scroll(delta)),
                MacroStep::Internal { .. } => return Err(failure("内部指令未由状态机处理")),
            }
        }
        self.queue.append(&mut stages);
        Ok(())
    }

    pub(crate) fn ordered_step(&mut self, step: OrderedStep) {
        self.recovering_only = false;
        self.queue.push_back(Stage::Ordered(step));
    }

    pub(crate) fn virtual_button_down(&self) -> bool {
        self.virtual_button.is_some()
    }

    pub(crate) fn start_virtual_hold(&mut self) {
        self.queue.push_back(Stage::StartVirtualHold);
    }

    pub(crate) fn end_virtual_hold(&mut self) -> OutputResult<()> {
        for queue in [&mut self.queue, &mut self.continuation] {
            queue.retain(|stage| !matches!(stage, Stage::StartVirtualHold));
        }
        if let Some(target) = self.virtual_button.take() {
            self.safety
                .button(target, false, MouseButton::Left, false)?;
        }
        Ok(())
    }

    pub(crate) fn begin_hold(
        &mut self,
        key: String,
        inverse: Option<Vec<MacroStep>>,
        immediate: bool,
    ) {
        self.recovering_only = false;
        self.queue.push_back(match inverse {
            Some(inverse) => Stage::BeginHold {
                key,
                inverse,
                applied: immediate,
            },
            None => Stage::CloseHold(key),
        });
    }

    pub(crate) fn finish_hold(&mut self) {
        self.queue.push_back(Stage::FinishHold);
    }

    fn commit_effect(&mut self, chord: bool) {
        if let Some((index, phase)) = self.recording {
            let hold = &mut self.holds[index];
            match phase {
                HoldPhase::Opening => hold.applied = true,
                HoldPhase::Closing if chord => {
                    // Mark the inverse at primary DOWN, before either key is released.
                    if let Some(i) = hold
                        .inverse
                        .iter()
                        .position(|step| matches!(step, MacroStep::KeyChord { .. }))
                    {
                        hold.inverse.drain(..=i);
                    }
                }
                HoldPhase::Closing => {}
            }
        }
    }

    pub(crate) fn enqueue_drag(&mut self, request: DragRequest) {
        self.recovering_only = false;
        self.queue.push_back(Stage::StartDrag(request));
    }

    pub(crate) fn mouse_button(&mut self, button: MouseButton, down: bool) {
        self.recovering_only = false;
        self.queue.push_back(Stage::Button(button, down));
    }

    pub(crate) fn stop_drag(
        &mut self,
        owner: CursorLockOwner,
        foreground: Option<Target>,
        restore: bool,
    ) -> OutputResult<()> {
        for queue in [&mut self.queue, &mut self.continuation] {
            queue.retain(
                |stage| !matches!(stage, Stage::StartDrag(request) if request.owner == owner),
            );
        }
        if !self
            .drag
            .as_ref()
            .is_some_and(|drag| drag.request.owner == owner)
        {
            return Ok(());
        }
        let drag = self.drag.take().expect("drag owner was checked");
        if matches!(drag.phase, DragPhase::Active) {
            self.safety
                .button(drag.target, false, drag.request.button, false)?;
        }
        if restore && foreground == Some(drag.target) {
            self.safety.warp(drag.target, drag.origin)?;
        }
        Ok(())
    }

    pub(crate) fn restoring(&self) -> bool {
        self.recovering_only
    }

    pub(crate) fn has_activity(&self) -> bool {
        self.drag.is_some()
            || (!self.recovering_only && !self.queue.is_empty())
            || self.safety.mouse_held()
    }

    pub(crate) fn discard(&mut self) {
        self.queue.clear();
        self.continuation.clear();
        self.virtual_button = None;
        self.waiting_until = None;
        self.drag = None;
        self.virtual_motion = FractionalMotion::default();
    }

    pub(crate) fn interrupt(&mut self, restore: bool) -> bool {
        let released = self.safety.release_all();
        self.cancel_pending(restore);
        released
    }

    fn cancel_pending(&mut self, restore: bool) {
        self.discard();
        self.recording = None;
        self.holds.retain(|hold| {
            restore
                && hold.applied
                && hold
                    .inverse
                    .iter()
                    .any(|step| matches!(step, MacroStep::KeyChord { .. }))
        });
        // Snapshot plans without removing the debt. A second interrupt can happen
        // between modifier DOWN and primary DOWN, even after the physical button is up.
        let plans: Vec<_> = self
            .holds
            .iter()
            .rev()
            .map(|hold| (hold.key.clone(), hold.inverse.iter().cloned().collect()))
            .collect();
        for (key, steps) in plans {
            self.begin_hold(key, None, false);
            // Compile each inverse independently. A changed keyboard layout
            // may make one unavailable; outer holds must still be restored.
            let _ = self.macro_steps(steps);
            self.finish_hold();
        }
        self.recovering_only = true;
    }

    pub(crate) fn clear_virtual_motion(&mut self) {
        self.virtual_motion = FractionalMotion::default();
    }

    pub(crate) fn move_drag(
        &mut self,
        owner: CursorLockOwner,
        mut delta: Vector,
    ) -> OutputResult<Vector> {
        let Some(drag) = self
            .drag
            .as_mut()
            .filter(|drag| drag.request.owner == owner && matches!(drag.phase, DragPhase::Active))
        else {
            return Ok(Vector::ZERO);
        };
        if drag.request.horizontal_only {
            delta.y = 0.0;
        }
        let (x, y) = drag.motion.push(delta);
        if x != 0 || y != 0 {
            self.safety.move_relative(drag.target, true, x, y)?;
        }
        Ok(Vector {
            x: f64::from(x),
            y: f64::from(y),
        })
    }

    pub(crate) fn move_virtual(&mut self, target: Target, delta: Vector) -> OutputResult<Vector> {
        let (x, y) = self.virtual_motion.push(delta);
        if x != 0 || y != 0 {
            self.safety.move_relative(target, false, x, y)?;
        }
        Ok(Vector {
            x: f64::from(x),
            y: f64::from(y),
        })
    }

    pub(crate) fn deadline(&self) -> Option<Instant> {
        let drag = self.drag.as_ref().and_then(|drag| drag.phase.deadline());
        let queue = self.waiting_until.filter(|_| !self.queue.is_empty());
        drag.into_iter().chain(queue).min()
    }

    pub(crate) fn advance(&mut self, target: Option<Target>) -> OutputResult<Progress> {
        let safety = Arc::clone(&self.safety);
        let progress = self.advance_with_clock(Instant::now, target, |target, code, down| {
            safety.key(target, code, down)
        })?;
        if matches!(progress, Progress::Ordered(_)) {
            safety.checked_target(target.ok_or(OutputError::FocusChanged)?, false)?;
        }
        Ok(progress)
    }

    fn advance_with_clock(
        &mut self,
        clock: impl Fn() -> Instant,
        target: Option<Target>,
        mut key_output: impl FnMut(Target, ScanCode, bool) -> OutputResult<()>,
    ) -> OutputResult<Progress> {
        self.queue.append(&mut self.continuation);
        let now = clock();
        if let Some(drag) = &mut self.drag {
            match drag.phase {
                DragPhase::SwitchingPanel(deadline) if now >= deadline => {
                    drag.phase = Self::warp_to_anchor(&self.safety, drag.target, &drag.request)?;
                }
                DragPhase::Handshake(deadline) if now >= deadline => {
                    self.safety
                        .button(drag.target, true, drag.request.button, true)?;
                    drag.phase = DragPhase::Active;
                }
                _ => {}
            }
        }
        if self.waiting_until.is_some_and(|until| now < until) {
            return Ok(Progress::Idle);
        }
        self.waiting_until = None;
        while let Some(stage) = self.queue.pop_front() {
            let target = target.ok_or(OutputError::FocusChanged)?;
            match stage {
                Stage::BeginHold {
                    key,
                    inverse,
                    applied,
                } => {
                    let index = self.holds.len();
                    self.holds.push(HeldEffect {
                        key,
                        applied,
                        inverse: inverse
                            .into_iter()
                            .filter(|step| {
                                matches!(step, MacroStep::KeyChord { .. } | MacroStep::Wait { .. })
                            })
                            .collect(),
                    });
                    self.recording = Some((index, HoldPhase::Opening));
                }
                Stage::CloseHold(key) => {
                    self.recording = self
                        .holds
                        .iter()
                        .rposition(|hold| hold.key == key)
                        .map(|i| (i, HoldPhase::Closing));
                }
                Stage::FinishHold => {
                    if let Some((i, HoldPhase::Closing)) = self.recording.take() {
                        self.holds.remove(i);
                    }
                }
                Stage::CommitChord => self.commit_effect(true),
                Stage::Key(code, down) => key_output(target, code, down)?,
                Stage::Wait(duration) => {
                    if !duration.is_zero() {
                        self.waiting_until = Some(after(clock(), duration)?);
                        break;
                    }
                }
                Stage::Click(pos, button) => {
                    self.click_point(target, pos, button)?;
                    self.commit_effect(false);
                }
                Stage::Scroll(delta) => {
                    self.safety.scroll(target, delta)?;
                    self.commit_effect(false);
                }
                Stage::Ordered(step) => {
                    std::mem::swap(&mut self.continuation, &mut self.queue);
                    return Ok(Progress::Ordered(step));
                }
                Stage::StartVirtualHold => {
                    self.safety.button(target, false, MouseButton::Left, true)?;
                    self.commit_effect(false);
                    self.virtual_button = Some(target);
                    return Ok(Progress::VirtualButtonChanged);
                }
                Stage::Button(button, down) => {
                    self.safety.button(target, false, button, down)?;
                    if down {
                        self.commit_effect(false);
                    }
                    if button == MouseButton::Left {
                        self.virtual_button = down.then_some(target);
                        return Ok(Progress::VirtualButtonChanged);
                    }
                }
                Stage::StartDrag(request) => self.begin_drag(target, request)?,
            }
        }
        Ok(Progress::Idle)
    }

    fn begin_drag(&mut self, target: Target, request: DragRequest) -> OutputResult<()> {
        let active = self.safety.checked_target(target, true)?;
        require_pointer_hit(active)?;
        let origin = cursor_position().ok_or_else(|| failure("无法读取当前光标位置"))?;
        let phase = if let Some(switch) = request.panel_switch {
            self.click_point(active, switch, MouseButton::Left)?;
            // Give the panel click time to reach Resolve before moving to the anchor.
            DragPhase::SwitchingPanel(Instant::now() + Duration::from_millis(12))
        } else {
            Self::warp_to_anchor(&self.safety, active, &request)?
        };
        let drag = Drag {
            target: active,
            request,
            origin,
            phase,
            motion: FractionalMotion::default(),
        };
        self.drag = Some(drag);
        Ok(())
    }

    fn warp_to_anchor(
        safety: &InputSafety,
        target: Target,
        request: &DragRequest,
    ) -> OutputResult<DragPhase> {
        let position = target
            .client_rect()
            .and_then(|rect| rect.screen_point(request.anchor))
            .ok_or_else(|| failure("无法换算 Resolve 拖拽锚点"))?;
        if !target.hits_editing_client(position) {
            return Err(OutputError::PointerMiss);
        }
        safety.warp(target, position)?;
        Ok(DragPhase::Handshake(after(
            Instant::now(),
            Duration::from_millis(request.handshake_delay_ms),
        )?))
    }

    fn click_point(
        &self,
        target: Target,
        pos: RelativePoint,
        button: MouseButton,
    ) -> OutputResult<()> {
        let active = self.safety.checked_target(target, true)?;
        let screen = active
            .client_rect()
            .and_then(|rect| rect.screen_point(pos))
            .ok_or_else(|| failure("无法换算 Resolve 点击坐标"))?;
        if !active.hits_editing_client(screen) {
            return Err(OutputError::PointerMiss);
        }
        self.safety.warp(active, screen)?;
        self.safety.button(active, true, button, true)?;
        self.safety.button(active, true, button, false)
    }
}

fn after(now: Instant, duration: Duration) -> OutputResult<Instant> {
    now.checked_add(duration)
        .ok_or_else(|| failure("动作延时超出系统时钟范围"))
}

fn append_chord(queue: &mut VecDeque<Stage>, keys: &[String]) -> OutputResult<()> {
    let mut modifiers = Vec::new();
    let mut primary = Vec::new();
    for key in keys {
        let (vk, modifier) =
            virtual_key(key).ok_or_else(|| failure(format!("未知快捷键 {key}")))?;
        let scan = ScanCode::from_virtual_key(vk)
            .ok_or_else(|| failure(format!("无法转换 {key} 的扫描码")))?;
        let group = if modifier {
            &mut modifiers
        } else {
            &mut primary
        };
        if !group.contains(&scan) {
            group.push(scan);
        }
    }
    for &scan in &modifiers {
        queue.push_back(Stage::Key(scan, true));
    }
    if !primary.is_empty() && !modifiers.is_empty() {
        queue.push_back(Stage::Wait(Duration::from_millis(10)));
    }
    for &scan in &primary {
        queue.push_back(Stage::Key(scan, true));
    }
    queue.push_back(Stage::CommitChord);
    queue.push_back(Stage::Wait(Duration::from_millis(15)));
    for &scan in primary.iter().rev().chain(modifiers.iter().rev()) {
        queue.push_back(Stage::Key(scan, false));
    }
    Ok(())
}

pub(crate) fn supports_key(name: &str) -> bool {
    virtual_key(name)
        .and_then(|(vk, _)| ScanCode::from_virtual_key(vk))
        .is_some()
}

fn virtual_key(key: &str) -> Option<(u16, bool)> {
    let upper = key.trim().to_ascii_uppercase();
    let modifier = match upper.as_str() {
        "CTRL" | "CONTROL" | "LCTRL" => Some(VK_LCONTROL),
        "RCTRL" => Some(VK_RCONTROL),
        "ALT" | "LALT" => Some(VK_LMENU),
        "RALT" | "ALTGR" => Some(VK_RMENU),
        "SHIFT" | "LSHIFT" => Some(VK_LSHIFT),
        "RSHIFT" => Some(VK_RSHIFT),
        "WIN" | "SUPER" | "LWIN" => Some(VK_LWIN),
        "RWIN" => Some(VK_RWIN),
        _ => None,
    };
    if let Some(key) = modifier {
        return Some((key.0, true));
    }
    let vk = match upper.as_str() {
        "SPACE" => VK_SPACE,
        "ENTER" | "RETURN" => VK_RETURN,
        "ESC" | "ESCAPE" => VK_ESCAPE,
        "TAB" => VK_TAB,
        "BACKSPACE" => VK_BACK,
        "DELETE" | "DEL" => VK_DELETE,
        "INSERT" | "INS" => VK_INSERT,
        "HOME" => VK_HOME,
        "END" => VK_END,
        "UP" | "ARROWUP" => VK_UP,
        "DOWN" | "ARROWDOWN" => VK_DOWN,
        "LEFT" | "ARROWLEFT" => VK_LEFT,
        "RIGHT" | "ARROWRIGHT" => VK_RIGHT,
        "PAGEUP" | "PGUP" => VK_PRIOR,
        "PAGEDOWN" | "PGDN" => VK_NEXT,
        "-" | "MINUS" => VK_OEM_MINUS,
        "=" | "EQUAL" => VK_OEM_PLUS,
        "," => VK_OEM_COMMA,
        "." => VK_OEM_PERIOD,
        "/" => VK_OEM_2,
        ";" => VK_OEM_1,
        "'" => VK_OEM_7,
        "[" => VK_OEM_4,
        "]" => VK_OEM_6,
        "\\" => VK_OEM_5,
        "`" => VK_OEM_3,
        _ => {
            let bytes = upper.as_bytes();
            if let [single] = bytes {
                return single
                    .is_ascii_alphanumeric()
                    .then_some((u16::from(*single), false));
            }
            let number = upper.strip_prefix('F')?.parse::<u16>().ok()?;
            return (1..=24)
                .contains(&number)
                .then(|| (VK_F1.0 + number - 1, false));
        }
    };
    Some((vk.0, false))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Playback {
        machine: crate::state::machine::Machine,
        out: Executor,
        clock: Instant,
        primary_downs: Vec<u16>,
    }

    impl Playback {
        fn new() -> Self {
            let mut machine =
                crate::state::machine::Machine::new(crate::state::profile::default_profile())
                    .unwrap();
            machine.set_connected(true);
            machine.set_focus(true);
            Self {
                machine,
                out: Executor::new(Arc::new(InputSafety::default())),
                clock: Instant::now(),
                primary_downs: vec![],
            }
        }

        fn queue(&mut self, actions: Vec<crate::state::machine::Action>) {
            use crate::state::machine::{Action, SafetyReason};
            for action in actions {
                match action {
                    Action::Macro(steps) => self.out.macro_steps(steps).unwrap(),
                    Action::OrderedStep(step) => self.out.ordered_step(step),
                    Action::HeldMacro { key, restore, body } => {
                        self.out.begin_hold(key, restore, body.is_empty());
                        self.queue(body);
                        self.out.finish_hold();
                    }
                    Action::ReleaseAllInputs(reason) => {
                        self.out.cancel_pending(reason != SafetyReason::FocusLost)
                    }
                    unexpected => panic!("unexpected test action: {unexpected:?}"),
                }
            }
        }

        fn run(&mut self, ms: u64) {
            // Record output at the same queue boundary as a successful Win32 insertion.
            let target = Target {
                hwnd: Default::default(),
                pid: 123,
            };
            loop {
                let progress = self
                    .out
                    .advance_with_clock(
                        || self.clock + Duration::from_millis(ms),
                        Some(target),
                        |_, code, down| {
                            if down && code.code != 0x1d {
                                self.primary_downs.push(code.code);
                            }
                            Ok(())
                        },
                    )
                    .unwrap();
                match progress {
                    Progress::Idle => break,
                    Progress::Ordered(step) => {
                        let actions = self.machine.run_ordered_step(step);
                        self.queue(actions);
                    }
                    Progress::VirtualButtonChanged => {}
                }
            }
        }

        fn button(&mut self, name: &str, down: bool, ms: u64) {
            let actions = self.machine.button(name, down, ms);
            self.queue(actions);
            self.run(ms);
        }

        fn fullscreen_then_trigger(&mut self) {
            self.button("A", true, 0);
            let actions = self.machine.tick(220);
            self.queue(actions);
            self.run(220);
            self.run(230);
            self.run(245);
            self.button("RT", true, 250);
        }

        fn interrupt(&mut self, ms: u64) {
            let actions = self.machine.physical_mouse_moved();
            self.queue(actions);
            self.run(ms);
        }
    }

    #[test]
    fn mixed_macro_respects_chord_wait_and_internal_boundaries() {
        use crate::state::profile::{default_profile, InternalCommand, TriggerConfig};
        let mut p = Playback::new();
        let mut profile = default_profile();
        let next = MacroStep::Internal {
            command: InternalCommand::NextLeftSlot,
        };
        profile.bindings.insert(
            "B".into(),
            TriggerConfig::Instant {
                action: vec![
                    MacroStep::KeyChord {
                        keys: vec!["Ctrl".into(), "D".into()],
                    },
                    MacroStep::Wait { ms: 40 },
                    next.clone(),
                    MacroStep::KeyChord {
                        keys: vec!["Ctrl".into(), "F".into()],
                    },
                    MacroStep::Wait { ms: 8 },
                    next,
                ],
            },
        );
        p.machine.replace_profile(profile);
        let slot = |p: &Playback| p.machine.runtime_state(false).active_slot_id;
        p.button("B", true, 0);
        p.run(10);
        p.run(25);
        p.run(64);
        assert_eq!(p.primary_downs, [0x20]);
        assert_eq!(slot(&p), "primary_lift");
        p.run(65);
        assert_eq!(slot(&p), "primary_gamma");
        p.run(75);
        assert_eq!(p.primary_downs, [0x20, 0x21]);
        p.run(90);
        p.run(97);
        assert_eq!(slot(&p), "primary_gamma");
        p.run(98);
        assert_eq!(slot(&p), "primary_gain");

        p.button("B", false, 99);
        p.button("B", true, 100);
        p.run(110);
        let actions = p.machine.set_focus(false);
        p.queue(actions);
        p.run(500);
        assert_eq!(slot(&p), "primary_gain");
        assert_eq!(p.primary_downs, [0x20, 0x21, 0x20]);
    }

    #[test]
    fn interrupt_before_trigger_primary_restores_only_applied_outer_hold() {
        let mut p = Playback::new();
        p.fullscreen_then_trigger();
        p.interrupt(255);
        p.run(265);
        p.run(280);
        assert_eq!(p.primary_downs, [0x21, 0x21]); // F, F
        assert!(p.out.holds.is_empty());
    }

    #[test]
    fn interrupt_after_primary_and_during_each_inverse_never_toggles_twice() {
        let mut p = Playback::new();
        p.fullscreen_then_trigger();
        p.run(260); // D down, UP is still pending
        p.interrupt(261);
        p.interrupt(266); // inverse Ctrl is down, inverse D is still pending
        p.run(276);
        p.interrupt(277); // D was restored; only F is still owed
        p.run(287);
        p.interrupt(288);
        assert_eq!(p.primary_downs, [0x21, 0x20, 0x20, 0x21]);
        assert!(p.out.holds.is_empty());
    }

    #[test]
    fn either_physical_release_order_restores_both_actions_once() {
        for (first, second) in [("A", "RT"), ("RT", "A")] {
            let mut p = Playback::new();
            p.fullscreen_then_trigger();
            p.run(260);
            p.button(first, false, 261);
            p.button(second, false, 262);
            for ms in [275, 285, 300, 310, 325] {
                p.run(ms);
            }
            assert_eq!(p.primary_downs, [0x21, 0x20, 0x20, 0x21]);
            assert!(p.out.holds.is_empty());
        }
    }

    #[test]
    fn focus_loss_discards_already_queued_recovery() {
        let mut p = Playback::new();
        p.fullscreen_then_trigger();
        p.interrupt(252);
        let actions = p.machine.set_focus(false);
        p.queue(actions);
        p.run(300);
        assert_eq!(p.primary_downs, [0x21]);
        assert!(p.out.holds.is_empty());
    }

    #[test]
    fn fractional_motion_preserves_signed_xy_remainders_and_reversals() {
        let mut motion = FractionalMotion::default();
        for _ in 0..3 {
            assert_eq!(motion.push(Vector { x: 0.26, y: -0.26 }), (0, 0));
        }
        assert_eq!(motion.push(Vector { x: 0.26, y: -0.26 }), (1, -1));
        assert_eq!(motion.push(Vector { x: -0.5, y: 0.5 }), (0, 0));
        assert_eq!(motion.push(Vector { x: -0.6, y: 0.6 }), (-1, 1));
        assert_eq!(motion.push(Vector::ZERO), (0, 0));
        assert_eq!(
            FractionalMotion::default().push(Vector { x: -0.9, y: 0.9 }),
            (0, 0)
        );
    }

    #[test]
    fn combo_stages_use_extended_scan_codes_and_required_timing() {
        let mut stages = VecDeque::new();
        append_chord(&mut stages, &["Ctrl".into(), "Home".into()]).unwrap();
        let stages: Vec<_> = stages.into_iter().collect();
        assert!(
            matches!(&stages[..], [
            Stage::Key(ctrl, true), Stage::Wait(first), Stage::Key(home, true),
            Stage::CommitChord, Stage::Wait(second), Stage::Key(home_up, false), Stage::Key(ctrl_up, false),
        ] if ctrl == ctrl_up && home == home_up && !ctrl.extended && home.extended
            && first.as_millis() == 10 && second.as_millis() == 15),
            "{stages:?}"
        );
        let home = ScanCode::from_virtual_key(VK_HOME.0).unwrap();
        let key = unsafe { home.input(false).Anonymous.ki };
        assert_eq!(key.wVk.0, 0);
        assert_eq!(
            key.dwFlags,
            KEYEVENTF_SCANCODE | KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP
        );
    }
}
