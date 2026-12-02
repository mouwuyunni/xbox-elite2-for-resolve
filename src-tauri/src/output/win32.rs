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
        WindowsAndMessaging::{GetCursorPos, SetCursorPos, SetMessageExtraInfo},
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
    AnchorAtEdge,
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
                    dwExtraInfo: crate::resolve::INPUT_TAG as usize,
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
    resolve_active: AtomicBool,
    keys: [AtomicU64; 8],
    buttons: AtomicU8,
}

impl InputSafety {
    pub(crate) fn set_resolve_active(&self, active: bool) {
        self.resolve_active.store(active, Ordering::SeqCst);
    }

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
        self.shutdown_with(send)
    }

    fn shutdown_with(&self, output: impl FnOnce(&[INPUT]) -> usize) -> bool {
        if !self.stopped.swap(true, Ordering::SeqCst) {
            if self.resolve_active.load(Ordering::SeqCst) {
                self.buttons.fetch_or(3, Ordering::SeqCst);
            }
            self.retry_release.store(true, Ordering::SeqCst);
        }
        if !self.releases_pending() {
            return true;
        }
        // Never block the panic hook on a mutex held by the panicking thread.
        match self.gate.try_lock() {
            Ok(_guard) => self.release_with(output, true),
            Err(std::sync::TryLockError::Poisoned(_guard)) => self.release_with(output, true),
            Err(std::sync::TryLockError::WouldBlock) => {
                self.release_with(output, false);
                false
            }
        }
    }

    pub(crate) fn finish_shutdown(&self) -> bool {
        self.finish_shutdown_with(send, std::thread::sleep)
    }

    fn finish_shutdown_with(
        &self,
        mut output: impl FnMut(&[INPUT]) -> usize,
        wait: impl Fn(Duration),
    ) -> bool {
        for attempt in 0..8 {
            if self.shutdown_with(&mut output) {
                return true;
            }
            if attempt < 7 {
                wait(Duration::from_millis(12));
            }
        }
        false
    }

    pub(crate) fn release_all(&self) -> bool {
        let _gate = self.gate.lock().unwrap_or_else(|error| error.into_inner());
        // Sweep both buttons at an active safety transition. In steady Idle only
        // retry outstanding releases, never synthesize a fresh pair of UPs.
        if self.resolve_active.load(Ordering::SeqCst) && !self.releases_pending() {
            self.buttons.fetch_or(3, Ordering::SeqCst);
        }
        self.release_unchecked()
    }

    fn release_unchecked(&self) -> bool {
        self.release_with(send, true)
    }

    fn release_with(&self, output: impl FnOnce(&[INPUT]) -> usize, acknowledge: bool) -> bool {
        let mut inputs = [INPUT::default(); 514];
        let mut codes = [0usize; 514];
        let mut count = 0;
        let buttons = self.buttons.load(Ordering::SeqCst);
        for button in [MouseButton::Left, MouseButton::Middle] {
            let bit = button_bit(button);
            if buttons & bit != 0 {
                inputs[count] = button_input(button, false);
                codes[count] = 512 + usize::from(bit);
                count += 1;
            }
        }
        for (word_index, word) in self.keys.iter().enumerate() {
            let mut bits = word.load(Ordering::SeqCst);
            while bits != 0 {
                let index = word_index * 64 + bits.trailing_zeros() as usize;
                inputs[count] = ScanCode::from_index(index).input(false);
                codes[count] = index;
                count += 1;
                bits &= bits - 1;
            }
        }
        let inserted = if count == 0 {
            0
        } else {
            output(&inputs[..count])
        };
        if acknowledge {
            for &code in &codes[..inserted] {
                if code < 512 {
                    self.update_key(code, false);
                } else {
                    self.buttons
                        .fetch_and(!((code - 512) as u8), Ordering::SeqCst);
                }
            }
            self.retry_release
                .store(inserted != count, Ordering::SeqCst);
        }
        acknowledge && inserted == count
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
        self.inject(target, true, code.input(down), Tracked::Key(code, down))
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
        unsafe {
            let previous = SetMessageExtraInfo(windows::Win32::Foundation::LPARAM(
                crate::resolve::INPUT_TAG as isize,
            ));
            let result = SetCursorPos(point.x, point.y);
            SetMessageExtraInfo(previous);
            result
        }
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
                dwExtraInfo: crate::resolve::INPUT_TAG as usize,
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
    CommitChord(Vec<ScanCode>),
    Key(ScanCode, bool),
    Wait(Duration),
    Click(RelativePoint, MouseButton),
    Scroll(i32),
    Button(MouseButton, bool),
    StartDrag(DragRequest),
    Ordered(OrderedStep),
    StartVirtualHold,
}

