import { cloneProfile } from "../../ipc/defaultProfile";
import type {
  AppProfile,
  CoordPickResult,
  RelativePoint,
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

export function applyPickedCoordinate(
  profile: AppProfile,
  result: CoordPickResult
): { nextProfile: AppProfile; slotLabel: string; field: CoordField } | null {
  const decoded = decodePickTarget(result.targetId);
  if (!decoded) return null;
  const { slotId, field } = decoded;
  const nextProfile = cloneProfile(profile);
  const point: RelativePoint = {
    relX: clampUnit(result.relX),
    relY: clampUnit(result.relY),
  };

  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot) continue;
    if (field === "pos") {
      slot.pos = point;
      slot.calibrated = true;
    } else {
      slot[field] = point;
    }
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
  for (const page of nextProfile.pages) {
    const slot = page.slots.find((item) => item.id === slotId);
    if (!slot) continue;
    if (field === "pos") {
      slot.pos = { relX: 0, relY: 0 };
      slot.calibrated = false;
    } else {
      delete slot[field];
    }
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
  const page = nextProfile.pages.find((item) => item.id === pageId);
  if (!page) return null;
  for (const slot of page.slots) {
    slot.panelSwitchPos = { relX: point.relX, relY: point.relY };
  }
  return { nextProfile, pageName: page.name, count: page.slots.length };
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
