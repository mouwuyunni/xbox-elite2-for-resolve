import type {
  AnchorKind,
  AnchorSlot,
  AppProfile,
  CustomHudPosition,
  HapticsConfig,
  HoldLayerConfig,
  HudPosition,
  InternalCommand,
  LayoutPreset,
  MacroStep,
  RecenterDragConfig,
  SlotCoords,
  SlotPage,
  StartupConfig,
  StickBinding,
  StickCurveConfig,
  TriggerConfig,
} from "./types";

const DEFAULT_HOLD_MS = 220;

export const DEFAULT_HUD_POSITION: HudPosition = "top";

export function isCustomHudPosition(
  pos: HudPosition | null | undefined
): pos is CustomHudPosition {
  return (
    typeof pos === "object" &&
    pos !== null &&
    typeof pos.xPermille === "number" &&
    typeof pos.yPermille === "number"
  );
}

export function clampHudPermille(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1000, Math.max(0, Math.round(value)));
}

export function normalizeHudPosition(pos: HudPosition | undefined): HudPosition {
  if (!pos) return DEFAULT_HUD_POSITION;
  if (pos === "top" || pos === "bottom" || pos === "hidden") return pos;
  if (isCustomHudPosition(pos)) {
    return {
      xPermille: clampHudPermille(pos.xPermille),
      yPermille: clampHudPermille(pos.yPermille),
    };
  }
  return DEFAULT_HUD_POSITION;
}

export function hudPositionsEqual(a: HudPosition, b: HudPosition): boolean {
  if (a === b) return true;
  if (isCustomHudPosition(a) && isCustomHudPosition(b)) {
    return a.xPermille === b.xPermille && a.yPermille === b.yPermille;
  }
  return false;
}

export function createDefaultStartup(): StartupConfig {
  return {
    launchOnBoot: false,
    startMinimizedToTray: false,
  };
}

export function resolveStartup(
  profile: AppProfile | null | undefined
): StartupConfig {
  const defaults = createDefaultStartup();
  if (!profile?.startup) return defaults;
  return {
    launchOnBoot: profile.startup.launchOnBoot ?? defaults.launchOnBoot,
    startMinimizedToTray:
      profile.startup.startMinimizedToTray ?? defaults.startMinimizedToTray,
  };
}

export function createDefaultHaptics(): HapticsConfig {
  return {
    enabled: true,
    intensity: 0.35,
    onSlotSwitch: true,
    onLayerSwitch: true,
    onSafetyAlert: true,
  };
}

export function createDefaultRecenterDrag(): RecenterDragConfig {
  return {
    enabled: true,
    edgeMarginPx: 24,
  };
}

export function resolveHaptics(profile: AppProfile | null | undefined): HapticsConfig {
  const defaults = createDefaultHaptics();
  if (!profile?.haptics) return defaults;
  return {
    enabled: profile.haptics.enabled ?? defaults.enabled,
    intensity: profile.haptics.intensity ?? defaults.intensity,
    onSlotSwitch: profile.haptics.onSlotSwitch ?? defaults.onSlotSwitch,
    onLayerSwitch: profile.haptics.onLayerSwitch ?? defaults.onLayerSwitch,
    onSafetyAlert: profile.haptics.onSafetyAlert ?? defaults.onSafetyAlert,
  };
}

export function resolveHudPosition(profile: AppProfile | null | undefined): HudPosition {
  return normalizeHudPosition(profile?.hudPosition);
}

export function resolveRecenterDrag(
  profile: AppProfile | null | undefined
): RecenterDragConfig {
  const defaults = createDefaultRecenterDrag();
  if (!profile?.recenterDrag) return defaults;
  return {
    enabled: profile.recenterDrag.enabled ?? defaults.enabled,
    edgeMarginPx: profile.recenterDrag.edgeMarginPx ?? defaults.edgeMarginPx,
  };
}

export function isCalibratableSlot(slot: AnchorSlot): boolean {
  return slot.kind !== "key_repeat_1d";
}

export function isSlotCalibrated(slot: AnchorSlot): boolean {
  return slot.kind === "key_repeat_1d" || slot.calibrated !== false;
}

export function extractSlotCoords(slot: AnchorSlot): SlotCoords {
  const coords: SlotCoords = {
    pos: { relX: slot.pos.relX, relY: slot.pos.relY },
    calibrated: slot.kind === "key_repeat_1d" ? true : slot.calibrated !== false,
  };
  if (slot.secondaryPos) {
    coords.secondaryPos = { ...slot.secondaryPos };
  }
  if (slot.resetPos) {
    coords.resetPos = { ...slot.resetPos };
  }
  if (slot.panelSwitchPos) {
    coords.panelSwitchPos = { ...slot.panelSwitchPos };
  }
  return coords;
}

