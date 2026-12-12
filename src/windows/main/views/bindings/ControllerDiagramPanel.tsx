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
import {
  BENTO_CARD_VARIANTS,
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
} from "../../../../styles";
import { IconChevronDown, IconGamepad, IconLayers } from "../../../../components/Icons";
import type { DiscoveredHoldLayer } from "./bindingUtils";
import {
  clampSignedUnit,
  clampUnit,
  findHeldLayerCandidate,
  normalizePressedButtons,
  PADDLE_META,
  resolveLayerContext,
  summarizeLayerKeyTrigger,
  summarizeStickPushRole,
  summarizeTriggerAnalogRole,
  type ActionSummaryLine,
  type LayerTab,
} from "./controllerDiagramUtils";
import { EliteControllerSvg } from "./EliteControllerSvg";

interface ControllerDiagramPanelProps {
  draft: AppProfile | null;
  activeLayer: LayerTab;
  holdLayers: DiscoveredHoldLayer[];
  telemetry: TelemetryFrame | null;
  controllerConnected: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectLayer: (layer: LayerTab) => void;
  onEditKey: (buttonKey: string, targetLayer: LayerTab) => void;
}

interface LeaderSegment {
  id: string;
  path: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const LEADER_IDS = [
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

// Route each side through a common corridor. Ordered endpoints keep diagonals
// apart. When the vertical change exceeds the corridor width, stagger the
// vertical portions so even parallel runs never share a segment.
const SIDE_ROWS = [["LT", "RT"], ["LB", "RB"], ["LS", "ABXY"], ["DPAD", "RS"]];

function leaderPath(line: LeaderSegment, corridor: number) {
  const { id, x1, y1, x2, y2 } = line;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const start = `M${x1} ${y1}`;
  const row = SIDE_ROWS.findIndex((pair) => pair.includes(id));
  if (row < 0) {
    // VIEW and MENU enter vertically on either side of the Xbox button.
    const cut = Math.min(Math.abs(dx), Math.max(0, dy - 12));
    return `${start} v6 l${Math.sign(dx) * cut} ${cut} H${x2} V${y2}`;
  }
  const direction = Math.sign(dx);
  const rise = Math.sign(dy);
  const diagonal = Math.min(Math.abs(dy), corridor - 16);
  const entry = x1 + direction * (corridor - diagonal) / 2;
  const exit = entry + direction * diagonal;
  const lane = rise * (1.5 - row) * Math.min(8, diagonal / 5);
  const turn = entry + direction * (diagonal / 2 + lane);
  const first = y1 + rise * (diagonal / 2 + lane);
  const last = y2 - rise * (diagonal / 2 - lane);
  return `${start} H${entry} L${turn} ${first} V${last} L${exit} ${y2} H${x2}`;
}

const FACE_KEYS = ["Y", "B", "X", "A"] as const;

const DPAD_META: Array<{ key: string; symbol: string }> = [
  { key: "DPAD_UP", symbol: "↑" },
  { key: "DPAD_DOWN", symbol: "↓" },
  { key: "DPAD_LEFT", symbol: "←" },
  { key: "DPAD_RIGHT", symbol: "→" },
];

function ActionLines({
  lines,
  compact = false,
}: {
  lines: ActionSummaryLine[];
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {lines.map((line, idx) => {
        const isMuted = line.tone === "muted";
        const isLayer = line.tone === "layer";
        const isLocked = line.tone === "locked";
        const isInherited = line.tone === "inherited";
        return (
          <div
            key={`${line.tag}-${idx}`}
            className="flex items-center gap-1.5 leading-snug"
          >
            {line.tag && (
              <span
                style={{
                  backgroundColor: isLayer
                    ? "var(--m3-tertiary-container)"
                    : isLocked || isInherited
                      ? "var(--m3-surface-elevated)"
                      : "var(--m3-primary-container)",
                  color: isLayer
                    ? "var(--m3-on-tertiary-container)"
                    : isLocked || isInherited
                      ? "var(--m3-text-subtle)"
                      : "var(--m3-on-primary-container)",
                }}
                className="shrink-0 rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
              >
                {line.tag}
              </span>
            )}
            <span
              style={{
                color: isMuted
                  ? "var(--m3-text-subtle)"
                  : isLocked || isInherited
                    ? "var(--m3-text-muted)"
                    : "var(--m3-text)",
              }}
              className={`truncate ${
                compact ? "text-[10.5px]" : "text-[11px]"
              } ${
                isMuted
                  ? "italic opacity-75"
                  : isInherited
                    ? "font-medium opacity-85"
                    : "font-medium"
              }`}
              title={
                isInherited
                  ? `继承默认层：${line.text}（点击可单独覆写）`
                  : line.text
              }
            >
              {line.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ControllerDiagramPanel({
  draft,
  activeLayer,
  holdLayers,
  telemetry,
  controllerConnected,
  expanded,
  onToggleExpanded,
  onSelectLayer,
  onEditKey,
}: ControllerDiagramPanelProps) {
  const [followHoldLayer, setFollowHoldLayer] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [liveFollowedLayerId, setLiveFollowedLayerId] = useState<string | null>(
    null
  );
  const [leaders, setLeaders] = useState<LeaderSegment[]>([]);
  const [stageWide, setStageWide] = useState(true);

  const stageRef = useRef<HTMLDivElement | null>(null);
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

  // Detect live held layer from physical telemetry buttons
  const heldCandidate = useMemo(
    () =>
      expanded && followHoldLayer
        ? findHeldLayerCandidate(pressed, holdLayers, draft)
        : null,
    [expanded, followHoldLayer, pressed, holdLayers, draft]
  );

  const heldCandidateId = heldCandidate?.layerId ?? null;
  const heldCandidateDelay = heldCandidate?.viaTapHold
    ? heldCandidate.holdMs
    : 0;

  useEffect(() => {
    if (!heldCandidateId) {
      setLiveFollowedLayerId(null);
      return;
    }
    if (heldCandidateDelay <= 0) {
      setLiveFollowedLayerId(heldCandidateId);
      return;
    }
    const timer = window.setTimeout(() => {
      setLiveFollowedLayerId(heldCandidateId);
    }, heldCandidateDelay);
    return () => window.clearTimeout(timer);
  }, [heldCandidateId, heldCandidateDelay]);

  // Effective displayed layer: live held layer overrides resting tab when followHoldLayer is ON
  const effectiveLayer: LayerTab = useMemo(() => {
    if (followHoldLayer && liveFollowedLayerId) {
      const exists = holdLayers.some(
        (h) => h.layer.layerId === liveFollowedLayerId
      );
      if (exists) return `layer:${liveFollowedLayerId}` as LayerTab;
    }
    return activeLayer;
  }, [followHoldLayer, liveFollowedLayerId, holdLayers, activeLayer]);

  const isAutoFollowing =
    followHoldLayer &&
    liveFollowedLayerId !== null &&
    effectiveLayer === `layer:${liveFollowedLayerId}`;

  const layerCtx = useMemo(
    () => resolveLayerContext(draft, effectiveLayer, holdLayers),
    [draft, effectiveLayer, holdLayers]
  );

  // Measure and compute leader lines ONLY when layout size, expanded state, or layer/draft changes
  const recomputeLeaders = useCallback(() => {
    const container = stageRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    // View and card entry springs scale screen coordinates, but the line
    // overlay uses the stage's untransformed CSS pixels.
    const wide = container.clientWidth >= 740;
    setStageWide(wide);
    if (!wide) {
      setLeaders([]);
      return;
    }

    if (!rect.width || !rect.height) return;
    const sx = container.clientWidth / rect.width;
    const sy = container.clientHeight / rect.height;
    const next: LeaderSegment[] = [];
    for (const id of LEADER_IDS) {
      const cardEl = container.querySelector<HTMLElement>(
        `[data-callout-anchor="${id}"]`
      );
      const ctrlEl = container.querySelector<SVGGraphicsElement>(
        `[data-ctrl-anchor="${id}"]`
      );
      if (!cardEl || !ctrlEl) continue;

      const cardRect = cardEl.getBoundingClientRect();
      const ctrlRect = ctrlEl.getBoundingClientRect();

      const x1 = (cardRect.left + cardRect.width / 2 - rect.left) * sx;
      const y1 = (cardRect.top + cardRect.height / 2 - rect.top) * sy;
      const x2 = (ctrlRect.left + ctrlRect.width / 2 - rect.left) * sx;
      const y2 = (ctrlRect.top + ctrlRect.height / 2 - rect.top) * sy;

      next.push({ id, path: "", x1, y1, x2, y2 });
    }
    // Keep vertical runs outside the VIEW / MENU cards. The last bevel can
    // extend into the space below them, even at the minimum graphic width.
    const top = container.querySelector('[data-callout-anchor="VIEW"]')?.parentElement;
    const left = next.find(({ id }) => id === "LT");
    if (!left || !top) return;
    const gap = (top.getBoundingClientRect().left - rect.left) * sx - left.x1;
    const corridor = Math.max(16, Math.min(gap + 4, ...next
      .filter(({ id }) => id !== "VIEW" && id !== "MENU")
      .map(({ x1, x2 }) => Math.abs(x2 - x1))));
    for (const line of next) line.path = leaderPath(line, corridor);
    setLeaders(next);
  }, []);

  useLayoutEffect(() => {
    if (!expanded) return;
    recomputeLeaders();
    const raf = window.requestAnimationFrame(recomputeLeaders);
    return () => window.cancelAnimationFrame(raf);
  }, [expanded, stageWide, effectiveLayer, draft, recomputeLeaders]);

  useEffect(() => {
    if (!expanded) return;
    const container = stageRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      recomputeLeaders();
    });
    ro.observe(container);
    container.querySelectorAll("[data-callout-anchor]").forEach((port) => {
      if (port.parentElement) ro.observe(port.parentElement);
    });
    return () => ro.disconnect();
  }, [expanded, recomputeLeaders]);

  const handleManualLayerClick = (tab: LayerTab) => {
    onSelectLayer(tab);
    if (isAutoFollowing && tab !== effectiveLayer) {
      setFollowHoldLayer(false);
    }
  };

  const handleSelectKey = useCallback(
    (buttonKey: string) => {
      onEditKey(buttonKey, effectiveLayer);
    },
    [onEditKey, effectiveLayer]
  );

  // Active states for hardware feedback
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
  const anyDpadPressed = DPAD_META.some((d) => pressed.has(d.key));
  const anyFacePressed = FACE_KEYS.some((key) => pressed.has(key));

  const isLeaderHighlighted = (id: string): boolean => {
    if (hoveredKey) {
      if (id === "DPAD" && hoveredKey.startsWith("DPAD_")) return true;
      if (id === "ABXY" && ["Y", "B", "X", "A"].includes(hoveredKey)) return true;
      if (id === hoveredKey) return true;
    }
    switch (id) {
      case "LT":
        return ltActive;
      case "RT":
        return rtActive;
      case "LB":
        return lbActive;
      case "RB":
        return rbActive;
      case "LS":
        return lsActive || leftStickMoved;
      case "RS":
        return rsActive || rightStickMoved;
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

  const isPaddleLinkedLeader = (id: string): boolean =>
    (id === "LB" && lbActive) ||
    (id === "RB" && rbActive) ||
    (id === "LS" && lsActive) ||
    (id === "RS" && rsActive);

  // Summaries derived live from `draft` (with sublayer host-key & base-layer inheritance awareness)
  const ltSummary = summarizeLayerKeyTrigger("LT", layerCtx);
  const rtSummary = summarizeLayerKeyTrigger("RT", layerCtx);
  const lbSummary = summarizeLayerKeyTrigger("LB", layerCtx);
  const rbSummary = summarizeLayerKeyTrigger("RB", layerCtx);
  const lsSummary = summarizeLayerKeyTrigger("LS", layerCtx);
  const rsSummary = summarizeLayerKeyTrigger("RS", layerCtx);
  const viewSummary = summarizeLayerKeyTrigger("VIEW", layerCtx);
  const menuSummary = summarizeLayerKeyTrigger("MENU", layerCtx);

  const leftStickPush = summarizeStickPushRole(draft, "left", layerCtx);
  const rightStickPush = summarizeStickPushRole(draft, "right", layerCtx);
  const triggerAnalogRole = summarizeTriggerAnalogRole(layerCtx);

  const activeButtonList = useMemo(() => Array.from(pressed), [pressed]);

  const cardSurfaceStyle = (active: boolean, hovered: boolean, tertiary = false) => ({
    backgroundColor: active
      ? tertiary
        ? "var(--m3-tertiary-container)"
        : "var(--m3-primary-container)"
      : hovered
        ? "var(--m3-surface-elevated)"
        : "var(--m3-surface-recessed)",
    boxShadow: active
      ? tertiary
        ? "0 0 0 2px var(--m3-tertiary), 0 8px 20px rgba(109, 74, 255, 0.22)"
        : "0 0 0 2px var(--m3-primary), 0 8px 20px rgba(37, 99, 235, 0.20)"
      : "none",
  });

  return (
    <motion.section
      custom={0}
      variants={BENTO_CARD_VARIANTS}
      initial="initial"
      animate="animate"
      className="m3-bento flex flex-col overflow-hidden"
    >
      {/* Top Collapse & Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            style={{
              backgroundColor: "var(--m3-primary-container)",
              color: "var(--m3-on-primary-container)",
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px]"
          >
            <IconGamepad className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[14.5px] font-bold tracking-tight">
                Xbox 精英二代实时按键图
              </h3>
              <span
                style={{
                  backgroundColor: !expanded
                    ? "var(--m3-surface-recessed)"
                    : controllerConnected || mockMode
                      ? "var(--m3-ok-bg)"
                      : "var(--m3-surface-recessed)",
                  color: !expanded
                    ? "var(--m3-text-subtle)"
                    : controllerConnected || mockMode
                      ? "var(--m3-ok-text)"
                      : "var(--m3-text-muted)",
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
              >
                <span
                  style={{
                    backgroundColor: !expanded
                      ? "var(--m3-text-subtle)"
                      : controllerConnected || mockMode
                        ? "var(--m3-ok-dot)"
                        : "var(--m3-text-subtle)",
                  }}
                  className={`h-1.5 w-1.5 rounded-full ${
                    expanded && (controllerConnected || mockMode)
                      ? "animate-pulse"
                      : ""
                  }`}
                />
                {!expanded
                  ? "已折叠省电"
                  : mockMode
                    ? "离线 Mock · 30Hz 遥测"
                    : controllerConnected
                      ? "30Hz 实机遥测中"
                      : "等待手柄连接"}
              </span>

              {expanded && activeButtonList.length > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--m3-tertiary-container)",
                    color: "var(--m3-on-tertiary-container)",
                  }}
                  className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold"
                >
                  按下: {activeButtonList.join(" + ")}
                </span>
              )}
            </div>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-0.5 text-[11.5px]"
            >
              下沿显示 4 枚背键（P3=LB · P1=RB · P4=LS · P2=RS），支持实机按压动效与鼠标点击改键
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expanded && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_SNAPPY}
              onClick={() => setFollowHoldLayer((prev) => !prev)}
              style={{
                backgroundColor: followHoldLayer
                  ? "var(--m3-primary-container)"
                  : "var(--m3-surface-recessed)",
                color: followHoldLayer
                  ? "var(--m3-on-primary-container)"
                  : "var(--m3-text-muted)",
              }}
              className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold"
              title="开启时按住绑定的修饰层按键（如 LS 或长按 A），示意图自动切换并展示该层动作"
            >
              <span
                style={{
                  backgroundColor: followHoldLayer
                    ? "var(--m3-primary)"
                    : "var(--m3-text-subtle)",
                }}
                className="h-2 w-2 rounded-full"
              />
              <span>跟随实机按住层：{followHoldLayer ? "开" : "关"}</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleExpanded}
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold hover:opacity-90"
          >
            <span>{expanded ? "收起示意图" : "展开按键图"}</span>
            <motion.span
              animate={{ rotate: expanded ? 180 : 0 }}
              transition={SPRING_SNAPPY}
              className="inline-flex"
            >
              <IconChevronDown className="h-3.5 w-3.5" />
            </motion.span>
          </motion.button>
        </div>
      </div>

      {/* Collapsible Body */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="diagram-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING_EXPRESSIVE}
            onAnimationComplete={recomputeLeaders}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-3 px-6 pb-5">
              {/* Layer Switcher Strip inside diagram */}
              <div
                style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] px-3.5 py-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold"
                  >
                    <IconLayers className="h-3.5 w-3.5" />
                    <span>当前预览层</span>
                  </span>

                  {(
                    [
                      { id: "base" as LayerTab, label: "默认层" },
                      ...holdLayers.map(({ layer, hostKey }) => ({
                        id: `layer:${layer.layerId}` as LayerTab,
                        label: `${layer.layerLabel} (${hostKey})`,
                      })),
                      { id: "cursor" as LayerTab, label: "虚拟光标覆写" },
                    ] as const
                  ).map((pill) => {
                    const active = effectiveLayer === pill.id;
                    const liveNow = isAutoFollowing && active;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => handleManualLayerClick(pill.id)}
                        style={{
                          backgroundColor: liveNow
                            ? "var(--m3-tertiary)"
                            : active
                              ? "var(--m3-primary)"
                              : "var(--m3-surface-card)",
                          color:
                            liveNow || active
                              ? "#FFFFFF"
                              : "var(--m3-text-muted)",
                        }}
                        className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold transition-colors"
                      >
                        {liveNow && (
                          <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
                        )}
                        <span>{pill.label}</span>
                      </button>
                    );
                  })}
                </div>

                {isAutoFollowing ? (
                  <span
                    style={{
                      backgroundColor: "var(--m3-tertiary-container)",
                      color: "var(--m3-on-tertiary-container)",
                    }}
                    className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                  >
                    实机按住激活 · 松手自动弹回
                  </span>
                ) : (
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[10.5px]"
                  >
                    点击图中按键或卡片可直接编辑（实机按压不弹窗）
                  </span>
                )}
              </div>

              {/* 3-Column Controller Stage with Dynamic Leader Lines */}
              <div
                ref={stageRef}
                style={{ background: "var(--m3-xray-stage-bg)" }}
                className="relative rounded-[24px] p-4"
              >
                {/* Dynamic SVG Leader Lines Overlay (desktop 3-column only) */}
                {stageWide && leaders.length > 0 && (
                  <svg
                    className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
                    aria-hidden="true"
                  >
                    {leaders.map((seg) => {
                      const active = isLeaderHighlighted(seg.id);
                      const paddleLinked = isPaddleLinkedLeader(seg.id);
                      const strokeColor = paddleLinked
                        ? "var(--m3-tertiary)"
                        : active
                          ? "var(--m3-primary)"
                          : "var(--m3-xray-leader)";
                      return (
                        <g key={seg.id}>
                          <path
                            d={seg.path}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={active ? 2 : 1}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={active ? 1 : 0.85}
                          />
                          <circle cx={seg.x2} cy={seg.y2} r={active ? 3.6 : 2.4} fill={strokeColor} />
                          <circle
                            cx={seg.x1}
                            cy={seg.y1}
                            r={active ? 3.4 : 2.3}
                            fill={strokeColor}
                          />
                        </g>
                      );
                    })}
                  </svg>
                )}

                <div
                  className={
                    stageWide
                      ? "relative z-20 grid grid-cols-[minmax(200px,248px)_minmax(276px,1fr)_minmax(200px,248px)] items-center gap-4"
                      : "relative z-20 flex flex-col gap-3"
                  }
                >
                  {/* ==================== LEFT CALLOUT COLUMN ==================== */}
                  <div
                    className={
                      stageWide
                        ? "flex flex-col gap-2.5"
                        : "order-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                    }
                  >
                    {/* LT Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: ltActive ? 1.02 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("LT")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("LT")}
                      style={cardSurfaceStyle(ltActive, hoveredKey === "LT")}
                      className="relative origin-right flex w-full cursor-pointer flex-col gap-1.5 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="LT"
                        className="pointer-events-none absolute top-1/2 -right-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{
                              backgroundColor: ltActive
                                ? "var(--m3-primary)"
                                : "var(--m3-surface-card)",
                              color: ltActive
                                ? "var(--m3-on-primary)"
                                : "var(--m3-text)",
                            }}
                            className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                          >
                            LT
                          </span>
                          <span
                            style={{ color: "var(--m3-text-muted)" }}
                            className="text-[10px] font-semibold"
                          >
                            左线性扳机
                          </span>
                        </div>
                        <span
                          style={{
                            color: ltActive
                              ? "var(--m3-primary)"
                              : "var(--m3-text-subtle)",
                          }}
                          className="font-mono text-[10px] font-bold"
                        >
                          {Math.round(rawLt * 100)}%
                        </span>
                      </div>

                      {/* Mini linear gauge with deadzone mark */}
                      <div
                        style={{ backgroundColor: "var(--m3-track)" }}
                        className="relative h-1.5 w-full overflow-hidden rounded-full"
                      >
                        <div
                          style={{
                            width: `${Math.round(rawLt * 100)}%`,
                            backgroundColor: ltActive
                              ? "var(--m3-primary)"
                              : "var(--m3-text-subtle)",
                          }}
                          className="h-full rounded-full transition-[width] duration-75"
                        />
                        <span
                          style={{
                            left: `${Math.round(triggerDeadzone * 100)}%`,
                            backgroundColor: "var(--m3-warn-text)",
                          }}
                          className="absolute top-0 bottom-0 w-[1.5px] opacity-80"
                          title={`死区阈值 ${Math.round(triggerDeadzone * 100)}%`}
                        />
                      </div>

                      {ltSummary.state !== "unbound" ? (
                        <ActionLines lines={ltSummary.lines} compact />
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          <span
                            style={{ color: "var(--m3-text)" }}
                            className="truncate text-[10.5px] font-medium"
                          >
                            {triggerAnalogRole}
                          </span>
                          <span
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[10px] italic opacity-75"
                          >
                            按键触发：未绑定（点击添加）
                          </span>
                        </div>
                      )}
                    </motion.button>

                    {/* LB + P3 Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: lbActive ? 1.025 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("LB")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("LB")}
                      style={cardSurfaceStyle(lbActive, hoveredKey === "LB", true)}
                      className="relative origin-right flex w-full cursor-pointer flex-col gap-1 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="LB"
                        className="pointer-events-none absolute top-1/2 -right-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          style={{
                            backgroundColor: lbActive
                              ? "var(--m3-primary)"
                              : "var(--m3-surface-card)",
                            color: lbActive
                              ? "var(--m3-on-primary)"
                              : "var(--m3-text)",
                          }}
                          className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                        >
                          LB
                        </span>
                        <span
                          style={{
                            backgroundColor: lbActive
                              ? "var(--m3-tertiary)"
                              : "var(--m3-tertiary-container)",
                            color: lbActive
                              ? "#FFFFFF"
                              : "var(--m3-on-tertiary-container)",
                          }}
                          className="rounded-full px-2 py-[1px] font-mono text-[9.5px] font-semibold"
                        >
                          {PADDLE_META.LB.shortLabel} · {PADDLE_META.LB.positionLabel}
                        </span>
                      </div>
                      <ActionLines lines={lbSummary.lines} compact />
                    </motion.button>

                    {/* LS (Stick Push + Press / P4) Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: lsActive ? 1.025 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("LS")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("LS")}
                      style={cardSurfaceStyle(
                        lsActive || leftStickMoved,
                        hoveredKey === "LS",
                        lsActive
                      )}
                      className="relative origin-right flex w-full cursor-pointer flex-col gap-1.5 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="LS"
                        className="pointer-events-none absolute top-1/2 -right-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          style={{
                            backgroundColor: lsActive
                              ? "var(--m3-primary)"
                              : "var(--m3-surface-card)",
                            color: lsActive
                              ? "var(--m3-on-primary)"
                              : "var(--m3-text)",
                          }}
                          className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                        >
                          LS 左摇杆
                        </span>
                        <span
                          style={{
                            backgroundColor: lsActive
                              ? "var(--m3-tertiary)"
                              : "var(--m3-tertiary-container)",
                            color: lsActive
                              ? "#FFFFFF"
                              : "var(--m3-on-tertiary-container)",
                          }}
                          className="rounded-full px-2 py-[1px] font-mono text-[9.5px] font-semibold"
                        >
                          {PADDLE_META.LS.shortLabel} · {PADDLE_META.LS.positionLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[10.5px]">
                        <span
                          style={{
                            backgroundColor: "var(--m3-surface-card)",
                            color: "var(--m3-text-muted)",
                          }}
                          className="shrink-0 rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
                        >
                          推拉
                        </span>
                        <span
                          style={{ color: "var(--m3-text)" }}
                          className="truncate font-medium"
                          title={leftStickPush}
                        >
                          {leftStickPush}
                        </span>
                      </div>

                      <div className="flex items-start gap-1.5">
                        <span
                          style={{
                            backgroundColor: "var(--m3-surface-card)",
                            color: "var(--m3-text-muted)",
                          }}
                          className="mt-0.5 shrink-0 rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
                        >
                          下压
                        </span>
                        <div className="min-w-0 flex-1">
                          <ActionLines lines={lsSummary.lines} compact />
                        </div>
                      </div>
                    </motion.button>

                    {/* DPAD 4-way Interactive Callout Card */}
                    <div
                      style={cardSurfaceStyle(
                        anyDpadPressed,
                        Boolean(hoveredKey?.startsWith("DPAD_"))
                      )}
                      className="relative flex flex-col gap-1.5 rounded-[16px] px-3 py-2.5 transition-colors"
                    >
                      <span
                        data-callout-anchor="DPAD"
                        className="pointer-events-none absolute top-1/2 -right-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between">
                        <span
                          style={{ color: "var(--m3-text-muted)" }}
                          className="text-[10.5px] font-bold"
                        >
                          十字键 ↑ ↓ ← →
                        </span>
                        <span
                          style={{ color: "var(--m3-text-subtle)" }}
                          className="text-[9.5px]"
                        >
                          点击单向编辑
                        </span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {DPAD_META.map((dir) => {
                          const isDown = pressed.has(dir.key);
                          const isHov = hoveredKey === dir.key;
                          const sum = summarizeLayerKeyTrigger(dir.key, layerCtx);
                          return (
                            <motion.button
                              key={dir.key}
                              type="button"
                              animate={{ x: isDown ? 2 : 0 }}
                              transition={SPRING_SNAPPY}
                              onMouseEnter={() => setHoveredKey(dir.key)}
                              onMouseLeave={() => setHoveredKey(null)}
                              onClick={() => handleSelectKey(dir.key)}
                              style={{
                                backgroundColor: isDown
                                  ? "var(--m3-primary)"
                                  : isHov
                                    ? "var(--m3-surface-card)"
                                    : "rgba(128, 128, 128, 0.06)",
                                color: isDown ? "#FFFFFF" : "var(--m3-text)",
                              }}
                              className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] px-2 py-1 text-left transition-colors"
                            >
                              <span className="w-3.5 shrink-0 text-center font-mono text-[11px] font-bold">
                                {dir.symbol}
                              </span>
                              <span
                                className={`truncate text-[10.5px] ${
                                  sum.state === "unbound" && !isDown
                                    ? "italic opacity-65"
                                    : sum.state === "inherited" && !isDown
                                      ? "font-medium opacity-75"
                                      : "font-medium"
                                }`}
                                title={sum.lines
                                  .map((l) =>
                                    l.tag ? `${l.tag}: ${l.text}` : l.text
                                  )
                                  .join(" · ")}
                              >
                                {sum.lines
                                  .map((l) =>
                                    l.tag && l.tag !== "瞬时"
                                      ? `${l.tag} ${l.text}`
                                      : l.text
                                  )
                                  .join(" · ")}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* ==================== CENTER CONTROLLER STAGE ==================== */}
                  <div
                    className={
                      stageWide
                        ? "flex flex-col items-center gap-2"
                        : "order-1 flex flex-col items-center gap-2"
                    }
                  >
                    {/* Twin VIEW / MENU compact callout pair cleanly positioned above Nexus valley */}
                    <div className="grid w-full max-w-[380px] grid-cols-2 gap-2.5 px-2">
                      {/* VIEW */}
                      <motion.button
                        type="button"
                        animate={{ scale: viewActive ? 1.03 : 1 }}
                        transition={SPRING_SNAPPY}
                        onMouseEnter={() => setHoveredKey("VIEW")}
                        onMouseLeave={() => setHoveredKey(null)}
                        onClick={() => handleSelectKey("VIEW")}
                        style={cardSurfaceStyle(
                          viewActive,
                          hoveredKey === "VIEW"
                        )}
                        className="relative origin-[78%_100%] flex cursor-pointer flex-col gap-1 rounded-[14px] px-2.5 py-2 text-left transition-colors"
                      >
                        <span
                          data-callout-anchor="VIEW"
                          className="pointer-events-none absolute -bottom-1 left-[78%] h-2 w-2 -translate-x-1/2"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <span
                            style={{
                              backgroundColor: viewActive
                                ? "var(--m3-primary)"
                                : "var(--m3-surface-card)",
                              color: viewActive
                                ? "var(--m3-on-primary)"
                                : "var(--m3-text)",
                            }}
                            className="rounded-[7px] px-1.5 py-[1px] font-mono text-[10px] font-bold"
                          >
                            VIEW
                          </span>
                          <span
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[9.5px]"
                          >
                            视图键
                          </span>
                        </div>
                        <ActionLines lines={viewSummary.lines} compact />
                      </motion.button>

                      {/* MENU */}
                      <motion.button
                        type="button"
                        animate={{ scale: menuActive ? 1.03 : 1 }}
                        transition={SPRING_SNAPPY}
                        onMouseEnter={() => setHoveredKey("MENU")}
                        onMouseLeave={() => setHoveredKey(null)}
                        onClick={() => handleSelectKey("MENU")}
                        style={cardSurfaceStyle(
                          menuActive,
                          hoveredKey === "MENU"
                        )}
                        className="relative origin-[22%_100%] flex cursor-pointer flex-col gap-1 rounded-[14px] px-2.5 py-2 text-left transition-colors"
                      >
                        <span
                          data-callout-anchor="MENU"
                          className="pointer-events-none absolute -bottom-1 left-[22%] h-2 w-2 -translate-x-1/2"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <span
                            style={{
                              backgroundColor: menuActive
                                ? "var(--m3-primary)"
                                : "var(--m3-surface-card)",
                              color: menuActive
                                ? "var(--m3-on-primary)"
                                : "var(--m3-text)",
                            }}
                            className="rounded-[7px] px-1.5 py-[1px] font-mono text-[10px] font-bold"
                          >
                            MENU
                          </span>
                          <span
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[9.5px]"
                          >
                            菜单键
                          </span>
                        </div>
                        <ActionLines lines={menuSummary.lines} compact />
                      </motion.button>
                    </div>

                    {/* Controller front elevation */}
                    <div className="w-full max-w-[500px] px-1">
                      <EliteControllerSvg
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
                        controllerConnected={controllerConnected || mockMode}
                        onHoverKey={setHoveredKey}
                        onSelectKey={handleSelectKey}
                      />
                    </div>
                  </div>

                  {/* ==================== RIGHT CALLOUT COLUMN ==================== */}
                  <div
                    className={
                      stageWide
                        ? "flex flex-col gap-2.5"
                        : "order-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                    }
                  >
                    {/* RT Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: rtActive ? 1.02 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("RT")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("RT")}
                      style={cardSurfaceStyle(rtActive, hoveredKey === "RT")}
                      className="relative origin-left flex w-full cursor-pointer flex-col gap-1.5 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="RT"
                        className="pointer-events-none absolute top-1/2 -left-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{
                              backgroundColor: rtActive
                                ? "var(--m3-primary)"
                                : "var(--m3-surface-card)",
                              color: rtActive
                                ? "var(--m3-on-primary)"
                                : "var(--m3-text)",
                            }}
                            className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                          >
                            RT
                          </span>
                          <span
                            style={{ color: "var(--m3-text-muted)" }}
                            className="text-[10px] font-semibold"
                          >
                            右线性扳机
                          </span>
                        </div>
                        <span
                          style={{
                            color: rtActive
                              ? "var(--m3-primary)"
                              : "var(--m3-text-subtle)",
                          }}
                          className="font-mono text-[10px] font-bold"
                        >
                          {Math.round(rawRt * 100)}%
                        </span>
                      </div>

                      <div
                        style={{ backgroundColor: "var(--m3-track)" }}
                        className="relative h-1.5 w-full overflow-hidden rounded-full"
                      >
                        <div
                          style={{
                            width: `${Math.round(rawRt * 100)}%`,
                            backgroundColor: rtActive
                              ? "var(--m3-primary)"
                              : "var(--m3-text-subtle)",
                          }}
                          className="h-full rounded-full transition-[width] duration-75"
                        />
                        <span
                          style={{
                            left: `${Math.round(triggerDeadzone * 100)}%`,
                            backgroundColor: "var(--m3-warn-text)",
                          }}
                          className="absolute top-0 bottom-0 w-[1.5px] opacity-80"
                          title={`死区阈值 ${Math.round(triggerDeadzone * 100)}%`}
                        />
                      </div>

                      {rtSummary.state !== "unbound" ? (
                        <ActionLines lines={rtSummary.lines} compact />
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          <span
                            style={{ color: "var(--m3-text)" }}
                            className="truncate text-[10.5px] font-medium"
                          >
                            {triggerAnalogRole}
                          </span>
                          <span
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[10px] italic opacity-75"
                          >
                            按键触发：未绑定（点击添加）
                          </span>
                        </div>
                      )}
                    </motion.button>

                    {/* RB + P1 Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: rbActive ? 1.025 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("RB")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("RB")}
                      style={cardSurfaceStyle(rbActive, hoveredKey === "RB", true)}
                      className="relative origin-left flex w-full cursor-pointer flex-col gap-1 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="RB"
                        className="pointer-events-none absolute top-1/2 -left-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          style={{
                            backgroundColor: rbActive
                              ? "var(--m3-primary)"
                              : "var(--m3-surface-card)",
                            color: rbActive
                              ? "var(--m3-on-primary)"
                              : "var(--m3-text)",
                          }}
                          className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                        >
                          RB
                        </span>
                        <span
                          style={{
                            backgroundColor: rbActive
                              ? "var(--m3-tertiary)"
                              : "var(--m3-tertiary-container)",
                            color: rbActive
                              ? "#FFFFFF"
                              : "var(--m3-on-tertiary-container)",
                          }}
                          className="rounded-full px-2 py-[1px] font-mono text-[9.5px] font-semibold"
                        >
                          {PADDLE_META.RB.shortLabel} · {PADDLE_META.RB.positionLabel}
                        </span>
                      </div>
                      <ActionLines lines={rbSummary.lines} compact />
                    </motion.button>

                    {/* Y / B / X / A 4-Button Interactive Cluster */}
                    <div
                      style={cardSurfaceStyle(
                        anyFacePressed,
                        Boolean(
                          hoveredKey && ["Y", "B", "X", "A"].includes(hoveredKey)
                        )
                      )}
                      className="relative flex flex-col gap-1.5 rounded-[16px] px-3 py-2.5 transition-colors"
                    >
                      <span
                        data-callout-anchor="ABXY"
                        className="pointer-events-none absolute top-1/2 -left-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between">
                        <span
                          style={{ color: "var(--m3-text-muted)" }}
                          className="text-[10.5px] font-bold"
                        >
                          功能键 Y / B / X / A
                        </span>
                        <span
                          style={{ color: "var(--m3-text-subtle)" }}
                          className="text-[9.5px]"
                        >
                          点击单键编辑
                        </span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {FACE_KEYS.map((key) => {
                          const isDown = pressed.has(key);
                          const isHov = hoveredKey === key;
                          const sum = summarizeLayerKeyTrigger(key, layerCtx);
                          return (
                            <motion.button
                              key={key}
                              type="button"
                              animate={{ x: isDown ? -2 : 0 }}
                              transition={SPRING_SNAPPY}
                              onMouseEnter={() => setHoveredKey(key)}
                              onMouseLeave={() => setHoveredKey(null)}
                              onClick={() => handleSelectKey(key)}
                              style={{
                                backgroundColor: isDown
                                  ? "var(--m3-primary)"
                                  : isHov
                                    ? "var(--m3-surface-card)"
                                    : "rgba(128, 128, 128, 0.06)",
                                color: isDown ? "#FFFFFF" : "var(--m3-text)",
                              }}
                              className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] px-2 py-1 text-left transition-colors"
                            >
                              <span
                                style={{
                                  backgroundColor: "#fff",
                                  color: "#191919",
                                  boxShadow: "inset 0 0 0 1px #191919",
                                }}
                                className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-extrabold"
                              >
                                {key}
                              </span>
                              <span
                                className={`truncate text-[10.5px] ${
                                  sum.state === "unbound" && !isDown
                                    ? "italic opacity-65"
                                    : sum.state === "inherited" && !isDown
                                      ? "font-medium opacity-75"
                                      : "font-medium"
                                }`}
                                title={sum.lines
                                  .map((l) =>
                                    l.tag ? `${l.tag}: ${l.text}` : l.text
                                  )
                                  .join(" · ")}
                              >
                                {sum.lines
                                  .map((l) =>
                                    l.tag && l.tag !== "瞬时"
                                      ? `${l.tag} ${l.text}`
                                      : l.text
                                  )
                                  .join(" · ")}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* RS (Stick Push + Press / P2) Callout */}
                    <motion.button
                      type="button"
                      animate={{ scale: rsActive ? 1.025 : 1 }}
                      transition={SPRING_SNAPPY}
                      onMouseEnter={() => setHoveredKey("RS")}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => handleSelectKey("RS")}
                      style={cardSurfaceStyle(
                        rsActive || rightStickMoved,
                        hoveredKey === "RS",
                        rsActive
                      )}
                      className="relative origin-left flex w-full cursor-pointer flex-col gap-1.5 rounded-[16px] px-3 py-2.5 text-left transition-colors"
                    >
                      <span
                        data-callout-anchor="RS"
                        className="pointer-events-none absolute top-1/2 -left-1 h-2 w-2 -translate-y-1/2"
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          style={{
                            backgroundColor: rsActive
                              ? "var(--m3-primary)"
                              : "var(--m3-surface-card)",
                            color: rsActive
                              ? "var(--m3-on-primary)"
                              : "var(--m3-text)",
                          }}
                          className="rounded-[8px] px-1.5 py-0.5 font-mono text-[10.5px] font-bold"
                        >
                          RS 右摇杆
                        </span>
                        <span
                          style={{
                            backgroundColor: rsActive
                              ? "var(--m3-tertiary)"
                              : "var(--m3-tertiary-container)",
                            color: rsActive
                              ? "#FFFFFF"
                              : "var(--m3-on-tertiary-container)",
                          }}
                          className="rounded-full px-2 py-[1px] font-mono text-[9.5px] font-semibold"
                        >
                          {PADDLE_META.RS.shortLabel} · {PADDLE_META.RS.positionLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[10.5px]">
                        <span
                          style={{
                            backgroundColor: "var(--m3-surface-card)",
                            color: "var(--m3-text-muted)",
                          }}
                          className="shrink-0 rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
                        >
                          推拉
                        </span>
                        <span
                          style={{ color: "var(--m3-text)" }}
                          className="truncate font-medium"
                          title={rightStickPush}
                        >
                          {rightStickPush}
                        </span>
                      </div>

                      <div className="flex items-start gap-1.5">
                        <span
                          style={{
                            backgroundColor: "var(--m3-surface-card)",
                            color: "var(--m3-text-muted)",
                          }}
                          className="mt-0.5 shrink-0 rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
                        >
                          下压
                        </span>
                        <div className="min-w-0 flex-1">
                          <ActionLines lines={rsSummary.lines} compact />
                        </div>
                      </div>
                    </motion.button>
                  </div>
                </div>
              </div>

              {/* Footer XInput linkage caption & safe testing tip */}
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]"
              >
                <span>
                  说明：XInput 1.4 模式下，精英二代固件背键（P3/P1/P4/P2）与{" "}
                  <strong style={{ color: "var(--m3-text-muted)" }} className="font-mono">
                    LB/RB/LS/RS
                  </strong>{" "}
                  同源联动，按下任一端将同步高亮三点。
                </span>
                <span>
                  配置台内可安全实测按键与扳机行程，不会向 DaVinci Resolve 发送快捷键。
                </span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
