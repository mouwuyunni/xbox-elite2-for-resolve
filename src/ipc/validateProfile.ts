import type {
  AppProfile,
  CurveControlPoint,
  HoldLayerConfig,
  InternalCommand,
  KeyRepeatConfig,
  MacroStep,
  RelativePoint,
  StickCurveConfig,
  TriggerConfig,
} from "./types";

const MAX_MACRO_STEPS = 32;
const MAX_WAIT_MS = 5000;
const MAX_CURVE_CONTROL_POINTS = 4;
const MAX_SPEED_PX_PER_SEC = 10000;
const MAX_RELEASE_DEBOUNCE_MS = 300;
const MAX_SNAPBACK_WINDOW_MS = 150;
const MAX_HANDSHAKE_DELAY_MS = 60;
const MAX_SENSITIVITY_SCALE = 16;

/**
 * Exact scan-code key names supported by `src-tauri/src/output/win32.rs::virtual_key`.
 */
const NAMED_SCANCODE_KEYS = new Set([
  "CTRL", "CONTROL", "LCTRL", "RCTRL",
  "ALT", "LALT", "RALT", "ALTGR",
  "SHIFT", "LSHIFT", "RSHIFT",
  "WIN", "SUPER", "LWIN", "RWIN",
  "SPACE", "ENTER", "RETURN", "ESC", "ESCAPE", "TAB", "BACKSPACE",
  "DELETE", "DEL", "INSERT", "INS", "HOME", "END",
  "UP", "ARROWUP", "DOWN", "ARROWDOWN", "LEFT", "ARROWLEFT", "RIGHT", "ARROWRIGHT",
  "PAGEUP", "PGUP", "PAGEDOWN", "PGDN",
  "-", "MINUS", "=", "EQUAL", ",", ".", "/", ";", "'", "[", "]", "\\", "`",
]);

export function isSupportedScanCodeKey(name: string): boolean {
  const upper = name.trim().toUpperCase();
  if (!upper) return false;
  if (NAMED_SCANCODE_KEYS.has(upper)) return true;
  if (upper.length === 1 && /^[A-Z0-9]$/.test(upper)) return true;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(upper)) return true;
  return false;
}

export const VALID_XINPUT_KEYS = new Set([
  "LB",
  "RB",
  "LS",
  "RS",
  "LT",
  "RT",
  "A",
  "B",
  "X",
  "Y",
  "DPAD_UP",
  "DPAD_DOWN",
  "DPAD_LEFT",
  "DPAD_RIGHT",
  "VIEW",
  "MENU",
]);