export function buildCoordsMapFromPages(pages: SlotPage[]): Record<string, SlotCoords> {
  const map: Record<string, SlotCoords> = {};
  for (const page of pages) {
    for (const slot of page.slots) {
      if (!isCalibratableSlot(slot)) continue;
      map[slot.id] = extractSlotCoords(slot);
    }
  }
  return map;
}

export function resolveLayouts(profile: AppProfile | null | undefined): LayoutPreset[] {
  if (!profile) return [];
  if (profile.layouts && profile.layouts.length > 0) {
    return profile.layouts;
  }
  const activeId = profile.activeLayoutId || "default";
  const builtins: Array<[string, string]> = [
    ["default", "默认单屏"],
    ["gallery_open", "展开画廊"],
    ["scopes_open", "浮动示波器"],
  ];
  const activeName =
    builtins.find(([id]) => id === activeId)?.[1] ?? activeId;
  return [
    {
      id: activeId,
      name: activeName,
      coords: buildCoordsMapFromPages(profile.pages),
    },
    ...builtins
      .filter(([id]) => id !== activeId)
      .map(([id, name]) => ({ id, name, coords: {} })),
  ];
}

/**
 * Exact TypeScript mirror of `src-tauri/src/state/profile.rs::AppProfile::sync_layout`.
 * Ensures `layouts` exists and projects the active layout's coordinates onto `pages[].slots[]`.
 */
export function syncProfileLayouts(profile: AppProfile): AppProfile {
  const next = structuredClone(profile);
  if (!next.layouts || next.layouts.length === 0) {
    next.layouts = resolveLayouts(next);
  }
  const activeLayout = next.layouts.find((l) => l.id === next.activeLayoutId);
  if (activeLayout) {
    for (const page of next.pages) {
      for (const slot of page.slots) {
        if (slot.kind === "key_repeat_1d") {
          slot.pos = { relX: 0, relY: 0 };
          slot.calibrated = true;
          delete slot.secondaryPos;
          delete slot.resetPos;
          delete slot.panelSwitchPos;
          continue;
        }
        const entry = activeLayout.coords[slot.id];
        if (entry) {
          slot.pos = { relX: entry.pos.relX, relY: entry.pos.relY };
          slot.calibrated = entry.calibrated !== false;
          if (entry.secondaryPos) slot.secondaryPos = { ...entry.secondaryPos };
          else delete slot.secondaryPos;
          if (entry.resetPos) slot.resetPos = { ...entry.resetPos };
          else delete slot.resetPos;
          if (entry.panelSwitchPos) slot.panelSwitchPos = { ...entry.panelSwitchPos };
          else delete slot.panelSwitchPos;
        } else {
          slot.pos = { relX: 0, relY: 0 };
          slot.calibrated = false;
          delete slot.secondaryPos;
          delete slot.resetPos;
          delete slot.panelSwitchPos;
        }
      }
    }
  }
  return next;
}

const defaultCurve = (): StickCurveConfig => ({
  deadzone: 0.12,
  exponent: 2.4,
  maxSpeedPxPerSec: 650,
  releaseDebounceMs: 80,
  snapbackWindowMs: 45,
  handshakeDelayMs: 12,
});

const chord = (keys: string[]): MacroStep => ({ type: "keyChord", keys });

const instant = (action: MacroStep[]): TriggerConfig => ({
  type: "instant",
  action,
});

const shortcut = (keys: string[]): TriggerConfig => instant([chord(keys)]);

const internal = (command: InternalCommand): TriggerConfig =>
  instant([{ type: "internal", command }]);

const tapHold = (onTap: MacroStep[], onHold: MacroStep[]): TriggerConfig => ({
  type: "tap_hold",
  holdMs: DEFAULT_HOLD_MS,
  onTap,
  onHold,
});

const createPage = (
  id: string,
  name: string,
  stickBinding: StickBinding,
  kind: AnchorKind,
  slots: Array<[string, string]>
): SlotPage => ({
  id,
  name,
  stickBinding,
  slots: slots.map(([slotId, label]) => ({
    id: slotId,
    label,
    kind,
    button: "left",
    pos: { relX: 0, relY: 0 },
    calibrated: false,
  })),
});

