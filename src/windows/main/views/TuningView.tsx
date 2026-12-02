import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion } from "framer-motion";
import {
  cloneProfile,
  ipc,
  resolveHaptics,
  resolveHudPosition,
  resolveRecenterDrag,
  useTelemetry,
  type AppProfile,
  type CurveControlPoint,
  type HapticsConfig,
  type HudPosition,
  type RecenterDragConfig,
  type StartupConfig,
  type StickCurveConfig,
} from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import {
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconRotateCcw,
} from "../../../components/Icons";
import {
  clampDraggedPoint,
  controlPointsEqual,
  evaluateStickCurve,
  insertControlPoint,
  MAX_CONTROL_POINTS,
  removeControlPoint,
  seedControlPointsFromExponent,
} from "./curveMath";

import type { ViewDirtyReport } from "./BindingsView";

interface TuningViewProps {
  profile: AppProfile | null;
  saving: boolean;
  onSaveProfile: (next: AppProfile, successTitle?: string) => Promise<boolean>;
  onResetDefault: () => Promise<boolean>;
  onDirtyStateChange?: (report: ViewDirtyReport) => void;
}

type CurveKey =
  | "leftStickCurve"
  | "rightStickCurve"
  | "triggerCurve"
  | "cursorCurve";

const CURVE_TABS: Array<{ key: CurveKey; label: string; desc: string }> = [
  { key: "leftStickCurve", label: "左摇杆", desc: "主色轮 2D 与顶栏 1D 拖拽" },
  { key: "rightStickCurve", label: "右摇杆", desc: "HDR 色轮 2D 拖拽" },
  { key: "triggerCurve", label: "扳机轴", desc: "LT/RT 亮度环水平拖拽" },
  { key: "cursorCurve", label: "虚拟光标", desc: "悬浮虚拟光标移动速度" },
];

const CURVE_PRESETS: Array<{ id: string; label: string; config: StickCurveConfig }> = [
  {
    id: "fine",
    label: "细腻调色",
    config: {
      deadzone: 0.14,
      exponent: 2.8,
      maxSpeedPxPerSec: 520,
      releaseDebounceMs: 90,
      snapbackWindowMs: 50,
      handshakeDelayMs: 12,
    },
  },
  {
    id: "balanced",
    label: "默认均衡",
    config: {
      deadzone: 0.12,
      exponent: 2.4,
      maxSpeedPxPerSec: 650,
      releaseDebounceMs: 80,
      snapbackWindowMs: 45,
      handshakeDelayMs: 12,
    },
  },
  {
    id: "agile",
    label: "敏捷响应",
    config: {
      deadzone: 0.08,
      exponent: 1.8,
      maxSpeedPxPerSec: 900,
      releaseDebounceMs: 60,
      snapbackWindowMs: 35,
      handshakeDelayMs: 10,
    },
  },
];

const SVG_WIDTH = 276;
const SVG_HEIGHT = 162;
const PLOT_LEFT = 20;
const PLOT_WIDTH = 236;
const PLOT_BOTTOM = 144;
const PLOT_HEIGHT = 124;

function postDeadzoneToSvgX(u: number, deadzone: number): number {
  const xTotal = deadzone + u * Math.max(0.001, 1 - deadzone);
  return PLOT_LEFT + xTotal * PLOT_WIDTH;
}

function ratioToSvgY(y: number): number {
  return PLOT_BOTTOM - y * PLOT_HEIGHT;
}

function buildCurvePaths(curve: StickCurveConfig): {
  stroke: string;
  fill: string;
} {
  const xs = new Set<number>([0, curve.deadzone, 1]);
  const samples = 96;
  for (let i = 0; i <= samples; i++) {
    xs.add(i / samples);
  }
  const sortedXs = Array.from(xs).sort((a, b) => a - b);
  const points: Array<[number, number]> = sortedXs.map((xNorm) => {
    const yNorm = evaluateStickCurve(xNorm, curve);
    return [PLOT_LEFT + xNorm * PLOT_WIDTH, ratioToSvgY(yNorm)];
  });
  const stroke = points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const fill = `${stroke} L256,144 L20,144 Z`;
  return { stroke, fill };
}

function curvesEqual(a: StickCurveConfig, b: StickCurveConfig): boolean {
  return (
    Math.abs(a.deadzone - b.deadzone) < 1e-6 &&
    Math.abs(a.exponent - b.exponent) < 1e-6 &&
    Math.abs(a.maxSpeedPxPerSec - b.maxSpeedPxPerSec) < 1e-6 &&
    a.releaseDebounceMs === b.releaseDebounceMs &&
    a.snapbackWindowMs === b.snapbackWindowMs &&
    a.handshakeDelayMs === b.handshakeDelayMs &&
    controlPointsEqual(a.controlPoints, b.controlPoints)
  );
}

function hapticsEqual(a: HapticsConfig, b: HapticsConfig): boolean {
  return (
    a.enabled === b.enabled &&
    Math.abs(a.intensity - b.intensity) < 1e-6 &&
    a.onSlotSwitch === b.onSlotSwitch &&
    a.onLayerSwitch === b.onLayerSwitch &&
    a.onSafetyAlert === b.onSafetyAlert
  );
}

function recenterEqual(a: RecenterDragConfig, b: RecenterDragConfig): boolean {
  return a.enabled === b.enabled && a.edgeMarginPx === b.edgeMarginPx;
}

function resolveStartup(profile: AppProfile | null | undefined): StartupConfig {
  return {
    launchOnBoot: profile?.startup?.launchOnBoot ?? false,
    startMinimizedToTray: profile?.startup?.startMinimizedToTray ?? false,
  };
}

function startupEqual(a: StartupConfig, b: StartupConfig): boolean {
  return (
    a.launchOnBoot === b.launchOnBoot &&
    a.startMinimizedToTray === b.startMinimizedToTray
  );
}

