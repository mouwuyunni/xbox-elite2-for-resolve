import {
  buildCoordsMapFromPages,
  cloneProfile,
  extractSlotCoords,
  isCalibratableSlot,
  resolveLayouts,
} from "../../ipc/defaultProfile";
import type {
  AppProfile,
  CoordPickResult,
  LayoutPreset,
  RelativePoint,
  SlotCoords,
} from "../../ipc/types";

export type CoordField = "pos" | "secondaryPos" | "resetPos" | "panelSwitchPos";

export const MACRO_PICK_PREFIX = "macro_pick::";
export const MACRO_PICK_DISPLAY_LABEL = "宏步骤 · 点击坐标";
export const PICK_TOKEN_PREFIX = "pick::";
export const PANEL_SWITCH_ACTIVE_HINT =
  "请先在达芬奇中切到该面板使其处于高亮激活态，再点击图标完成拾取";

let macroCoordPickActive = false;

export function setMacroCoordPickActive(active: boolean): void {
  macroCoordPickActive = active;
}

export function isMacroCoordPickActive(): boolean {
  return macroCoordPickActive;
}

export function isMacroPickTarget(targetId: string): boolean {
  return targetId.startsWith(MACRO_PICK_PREFIX);
}

export interface SlotCoordPreset {
  id: string;
  slotId: string;
  field: CoordField;
  label: string;
  pos: RelativePoint;
}

export const SLOT_SENSITIVITY_MIN = 0.2;
export const SLOT_SENSITIVITY_MAX = 2.5;
export const SLOT_SENSITIVITY_STEP = 0.05;

export const SLOT_SENSITIVITY_PRESETS: ReadonlyArray<{
  value: number;
  label: string;
  hint: string;
}> = [
  { value: 0.4, label: "0.4×", hint: "慢速压 Offset" },
  { value: 0.7, label: "0.7×", hint: "细腻精调" },
  { value: 1.0, label: "1.0×", hint: "默认基准" },
  { value: 1.5, label: "1.5×", hint: "快速响应" },
];

export function normalizeSlotSensitivityEdit(
  scale: number | undefined
): number | undefined {
  if (scale === undefined || !Number.isFinite(scale)) {
    return undefined;
  }
  const clamped = Number(
    Math.min(SLOT_SENSITIVITY_MAX, Math.max(SLOT_SENSITIVITY_MIN, scale)).toFixed(2)
  );
  if (Math.abs(clamped - 1) < 0.005) {
    return undefined;
  }
  return clamped;
}

export function formatSlotSensitivityScale(scale: number | undefined): string {
  const value = scale === undefined || !Number.isFinite(scale) ? 1 : scale;
  const rounded = Number(value.toFixed(2));
  return Number.isInteger(rounded * 10)
    ? `${rounded.toFixed(1)}×`
    : `${rounded.toFixed(2)}×`;
}

const KNOWN_COORD_FIELDS = new Set<CoordField>([
  "pos",
  "secondaryPos",
  "resetPos",
  "panelSwitchPos",
]);

export interface PendingCoordPick {
  targetId: string;
  slotId: string;
  slotLabel: string;
  field: CoordField;
  displayLabel: string;
}

export const COORD_FIELD_META: Record<
  CoordField,
  { label: string; short: string; hint: string }
> = {
  pos: {
    label: "主锚点",
    short: "主锚点",
    hint: "拖拽起手中心（如色轮中心或滑块数值框）",
  },
  secondaryPos: {
    label: "联动亮度环",
    short: "亮度环",
    hint: "LT/RT 左右扳机联动的水平滑块点",
  },
  resetPos: {
    label: "局部复位点",
    short: "复位点",
    hint: "单独清零该色轮/参数的复位小图标",
  },
  panelSwitchPos: {
    label: "面板切页点",
    short: "切页图标",
    hint: `${PANEL_SWITCH_ACTIVE_HINT}（后端将采样高亮色校验面板激活状态）`,
  },
};

export function encodePickTarget(
  slotId: string,
  field: CoordField,
  pickToken?: string
): string {
  if (pickToken) {
    return `${PICK_TOKEN_PREFIX}${pickToken}::${slotId}::${field}`;
  }
  return `${slotId}::${field}`;
}