export function createDefaultProfile(): AppProfile {
  const precisionLayer: HoldLayerConfig = {
    type: "hold_layer",
    layerId: "ls_precision",
    layerLabel: "精调 30%",
    sensitivityScale: 0.3,
    overrides: {
      LB: internal("prev_slot_page"),
      RB: internal("next_slot_page"),
      RS: shortcut(["Ctrl", "Home"]),
      DPAD_UP: shortcut(["Up"]),
      DPAD_DOWN: shortcut(["Down"]),
      DPAD_LEFT: shortcut(["Left"]),
      DPAD_RIGHT: shortcut(["Right"]),
      Y: shortcut(["Alt", "P"]),
      B: shortcut(["Ctrl", "Shift", "Z"]),
      X: shortcut(["Shift", "H"]),
      A: shortcut(["Ctrl", "Shift", "W"]),
    },
    cursorOverrides: {
      A: internal("mouse_middle_click"),
    },
  };

  const inspectOverrides: Record<string, TriggerConfig> = {};
  for (const key of [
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
  ]) {
    inspectOverrides[key] = instant([]);
  }
  inspectOverrides.RT = {
    type: "momentary_toggle",
    onPress: [chord(["Ctrl", "D"])],
    onRelease: [chord(["Ctrl", "D"])],
  };

  const inspectLayer: HoldLayerConfig = {
    type: "hold_layer",
    layerId: "fullscreen_inspect",
    layerLabel: "全屏检视",
    lockAxes: true,
    onEnter: [chord(["Ctrl", "F"])],
    onExit: [chord(["Ctrl", "F"])],
    overrides: inspectOverrides,
  };

  const inspectBinding = (onTap: MacroStep[]): TriggerConfig => ({
    type: "tap_hold",
    holdMs: DEFAULT_HOLD_MS,
    onTap,
    onHold: [],
    onHoldLayer: structuredClone(inspectLayer),
  });

  const addNode = chord(["Alt", "S"]);
  const addFourNodes: MacroStep[] = [
    addNode,
    { type: "wait", ms: 40 },
    addNode,
    { type: "wait", ms: 40 },
    addNode,
    { type: "wait", ms: 40 },
    addNode,
  ];

  const pages: SlotPage[] = [
    createPage("primary_wheels", "一级色轮", "left", "drag_2d", [
      ["primary_lift", "Lift 暗部"],
      ["primary_gamma", "Gamma 中灰"],
      ["primary_gain", "Gain 亮部"],
      ["primary_offset", "Offset 偏移"],
    ]),
    createPage("topbar_sliders", "顶栏参数", "left", "drag_1d", [
      ["topbar_contrast", "对比度 Contrast"],
      ["topbar_pivot", "轴心 Pivot"],
      ["topbar_temp", "色温 Temp"],
      ["topbar_tint", "色调 Tint"],
      ["topbar_color_boost", "色彩增强 Color Boost"],
    ]),
    createPage("hdr_wheels", "HDR 色轮", "right", "drag_2d", [
      ["hdr_black", "Black"],
      ["hdr_dark", "Dark"],
      ["hdr_shadow", "Shadow"],
      ["hdr_light", "Light"],
      ["hdr_highlight", "Highlight"],
      ["hdr_specular", "Specular"],
      ["hdr_global", "Global"],
    ]),
  ];

  return {
    version: 1,
    activeLayoutId: "default",
    layouts: [
      { id: "default", name: "默认单屏", coords: buildCoordsMapFromPages(pages) },
      { id: "gallery_open", name: "展开画廊", coords: {} },
      { id: "scopes_open", name: "浮动示波器", coords: {} },
    ],
    recenterDrag: createDefaultRecenterDrag(),
    leftStickCurve: defaultCurve(),
    rightStickCurve: defaultCurve(),
    triggerCurve: defaultCurve(),
    cursorCurve: defaultCurve(),
    pages,
    bindings: {
      LB: internal("prev_left_slot"),
      RB: internal("next_left_slot"),
      LS: precisionLayer,
      RS: tapHold([chord(["Ctrl", "D"])], [chord(["Shift", "D"])]),
      DPAD_UP: internal("prev_right_slot"),
      DPAD_DOWN: internal("next_right_slot"),
      DPAD_LEFT: internal("prev_right_slot"),
      DPAD_RIGHT: internal("next_right_slot"),
      Y: tapHold([addNode], addFourNodes),
      B: shortcut(["Ctrl", "Z"]),
      X: internal("toggle_cursor_mode"),
      A: inspectBinding([chord(["Space"])]),
      VIEW: tapHold([], [{ type: "internal", command: "toggle_suspend" }]),
      MENU: internal("open_main_window"),
    },
    cursorOverrides: {
      A: inspectBinding([{ type: "internal", command: "mouse_left_hold" }]),
    },
    haptics: createDefaultHaptics(),
    hudPosition: DEFAULT_HUD_POSITION,
    startup: {
      launchOnBoot: false,
      startMinimizedToTray: false,
    },
  };
}

export function cloneProfile(profile: AppProfile): AppProfile {
  return structuredClone(profile);
}
