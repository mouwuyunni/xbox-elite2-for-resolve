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
    hint: "操作前幂等点击切换面板（如 HDR 图标）",
  },
};

export function encodePickTarget(slotId: string, field: CoordField): string {
  return `${slotId}::${field}`;
}

/**
 * Decodes `<slotId>::<knownField>` from the trailing `::` so slot IDs containing `::`
 * (e.g. `wheel::gain`) are preserved intact. Rejects unknown field suffixes (`null`),
 * while preserving legacy delimiter-free `<slotId>` targets as main anchor `pos`.
 */
export function decodePickTarget(
  targetId: string
): { slotId: string; field: CoordField } | null {
  const sep = targetId.lastIndexOf("::");
  if (sep === -1) {
    const trimmed = targetId.trim();
    return trimmed.length > 0 ? { slotId: trimmed, field: "pos" } : null;
  }
  const slotId = targetId.slice(0, sep);
  const rawField = targetId.slice(sep + 2) as CoordField;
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

export function createLayoutPreset(
  profile: AppProfile,
  rawName: string,
  copyCurrent: boolean
): { nextProfile: AppProfile; layout: LayoutPreset } | null {
  const name = rawName.trim();
  if (!name) return null;
  const nextProfile = cloneProfile(profile);
  const current = ensureLayoutsMut(nextProfile);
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
  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot) continue;
    if (scale === undefined || Math.abs(scale - 1) < 0.005) {
      delete slot.sensitivityScale;
    } else {
      slot.sensitivityScale = Number(Math.min(3, Math.max(0.1, scale)).toFixed(2));
    }
    break;
  }
  return nextProfile;
}
