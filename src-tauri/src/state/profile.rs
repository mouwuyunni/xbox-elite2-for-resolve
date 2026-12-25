use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

const PROFILE_VERSION: u32 = 1;
const DEFAULT_HOLD_MS: u64 = 220;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum MouseButton {
    Left,
    Middle,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RelativePoint {
    pub rel_x: f64,
    pub rel_y: f64,
}

impl RelativePoint {
    pub(crate) fn is_valid(self) -> bool {
        (0.0..=1.0).contains(&self.rel_x) && (0.0..=1.0).contains(&self.rel_y)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum AnchorKind {
    #[serde(rename = "drag_2d")]
    Drag2d,
    #[serde(rename = "drag_1d")]
    Drag1d,
    #[serde(rename = "key_repeat_1d")]
    KeyRepeat1d,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum RepeatAxis {
    #[default]
    X,
    Y,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeyRepeatConfig {
    pub negative_keys: Vec<String>,
    pub positive_keys: Vec<String>,
    pub min_rate_hz: f64,
    pub max_rate_hz: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axis: Option<RepeatAxis>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SlotCoords {
    pub pos: RelativePoint,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calibrated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secondary_pos: Option<RelativePoint>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_pos: Option<RelativePoint>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub panel_switch_pos: Option<RelativePoint>,
}

impl SlotCoords {
    fn uncalibrated() -> Self {
        Self {
            pos: RelativePoint {
                rel_x: 0.0,
                rel_y: 0.0,
            },
            calibrated: Some(false),
            secondary_pos: None,
            reset_pos: None,
            panel_switch_pos: None,
        }
    }

    pub(crate) fn is_calibrated(&self) -> bool {
        self.calibrated.unwrap_or(true)
    }

    fn validate(&self, path: &str) -> io::Result<()> {
        for (field, pos) in [
            ("pos", Some(self.pos)),
            ("secondaryPos", self.secondary_pos),
            ("resetPos", self.reset_pos),
            ("panelSwitchPos", self.panel_switch_pos),
        ] {
            if let Some(pos) = pos {
                validate_point(pos, &format!("{path}.{field}"))?;
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LayoutPreset {
    pub id: String,
    pub name: String,
    pub coords: BTreeMap<String, SlotCoords>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct RecenterDragConfig {
    pub enabled: bool,
    pub edge_margin_px: u32,
}

impl Default for RecenterDragConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            edge_margin_px: 24,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AnchorSlot {
    pub id: String,
    pub label: String,
    pub kind: AnchorKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat_config: Option<KeyRepeatConfig>,
    pub button: MouseButton,
    #[serde(flatten)]
    pub coords: SlotCoords,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sensitivity_scale: Option<f64>,
}

impl AnchorSlot {
    pub(crate) fn is_calibrated(&self) -> bool {
        self.kind == AnchorKind::KeyRepeat1d || self.coords.is_calibrated()
    }

    fn validate(&self, path: &str) -> io::Result<()> {
        if self.id.trim().is_empty() {
            return Err(invalid(format!("{path}.id 不能为空")));
        }
        if self.label.trim().is_empty() {
            return Err(invalid(format!("{path}.label 不能为空")));
        }
        if !valid_scale(self.sensitivity_scale) {
            return Err(invalid(format!(
                "{path}.sensitivityScale 必须大于 0 且不超过 16"
            )));
        }
        if self.kind == AnchorKind::KeyRepeat1d && self.repeat_config.is_none() {
            return Err(invalid(format!("{path}.repeatConfig 必填")));
        }
        if let Some(config) = &self.repeat_config {
            for (field, keys) in [
                ("negativeKeys", &config.negative_keys),
                ("positiveKeys", &config.positive_keys),
            ] {
                validate_keys(keys, &format!("{path}.repeatConfig.{field}"))?;
            }
            if !(0.5..=60.0).contains(&config.min_rate_hz)
                || !(config.min_rate_hz..=60.0).contains(&config.max_rate_hz)
            {
                return Err(invalid(format!("{path}.repeatConfig 频率超出允许范围")));
            }
        }
        self.coords.validate(path)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum StickBinding {
    Left,
    Right,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SlotPage {
    pub id: String,
    pub name: String,
    pub stick_binding: StickBinding,
    pub slots: Vec<AnchorSlot>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InternalCommand {
    ToggleCursorMode,
    PrevLeftSlot,
    NextLeftSlot,
    PrevRightSlot,
    NextRightSlot,
    PrevSlotPage,
    NextSlotPage,
    PrevLayout,
    NextLayout,
    ResetActiveSlot,
    ToggleSuspend,
    OpenMainWindow,
    MouseLeftHold,
    MouseMiddleClick,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum MacroStep {
    KeyChord {
        keys: Vec<String>,
    },
    Wait {
        ms: u64,
    },
    ClickPoint {
        pos: RelativePoint,
        button: MouseButton,
    },
    Scroll {
        delta: i32,
    },
    Internal {
        command: InternalCommand,
    },
}

impl MacroStep {
    pub(crate) fn is_global(&self) -> bool {
        matches!(
            self,
            Self::Internal {
                command: InternalCommand::ToggleSuspend | InternalCommand::OpenMainWindow
            }
        )
    }
}

pub(crate) type Bindings = BTreeMap<String, TriggerConfig>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum TriggerConfig {
    Instant {
        action: Vec<MacroStep>,
    },
    #[serde(rename = "tap_hold")]
    TapHold {
        hold_ms: u64,
        on_tap: Vec<MacroStep>,
        on_hold: Vec<MacroStep>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        on_double_tap: Option<Vec<MacroStep>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        on_hold_layer: Option<Box<HoldLayerTrigger>>,
    },
    #[serde(rename = "momentary_toggle")]
    MomentaryToggle {
        on_press: Vec<MacroStep>,
        on_release: Vec<MacroStep>,
    },
    #[serde(rename = "hold_layer")]
    HoldLayer(HoldLayerConfig),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum HoldLayerTrigger {
    #[serde(rename = "hold_layer")]
    HoldLayer(HoldLayerConfig),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HoldLayerConfig {
    pub layer_id: String,
    pub layer_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sensitivity_scale: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lock_axes: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_enter: Option<Vec<MacroStep>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_exit: Option<Vec<MacroStep>>,
    pub overrides: Bindings,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub cursor_overrides: Bindings,
}

impl TriggerConfig {
    pub(crate) fn is_global(&self) -> bool {
        match self {
            Self::Instant { action } => {
                !action.is_empty() && action.iter().all(MacroStep::is_global)
            }
            Self::TapHold {
                on_tap,
                on_hold,
                on_double_tap,
                on_hold_layer,
                ..
            } => {
                on_hold_layer.is_none()
                    && on_tap
                        .iter()
                        .chain(on_hold)
                        .chain(on_double_tap.iter().flatten())
                        .all(MacroStep::is_global)
            }
            _ => false,
        }
    }

    fn validate<'a>(&'a self, path: &str, layer_ids: &mut BTreeSet<&'a str>) -> io::Result<()> {
        match self {
            Self::Instant { action } => validate_steps(action, &format!("{path}.action")),
            Self::TapHold {
                hold_ms,
                on_tap,
                on_hold,
                on_double_tap,
                on_hold_layer,
            } => {
                if *hold_ms == 0 {
                    return Err(invalid(format!("{path}.holdMs 必须大于零")));
                }
                validate_steps(on_tap, &format!("{path}.onTap"))?;
                validate_steps(on_hold, &format!("{path}.onHold"))?;
                if let Some(steps) = on_double_tap {
                    validate_steps(steps, &format!("{path}.onDoubleTap"))?;
                }
                if let Some(HoldLayerTrigger::HoldLayer(layer)) = on_hold_layer.as_deref() {
                    layer.validate(&format!("{path}.onHoldLayer"), layer_ids)?;
                }
                Ok(())
            }
            Self::MomentaryToggle {
                on_press,
                on_release,
            } => {
                validate_steps(on_press, &format!("{path}.onPress"))?;
                validate_steps(on_release, &format!("{path}.onRelease"))
            }
            Self::HoldLayer(layer) => layer.validate(path, layer_ids),
        }
    }
}

fn invalid(message: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn validate_point(point: RelativePoint, path: &str) -> io::Result<()> {
    for (name, value) in [("relX", point.rel_x), ("relY", point.rel_y)] {
        if !(0.0..=1.0).contains(&value) {
            return Err(invalid(format!("{path}.{name} 坐标越界")));
        }
    }
    Ok(())
}

fn validate_keys(keys: &[String], path: &str) -> io::Result<()> {
    if keys.is_empty() {
        return Err(invalid(format!("{path} 不能为空")));
    }
    for (index, key) in keys.iter().enumerate() {
        if !crate::output::win32::supports_key(key) {
            return Err(invalid(format!("{path}[{index}] 不支持扫描码键名 {key:?}")));
        }
    }
    Ok(())
}

fn validate_steps(steps: &[MacroStep], path: &str) -> io::Result<()> {
    if steps.len() > 32 {
        return Err(invalid(format!("{path} 超过 32 步")));
    }
    for (index, step) in steps.iter().enumerate() {
        let field = format!("{path}[{index}]");
        match step {
            MacroStep::KeyChord { keys } => {
                validate_keys(keys, &format!("{field}.keys"))?;
            }
            MacroStep::Wait { ms } if *ms > 5000 => {
                return Err(invalid(format!("{field}.ms 超过 5000ms")))
            }
            MacroStep::ClickPoint { pos, .. } => validate_point(*pos, &format!("{field}.pos"))?,
            _ => {}
        }
    }
    Ok(())
}

impl HoldLayerConfig {
    fn validate<'a>(&'a self, path: &str, layer_ids: &mut BTreeSet<&'a str>) -> io::Result<()> {
        if self.layer_id.trim().is_empty() {
            return Err(invalid(format!("{path}.layerId 不能为空")));
        }
        if !layer_ids.insert(&self.layer_id) {
            return Err(invalid(format!(
                "{path}.layerId {:?} 在当前映射表中重复",
                self.layer_id
            )));
        }
        if self.layer_label.trim().is_empty() {
            return Err(invalid(format!("{path}.layerLabel 不能为空")));
        }
        if !valid_scale(self.sensitivity_scale) {
            return Err(invalid(format!(
                "{path}.sensitivityScale 必须大于 0 且不超过 16"
            )));
        }
        for (name, steps) in [("onEnter", &self.on_enter), ("onExit", &self.on_exit)] {
            if let Some(steps) = steps {
                validate_steps(steps, &format!("{path}.{name}"))?;
            }
        }
        validate_bindings(&self.overrides, &format!("{path}.overrides"))?;
        validate_bindings(&self.cursor_overrides, &format!("{path}.cursorOverrides"))
    }
}

fn valid_scale(scale: Option<f64>) -> bool {
    scale.is_none_or(|scale| scale > 0.0 && scale <= 16.0)
}

fn validate_bindings(bindings: &Bindings, path: &str) -> io::Result<()> {
    let mut layer_ids = BTreeSet::new();
    for (key, binding) in bindings {
        let field = format!("{path}.{key}");
        if !crate::input::xinput::supports_button(key) {
            return Err(invalid(format!("{field} 不是标准 XInput 键名")));
        }
        binding.validate(&field, &mut layer_ids)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CurveControlPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StickCurveConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control_points: Option<Vec<CurveControlPoint>>,
    pub deadzone: f64,
    pub exponent: f64,
    pub max_speed_px_per_sec: f64,
    pub release_debounce_ms: u64,
    pub snapback_window_ms: u64,
    pub handshake_delay_ms: u64,
}

impl Default for StickCurveConfig {
    fn default() -> Self {
        Self {
            deadzone: 0.12,
            control_points: None,
            exponent: 2.4,
            max_speed_px_per_sec: 650.0,
            release_debounce_ms: 80,
            snapback_window_ms: 45,
            handshake_delay_ms: 12,
        }
    }
}

impl StickCurveConfig {
    fn validate(&self, path: &str) -> io::Result<()> {
        let points = self.control_points.as_deref().unwrap_or_default();
        if points.len() > 4
            || points
                .iter()
                .any(|p| !(0.02..=0.98).contains(&p.x) || !(0.0..=1.0).contains(&p.y))
            || points
                .windows(2)
                .any(|pair| pair[1].x - pair[0].x + f64::EPSILON < 0.02 || pair[1].y < pair[0].y)
        {
            return Err(invalid(format!(
                "{path}.controlPoints 超出允许范围或顺序无效"
            )));
        }
        for (field, valid) in [
            ("releaseDebounceMs", self.release_debounce_ms <= 300),
            ("snapbackWindowMs", self.snapback_window_ms <= 150),
            ("handshakeDelayMs", self.handshake_delay_ms <= 60),
            ("deadzone", (0.0..=0.4).contains(&self.deadzone)),
            ("exponent", (1.0..=4.0).contains(&self.exponent)),
            (
                "maxSpeedPxPerSec",
                self.max_speed_px_per_sec > 0.0 && self.max_speed_px_per_sec <= 10_000.0,
            ),
        ] {
            if !valid {
                return Err(invalid(format!("{path}.{field} 超出允许范围")));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum HudPosition {
    Bottom,
    #[default]
    Top,
    Hidden,
    #[serde(untagged)]
    Custom {
        #[serde(rename = "xPermille")]
        x: u16,
        #[serde(rename = "yPermille")]
        y: u16,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct HapticsConfig {
    pub enabled: bool,
    pub intensity: f64,
    pub on_slot_switch: bool,
    pub on_layer_switch: bool,
    pub on_safety_alert: bool,
}

impl Default for HapticsConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            intensity: 0.35,
            on_slot_switch: true,
            on_layer_switch: true,
            on_safety_alert: true,
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct StartupConfig {
    pub launch_on_boot: bool,
    pub start_minimized_to_tray: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanelSample {
    pub layout_id: String,
    pub pos: RelativePoint,
    pub rgb: [u8; 3],
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppProfile {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub panel_samples: Vec<PanelSample>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub startup: Option<StartupConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub haptics: Option<HapticsConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hud_position: Option<HudPosition>,
    pub version: u32,
    pub active_layout_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layouts: Option<Vec<LayoutPreset>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recenter_drag: Option<RecenterDragConfig>,
    pub left_stick_curve: StickCurveConfig,
    pub right_stick_curve: StickCurveConfig,
    pub trigger_curve: StickCurveConfig,
    pub cursor_curve: StickCurveConfig,
    pub pages: Vec<SlotPage>,
    pub bindings: Bindings,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub cursor_overrides: Bindings,
}

impl AppProfile {
    // All runtime coordinate reads use the active projection in pages. Missing
    // slots must clear every legacy point, including reset and panel-switch.
    pub(crate) fn sync_layout(&mut self) {
        const BUILTINS: [(&str, &str); 3] = [
            ("default", "默认单屏"),
            ("gallery_open", "展开画廊"),
            ("scopes_open", "浮动示波器"),
        ];
        let layouts = self.layouts.get_or_insert_with(Vec::new);
        if layouts.is_empty() {
            let coords = self
                .pages
                .iter()
                .flat_map(|page| &page.slots)
                .map(|slot| (slot.id.clone(), slot.coords))
                .collect();
            let name = BUILTINS
                .iter()
                .find(|(id, _)| *id == self.active_layout_id)
                .map_or(self.active_layout_id.as_str(), |(_, name)| *name);
            layouts.push(LayoutPreset {
                id: self.active_layout_id.clone(),
                name: name.to_owned(),
                coords,
            });
            layouts.extend(
                BUILTINS
                    .into_iter()
                    .filter(|(id, _)| *id != self.active_layout_id)
                    .map(|(id, name)| LayoutPreset {
                        id: id.into(),
                        name: name.into(),
                        coords: BTreeMap::new(),
                    }),
            );
        }
        if let Some(layout) = layouts
            .iter()
            .find(|layout| layout.id == self.active_layout_id)
        {
            for slot in self.pages.iter_mut().flat_map(|page| &mut page.slots) {
                slot.coords = layout
                    .coords
                    .get(&slot.id)
                    .copied()
                    .unwrap_or_else(SlotCoords::uncalibrated);
            }
        }
    }

    pub(crate) fn active_layout(&self) -> Option<&LayoutPreset> {
        self.layouts
            .as_ref()?
            .iter()
            .find(|layout| layout.id == self.active_layout_id)
    }

    pub(crate) fn validate(&self) -> io::Result<()> {
        if self
            .haptics
            .is_some_and(|h| !(0.0..=1.0).contains(&h.intensity))
        {
            return Err(invalid("haptics.intensity 超出允许范围".into()));
        }
        if matches!(self.hud_position, Some(HudPosition::Custom{x,y}) if x>1000 || y>1000) {
            return Err(invalid("hudPosition 超出工作区".into()));
        }
        for (i, sample) in self.panel_samples.iter().enumerate() {
            if sample.layout_id.trim().is_empty() {
                return Err(invalid(format!("panelSamples[{i}].layoutId 不能为空")));
            }
            validate_point(sample.pos, &format!("panelSamples[{i}].pos"))?;
        }
        if self.version != PROFILE_VERSION {
            return Err(invalid("version 不受支持".into()));
        }
        if self.active_layout_id.trim().is_empty() {
            return Err(invalid("activeLayoutId 不能为空".into()));
        }
        for (name, curve) in [
            ("leftStickCurve", &self.left_stick_curve),
            ("rightStickCurve", &self.right_stick_curve),
            ("triggerCurve", &self.trigger_curve),
            ("cursorCurve", &self.cursor_curve),
        ] {
            curve.validate(name)?;
        }
        if self
            .recenter_drag
            .is_some_and(|config| !(8..=120).contains(&config.edge_margin_px))
        {
            return Err(invalid(
                "recenterDrag.edgeMarginPx 必须在 8..=120 范围内".into(),
            ));
        }
        if let Some(layouts) = &self.layouts {
            let mut ids = BTreeSet::new();
            for (i, layout) in layouts.iter().enumerate() {
                if layout.id.trim().is_empty() || !ids.insert(&layout.id) {
                    return Err(invalid(format!("layouts[{i}].id 为空或重复")));
                }
                if layout.name.trim().is_empty() {
                    return Err(invalid(format!("layouts[{i}].name 不能为空")));
                }
                for (id, coords) in &layout.coords {
                    coords.validate(&format!("layouts[{i}].coords.{id}"))?;
                }
            }
            if !layouts.is_empty() && !ids.contains(&self.active_layout_id) {
                return Err(invalid("activeLayoutId 未匹配任何布局".into()));
            }
        }
        let mut page_ids = BTreeSet::new();
        let mut slot_ids = BTreeSet::new();
        for (p, page) in self.pages.iter().enumerate() {
            if page.id.trim().is_empty() || !page_ids.insert(&page.id) {
                return Err(invalid(format!("pages[{p}].id 为空或重复")));
            }
            if page.name.trim().is_empty() {
                return Err(invalid(format!("pages[{p}].name 不能为空")));
            }
            for (n, slot) in page.slots.iter().enumerate() {
                if !slot_ids.insert(&slot.id) {
                    return Err(invalid(format!("pages[{p}].slots[{n}].id 重复")));
                }
                slot.validate(&format!("pages[{p}].slots[{n}]"))?;
            }
        }
        validate_bindings(&self.bindings, "bindings")?;
        validate_bindings(&self.cursor_overrides, "cursorOverrides")?;
        Ok(())
    }
}

pub(crate) struct ProfileStore {
    path: PathBuf,
}

impl ProfileStore {
    pub(crate) fn in_app_data(app_data_dir: impl AsRef<Path>) -> Self {
        Self {
            path: app_data_dir.as_ref().join("profile.json"),
        }
    }

    #[cfg(test)]
    pub(crate) fn load(&self) -> io::Result<AppProfile> {
        self.load_with_notice().map(|(profile, _)| profile)
    }

    pub(crate) fn load_with_notice(&self) -> io::Result<(AppProfile, Option<String>)> {
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Ok((default_profile(), None))
            }
            Err(error) => return Err(error),
        };
        let parsed = serde_json::from_slice::<AppProfile>(&bytes)
            .map_err(io::Error::other)
            .and_then(|profile| {
                profile.validate()?;
                Ok(profile)
            });
        match parsed {
            Ok(mut profile) => {
                profile.sync_layout();
                Ok((profile, None))
            }
            Err(error) => {
                for index in 0u64.. {
                    let backup = self
                        .path
                        .with_file_name(format!("profile.recovery.{index}.json"));
                    match OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(&backup)
                    {
                        Ok(mut file) => {
                            file.write_all(&bytes)?;
                            file.sync_all()?;
                        }
                        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                            if fs::read(&backup)? != bytes {
                                continue;
                            }
                        }
                        Err(e) => return Err(e),
                    }
                    return Ok((
                        default_profile(),
                        Some(format!(
                            "配置读取失败（{error}），本次使用默认配置。原始文件已备份至 {}",
                            backup.display()
                        )),
                    ));
                }
                Err(io::Error::other("无法分配配置备份文件名"))
            }
        }
    }

    pub(crate) fn save(&self, profile: &AppProfile) -> io::Result<()> {
        profile.validate()?;
        let mut bytes = serde_json::to_vec_pretty(profile).map_err(io::Error::other)?;
        bytes.push(b'\n');
        self.write_bytes(&bytes)
    }

    pub(crate) fn save_then(
        &self,
        profile: &AppProfile,
        apply: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        let previous = match fs::read(&self.path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        self.save(profile)?;
        if let Err(error) = apply() {
            let rollback = match previous {
                Some(bytes) => self.write_bytes(&bytes),
                None => fs::remove_file(&self.path),
            };
            rollback
                .map_err(|undo| io::Error::other(format!("{error}；无法恢复原配置：{undo}")))?;
            return Err(error);
        }
        Ok(())
    }

    fn write_bytes(&self, bytes: &[u8]) -> io::Result<()> {
        let directory = self
            .path
            .parent()
            .expect("profile path has an app data directory");
        fs::create_dir_all(directory)?;

        static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
        let (temp_path, mut file) = loop {
            let serial = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
            let temp_path = directory.join(format!("profile.{}.{serial}.tmp", std::process::id()));
            match OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp_path)
            {
                Ok(file) => break (temp_path, file),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            }
        };
        let written = file.write_all(bytes).and_then(|()| file.sync_all());
        drop(file);
        let result = written.and_then(|()| fs::rename(&temp_path, &self.path));
        if result.is_err() {
            let _ = fs::remove_file(temp_path);
        }
        result
    }
}

fn chord(keys: &[&str]) -> MacroStep {
    MacroStep::KeyChord {
        keys: keys.iter().map(|key| (*key).into()).collect(),
    }
}

fn instant(action: Vec<MacroStep>) -> TriggerConfig {
    TriggerConfig::Instant { action }
}

fn shortcut(keys: &[&str]) -> TriggerConfig {
    instant(vec![chord(keys)])
}

fn internal(command: InternalCommand) -> TriggerConfig {
    instant(vec![MacroStep::Internal { command }])
}

fn tap_hold(on_tap: Vec<MacroStep>, on_hold: Vec<MacroStep>) -> TriggerConfig {
    TriggerConfig::TapHold {
        hold_ms: DEFAULT_HOLD_MS,
        on_tap,
        on_hold,
        on_double_tap: None,
        on_hold_layer: None,
    }
}

fn bindings<const N: usize>(entries: [(&str, TriggerConfig); N]) -> Bindings {
    entries
        .into_iter()
        .map(|(key, trigger)| (key.into(), trigger))
        .collect()
}

fn page(
    id: &str,
    name: &str,
    stick_binding: StickBinding,
    kind: AnchorKind,
    slots: &[(&str, &str)],
) -> SlotPage {
    SlotPage {
        id: id.into(),
        name: name.into(),
        stick_binding,
        slots: slots
            .iter()
            .map(|(id, label)| AnchorSlot {
                id: (*id).into(),
                label: (*label).into(),
                kind,
                button: MouseButton::Left,
                repeat_config: None,
                coords: SlotCoords::uncalibrated(),
                sensitivity_scale: None,
            })
            .collect(),
    }
}

pub(crate) fn default_profile() -> AppProfile {
    use InternalCommand::*;

    let precision = HoldLayerConfig {
        layer_id: "ls_precision".into(),
        layer_label: "精调 30%".into(),
        sensitivity_scale: Some(0.30),
        lock_axes: None,
        on_enter: None,
        on_exit: None,
        overrides: bindings([
            ("LB", internal(PrevSlotPage)),
            ("RB", internal(NextSlotPage)),
            ("RS", shortcut(&["Ctrl", "Home"])),
            ("DPAD_UP", shortcut(&["Up"])),
            ("DPAD_DOWN", shortcut(&["Down"])),
            ("DPAD_LEFT", shortcut(&["Left"])),
            ("DPAD_RIGHT", shortcut(&["Right"])),
            ("Y", shortcut(&["Alt", "P"])),
            ("B", shortcut(&["Ctrl", "Shift", "Z"])),
            ("X", shortcut(&["Shift", "H"])),
            ("A", shortcut(&["Ctrl", "Shift", "W"])),
        ]),
        cursor_overrides: bindings([("A", internal(MouseMiddleClick))]),
    };

    let mut inspect_overrides: Bindings = [
        "LB",
        "RB",
        "LS",
        "RS",
        "LT",
        "DPAD_UP",
        "DPAD_DOWN",
        "DPAD_LEFT",
        "DPAD_RIGHT",
        "A",
        "B",
        "X",
        "Y",
    ]
    .into_iter()
    .map(|key| (key.into(), instant(vec![])))
    .collect();
    inspect_overrides.insert(
        "RT".into(),
        TriggerConfig::MomentaryToggle {
            on_press: vec![chord(&["Ctrl", "D"])],
            on_release: vec![chord(&["Ctrl", "D"])],
        },
    );
    let inspect = HoldLayerTrigger::HoldLayer(HoldLayerConfig {
        layer_id: "fullscreen_inspect".into(),
        layer_label: "全屏检视".into(),
        sensitivity_scale: None,
        lock_axes: Some(true),
        on_enter: Some(vec![chord(&["Ctrl", "F"])]),
        on_exit: Some(vec![chord(&["Ctrl", "F"])]),
        overrides: inspect_overrides,
        cursor_overrides: Bindings::new(),
    });
    let inspect_binding = |on_tap| TriggerConfig::TapHold {
        hold_ms: DEFAULT_HOLD_MS,
        on_tap,
        on_hold: vec![],
        on_double_tap: None,
        on_hold_layer: Some(Box::new(inspect.clone())),
    };
    let add_node = chord(&["Alt", "S"]);
    let add_four_nodes = vec![
        add_node.clone(),
        MacroStep::Wait { ms: 40 },
        add_node.clone(),
        MacroStep::Wait { ms: 40 },
        add_node.clone(),
        MacroStep::Wait { ms: 40 },
        add_node.clone(),
    ];

    let mut profile = AppProfile {
        layouts: None,
        recenter_drag: Some(RecenterDragConfig::default()),
        haptics: Some(HapticsConfig::default()),
        panel_samples: vec![],
        hud_position: Some(HudPosition::Top),
        startup: Some(StartupConfig::default()),
        version: PROFILE_VERSION,
        active_layout_id: "default".into(),
        left_stick_curve: StickCurveConfig::default(),
        right_stick_curve: StickCurveConfig::default(),
        trigger_curve: StickCurveConfig::default(),
        cursor_curve: StickCurveConfig::default(),
        pages: vec![
            page(
                "primary_wheels",
                "一级色轮",
                StickBinding::Left,
                AnchorKind::Drag2d,
                &[
                    ("primary_lift", "Lift 暗部"),
                    ("primary_gamma", "Gamma 中灰"),
                    ("primary_gain", "Gain 亮部"),
                    ("primary_offset", "Offset 偏移"),
                ],
            ),
            page(
                "topbar_sliders",
                "顶栏参数",
                StickBinding::Left,
                AnchorKind::Drag1d,
                &[
                    ("topbar_contrast", "对比度 Contrast"),
                    ("topbar_pivot", "轴心 Pivot"),
                    ("topbar_temp", "色温 Temp"),
                    ("topbar_tint", "色调 Tint"),
                    ("topbar_color_boost", "色彩增强 Color Boost"),
                ],
            ),
            page(
                "hdr_wheels",
                "HDR 色轮",
                StickBinding::Right,
                AnchorKind::Drag2d,
                &[
                    ("hdr_black", "Black"),
                    ("hdr_dark", "Dark"),
                    ("hdr_shadow", "Shadow"),
                    ("hdr_light", "Light"),
                    ("hdr_highlight", "Highlight"),
                    ("hdr_specular", "Specular"),
                    ("hdr_global", "Global"),
                ],
            ),
        ],
        bindings: bindings([
            ("LB", internal(PrevLeftSlot)),
            ("RB", internal(NextLeftSlot)),
            ("LS", TriggerConfig::HoldLayer(precision)),
            (
                "RS",
                tap_hold(vec![chord(&["Ctrl", "D"])], vec![chord(&["Shift", "D"])]),
            ),
            ("DPAD_UP", internal(PrevRightSlot)),
            ("DPAD_DOWN", internal(NextRightSlot)),
            ("DPAD_LEFT", internal(PrevRightSlot)),
            ("DPAD_RIGHT", internal(NextRightSlot)),
            ("Y", tap_hold(vec![add_node], add_four_nodes)),
            ("B", shortcut(&["Ctrl", "Z"])),
            ("X", internal(ToggleCursorMode)),
            ("A", inspect_binding(vec![chord(&["Space"])])),
            (
                "VIEW",
                tap_hold(
                    vec![],
                    vec![MacroStep::Internal {
                        command: ToggleSuspend,
                    }],
                ),
            ),
            ("MENU", internal(OpenMainWindow)),
        ]),
        cursor_overrides: bindings([(
            "A",
            inspect_binding(vec![MacroStep::Internal {
                command: MouseLeftHold,
            }]),
        )]),
    };
    profile.sync_layout();
    profile
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_blank_display_names_and_sample_layout_ids() {
        let mut base = serde_json::to_value(default_profile()).unwrap();
        base["panelSamples"] = json!([{
            "layoutId":"default", "pos":{"relX":0.1,"relY":0.2}, "rgb":[1,2,3]
        }]);
        for (pointer, path) in [
            ("/pages/0/name", "pages[0].name"),
            ("/pages/0/slots/0/label", "pages[0].slots[0].label"),
            ("/bindings/LS/layerLabel", "bindings.LS.layerLabel"),
            (
                "/bindings/A/onHoldLayer/layerLabel",
                "bindings.A.onHoldLayer.layerLabel",
            ),
            ("/panelSamples/0/layoutId", "panelSamples[0].layoutId"),
        ] {
            let mut invalid = base.clone();
            *invalid.pointer_mut(pointer).unwrap() = json!(" \t ");
            let profile: AppProfile = serde_json::from_value(invalid).unwrap();
            assert!(profile.validate().unwrap_err().to_string().contains(path));
        }
    }

    #[test]
    fn layer_ids_are_unique_per_table_across_both_trigger_forms() {
        let mut value = serde_json::to_value(default_profile()).unwrap();
        let layer = value["bindings"]["LS"].clone();
        value["cursorOverrides"]["B"] = layer.clone();
        value["bindings"]["LS"]["overrides"]["B"] = layer.clone();
        let validate = |value| {
            serde_json::from_value::<AppProfile>(value)
                .unwrap()
                .validate()
        };
        validate(value.clone()).unwrap();
        let mut nested = value.clone();
        nested["bindings"]["LS"]["overrides"]["Y"] = layer;
        assert!(validate(nested)
            .unwrap_err()
            .to_string()
            .contains("overrides.Y.layerId"));
        value["bindings"]["A"]["onHoldLayer"]["layerId"] = json!("ls_precision");
        assert!(validate(value)
            .unwrap_err()
            .to_string()
            .contains("bindings.LS.layerId"));
    }

    #[test]
    fn invalid_bindings_report_the_exact_nested_wire_path() {
        let base = serde_json::to_value(default_profile()).unwrap();
        for (binding, path) in [
            (
                json!({"type":"instant","action":[{"type":"keyChord","keys":["Ctrl","NotAKey"]}]}),
                "bindings.LS.overrides.RT.action[0].keys[1]",
            ),
            (
                json!({"type":"instant","action":[{"type":"wait","ms":5001}]}),
                "bindings.LS.overrides.RT.action[0].ms",
            ),
            (
                json!({"type":"instant","action":vec![json!({"type":"wait","ms":0});33]}),
                "bindings.LS.overrides.RT.action",
            ),
        ] {
            let mut value = base.clone();
            value["bindings"]["LS"]["overrides"]["RT"] = binding;
            let profile: AppProfile = serde_json::from_value(value).unwrap();
            assert!(profile.validate().unwrap_err().to_string().contains(path));
        }
        let mut profile = default_profile();
        profile
            .cursor_overrides
            .insert("BAD".into(), instant(vec![]));
        assert!(profile
            .validate()
            .unwrap_err()
            .to_string()
            .contains("cursorOverrides.BAD"));
        profile.cursor_overrides.remove("BAD");
        profile
            .bindings
            .insert("B".into(), instant(vec![MacroStep::Wait { ms: 5000 }; 32]));
        profile.validate().unwrap();
    }

    #[test]
    fn repeat_wire_fields_validate_keys_rates_axis_and_calibration() {
        use serde_json::json;
        let mut value = serde_json::to_value(&default_profile().pages[0].slots[0]).unwrap();
        assert!(value.get("repeatConfig").is_none());
        value["kind"] = json!("key_repeat_1d");
        let parse = |value| serde_json::from_value::<AnchorSlot>(value).unwrap();
        assert!(parse(value.clone()).validate("slot").is_err());
        value["repeatConfig"] = json!({"negativeKeys":["Ctrl","Left"],"positiveKeys":["Right"], "minRateHz":60.0,"maxRateHz":60.0,"axis":"y"});
        let slot = parse(value.clone());
        slot.validate("slot").unwrap();
        assert!(slot.is_calibrated());
        assert_eq!(serde_json::to_value(slot).unwrap(), value);
        for (field, bad) in [
            ("negativeKeys", json!([])),
            ("positiveKeys", json!(["unknown"])),
            ("minRateHz", json!(0.49)),
            ("maxRateHz", json!(59.0)),
            ("maxRateHz", json!(61.0)),
        ] {
            let mut invalid = value.clone();
            invalid["repeatConfig"][field] = bad;
            assert!(parse(invalid).validate("slot").is_err());
        }
    }

    #[test]
    fn control_points_validate_count_spacing_and_monotonicity() {
        let validate = |pairs: &[(f64, f64)]| {
            StickCurveConfig {
                control_points: Some(
                    pairs
                        .iter()
                        .map(|&(x, y)| CurveControlPoint { x, y })
                        .collect(),
                ),
                ..Default::default()
            }
            .validate("curve")
        };
        assert!(validate(&[]).is_ok());
        assert!(validate(&[(0.02, 0.0), (0.28, 0.5), (0.30, 0.5), (0.98, 1.0)]).is_ok());
        for pairs in [
            &[(0.01, 0.0)][..],
            &[(0.99, 0.0)],
            &[(0.5, 1.1)],
            &[(0.5, -0.1)],
            &[(0.5, 0.8), (0.6, 0.7)],
            &[(0.2, 0.0), (0.219, 0.0)],
            &[(0.3, 0.0), (0.2, 0.0)],
            &[(0.1, 0.5), (0.2, 0.5), (0.3, 0.5), (0.4, 0.5), (0.5, 0.5)],
        ] {
            assert!(validate(pairs).is_err());
        }
    }

    #[test]
    fn haptics_rejects_invalid_intensities() {
        let mut profile = default_profile();
        for intensity in [f64::NAN, f64::INFINITY, -0.01, 1.01] {
            profile.haptics.as_mut().unwrap().intensity = intensity;
            assert!(profile.validate().is_err());
        }
        for intensity in [0., 1.] {
            profile.haptics.as_mut().unwrap().intensity = intensity;
            profile.validate().unwrap();
        }
    }

    #[test]
    fn profile_round_trips_with_exact_wire_names() {
        let profile = default_profile();
        profile.validate().unwrap();
        let value = serde_json::to_value(&profile).unwrap();
        assert_eq!(value["pages"][0]["slots"][0]["kind"], "drag_2d");
        assert_eq!(
            value["pages"][0]["slots"][0]["pos"],
            json!({"relX": 0.0, "relY": 0.0})
        );
        assert_eq!(value["pages"][1]["stickBinding"], "left");
        assert_eq!(value["leftStickCurve"]["snapbackWindowMs"], 45);
        assert_eq!(
            value["bindings"]["X"]["action"][0],
            json!({"type": "internal", "command": "toggle_cursor_mode"})
        );
        assert_eq!(
            value["haptics"],
            json!({"enabled":true,"intensity":0.35,"onSlotSwitch":true,"onLayerSwitch":true,"onSafetyAlert":true})
        );
        assert_eq!(value["hudPosition"], "top");
        assert_eq!(
            serde_json::from_value::<HudPosition>(json!("bottom")).unwrap(),
            HudPosition::Bottom
        );
        let custom = json!({"xPermille":250,"yPermille":750});
        let position: HudPosition = serde_json::from_value(custom.clone()).unwrap();
        assert_eq!(serde_json::to_value(position).unwrap(), custom);
        let a = &value["bindings"]["A"];
        assert_eq!(a["type"], "tap_hold");
        assert_eq!(a["holdMs"], 220);
        assert_eq!(a["onHoldLayer"]["type"], "hold_layer");
        assert_eq!(a["onHoldLayer"]["lockAxes"], true);
        assert_eq!(
            a["onHoldLayer"]["overrides"]["RT"]["type"],
            "momentary_toggle"
        );
        assert_eq!(
            a["onHoldLayer"]["onEnter"][0],
            json!({"type": "keyChord", "keys": ["Ctrl", "F"]})
        );
        assert_eq!(
            serde_json::from_value::<AppProfile>(value).unwrap(),
            profile
        );
    }

    #[test]
    fn v1_store_migrates_every_point_and_preserves_custom_layout_id() {
        let dir = std::env::temp_dir().join(format!("elite2-v1-layout-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let store = ProfileStore::in_app_data(&dir);
        let mut legacy = default_profile();
        legacy.layouts = None;
        legacy.recenter_drag = None;
        let coordinates = SlotCoords {
            pos: RelativePoint {
                rel_x: 0.1,
                rel_y: 0.2,
            },
            calibrated: None,
            secondary_pos: Some(RelativePoint {
                rel_x: 0.3,
                rel_y: 0.4,
            }),
            reset_pos: Some(RelativePoint {
                rel_x: 0.5,
                rel_y: 0.6,
            }),
            panel_switch_pos: Some(RelativePoint {
                rel_x: 0.7,
                rel_y: 0.8,
            }),
        };
        legacy.pages[0].slots[0].coords = coordinates;
        for active in ["gallery_open", "custom"] {
            legacy.active_layout_id = active.into();
            fs::write(&store.path, serde_json::to_vec(&legacy).unwrap()).unwrap();
            let migrated = store.load().unwrap();
            migrated.validate().unwrap();
            assert_eq!(migrated.active_layout_id, active);
            assert_eq!(migrated.pages, legacy.pages);
            let layout = migrated.active_layout().unwrap();
            for slot in legacy.pages.iter().flat_map(|page| &page.slots) {
                assert_eq!(layout.coords.get(&slot.id), Some(&slot.coords));
            }
            assert!(migrated
                .layouts
                .as_ref()
                .unwrap()
                .iter()
                .filter(|layout| layout.id != active)
                .all(|layout| layout.coords.is_empty()));
            assert_eq!(
                migrated.recenter_drag.unwrap_or_default().edge_margin_px,
                24
            );
            store.save(&migrated).unwrap();
            assert_eq!(store.load().unwrap(), migrated);
        }
        fs::remove_file(&store.path).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn rejects_invalid_layout_metadata_coordinates_and_physical_margins() {
        let base = serde_json::to_value(default_profile()).unwrap();
        assert_eq!(
            base["recenterDrag"],
            json!({"enabled":true,"edgeMarginPx":24})
        );
        for (pointer, value) in [
            ("/layouts/0/id", json!(" ")),
            ("/layouts/1/id", json!("default")),
            ("/layouts/0/name", json!(" ")),
            ("/activeLayoutId", json!("missing")),
            ("/layouts/0/coords/primary_lift/pos/relX", json!(-0.01)),
            ("/recenterDrag/edgeMarginPx", json!(7)),
            ("/recenterDrag/edgeMarginPx", json!(121)),
        ] {
            let mut invalid = base.clone();
            *invalid.pointer_mut(pointer).unwrap() = value;
            assert!(
                serde_json::from_value::<AppProfile>(invalid)
                    .unwrap()
                    .validate()
                    .is_err(),
                "{pointer}"
            );
        }
    }

    #[test]
    fn existing_profiles_can_omit_the_new_optional_fields() {
        let mut value = serde_json::to_value(default_profile()).unwrap();
        assert_eq!(
            value["startup"],
            serde_json::json!({"launchOnBoot": false, "startMinimizedToTray": false})
        );
        for field in ["haptics", "hudPosition", "cursorOverrides", "startup"] {
            value.as_object_mut().unwrap().remove(field);
        }
        value["bindings"]["A"]
            .as_object_mut()
            .unwrap()
            .remove("onHoldLayer");
        value["bindings"]["LS"]
            .as_object_mut()
            .unwrap()
            .remove("cursorOverrides");
        value["pages"][0]["slots"][0]
            .as_object_mut()
            .unwrap()
            .remove("calibrated");
        let profile: AppProfile = serde_json::from_value(value).unwrap();
        profile.validate().unwrap();
        assert_eq!(
            profile.haptics.unwrap_or_default(),
            HapticsConfig::default()
        );
        assert_eq!(profile.hud_position.unwrap_or_default(), HudPosition::Top);
        assert!(profile.cursor_overrides.is_empty());
        assert_eq!(
            profile.startup.unwrap_or_default(),
            StartupConfig::default()
        );
        assert!(profile.pages[0].slots[0].coords.is_calibrated());
    }

    #[test]
    fn imported_curve_time_and_speed_limits_accept_endpoints() {
        let mut json = serde_json::to_value(default_profile()).unwrap();
        for (field, limit) in [
            ("releaseDebounceMs", 300),
            ("snapbackWindowMs", 150),
            ("handshakeDelayMs", 60),
            ("maxSpeedPxPerSec", 10_000),
        ] {
            json["leftStickCurve"][field] = limit.into();
            serde_json::from_value::<AppProfile>(json.clone())
                .unwrap()
                .validate()
                .unwrap();
            json["leftStickCurve"][field] = (limit + 1).into();
            assert!(serde_json::from_value::<AppProfile>(json.clone())
                .unwrap()
                .validate()
                .is_err());
            json["leftStickCurve"][field] = limit.into();
        }
        json["pages"][0]["slots"][0]["sensitivityScale"] = 1e300.into();
        assert!(serde_json::from_value::<AppProfile>(json)
            .unwrap()
            .validate()
            .is_err());
    }

    #[test]
    fn failed_runtime_ack_restores_exact_file_or_absence() {
        let dir = std::env::temp_dir().join(format!("xd-save-ack-{}", std::process::id()));
        let store = ProfileStore::in_app_data(&dir);
        let fail = || Err(io::Error::other("worker stopped"));
        assert!(store.save_then(&default_profile(), fail).is_err());
        assert!(!store.path.exists());
        fs::write(&store.path, b"original bytes").unwrap();
        assert!(store.save_then(&default_profile(), fail).is_err());
        assert_eq!(fs::read(&store.path).unwrap(), b"original bytes");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn store_recovers_corruption_and_replaces_the_profile_on_save() {
        let dir = std::env::temp_dir().join(format!("elite2-profile-test-{}", std::process::id()));
        let store = ProfileStore::in_app_data(&dir);
        let default = default_profile();
        assert_eq!(store.load().unwrap(), default);
        fs::create_dir_all(&dir).unwrap();
        fs::write(&store.path, b"{broken").unwrap();
        assert_eq!(store.load().unwrap(), default);
        assert_eq!(fs::read(&store.path).unwrap(), b"{broken");
        let mut custom = default.clone();
        custom.left_stick_curve.exponent = 3.0;
        store.save(&custom).unwrap();
        assert_eq!(store.load().unwrap(), custom);
        custom.left_stick_curve.deadzone = 0.8;
        assert!(store.save(&custom).is_err());
        assert_eq!(store.load().unwrap().left_stick_curve.deadzone, 0.12);
        fs::write(&store.path, serde_json::to_vec(&custom).unwrap()).unwrap();
        assert_eq!(store.load().unwrap(), default);
        assert_eq!(
            fs::read(dir.join("profile.recovery.0.json")).unwrap(),
            b"{broken"
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
