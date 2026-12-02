import {
  cloneProfile,
  isSupportedScanCodeKey,
  resolveLayouts,
  type AnchorKind,
  type AnchorSlot,
  type AppProfile,
  type HoldLayerConfig,
  type InternalCommand,
  type KeyRepeatConfig,
  type MacroStep,
  type MouseButton,
  type SlotPage,
  type StickBinding,
  type TriggerConfig,
} from "../../../../ipc";

export const MAX_MACRO_STEPS = 32;
export const MAX_WAIT_MS = 5000;

export interface ButtonCatalogItem {
  id: string;
  label: string;
  paddleHint?: string;
}

export const XINPUT_BUTTON_CATALOG: ButtonCatalogItem[] = [
  { id: "LB", label: "LB", paddleHint: "上排左背键" },
  { id: "RB", label: "RB", paddleHint: "上排右背键" },
  { id: "LS", label: "LS", paddleHint: "下排左背键" },
  { id: "RS", label: "RS", paddleHint: "下排右背键" },
  { id: "A", label: "A" },
  { id: "B", label: "B" },
  { id: "X", label: "X" },
  { id: "Y", label: "Y" },
  { id: "LT", label: "LT" },
  { id: "RT", label: "RT" },
  { id: "DPAD_UP", label: "十字键 ↑" },
  { id: "DPAD_DOWN", label: "十字键 ↓" },
  { id: "DPAD_LEFT", label: "十字键 ←" },
  { id: "DPAD_RIGHT", label: "十字键 →" },
  { id: "VIEW", label: "View (视图键)" },
  { id: "MENU", label: "Menu (菜单键)" },
];

export const PADDLE_HINTS: Record<string, string> = {
  LB: "上排左背键",
  RB: "上排右背键",
  LS: "下排左背键",
  RS: "下排右背键",
};

export const INTERNAL_LABELS: Record<InternalCommand, string> = {
  toggle_cursor_mode: "切换虚拟光标 / 调色锚点",
  prev_left_slot: "上一左摇杆槽位",
  next_left_slot: "下一左摇杆槽位",
  prev_right_slot: "上一右摇杆槽位",
  next_right_slot: "下一右摇杆槽位",
  prev_slot_page: "上一槽位页",
  next_slot_page: "下一槽位页",
  reset_active_slot: "重置当前激活槽位",
  toggle_suspend: "全局挂起 / 恢复",
  open_main_window: "呼出主配置台",
  mouse_left_hold: "鼠标左键按住",
  mouse_middle_click: "鼠标中键点击",
  prev_layout: "切换上一界面布局",
  next_layout: "切换下一界面布局",
};

export const INTERNAL_COMMAND_OPTIONS: Array<{
  command: InternalCommand;
  label: string;
  group: string;
}> = [
  { command: "prev_left_slot", label: INTERNAL_LABELS.prev_left_slot, group: "槽位导航" },
  { command: "next_left_slot", label: INTERNAL_LABELS.next_left_slot, group: "槽位导航" },
  { command: "prev_right_slot", label: INTERNAL_LABELS.prev_right_slot, group: "槽位导航" },
  { command: "next_right_slot", label: INTERNAL_LABELS.next_right_slot, group: "槽位导航" },
  { command: "prev_slot_page", label: INTERNAL_LABELS.prev_slot_page, group: "槽位导航" },
  { command: "next_slot_page", label: INTERNAL_LABELS.next_slot_page, group: "槽位导航" },
  { command: "reset_active_slot", label: INTERNAL_LABELS.reset_active_slot, group: "槽位导航" },
  { command: "prev_layout", label: INTERNAL_LABELS.prev_layout, group: "布局切换" },
  { command: "next_layout", label: INTERNAL_LABELS.next_layout, group: "布局切换" },
  { command: "toggle_cursor_mode", label: INTERNAL_LABELS.toggle_cursor_mode, group: "光标与模式" },
  { command: "mouse_left_hold", label: INTERNAL_LABELS.mouse_left_hold, group: "光标与模式" },
  { command: "mouse_middle_click", label: INTERNAL_LABELS.mouse_middle_click, group: "光标与模式" },
  { command: "toggle_suspend", label: INTERNAL_LABELS.toggle_suspend, group: "系统控制" },
  { command: "open_main_window", label: INTERNAL_LABELS.open_main_window, group: "系统控制" },
];

export const MODIFIER_KEYS = ["Ctrl", "Shift", "Alt", "Win"] as const;

