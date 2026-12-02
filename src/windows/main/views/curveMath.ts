import type { CurveControlPoint, StickCurveConfig } from "../../../ipc";

export const MAX_CONTROL_POINTS = 4;
export const MIN_CONTROL_X = 0.02;
export const MAX_CONTROL_X = 0.98;
export const MIN_CONTROL_GAP_X = 0.02;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Exact TypeScript mirror of `src-tauri/src/input/curve.rs::interpolate`.
 * Fritsch–Carlson monotone cubic Hermite interpolation over implicit endpoints (0, 0) and (1, 1).
 */
export function interpolateMonotoneHermite(
  uRaw: number,
  points: CurveControlPoint[]
): number {
  const u = clamp(uRaw, 0, 1);
  if (points.length === 0) return u;

  const knots: CurveControlPoint[] = [
    { x: 0, y: 0 },
    ...points,
    { x: 1, y: 1 },
  ];
  const last = knots.length - 1;
  const slopes = new Array<number>(last);
  const tangents = new Array<number>(knots.length);

  for (let i = 0; i < last; i++) {
    slopes[i] = (knots[i + 1].y - knots[i].y) / (knots[i + 1].x - knots[i].x);
  }

  tangents[0] = slopes[0];
  tangents[last] = slopes[last - 1];
  for (let i = 1; i < last; i++) {
    tangents[i] = (slopes[i - 1] + slopes[i]) * 0.5;
  }

  for (let i = 0; i < last; i++) {
    const slope = slopes[i];
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const norm = Math.hypot(tangents[i], tangents[i + 1]);
      if (norm > 3 * slope) {
        const factor = (3 * slope) / norm;
        tangents[i] *= factor;
        tangents[i + 1] *= factor;
      }
    }
  }

  let seg = 0;
  while (seg < last - 1 && knots[seg + 1].x < u) {
    seg++;
  }
  const a = knots[seg];
  const b = knots[seg + 1];
  const width = b.x - a.x;
  const t = clamp((u - a.x) / width, 0, 1);
  const v = 1 - t;
  const value =
    a.y * v * v * (1 + 2 * t) +
    b.y * t * t * (3 - 2 * t) +
    width * t * v * (v * tangents[seg] - t * tangents[seg + 1]);

  return clamp(value, a.y, b.y);
}

/**
 * Evaluates normalized response ratio y ∈ [0, 1] for total stick magnitude xNorm ∈ [0, 1].
 */
export function evaluateStickCurve(
  xNorm: number,
  curve: StickCurveConfig
): number {
  const clamped = clamp(xNorm, 0, 1);
  if (clamped <= curve.deadzone) return 0;
  const u = (clamped - curve.deadzone) / Math.max(0.001, 1 - curve.deadzone);
  if (curve.controlPoints && curve.controlPoints.length > 0) {
    return interpolateMonotoneHermite(u, curve.controlPoints);
  }
  return Math.pow(u, curve.exponent);
}

export function seedControlPointsFromExponent(
  exponent: number
): CurveControlPoint[] {
  const xs = [0.35, 0.7];
  return xs.map((x) => ({
    x,
    y: round3(clamp(Math.pow(x, exponent), 0, 1)),
  }));
}

export function clampDraggedPoint(
  points: CurveControlPoint[],
  index: number,
  targetX: number,
  targetY: number
): CurveControlPoint[] {
  if (index < 0 || index >= points.length) return points;
  const xMin =
    index === 0 ? MIN_CONTROL_X : points[index - 1].x + MIN_CONTROL_GAP_X;
  const xMax =
    index === points.length - 1
      ? MAX_CONTROL_X
      : points[index + 1].x - MIN_CONTROL_GAP_X;
  const yMin = index === 0 ? 0 : points[index - 1].y;
  const yMax = index === points.length - 1 ? 1 : points[index + 1].y;

  const nextX = clamp(round3(clamp(targetX, xMin, xMax)), xMin, xMax);
  const nextY = clamp(round3(clamp(targetY, yMin, yMax)), yMin, yMax);

  return points.map((pt, i) => (i === index ? { x: nextX, y: nextY } : pt));
}

export function insertControlPoint(
  points: CurveControlPoint[],
  targetX: number,
  targetY: number,
  evalFallbackY?: (x: number) => number
): { next: CurveControlPoint[]; insertedIndex: number } | null {
  if (points.length >= MAX_CONTROL_POINTS) return null;

  const clampedX = clamp(targetX, MIN_CONTROL_X, MAX_CONTROL_X);
  let insertAt = points.findIndex((pt) => pt.x > clampedX);
  if (insertAt === -1) insertAt = points.length;

  const xMin =
    insertAt === 0 ? MIN_CONTROL_X : points[insertAt - 1].x + MIN_CONTROL_GAP_X;
  const xMax =
    insertAt === points.length
      ? MAX_CONTROL_X
      : points[insertAt].x - MIN_CONTROL_GAP_X;

  if (xMin > xMax + 1e-9) {
    // Fallback: pick the widest available interval between knots
    const anchors = [0, ...points.map((p) => p.x), 1];
    let bestIdx = -1;
    let bestWidth = 0;
    for (let i = 0; i < anchors.length - 1; i++) {
      const lo = i === 0 ? MIN_CONTROL_X : anchors[i] + MIN_CONTROL_GAP_X;
      const hi =
        i === anchors.length - 2
          ? MAX_CONTROL_X
          : anchors[i + 1] - MIN_CONTROL_GAP_X;
      const w = hi - lo;
      if (w > bestWidth) {
        bestWidth = w;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    insertAt = bestIdx;
    const lo =
      insertAt === 0 ? MIN_CONTROL_X : points[insertAt - 1].x + MIN_CONTROL_GAP_X;
    const hi =
      insertAt === points.length
        ? MAX_CONTROL_X
        : points[insertAt].x - MIN_CONTROL_GAP_X;
    const midX = clamp(round3((lo + hi) * 0.5), lo, hi);
    const yMin = insertAt === 0 ? 0 : points[insertAt - 1].y;
    const yMax = insertAt === points.length ? 1 : points[insertAt].y;
    const desiredY = evalFallbackY ? evalFallbackY(midX) : targetY;
    const midY = clamp(round3(clamp(desiredY, yMin, yMax)), yMin, yMax);
    const next = [...points];
    next.splice(insertAt, 0, { x: midX, y: midY });
    return { next, insertedIndex: insertAt };
  }

  const yMin = insertAt === 0 ? 0 : points[insertAt - 1].y;
  const yMax = insertAt === points.length ? 1 : points[insertAt].y;
  const finalX = clamp(round3(clamp(clampedX, xMin, xMax)), xMin, xMax);
  const desiredY =
    Math.abs(finalX - clampedX) > 1e-6 && evalFallbackY
      ? evalFallbackY(finalX)
      : targetY;
  const finalY = clamp(round3(clamp(desiredY, yMin, yMax)), yMin, yMax);

  const next = [...points];
  next.splice(insertAt, 0, { x: finalX, y: finalY });
  return { next, insertedIndex: insertAt };
}

export function removeControlPoint(
  points: CurveControlPoint[],
  index: number
): CurveControlPoint[] {
  return points.filter((_, i) => i !== index);
}

export function controlPointsEqual(
  a?: CurveControlPoint[],
  b?: CurveControlPoint[]
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    if (
      Math.abs(listA[i].x - listB[i].x) >= 1e-6 ||
      Math.abs(listA[i].y - listB[i].y) >= 1e-6
    ) {
      return false;
    }
  }
  return true;
}
