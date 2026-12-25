import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  isMockMode,
  type AppProfile,
  type TelemetryFrame,
} from "../../../../ipc";
import { SPRING_SNAPPY } from "../../../../styles";
import { IconFlip, IconHelpCircle } from "../../../../components/Icons";
import type { DiscoveredHoldLayer } from "./bindingUtils";
import {
  clampSignedUnit,
  clampUnit,
  normalizePressedButtons,
  PADDLE_META,
  resolveLayerContext,
  summarizeLayerKeyTrigger,
  summarizeStickPushRole,
  summarizeTriggerAnalogRole,
  type CompactTriggerSummary,
  type LayerTab,
} from "./controllerDiagramUtils";
import type { ControllerSide } from "./controllerStageConfig";
import { EliteControllerStage } from "./EliteControllerStage";

interface ControllerDiagramPanelProps {
  draft: AppProfile | null;
  effectiveLayer: LayerTab;
  holdLayers: DiscoveredHoldLayer[];
  telemetry: TelemetryFrame | null;
  controllerConnected: boolean;
  followHoldLayer: boolean;
  isAutoFollowing: boolean;
  onToggleFollowHoldLayer: () => void;
  onEditKey: (
    buttonKey: string,
    targetLayer: LayerTab,
    options?: { cursorOnly?: boolean }
  ) => void;
}

