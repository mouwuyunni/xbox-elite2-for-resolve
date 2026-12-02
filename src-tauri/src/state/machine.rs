use super::{
    profile::{
        AnchorKind, AnchorSlot, AppProfile, InternalCommand, KeyRepeatConfig, MacroStep,
        MouseButton, RelativePoint, SlotPage, StickBinding, StickCurveConfig, TriggerConfig,
    },
    runtime::{ActiveHint, CoordPickResult, CursorLockOwner, RuntimeMode, RuntimeState},
    trigger::{layer_binding, TriggerEffect, TriggerEngine},
};
use std::io;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Feedback {
    Slot { first: bool },
    Layer,
    Safety,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MachineMode {
    Idle,
    Suspended,
    AnchorMode,
    CursorMode,
    HoldSubLayer,
    Calibrating,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SafetyReason {
    FocusLost,
    ControllerDisconnected,
    PhysicalMouse,
    Suspended,
    EmergencyStop,
    Panic,
    Calibration,
    UipiMismatch,
    ProfileChanged,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Action {
    /// Resolve-bound actions must be discarded if the target loses foreground.
    Macro(Vec<MacroStep>),
    OrderedStep(OrderedStep),
    ActivateLayout(String),
    StartVirtualHold,
    EndVirtualHold,
    HeldMacro {
        key: String,
        restore: Option<Vec<MacroStep>>,
        body: Vec<Action>,
    },
    StartDrag {
        owner: CursorLockOwner,
        anchor: RelativePoint,
        panel_switch: Option<RelativePoint>,
        horizontal_only: bool,
        button: MouseButton,
        handshake_delay_ms: u64,
    },
    MouseDown(MouseButton),
    MouseUp(MouseButton),
    /// Reset the gesture and pending motion while preserving Snapback history.
    ResetAxis(CursorLockOwner),
    CancelRepeat(CursorLockOwner),
    /// Cancel pending output and issue both mouse ups plus tracked key ups.
    ReleaseAllInputs(SafetyReason),
    OpenMainWindow,
    CoordPicked(CoordPickResult),
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct OrderedStep {
    pub step: MacroStep,
    pub macro_id: u64,
    // Delayed holds belong to this physical press, including its layer lifetime.
    owner: Option<(String, u64)>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CalibrationTarget {
    pub target_id: String,
    pub label: String,
}

#[derive(Debug, Clone, Copy, Default)]
struct Selection {
    page: usize,
    slot: usize,
}

#[derive(Debug, Clone, Copy)]
struct DragLock {
    owner: CursorLockOwner,
    button: MouseButton,
}

/// The caller supplies time, device edges, foreground, and safety events.
/// Actions are emitted in execution order and require no platform calls here.
pub(crate) struct Machine {
    profile: AppProfile,
    triggers: TriggerEngine,
    is_focused: bool,
    is_connected: bool,
    uipi_mismatch: bool,
    suspended: bool,
    cursor_mode: bool,
    calibration: Option<CalibrationTarget>,
    left: Selection,
    right: Selection,
    displayed_stick: StickBinding,
    drag_lock: Option<DragLock>,
    mouse_held_by: Option<String>,
    now_ms: u64,
    pub(crate) coordinate_revision: u64,
    next_macro_id: u64,
    pub(crate) feedback: Option<Feedback>,
}

impl Machine {
    pub(crate) fn new(mut profile: AppProfile) -> io::Result<Self> {
        profile.validate()?;
        profile.sync_layout();
        Ok(Self {
            profile,
            triggers: TriggerEngine::default(),
            is_focused: false,
            is_connected: false,
            uipi_mismatch: false,
            suspended: false,
            cursor_mode: false,
            calibration: None,
            left: Selection::default(),
            right: Selection::default(),
            displayed_stick: StickBinding::Left,
            drag_lock: None,
            mouse_held_by: None,
            now_ms: 0,
            coordinate_revision: 0,
            next_macro_id: 0,
            feedback: None,
        })
    }

    pub(crate) fn mode(&self) -> MachineMode {
        if self.calibration.is_some() {
            MachineMode::Calibrating
        } else if self.suspended {
            MachineMode::Suspended
        } else if !self.is_focused || !self.is_connected {
            MachineMode::Idle
        } else if self.triggers.active_layer().is_some() {
            MachineMode::HoldSubLayer
        } else if self.cursor_mode {
            MachineMode::CursorMode
        } else {
            MachineMode::AnchorMode
        }
    }

    pub(crate) fn runtime_state(&self, virtual_button_down: bool) -> RuntimeState {
        let mode = match self.mode() {
            MachineMode::Idle => RuntimeMode::Idle,
            MachineMode::Suspended => RuntimeMode::Suspended,
            MachineMode::Calibrating => RuntimeMode::Calibrating,
            MachineMode::CursorMode => RuntimeMode::Cursor,
            MachineMode::HoldSubLayer if self.cursor_mode => RuntimeMode::Cursor,
            MachineMode::AnchorMode | MachineMode::HoldSubLayer => RuntimeMode::Anchor,
        };
        let layer = self.triggers.active_layer();
        let (page, slot) = self.selected(self.displayed_stick);
        RuntimeState {
            mode,
            is_virtual_mouse_down: mode == RuntimeMode::Cursor && virtual_button_down,
            is_resolve_focused: self.is_focused,
            controller_connected: self.is_connected,
            uipi_mismatch: self.uipi_mismatch,
            active_layout_id: self.profile.active_layout_id.clone(),
            active_layout_name: self
                .profile
                .active_layout()
                .map(|layout| layout.name.clone())
                .unwrap_or_default(),
            active_page_name: page.map(|page| page.name.clone()).unwrap_or_default(),
            active_slot_id: slot.map(|slot| slot.id.clone()).unwrap_or_default(),
            active_slot_label: match &self.calibration {
                Some(target) => target.label.clone(),
                None => slot.map(|slot| slot.label.clone()).unwrap_or_default(),
            },
            active_layer_id: layer.map(|layer| layer.layer_id.clone()),
            active_layer_label: layer.map(|layer| layer.layer_label.clone()),
            active_hints: self.active_hints(),
            cursor_lock_owner: self.cursor_lock_owner(),
        }
    }

    pub(crate) fn cursor_lock_owner(&self) -> CursorLockOwner {
        self.drag_lock
            .map_or(CursorLockOwner::None, |lock| lock.owner)
    }

    pub(crate) fn profile(&self) -> &AppProfile {
        &self.profile
    }

    // Dispatch reaches this action only after any pending old drag was stopped.
    pub(crate) fn activate_layout(&mut self, id: String) {
        self.coordinate_revision = self.coordinate_revision.wrapping_add(1);
        self.profile.active_layout_id = id;
        self.profile.sync_layout();
        self.feedback = Some(Feedback::Slot { first: false });
    }

    pub(crate) fn uipi_mismatch(&self) -> bool {
        self.uipi_mismatch
    }

    pub(crate) fn suspended(&self) -> bool {
        self.suspended
    }

    pub(crate) fn has_pending_bindings(&self) -> bool {
        self.triggers.has_pending_bindings()
    }

    pub(crate) fn replace_profile(&mut self, profile: AppProfile) -> Vec<Action> {
        self.calibration = None;
        let changed_layout = self.profile.active_layout_id != profile.active_layout_id;
        let actions = self.interrupt(SafetyReason::ProfileChanged);
        if changed_layout {
            self.feedback = Some(Feedback::Slot { first: false });
        }
        self.profile = profile;
        self.left = Selection::default();
        self.right = Selection::default();
        self.displayed_stick = StickBinding::Left;
        actions
    }

    pub(crate) fn set_focus(&mut self, focused: bool) -> Vec<Action> {
        let lost_focus = self.is_focused && !focused;
        self.is_focused = focused;
        if lost_focus {
            self.cursor_mode = false;
            self.interrupt(SafetyReason::FocusLost)
        } else {
            vec![]
        }
    }

    pub(crate) fn set_connected(&mut self, connected: bool) -> Vec<Action> {
        let disconnected = self.is_connected && !connected;
        self.is_connected = connected;
        if disconnected {
            let actions = self.interrupt(SafetyReason::ControllerDisconnected);
            self.triggers.forget_buttons();
            actions
        } else {
            vec![]
        }
    }

    pub(crate) fn set_uipi_mismatch(&mut self, mismatch: bool) -> Vec<Action> {
        let became_blocked = !self.uipi_mismatch && mismatch;
        self.uipi_mismatch = mismatch;
        if became_blocked {
            self.interrupt(SafetyReason::UipiMismatch)
        } else {
            vec![]
        }
    }

    pub(crate) fn set_suspended(&mut self, suspended: bool) -> Vec<Action> {
        let just_suspended = !self.suspended && suspended;
        self.suspended = suspended;
        if just_suspended {
            self.interrupt(SafetyReason::Suspended)
        } else {
            vec![]
        }
    }

    pub(crate) fn physical_mouse_moved(&mut self) -> Vec<Action> {
        self.interrupt(SafetyReason::PhysicalMouse)
    }

    pub(crate) fn emergency_stop(&mut self) -> Vec<Action> {
        self.suspended = true;
        self.interrupt(SafetyReason::EmergencyStop)
    }

    #[cfg(test)]
    pub(crate) fn panic_release(&mut self) -> Vec<Action> {
        self.suspended = true;
        self.interrupt(SafetyReason::Panic)
    }

    pub(crate) fn start_calibration(&mut self, target_id: String, label: String) -> Vec<Action> {
        self.calibration = Some(CalibrationTarget { target_id, label });
        self.interrupt(SafetyReason::Calibration)
    }

    pub(crate) fn calibration_target(&self) -> Option<&CalibrationTarget> {
        self.calibration.as_ref()
    }

    pub(crate) fn cancel_calibration(&mut self) {
        self.calibration = None;
    }

    pub(crate) fn pick_coordinate(
        &mut self,
        pos: RelativePoint,
        client_width: u32,
        client_height: u32,
    ) -> Option<Action> {
        if !self.is_focused || client_width == 0 || client_height == 0 || !pos.is_valid() {
            return None;
        }
        let target = self.calibration.take()?;
        Some(Action::CoordPicked(CoordPickResult {
            target_id: target.target_id,
            rel_x: pos.rel_x,
            rel_y: pos.rel_y,
            client_width,
            client_height,
        }))
    }

    pub(crate) fn tick(&mut self, now_ms: u64) -> Vec<Action> {
        self.now_ms = self.now_ms.max(now_ms);
        let mut actions = Vec::new();
        while let Some(effects) = self.triggers.advance_one(self.now_ms) {
            self.apply_effects(effects, &mut actions);
        }
        actions
    }

    /// Consume physical edges during takeover, preserving release and global controls.
    pub(crate) fn pointer_button(&mut self, key: &str, down: bool, now_ms: u64) -> Vec<Action> {
        if down
            && !self
                .triggers
                .binding(&self.profile, key, self.cursor_mode)
                .is_some_and(TriggerConfig::is_global)
        {
            self.triggers.press(key, now_ms, None);
            return Vec::new();
        }
        self.button(key, down, now_ms)
    }

    pub(crate) fn button(&mut self, key: &str, down: bool, now_ms: u64) -> Vec<Action> {
        let mut actions = self.tick(now_ms);
        let key = key.to_ascii_uppercase();
        let effects = if down {
            if self.triggers.is_held(&key) {
                return actions;
            }
            let binding = self
                .triggers
                .binding(&self.profile, &key, self.cursor_mode)
                .filter(|binding| self.mapping_enabled() || binding.is_global())
                .cloned();
            self.triggers.press(&key, self.now_ms, binding)
        } else {
            self.triggers.release(&key, self.now_ms)
        };
        self.apply_effects(effects, &mut actions);
        actions
    }

    pub(crate) fn axes_locked(&self) -> bool {
        self.triggers.axes_locked()
    }

    pub(crate) fn virtual_cursor_enabled(&self) -> bool {
        self.mapping_enabled() && self.cursor_mode && !self.axes_locked()
    }

    pub(crate) fn axis_settings(&self, owner: CursorLockOwner) -> Option<(&StickCurveConfig, f64)> {
        let scale = self.triggers.sensitivity_scale();
        if self.virtual_cursor_enabled() && owner == CursorLockOwner::LeftStick {
            return Some((&self.profile.cursor_curve, scale));
        }
        self.drag_target(owner).map(|target| {
            (
                target.curve,
                scale * target.slot.sensitivity_scale.unwrap_or(1.0),
            )
        })
    }

    pub(crate) fn panel_sample(
        &self,
        owner: CursorLockOwner,
    ) -> Option<&super::profile::PanelSample> {
        let pos = self.drag_target(owner)?.slot.coords.panel_switch_pos?;
        self.profile
            .panel_samples
            .iter()
            .find(|s| s.layout_id == self.profile.active_layout_id && s.pos == pos)
    }

    /// Request once per new axis gesture. A preempted gesture must rearm before retrying.
    pub(crate) fn request_drag(&mut self, owner: CursorLockOwner) -> Vec<Action> {
        if self.drag_lock.is_some_and(|lock| lock.owner == owner) {
            return vec![];
        }
        let Some(target) = self.drag_target(owner) else {
            return vec![];
        };
        let button = target.slot.button;
        let start = Action::StartDrag {
            owner,
            anchor: target.anchor,
            panel_switch: target
                .slot
                .coords
                .panel_switch_pos
                .filter(|_| self.panel_sample(owner).is_none()),
            horizontal_only: target.horizontal_only,
            button,
            handshake_delay_ms: target.curve.handshake_delay_ms,
        };
        let mut actions = Vec::new();
        self.stop_drag(&mut actions);
        self.drag_lock = Some(DragLock { owner, button });
        self.displayed_stick = owner_stick(owner);
        actions.push(start);
        actions
    }

    pub(crate) fn release_drag(&mut self, owner: CursorLockOwner) -> Vec<Action> {
        let mut actions = Vec::new();
        if self.drag_lock.is_some_and(|lock| lock.owner == owner) {
            self.stop_drag(&mut actions);
        }
        actions
    }

    pub(crate) fn blocked_anchor_deadzone(&self, owner: CursorLockOwner) -> Option<f64> {
        let (slot, curve) = self.axis_slot(owner)?;
        if slot.kind == AnchorKind::KeyRepeat1d {
            return None;
        }
        (!slot.is_calibrated()
            || (owner == CursorLockOwner::Trigger && slot.coords.secondary_pos.is_none()))
        .then_some(curve.deadzone)
    }

    fn axis_slot(&self, owner: CursorLockOwner) -> Option<(&AnchorSlot, &StickCurveConfig)> {
        if !self.mapping_enabled() || self.cursor_mode || self.axes_locked() {
            return None;
        }
        let (_, slot) = self.selected(owner_stick(owner));
        let slot = slot?;
        let curve = match owner {
            CursorLockOwner::LeftStick => &self.profile.left_stick_curve,
            CursorLockOwner::RightStick => &self.profile.right_stick_curve,
            CursorLockOwner::Trigger
                if !self.triggers.axis_button_captured("LT")
                    && !self.triggers.axis_button_captured("RT") =>
            {
                &self.profile.trigger_curve
            }
            _ => return None,
        };
        Some((slot, curve))
    }

    pub(crate) fn repeat_settings(
        &self,
        owner: CursorLockOwner,
    ) -> Option<(&KeyRepeatConfig, &StickCurveConfig, f64)> {
        let (slot, curve) = self.axis_slot(owner)?;
        if owner == CursorLockOwner::Trigger || slot.kind != AnchorKind::KeyRepeat1d {
            return None;
        }
        Some((
            slot.repeat_config.as_ref()?,
            curve,
            self.triggers.sensitivity_scale() * slot.sensitivity_scale.unwrap_or(1.0),
        ))
    }

    fn cancel_repeat(&self, stick: StickBinding, actions: &mut Vec<Action>) {
        if self
            .selected(stick)
            .1
            .is_some_and(|slot| slot.kind == AnchorKind::KeyRepeat1d)
        {
            actions.push(Action::CancelRepeat(match stick {
                StickBinding::Left => CursorLockOwner::LeftStick,
                StickBinding::Right => CursorLockOwner::RightStick,
            }));
        }
    }

    fn drag_target(&self, owner: CursorLockOwner) -> Option<DragTarget<'_>> {
        let (slot, curve) = self.axis_slot(owner)?;
        if slot.kind == AnchorKind::KeyRepeat1d || !slot.is_calibrated() {
            return None;
        }
        let anchor = if owner == CursorLockOwner::Trigger {
            slot.coords.secondary_pos?
        } else {
            slot.coords.pos
        };
        Some(DragTarget {
            slot,
            anchor,
            curve,
            horizontal_only: owner == CursorLockOwner::Trigger || slot.kind == AnchorKind::Drag1d,
        })
    }

    fn mapping_enabled(&self) -> bool {
        self.is_connected
            && self.is_focused
            && !self.uipi_mismatch
            && !self.suspended
            && self.calibration.is_none()
    }

    fn interrupt(&mut self, reason: SafetyReason) -> Vec<Action> {
        let mut actions = vec![Action::ReleaseAllInputs(reason)];
        if let Some(lock) = self.drag_lock.take() {
            actions.push(Action::ResetAxis(lock.owner));
        }
        self.feedback = None;
        self.mouse_held_by = None;
        self.capture_held_triggers();
        // The executor owns the record of which configured effects reached Windows.
        self.triggers.cancel_all();
        actions
    }

    fn capture_held_triggers(&mut self) {
        self.triggers.capture_held_axis_button("LT");
        self.triggers.capture_held_axis_button("RT");
    }

    fn stop_drag(&mut self, actions: &mut Vec<Action>) {
        if let Some(lock) = self.drag_lock.take() {
            actions.push(Action::MouseUp(lock.button));
            actions.push(Action::ResetAxis(lock.owner));
        }
    }

    pub(crate) fn release_virtual_hold(&mut self) -> Vec<Action> {
        let mut actions = Vec::new();
        self.release_cursor_button(&mut actions);
        actions
    }

    fn release_cursor_button(&mut self, actions: &mut Vec<Action>) {
        if self.mouse_held_by.take().is_some() {
            actions.push(Action::EndVirtualHold);
        }
    }

    fn apply_effects(&mut self, effects: Vec<TriggerEffect>, actions: &mut Vec<Action>) {
        for effect in effects {
            match effect {
                TriggerEffect::Macro { held_by, steps } => {
                    self.apply_macro(held_by.as_deref(), steps, actions);
                }
                TriggerEffect::HeldMacro {
                    key,
                    steps,
                    restore,
                } => {
                    self.held_macro(key, steps, restore, actions);
                }
                TriggerEffect::EnterLayer { key, config } if self.mapping_enabled() => {
                    let locks_axes = config.lock_axes == Some(true);
                    let on_enter = config.on_enter.clone();
                    let on_exit = config.on_exit.clone();
                    if self.triggers.activate_layer(key.clone(), config) {
                        self.feedback = Some(Feedback::Layer);
                        if locks_axes {
                            self.cancel_repeat(StickBinding::Left, actions);
                            self.cancel_repeat(StickBinding::Right, actions);
                            self.stop_drag(actions);
                            self.release_cursor_button(actions);
                            self.capture_held_triggers();
                        }
                        if let Some(exit) = on_exit {
                            self.held_macro(key, on_enter.unwrap_or_default(), Some(exit), actions);
                        } else if let Some(steps) = on_enter {
                            self.apply_macro(Some(&key), steps, actions);
                        }
                    }
                }
                TriggerEffect::LayerExited => self.feedback = Some(Feedback::Layer),
                TriggerEffect::ButtonReleased(key)
                    if self.mouse_held_by.as_deref() == Some(&key) =>
                {
                    self.release_cursor_button(actions);
                }
                _ => {}
            }
        }
    }

    fn held_macro(
        &mut self,
        key: String,
        steps: Vec<MacroStep>,
        restore: Option<Vec<MacroStep>>,
        actions: &mut Vec<Action>,
    ) {
        let mut body = Vec::new();
        self.apply_macro(restore.as_ref().map(|_| key.as_str()), steps, &mut body);
        actions.push(Action::HeldMacro { key, restore, body });
    }

    fn apply_macro(
        &mut self,
        held_by: Option<&str>,
        steps: Vec<MacroStep>,
        actions: &mut Vec<Action>,
    ) {
        // Mixed macros cross the machine/Win32 boundary. Put their stateful steps
        // on the same clock as keyboard, pointer and wait stages.
        let ordered = self.mapping_enabled()
            && steps.len() > 1
            && steps
                .iter()
                .any(|s| matches!(s, MacroStep::Internal { .. }));
        self.next_macro_id = self.next_macro_id.wrapping_add(1);
        let macro_id = self.next_macro_id;
        let mut external = Vec::new();
        for step in steps {
            match step {
                step @ (MacroStep::Internal { .. } | MacroStep::ClickPoint { .. }) if ordered => {
                    if !external.is_empty() {
                        actions.push(Action::Macro(std::mem::take(&mut external)));
                    }
                    let owner = held_by
                        .and_then(|key| self.triggers.press_id(key).map(|id| (key.to_owned(), id)));
                    actions.push(Action::OrderedStep(OrderedStep {
                        step,
                        owner,
                        macro_id,
                    }));
                }
                MacroStep::Internal { command } if self.mapping_enabled() || step.is_global() => {
                    if !external.is_empty() {
                        actions.push(Action::Macro(std::mem::take(&mut external)));
                    }
                    self.apply_internal(command, held_by, actions);
                }
                MacroStep::Internal { .. } => {}
                step @ MacroStep::ClickPoint { .. } if self.mapping_enabled() => {
                    if !external.is_empty() {
                        actions.push(Action::Macro(std::mem::take(&mut external)));
                    }
                    self.stop_drag(actions);
                    self.release_cursor_button(actions);
                    external.push(step);
                }
                step if self.mapping_enabled() => external.push(step),
                _ => {}
            }
        }
        if !external.is_empty() {
            actions.push(Action::Macro(external));
        }
    }

    pub(crate) fn run_ordered_step(&mut self, ordered: OrderedStep) -> Vec<Action> {
        let mut actions = Vec::new();
        let held_by = ordered.owner.as_ref().map(|(key, _)| key.as_str());
        if matches!(
            ordered.step,
            MacroStep::Internal {
                command: InternalCommand::MouseLeftHold
            }
        ) && ordered
            .owner
            .as_ref()
            .is_some_and(|(key, id)| self.triggers.press_id(key) != Some(*id))
        {
            return actions;
        }
        self.apply_macro(held_by, vec![ordered.step], &mut actions);
        actions
    }

    fn apply_internal(
        &mut self,
        command: InternalCommand,
        held_by: Option<&str>,
        actions: &mut Vec<Action>,
    ) {
        use InternalCommand::*;
        match command {
            ToggleCursorMode => {
                self.cancel_repeat(StickBinding::Left, actions);
                self.cancel_repeat(StickBinding::Right, actions);
                self.stop_drag(actions);
                self.release_cursor_button(actions);
                self.capture_held_triggers();
                self.cursor_mode = !self.cursor_mode;
                self.feedback = Some(Feedback::Layer);
            }
            PrevLeftSlot => self.cycle_slot(StickBinding::Left, false, actions),
            NextLeftSlot => self.cycle_slot(StickBinding::Left, true, actions),
            PrevRightSlot => self.cycle_slot(StickBinding::Right, false, actions),
            NextRightSlot => self.cycle_slot(StickBinding::Right, true, actions),
            PrevSlotPage => self.cycle_page(false, actions),
            NextSlotPage => self.cycle_page(true, actions),
            PrevLayout | NextLayout => {
                if let Some(layouts) = self
                    .profile
                    .layouts
                    .as_deref()
                    .filter(|layouts| layouts.len() > 1)
                {
                    if let Some(index) = layouts
                        .iter()
                        .position(|layout| layout.id == self.profile.active_layout_id)
                    {
                        let next = layouts[wrap(index, layouts.len(), command == NextLayout)]
                            .id
                            .clone();
                        self.release_cursor_button(actions);
                        self.stop_drag(actions);
                        self.cancel_repeat(StickBinding::Left, actions);
                        self.cancel_repeat(StickBinding::Right, actions);
                        actions.push(Action::ActivateLayout(next));
                    }
                }
            }
            ResetActiveSlot => {
                let (_, slot) = self.selected(self.displayed_stick);
                if let Some(pos) = slot
                    .filter(|slot| slot.kind != AnchorKind::KeyRepeat1d && slot.is_calibrated())
                    .and_then(|slot| slot.coords.reset_pos)
                {
                    self.stop_drag(actions);
                    actions.push(Action::Macro(vec![MacroStep::ClickPoint {
                        pos,
                        button: MouseButton::Left,
                    }]));
                }
            }
            ToggleSuspend => actions.extend(self.set_suspended(!self.suspended)),
            OpenMainWindow => actions.push(Action::OpenMainWindow),
            MouseLeftHold if self.virtual_cursor_enabled() && self.mouse_held_by.is_none() => {
                if let Some(key) = held_by {
                    self.mouse_held_by = Some(key.into());
                    actions.push(Action::StartVirtualHold);
                } else {
                    actions.push(Action::MouseDown(MouseButton::Left));
                    actions.push(Action::MouseUp(MouseButton::Left));
                }
            }
            MouseMiddleClick if self.virtual_cursor_enabled() => {
                actions.push(Action::MouseDown(MouseButton::Middle));
                actions.push(Action::MouseUp(MouseButton::Middle));
            }
            MouseLeftHold | MouseMiddleClick => {}
        }
    }

    fn selected(&self, stick: StickBinding) -> (Option<&SlotPage>, Option<&AnchorSlot>) {
        let selection = match stick {
            StickBinding::Left => self.left,
            StickBinding::Right => self.right,
        };
        let page = self
            .profile
            .pages
            .iter()
            .filter(|page| page.stick_binding == stick)
            .nth(selection.page);
        (page, page.and_then(|page| page.slots.get(selection.slot)))
    }

    fn cycle_slot(&mut self, stick: StickBinding, forward: bool, actions: &mut Vec<Action>) {
        let (page, _) = self.selected(stick);
        let count = page.map_or(0, |page| page.slots.len());
        if count > 1 {
            self.stop_drag_for_stick(stick, actions);
            let selection = match stick {
                StickBinding::Left => &mut self.left,
                StickBinding::Right => &mut self.right,
            };
            selection.slot = wrap(selection.slot, count, forward);
            self.feedback = Some(Feedback::Slot {
                first: selection.slot == 0,
            });
        }
        self.displayed_stick = stick;
    }

    fn cycle_page(&mut self, forward: bool, actions: &mut Vec<Action>) {
        let count = self
            .profile
            .pages
            .iter()
            .filter(|page| page.stick_binding == StickBinding::Left)
            .count();
        if count > 1 {
            self.stop_drag_for_stick(StickBinding::Left, actions);
            self.feedback = Some(Feedback::Slot { first: true });
            self.left = Selection {
                page: wrap(self.left.page, count, forward),
                slot: 0,
            };
        }
        self.displayed_stick = StickBinding::Left;
    }

    fn stop_drag_for_stick(&mut self, stick: StickBinding, actions: &mut Vec<Action>) {
        self.coordinate_revision = self.coordinate_revision.wrapping_add(1);
        self.release_cursor_button(actions);
        self.cancel_repeat(stick, actions);
        if self
            .drag_lock
            .is_some_and(|lock| owner_stick(lock.owner) == stick)
        {
            self.stop_drag(actions);
        }
    }

    fn active_hints(&self) -> Vec<ActiveHint> {
        let Some(layer) = self.triggers.active_layer() else {
            return vec![];
        };
        let keys: std::collections::BTreeSet<_> = layer
            .overrides
            .keys()
            .chain(layer.cursor_overrides.keys().filter(|_| self.cursor_mode))
            .collect();
        keys.into_iter()
            .filter_map(|key| {
                let label = binding_label(layer_binding(layer, key, self.cursor_mode)?)?;
                Some(ActiveHint {
                    key: key.clone(),
                    label,
                })
            })
            .collect()
    }
}

struct DragTarget<'a> {
    slot: &'a AnchorSlot,
    anchor: RelativePoint,
    curve: &'a StickCurveConfig,
    horizontal_only: bool,
}

fn owner_stick(owner: CursorLockOwner) -> StickBinding {
    match owner {
        CursorLockOwner::RightStick => StickBinding::Right,
        _ => StickBinding::Left,
    }
}

fn wrap(current: usize, count: usize, forward: bool) -> usize {
    (current + if forward { 1 } else { count - 1 }) % count
}

fn binding_label(trigger: &TriggerConfig) -> Option<String> {
    let steps = match trigger {
        TriggerConfig::Instant { action } => action,
        TriggerConfig::TapHold { on_tap, .. } => on_tap,
        TriggerConfig::MomentaryToggle { on_press, .. } => on_press,
        TriggerConfig::HoldLayer(layer) => return Some(layer.layer_label.clone()),
    };
    steps.iter().find_map(|step| match step {
        MacroStep::KeyChord { keys } => Some(keys.join("+")),
        MacroStep::Internal { command } => match command {
            InternalCommand::PrevLayout => Some("上一布局".into()),
            InternalCommand::NextLayout => Some("下一布局".into()),
            InternalCommand::PrevSlotPage => Some("上一槽位页".into()),
            InternalCommand::NextSlotPage => Some("下一槽位页".into()),
            InternalCommand::MouseMiddleClick => Some("鼠标中键".into()),
            _ => None,
        },
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::profile::default_profile;

    fn point(x: f64, y: f64) -> RelativePoint {
        RelativePoint { rel_x: x, rel_y: y }
    }

    fn key_chord(keys: &[&str]) -> MacroStep {
        MacroStep::KeyChord {
            keys: keys.iter().map(|key| (*key).into()).collect(),
        }
    }

    fn chord(keys: &[&str]) -> Action {
        Action::Macro(vec![key_chord(keys)])
    }

    fn held(key: &str, keys: &[&str], entering: bool) -> Action {
        Action::HeldMacro {
            key: key.into(),
            restore: entering.then(|| vec![key_chord(keys)]),
            body: vec![chord(keys)],
        }
    }

    fn calibrated_profile() -> AppProfile {
        let mut profile = default_profile();
        profile.layouts = None; // Legacy fixture: the machine migrates these points on load.
        let lift = &mut profile.pages[0].slots[0];
        lift.coords.pos = point(0.2, 0.7);
        lift.coords.secondary_pos = Some(point(0.21, 0.8));
        lift.coords.calibrated = Some(true);
        let hdr = &mut profile.pages[2].slots[0];
        hdr.coords.pos = point(0.7, 0.7);
        hdr.coords.panel_switch_pos = Some(point(0.5, 0.65));
        hdr.button = MouseButton::Middle;
        hdr.coords.calibrated = Some(true);
        profile
    }

    #[test]
    fn sampled_panel_uses_the_layout_reference_without_auto_click() {
        let mut profile = calibrated_profile();
        profile
            .panel_samples
            .push(super::super::profile::PanelSample {
                layout_id: profile.active_layout_id.clone(),
                pos: point(0.5, 0.65),
                rgb: [200; 3],
            });
        let mut machine = running(profile);
        let owner = CursorLockOwner::RightStick;
        assert_eq!(machine.panel_sample(owner).unwrap().rgb, [200; 3]);
        assert!(matches!(
            machine.request_drag(owner).last(),
            Some(Action::StartDrag {
                panel_switch: None,
                ..
            })
        ));
    }

    fn running(profile: AppProfile) -> Machine {
        let mut machine = Machine::new(profile).unwrap();
        assert_eq!(machine.mode(), MachineMode::Idle);
        assert!(machine.set_focus(true).is_empty());
        assert_eq!(machine.mode(), MachineMode::Idle);
        assert!(machine.set_connected(true).is_empty());
        assert_eq!(machine.mode(), MachineMode::AnchorMode);
        machine
    }

    #[test]
    fn replacing_profile_invalidates_pick_even_when_target_id_is_reused() {
        let mut machine = running(calibrated_profile());
        machine.start_calibration("primary_lift".into(), "Lift".into());
        machine.replace_profile(calibrated_profile());
        assert_eq!(machine.mode(), MachineMode::AnchorMode);
        assert!(machine.pick_coordinate(point(0.4, 0.5), 640, 480).is_none());
    }

    #[test]
    fn manual_takeover_consumes_press_until_a_fresh_edge() {
        let mut machine = running(calibrated_profile());
        assert!(machine.pointer_button("B", true, 4).is_empty());
        assert!(machine.button("B", true, 8).is_empty());
        assert!(machine.button("B", false, 12).is_empty());
        assert_eq!(machine.button("B", true, 16), [chord(&["Ctrl", "Z"])]);
        assert_eq!(
            machine.pointer_button("MENU", true, 20),
            [Action::OpenMainWindow]
        );
    }

    #[test]
    fn repeat_slot_needs_no_pick_and_respects_mapping_and_gesture_boundaries() {
        use CursorLockOwner::{LeftStick, RightStick, Trigger};
        let mut profile = calibrated_profile();
        let slot = &mut profile.pages[0].slots[0];
        slot.kind = AnchorKind::KeyRepeat1d;
        slot.coords.calibrated = Some(false);
        slot.sensitivity_scale = Some(2.0);
        slot.repeat_config = Some(KeyRepeatConfig {
            negative_keys: vec!["Left".into()],
            positive_keys: vec!["Right".into()],
            min_rate_hz: 1.0,
            max_rate_hz: 8.0,
            axis: None,
        });
        let mut machine = running(profile);
        assert_eq!(machine.repeat_settings(LeftStick).unwrap().2, 2.0);
        machine.button("LS", true, 1);
        assert_eq!(machine.repeat_settings(LeftStick).unwrap().2, 0.6);
        machine.button("LS", false, 2);
        assert!(machine.blocked_anchor_deadzone(LeftStick).is_none());
        machine.request_drag(RightStick);
        assert!(machine.request_drag(LeftStick).is_empty());
        assert!(machine.request_drag(Trigger).is_empty());
        assert_eq!(machine.cursor_lock_owner(), RightStick);
        assert!(machine
            .button("RB", true, 3)
            .contains(&Action::CancelRepeat(LeftStick)));
        assert!(machine.repeat_settings(LeftStick).is_none());
        machine.button("LB", true, 4);
        machine.button("A", true, 5);
        assert!(machine.tick(500).contains(&Action::CancelRepeat(LeftStick)));
        assert!(machine.repeat_settings(LeftStick).is_none());
        machine.button("A", false, 510);
        assert!(machine
            .button("X", true, 520)
            .contains(&Action::CancelRepeat(LeftStick)));
        assert!(machine.repeat_settings(LeftStick).is_none());
        machine.button("X", false, 521);
        machine.button("X", true, 522);
        assert!(machine.repeat_settings(LeftStick).is_some());
        for reason in [
            SafetyReason::FocusLost,
            SafetyReason::Suspended,
            SafetyReason::ControllerDisconnected,
        ] {
            let actions = match reason {
                SafetyReason::FocusLost => machine.set_focus(false),
                SafetyReason::Suspended => machine.set_suspended(true),
                _ => machine.set_connected(false),
            };
            assert!(actions.contains(&Action::ReleaseAllInputs(reason)));
            assert!(machine.repeat_settings(LeftStick).is_none());
            machine.set_focus(true);
            machine.set_suspended(false);
            machine.set_connected(true);
            assert!(machine.repeat_settings(LeftStick).is_some());
        }
    }

    #[test]
    fn layout_commands_wrap_release_the_drag_and_project_only_selected_coordinates() {
        use InternalCommand::{NextLayout, PrevLayout, ResetActiveSlot};
        let mut profile = calibrated_profile();
        profile.sync_layout();
        let slot_id = profile.pages[0].slots[0].id.clone();
        let mut gallery = profile.pages[0].slots[0].coords;
        gallery.pos = point(0.4, 0.5);
        gallery.secondary_pos = Some(point(0.55, 0.7));
        gallery.reset_pos = Some(point(0.8, 0.9));
        gallery.panel_switch_pos = Some(point(0.6, 0.3));
        profile.layouts.as_mut().unwrap()[1]
            .coords
            .insert(slot_id.clone(), gallery);
        for (key, command) in [("X", NextLayout), ("Y", PrevLayout), ("B", ResetActiveSlot)] {
            profile.bindings.insert(
                key.into(),
                TriggerConfig::Instant {
                    action: vec![MacroStep::Internal { command }],
                },
            );
        }
        let mut machine = running(profile);
        let drag = |m: &mut Machine, owner| match m.request_drag(owner).pop().unwrap() {
            Action::StartDrag {
                anchor,
                panel_switch,
                ..
            } => (anchor, panel_switch),
            other => panic!("unexpected {other:?}"),
        };
        assert_eq!(
            drag(&mut machine, CursorLockOwner::LeftStick),
            (point(0.2, 0.7), None)
        );
        let commit = |m: &mut Machine, actions: Vec<Action>| {
            let Some(Action::ActivateLayout(id)) = actions.last() else {
                panic!("missing layout switch")
            };
            m.activate_layout(id.clone());
        };
        let actions = machine.button("X", true, 0);
        assert_eq!(
            actions,
            [
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(CursorLockOwner::LeftStick),
                Action::ActivateLayout("gallery_open".into())
            ]
        );
        assert_eq!(machine.profile().active_layout_id, "default");
        commit(&mut machine, actions);
        let state = machine.runtime_state(false);
        assert_eq!(
            (
                state.active_layout_id.as_str(),
                state.active_layout_name.as_str()
            ),
            ("gallery_open", "展开画廊")
        );
        assert_eq!(
            machine.feedback.take(),
            Some(Feedback::Slot { first: false })
        );
        assert_eq!(machine.profile().pages[0].slots[0].coords, gallery);
        assert_eq!(
            drag(&mut machine, CursorLockOwner::LeftStick),
            (gallery.pos, gallery.panel_switch_pos)
        );
        assert_eq!(
            drag(&mut machine, CursorLockOwner::Trigger),
            (gallery.secondary_pos.unwrap(), gallery.panel_switch_pos)
        );
        assert!(
            matches!(machine.button("B",true,4).last(),Some(Action::Macro(steps))
            if matches!(steps.as_slice(), [MacroStep::ClickPoint { pos, .. }] if Some(*pos) == gallery.reset_pos))
        );
        machine.button("X", false, 8);
        let actions = machine.button("X", true, 12);
        commit(&mut machine, actions);
        assert_eq!(machine.profile().active_layout_id, "scopes_open");
        assert!(machine.request_drag(CursorLockOwner::LeftStick).is_empty());
        assert!(machine.request_drag(CursorLockOwner::Trigger).is_empty());
        machine.button("B", false, 14);
        assert!(machine.button("B", true, 16).is_empty());
        machine.button("X", false, 20);
        let actions = machine.button("X", true, 24);
        commit(&mut machine, actions);
        assert_eq!(
            drag(&mut machine, CursorLockOwner::LeftStick),
            (point(0.2, 0.7), None)
        );
        let actions = machine.button("Y", true, 28);
        commit(&mut machine, actions);
        assert_eq!(machine.profile().active_layout_id, "scopes_open");

        // A separately calibrated reset point is still blocked when the main slot is disabled.
        let mut profile = machine.profile().clone();
        gallery.calibrated = Some(false);
        profile.layouts.as_mut().unwrap()[2]
            .coords
            .insert(slot_id, gallery);
        let mut machine = running(profile);
        assert!(machine.button("B", true, 0).is_empty());
        assert!(machine.request_drag(CursorLockOwner::Trigger).is_empty());
    }

    #[test]
    fn cursor_lock_preempts_and_releases_the_old_mouse_button() {
        use CursorLockOwner::*;

        let mut machine = running(calibrated_profile());
        assert_eq!(
            machine.request_drag(LeftStick),
            vec![Action::StartDrag {
                owner: LeftStick,
                anchor: point(0.2, 0.7),
                panel_switch: Option::None,
                horizontal_only: false,
                button: MouseButton::Left,
                handshake_delay_ms: 12,
            }]
        );
        assert!(machine.request_drag(LeftStick).is_empty());
        assert_eq!(
            machine.request_drag(RightStick),
            vec![
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(LeftStick),
                Action::StartDrag {
                    owner: RightStick,
                    anchor: point(0.7, 0.7),
                    panel_switch: Some(point(0.5, 0.65)),
                    horizontal_only: false,
                    button: MouseButton::Middle,
                    handshake_delay_ms: 12,
                },
            ]
        );
        assert!(machine.release_drag(LeftStick).is_empty());
        assert_eq!(machine.runtime_state(false).cursor_lock_owner, RightStick);
        assert_eq!(
            machine.request_drag(Trigger),
            vec![
                Action::MouseUp(MouseButton::Middle),
                Action::ResetAxis(RightStick),
                Action::StartDrag {
                    owner: Trigger,
                    anchor: point(0.21, 0.8),
                    panel_switch: Option::None,
                    horizontal_only: true,
                    button: MouseButton::Left,
                    handshake_delay_ms: 12,
                },
            ]
        );
        assert_eq!(
            machine.release_drag(Trigger),
            vec![
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(Trigger),
            ]
        );
        assert_eq!(machine.runtime_state(false).cursor_lock_owner, None);
    }

    #[test]
    fn a_macro_point_click_releases_an_active_drag_before_moving_the_pointer() {
        let mut profile = calibrated_profile();
        let click = MacroStep::ClickPoint {
            pos: point(0.4, 0.6),
            button: MouseButton::Left,
        };
        profile.bindings.insert(
            "B".into(),
            TriggerConfig::Instant {
                action: vec![MacroStep::Wait { ms: 25 }, click.clone()],
            },
        );
        let mut machine = running(profile);
        machine.request_drag(CursorLockOwner::LeftStick);
        assert_eq!(
            machine.button("B", true, 0),
            vec![
                Action::Macro(vec![MacroStep::Wait { ms: 25 }]),
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(CursorLockOwner::LeftStick),
                Action::Macro(vec![click]),
            ]
        );
        assert_eq!(
            machine.runtime_state(false).cursor_lock_owner,
            CursorLockOwner::None
        );
    }

    #[test]
    fn fullscreen_restores_held_rt_before_exit_and_ignores_its_late_release() {
        let mut machine = running(calibrated_profile());
        machine.request_drag(CursorLockOwner::LeftStick);
        assert!(machine.button("A", true, 0).is_empty());
        assert!(machine.tick(219).is_empty());
        assert_eq!(
            machine.tick(220),
            vec![
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(CursorLockOwner::LeftStick),
                held("A", &["Ctrl", "F"], true),
            ]
        );
        assert_eq!(machine.mode(), MachineMode::HoldSubLayer);
        assert_eq!(machine.runtime_state(false).mode, RuntimeMode::Anchor);
        assert_eq!(
            machine.runtime_state(false).active_layer_id.as_deref(),
            Some("fullscreen_inspect")
        );
        assert_eq!(
            machine.runtime_state(false).active_hints,
            vec![ActiveHint {
                key: "RT".into(),
                label: "Ctrl+D".into()
            }]
        );
        assert!(machine.axes_locked());
        assert!(machine.request_drag(CursorLockOwner::RightStick).is_empty());
        assert!(machine.button("RB", true, 222).is_empty());
        assert!(machine.button("RB", false, 223).is_empty());
        assert_eq!(
            machine.button("RT", true, 224),
            vec![held("RT", &["Ctrl", "D"], true)]
        );
        assert!(machine.button("RT", true, 228).is_empty());
        assert_eq!(
            machine.button("A", false, 240),
            vec![
                held("RT", &["Ctrl", "D"], false),
                held("A", &["Ctrl", "F"], false),
            ]
        );
        assert_eq!(machine.mode(), MachineMode::AnchorMode);
        assert!(machine.request_drag(CursorLockOwner::Trigger).is_empty());
        assert!(machine.button("RT", false, 244).is_empty());
        assert!(matches!(
            machine.request_drag(CursorLockOwner::Trigger).as_slice(),
            [Action::StartDrag {
                owner: CursorLockOwner::Trigger,
                ..
            }]
        ));
    }

    #[test]
    fn rt_can_toggle_repeatedly_and_is_not_restored_twice() {
        let mut machine = running(default_profile());
        machine.button("A", true, 0);
        assert_eq!(machine.tick(220), vec![held("A", &["Ctrl", "F"], true)]);
        for now in [224, 240] {
            assert_eq!(
                machine.button("RT", true, now),
                vec![held("RT", &["Ctrl", "D"], true)]
            );
            assert_eq!(
                machine.button("RT", false, now + 4),
                vec![held("RT", &["Ctrl", "D"], false)]
            );
        }
        assert_eq!(
            machine.button("A", false, 248),
            vec![held("A", &["Ctrl", "F"], false)]
        );
    }

    #[test]
    fn holding_rt_before_entering_fullscreen_requires_a_fresh_trigger_press() {
        let mut machine = running(calibrated_profile());
        assert!(machine.button("RT", true, 0).is_empty());
        machine.request_drag(CursorLockOwner::Trigger);
        machine.button("A", true, 4);
        assert_eq!(
            machine.tick(224),
            vec![
                Action::MouseUp(MouseButton::Left),
                Action::ResetAxis(CursorLockOwner::Trigger),
                held("A", &["Ctrl", "F"], true),
            ]
        );
        assert_eq!(
            machine.button("A", false, 228),
            vec![held("A", &["Ctrl", "F"], false)]
        );
        assert!(machine.request_drag(CursorLockOwner::Trigger).is_empty());
        assert!(machine.button("RT", false, 232).is_empty());
        assert_eq!(machine.request_drag(CursorLockOwner::Trigger).len(), 1);
    }

    #[test]
    fn releasing_an_outer_layer_unwinds_nested_toggles_and_layers_in_order() {
        let mut profile = default_profile();
        let inspect = profile.bindings.remove("A").unwrap();
        let TriggerConfig::HoldLayer(layer) = profile.bindings.get_mut("LS").unwrap() else {
            panic!("expected LS layer");
        };
        layer.overrides.insert("A".into(), inspect);
        layer.on_exit = Some(vec![key_chord(&["Shift", "H"])]);
        let mut machine = running(profile);
        assert_eq!(
            machine.button("LS", true, 0),
            vec![Action::HeldMacro {
                key: "LS".into(),
                restore: Some(vec![key_chord(&["Shift", "H"])]),
                body: vec![]
            }]
        );
        assert!(machine.button("A", true, 4).is_empty());
        assert_eq!(machine.tick(224), vec![held("A", &["Ctrl", "F"], true)]);
        assert_eq!(
            machine.button("RT", true, 228),
            vec![held("RT", &["Ctrl", "D"], true)]
        );
        assert_eq!(
            machine.button("LS", false, 232),
            vec![
                held("RT", &["Ctrl", "D"], false),
                held("A", &["Ctrl", "F"], false),
                held("LS", &["Shift", "H"], false),
            ]
        );
        assert!(machine.button("A", false, 236).is_empty());
        assert!(machine.button("RT", false, 240).is_empty());
        assert_eq!(machine.mode(), MachineMode::AnchorMode);
    }

    #[test]
    fn default_instant_tap_hold_and_cursor_overrides_are_executed() {
        let mut machine = running(calibrated_profile());
        machine.button("A", true, 0);
        assert_eq!(machine.button("A", false, 50), vec![chord(&["Space"])]);
        machine.button("RS", true, 60);
        assert_eq!(
            machine.button("RS", false, 100),
            vec![chord(&["Ctrl", "D"])]
        );
        machine.button("RS", true, 120);
        assert_eq!(machine.tick(340), vec![chord(&["Shift", "D"])]);
        assert!(machine.button("RS", false, 350).is_empty());
        assert_eq!(machine.button("B", true, 360), vec![chord(&["Ctrl", "Z"])]);
        assert!(machine.button("B", true, 364).is_empty());
        machine.button("X", true, 368);
        assert!(machine.virtual_cursor_enabled());
        machine.button("A", true, 372);
        assert_eq!(
            machine.button("A", false, 400),
            vec![
                Action::MouseDown(MouseButton::Left),
                Action::MouseUp(MouseButton::Left),
            ]
        );
        machine.button("LS", true, 404);
        assert_eq!(
            machine.axis_settings(CursorLockOwner::LeftStick).unwrap().1,
            0.30
        );
        assert_eq!(
            machine.button("A", true, 408),
            vec![
                Action::MouseDown(MouseButton::Middle),
                Action::MouseUp(MouseButton::Middle),
            ]
        );
        machine.button("LS", false, 412);
        assert_eq!(machine.mode(), MachineMode::CursorMode);
    }

    #[test]
    fn double_tap_supersedes_single_tap_but_does_not_swallow_a_hold() {
        let mut profile = default_profile();
        profile.bindings.insert(
            "A".into(),
            TriggerConfig::TapHold {
                hold_ms: 220,
                on_tap: vec![key_chord(&["Space"])],
                on_hold: vec![key_chord(&["F"])],
                on_double_tap: Some(vec![key_chord(&["D"])]),
                on_hold_layer: None,
            },
        );
        let mut machine = running(profile);
        machine.button("A", true, 0);
        assert!(machine.button("A", false, 20).is_empty());
        assert!(machine.tick(269).is_empty());
        assert_eq!(machine.tick(270), vec![chord(&["Space"])]);
        machine.button("A", true, 300);
        machine.button("A", false, 310);
        machine.button("A", true, 400);
        assert_eq!(machine.button("A", false, 420), vec![chord(&["D"])]);
        assert!(machine.tick(700).is_empty());
        machine.button("A", true, 710);
        machine.button("A", false, 720);
        machine.button("A", true, 730);
        assert_eq!(machine.tick(950), vec![chord(&["Space"]), chord(&["F"])]);
        assert!(machine.button("A", false, 954).is_empty());
    }

    #[test]
    fn focus_loss_releases_inputs_without_sending_shortcuts_to_another_app() {
        let mut machine = running(calibrated_profile());
        machine.button("A", true, 0);
        machine.tick(220);
        machine.button("RT", true, 224);
        assert_eq!(
            machine.set_focus(false),
            vec![Action::ReleaseAllInputs(SafetyReason::FocusLost)]
        );
        assert_eq!(machine.mode(), MachineMode::Idle);
        assert!(machine.runtime_state(false).active_layer_id.is_none());
        machine.set_focus(true);
        assert!(machine.button("A", false, 228).is_empty());
        assert!(machine.button("RT", false, 232).is_empty());
        assert_eq!(machine.mode(), MachineMode::AnchorMode);
    }

    #[test]
    fn pause_is_immediate_and_unwinds_fullscreen_while_resolve_is_still_focused() {
        let mut machine = running(default_profile());
        machine.button("A", true, 0);
        machine.tick(220);
        machine.button("RT", true, 224);
        assert_eq!(
            machine.set_suspended(true),
            vec![Action::ReleaseAllInputs(SafetyReason::Suspended),]
        );
        assert_eq!(machine.mode(), MachineMode::Suspended);
        assert!(machine.button("RT", false, 228).is_empty());
        assert!(machine.button("A", false, 232).is_empty());
    }

    #[test]
    fn view_suspend_and_calibration_resume_the_base_mode() {
        let mut machine = running(default_profile());
        machine.button("X", true, 0);
        machine.button("View", true, 4);
        assert_eq!(
            machine.tick(224),
            vec![Action::ReleaseAllInputs(SafetyReason::Suspended)]
        );
        assert_eq!(machine.mode(), MachineMode::Suspended);
        machine.button("View", false, 228);
        machine.button("View", true, 232);
        assert!(machine.tick(452).is_empty());
        assert_eq!(machine.mode(), MachineMode::CursorMode);
        assert_eq!(
            machine.start_calibration("primary_lift".into(), "Lift reset point".into()),
            vec![Action::ReleaseAllInputs(SafetyReason::Calibration),]
        );
        assert_eq!(machine.mode(), MachineMode::Calibrating);
        assert_eq!(
            machine.runtime_state(false).active_slot_label,
            "Lift reset point"
        );
        assert!(machine
            .pick_coordinate(point(1.1, 0.0), 1920, 1080)
            .is_none());
        assert!(
            matches!(machine.pick_coordinate(point(0.25, 0.5), 1920, 1080),
            Some(Action::CoordPicked(CoordPickResult { target_id, .. })) if target_id == "primary_lift")
        );
        assert_eq!(machine.mode(), MachineMode::CursorMode);
    }

    #[test]
    fn a_delayed_hold_cannot_attach_to_a_new_press_of_the_same_key() {
        let mut profile = calibrated_profile();
        profile.cursor_overrides.insert(
            "B".into(),
            TriggerConfig::Instant {
                action: vec![
                    MacroStep::Wait { ms: 50 },
                    MacroStep::Internal {
                        command: InternalCommand::MouseLeftHold,
                    },
                ],
            },
        );
        let mut machine = running(profile);
        machine.button("X", true, 0);
        let deferred = |mut actions: Vec<Action>| match actions.pop().unwrap() {
            Action::OrderedStep(step) => step,
            other => panic!("unexpected {other:?}"),
        };
        let stale = deferred(machine.button("B", true, 4));
        machine.button("B", false, 8);
        let current = deferred(machine.button("B", true, 12));
        assert!(machine.run_ordered_step(stale).is_empty());
        assert_eq!(
            machine.run_ordered_step(current),
            [Action::StartVirtualHold]
        );
        assert!(!machine.runtime_state(false).is_virtual_mouse_down);
        assert!(machine.runtime_state(true).is_virtual_mouse_down);
        assert_eq!(machine.button("B", false, 72), [Action::EndVirtualHold]);
        machine.physical_mouse_moved();
        assert!(!machine.runtime_state(false).is_virtual_mouse_down);
    }

    #[test]
    fn uncalibrated_anchors_and_inactive_environments_emit_no_drag() {
        let mut machine = running(default_profile());
        assert!(machine.request_drag(CursorLockOwner::LeftStick).is_empty());
        assert_eq!(
            machine.physical_mouse_moved(),
            vec![Action::ReleaseAllInputs(SafetyReason::PhysicalMouse)]
        );
        assert_eq!(
            machine.set_connected(false),
            vec![Action::ReleaseAllInputs(
                SafetyReason::ControllerDisconnected
            )]
        );
        assert_eq!(machine.mode(), MachineMode::Idle);
        assert_eq!(
            machine.panic_release(),
            vec![Action::ReleaseAllInputs(SafetyReason::Panic)]
        );
        assert_eq!(machine.mode(), MachineMode::Suspended);
    }
}