const VALID_INTERNAL_COMMANDS = new Set<InternalCommand>([
  "toggle_cursor_mode",
  "prev_left_slot",
  "next_left_slot",
  "prev_right_slot",
  "next_right_slot",
  "prev_slot_page",
  "next_slot_page",
  "reset_active_slot",
  "toggle_suspend",
  "open_main_window",
  "mouse_left_hold",
  "mouse_middle_click",
  "prev_layout",
  "next_layout",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Normalizes explicit JSON `null` values on optional (Rust `Option<T>`) fields to `undefined`
 * so exported/hand-edited configs deserialize consistently across frontend and serde.
 */
function normalizeNullOptional(obj: Record<string, unknown>, key: string): void {
  if (obj[key] === null && !Object.isFrozen(obj)) {
    delete obj[key];
  }
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isI32(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= -2147483648 &&
    value <= 2147483647
  );
}

function isU32(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 4294967295
  );
}

function validateRelativePoint(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} 必须为坐标对象`;
  const { relX, relY } = value as Partial<RelativePoint>;
  if (!isFiniteNumber(relX) || relX < 0 || relX > 1) {
    return `${path}.relX 必须在 0.0 ~ 1.0 之间`;
  }
  if (!isFiniteNumber(relY) || relY < 0 || relY > 1) {
    return `${path}.relY 必须在 0.0 ~ 1.0 之间`;
  }
  return null;
}

function validateControlPoints(
  points: unknown,
  path: string
): string | null {
  if (!Array.isArray(points)) return `${path} 必须为数组`;
  if (points.length > MAX_CURVE_CONTROL_POINTS) {
    return `${path} 控制点数量不能超过 ${MAX_CURVE_CONTROL_POINTS} 个`;
  }
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i] as Partial<CurveControlPoint>;
    const ptPath = `${path}[${i}]`;
    if (!isRecord(pt)) return `${ptPath} 必须为控制点对象`;
    if (!isFiniteNumber(pt.x) || pt.x < 0.02 || pt.x > 0.98) {
      return `${ptPath}.x 必须在 0.02 ~ 0.98 之间`;
    }
    if (i > 0 && pt.x - prevX + Number.EPSILON < 0.02) {
      return `${ptPath}.x 必须严格递增且与前一点间距不小于 0.02`;
    }
    if (!isFiniteNumber(pt.y) || pt.y < 0 || pt.y > 1) {
      return `${ptPath}.y 必须在 0.0 ~ 1.0 之间`;
    }
    if (i > 0 && pt.y < prevY) {
      return `${ptPath}.y 必须单调非降`;
    }
    prevX = pt.x;
    prevY = pt.y;
  }
  return null;
}

function validateRepeatConfig(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} 必须为变频连发配置对象`;
  const rc = value as Partial<KeyRepeatConfig>;
  for (const field of ["negativeKeys", "positiveKeys"] as const) {
    const keys = rc[field];
    if (
      !Array.isArray(keys) ||
      keys.length === 0 ||
      !keys.every((k) => typeof k === "string" && isSupportedScanCodeKey(k))
    ) {
      return `${path}.${field} 必须为非空且受支持的扫描码键名数组`;
    }
  }
  if (!isFiniteNumber(rc.minRateHz) || rc.minRateHz < 0.5 || rc.minRateHz > 60) {
    return `${path}.minRateHz 必须在 0.5 ~ 60.0 Hz 之间`;
  }
  if (
    !isFiniteNumber(rc.maxRateHz) ||
    rc.maxRateHz < rc.minRateHz ||
    rc.maxRateHz > 60
  ) {
    return `${path}.maxRateHz 必须在 minRateHz ~ 60.0 Hz 之间`;
  }
  normalizeNullOptional(value, "axis");
  if (isPresent(rc.axis) && rc.axis !== "x" && rc.axis !== "y") {
    return `${path}.axis 必须为 "x" 或 "y"`;
  }
  return null;
}