/**
 * Decodes `[pick::<token>::]<slotId>::<knownField>` from the trailing `::` so slot IDs
 * containing `::` (e.g. `wheel::gain`) are preserved intact and `::panelSwitchPos` remains
 * the trailing suffix required by the backend's active-color sampler.
 * Rejects unknown field suffixes (`null`), while preserving legacy delimiter-free `<slotId>`
 * targets as main anchor `pos`.
 */
export function decodePickTarget(
  targetId: string
): { slotId: string; field: CoordField } | null {
  let normalized = targetId;
  if (normalized.startsWith(PICK_TOKEN_PREFIX)) {
    const rest = normalized.slice(PICK_TOKEN_PREFIX.length);
    const tokenSep = rest.indexOf("::");
    if (tokenSep <= 0) return null;
    normalized = rest.slice(tokenSep + 2);
  }
  const sep = normalized.lastIndexOf("::");
  if (sep === -1) {
    const trimmed = normalized.trim();
    return trimmed.length > 0 ? { slotId: trimmed, field: "pos" } : null;
  }
  const slotId = normalized.slice(0, sep);
  const rawField = normalized.slice(sep + 2) as CoordField;
  if (slotId.trim().length === 0 || !KNOWN_COORD_FIELDS.has(rawField)) {
    return null;
  }
  return { slotId, field: rawField };
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(Math.min(1, Math.max(0, value)).toFixed(4));
}