mod drag;
use drag::Drag;
pub(crate) use drag::DragRequest;

/// Nested holds are ordered by actual execution. Each inverse retains only its
/// outstanding keyboard steps; watchdog recovery never replays pointer or internal actions.
#[derive(Debug)]
struct HeldEffect {
    key: String,
    applied: bool,
    opening_complete: bool,
    committed_chords: Vec<Vec<ScanCode>>,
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

    // A repeat pulse finishes in this poll. Never enqueue future presses that could
    // survive centering, reversal or a slot change. A timed macro owns its held keys.
    pub(crate) fn repeat_chord(&self, target: Target, keys: &[String]) -> OutputResult<bool> {
        if self
            .safety
            .keys
            .iter()
            .any(|word| word.load(Ordering::SeqCst) != 0)
        {
            return Ok(false);
        }
        let (modifiers, primary) = chord_codes(keys)?;
        for &code in modifiers.iter().chain(&primary) {
            self.safety.key(target, code, true)?;
        }
        for &code in primary.iter().rev().chain(modifiers.iter().rev()) {
            self.safety.key(target, code, false)?;
        }
        Ok(true)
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
        // The last primary DOWN commits the whole opening even if modifier UP or a
        // trailing wait is still queued. A fully applied custom inverse can differ.
        let boundary = self
            .queue
            .iter()
            .rposition(|stage| matches!(stage, Stage::BeginHold { .. } | Stage::CloseHold(_)));
        if let Some(start) = boundary.filter(|&i| matches!(self.queue[i], Stage::BeginHold { .. }))
        {
            if let Some(last) = (start + 1..self.queue.len()).rfind(|&i| {
                matches!(
                    self.queue[i],
                    Stage::CommitChord(_)
                        | Stage::Click(..)
                        | Stage::Scroll(_)
                        | Stage::Ordered(_)
                        | Stage::StartVirtualHold
                        | Stage::Button(_, true)
                )
            }) {
                self.queue.insert(last + 1, Stage::FinishHold);
                return;
            }
        }
        self.queue.push_back(Stage::FinishHold);
    }