function validateCurve(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} 缺失或格式无效`;
  const curve = value as Partial<StickCurveConfig>;
  if (!isFiniteNumber(curve.deadzone) || curve.deadzone < 0 || curve.deadzone > 0.4) {
    return `${path}.deadzone 必须在 0.0 ~ 0.4 之间`;
  }
  if (!isFiniteNumber(curve.exponent) || curve.exponent < 1 || curve.exponent > 4) {
    return `${path}.exponent 必须在 1.0 ~ 4.0 之间`;
  }
  if (
    !isFiniteNumber(curve.maxSpeedPxPerSec) ||
    curve.maxSpeedPxPerSec <= 0 ||
    curve.maxSpeedPxPerSec > MAX_SPEED_PX_PER_SEC
  ) {
    return `${path}.maxSpeedPxPerSec 必须大于 0 且不超过 ${MAX_SPEED_PX_PER_SEC}`;
  }
  if (
    !isNonNegativeSafeInt(curve.releaseDebounceMs) ||
    curve.releaseDebounceMs > MAX_RELEASE_DEBOUNCE_MS
  ) {
    return `${path}.releaseDebounceMs 必须为 0 ~ ${MAX_RELEASE_DEBOUNCE_MS}ms 之间的整数`;
  }
  if (
    !isNonNegativeSafeInt(curve.snapbackWindowMs) ||
    curve.snapbackWindowMs > MAX_SNAPBACK_WINDOW_MS
  ) {
    return `${path}.snapbackWindowMs 必须为 0 ~ ${MAX_SNAPBACK_WINDOW_MS}ms 之间的整数`;
  }
  if (
    !isNonNegativeSafeInt(curve.handshakeDelayMs) ||
    curve.handshakeDelayMs > MAX_HANDSHAKE_DELAY_MS
  ) {
    return `${path}.handshakeDelayMs 必须为 0 ~ ${MAX_HANDSHAKE_DELAY_MS}ms 之间的整数`;
  }
  normalizeNullOptional(value, "controlPoints");
  if (isPresent(curve.controlPoints)) {
    const err = validateControlPoints(curve.controlPoints, `${path}.controlPoints`);
    if (err) return err;
  }
  return null;
}

function validateMacroSteps(steps: unknown, path: string): string | null {
  if (!Array.isArray(steps)) return `${path} 必须为动作数组`;
  if (steps.length > MAX_MACRO_STEPS) {
    return `${path} 步数超过上限 (${MAX_MACRO_STEPS})`;
  }
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as Partial<MacroStep>;
    const stepPath = `${path}[${i}]`;
    if (!isRecord(step) || typeof step.type !== "string") {
      return `${stepPath} 缺少有效的 type 字段`;
    }
    switch (step.type) {
      case "keyChord": {
        const keys = (step as { keys?: unknown }).keys;
        if (
          !Array.isArray(keys) ||
          keys.length === 0 ||
          !keys.every((k) => typeof k === "string" && isSupportedScanCodeKey(k))
        ) {
          return `${stepPath}.keys 必须为非空且受支持的扫描码键名数组`;
        }
        break;
      }
      case "wait": {
        const ms = (step as { ms?: unknown }).ms;
        if (!isNonNegativeSafeInt(ms) || ms > MAX_WAIT_MS) {
          return `${stepPath}.ms 必须为 0 ~ ${MAX_WAIT_MS}ms 之间的整数`;
        }
        break;
      }
      case "clickPoint": {
        const err = validateRelativePoint(
          (step as { pos?: unknown }).pos,
          `${stepPath}.pos`
        );
        if (err) return err;
        const btn = (step as { button?: unknown }).button;
        if (btn !== "left" && btn !== "middle") {
          return `${stepPath}.button 必须为 "left" 或 "middle"`;
        }
        break;
      }
      case "scroll": {
        const delta = (step as { delta?: unknown }).delta;
        if (!isI32(delta)) return `${stepPath}.delta 必须为有效 32 位整数`;
        break;
      }
      case "internal": {
        const cmd = (step as { command?: unknown }).command;
        if (
          typeof cmd !== "string" ||
          !VALID_INTERNAL_COMMANDS.has(cmd as InternalCommand)
        ) {
          return `${stepPath}.command "${String(cmd)}" 不受支持`;
        }
        break;
      }
      default:
        return `${stepPath}.type "${String(step.type)}" 不受支持`;
    }
  }
  return null;
}

function validateHoldLayer(
  value: unknown,
  path: string,
  seenLayerIds?: Set<string>
): string | null {
  if (!isRecord(value)) return `${path} 必须为按住层对象`;
  const layer = value as Partial<HoldLayerConfig>;
  if (layer.type !== "hold_layer") return `${path}.type 必须为 "hold_layer"`;
  if (typeof layer.layerId !== "string" || layer.layerId.trim().length === 0) {
    return `${path}.layerId 不能为空`;
  }
  if (seenLayerIds) {
    if (seenLayerIds.has(layer.layerId)) {
      return `${path}.layerId "${layer.layerId}" 在当前映射表中重复`;
    }
    seenLayerIds.add(layer.layerId);
  }
  if (typeof layer.layerLabel !== "string" || layer.layerLabel.trim().length === 0) {
    return `${path}.layerLabel 不能为空`;
  }
  normalizeNullOptional(value, "sensitivityScale");
  if (
    isPresent(layer.sensitivityScale) &&
    (!isFiniteNumber(layer.sensitivityScale) ||
      layer.sensitivityScale <= 0 ||
      layer.sensitivityScale > MAX_SENSITIVITY_SCALE)
  ) {
    return `${path}.sensitivityScale 必须大于 0 且不超过 ${MAX_SENSITIVITY_SCALE}`;
  }
  normalizeNullOptional(value, "lockAxes");
  if (isPresent(layer.lockAxes) && typeof layer.lockAxes !== "boolean") {
    return `${path}.lockAxes 必须为布尔值`;
  }
  normalizeNullOptional(value, "onEnter");
  if (isPresent(layer.onEnter)) {
    const err = validateMacroSteps(layer.onEnter, `${path}.onEnter`);
    if (err) return err;
  }
  normalizeNullOptional(value, "onExit");
  if (isPresent(layer.onExit)) {
    const err = validateMacroSteps(layer.onExit, `${path}.onExit`);
    if (err) return err;
  }
  const overridesErr = validateBindings(layer.overrides, `${path}.overrides`);
  if (overridesErr) return overridesErr;
  normalizeNullOptional(value, "cursorOverrides");
  if (isPresent(layer.cursorOverrides)) {
    const cursorErr = validateBindings(
      layer.cursorOverrides,
      `${path}.cursorOverrides`
    );
    if (cursorErr) return cursorErr;
  }
  return null;
}

function validateTrigger(
  value: unknown,
  path: string,
  seenLayerIds?: Set<string>
): string | null {
  if (!isRecord(value) || typeof value.type !== "string") {
    return `${path} 缺少有效的触发器 type`;
  }
  const trigger = value as TriggerConfig;
  switch (trigger.type) {
    case "instant":
      return validateMacroSteps(trigger.action, `${path}.action`);
    case "tap_hold": {
      if (!isNonNegativeSafeInt(trigger.holdMs) || trigger.holdMs <= 0) {
        return `${path}.holdMs 必须为大于 0 的整数`;
      }
      const tapErr = validateMacroSteps(trigger.onTap, `${path}.onTap`);
      if (tapErr) return tapErr;
      const holdErr = validateMacroSteps(trigger.onHold, `${path}.onHold`);
      if (holdErr) return holdErr;
      normalizeNullOptional(value, "onDoubleTap");
      if (isPresent(trigger.onDoubleTap)) {
        const dblErr = validateMacroSteps(
          trigger.onDoubleTap,
          `${path}.onDoubleTap`
        );
        if (dblErr) return dblErr;
      }
      normalizeNullOptional(value, "onHoldLayer");
      if (isPresent(trigger.onHoldLayer)) {
        const layerErr = validateHoldLayer(
          trigger.onHoldLayer,
          `${path}.onHoldLayer`,
          seenLayerIds
        );
        if (layerErr) return layerErr;
      }
      return null;
    }
    case "momentary_toggle": {
      const pressErr = validateMacroSteps(trigger.onPress, `${path}.onPress`);
      if (pressErr) return pressErr;
      return validateMacroSteps(trigger.onRelease, `${path}.onRelease`);
    }
    case "hold_layer":
      return validateHoldLayer(trigger, path, seenLayerIds);
    default:
      return `${path}.type "${String((value as { type: unknown }).type)}" 不受支持`;
  }
}

function validateBindings(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} 必须为按键映射表`;
  const seenLayerIds = new Set<string>();
  for (const [key, trigger] of Object.entries(value)) {
    const normalized = key.trim().toUpperCase();
    if (!VALID_XINPUT_KEYS.has(normalized)) {
      return `${path}.${key} 不是标准 XInput 按键名`;
    }
    if (key !== normalized) {
      return `${path}.${key} 必须使用标准大写按键名 "${normalized}"`;
    }
    const err = validateTrigger(trigger, `${path}.${key}`, seenLayerIds);
    if (err) return err;
  }
  return null;
}