export const PRIMARY_KEY_GROUPS: Array<{ label: string; keys: string[] }> = [
  {
    label: "常用控制键",
    keys: [
      "Space",
      "Enter",
      "Esc",
      "Tab",
      "Backspace",
      "Delete",
      "Insert",
      "Home",
      "End",
      "PageUp",
      "PageDown",
      "Up",
      "Down",
      "Left",
      "Right",
    ],
  },
  {
    label: "字母键 A–Z",
    keys: Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
  },
  {
    label: "数字与符号",
    keys: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "-", "=", "[", "]", ",", ".", "/", ";", "'", "\\", "`"],
  },
  {
    label: "功能键 F1–F12",
    keys: Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  },
];

export const RESOLVE_CHORD_PRESETS: Array<{ label: string; keys: string[] }> = [
  { label: "单节点对比", keys: ["Ctrl", "D"] },
  { label: "全局对比", keys: ["Shift", "D"] },
  { label: "新建串行节点", keys: ["Alt", "S"] },
  { label: "新建并行节点", keys: ["Alt", "P"] },
  { label: "重置当前节点", keys: ["Ctrl", "Home"] },
  { label: "撤销", keys: ["Ctrl", "Z"] },
  { label: "重做", keys: ["Ctrl", "Shift", "Z"] },
  { label: "全屏检视", keys: ["Ctrl", "F"] },
  { label: "蒙版高亮", keys: ["Shift", "H"] },
  { label: "播放 / 暂停", keys: ["Space"] },
  { label: "上一帧", keys: ["Left"] },
  { label: "下一帧", keys: ["Right"] },
  { label: "上一片段", keys: ["Up"] },
  { label: "下一片段", keys: ["Down"] },
  { label: "上一节点", keys: ["Alt", "Left"] },
  { label: "下一节点", keys: ["Alt", "Right"] },
  { label: "抓静帧", keys: ["Ctrl", "Alt", "G"] },
  { label: "参考划像", keys: ["Ctrl", "W"] },
];

export function keyboardEventToChord(event: KeyboardEvent): string[] | null {
  const mods: string[] = [];
  if (event.ctrlKey) mods.push("Ctrl");
  if (event.shiftKey) mods.push("Shift");
  if (event.altKey) mods.push("Alt");
  if (event.metaKey) mods.push("Win");

  const rawKey = event.key;
  if (
    rawKey === "Control" ||
    rawKey === "Shift" ||
    rawKey === "Alt" ||
    rawKey === "Meta"
  ) {
    return null;
  }

  let primary: string | null = null;
  switch (rawKey) {
    case " ":
      primary = "Space";
      break;
    case "Enter":
      primary = "Enter";
      break;
    case "Escape":
      primary = "Esc";
      break;
    case "Tab":
      primary = "Tab";
      break;
    case "Backspace":
      primary = "Backspace";
      break;
    case "Delete":
      primary = "Delete";
      break;
    case "Insert":
      primary = "Insert";
      break;
    case "Home":
      primary = "Home";
      break;
    case "End":
      primary = "End";
      break;
    case "PageUp":
      primary = "PageUp";
      break;
    case "PageDown":
      primary = "PageDown";
      break;
    case "ArrowUp":
      primary = "Up";
      break;
    case "ArrowDown":
      primary = "Down";
      break;
    case "ArrowLeft":
      primary = "Left";
      break;
    case "ArrowRight":
      primary = "Right";
      break;
    default: {
      const upper = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
      if (isSupportedScanCodeKey(upper)) {
        primary = upper;
      }
      break;
    }
  }

  if (!primary) return null;
  return [...mods, primary];
}

export function summarizeSteps(steps: MacroStep[]): string {
  if (steps.length === 0) return "锁定 / 无动作";
  const parts = steps
    .filter((step) => step.type !== "wait")
    .map((step) => {
      switch (step.type) {
        case "keyChord":
          return step.keys.join("+");
        case "internal":
          return INTERNAL_LABELS[step.command] ?? step.command;
        case "clickPoint":
          return `点击 (${Math.round(step.pos.relX * 100)}%, ${Math.round(step.pos.relY * 100)}%)`;
        case "scroll":
          return step.delta > 0 ? `滚轮上 +${step.delta}` : `滚轮下 ${step.delta}`;
        default:
          return "";
      }
    });
  if (parts.length === 0) {
    const totalWait = steps.reduce(
      (sum, s) => sum + (s.type === "wait" ? s.ms : 0),
      0
    );
    return `延时 ${totalWait}ms`;
  }
  if (parts.length > 2 && parts.every((p) => p === parts[0])) {
    return `${parts[0]} × ${parts.length}`;
  }
  return parts.join(" → ");
}

