export type ControllerSide = "front" | "back";

/**
 * Canonical orthographic stage frame (16:11 aspect ratio, 800x550 SVG units,
 * matching recommended 1600x1100 Blender studio transparent PNG/WebP renders).
 *
 * Controller silhouette occupies ~x: 113..687 (width 574, 71.75%), y: 74..472 (height 398, 72.36%),
 * centered horizontally at x = 400 (50%) and vertically at y = 273 (49.6%).
 */
export const STAGE_VIEWBOX_WIDTH = 800;
export const STAGE_VIEWBOX_HEIGHT = 550;

/**
 * Automatically discovers optional Blender orthographic renders dropped into:
 *   - `/assets/controller/elite2-front.(webp|png)`
 *   - `/assets/controller/elite2-back.(webp|png)`
 * (or under `/src/assets/controller/`).
 *
 * When absent, returns `null` with zero network requests and gracefully falls back
 * to the M3 Expressive soft-tonal Elite Series 2 Core vector backdrop.
 */
const RENDER_MODULES = import.meta.glob<string>(
  [
    "/assets/controller/elite2-*.{webp,png}",
    "/src/assets/controller/elite2-*.{webp,png}",
  ],
  { eager: true, import: "default" }
);

function resolveRenderAsset(side: ControllerSide): string | null {
  const candidates = [
    `/assets/controller/elite2-${side}.webp`,
    `/assets/controller/elite2-${side}.png`,
    `/src/assets/controller/elite2-${side}.webp`,
    `/src/assets/controller/elite2-${side}.png`,
  ];
  for (const path of candidates) {
    if (RENDER_MODULES[path]) {
      return RENDER_MODULES[path];
    }
  }
  return null;
}

export const CONTROLLER_RENDER_ASSETS: Record<ControllerSide, string | null> = {
  front: resolveRenderAsset("front"),
  back: resolveRenderAsset("back"),
};

export interface KeyDisplayMeta {
  key: string;
  shortLabel: string;
  name: string;
  group: "shoulder" | "stick" | "dpad" | "face" | "center";
  sideDefault: ControllerSide;
}

export const KEY_DISPLAY_META: Record<string, KeyDisplayMeta> = {
  LT: { key: "LT", shortLabel: "LT", name: "左线性扳机", group: "shoulder", sideDefault: "front" },
  RT: { key: "RT", shortLabel: "RT", name: "右线性扳机", group: "shoulder", sideDefault: "front" },
  LB: { key: "LB", shortLabel: "LB", name: "左肩键", group: "shoulder", sideDefault: "front" },
  RB: { key: "RB", shortLabel: "RB", name: "右肩键", group: "shoulder", sideDefault: "front" },
  LS: { key: "LS", shortLabel: "LS", name: "左摇杆下压", group: "stick", sideDefault: "front" },
  RS: { key: "RS", shortLabel: "RS", name: "右摇杆下压", group: "stick", sideDefault: "front" },
  VIEW: { key: "VIEW", shortLabel: "View", name: "视图键", group: "center", sideDefault: "front" },
  MENU: { key: "MENU", shortLabel: "Menu", name: "菜单键", group: "center", sideDefault: "front" },
  Y: { key: "Y", shortLabel: "Y", name: "Y 键", group: "face", sideDefault: "front" },
  B: { key: "B", shortLabel: "B", name: "B 键", group: "face", sideDefault: "front" },
  X: { key: "X", shortLabel: "X", name: "X 键", group: "face", sideDefault: "front" },
  A: { key: "A", shortLabel: "A", name: "A 键", group: "face", sideDefault: "front" },
  DPAD_UP: { key: "DPAD_UP", shortLabel: "↑", name: "十字键 · 上", group: "dpad", sideDefault: "front" },
  DPAD_DOWN: { key: "DPAD_DOWN", shortLabel: "↓", name: "十字键 · 下", group: "dpad", sideDefault: "front" },
  DPAD_LEFT: { key: "DPAD_LEFT", shortLabel: "←", name: "十字键 · 左", group: "dpad", sideDefault: "front" },
  DPAD_RIGHT: { key: "DPAD_RIGHT", shortLabel: "→", name: "十字键 · 右", group: "dpad", sideDefault: "front" },
};

export const ORDERED_CONTROLLER_KEYS = [
  "LT",
  "LB",
  "LS",
  "RT",
  "RB",
  "RS",
  "Y",
  "B",
  "X",
  "A",
  "DPAD_UP",
  "DPAD_DOWN",
  "DPAD_LEFT",
  "DPAD_RIGHT",
  "VIEW",
  "MENU",
] as const;

export interface StageHotspot {
  /** Unique hotspot ID on the given side (e.g. "P1" on back, "RB" on front) */
  id: string;
  /** Canonical XInput button key bound in AppProfile */
  buttonKey: string;
  /** Display badge shown subtly on hover/selection or back paddle */
  badge: string;
  /** Accessible aria label */
  ariaLabel: string;
  /** Center X in 800x550 canonical viewBox */
  cx: number;
  /** Center Y in 800x550 canonical viewBox */
  cy: number;
  /** Visual & hit shape */
  shape: "circle" | "pill";
  /** Circle radius or pill half-width */
  rx: number;
  /** Circle radius or pill half-height */
  ry: number;
  /** Optional rotation in degrees for angled paddles/bumpers */
  rotate?: number;
  /** True when hotspot represents a rear metal paddle (uses tertiary accent) */
  isPaddle?: boolean;
}

