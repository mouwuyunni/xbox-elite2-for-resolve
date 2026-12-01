use std::collections::BTreeMap;

use super::profile::{AppProfile, HoldLayerConfig, HoldLayerTrigger, MacroStep, TriggerConfig};

const DOUBLE_TAP_MS: u64 = 250;

#[derive(Debug)]
pub(super) enum TriggerEffect {
    Macro {
        held_by: Option<String>,
        steps: Vec<MacroStep>,
    },
    HeldMacro {
        key: String,
        steps: Vec<MacroStep>,
        // Some on entry, None on normal release.
        restore: Option<Vec<MacroStep>>,
    },
    EnterLayer {
        key: String,
        config: HoldLayerConfig,
    },
    ButtonReleased(String),
    LayerExited,
}

#[derive(Debug)]
enum PressKind {
    Passive,
    Momentary {
        on_release: Vec<MacroStep>,
    },
    Armed {
        hold_at: u64,
        on_tap: Vec<MacroStep>,
        on_hold: Vec<MacroStep>,
        on_double_tap: Option<Vec<MacroStep>>,
        on_hold_layer: Option<Box<HoldLayerTrigger>>,
        first_tap: Option<Vec<MacroStep>>,
    },
}

#[derive(Debug)]
struct Press {
    id: u64,
    key: String,
    scope_depth: usize,
    kind: PressKind,
}

#[derive(Debug)]
struct PendingTap {
    key: String,
    scope_depth: usize,
    due_at: u64,
    steps: Vec<MacroStep>,
}

#[derive(Debug)]
struct Layer {
    key: String,
    config: HoldLayerConfig,
}

#[derive(Debug, Default)]
pub(super) struct TriggerEngine {
    next_press_id: u64,
    held_buttons: BTreeMap<String, bool>,
    presses: Vec<Press>,
    pending_taps: Vec<PendingTap>,
    layers: Vec<Layer>,
}

impl TriggerEngine {
    pub(super) fn has_pending_bindings(&self) -> bool {
        !self.presses.is_empty() || !self.pending_taps.is_empty()
    }

    pub(super) fn active_layer(&self) -> Option<&HoldLayerConfig> {
        self.layers.last().map(|layer| &layer.config)
    }

    pub(super) fn axes_locked(&self) -> bool {
        self.layers
            .iter()
            .any(|layer| layer.config.lock_axes == Some(true))
    }

    pub(super) fn sensitivity_scale(&self) -> f64 {
        self.layers
            .iter()
            .filter_map(|layer| layer.config.sensitivity_scale)
            .product()
    }

    pub(super) fn press_id(&self, key: &str) -> Option<u64> {
        self.presses
            .iter()
            .find(|press| press.key == key)
            .map(|press| press.id)
    }

    pub(super) fn is_held(&self, key: &str) -> bool {
        self.held_buttons.contains_key(key)
    }

    pub(super) fn axis_button_captured(&self, key: &str) -> bool {
        self.held_buttons.get(key).copied().unwrap_or(false)
    }

    pub(super) fn capture_held_axis_button(&mut self, key: &str) {
        if let Some(captured) = self.held_buttons.get_mut(key) {
            *captured = true;
        }
    }