export function summarizeTrigger(trigger: TriggerConfig): {
  badge: string;
  summary: string;
} {
  switch (trigger.type) {
    case "instant":
      return {
        badge: "瞬时触发",
        summary: summarizeSteps(trigger.action),
      };
    case "tap_hold": {
      const tap =
        trigger.onTap.length > 0 ? `短按 ${summarizeSteps(trigger.onTap)}` : "";
      const hold = trigger.onHoldLayer
        ? `长按进入「${trigger.onHoldLayer.layerLabel}」`
        : trigger.onHold.length > 0
          ? `长按 ${summarizeSteps(trigger.onHold)}`
          : "";
      const dbl =
        trigger.onDoubleTap && trigger.onDoubleTap.length > 0
          ? `双击 ${summarizeSteps(trigger.onDoubleTap)}`
          : "";
      return {
        badge: `短/长按 ${trigger.holdMs}ms`,
        summary: [tap, hold, dbl].filter(Boolean).join(" · ") || "无动作",
      };
    }
    case "momentary_toggle":
      return {
        badge: "按住闪切",
        summary: `按住 ${summarizeSteps(trigger.onPress)}，松手 ${
          trigger.onRelease.length > 0 ? summarizeSteps(trigger.onRelease) : "还原"
        }`,
      };
    case "hold_layer":
      return {
        badge: "按住修饰层",
        summary: `${trigger.layerLabel}${
          trigger.sensitivityScale
            ? ` · 灵敏度 ${Math.round(trigger.sensitivityScale * 100)}%`
            : ""
        }${trigger.lockAxes ? " · 锁轴" : ""}`,
      };
  }
}

export interface DiscoveredHoldLayer {
  hostKey: string;
  viaTapHold: boolean;
  layer: HoldLayerConfig;
}

export function collectHoldLayers(profile: AppProfile | null): DiscoveredHoldLayer[] {
  if (!profile) return [];
  const result: DiscoveredHoldLayer[] = [];
  for (const [key, trigger] of Object.entries(profile.bindings)) {
    if (trigger.type === "hold_layer") {
      result.push({ hostKey: key, viaTapHold: false, layer: trigger });
    } else if (trigger.type === "tap_hold" && trigger.onHoldLayer) {
      result.push({ hostKey: key, viaTapHold: true, layer: trigger.onHoldLayer });
    }
  }
  return result;
}

export type LayerScope =
  | { kind: "base" }
  | { kind: "cursor" }
  | { kind: "hold_layer"; layerId: string; cursorOnly: boolean };

function locateMutableHoldLayer(
  profile: AppProfile,
  layerId: string
): HoldLayerConfig | null {
  for (const trigger of Object.values(profile.bindings)) {
    if (trigger.type === "hold_layer" && trigger.layerId === layerId) {
      return trigger;
    }
    if (trigger.type === "tap_hold" && trigger.onHoldLayer?.layerId === layerId) {
      return trigger.onHoldLayer;
    }
  }
  return null;
}

export function setLayerBinding(
  profile: AppProfile,
  scope: LayerScope,
  buttonKey: string,
  trigger: TriggerConfig
): AppProfile {
  const next = cloneProfile(profile);
  const normalizedKey = buttonKey.trim().toUpperCase();
  if (scope.kind === "base") {
    next.bindings[normalizedKey] = trigger;
    return next;
  }
  if (scope.kind === "cursor") {
    next.cursorOverrides = next.cursorOverrides ?? {};
    next.cursorOverrides[normalizedKey] = trigger;
    return next;
  }
  const layer = locateMutableHoldLayer(next, scope.layerId);
  if (!layer) return next;
  if (scope.cursorOnly) {
    layer.cursorOverrides = layer.cursorOverrides ?? {};
    layer.cursorOverrides[normalizedKey] = trigger;
  } else {
    layer.overrides[normalizedKey] = trigger;
  }
  return next;
}

export function deleteLayerBinding(
  profile: AppProfile,
  scope: LayerScope,
  buttonKey: string
): AppProfile {
  const next = cloneProfile(profile);
  const normalizedKey = buttonKey.trim().toUpperCase();
  if (scope.kind === "base") {
    delete next.bindings[normalizedKey];
    return next;
  }
  if (scope.kind === "cursor") {
    if (next.cursorOverrides) {
      delete next.cursorOverrides[normalizedKey];
    }
    return next;
  }
  const layer = locateMutableHoldLayer(next, scope.layerId);
  if (!layer) return next;
  if (scope.cursorOnly) {
    if (layer.cursorOverrides) {
      delete layer.cursorOverrides[normalizedKey];
    }
  } else {
    delete layer.overrides[normalizedKey];
  }
  return next;
}