interface LeaderSegment {
  id: string;
  path: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const FRONT_LEADER_IDS = [
  "LT",
  "LB",
  "LS",
  "DPAD",
  "VIEW",
  "MENU",
  "RT",
  "RB",
  "ABXY",
  "RS",
] as const;

const BACK_LEADER_IDS = [
  "BACK_RB",
  "BACK_RT",
  "P1",
  "P2",
  "BACK_LB",
  "BACK_LT",
  "P3",
  "P4",
] as const;

const FACE_KEYS = ["Y", "B", "X", "A"] as const;
const DPAD_KEYS = [
  { key: "DPAD_UP", symbol: "↑" },
  { key: "DPAD_DOWN", symbol: "↓" },
  { key: "DPAD_LEFT", symbol: "←" },
  { key: "DPAD_RIGHT", symbol: "→" },
] as const;

/**
 * Formats a key summary into clean, boxless editorial prose (no noisy badge salad).
 */
function formatCleanSummary(summary: CompactTriggerSummary): {
  primary: string;
  secondary?: string;
  muted: boolean;
  accentLayer: boolean;
} {
  if (summary.state === "unbound") {
    return { primary: "未绑定", muted: true, accentLayer: false };
  }
  if (summary.state === "locked") {
    return { primary: "锁定防误触", muted: true, accentLayer: false };
  }
  if (summary.state === "host_hold") {
    return {
      primary: summary.lines[0]?.text ?? "维持本层",
      muted: false,
      accentLayer: true,
    };
  }
  if (summary.state === "inherited") {
    const raw = summary.lines[0]?.text ?? "";
    return {
      primary: raw,
      secondary: "继承默认层",
      muted: true,
      accentLayer: false,
    };
  }

  const formatted = summary.lines.map((line) => {
    if (!line.tag || line.tag === "瞬时" || line.tag === "按住层") {
      return line.text;
    }
    return `${line.tag} ${line.text}`;
  });

  return {
    primary: formatted[0] ?? "未绑定",
    secondary: formatted.length > 1 ? formatted.slice(1).join(" · ") : undefined,
    muted: false,
    accentLayer: summary.state === "hold_layer",
  };
}

function buildHairlinePath(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (id === "VIEW" || id === "MENU") {
    const drop = Math.max(10, Math.min(24, dy * 0.45));
    return `M${x1} ${y1} V${y1 + drop} L${x2} ${y2}`;
  }
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const dir = Math.sign(dx);
  if (absDy < 3) {
    return `M${x1} ${y1} H${x2}`;
  }
  const bevel = Math.min(absDy, Math.max(12, absDx * 0.45));
  const kneeX = x1 + dir * Math.max(12, (absDx - bevel) * 0.55);
  return `M${x1} ${y1} H${kneeX} L${kneeX + dir * bevel} ${y2} H${x2}`;
}

export function ControllerDiagramPanel({
  draft,
  effectiveLayer,
  holdLayers,
  telemetry,
  controllerConnected,
  followHoldLayer,
  isAutoFollowing,
  onToggleFollowHoldLayer,
  onEditKey,
}: ControllerDiagramPanelProps) {
  const [side, setSide] = useState<ControllerSide>("front");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [leaders, setLeaders] = useState<LeaderSegment[]>([]);
  const [stageWide, setStageWide] = useState(true);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const helpRef = useRef<HTMLDivElement | null>(null);
  const prevSideRef = useRef<ControllerSide>(side);
  const flippingRef = useRef(false);
  const mockMode = isMockMode();

  const pressed = useMemo(() => normalizePressedButtons(telemetry), [telemetry]);

  const rawLx = clampSignedUnit(telemetry?.rawLx);
  const rawLy = clampSignedUnit(telemetry?.rawLy);
  const rawRx = clampSignedUnit(telemetry?.rawRx);
  const rawRy = clampSignedUnit(telemetry?.rawRy);
  const rawLt = clampUnit(telemetry?.rawLt);
  const rawRt = clampUnit(telemetry?.rawRt);

  const leftDeadzone = draft?.leftStickCurve.deadzone ?? 0.12;
  const rightDeadzone = draft?.rightStickCurve.deadzone ?? 0.12;
  const triggerDeadzone = draft?.triggerCurve.deadzone ?? 0.12;

  const layerCtx = useMemo(
    () => resolveLayerContext(draft, effectiveLayer, holdLayers),
    [draft, effectiveLayer, holdLayers]
  );

  // Close help popover on outside click / Escape
  useEffect(() => {
    if (!helpOpen) return;
    const onDown = (e: MouseEvent) => {
      if (helpRef.current && !helpRef.current.contains(e.target as Node)) {
        setHelpOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHelpOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [helpOpen]);

  // Measure whisper-thin hairline endpoints cleanly from DOM anchors
  const recomputeLeaders = useCallback(() => {
    const container = stageRef.current;
    if (!container) return;
    const wide = container.clientWidth >= 680;
    setStageWide(wide);
    if (!wide) {
      setLeaders([]);
      return;
    }
    if (flippingRef.current) {
      return;
    }
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const sx = container.clientWidth / rect.width;
    const sy = container.clientHeight / rect.height;

    const ids = side === "front" ? FRONT_LEADER_IDS : BACK_LEADER_IDS;
    const next: LeaderSegment[] = [];
    for (const id of ids) {
      const labelEl = container.querySelector<HTMLElement>(
        `[data-callout-anchor="${id}"]`
      );
      const ctrlEl = container.querySelector<SVGGraphicsElement>(
        `[data-ctrl-anchor="${id}"]`
      );
      if (!labelEl || !ctrlEl) continue;
      const lr = labelEl.getBoundingClientRect();
      const cr = ctrlEl.getBoundingClientRect();
      const x1 = (lr.left + lr.width / 2 - rect.left) * sx;
      const y1 = (lr.top + lr.height / 2 - rect.top) * sy;
      const x2 = (cr.left + cr.width / 2 - rect.left) * sx;
      const y2 = (cr.top + cr.height / 2 - rect.top) * sy;
      next.push({
        id,
        x1,
        y1,
        x2,
        y2,
        path: buildHairlinePath(id, x1, y1, x2, y2),
      });
    }
    setLeaders(next);
  }, [side]);

  const handleFlipComplete = useCallback(() => {
    flippingRef.current = false;
    recomputeLeaders();
  }, [recomputeLeaders]);

  useLayoutEffect(() => {
    const sideChanged = prevSideRef.current !== side;
    if (sideChanged) {
      prevSideRef.current = side;
      flippingRef.current = true;
      setLeaders([]);
      const fallbackTimer = window.setTimeout(() => {
        flippingRef.current = false;
        recomputeLeaders();
      }, 420);
      const settleTimer = window.setTimeout(() => {
        flippingRef.current = false;
        recomputeLeaders();
      }, 760);
      return () => {
        window.clearTimeout(fallbackTimer);
        window.clearTimeout(settleTimer);
      };
    }
    recomputeLeaders();
    const raf = window.requestAnimationFrame(recomputeLeaders);
    const timer = window.setTimeout(recomputeLeaders, 260);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [side, stageWide, effectiveLayer, draft, recomputeLeaders]);

  useEffect(() => {
    const container = stageRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => recomputeLeaders());
    ro.observe(container);
    return () => ro.disconnect();
  }, [recomputeLeaders]);

  const handleEdit = useCallback(
    (key: string) => {
      setHoveredKey(null);
      onEditKey(key, effectiveLayer);
    },
    [onEditKey, effectiveLayer]
  );

  const handleEditCursor = useCallback(
    (key: string) => {
      setHoveredKey(null);
      onEditKey(key, effectiveLayer, { cursorOnly: true });
    },
    [onEditKey, effectiveLayer]
  );

  const isHoldLayerView = effectiveLayer.startsWith("layer:");

  const handleSwitchSide = useCallback(
    (nextSide: ControllerSide) => {
      if (nextSide === side) return;
      setHoveredKey(null);
      flippingRef.current = true;
      setLeaders([]);
      setSide(nextSide);
    },
    [side]
  );

  // Active states
  const ltActive = pressed.has("LT") || rawLt >= triggerDeadzone;
  const rtActive = pressed.has("RT") || rawRt >= triggerDeadzone;
  const lbActive = pressed.has("LB");
  const rbActive = pressed.has("RB");
  const lsActive = pressed.has("LS");
  const rsActive = pressed.has("RS");
  const viewActive = pressed.has("VIEW");
  const menuActive = pressed.has("MENU");
  const leftStickMoved = Math.hypot(rawLx, rawLy) > leftDeadzone;
  const rightStickMoved = Math.hypot(rawRx, rawRy) > rightDeadzone;
  const anyDpadPressed = DPAD_KEYS.some((d) => pressed.has(d.key));
  const anyFacePressed = FACE_KEYS.some((k) => pressed.has(k));
  const activeButtonList = useMemo(() => Array.from(pressed), [pressed]);

  const isGroupFocused = (id: string): boolean => {
    if (hoveredKey) {
      if (id === "DPAD" && hoveredKey.startsWith("DPAD_")) return true;
      if (id === "ABXY" && (FACE_KEYS as readonly string[]).includes(hoveredKey)) return true;
      if (id === "P1" || id === "BACK_RB") return hoveredKey === "RB";
      if (id === "P2") return hoveredKey === "RS";
      if (id === "P3" || id === "BACK_LB") return hoveredKey === "LB";
      if (id === "P4") return hoveredKey === "LS";
      if (id === "BACK_RT") return hoveredKey === "RT";
      if (id === "BACK_LT") return hoveredKey === "LT";
      if (id === hoveredKey) return true;
    }
    switch (id) {
      case "LT":
      case "BACK_LT":
        return ltActive;
      case "RT":
      case "BACK_RT":
        return rtActive;
      case "LB":
      case "BACK_LB":
      case "P3":
        return lbActive;
      case "RB":
      case "BACK_RB":
      case "P1":
        return rbActive;
      case "LS":
        return lsActive || leftStickMoved;
      case "P4":
        return lsActive;
      case "RS":
        return rsActive || rightStickMoved;
      case "P2":
        return rsActive;
      case "DPAD":
        return anyDpadPressed;
      case "ABXY":
        return anyFacePressed;
      case "VIEW":
        return viewActive;
      case "MENU":
        return menuActive;
      default:
        return false;
    }
  };

  // Spotlight depth: only dim when a visible group on the current side is active or hovered
  const visibleGroupIds = side === "front" ? FRONT_LEADER_IDS : BACK_LEADER_IDS;
  const hasSpotlight = visibleGroupIds.some((id) => isGroupFocused(id));

  // Summaries
  const ltSummary = summarizeLayerKeyTrigger("LT", layerCtx);
  const rtSummary = summarizeLayerKeyTrigger("RT", layerCtx);
  const lbSummary = summarizeLayerKeyTrigger("LB", layerCtx);
  const rbSummary = summarizeLayerKeyTrigger("RB", layerCtx);
  const lsSummary = summarizeLayerKeyTrigger("LS", layerCtx);
  const rsSummary = summarizeLayerKeyTrigger("RS", layerCtx);
  const viewSummary = summarizeLayerKeyTrigger("VIEW", layerCtx);
  const menuSummary = summarizeLayerKeyTrigger("MENU", layerCtx);

  const ltInfo = formatCleanSummary(ltSummary);
  const rtInfo = formatCleanSummary(rtSummary);
  const lbInfo = formatCleanSummary(lbSummary);
  const rbInfo = formatCleanSummary(rbSummary);
  const lsInfo = formatCleanSummary(lsSummary);
  const rsInfo = formatCleanSummary(rsSummary);
  const viewInfo = formatCleanSummary(viewSummary);
  const menuInfo = formatCleanSummary(menuSummary);

  const isTertiaryAccent = (id: string): boolean => {
    if (id === "P1" || id === "P2" || id === "P3" || id === "P4") return true;
    if ((id === "LB" || id === "BACK_LB") && (lbActive || lbInfo.accentLayer)) return true;
    if ((id === "RB" || id === "BACK_RB") && (rbActive || rbInfo.accentLayer)) return true;
    if (id === "LS" && (lsActive || lsInfo.accentLayer)) return true;
    if (id === "RS" && (rsActive || rsInfo.accentLayer)) return true;
    if ((id === "LT" || id === "BACK_LT") && ltInfo.accentLayer) return true;
    if ((id === "RT" || id === "BACK_RT") && rtInfo.accentLayer) return true;
    if (id === "VIEW" && viewInfo.accentLayer) return true;
    if (id === "MENU" && menuInfo.accentLayer) return true;
    return false;
  };

  const leftStickPush = summarizeStickPushRole(draft, "left", layerCtx);
  const rightStickPush = summarizeStickPushRole(draft, "right", layerCtx);
  const triggerAnalogRole = summarizeTriggerAnalogRole(layerCtx);

  const calloutOpacity = (focused: boolean) =>
    !hasSpotlight || focused ? 1 : 0.34;

  const renderSingleCallout = (opts: {
    anchorId: string;
    buttonKey: string;
    align: "left" | "right";
    keyLabel: string;
    subTag?: string;
    primaryText: string;
    secondaryText?: string;
    muted?: boolean;
    tertiary?: boolean;
    analogValue?: number;
  }) => {
    const focused = isGroupFocused(opts.anchorId);
    const activeAccent = opts.tertiary ? "var(--m3-tertiary)" : "var(--m3-primary)";
    const isRightAligned = opts.align === "right";
    const hasCursorOverride =
      isHoldLayerView && Boolean(layerCtx.cursorSubTriggers[opts.buttonKey]);
    const analogVisible = opts.analogValue !== undefined && opts.analogValue > 0.01;
    const analogPct =
      opts.analogValue !== undefined ? Math.round(opts.analogValue * 100) : 0;

    return (
      <div
        style={{
          opacity: calloutOpacity(focused),
          transform: focused
            ? `translateX(${isRightAligned ? "3px" : "-3px"})`
            : "translateX(0px)",
        }}
        className={`relative flex w-full flex-col gap-0.5 py-1 transition-all duration-200 ${
          isRightAligned ? "items-end text-right" : "items-start text-left"
        }`}
      >
        <span
          data-callout-anchor={opts.anchorId}
          className={`pointer-events-none absolute top-[18px] h-1.5 w-1.5 ${
            isRightAligned ? "-right-3" : "-left-3"
          }`}
        />

        <button
          type="button"
          onMouseEnter={() => setHoveredKey(opts.buttonKey)}
          onMouseLeave={() => setHoveredKey(null)}
          onClick={() => handleEdit(opts.buttonKey)}
          className={`group flex w-full cursor-pointer flex-col gap-0.5 outline-none ${
            isRightAligned ? "items-end text-right" : "items-start text-left"
          }`}
        >
          {/* Key title line */}
          <div
            className={`flex items-baseline gap-2 ${
              isRightAligned ? "flex-row-reverse" : "flex-row"
            }`}
          >
            <span
              style={{
                color: focused ? activeAccent : "var(--m3-text-subtle)",
              }}
              className="text-[11px] font-semibold tracking-wide transition-colors"
            >
              {opts.keyLabel}
            </span>
            {opts.subTag && (
              <span
                style={{
                  color: focused ? "var(--m3-tertiary)" : "var(--m3-text-subtle)",
                  opacity: focused ? 0.95 : 0.65,
                }}
                className="text-[10.5px] font-medium"
              >
                {opts.subTag}
              </span>
            )}
            {opts.analogValue !== undefined && opts.analogValue > 0.02 && (
              <span
                style={{ color: activeAccent }}
                className="text-[10.5px] font-semibold tabular-nums"
              >
                {analogPct}%
              </span>
            )}
          </div>

          {/* Primary Action — bold, clear, zero box */}
          <div
            style={{
              color: focused
                ? "var(--m3-text)"
                : opts.muted
                  ? "var(--m3-text-subtle)"
                  : "var(--m3-text)",
            }}
            className={`max-w-full truncate text-[13.5px] leading-snug transition-colors ${
              opts.muted ? "font-medium opacity-75" : "font-bold"
            }`}
            title={opts.primaryText}
          >
            {opts.primaryText}
          </div>

          {/* Optional concise secondary detail */}
          {opts.secondaryText && (
            <div
              style={{ color: "var(--m3-text-muted)" }}
              className="max-w-full truncate text-[11.5px] leading-snug opacity-85"
              title={opts.secondaryText}
            >
              {opts.secondaryText}
            </div>
          )}

          {/* Fixed-height analog trigger track (opacity toggle prevents layout shift) */}
          {opts.analogValue !== undefined && (
            <div
              style={{
                backgroundColor: "var(--m3-track)",
                opacity: analogVisible ? 1 : 0,
              }}
              className="mt-1 h-[2px] w-24 overflow-hidden rounded-full transition-opacity duration-150"
            >
              <div
                style={{
                  width: `${analogPct}%`,
                  backgroundColor: activeAccent,
                }}
                className="h-full rounded-full"
              />
            </div>
          )}
        </button>

        {hasCursorOverride && (
          <button
            type="button"
            onMouseEnter={() => setHoveredKey(opts.buttonKey)}
            onMouseLeave={() => setHoveredKey(null)}
            onClick={() => handleEditCursor(opts.buttonKey)}
            style={{
              backgroundColor: "var(--m3-cyan-bg)",
              color: "var(--m3-cyan-text)",
            }}
            className="mt-0.5 cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-85"
            title={`编辑 ${opts.buttonKey} 在当前修饰层下的光标模式覆写`}
          >
            编辑光标覆写
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="relative flex min-h-[540px] flex-col justify-between py-2">
      {/* Edgeless radial studio atmosphere glow (no card border, blends into canvas) */}
      <div
        aria-hidden="true"
        style={{ background: "var(--m3-boundless-glow)" }}
        className="pointer-events-none absolute -inset-x-6 -inset-y-4"
      />

      {/* ==================== OPEN BOUNDLESS CANVAS ==================== */}
      <div ref={stageRef} className="relative z-10 flex flex-1 flex-col justify-center">
        {/* Whisper-thin Hairline Leaders (desktop wide canvas only) */}
        {stageWide && leaders.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            {leaders.map((seg) => {
              const focused = isGroupFocused(seg.id);
              const tertiary = isTertiaryAccent(seg.id);
              const stroke = focused
                ? tertiary
                  ? "var(--m3-tertiary)"
                  : "var(--m3-primary)"
                : "var(--m3-hairline)";
              return (
                <g
                  key={seg.id}
                  style={{
                    opacity: !hasSpotlight || focused ? 1 : 0.22,
                    transition: "opacity 180ms ease",
                  }}
                >
                  <path
                    d={seg.path}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={focused ? 1.6 : 1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={seg.x2}
                    cy={seg.y2}
                    r={focused ? 3.2 : 2}
                    fill={stroke}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Top Floating Center Pair (VIEW / MENU on Front View only) */}
        {side === "front" && (
          <div className="relative z-20 mb-2 flex items-center justify-center gap-12 sm:gap-20">
            {(
              [
                { id: "VIEW", label: "VIEW", info: viewInfo },
                { id: "MENU", label: "MENU", info: menuInfo },
              ] as const
            ).map(({ id, label, info }) => {
              const focused = isGroupFocused(id);
              const accent = info.accentLayer ? "var(--m3-tertiary)" : "var(--m3-primary)";
              const hasCursorOverride =
                isHoldLayerView && Boolean(layerCtx.cursorSubTriggers[id]);
              const titleText = info.secondary
                ? `${info.primary} · ${info.secondary}`
                : info.primary;
              return (
                <div
                  key={id}
                  style={{ opacity: calloutOpacity(focused) }}
                  className="relative flex max-w-[180px] flex-col items-center gap-0.5 py-1 transition-all duration-200"
                >
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredKey(id)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => handleEdit(id)}
                    title={titleText}
                    className="flex max-w-full cursor-pointer flex-col items-center gap-0.5 outline-none"
                  >
                    <span
                      style={{
                        color: focused ? accent : "var(--m3-text-subtle)",
                      }}
                      className="font-mono text-[10.5px] font-bold tracking-wider uppercase"
                    >
                      {label}
                    </span>
                    <span
                      style={{
                        color: info.muted
                          ? "var(--m3-text-subtle)"
                          : "var(--m3-text)",
                      }}
                      className={`max-w-full truncate text-[13px] ${
                        info.muted ? "font-medium opacity-75" : "font-bold"
                      }`}
                    >
                      {info.primary}
                    </span>
                    {info.secondary && (
                      <span
                        style={{ color: "var(--m3-text-muted)" }}
                        className="max-w-full truncate text-[11px] leading-snug opacity-85"
                      >
                        {info.secondary}
                      </span>
                    )}
                  </button>
                  {hasCursorOverride && (
                    <button
                      type="button"
                      onMouseEnter={() => setHoveredKey(id)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleEditCursor(id)}
                      style={{
                        backgroundColor: "var(--m3-cyan-bg)",
                        color: "var(--m3-cyan-text)",
                      }}
                      className="mt-0.5 cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-semibold hover:opacity-85"
                      title={`编辑 ${id} 在当前修饰层下的光标模式覆写`}
                    >
                      光标覆写
                    </button>
                  )}
                  <span
                    data-callout-anchor={id}
                    className="pointer-events-none absolute -bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2"
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Main 3-Column Boundless Stage */}
        <div
          className={
            stageWide
              ? "relative z-20 grid grid-cols-[minmax(160px,225px)_minmax(310px,1fr)_minmax(160px,225px)] items-center gap-4 px-2"
              : "relative z-20 flex flex-col gap-6"
          }
        >
          {/* ==================== LEFT BOXLESS CALLOUTS ==================== */}
          <div
            className={
              stageWide
                ? "flex flex-col gap-6"
                : "order-2 grid grid-cols-2 gap-4"
            }
          >
            {side === "front" ? (
              <>
                {renderSingleCallout({
                  anchorId: "LT",
                  buttonKey: "LT",
                  align: stageWide ? "right" : "left",
                  keyLabel: "LT",
                  primaryText:
                    ltSummary.state !== "unbound"
                      ? ltInfo.primary
                      : triggerAnalogRole,
                  secondaryText:
                    ltSummary.state !== "unbound"
                      ? [ltInfo.secondary, triggerAnalogRole]
                          .filter(Boolean)
                          .join(" · ")
                      : undefined,
                  muted: ltSummary.state !== "unbound" ? ltInfo.muted : false,
                  tertiary: ltInfo.accentLayer,
                  analogValue: rawLt,
                })}

                {renderSingleCallout({
                  anchorId: "LB",
                  buttonKey: "LB",
                  align: stageWide ? "right" : "left",
                  keyLabel: "LB",
                  subTag: PADDLE_META.LB.paddleCode,
                  primaryText: lbInfo.primary,
                  secondaryText: lbInfo.secondary,
                  muted: lbInfo.muted,
                  tertiary: lbActive || lbInfo.accentLayer,
                })}

                {renderSingleCallout({
                  anchorId: "LS",
                  buttonKey: "LS",
                  align: stageWide ? "right" : "left",
                  keyLabel: "LS",
                  subTag: PADDLE_META.LS.paddleCode,
                  primaryText: leftStickPush,
                  secondaryText: lsInfo.secondary
                    ? `下压 · ${lsInfo.primary} · ${lsInfo.secondary}`
                    : `下压 · ${lsInfo.primary}`,
                  muted: lsInfo.muted && !leftStickPush,
                  tertiary: lsActive || lsInfo.accentLayer,
                })}

                {/* D-Pad 4 clean borderless lines */}
                <div
                  style={{ opacity: calloutOpacity(isGroupFocused("DPAD")) }}
                  className={`relative flex flex-col gap-1 py-1 transition-opacity duration-200 ${
                    stageWide ? "items-end text-right" : "items-start text-left"
                  }`}
                >
                  <span
                    data-callout-anchor="DPAD"
                    className={`pointer-events-none absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 ${
                      stageWide ? "-right-3" : "-left-3"
                    }`}
                  />
                  <span
                    style={{
                      color: isGroupFocused("DPAD")
                        ? "var(--m3-primary)"
                        : "var(--m3-text-subtle)",
                    }}
                    className="mb-0.5 text-[11px] font-semibold tracking-wide"
                  >
                    十字键
                  </span>
                  {DPAD_KEYS.map(({ key, symbol }) => {
                    const info = formatCleanSummary(
                      summarizeLayerKeyTrigger(key, layerCtx)
                    );
                    const rowActive = pressed.has(key) || hoveredKey === key;
                    const text = info.secondary
                      ? `${info.primary} · ${info.secondary}`
                      : info.primary;
                    const hasCursorOverride =
                      isHoldLayerView && Boolean(layerCtx.cursorSubTriggers[key]);
                    return (
                      <div
                        key={key}
                        className={`flex max-w-full items-center gap-1.5 ${
                          stageWide ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        <button
                          type="button"
                          onMouseEnter={() => setHoveredKey(key)}
                          onMouseLeave={() => setHoveredKey(null)}
                          onClick={() => handleEdit(key)}
                          className={`flex min-w-0 cursor-pointer items-center gap-2 py-0.5 transition-all duration-150 outline-none ${
                            stageWide ? "flex-row-reverse" : "flex-row"
                          }`}
                        >
                          <span
                            style={{
                              color: rowActive
                                ? info.accentLayer
                                  ? "var(--m3-tertiary)"
                                  : "var(--m3-primary)"
                                : "var(--m3-text-subtle)",
                            }}
                            className="w-3.5 shrink-0 text-center font-mono text-[12px] font-bold"
                          >
                            {symbol}
                          </span>
                          <span
                            style={{
                              color: rowActive
                                ? info.accentLayer
                                  ? "var(--m3-tertiary)"
                                  : "var(--m3-primary)"
                                : info.muted
                                  ? "var(--m3-text-subtle)"
                                  : "var(--m3-text)",
                            }}
                            className={`truncate text-[12.5px] ${
                              rowActive || !info.muted
                                ? "font-semibold"
                                : "font-medium opacity-70"
                            }`}
                            title={text}
                          >
                            {text}
                          </span>
                        </button>
                        {hasCursorOverride && (
                          <button
                            type="button"
                            onMouseEnter={() => setHoveredKey(key)}
                            onMouseLeave={() => setHoveredKey(null)}
                            onClick={() => handleEditCursor(key)}
                            style={{
                              backgroundColor: "var(--m3-cyan-bg)",
                              color: "var(--m3-cyan-text)",
                            }}
                            className="shrink-0 cursor-pointer rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold hover:opacity-85"
                            title={`编辑 ${key} 在当前修饰层下的光标模式覆写`}
                          >
                            光标
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              /* BACK VIEW LEFT COLUMN: RB / RT / P1 (RB) / P2 (RS) */
              <>
                {renderSingleCallout({
                  anchorId: "BACK_RB",
                  buttonKey: "RB",
                  align: stageWide ? "right" : "left",
                  keyLabel: "RB",
                  primaryText: rbInfo.primary,
                  secondaryText: rbInfo.secondary,
                  muted: rbInfo.muted,
                  tertiary: rbActive || rbInfo.accentLayer,
                })}

                {renderSingleCallout({
                  anchorId: "BACK_RT",
                  buttonKey: "RT",
                  align: stageWide ? "right" : "left",
                  keyLabel: "RT",
                  primaryText:
                    rtSummary.state !== "unbound"
                      ? rtInfo.primary
                      : triggerAnalogRole,
                  secondaryText:
                    rtSummary.state !== "unbound"
                      ? [rtInfo.secondary, triggerAnalogRole]
                          .filter(Boolean)
                          .join(" · ")
                      : undefined,
                  muted: rtSummary.state !== "unbound" ? rtInfo.muted : false,
                  tertiary: rtInfo.accentLayer,
                  analogValue: rawRt,
                })}

                {renderSingleCallout({
                  anchorId: "P1",
                  buttonKey: "RB",
                  align: stageWide ? "right" : "left",
                  keyLabel: "P1 · 右上背键",
                  subTag: "联动 RB",
                  primaryText: rbInfo.primary,
                  secondaryText: rbInfo.secondary,
                  muted: rbInfo.muted,
                  tertiary: true,
                })}

                {renderSingleCallout({
                  anchorId: "P2",
                  buttonKey: "RS",
                  align: stageWide ? "right" : "left",
                  keyLabel: "P2 · 右下背键",
                  subTag: "联动 RS",
                  primaryText: rsInfo.primary,
                  secondaryText: rsInfo.secondary,
                  muted: rsInfo.muted,
                  tertiary: true,
                })}
              </>
            )}
          </div>

          {/* ==================== CENTER SCULPTURAL CONTROLLER ==================== */}
          <div className={stageWide ? "px-1" : "order-1"}>
            <EliteControllerStage
              side={side}
              rawLx={rawLx}
              rawLy={rawLy}
              rawRx={rawRx}
              rawRy={rawRy}
              rawLt={rawLt}
              rawRt={rawRt}
              leftDeadzone={leftDeadzone}
              rightDeadzone={rightDeadzone}
              triggerDeadzone={triggerDeadzone}
              pressed={pressed}
              hoveredKey={hoveredKey}
              controllerConnected={controllerConnected}
              onHoverKey={setHoveredKey}
              onSelectKey={handleEdit}
              onFlipComplete={handleFlipComplete}
            />
          </div>

          {/* ==================== RIGHT BOXLESS CALLOUTS ==================== */}
          <div
            className={
              stageWide
                ? "flex flex-col gap-6"
                : "order-3 grid grid-cols-2 gap-4"
            }
          >
            {side === "front" ? (
              <>
                {renderSingleCallout({
                  anchorId: "RT",
                  buttonKey: "RT",
                  align: "left",
                  keyLabel: "RT",
                  primaryText:
                    rtSummary.state !== "unbound"
                      ? rtInfo.primary
                      : triggerAnalogRole,
                  secondaryText:
                    rtSummary.state !== "unbound"
                      ? [rtInfo.secondary, triggerAnalogRole]
                          .filter(Boolean)
                          .join(" · ")
                      : undefined,
                  muted: rtSummary.state !== "unbound" ? rtInfo.muted : false,
                  tertiary: rtInfo.accentLayer,
                  analogValue: rawRt,
                })}

                {renderSingleCallout({
                  anchorId: "RB",
                  buttonKey: "RB",
                  align: "left",
                  keyLabel: "RB",
                  subTag: PADDLE_META.RB.paddleCode,
                  primaryText: rbInfo.primary,
                  secondaryText: rbInfo.secondary,
                  muted: rbInfo.muted,
                  tertiary: rbActive || rbInfo.accentLayer,
                })}

                {/* ABXY 4 clean borderless lines */}
                <div
                  style={{ opacity: calloutOpacity(isGroupFocused("ABXY")) }}
                  className="relative flex flex-col items-start gap-1 py-1 text-left transition-opacity duration-200"
                >
                  <span
                    data-callout-anchor="ABXY"
                    className="pointer-events-none absolute top-1/2 -left-3 h-1.5 w-1.5 -translate-y-1/2"
                  />
                  <span
                    style={{
                      color: isGroupFocused("ABXY")
                        ? "var(--m3-primary)"
                        : "var(--m3-text-subtle)",
                    }}
                    className="mb-0.5 text-[11px] font-semibold tracking-wide"
                  >
                    功能键
                  </span>
                  {FACE_KEYS.map((key) => {
                    const info = formatCleanSummary(
                      summarizeLayerKeyTrigger(key, layerCtx)
                    );
                    const rowActive = pressed.has(key) || hoveredKey === key;
                    const text = info.secondary
                      ? `${info.primary} · ${info.secondary}`
                      : info.primary;
                    const hasCursorOverride =
                      isHoldLayerView && Boolean(layerCtx.cursorSubTriggers[key]);
                    return (
                      <div
                        key={key}
                        className="flex max-w-full items-center gap-1.5"
                      >
                        <button
                          type="button"
                          onMouseEnter={() => setHoveredKey(key)}
                          onMouseLeave={() => setHoveredKey(null)}
                          onClick={() => handleEdit(key)}
                          className="flex min-w-0 cursor-pointer items-center gap-2 py-0.5 transition-all duration-150 outline-none"
                        >
                          <span
                            style={{
                              color: rowActive
                                ? info.accentLayer
                                  ? "var(--m3-tertiary)"
                                  : "var(--m3-primary)"
                                : "var(--m3-text-subtle)",
                            }}
                            className="w-3.5 shrink-0 text-center font-mono text-[11.5px] font-bold"
                          >
                            {key}
                          </span>
                          <span
                            style={{
                              color: rowActive
                                ? info.accentLayer
                                  ? "var(--m3-tertiary)"
                                  : "var(--m3-primary)"
                                : info.muted
                                  ? "var(--m3-text-subtle)"
                                  : "var(--m3-text)",
                            }}
                            className={`truncate text-[12.5px] ${
                              rowActive || !info.muted
                                ? "font-semibold"
                                : "font-medium opacity-70"
                            }`}
                            title={text}
                          >
                            {text}
                          </span>
                        </button>
                        {hasCursorOverride && (
                          <button
                            type="button"
                            onMouseEnter={() => setHoveredKey(key)}
                            onMouseLeave={() => setHoveredKey(null)}
                            onClick={() => handleEditCursor(key)}
                            style={{
                              backgroundColor: "var(--m3-cyan-bg)",
                              color: "var(--m3-cyan-text)",
                            }}
                            className="shrink-0 cursor-pointer rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold hover:opacity-85"
                            title={`编辑 ${key} 在当前修饰层下的光标模式覆写`}
                          >
                            光标
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {renderSingleCallout({
                  anchorId: "RS",
                  buttonKey: "RS",
                  align: "left",
                  keyLabel: "RS",
                  subTag: PADDLE_META.RS.paddleCode,
                  primaryText: rightStickPush,
                  secondaryText: rsInfo.secondary
                    ? `下压 · ${rsInfo.primary} · ${rsInfo.secondary}`
                    : `下压 · ${rsInfo.primary}`,
                  muted: rsInfo.muted && !rightStickPush,
                  tertiary: rsActive || rsInfo.accentLayer,
                })}
              </>
            ) : (
              /* BACK VIEW RIGHT COLUMN: LB / LT / P3 (LB) / P4 (LS) */
              <>
                {renderSingleCallout({
                  anchorId: "BACK_LB",
                  buttonKey: "LB",
                  align: "left",
                  keyLabel: "LB",
                  primaryText: lbInfo.primary,
                  secondaryText: lbInfo.secondary,
                  muted: lbInfo.muted,
                  tertiary: lbActive || lbInfo.accentLayer,
                })}

                {renderSingleCallout({
                  anchorId: "BACK_LT",
                  buttonKey: "LT",
                  align: "left",
                  keyLabel: "LT",
                  primaryText:
                    ltSummary.state !== "unbound"
                      ? ltInfo.primary
                      : triggerAnalogRole,
                  secondaryText:
                    ltSummary.state !== "unbound"
                      ? [ltInfo.secondary, triggerAnalogRole]
                          .filter(Boolean)
                          .join(" · ")
                      : undefined,
                  muted: ltSummary.state !== "unbound" ? ltInfo.muted : false,
                  tertiary: ltInfo.accentLayer,
                  analogValue: rawLt,
                })}

                {renderSingleCallout({
                  anchorId: "P3",
                  buttonKey: "LB",
                  align: "left",
                  keyLabel: "P3 · 左上背键",
                  subTag: "联动 LB",
                  primaryText: lbInfo.primary,
                  secondaryText: lbInfo.secondary,
                  muted: lbInfo.muted,
                  tertiary: true,
                })}

                {renderSingleCallout({
                  anchorId: "P4",
                  buttonKey: "LS",
                  align: "left",
                  keyLabel: "P4 · 左下背键",
                  subTag: "联动 LS",
                  primaryText: lsInfo.primary,
                  secondaryText: lsInfo.secondary,
                  muted: lsInfo.muted,
                  tertiary: true,
                })}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ==================== MINIMAL FLOATING BOTTOM DOCK ==================== */}
      <div className="relative z-40 mt-4 flex flex-wrap items-center justify-center gap-4 text-[11.5px]">
        {/* Front / Back Camera Switch */}
        <div className="flex items-center gap-0.5">
          {(
            [
              { id: "front" as ControllerSide, label: "正面" },
              { id: "back" as ControllerSide, label: "背面 · 背键" },
            ] as const
          ).map((tab) => {
            const active = side === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-active={active ? "true" : "false"}
                onClick={() => handleSwitchSide(tab.id)}
                style={{
                  backgroundColor: active
                    ? "var(--m3-primary)"
                    : "var(--m3-surface-elevated)",
                  color: active
                    ? "var(--m3-on-primary)"
                    : "var(--m3-text-muted)",
                }}
                className="m3-seg-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold"
              >
                {tab.id === "back" && <IconFlip className="h-3 w-3" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Quiet status dot & live key feedback */}
        <div
          style={{ color: "var(--m3-text-subtle)" }}
          className="inline-flex items-center gap-2"
        >
          <span
            style={{
              backgroundColor:
                controllerConnected || mockMode
                  ? "var(--m3-ok-dot)"
                  : "var(--m3-text-subtle)",
            }}
            className={`h-1.5 w-1.5 rounded-full ${
              controllerConnected || mockMode ? "animate-pulse" : "opacity-50"
            }`}
          />
          <span>
            {activeButtonList.length > 0
              ? `按下 ${activeButtonList.join(" + ")}`
              : isAutoFollowing
                ? "实机按住层 · 松手自动弹回"
                : mockMode
                  ? "Mock 遥测中"
                  : controllerConnected
                    ? "手柄实时联动"
                    : "等待手柄连接"}
          </span>
        </div>

        {/* Follow Hold Layer toggle */}
        <button
          type="button"
          onClick={onToggleFollowHoldLayer}
          style={{
            color: followHoldLayer
              ? "var(--m3-primary)"
              : "var(--m3-text-subtle)",
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 font-medium transition-opacity hover:opacity-100"
          title="按住修饰层按键（如 LS 或长按 A）时自动切换预览层"
        >
          <span
            style={{
              backgroundColor: followHoldLayer
                ? "var(--m3-primary)"
                : "var(--m3-text-subtle)",
            }}
            className="h-1.5 w-1.5 rounded-full opacity-80"
          />
          <span>跟随按住层</span>
        </button>

        {/* Quiet Help Icon Popover (opens upward) */}
        <div ref={helpRef} className="relative">
          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            aria-label="按键交互与背键说明"
            aria-expanded={helpOpen}
            style={{
              color: helpOpen ? "var(--m3-primary)" : "var(--m3-text-subtle)",
            }}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:opacity-100"
          >
            <IconHelpCircle className="h-4 w-4" />
          </button>

          <AnimatePresence>
            {helpOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.96 }}
                transition={SPRING_SNAPPY}
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  boxShadow: "var(--m3-float-shadow)",
                  color: "var(--m3-text-muted)",
                }}
                className="absolute right-0 bottom-9 z-50 w-[290px] rounded-[20px] p-4 text-left text-[11.5px] leading-relaxed"
              >
                <div
                  style={{ color: "var(--m3-text)" }}
                  className="mb-1.5 text-[12.5px] font-bold"
                >
                  操作与背键说明
                </div>
                <ul className="flex flex-col gap-1.5">
                  <li>
                    • 点击图中按键或两侧任意文字即可直接编辑动作与宏。
                  </li>
                  <li>
                    • 精英二代固件背键同源联动：
                    <span className="font-mono">P3=LB · P1=RB · P4=LS · P2=RS</span>
                    ，点击「背面 · 背键」可查看背面排布。
                  </li>
                  <li>
                    • 配置台内实测按键安全隔离，不会向 DaVinci Resolve 发送快捷键。
                  </li>
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