function applyCoordsToPages(profile: AppProfile, layout: LayoutPreset): void {
  for (const page of profile.pages) {
    for (const slot of page.slots) {
      if (!isCalibratableSlot(slot)) {
        slot.pos = { relX: 0, relY: 0 };
        slot.calibrated = true;
        delete slot.secondaryPos;
        delete slot.resetPos;
        delete slot.panelSwitchPos;
        continue;
      }
      const entry = layout.coords[slot.id];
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

function ensureLayoutsMut(profile: AppProfile): LayoutPreset {
  if (!profile.layouts || profile.layouts.length === 0) {
    profile.layouts = resolveLayouts(profile);
  }
  let active = profile.layouts.find((l) => l.id === profile.activeLayoutId);
  if (!active) {
    active = {
      id: profile.activeLayoutId || "default",
      name: profile.activeLayoutId === "default" ? "默认单屏" : profile.activeLayoutId,
      coords: buildCoordsMapFromPages(profile.pages),
    };
    profile.layouts.unshift(active);
    profile.activeLayoutId = active.id;
  }
  return active;
}

export function countLayoutCalibratedSlots(
  profile: AppProfile,
  layout: LayoutPreset
): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const page of profile.pages) {
    for (const slot of page.slots) {
      if (!isCalibratableSlot(slot)) continue;
      total += 1;
      const entry = layout.coords[slot.id];
      if (entry && entry.calibrated !== false) {
        done += 1;
      }
    }
  }
  return { done, total };
}

export function switchActiveLayout(
  profile: AppProfile,
  targetLayoutId: string
): { nextProfile: AppProfile; layoutName: string } | null {
  const nextProfile = cloneProfile(profile);
  const current = ensureLayoutsMut(nextProfile);
  // Persist any legacy page-level coordinates into current layout before switching
  if (Object.keys(current.coords).length === 0) {
    current.coords = buildCoordsMapFromPages(nextProfile.pages);
  }
  const target = nextProfile.layouts!.find((l) => l.id === targetLayoutId);
  if (!target) return null;
  nextProfile.activeLayoutId = target.id;
  applyCoordsToPages(nextProfile, target);
  return { nextProfile, layoutName: target.name };
}

export const MAX_LAYOUT_NAME_LENGTH = 24;

export function validateLayoutName(
  rawName: string,
  layouts: ReadonlyArray<LayoutPreset>,
  excludeLayoutId?: string
): string | null {
  const trimmed = rawName.trim();
  if (!trimmed) return "布局名称不能为空";
  if (trimmed.length > MAX_LAYOUT_NAME_LENGTH) {
    return `布局名称不能超过 ${MAX_LAYOUT_NAME_LENGTH} 个字符`;
  }
  const lowered = trimmed.toLowerCase();
  const duplicate = layouts.find(
    (layout) =>
      layout.id !== excludeLayoutId &&
      layout.name.trim().toLowerCase() === lowered
  );
  if (duplicate) {
    return `已存在同名布局「${duplicate.name}」`;
  }
  return null;
}

export function createLayoutPreset(
  profile: AppProfile,
  rawName: string,
  copyCurrent: boolean
): { nextProfile: AppProfile; layout: LayoutPreset } | null {
  const name = rawName.trim();
  if (!name) return null;
  const nextProfile = cloneProfile(profile);
  const current = ensureLayoutsMut(nextProfile);
  if (validateLayoutName(name, nextProfile.layouts!)) return null;
  const existingIds = new Set(nextProfile.layouts!.map((l) => l.id));

  let candidate = `layout_${Date.now().toString(36)}`;
  while (existingIds.has(candidate)) {
    candidate = `${candidate}_x`;
  }

  const coords: Record<string, SlotCoords> = copyCurrent
    ? structuredClone(
        Object.keys(current.coords).length > 0
          ? current.coords
          : buildCoordsMapFromPages(nextProfile.pages)
      )
    : {};

  const layout: LayoutPreset = { id: candidate, name, coords };
  nextProfile.layouts!.push(layout);
  nextProfile.activeLayoutId = layout.id;
  applyCoordsToPages(nextProfile, layout);
  return { nextProfile, layout };
}

export function deleteLayoutPreset(
  profile: AppProfile,
  layoutId: string
): { nextProfile: AppProfile; removedName: string } | null {
  const nextProfile = cloneProfile(profile);
  ensureLayoutsMut(nextProfile);
  if (!nextProfile.layouts || nextProfile.layouts.length <= 1) {
    return null;
  }
  const idx = nextProfile.layouts.findIndex((l) => l.id === layoutId);
  if (idx === -1) return null;
  const [removed] = nextProfile.layouts.splice(idx, 1);
  if (nextProfile.activeLayoutId === layoutId) {
    const fallback = nextProfile.layouts[0];
    nextProfile.activeLayoutId = fallback.id;
    applyCoordsToPages(nextProfile, fallback);
  }
  return { nextProfile, removedName: removed.name };
}

export function renameLayoutPreset(
  profile: AppProfile,
  layoutId: string,
  rawName: string
): { nextProfile: AppProfile; oldName: string; newName: string } | null {
  const newName = rawName.trim();
  if (!newName) return null;
  const nextProfile = cloneProfile(profile);
  ensureLayoutsMut(nextProfile);
  const target = nextProfile.layouts!.find((l) => l.id === layoutId);
  if (!target) return null;
  const oldName = target.name;
  if (oldName === newName) return null;
  if (validateLayoutName(newName, nextProfile.layouts!, layoutId)) return null;
  target.name = newName;
  return { nextProfile, oldName, newName };
}

export function collectCalibratedSlotCoordPresets(
  profile: AppProfile | null | undefined
): SlotCoordPreset[] {
  if (!profile) return [];
  const layouts = resolveLayouts(profile);
  const activeLayout = layouts.find((l) => l.id === profile.activeLayoutId);
  const presets: SlotCoordPreset[] = [];

  for (const page of profile.pages) {
    for (const slot of page.slots) {
      if (!isCalibratableSlot(slot)) continue;
      const entry = activeLayout?.coords[slot.id];
      const mainPos = entry ? entry.pos : slot.pos;
      const mainCalibrated = entry ? entry.calibrated !== false : slot.calibrated !== false;
      const secondaryPos = entry ? entry.secondaryPos : slot.secondaryPos;
      const resetPos = entry ? entry.resetPos : slot.resetPos;
      const panelSwitchPos = entry ? entry.panelSwitchPos : slot.panelSwitchPos;

      if (mainCalibrated) {
        presets.push({
          id: encodePickTarget(slot.id, "pos"),
          slotId: slot.id,
          field: "pos",
          label: `${page.name} · ${slot.label}（主锚点）`,
          pos: { relX: clampUnit(mainPos.relX), relY: clampUnit(mainPos.relY) },
        });
      }
      if (secondaryPos) {
        presets.push({
          id: encodePickTarget(slot.id, "secondaryPos"),
          slotId: slot.id,
          field: "secondaryPos",
          label: `${page.name} · ${slot.label}（亮度环）`,
          pos: {
            relX: clampUnit(secondaryPos.relX),
            relY: clampUnit(secondaryPos.relY),
          },
        });
      }
      if (resetPos) {
        presets.push({
          id: encodePickTarget(slot.id, "resetPos"),
          slotId: slot.id,
          field: "resetPos",
          label: `${page.name} · ${slot.label}（复位点）`,
          pos: { relX: clampUnit(resetPos.relX), relY: clampUnit(resetPos.relY) },
        });
      }
      if (panelSwitchPos) {
        presets.push({
          id: encodePickTarget(slot.id, "panelSwitchPos"),
          slotId: slot.id,
          field: "panelSwitchPos",
          label: `${page.name} · ${slot.label}（切页图标）`,
          pos: {
            relX: clampUnit(panelSwitchPos.relX),
            relY: clampUnit(panelSwitchPos.relY),
          },
        });
      }
    }
  }

  return presets;
}

export function applyPickedCoordinate(
  profile: AppProfile,
  result: CoordPickResult
): { nextProfile: AppProfile; slotLabel: string; field: CoordField } | null {
  const decoded = decodePickTarget(result.targetId);
  if (!decoded) return null;
  const { slotId, field } = decoded;
  const nextProfile = cloneProfile(profile);
  const activeLayout = ensureLayoutsMut(nextProfile);
  const point: RelativePoint = {
    relX: clampUnit(result.relX),
    relY: clampUnit(result.relY),
  };

  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot || !isCalibratableSlot(slot)) continue;
    if (field === "pos") {
      slot.pos = point;
      slot.calibrated = true;
    } else {
      slot[field] = point;
    }
    activeLayout.coords[slot.id] = extractSlotCoords(slot);
    return { nextProfile, slotLabel: slot.label, field };
  }
  return null;
}