export function updateHoldLayerMeta(
  profile: AppProfile,
  layerId: string,
  patch: Partial<
    Pick<
      HoldLayerConfig,
      "layerLabel" | "sensitivityScale" | "lockAxes" | "onEnter" | "onExit"
    >
  >
): AppProfile {
  const next = cloneProfile(profile);
  const layer = locateMutableHoldLayer(next, layerId);
  if (!layer) return next;
  if (patch.layerLabel !== undefined) layer.layerLabel = patch.layerLabel;
  if ("sensitivityScale" in patch) layer.sensitivityScale = patch.sensitivityScale;
  if ("lockAxes" in patch) layer.lockAxes = patch.lockAxes;
  if ("onEnter" in patch) layer.onEnter = patch.onEnter;
  if ("onExit" in patch) layer.onExit = patch.onExit;
  return next;
}

export function createDefaultTrigger(
  type: TriggerConfig["type"],
  existing?: TriggerConfig
): TriggerConfig {
  switch (type) {
    case "instant":
      return {
        type: "instant",
        action:
          existing?.type === "tap_hold" && existing.onTap.length > 0
            ? existing.onTap
            : existing?.type === "momentary_toggle" && existing.onPress.length > 0
              ? existing.onPress
              : [{ type: "keyChord", keys: ["Ctrl", "D"] }],
      };
    case "tap_hold":
      return {
        type: "tap_hold",
        holdMs: existing?.type === "tap_hold" ? existing.holdMs : 220,
        onTap:
          existing?.type === "instant"
            ? existing.action
            : [{ type: "keyChord", keys: ["Space"] }],
        onHold: [{ type: "keyChord", keys: ["Shift", "D"] }],
      };
    case "momentary_toggle":
      return {
        type: "momentary_toggle",
        onPress:
          existing?.type === "instant" && existing.action.length > 0
            ? existing.action
            : [{ type: "keyChord", keys: ["Ctrl", "D"] }],
        onRelease:
          existing?.type === "instant" && existing.action.length > 0
            ? existing.action
            : [{ type: "keyChord", keys: ["Ctrl", "D"] }],
      };
    case "hold_layer":
      if (existing?.type === "hold_layer") return existing;
      return {
        type: "hold_layer",
        layerId: `custom_layer_${Date.now().toString(36).slice(-4)}`,
        layerLabel: "自定义修饰层",
        sensitivityScale: 0.35,
        lockAxes: false,
        overrides: {},
      };
  }
}

export function createDefaultKeyRepeatConfig(): KeyRepeatConfig {
  return {
    negativeKeys: ["Left"],
    positiveKeys: ["Right"],
    minRateHz: 2.0,
    maxRateHz: 24.0,
    axis: "x",
  };
}