    fn commit_effect(&mut self, chord: Option<Vec<ScanCode>>) {
        if let Some((index, phase)) = self.recording {
            let hold = &mut self.holds[index];
            match phase {
                HoldPhase::Opening => {
                    hold.applied = true;
                    if let Some(codes) = chord {
                        hold.committed_chords.push(codes);
                    }
                }
                HoldPhase::Closing if chord.is_some() => {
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
        if drag.button_down() {
            self.safety
                .button(drag.target, false, drag.request.button, false)?;
        }
        if restore && foreground == Some(drag.target) {
            self.safety.warp(drag.target, drag.origin)?;
        }
        Ok(())
    }

    pub(crate) fn has_hold(&self) -> bool {
        !self.holds.is_empty()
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
        let safety = Arc::clone(&self.safety);
        self.interrupt_with(restore, || safety.release_all())
    }

    fn interrupt_with(&mut self, restore: bool, release: impl FnOnce() -> bool) -> bool {
        let released = release();
        self.cancel_pending(restore);
        released
    }

    fn cancel_pending(&mut self, restore: bool) {
        self.discard();
        self.recording = None;
        for hold in &mut self.holds {
            if restore && !hold.opening_complete {
                // An incomplete arbitrary macro has no general inverse. Only replay matching
                // toggle chords, once per actual primary DOWN, in configured exit order.
                hold.inverse.retain(|step| {
                    let MacroStep::KeyChord { keys } = step else {
                        return false;
                    };
                    let Ok((mods, keys)) = chord_codes(keys) else {
                        return false;
                    };
                    let mut codes: Vec<_> = mods.into_iter().chain(keys).collect();
                    codes.sort_by_key(|c| c.index());
                    if let Some(i) = hold.committed_chords.iter().position(|sent| *sent == codes) {
                        hold.committed_chords.remove(i);
                        true
                    } else {
                        false
                    }
                });
                hold.opening_complete = true;
            }
        }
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

    pub(crate) fn invalidate_points(&mut self, current_macro: Option<u64>) {
        for queue in [&mut self.queue, &mut self.continuation] {
            queue.retain(|stage| match stage {
                Stage::Click(..) => false,
                Stage::Ordered(step)
                    if matches!(
                        step.step,
                        MacroStep::ClickPoint { .. }
                            | MacroStep::Internal {
                                command: crate::state::profile::InternalCommand::ResetActiveSlot
                            }
                    ) =>
                {
                    Some(step.macro_id) == current_macro
                }
                _ => true,
            });
        }
    }

    pub(crate) fn clear_virtual_motion(&mut self) {
        self.virtual_motion = FractionalMotion::default();
    }

    pub(crate) fn move_drag(
        &mut self,
        owner: CursorLockOwner,
        delta: Vector,
    ) -> OutputResult<Vector> {
        match self
            .drag
            .as_mut()
            .filter(|drag| drag.request.owner == owner)
        {
            Some(drag) => drag.move_by(self.safety.as_ref(), delta, Instant::now()),
            None => Ok(Vector::ZERO),
        }
    }

    pub(crate) fn move_virtual(&mut self, target: Target, delta: Vector) -> OutputResult<Vector> {
        let (x, y) = self.virtual_motion.push(delta);
        if x != 0 || y != 0 {
            self.safety.move_relative(target, true, x, y)?;
        }
        Ok(Vector {
            x: f64::from(x),
            y: f64::from(y),
        })
    }

    pub(crate) fn deadline(&self) -> Option<Instant> {
        let drag = self.drag.as_ref().and_then(|drag| drag.deadline());
        let queue = self.waiting_until.filter(|_| !self.queue.is_empty());
        drag.into_iter().chain(queue).min()
    }

    pub(crate) fn advance(&mut self, target: Option<Target>) -> OutputResult<Progress> {
        let safety = Arc::clone(&self.safety);
        let progress = self.advance_with_clock(Instant::now, target, |target, code, down| {
            safety.key(target, code, down)
        })?;
        if matches!(progress, Progress::Ordered(_)) {
            safety.checked_target(target.ok_or(OutputError::FocusChanged)?, true)?;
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
            drag.advance(self.safety.as_ref(), &clock)?;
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
                        opening_complete: applied,
                        committed_chords: Vec::new(),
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
                Stage::FinishHold => match self.recording.take() {
                    Some((i, HoldPhase::Closing)) => {
                        self.holds.remove(i);
                    }
                    Some((i, HoldPhase::Opening)) => self.holds[i].opening_complete = true,
                    None => {}
                },
                Stage::CommitChord(codes) => self.commit_effect(Some(codes)),
                Stage::Key(code, down) => key_output(target, code, down)?,
                Stage::Wait(duration) => {
                    if !duration.is_zero() {
                        self.waiting_until = Some(after(clock(), duration)?);
                        break;
                    }
                }
                Stage::Click(pos, button) => {
                    self.click_point(target, pos, button)?;
                    self.commit_effect(None);
                }
                Stage::Scroll(delta) => {
                    self.safety.scroll(target, delta)?;
                    self.commit_effect(None);
                }
                Stage::Ordered(step) => {
                    std::mem::swap(&mut self.continuation, &mut self.queue);
                    return Ok(Progress::Ordered(step));
                }
                Stage::StartVirtualHold => {
                    self.safety.button(target, false, MouseButton::Left, true)?;
                    self.commit_effect(None);
                    self.virtual_button = Some(target);
                    return Ok(Progress::VirtualButtonChanged);
                }
                Stage::Button(button, down) => {
                    self.safety.button(target, false, button, down)?;
                    if down {
                        self.commit_effect(None);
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
        let panel = request.panel_switch;
        if let Some(switch) = panel {
            self.click_point(active, switch, MouseButton::Left)?;
        }
        let mut drag = Drag::new(active, request, origin, Instant::now());
        if panel.is_none() {
            drag.advance(self.safety.as_ref(), &Instant::now)?;
        }
        self.drag = Some(drag);
        Ok(())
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

fn chord_codes(keys: &[String]) -> OutputResult<(Vec<ScanCode>, Vec<ScanCode>)> {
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
    Ok((modifiers, primary))
}

fn append_chord(queue: &mut VecDeque<Stage>, keys: &[String]) -> OutputResult<()> {
    let (modifiers, primary) = chord_codes(keys)?;
    for &scan in &modifiers {
        queue.push_back(Stage::Key(scan, true));
    }
    if !primary.is_empty() && !modifiers.is_empty() {
        queue.push_back(Stage::Wait(Duration::from_millis(10)));
    }
    for &scan in &primary {
        queue.push_back(Stage::Key(scan, true));
    }
    let mut codes: Vec<_> = modifiers.iter().chain(&primary).copied().collect();
    codes.sort_by_key(|c| c.index());
    queue.push_back(Stage::CommitChord(codes));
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
    fn idle_shutdown_never_injects_mouse_up() {
        let safety = InputSafety::default();
        assert!(safety.shutdown_with(|_| panic!("input injected from Idle")));
    }

    #[test]
    fn shutdown_refuses_handoff_until_all_releases_are_acknowledged() {
        let safety = InputSafety::default();
        safety.set_resolve_active(true);
        safety.update_key(29, true);
        let mut attempts = 0;
        assert!(!safety.finish_shutdown_with(
            |inputs| {
                attempts += 1;
                if attempts == 1 {
                    assert_eq!(inputs.len(), 3);
                    2
                } else {
                    assert_eq!(inputs.len(), 1);
                    0
                }
            },
            |_| {}
        ));
        assert_eq!(attempts, 8);
        assert!(safety.stopped() && safety.releases_pending());
        let gate = safety.gate.lock().unwrap();
        assert!(!safety.shutdown_with(|inputs| inputs.len()));
        drop(gate);
        assert!(safety.finish_shutdown_with(
            |inputs| {
                assert_eq!(inputs.len(), 1);
                1
            },
            |_| {}
        ));
        assert!(safety.finish_shutdown_with(|_| panic!("duplicate release"), |_| {}));
    }

    #[test]
    fn partial_windows_releases_preserve_only_unsent_debt() {
        let safety = InputSafety::default();
        safety.buttons.store(3, Ordering::SeqCst);
        safety.update_key(29, true); // Ctrl
        safety.update_key(256 + 77, true); // Right
        assert!(!safety.release_with(
            |batch| {
                assert_eq!(batch.len(), 4);
                1
            },
            true
        ));
        assert!(safety.releases_pending());
        assert!(!safety.release_with(
            |batch| {
                assert_eq!(batch.len(), 3);
                0
            },
            true
        ));
        // An unlocked panic sweep may send UP but cannot acknowledge an in-flight injection.
        assert!(!safety.release_with(|batch| batch.len(), false));
        assert!(!safety.release_with(
            |batch| {
                assert_eq!(batch.len(), 3);
                2
            },
            true
        ));
        assert!(safety.release_with(
            |batch| {
                assert_eq!(batch.len(), 1);
                let key = unsafe { batch[0].Anonymous.ki };
                assert_eq!(key.wScan, 77);
                assert!(key
                    .dwFlags
                    .contains(KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP));
                1
            },
            true
        ));
        assert!(!safety.releases_pending());
    }

    #[test]
    fn interrupted_partial_hold_only_undoes_the_committed_toggle() {
        let mut p = Playback::new();
        let chord = |name: &str| MacroStep::KeyChord {
            keys: vec!["Ctrl".into(), name.into()],
        };
        let mut profile = crate::state::profile::default_profile();
        profile.bindings.insert(
            "B".into(),
            crate::state::profile::TriggerConfig::MomentaryToggle {
                on_press: vec![chord("F"), MacroStep::Wait { ms: 100 }, chord("D")],
                on_release: vec![chord("D"), chord("F")],
            },
        );
        p.machine.replace_profile(profile);
        p.button("B", true, 0);
        p.run(10);
        p.run(25);
        p.interrupt(50);
        for ms in [60, 75, 100, 200] {
            p.run(ms);
        }
        assert_eq!(p.primary_downs, [0x21, 0x21]);
        assert!(p.out.holds.is_empty());
    }

    #[test]
    fn final_opening_down_commits_a_different_exit_shortcut_before_key_up() {
        let mut p = Playback::new();
        let chord = |name: &str| MacroStep::KeyChord {
            keys: vec![name.into()],
        };
        let mut profile = crate::state::profile::default_profile();
        profile.bindings.insert(
            "B".into(),
            crate::state::profile::TriggerConfig::MomentaryToggle {
                on_press: vec![chord("F"), MacroStep::Wait { ms: 100 }],
                on_release: vec![chord("Escape")],
            },
        );
        p.machine.replace_profile(profile);
        p.button("B", true, 0);
        p.interrupt(1);
        p.run(16);
        assert_eq!(p.primary_downs, [0x21, 0x01]);
    }

    #[test]
    fn coordinate_switch_removes_stale_clicks_from_both_queues() {
        use crate::state::profile::{InternalCommand, TriggerConfig};
        let click = MacroStep::ClickPoint {
            pos: RelativePoint {
                rel_x: 0.5,
                rel_y: 0.5,
            },
            button: MouseButton::Left,
        };
        let mut p = Playback::new();
        let mut profile = crate::state::profile::default_profile();
        profile.bindings.insert(
            "B".into(),
            TriggerConfig::Instant {
                action: vec![
                    MacroStep::Internal {
                        command: InternalCommand::NextLayout,
                    },
                    click.clone(),
                ],
            },
        );
        p.machine.replace_profile(profile);
        let actions = p.machine.button("B", true, 1);
        p.queue(actions);
        let Stage::Ordered(ref switch) = p.out.queue[0] else {
            panic!("missing switch")
        };
        let current_id = switch.macro_id;
        p.out.continuation = std::mem::take(&mut p.out.queue);
        p.out.macro_steps(vec![click]).unwrap();
        p.out.invalidate_points(Some(current_id));
        assert!(p.out.queue.is_empty());
        assert_eq!(p.out.continuation.len(), 2);
        p.out.invalidate_points(None);
        assert_eq!(p.out.continuation.len(), 1);
        assert!(
            matches!(p.out.continuation[0],Stage::Ordered(ref step) if matches!(step.step, MacroStep::Internal{..}))
        );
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
            Stage::CommitChord(_), Stage::Wait(second), Stage::Key(home_up, false), Stage::Key(ctrl_up, false),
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