const HUD_POSITION_OPTIONS: Array<{ id: HudPosition; label: string; desc: string }> = [
  { id: "bottom", label: "底部居中", desc: "贴合 Resolve 显示器底部居中" },
  { id: "top", label: "顶部居中", desc: "贴合 Resolve 显示器顶部居中" },
  { id: "hidden", label: "仅标定时显示", desc: "日常调色隐藏 HUD，标定自动弹出" },
];

function tuningFieldsEqual(a: AppProfile, b: AppProfile): boolean {
  return (
    curvesEqual(a.leftStickCurve, b.leftStickCurve) &&
    curvesEqual(a.rightStickCurve, b.rightStickCurve) &&
    curvesEqual(a.triggerCurve, b.triggerCurve) &&
    curvesEqual(a.cursorCurve, b.cursorCurve) &&
    hapticsEqual(resolveHaptics(a), resolveHaptics(b)) &&
    resolveHudPosition(a) === resolveHudPosition(b) &&
    recenterEqual(resolveRecenterDrag(a), resolveRecenterDrag(b)) &&
    startupEqual(resolveStartup(a), resolveStartup(b))
  );
}

export function TuningView({
  profile,
  saving,
  onSaveProfile,
  onResetDefault,
  onDirtyStateChange,
}: TuningViewProps) {
  const [selectedKey, setSelectedKey] = useState<CurveKey>("leftStickCurve");
  const [draft, setDraft] = useState<AppProfile | null>(() =>
    profile ? cloneProfile(profile) : null
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [draggingPointIdx, setDraggingPointIdx] = useState<number | null>(null);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagFeedback, setDiagFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const curveSvgRef = useRef<SVGSVGElement | null>(null);
  const prevProfileRef = useRef<AppProfile | null>(profile);
  const isDirtyRef = useRef(false);

  const telemetry = useTelemetry(true);

  useEffect(() => {
    const prevProfile = prevProfileRef.current;
    prevProfileRef.current = profile;
    if (!profile) {
      setDraft(null);
      return;
    }
    setDraft((currentDraft) => {
      // Preserve unsaved tuning sliders/splines if an external layout switch refreshed `profile`
      if (
        currentDraft &&
        isDirtyRef.current &&
        prevProfile &&
        tuningFieldsEqual(prevProfile, profile)
      ) {
        return {
          ...cloneProfile(profile),
          leftStickCurve: structuredClone(currentDraft.leftStickCurve),
          rightStickCurve: structuredClone(currentDraft.rightStickCurve),
          triggerCurve: structuredClone(currentDraft.triggerCurve),
          cursorCurve: structuredClone(currentDraft.cursorCurve),
          haptics: currentDraft.haptics
            ? structuredClone(currentDraft.haptics)
            : undefined,
          hudPosition: currentDraft.hudPosition,
          recenterDrag: currentDraft.recenterDrag
            ? structuredClone(currentDraft.recenterDrag)
            : undefined,
          startup: currentDraft.startup
            ? structuredClone(currentDraft.startup)
            : undefined,
        };
      }
      setConfirmReset(false);
      setDraggingPointIdx(null);
      setSelectedPointIdx(null);
      return cloneProfile(profile);
    });
  }, [profile]);

  useEffect(() => {
    setDraggingPointIdx(null);
    setSelectedPointIdx(null);
  }, [selectedKey]);

  const curve: StickCurveConfig | null = draft ? draft[selectedKey] : null;
  const haptics = useMemo(() => resolveHaptics(draft), [draft]);
  const hudPosition = useMemo(() => resolveHudPosition(draft), [draft]);
  const recenterDrag = useMemo(() => resolveRecenterDrag(draft), [draft]);
  const startup = useMemo(() => resolveStartup(draft), [draft]);
  const activeTab = CURVE_TABS.find((t) => t.key === selectedKey) ?? CURVE_TABS[0];

  const isDirty = useMemo(() => {
    if (!profile || !draft) return false;
    return !tuningFieldsEqual(profile, draft);
  }, [profile, draft]);
  isDirtyRef.current = isDirty;

  const paths = useMemo(
    () => (curve ? buildCurvePaths(curve) : { stroke: "", fill: "" }),
    [curve]
  );

  const liveMag = useMemo(() => {
    if (!telemetry) return 0;
    if (selectedKey === "rightStickCurve") {
      return Math.min(1, Math.hypot(telemetry.rawRx, telemetry.rawRy));
    }
    if (selectedKey === "triggerCurve") {
      return Math.min(1, Math.max(telemetry.rawLt, telemetry.rawRt));
    }
    return Math.min(1, Math.hypot(telemetry.rawLx, telemetry.rawLy));
  }, [telemetry, selectedKey]);

  const liveCurveX = PLOT_LEFT + liveMag * PLOT_WIDTH;
  const liveCurveY = curve
    ? ratioToSvgY(evaluateStickCurve(liveMag, curve))
    : PLOT_BOTTOM;
  const customControlPoints = curve?.controlPoints ?? [];
  const hasCustomPoints = customControlPoints.length > 0;

  const setControlPoints = (nextPoints: CurveControlPoint[] | undefined) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextCurve: StickCurveConfig = { ...prev[selectedKey] };
      if (nextPoints && nextPoints.length > 0) {
        nextCurve.controlPoints = nextPoints;
      } else {
        delete nextCurve.controlPoints;
      }
      return {
        ...prev,
        [selectedKey]: nextCurve,
      };
    });
  };

  const clientToCurveCoords = (
    clientX: number,
    clientY: number,
    deadzone: number
  ): { u: number; y: number } | null => {
    const svg = curveSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const svgY = ((clientY - rect.top) / rect.height) * SVG_HEIGHT;
    const xTotal = (svgX - PLOT_LEFT) / PLOT_WIDTH;
    const u = (xTotal - deadzone) / Math.max(0.001, 1 - deadzone);
    const y = (PLOT_BOTTOM - svgY) / PLOT_HEIGHT;
    return { u, y };
  };

  const handleEnableCustomCurve = () => {
    if (!curve) return;
    const seeded = seedControlPointsFromExponent(curve.exponent);
    setControlPoints(seeded);
    setSelectedPointIdx(0);
  };

  const handleResetToExponent = () => {
    setControlPoints(undefined);
    setDraggingPointIdx(null);
    setSelectedPointIdx(null);
  };

  const handleAddControlPoint = (targetU?: number, targetY?: number) => {
    if (!curve) return;
    const existing = curve.controlPoints ?? [];
    if (existing.length >= MAX_CONTROL_POINTS) return;
    const evalCurveAtU = (uVal: number) =>
      evaluateStickCurve(
        curve.deadzone + Math.min(1, Math.max(0, uVal)) * (1 - curve.deadzone),
        curve
      );
    const u = targetU ?? 0.5;
    const y = targetY ?? evalCurveAtU(u);
    const res = insertControlPoint(
      existing,
      u,
      y,
      targetY === undefined ? evalCurveAtU : undefined
    );
    if (!res) return;
    setControlPoints(res.next);
    setSelectedPointIdx(res.insertedIndex);
  };

  const handleRemoveControlPoint = (idx: number) => {
    if (!curve?.controlPoints) return;
    const next = removeControlPoint(curve.controlPoints, idx);
    setControlPoints(next.length > 0 ? next : undefined);
    setDraggingPointIdx(null);
    setSelectedPointIdx(null);
  };

  const handlePointPointerDown = (
    idx: number,
    event: ReactPointerEvent<SVGGElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingPointIdx(idx);
    setSelectedPointIdx(idx);
  };

  const handlePointPointerMove = (
    idx: number,
    event: ReactPointerEvent<SVGGElement>
  ) => {
    if (draggingPointIdx !== idx || !curve?.controlPoints) return;
    const coords = clientToCurveCoords(event.clientX, event.clientY, curve.deadzone);
    if (!coords) return;
    const next = clampDraggedPoint(curve.controlPoints, idx, coords.u, coords.y);
    setControlPoints(next);
  };

  const handlePointPointerUp = (
    idx: number,
    event: ReactPointerEvent<SVGGElement>
  ) => {
    if (draggingPointIdx !== idx) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDraggingPointIdx(null);
  };

  const handleSvgDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!curve) return;
    if ((curve.controlPoints?.length ?? 0) >= MAX_CONTROL_POINTS) return;
    const coords = clientToCurveCoords(event.clientX, event.clientY, curve.deadzone);
    if (!coords || coords.u <= 0 || coords.u >= 1) return;
    handleAddControlPoint(coords.u, coords.y);
  };

  const updateCurveField = <K extends keyof StickCurveConfig>(
    field: K,
    value: StickCurveConfig[K]
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [selectedKey]: {
          ...prev[selectedKey],
          [field]: value,
        },
      };
    });
  };

  const applyPreset = (config: StickCurveConfig) => {
    setDraggingPointIdx(null);
    setSelectedPointIdx(null);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [selectedKey]: { ...config },
      };
    });
  };

  const updateHaptics = (patch: Partial<HapticsConfig>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        haptics: {
          ...resolveHaptics(prev),
          ...patch,
        },
      };
    });
  };

  const updateHudPosition = (next: HudPosition) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        hudPosition: next,
      };
    });
  };

  const updateRecenterDrag = (patch: Partial<RecenterDragConfig>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        recenterDrag: {
          ...resolveRecenterDrag(prev),
          ...patch,
        },
      };
    });
  };

  const updateStartup = (patch: Partial<StartupConfig>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        startup: {
          ...resolveStartup(prev),
          ...patch,
        },
      };
    });
  };

  const handleCopyDiagnostics = async () => {
    setDiagBusy(true);
    setDiagFeedback(null);
    try {
      const report = await ipc.exportDiagnostics();
      if (!navigator.clipboard?.writeText) {
        throw new Error("当前环境不支持剪贴板 API，请改用「打开日志目录」手动收集");
      }
      await navigator.clipboard.writeText(report.summaryText);
      setDiagFeedback({
        tone: "ok",
        text: `已复制诊断报告（${report.appVersion}），可直接粘贴至 GitHub Issue`,
      });
    } catch (err) {
      setDiagFeedback({
        tone: "error",
        text: `导出诊断失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setDiagBusy(false);
    }
  };

  const handleOpenLogsDir = async () => {
    setDiagFeedback(null);
    try {
      await ipc.openLogsDir();
    } catch (err) {
      setDiagFeedback({
        tone: "error",
        text: `无法打开日志目录：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!draft) return false;
    const ok = await onSaveProfile(draft, "手感曲线与交互偏好已保存并热更新");
    if (ok) {
      isDirtyRef.current = false;
    }
    return ok;
  }, [draft, onSaveProfile]);

  useEffect(() => {
    onDirtyStateChange?.({
      dirty: isDirty,
      canSave: isDirty,
      save: handleSave,
    });
  }, [isDirty, handleSave, onDirtyStateChange]);

  useEffect(() => {
    return () => {
      onDirtyStateChange?.({
        dirty: false,
        canSave: false,
        save: async () => false,
      });
    };
  }, [onDirtyStateChange]);

  const handleRevert = () => {
    if (!profile) return;
    isDirtyRef.current = false;
    setDraggingPointIdx(null);
    setSelectedPointIdx(null);
    setDraft(cloneProfile(profile));
  };

  const handleConfirmReset = async () => {
    isDirtyRef.current = false;
    const ok = await onResetDefault();
    if (ok) {
      setConfirmReset(false);
    }
  };

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Left: Interactive Curve Editor */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col gap-4 p-6 lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[17px] font-bold tracking-tight">
                非线性手感曲线编辑
              </h2>
              {isDirty && (
                <span
                  style={{
                    backgroundColor: "var(--m3-warn-bg)",
                    color: "var(--m3-warn-text)",
                  }}
                  className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                >
                  未保存修改
                </span>
              )}
            </div>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-0.5 text-[12px]"
            >
              {activeTab.desc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {CURVE_TABS.map((tab) => {
              const active = tab.key === selectedKey;
              return (
                <button
                  key={tab.key}
                  type="button"
                  data-active={active ? "true" : "false"}
                  onClick={() => setSelectedKey(tab.key)}
                  style={{
                    backgroundColor: active
                      ? "var(--m3-primary)"
                      : "var(--m3-surface-recessed)",
                    color: active ? "var(--m3-on-primary)" : "var(--m3-text-muted)",
                  }}
                  className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive SVG Response Curve + Live Input Marker */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="relative rounded-[22px] p-4"
        >
          <div className="mb-2 flex items-center justify-between">
            <span
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11px] font-medium"
            >
              输入偏转 (0% → 100%) / 输出速度响应
            </span>
            <div className="flex items-center gap-1">
              {CURVE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.config)}
                  style={{
                    backgroundColor: "var(--m3-surface-card)",
                    color: "var(--m3-text-muted)",
                  }}
                  className="m3-morph-pill px-2.5 py-0.5 text-[10.5px] font-semibold hover:opacity-85"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <svg
            ref={curveSvgRef}
            viewBox="0 0 276 162"
            onDoubleClick={handleSvgDoubleClick}
            className="h-[180px] w-full touch-none select-none"
          >
            <defs>
              <linearGradient id="m3CurveFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g stroke="var(--m3-grid-line)" strokeWidth="1">
              <line x1="20" y1="144" x2="256" y2="144" />
              <line x1="20" y1="20" x2="20" y2="144" />
              <line x1="20" y1="82" x2="256" y2="82" strokeDasharray="3 4" />
              <line x1="138" y1="20" x2="138" y2="144" strokeDasharray="3 4" />
            </g>
            {curve && (
              <rect
                x="20"
                y="20"
                width={curve.deadzone * 236}
                height="124"
                fill="rgba(59, 130, 246, 0.14)"
                rx="4"
              />
            )}
            <line
              x1="20"
              y1="144"
              x2="256"
              y2="20"
              stroke="var(--m3-ref-line)"
              strokeDasharray="4 4"
              strokeWidth="1.2"
            />
            {paths.fill && <path d={paths.fill} fill="url(#m3CurveFill)" />}
            {paths.stroke && (
              <path
                d={paths.stroke}
                fill="none"
                stroke="var(--m3-primary)"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}

            {/* Anchored endpoints (deadzone edge & full deflection) */}
            {curve && (
              <g>
                <circle
                  cx={postDeadzoneToSvgX(0, curve.deadzone)}
                  cy={ratioToSvgY(0)}
                  r="3"
                  fill="var(--m3-surface-card)"
                  stroke="var(--m3-primary)"
                  strokeWidth="1.6"
                />
                <circle
                  cx={postDeadzoneToSvgX(1, curve.deadzone)}
                  cy={ratioToSvgY(1)}
                  r="3"
                  fill="var(--m3-surface-card)"
                  stroke="var(--m3-primary)"
                  strokeWidth="1.6"
                />
              </g>
            )}

            {/* Live stick input marker */}
            {telemetry && curve && (
              <g pointerEvents="none">
                <line
                  x1={liveCurveX}
                  y1={144}
                  x2={liveCurveX}
                  y2={liveCurveY}
                  stroke="var(--m3-primary)"
                  strokeOpacity="0.45"
                  strokeDasharray="2 3"
                  strokeWidth="1.2"
                />
                <circle
                  cx={liveCurveX}
                  cy={liveCurveY}
                  r="6.5"
                  fill="rgba(37,99,235,0.22)"
                />
                <circle cx={liveCurveX} cy={liveCurveY} r="3.6" fill="var(--m3-primary)" />
              </g>
            )}

            {/* Draggable Fritsch–Carlson control points (up to 4) */}
            {curve &&
              customControlPoints.map((pt, idx) => {
                const cx = postDeadzoneToSvgX(pt.x, curve.deadzone);
                const cy = ratioToSvgY(pt.y);
                const active = draggingPointIdx === idx || selectedPointIdx === idx;
                return (
                  <g
                    key={idx}
                    style={{ cursor: draggingPointIdx === idx ? "grabbing" : "grab" }}
                    onPointerDown={(e) => handlePointPointerDown(idx, e)}
                    onPointerMove={(e) => handlePointPointerMove(idx, e)}
                    onPointerUp={(e) => handlePointPointerUp(idx, e)}
                    onPointerCancel={(e) => handlePointPointerUp(idx, e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleRemoveControlPoint(idx);
                    }}
                  >
                    <circle cx={cx} cy={cy} r="12" fill="transparent" />
                    {active && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r="9.5"
                        fill="rgba(37, 99, 235, 0.18)"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={active ? "6" : "5"}
                      fill="var(--m3-primary)"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  </g>
                );
              })}
          </svg>

          {/* Custom control points toolbar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                style={{
                  backgroundColor: hasCustomPoints
                    ? "var(--m3-primary-container)"
                    : "var(--m3-surface-card)",
                  color: hasCustomPoints
                    ? "var(--m3-on-primary-container)"
                    : "var(--m3-text-muted)",
                }}
                className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
              >
                {hasCustomPoints
                  ? `自定义单调样条 (${customControlPoints.length}/${MAX_CONTROL_POINTS})`
                  : "当前：指数公式（双击曲线可添加控制点）"}
              </span>

              {customControlPoints.map((pt, idx) => (
                <span
                  key={idx}
                  onClick={() => setSelectedPointIdx(idx)}
                  style={{
                    backgroundColor:
                      selectedPointIdx === idx
                        ? "var(--m3-secondary-container)"
                        : "var(--m3-surface-card)",
                    color:
                      selectedPointIdx === idx
                        ? "var(--m3-on-secondary-container)"
                        : "var(--m3-text-muted)",
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                >
                  <span>
                    P{idx + 1}: {Math.round(pt.x * 100)}%, {Math.round(pt.y * 100)}%
                  </span>
                  <button
                    type="button"
                    title="删除此控制点"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveControlPoint(idx);
                    }}
                    className="ml-0.5 rounded-full px-1 hover:opacity-70"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {!hasCustomPoints ? (
                <button
                  type="button"
                  onClick={handleEnableCustomCurve}
                  style={{
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }}
                  className="m3-morph-pill px-2.5 py-1 text-[10.5px] font-semibold"
                >
                  启用自定义控制点
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={customControlPoints.length >= MAX_CONTROL_POINTS}
                    onClick={() => handleAddControlPoint()}
                    style={{
                      backgroundColor: "var(--m3-primary-container)",
                      color: "var(--m3-on-primary-container)",
                    }}
                    className="m3-morph-pill px-2.5 py-1 text-[10.5px] font-semibold disabled:opacity-40"
                  >
                    + 添加点
                  </button>
                  <button
                    type="button"
                    onClick={handleResetToExponent}
                    style={{
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="m3-morph-pill px-2.5 py-1 text-[10.5px] font-semibold"
                  >
                    恢复指数公式
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* 6 Interactive M3 Expressive Sliders */}
        {curve && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CurveSlider
              label="径向死区"
              hint="屏蔽摇杆中心轻微漂移"
              value={curve.deadzone}
              min={0}
              max={0.4}
              step={0.01}
              display={`${Math.round(curve.deadzone * 100)}%`}
              onChange={(v) => updateCurveField("deadzone", Number(v.toFixed(2)))}
            />
            <CurveSlider
              label="指数非线性斜率"
              hint={
                hasCustomPoints
                  ? "自定义控制点生效中（清除控制点后恢复指数公式）"
                  : "越大则小幅度推杆越细腻"
              }
              value={curve.exponent}
              min={1}
              max={4}
              step={0.05}
              display={hasCustomPoints ? "自定义" : curve.exponent.toFixed(2)}
              onChange={(v) => updateCurveField("exponent", Number(v.toFixed(2)))}
            />
            <CurveSlider
              label="满偏最大速度"
              hint="推满摇杆时的每秒像素位移"
              value={curve.maxSpeedPxPerSec}
              min={100}
              max={2000}
              step={10}
              display={`${Math.round(curve.maxSpeedPxPerSec)} px/s`}
              onChange={(v) => updateCurveField("maxSpeedPxPerSec", Math.round(v))}
            />
            <CurveSlider
              label="回中释放消抖"
              hint="摇杆回中后延时松开鼠标键"
              value={curve.releaseDebounceMs}
              min={0}
              max={300}
              step={5}
              display={`${curve.releaseDebounceMs} ms`}
              onChange={(v) => updateCurveField("releaseDebounceMs", Math.round(v))}
            />
            <CurveSlider
              label="Snapback 回弹滤波"
              hint="松手过冲反向屏蔽窗口"
              value={curve.snapbackWindowMs}
              min={0}
              max={150}
              step={5}
              display={`${curve.snapbackWindowMs} ms`}
              onChange={(v) => updateCurveField("snapbackWindowMs", Math.round(v))}
            />
            <CurveSlider
              label="拖拽起手握手延时"
              hint="跳转锚点后等待 Resolve 响应"
              value={curve.handshakeDelayMs}
              min={0}
              max={60}
              step={1}
              display={`${curve.handshakeDelayMs} ms`}
              onChange={(v) => updateCurveField("handshakeDelayMs", Math.round(v))}
            />
          </div>
        )}

        {/* Save / Revert / Reset Default Footer */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] px-4 py-3"
        >
          <div className="flex items-center gap-2">
            {confirmReset ? (
              <>
                <span
                  style={{ color: "var(--m3-danger-text)" }}
                  className="text-[11.5px] font-semibold"
                >
                  恢复默认将重置全部曲线与锚点，确定？
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmReset()}
                  style={{
                    backgroundColor: "var(--m3-danger-text)",
                    color: "#FFFFFF",
                  }}
                  className="m3-morph-pill px-3 py-1 text-[11px] font-semibold"
                >
                  确认恢复
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  style={{
                    backgroundColor: "var(--m3-surface-card)",
                    color: "var(--m3-text-muted)",
                  }}
                  className="m3-morph-pill px-2.5 py-1 text-[11px]"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmReset(true)}
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold hover:opacity-85"
              >
                <IconRotateCcw className="h-3.5 w-3.5" />
                <span>恢复出厂预设</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRevert}
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
              >
                撤销修改
              </button>
            )}
            <motion.button
              type="button"
              disabled={!isDirty || saving}
              whileHover={isDirty ? { scale: 1.02 } : undefined}
              whileTap={isDirty ? { scale: 0.96 } : undefined}
              transition={SPRING_SNAPPY}
              onClick={() => void handleSave()}
              style={
                isDirty
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-elevated)",
                      color: "var(--m3-text-subtle)",
                    }
              }
              className="m3-morph-pill flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold"
            >
              <IconCheck className="h-3.5 w-3.5" />
              <span>{saving ? "保存中..." : "应用并保存"}</span>
            </motion.button>
          </div>
        </div>
      </motion.section>

      {/* Right: Live 30Hz Telemetry Dashboard */}
      <motion.section
        custom={1}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[15.5px] font-bold">实时 30Hz 摇杆与扳机遥测</h3>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-0.5 text-[11.5px]"
            >
              打开本页自动启流，切换页面自动停流零开销
            </p>
          </div>
          <span
            style={{
              backgroundColor: "var(--m3-ok-bg)",
              color: "var(--m3-ok-text)",
            }}
            className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold"
          >
            <span
              style={{ backgroundColor: "var(--m3-ok-dot)" }}
              className="h-1.5 w-1.5 rounded-full"
            />
            {telemetry ? "30Hz 活跃" : "等待帧"}
          </span>
        </div>

        {/* Dual Stick Vector Pads */}
        <div className="grid grid-cols-2 gap-3">
          <StickVectorPad
            title="左摇杆 LS"
            x={telemetry?.rawLx ?? 0}
            y={telemetry?.rawLy ?? 0}
            deadzone={draft?.leftStickCurve.deadzone ?? 0.12}
            accent="#2563EB"
          />
          <StickVectorPad
            title="右摇杆 RS"
            x={telemetry?.rawRx ?? 0}
            y={telemetry?.rawRy ?? 0}
            deadzone={draft?.rightStickCurve.deadzone ?? 0.12}
            accent="#0EA5E9"
          />
        </div>

        {/* Live Trigger Bars */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="flex flex-col gap-2.5 rounded-[22px] p-4"
        >
          <div
            style={{ color: "var(--m3-text-subtle)" }}
            className="text-[11px] font-semibold"
          >
            左右模拟扳机（亮度环联动）
          </div>
          <TriggerBar
            label="LT 左扳机"
            value={telemetry?.rawLt ?? 0}
            deadzone={draft?.triggerCurve.deadzone ?? 0.12}
          />
          <TriggerBar
            label="RT 右扳机"
            value={telemetry?.rawRt ?? 0}
            deadzone={draft?.triggerCurve.deadzone ?? 0.12}
          />
        </div>

        {/* Numeric Telemetry Readouts */}
        <div className="grid grid-cols-2 gap-2.5">
          <ParamCard
            label="左摇杆 Raw (LX, LY)"
            value={
              telemetry
                ? `${telemetry.rawLx.toFixed(2)}, ${telemetry.rawLy.toFixed(2)}`
                : "0.00, 0.00"
            }
          />
          <ParamCard
            label="映射输出 (dX, dY)"
            value={
              telemetry
                ? `${telemetry.outDx.toFixed(1)}, ${telemetry.outDy.toFixed(1)}`
                : "0.0, 0.0"
            }
          />
          <ParamCard
            label="右摇杆 Raw (RX, RY)"
            value={
              telemetry
                ? `${telemetry.rawRx.toFixed(2)}, ${telemetry.rawRy.toFixed(2)}`
                : "0.00, 0.00"
            }
          />
          <ParamCard
            label="实时输出速率"
            value={
              telemetry
                ? `${Math.hypot(telemetry.outDx, telemetry.outDy).toFixed(1)} px/帧`
                : "0.0 px/帧"
            }
          />
        </div>
      </motion.section>

      {/* Bottom full-width Bento card: XInput Haptics & Multi-Monitor HUD Dock */}
      <motion.section
        custom={2}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 grid grid-cols-12 gap-5 p-6"
      >
        {/* Left: XInput Blind-Control Haptics */}
        <div className="col-span-12 flex flex-col gap-3.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[15.5px] font-bold">XInput 盲操微震反馈</h3>
                <span
                  style={{
                    backgroundColor: haptics.enabled
                      ? "var(--m3-tertiary-container)"
                      : "var(--m3-surface-recessed)",
                    color: haptics.enabled
                      ? "var(--m3-on-tertiary-container)"
                      : "var(--m3-text-subtle)",
                  }}
                  className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                >
                  {haptics.enabled ? `强度 ${Math.round(haptics.intensity * 100)}%` : "已关闭"}
                </span>
              </div>
              <p
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[11.5px]"
              >
                通过精英二代手柄马达提供轻脆盲操反馈，切色轮、切层与安全拦截无需低头看屏
              </p>
            </div>

            <button
              type="button"
              onClick={() => updateHaptics({ enabled: !haptics.enabled })}
              style={
                haptics.enabled
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-elevated)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold"
            >
              {haptics.enabled ? "已开启" : "已关闭"}
            </button>
          </div>

          <div
            className={`flex flex-col gap-3 transition-opacity ${
              haptics.enabled ? "opacity-100" : "pointer-events-none opacity-45"
            }`}
          >
            <CurveSlider
              label="震动反馈强度"
              hint="建议 25% ~ 45%，兼顾轻脆手感与长时间调色舒适度"
              value={haptics.intensity}
              min={0}
              max={1}
              step={0.05}
              display={`${Math.round(haptics.intensity * 100)}%`}
              onChange={(v) => updateHaptics({ intensity: Number(v.toFixed(2)) })}
            />

            <div className="flex flex-wrap items-center gap-2">
              <HapticToggleChip
                active={haptics.onSlotSwitch}
                label="切色轮 / 槽位微震"
                hint="回到首槽位双脉冲"
                onClick={() =>
                  updateHaptics({ onSlotSwitch: !haptics.onSlotSwitch })
                }
              />
              <HapticToggleChip
                active={haptics.onLayerSwitch}
                label="按住层 / 光标切换"
                hint="LS 精调与模式切换"
                onClick={() =>
                  updateHaptics({ onLayerSwitch: !haptics.onLayerSwitch })
                }
              />
              <HapticToggleChip
                active={haptics.onSafetyAlert}
                label="安全与未标定提醒"
                hint="看门狗 / UIPI / 未标定拦截"
                onClick={() =>
                  updateHaptics({ onSafetyAlert: !haptics.onSafetyAlert })
                }
              />
            </div>
          </div>
        </div>

        {/* Right: Multi-Monitor HUD Dock Position */}
        <div className="col-span-12 flex flex-col justify-between gap-3.5 lg:col-span-5">
          <div>
            <h3 className="text-[15.5px] font-bold">HUD 停靠位置（多屏自动跟随）</h3>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-0.5 text-[11.5px]"
            >
              自动跟随 Resolve 所在显示器工作区居中停靠，标定模式始终强制显示
            </p>
          </div>

          {/* Mini Monitor Preview */}
          <div className="relative flex h-[86px] w-full items-center justify-center rounded-[20px] bg-[#15171C] px-4">
            <span className="text-[10.5px] font-medium text-[#6F7684]">
              DaVinci Resolve 显示器视口
            </span>
            {hudPosition !== "hidden" ? (
              <motion.div
                layout
                transition={SPRING_SNAPPY}
                className={`absolute left-1/2 flex h-5 w-[132px] -translate-x-1/2 items-center justify-center rounded-full bg-[#2563EB]/90 text-[9.5px] font-semibold text-white shadow-[0_4px_14px_rgba(37,99,235,0.45)] ${
                  hudPosition === "top" ? "top-2.5" : "bottom-2.5"
                }`}
              >
                HUD 悬浮胶囊
              </motion.div>
            ) : (
              <span className="absolute bottom-2.5 rounded-full bg-[#282A2E] px-2.5 py-0.5 text-[9.5px] text-[#A1A7B3]">
                日常隐藏 · 标定时自动弹出
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1">
            {HUD_POSITION_OPTIONS.map((opt) => {
              const active = hudPosition === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-active={active ? "true" : "false"}
                  title={opt.desc}
                  onClick={() => updateHudPosition(opt.id)}
                  style={{
                    backgroundColor: active
                      ? "var(--m3-primary)"
                      : "var(--m3-surface-recessed)",
                    color: active ? "var(--m3-on-primary)" : "var(--m3-text-muted)",
                  }}
                  className="m3-seg-btn py-2 text-[11.5px] font-semibold"
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Full-width divider row: Screen-Edge Re-center Drag */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="col-span-12 flex flex-wrap items-center justify-between gap-4 rounded-[22px] p-4"
        >
          <div className="min-w-[240px] flex-1">
            <div className="flex items-center gap-2">
              <h4 className="text-[14px] font-bold">
                屏幕边缘分段重抓（Re-center Drag）
              </h4>
              <span
                style={{
                  backgroundColor: recenterDrag.enabled
                    ? "var(--m3-ok-bg)"
                    : "var(--m3-surface-card)",
                  color: recenterDrag.enabled
                    ? "var(--m3-ok-text)"
                    : "var(--m3-text-subtle)",
                }}
                className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
              >
                {recenterDrag.enabled ? `边界 ${recenterDrag.edgeMarginPx} px` : "已关闭"}
              </span>
            </div>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-0.5 text-[11.5px]"
            >
              拖拽色轮或滑块触达屏幕/窗口边界时自动松手回锚点续拖，突破单次行程上限
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className={`w-[210px] transition-opacity ${
                recenterDrag.enabled ? "opacity-100" : "pointer-events-none opacity-45"
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span style={{ color: "var(--m3-text-muted)" }}>触发边距</span>
                <span
                  style={{ color: "var(--m3-primary)" }}
                  className="font-mono font-bold"
                >
                  {recenterDrag.edgeMarginPx} px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={120}
                step={2}
                value={recenterDrag.edgeMarginPx}
                onChange={(e) =>
                  updateRecenterDrag({ edgeMarginPx: Math.round(Number(e.target.value)) })
                }
                style={{
                  background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${((recenterDrag.edgeMarginPx - 8) / 112) * 100}%, var(--m3-track) ${((recenterDrag.edgeMarginPx - 8) / 112) * 100}%, var(--m3-track) 100%)`,
                }}
                className="m3-slider mt-1.5"
              />
            </div>

            <button
              type="button"
              onClick={() => updateRecenterDrag({ enabled: !recenterDrag.enabled })}
              style={
                recenterDrag.enabled
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold"
            >
              {recenterDrag.enabled ? "已开启" : "已关闭"}
            </button>
          </div>
        </div>
      </motion.section>

      {/* Bottom Row: Startup Preferences & Diagnostics */}
      <motion.section
        custom={3}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-6"
      >
        <div>
          <h3 className="text-[15px] font-bold">启动与常驻偏好</h3>
          <p
            style={{ color: "var(--m3-text-subtle)" }}
            className="mt-0.5 text-[11.5px]"
          >
            默认均关闭；修改后点击上方「应用并保存」生效
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex items-center justify-between gap-3 rounded-[18px] px-4 py-3"
          >
            <div>
              <div className="text-[12.5px] font-semibold">随 Windows 启动</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px]"
              >
                登录系统时自动在后台拉起 XD Resolve
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                updateStartup({ launchOnBoot: !startup.launchOnBoot })
              }
              style={
                startup.launchOnBoot
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill shrink-0 px-3.5 py-1.5 text-[11.5px] font-semibold"
            >
              {startup.launchOnBoot ? "已开启" : "已关闭"}
            </button>
          </div>

          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex items-center justify-between gap-3 rounded-[18px] px-4 py-3"
          >
            <div>
              <div className="text-[12.5px] font-semibold">启动时最小化到托盘</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px]"
              >
                启动后静默驻留系统托盘，不自动弹出主配置台
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                updateStartup({
                  startMinimizedToTray: !startup.startMinimizedToTray,
                })
              }
              style={
                startup.startMinimizedToTray
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill shrink-0 px-3.5 py-1.5 text-[11.5px] font-semibold"
            >
              {startup.startMinimizedToTray ? "已开启" : "已关闭"}
            </button>
          </div>
        </div>
      </motion.section>

      <motion.section
        custom={4}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-6"
      >
        <div>
          <h3 className="text-[15px] font-bold">日志与一键诊断</h3>
          <p
            style={{ color: "var(--m3-text-subtle)" }}
            className="mt-0.5 text-[11.5px]"
          >
            遇到问题提 GitHub Issue 时，可一键复制脱敏环境报告与最近滚动日志
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <motion.button
              type="button"
              disabled={diagBusy}
              whileTap={{ scale: 0.96 }}
              transition={SPRING_SNAPPY}
              onClick={() => void handleCopyDiagnostics()}
              style={{
                backgroundColor: "var(--m3-primary-container)",
                color: "var(--m3-on-primary-container)",
              }}
              className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold disabled:opacity-55"
            >
              <IconCopy className="h-3.5 w-3.5" />
              <span>{diagBusy ? "正在收集..." : "一键复制诊断报告"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_SNAPPY}
              onClick={() => void handleOpenLogsDir()}
              style={{
                backgroundColor: "var(--m3-surface-recessed)",
                color: "var(--m3-text)",
              }}
              className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold"
            >
              <IconExternalLink className="h-3.5 w-3.5" />
              <span>打开日志目录</span>
            </motion.button>
          </div>

          {diagFeedback && (
            <div
              style={{
                backgroundColor:
                  diagFeedback.tone === "ok"
                    ? "var(--m3-ok-bg)"
                    : "var(--m3-warn-bg)",
                color:
                  diagFeedback.tone === "ok"
                    ? "var(--m3-ok-text)"
                    : "var(--m3-warn-text)",
              }}
              className="rounded-[14px] px-3.5 py-2 text-[11.5px] font-medium"
            >
              {diagFeedback.text}
            </div>
          )}
        </div>
      </motion.section>
    </div>
  );
}

function HapticToggleChip({
  active,
  label,
  hint,
  onClick,
}: {
  active: boolean;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={hint}
      onClick={onClick}
      style={
        active
          ? {
              backgroundColor: "var(--m3-secondary-container)",
              color: "var(--m3-on-secondary-container)",
            }
          : {
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text-subtle)",
            }
      }
      className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold"
    >
      <span
        style={{
          backgroundColor: active ? "var(--m3-primary)" : "var(--m3-text-subtle)",
        }}
        className="h-1.5 w-1.5 rounded-full"
      />
      <span>{label}</span>
    </button>
  );
}

interface CurveSliderProps {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

function CurveSlider({
  label,
  hint,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: CurveSliderProps) {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="rounded-[20px] px-4 py-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold">{label}</span>
        <span
          style={{ color: "var(--m3-primary)" }}
          className="font-mono text-[13px] font-bold"
        >
          {display}
        </span>
      </div>
      <div
        style={{ color: "var(--m3-text-subtle)" }}
        className="mt-0.5 text-[10.5px]"
      >
        {hint}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${pct}%, var(--m3-track) ${pct}%, var(--m3-track) 100%)`,
        }}
        className="m3-slider mt-3"
      />
    </div>
  );
}

function StickVectorPad({
  title,
  x,
  y,
  deadzone,
  accent,
}: {
  title: string;
  x: number;
  y: number;
  deadzone: number;
  accent: string;
}) {
  const dotX = 60 + Math.max(-1, Math.min(1, x)) * 44;
  const dotY = 60 - Math.max(-1, Math.min(1, y)) * 44;
  const mag = Math.min(1, Math.hypot(x, y));

  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="flex flex-col items-center rounded-[22px] p-3.5"
    >
      <div className="mb-1.5 flex w-full items-center justify-between text-[11px]">
        <span
          style={{ color: "var(--m3-text-muted)" }}
          className="font-semibold"
        >
          {title}
        </span>
        <span
          style={{ color: "var(--m3-text-subtle)" }}
          className="font-mono text-[10.5px]"
        >
          {Math.round(mag * 100)}%
        </span>
      </div>
      <svg width="120" height="120" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="48" fill="var(--m3-pad-bg)" />
        <circle
          cx="60"
          cy="60"
          r={Math.max(4, deadzone * 48)}
          fill="rgba(37,99,235,0.14)"
        />
        <line x1="12" y1="60" x2="108" y2="60" stroke="var(--m3-grid-line)" strokeWidth="1" />
        <line x1="60" y1="12" x2="60" y2="108" stroke="var(--m3-grid-line)" strokeWidth="1" />
        <line
          x1="60"
          y1="60"
          x2={dotX}
          y2={dotY}
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx={dotX} cy={dotY} r="5.5" fill={accent} />
        <circle cx={dotX} cy={dotY} r="2.2" fill="#FFFFFF" />
      </svg>
    </div>
  );
}

function TriggerBar({
  label,
  value,
  deadzone,
}: {
  label: string;
  value: number;
  deadzone: number;
}) {
  const pct = Math.min(100, Math.max(0, Math.round(value * 100)));
  const active = value > deadzone;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold">{label}</span>
        <span
          style={{ color: "var(--m3-text-muted)" }}
          className="font-mono"
        >
          {pct}%
        </span>
      </div>
      <div
        style={{ backgroundColor: "var(--m3-track)" }}
        className="relative h-2.5 overflow-hidden rounded-full"
      >
        <div
          style={{ width: `${Math.min(100, deadzone * 100)}%` }}
          className="absolute inset-y-0 left-0 bg-black/8 dark:bg-white/10"
        />
        <div
          style={{
            width: `${pct}%`,
            backgroundColor: active ? "var(--m3-primary)" : "var(--m3-text-subtle)",
          }}
          className="relative h-full rounded-full transition-[width] duration-75"
        />
      </div>
    </div>
  );
}

function ParamCard({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="rounded-[18px] px-3.5 py-2.5"
    >
      <div
        style={{ color: "var(--m3-text-subtle)" }}
        className="text-[10.5px] font-medium"
      >
        {label}
      </div>
      <div className="mt-0.5 font-mono text-[13px] font-bold">{value}</div>
    </div>
  );
}