function slugifyId(prefix: string, name: string, existingIds: Set<string>): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const base = ascii ? `${prefix}_${ascii}` : `${prefix}_${Date.now().toString(36).slice(-4)}`;
  let candidate = base;
  let seq = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}_${seq++}`;
  }
  return candidate;
}

export function addSlotPage(
  profile: AppProfile,
  name: string,
  stickBinding: StickBinding
): { nextProfile: AppProfile; page: SlotPage } | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const next = cloneProfile(profile);
  const existingIds = new Set(next.pages.map((p) => p.id));
  const page: SlotPage = {
    id: slugifyId("page", trimmed, existingIds),
    name: trimmed,
    stickBinding,
    slots: [],
  };
  next.pages.push(page);
  return { nextProfile: next, page };
}

export function updateSlotPage(
  profile: AppProfile,
  pageId: string,
  patch: { name?: string; stickBinding?: StickBinding }
): AppProfile {
  const next = cloneProfile(profile);
  const page = next.pages.find((p) => p.id === pageId);
  if (!page) return next;
  if (patch.name !== undefined && patch.name.trim().length > 0) {
    page.name = patch.name.trim();
  }
  if (patch.stickBinding !== undefined) {
    page.stickBinding = patch.stickBinding;
  }
  return next;
}

export function deleteSlotPage(
  profile: AppProfile,
  pageId: string
): { nextProfile: AppProfile; removedName: string } | null {
  if (profile.pages.length <= 1) return null;
  const target = profile.pages.find((p) => p.id === pageId);
  if (!target) return null;
  const next = cloneProfile(profile);
  const removedSlotIds = new Set(target.slots.map((s) => s.id));
  next.pages = next.pages.filter((p) => p.id !== pageId);
  const layouts = resolveLayouts(next);
  for (const layout of layouts) {
    for (const slotId of removedSlotIds) {
      delete layout.coords[slotId];
    }
  }
  next.layouts = layouts;
  return { nextProfile: next, removedName: target.name };
}

export interface AnchorSlotInput {
  label: string;
  kind: AnchorKind;
  button: MouseButton;
  sensitivityScale?: number;
  repeatConfig?: KeyRepeatConfig;
}

export function addAnchorSlot(
  profile: AppProfile,
  pageId: string,
  input: AnchorSlotInput
): { nextProfile: AppProfile; slot: AnchorSlot } | null {
  const label = input.label.trim();
  if (!label) return null;
  const next = cloneProfile(profile);
  const page = next.pages.find((p) => p.id === pageId);
  if (!page) return null;

  const existingSlotIds = new Set(
    next.pages.flatMap((p) => p.slots.map((s) => s.id))
  );
  const isRepeat = input.kind === "key_repeat_1d";
  const slot: AnchorSlot = {
    id: slugifyId("slot", label, existingSlotIds),
    label,
    kind: input.kind,
    button: input.button,
    pos: { relX: 0, relY: 0 },
    calibrated: isRepeat ? true : false,
    ...(input.sensitivityScale !== undefined
      ? { sensitivityScale: input.sensitivityScale }
      : {}),
    ...(isRepeat
      ? { repeatConfig: input.repeatConfig ?? createDefaultKeyRepeatConfig() }
      : {}),
  };
  page.slots.push(slot);

  const layouts = resolveLayouts(next);
  const activeLayout = layouts.find((l) => l.id === next.activeLayoutId);
  if (activeLayout) {
    activeLayout.coords[slot.id] = {
      pos: { relX: 0, relY: 0 },
      calibrated: isRepeat ? true : false,
    };
  }
  next.layouts = layouts;
  return { nextProfile: next, slot };
}

export function updateAnchorSlot(
  profile: AppProfile,
  pageId: string,
  slotId: string,
  patch: Partial<AnchorSlotInput>
): AppProfile {
  const next = cloneProfile(profile);
  const page = next.pages.find((p) => p.id === pageId);
  const slot = page?.slots.find((s) => s.id === slotId);
  if (!slot) return next;

  if (patch.label !== undefined && patch.label.trim().length > 0) {
    slot.label = patch.label.trim();
  }
  if (patch.button !== undefined) {
    slot.button = patch.button;
  }
  if ("sensitivityScale" in patch) {
    if (patch.sensitivityScale === undefined) {
      delete slot.sensitivityScale;
    } else {
      slot.sensitivityScale = patch.sensitivityScale;
    }
  }
  if (patch.kind !== undefined) {
    slot.kind = patch.kind;
    if (patch.kind === "key_repeat_1d") {
      slot.repeatConfig =
        patch.repeatConfig ?? slot.repeatConfig ?? createDefaultKeyRepeatConfig();
      slot.calibrated = true;
    } else {
      delete slot.repeatConfig;
    }
  } else if (patch.repeatConfig !== undefined && slot.kind === "key_repeat_1d") {
    slot.repeatConfig = patch.repeatConfig;
  }

  return next;
}

export function deleteAnchorSlot(
  profile: AppProfile,
  pageId: string,
  slotId: string
): { nextProfile: AppProfile; removedLabel: string } | null {
  const next = cloneProfile(profile);
  const page = next.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const target = page.slots.find((s) => s.id === slotId);
  if (!target) return null;

  page.slots = page.slots.filter((s) => s.id !== slotId);
  const layouts = resolveLayouts(next);
  for (const layout of layouts) {
    delete layout.coords[slotId];
  }
  next.layouts = layouts;
  return { nextProfile: next, removedLabel: target.label };
}

export function moveAnchorSlot(
  profile: AppProfile,
  pageId: string,
  slotId: string,
  delta: -1 | 1
): AppProfile {
  const next = cloneProfile(profile);
  const page = next.pages.find((p) => p.id === pageId);
  if (!page) return next;
  const idx = page.slots.findIndex((s) => s.id === slotId);
  if (idx < 0) return next;
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= page.slots.length) return next;
  const [item] = page.slots.splice(idx, 1);
  page.slots.splice(targetIdx, 0, item);
  return next;
}