export function clearSlotCoordinate(
  profile: AppProfile,
  slotId: string,
  field: CoordField
): AppProfile {
  const nextProfile = cloneProfile(profile);
  const activeLayout = ensureLayoutsMut(nextProfile);
  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot || !isCalibratableSlot(slot)) continue;
    if (field === "pos") {
      slot.pos = { relX: 0, relY: 0 };
      slot.calibrated = false;
    } else {
      delete slot[field];
    }
    activeLayout.coords[slot.id] = extractSlotCoords(slot);
    break;
  }
  return nextProfile;
}

export function applyPanelSwitchToPage(
  profile: AppProfile,
  pageId: string,
  point: RelativePoint
): { nextProfile: AppProfile; pageName: string; count: number } | null {
  const nextProfile = cloneProfile(profile);
  const activeLayout = ensureLayoutsMut(nextProfile);
  const page = nextProfile.pages.find((item) => item.id === pageId);
  if (!page) return null;
  let count = 0;
  for (const slot of page.slots) {
    if (!isCalibratableSlot(slot)) continue;
    slot.panelSwitchPos = { relX: point.relX, relY: point.relY };
    activeLayout.coords[slot.id] = extractSlotCoords(slot);
    count += 1;
  }
  if (count === 0) return null;
  return { nextProfile, pageName: page.name, count };
}

export function updateSlotSensitivityScale(
  profile: AppProfile,
  slotId: string,
  scale: number | undefined
): AppProfile {
  const nextProfile = cloneProfile(profile);
  const normalized = normalizeSlotSensitivityEdit(scale);
  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot) continue;
    if (normalized === undefined) {
      delete slot.sensitivityScale;
    } else {
      slot.sensitivityScale = normalized;
    }
    break;
  }
  return nextProfile;
}

export function reorderAnchorSlot(
  profile: AppProfile,
  pageId: string,
  fromIndex: number,
  toIndex: number
): { nextProfile: AppProfile; pageName: string; movedLabel: string } | null {
  const nextProfile = cloneProfile(profile);
  const page = nextProfile.pages.find((item) => item.id === pageId);
  if (!page) return null;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= page.slots.length ||
    toIndex >= page.slots.length ||
    fromIndex === toIndex
  ) {
    return null;
  }
  const [moved] = page.slots.splice(fromIndex, 1);
  if (!moved) return null;
  page.slots.splice(toIndex, 0, moved);
  return {
    nextProfile,
    pageName: page.name,
    movedLabel: moved.label,
  };
}