    pub(super) fn binding<'a>(
        &'a self,
        profile: &'a AppProfile,
        key: &str,
        cursor_mode: bool,
    ) -> Option<&'a TriggerConfig> {
        for layer in self.layers.iter().rev() {
            if let Some(binding) = layer_binding(&layer.config, key, cursor_mode) {
                return Some(binding);
            }
        }
        if cursor_mode {
            if let Some(binding) = profile.cursor_overrides.get(key) {
                return Some(binding);
            }
        }
        profile.bindings.get(key)
    }

    pub(super) fn press(
        &mut self,
        key: &str,
        now_ms: u64,
        trigger: Option<TriggerConfig>,
    ) -> Vec<TriggerEffect> {
        if self.is_held(key) {
            return vec![];
        }
        self.held_buttons.insert(key.into(), trigger.is_some());
        let Some(trigger) = trigger else {
            return vec![];
        };
        let scope_depth = self.layers.len();
        let mut effects = Vec::new();
        let kind = match trigger {
            TriggerConfig::Instant { action } => {
                emit_macro(&mut effects, Some(key), action);
                PressKind::Passive
            }
            TriggerConfig::MomentaryToggle {
                on_press,
                on_release,
            } => {
                effects.push(TriggerEffect::HeldMacro {
                    key: key.into(),
                    steps: on_press,
                    restore: Some(on_release.clone()),
                });
                PressKind::Momentary { on_release }
            }
            TriggerConfig::HoldLayer(config) => {
                effects.push(TriggerEffect::EnterLayer {
                    key: key.into(),
                    config,
                });
                PressKind::Passive
            }
            TriggerConfig::TapHold {
                hold_ms,
                on_tap,
                on_hold,
                on_double_tap,
                on_hold_layer,
            } => {
                let first_tap = self
                    .pending_taps
                    .iter()
                    .position(|tap| {
                        on_double_tap.is_some()
                            && tap.key == key
                            && tap.scope_depth == scope_depth
                            && now_ms < tap.due_at
                    })
                    .map(|index| self.pending_taps.remove(index).steps);
                PressKind::Armed {
                    hold_at: now_ms.saturating_add(hold_ms),
                    on_tap,
                    on_hold,
                    on_double_tap,
                    on_hold_layer,
                    first_tap,
                }
            }
        };
        self.next_press_id = self.next_press_id.wrapping_add(1);
        self.presses.push(Press {
            id: self.next_press_id,
            key: key.into(),
            scope_depth,
            kind,
        });
        effects
    }

    pub(super) fn release(&mut self, key: &str, now_ms: u64) -> Vec<TriggerEffect> {
        self.held_buttons.remove(key);
        let Some(index) = self.presses.iter().position(|press| press.key == key) else {
            return vec![];
        };
        let press = self.presses.remove(index);
        let mut effects = Vec::new();
        if let PressKind::Armed {
            on_tap,
            on_double_tap,
            first_tap,
            ..
        } = press.kind
        {
            match (on_double_tap, first_tap) {
                (Some(double_tap), Some(_)) => emit_macro(&mut effects, None, double_tap),
                (Some(_), None) => self.pending_taps.push(PendingTap {
                    key: key.into(),
                    scope_depth: press.scope_depth,
                    due_at: now_ms.saturating_add(DOUBLE_TAP_MS),
                    steps: on_tap,
                }),
                (None, _) => emit_macro(&mut effects, None, on_tap),
            }
            effects.push(TriggerEffect::ButtonReleased(press.key));
        } else {
            release_press(press, &mut effects);
        }
        if let Some(index) = self.layers.iter().position(|layer| layer.key == key) {
            self.close_layers_from(index, &mut effects);
        }
        effects
    }

    /// Advance one deadline at a time so the state machine can apply internal commands
    /// such as suspend before processing any other held button.
    pub(super) fn advance_one(&mut self, now_ms: u64) -> Option<Vec<TriggerEffect>> {
        let tap = self
            .pending_taps
            .iter()
            .enumerate()
            .min_by_key(|(_, tap)| tap.due_at);
        let hold = self
            .presses
            .iter()
            .enumerate()
            .filter_map(|(index, press)| {
                if let PressKind::Armed { hold_at, .. } = press.kind {
                    Some((index, hold_at))
                } else {
                    None
                }
            })
            .min_by_key(|&(_, hold_at)| hold_at);

        let mut effects = Vec::new();
        if let Some((index, tap)) = tap {
            if tap.due_at <= now_ms && hold.is_none_or(|(_, hold_at)| tap.due_at <= hold_at) {
                emit_macro(&mut effects, None, self.pending_taps.remove(index).steps);
                return Some(effects);
            }
        }
        let (index, _) = hold.filter(|&(_, hold_at)| hold_at <= now_ms)?;
        let press = &mut self.presses[index];
        let PressKind::Armed {
            on_hold,
            on_hold_layer,
            first_tap,
            ..
        } = std::mem::replace(&mut press.kind, PressKind::Passive)
        else {
            unreachable!("only armed presses have hold deadlines");
        };
        if let Some(first_tap) = first_tap {
            emit_macro(&mut effects, None, first_tap);
        }
        let key = press.key.clone();
        emit_macro(&mut effects, Some(&key), on_hold);
        if let Some(on_hold_layer) = on_hold_layer {
            let HoldLayerTrigger::HoldLayer(config) = *on_hold_layer;
            effects.push(TriggerEffect::EnterLayer { key, config });
        }
        Some(effects)
    }

    pub(super) fn cancel_all(&mut self) {
        self.layers.clear();
        self.presses.clear();
        self.pending_taps.clear();
    }

    pub(super) fn forget_buttons(&mut self) {
        self.held_buttons.clear();
    }

    pub(super) fn activate_layer(&mut self, key: String, config: HoldLayerConfig) -> bool {
        let Some(press) = self.presses.iter_mut().find(|press| press.key == key) else {
            return false;
        };
        press.scope_depth = self.layers.len();
        self.layers.push(Layer { key, config });
        true
    }

    fn close_layers_from(&mut self, index: usize, effects: &mut Vec<TriggerEffect>) {
        while self.layers.len() > index {
            let depth = self.layers.len();
            self.pending_taps.retain(|tap| tap.scope_depth < depth);
            effects.push(TriggerEffect::LayerExited);
            let layer = self.layers.pop().expect("layer stack is nonempty");
            for press_index in (0..self.presses.len()).rev() {
                let press = &self.presses[press_index];
                if press.scope_depth >= depth || press.key == layer.key {
                    let press = self.presses.remove(press_index);
                    release_press(press, effects);
                }
            }
            if let Some(on_exit) = layer.config.on_exit {
                effects.push(TriggerEffect::HeldMacro {
                    key: layer.key,
                    steps: on_exit,
                    restore: None,
                });
            }
        }
    }
}

pub(super) fn layer_binding<'a>(
    layer: &'a HoldLayerConfig,
    key: &str,
    cursor_mode: bool,
) -> Option<&'a TriggerConfig> {
    if cursor_mode {
        if let Some(binding) = layer.cursor_overrides.get(key) {
            return Some(binding);
        }
    }
    layer.overrides.get(key)
}

fn emit_macro(effects: &mut Vec<TriggerEffect>, held_by: Option<&str>, steps: Vec<MacroStep>) {
    if !steps.is_empty() {
        effects.push(TriggerEffect::Macro {
            held_by: held_by.map(str::to_owned),
            steps,
        });
    }
}

fn release_press(press: Press, effects: &mut Vec<TriggerEffect>) {
    if let PressKind::Momentary { on_release } = press.kind {
        effects.push(TriggerEffect::HeldMacro {
            key: press.key.clone(),
            steps: on_release,
            restore: None,
        });
    }
    effects.push(TriggerEffect::ButtonReleased(press.key));
}