/**
 * Validates an AppProfile object strictly against docs/SPEC.md & Rust backend constraints.
 * Returns null when valid, or a descriptive Chinese error string with the failing field path.
 */
export function validateAppProfile(input: unknown): string | null {
  if (!isRecord(input)) return "配置根节点必须为 JSON 对象";
  const profile = input as Partial<AppProfile>;

  if (profile.version !== 1) return "version 必须为 1";
  if (
    typeof profile.activeLayoutId !== "string" ||
    profile.activeLayoutId.trim().length === 0
  ) {
    return "activeLayoutId 不能为空";
  }

  for (const curveKey of [
    "leftStickCurve",
    "rightStickCurve",
    "triggerCurve",
    "cursorCurve",
  ] as const) {
    const err = validateCurve(profile[curveKey], curveKey);
    if (err) return err;
  }

  if (!Array.isArray(profile.pages)) return "pages 必须为数组";
  const pageIds = new Set<string>();
  const slotIds = new Set<string>();
  for (let p = 0; p < profile.pages.length; p++) {
    const page = profile.pages[p];
    const pagePath = `pages[${p}]`;
    if (!isRecord(page)) return `${pagePath} 必须为对象`;
    if (typeof page.id !== "string" || page.id.trim().length === 0) {
      return `${pagePath}.id 不能为空`;
    }
    if (pageIds.has(page.id)) return `${pagePath}.id "${page.id}" 重复`;
    pageIds.add(page.id);
    if (typeof page.name !== "string" || page.name.trim().length === 0) {
      return `${pagePath}.name 不能为空`;
    }
    if (page.stickBinding !== "left" && page.stickBinding !== "right") {
      return `${pagePath}.stickBinding 必须为 "left" 或 "right"`;
    }
    if (!Array.isArray(page.slots)) return `${pagePath}.slots 必须为数组`;

    for (let s = 0; s < page.slots.length; s++) {
      const slot = page.slots[s];
      const slotPath = `${pagePath}.slots[${s}]`;
      if (!isRecord(slot)) return `${slotPath} 必须为对象`;
      if (typeof slot.id !== "string" || slot.id.trim().length === 0) {
        return `${slotPath}.id 不能为空`;
      }
      if (slotIds.has(slot.id)) return `${slotPath}.id "${slot.id}" 重复`;
      slotIds.add(slot.id);
      if (typeof slot.label !== "string" || slot.label.trim().length === 0) {
        return `${slotPath}.label 不能为空`;
      }
      if (
        slot.kind !== "drag_2d" &&
        slot.kind !== "drag_1d" &&
        slot.kind !== "key_repeat_1d"
      ) {
        return `${slotPath}.kind 必须为 "drag_2d"、"drag_1d" 或 "key_repeat_1d"`;
      }
      normalizeNullOptional(slot, "repeatConfig");
      if (slot.kind === "key_repeat_1d") {
        const repeatErr = validateRepeatConfig(
          slot.repeatConfig,
          `${slotPath}.repeatConfig`
        );
        if (repeatErr) return repeatErr;
      } else if (isPresent(slot.repeatConfig)) {
        const repeatErr = validateRepeatConfig(
          slot.repeatConfig,
          `${slotPath}.repeatConfig`
        );
        if (repeatErr) return repeatErr;
      }
      if (slot.button !== "left" && slot.button !== "middle") {
        return `${slotPath}.button 必须为 "left" 或 "middle"`;
      }
      const posErr = validateRelativePoint(slot.pos, `${slotPath}.pos`);
      if (posErr) return posErr;
      normalizeNullOptional(slot, "calibrated");
      if (isPresent(slot.calibrated) && typeof slot.calibrated !== "boolean") {
        return `${slotPath}.calibrated 必须为布尔值`;
      }
      for (const optField of [
        "secondaryPos",
        "resetPos",
        "panelSwitchPos",
      ] as const) {
        normalizeNullOptional(slot, optField);
        if (isPresent(slot[optField])) {
          const err = validateRelativePoint(
            slot[optField],
            `${slotPath}.${optField}`
          );
          if (err) return err;
        }
      }
      normalizeNullOptional(slot, "sensitivityScale");
      if (
        isPresent(slot.sensitivityScale) &&
        (!isFiniteNumber(slot.sensitivityScale) ||
          slot.sensitivityScale <= 0 ||
          slot.sensitivityScale > MAX_SENSITIVITY_SCALE)
      ) {
        return `${slotPath}.sensitivityScale 必须大于 0 且不超过 ${MAX_SENSITIVITY_SCALE}`;
      }
    }
  }

  const bindingsErr = validateBindings(profile.bindings, "bindings");
  if (bindingsErr) return bindingsErr;
  normalizeNullOptional(input, "cursorOverrides");
  if (isPresent(profile.cursorOverrides)) {
    const cursorErr = validateBindings(
      profile.cursorOverrides,
      "cursorOverrides"
    );
    if (cursorErr) return cursorErr;
  }

  normalizeNullOptional(input, "haptics");
  if (isPresent(profile.haptics)) {
    if (!isRecord(profile.haptics)) return "haptics 必须为对象";
    const h = profile.haptics;
    if (typeof h.enabled !== "boolean") return "haptics.enabled 必须为布尔值";
    if (!isFiniteNumber(h.intensity) || h.intensity < 0 || h.intensity > 1) {
      return "haptics.intensity 必须在 0.0 ~ 1.0 之间";
    }
    if (typeof h.onSlotSwitch !== "boolean") return "haptics.onSlotSwitch 必须为布尔值";
    if (typeof h.onLayerSwitch !== "boolean") return "haptics.onLayerSwitch 必须为布尔值";
    if (typeof h.onSafetyAlert !== "boolean") return "haptics.onSafetyAlert 必须为布尔值";
  }

  normalizeNullOptional(input, "panelSamples");
  if (isPresent(profile.panelSamples)) {
    if (!Array.isArray(profile.panelSamples)) return "panelSamples 必须为数组";
    for (let i = 0; i < profile.panelSamples.length; i++) {
      const sample = profile.panelSamples[i];
      const sPath = `panelSamples[${i}]`;
      if (!isRecord(sample)) return `${sPath} 必须为对象`;
      if (typeof sample.layoutId !== "string" || sample.layoutId.trim().length === 0) {
        return `${sPath}.layoutId 不能为空`;
      }
      const posErr = validateRelativePoint(sample.pos, `${sPath}.pos`);
      if (posErr) return posErr;
      if (
        !Array.isArray(sample.rgb) ||
        sample.rgb.length !== 3 ||
        !sample.rgb.every((c) => isNonNegativeSafeInt(c) && c <= 255)
      ) {
        return `${sPath}.rgb 必须为 3 个 0 ~ 255 的整数`;
      }
    }
  }

  normalizeNullOptional(input, "hudPosition");
  if (isPresent(profile.hudPosition)) {
    const hp = profile.hudPosition;
    const isPreset = hp === "bottom" || hp === "top" || hp === "hidden";
    if (!isPreset) {
      if (!isRecord(hp)) {
        return `hudPosition 必须为 "bottom" | "top" | "hidden" 或 { xPermille, yPermille }`;
      }
      const x = (hp as { xPermille?: unknown }).xPermille;
      const y = (hp as { yPermille?: unknown }).yPermille;
      if (
        !isNonNegativeSafeInt(x) ||
        x > 1000 ||
        !isNonNegativeSafeInt(y) ||
        y > 1000
      ) {
        return "hudPosition.xPermille 与 yPermille 必须为 0 ~ 1000 之间的整数";
      }
    }
  }

  normalizeNullOptional(input, "recenterDrag");
  if (isPresent(profile.recenterDrag)) {
    if (!isRecord(profile.recenterDrag)) return "recenterDrag 必须为对象";
    const rc = profile.recenterDrag;
    if (typeof rc.enabled !== "boolean") return "recenterDrag.enabled 必须为布尔值";
    if (
      !isU32(rc.edgeMarginPx) ||
      rc.edgeMarginPx < 8 ||
      rc.edgeMarginPx > 120
    ) {
      return "recenterDrag.edgeMarginPx 必须为 8 ~ 120 之间的整数";
    }
  }

  normalizeNullOptional(input, "layouts");
  if (isPresent(profile.layouts)) {
    if (!Array.isArray(profile.layouts)) return "layouts 必须为数组";
    const layoutIds = new Set<string>();
    for (let i = 0; i < profile.layouts.length; i++) {
      const layout = profile.layouts[i];
      const layoutPath = `layouts[${i}]`;
      if (!isRecord(layout)) return `${layoutPath} 必须为对象`;
      if (typeof layout.id !== "string" || layout.id.trim().length === 0) {
        return `${layoutPath}.id 不能为空`;
      }
      if (layoutIds.has(layout.id)) {
        return `${layoutPath}.id "${layout.id}" 重复`;
      }
      layoutIds.add(layout.id);
      if (typeof layout.name !== "string" || layout.name.trim().length === 0) {
        return `${layoutPath}.name 不能为空`;
      }
      if (!isRecord(layout.coords)) return `${layoutPath}.coords 必须为对象`;
      for (const [slotId, coords] of Object.entries(layout.coords)) {
        const cPath = `${layoutPath}.coords.${slotId}`;
        if (!isRecord(coords)) return `${cPath} 必须为对象`;
        const posErr = validateRelativePoint(coords.pos, `${cPath}.pos`);
        if (posErr) return posErr;
        normalizeNullOptional(coords, "calibrated");
        if (isPresent(coords.calibrated) && typeof coords.calibrated !== "boolean") {
          return `${cPath}.calibrated 必须为布尔值`;
        }
        for (const optField of [
          "secondaryPos",
          "resetPos",
          "panelSwitchPos",
        ] as const) {
          normalizeNullOptional(coords, optField);
          if (isPresent(coords[optField])) {
            const err = validateRelativePoint(
              coords[optField],
              `${cPath}.${optField}`
            );
            if (err) return err;
          }
        }
      }
    }
    if (profile.layouts.length > 0 && !layoutIds.has(profile.activeLayoutId)) {
      return `activeLayoutId "${profile.activeLayoutId}" 不在 layouts 列表中`;
    }
  }

  normalizeNullOptional(input, "startup");
  if (isPresent(profile.startup)) {
    if (!isRecord(profile.startup)) return "startup 必须为对象";
    if (typeof profile.startup.launchOnBoot !== "boolean") {
      return "startup.launchOnBoot 必须为布尔值";
    }
    if (typeof profile.startup.startMinimizedToTray !== "boolean") {
      return "startup.startMinimizedToTray 必须为布尔值";
    }
  }

  return null;
}