export const FRONT_HOTSPOTS: StageHotspot[] = [
  { id: "LB", buttonKey: "LB", badge: "LB", ariaLabel: "左肩键 LB", cx: 248, cy: 94, shape: "pill", rx: 58, ry: 14, rotate: -14 },
  { id: "RB", buttonKey: "RB", badge: "RB", ariaLabel: "右肩键 RB", cx: 552, cy: 94, shape: "pill", rx: 58, ry: 14, rotate: 14 },
  { id: "LT", buttonKey: "LT", badge: "LT", ariaLabel: "左线性扳机 LT", cx: 274, cy: 56, shape: "pill", rx: 34, ry: 12, rotate: -8 },
  { id: "RT", buttonKey: "RT", badge: "RT", ariaLabel: "右线性扳机 RT", cx: 526, cy: 56, shape: "pill", rx: 34, ry: 12, rotate: 8 },
  { id: "LS", buttonKey: "LS", badge: "LS", ariaLabel: "左摇杆 LS", cx: 234, cy: 175, shape: "circle", rx: 45, ry: 45 },
  { id: "RS", buttonKey: "RS", badge: "RS", ariaLabel: "右摇杆 RS", cx: 483, cy: 273, shape: "circle", rx: 45, ry: 45 },
  { id: "VIEW", buttonKey: "VIEW", badge: "View", ariaLabel: "视图键 VIEW", cx: 353, cy: 176, shape: "circle", rx: 16, ry: 16 },
  { id: "MENU", buttonKey: "MENU", badge: "Menu", ariaLabel: "菜单键 MENU", cx: 447, cy: 176, shape: "circle", rx: 16, ry: 16 },
  { id: "DPAD_UP", buttonKey: "DPAD_UP", badge: "↑", ariaLabel: "十字键上", cx: 315, cy: 245, shape: "circle", rx: 19, ry: 19 },
  { id: "DPAD_DOWN", buttonKey: "DPAD_DOWN", badge: "↓", ariaLabel: "十字键下", cx: 315, cy: 317, shape: "circle", rx: 19, ry: 19 },
  { id: "DPAD_LEFT", buttonKey: "DPAD_LEFT", badge: "←", ariaLabel: "十字键左", cx: 279, cy: 281, shape: "circle", rx: 19, ry: 19 },
  { id: "DPAD_RIGHT", buttonKey: "DPAD_RIGHT", badge: "→", ariaLabel: "十字键右", cx: 351, cy: 281, shape: "circle", rx: 19, ry: 19 },
  { id: "Y", buttonKey: "Y", badge: "Y", ariaLabel: "Y 键", cx: 566, cy: 134, shape: "circle", rx: 22, ry: 22 },
  { id: "B", buttonKey: "B", badge: "B", ariaLabel: "B 键", cx: 609, cy: 177, shape: "circle", rx: 22, ry: 22 },
  { id: "A", buttonKey: "A", badge: "A", ariaLabel: "A 键", cx: 566, cy: 219, shape: "circle", rx: 22, ry: 22 },
  { id: "X", buttonKey: "X", badge: "X", ariaLabel: "X 键", cx: 524, cy: 177, shape: "circle", rx: 22, ry: 22 },
];

/**
 * Rear elevation (controller flipped horizontally around X=400):
 * Left of back photo = Right hand grip -> P1 (upper = RB), P2 (lower = RS), RT, RB
 * Right of back photo = Left hand grip -> P3 (upper = LB), P4 (lower = LS), LT, LB
 */
export const BACK_HOTSPOTS: StageHotspot[] = [
  { id: "BACK_RT", buttonKey: "RT", badge: "RT", ariaLabel: "右线性扳机 RT", cx: 222, cy: 92, shape: "pill", rx: 42, ry: 26, rotate: -16 },
  { id: "BACK_LT", buttonKey: "LT", badge: "LT", ariaLabel: "左线性扳机 LT", cx: 578, cy: 92, shape: "pill", rx: 42, ry: 26, rotate: 16 },
  { id: "BACK_RB", buttonKey: "RB", badge: "RB", ariaLabel: "右肩键 RB", cx: 280, cy: 72, shape: "pill", rx: 34, ry: 14, rotate: -6 },
  { id: "BACK_LB", buttonKey: "LB", badge: "LB", ariaLabel: "左肩键 LB", cx: 520, cy: 72, shape: "pill", rx: 34, ry: 14, rotate: 6 },
  { id: "P1", buttonKey: "RB", badge: "P1 · RB", ariaLabel: "右上背键 P1（联动 RB）", cx: 300, cy: 278, shape: "pill", rx: 26, ry: 12, rotate: 0, isPaddle: true },
  { id: "P2", buttonKey: "RS", badge: "P2 · RS", ariaLabel: "右下背键 P2（联动 RS）", cx: 300, cy: 310, shape: "pill", rx: 26, ry: 12, rotate: 0, isPaddle: true },
  { id: "P3", buttonKey: "LB", badge: "P3 · LB", ariaLabel: "左上背键 P3（联动 LB）", cx: 500, cy: 278, shape: "pill", rx: 26, ry: 12, rotate: 0, isPaddle: true },
  { id: "P4", buttonKey: "LS", badge: "P4 · LS", ariaLabel: "左下背键 P4（联动 LS）", cx: 500, cy: 310, shape: "pill", rx: 26, ry: 12, rotate: 0, isPaddle: true },
];
