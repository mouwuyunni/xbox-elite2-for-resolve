import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  isMockMode,
  useRuntimeState,
  useWatchdogAlert,
  type CursorLockOwner,
  type RuntimeMode,
  type RuntimeState,
  type WatchdogAlert,
} from "../../ipc";
import {
  HUD_CAPSULE_VARIANTS,
  SPRING_EXPRESSIVE,
  SPRING_GENTLE,
  SPRING_SNAPPY,
} from "../../styles";
import {
  IconColorWheel,
  IconCrosshair,
  IconCursor,
  IconLayers,
  IconPause,
  IconShieldAlert,
} from "../../components/Icons";

const LazyMockControlBar = lazy(() =>
  import("../../components/MockControlBar").then((m) => ({
    default: m.MockControlBar,
  }))
);

interface ModeBadgeSpec {
  label: string;
  pillClass: string;
  dotClass: string;
}

function getModeBadge(mode: RuntimeMode): ModeBadgeSpec {
  switch (mode) {
    case "anchor":
      return {
        label: "调色锚点",
        pillClass: "bg-[#3B82F6]/20 text-[#60A5FA]",
        dotClass: "bg-[#3B82F6]",
      };
    case "cursor":
      return {
        label: "虚拟光标",
        pillClass: "bg-[#38BDF8]/20 text-[#38BDF8]",
        dotClass: "bg-[#38BDF8]",
      };
    case "calibrating":
      return {
        label: "标定中",
        pillClass: "bg-[#3B82F6]/26 text-[#93C5FD]",
        dotClass: "bg-[#60A5FA]",
      };
    case "suspended":
      return {
        label: "已挂起",
        pillClass: "bg-[#FBBF24]/18 text-[#FBBF24]",
        dotClass: "bg-[#FBBF24]",
      };
    case "idle":
    default:
      return {
        label: "待机",
        pillClass: "bg-[#282A2E] text-[#A1A7B3]",
        dotClass: "bg-[#6F7684]",
      };
  }
}

function getLockTag(owner: CursorLockOwner): { active: boolean; short: string; title: string } {
  switch (owner) {
    case "left_stick":
      return { active: true, short: "L", title: "左摇杆占用光标锁" };
    case "right_stick":
      return { active: true, short: "R", title: "右摇杆占用光标锁" };
    case "trigger":
      return { active: true, short: "T", title: "扳机占用光标锁" };
    case "none":
    default:
      return { active: false, short: "", title: "光标锁空闲" };
  }
}

interface HudCapsuleProps {
  state: RuntimeState;
  alert: WatchdogAlert | null;
  ready?: boolean;
}

export function HudCapsule({ state, alert, ready = true }: HudCapsuleProps) {
  const [layoutNotice, setLayoutNotice] = useState<string | null>(null);
  const prevLayoutIdRef = useRef<string | null>(null);
  const layoutNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!ready || !state.activeLayoutId) return;
    if (prevLayoutIdRef.current === null) {
      prevLayoutIdRef.current = state.activeLayoutId;
      return;
    }
    const label = state.activeLayoutName || state.activeLayoutId;
    if (prevLayoutIdRef.current === state.activeLayoutId) {
      // Keep the running countdown intact if the layout is renamed while the notice is visible
      setLayoutNotice((prev) => (prev !== null ? label : prev));
      return;
    }
    prevLayoutIdRef.current = state.activeLayoutId;
    setLayoutNotice(label);
    if (layoutNoticeTimerRef.current !== null) {
      window.clearTimeout(layoutNoticeTimerRef.current);
    }
    layoutNoticeTimerRef.current = window.setTimeout(() => {
      layoutNoticeTimerRef.current = null;
      setLayoutNotice(null);
    }, 1800);
  }, [ready, state.activeLayoutId, state.activeLayoutName]);

  useEffect(() => {
    return () => {
      if (layoutNoticeTimerRef.current !== null) {
        window.clearTimeout(layoutNoticeTimerRef.current);
        layoutNoticeTimerRef.current = null;
      }
    };
  }, []);

  const modeSpec = getModeBadge(state.mode);
  const lock = getLockTag(state.cursorLockOwner);
  const isCalibrating = state.mode === "calibrating";
  const hasHoldLayer = Boolean(state.activeLayerLabel) && !isCalibrating;
  const showUipiWarning = state.uipiMismatch && !isCalibrating;
  const showWatchdogAlert = Boolean(alert) && !isCalibrating && !showUipiWarning;
  const showLayoutNotice =
    Boolean(layoutNotice) &&
    !isCalibrating &&
    !showUipiWarning &&
    !showWatchdogAlert;
  const nonDefaultLayoutLabel =
    state.activeLayoutId &&
    state.activeLayoutId !== "default" &&
    state.activeLayoutName
      ? state.activeLayoutName
      : null;

  const slotTitle = (() => {
    if (state.mode === "cursor") {
      return state.activeSlotLabel || "自由定位";
    }
    if (state.activePageName && state.activeSlotLabel) {
      return `${state.activePageName} · ${state.activeSlotLabel}`;
    }
    if (state.activeSlotLabel) return state.activeSlotLabel;
    if (!state.controllerConnected) return "等待手柄连接";
    if (!state.isResolveFocused) return "等待 Resolve 前台";
    return "未选择槽位";
  })();

  const visibleHints = state.activeHints.slice(0, 2);
  const hiddenHintCount = Math.max(0, state.activeHints.length - visibleHints.length);

  const calibratingTarget = (() => {
    const raw = (state.activeSlotLabel || "").trim();
    if (!raw) return { name: "目标坐标", field: null as string | null };
    const sep = raw.lastIndexOf(" · ");
    if (sep <= 0) return { name: raw, field: null as string | null };
    const field = raw.slice(sep + 3).trim();
    return {
      name: raw.slice(0, sep).trim() || raw,
      field: field.length > 0 ? field : null,
    };
  })();

  const surfaceTint = isCalibrating
    ? "bg-[#1A2232]/92 shadow-[0_8px_24px_rgba(0,0,0,0.48),inset_0_0_0_1px_rgba(59,130,246,0.28)]"
    : showUipiWarning || showWatchdogAlert
      ? "bg-[#26211A]/92 shadow-[0_8px_24px_rgba(0,0,0,0.48),inset_0_0_0_1px_rgba(251,191,36,0.24)]"
      : hasHoldLayer
        ? "bg-[#1D222C]/92 shadow-[0_8px_24px_rgba(0,0,0,0.48),inset_0_0_0_1px_rgba(96,165,250,0.22)]"
        : "bg-[#1E1F22]/88 shadow-[0_8px_24px_rgba(0,0,0,0.46)]";

  return (
    <motion.div
      layout
      variants={HUD_CAPSULE_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={SPRING_GENTLE}
      className={`pointer-events-none flex h-[40px] max-w-[min(100%,354px)] items-center gap-2 overflow-hidden rounded-full px-2.5 backdrop-blur-xl ${surfaceTint}`}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {isCalibrating ? (
          <motion.div
            key="calibrating"
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center justify-between gap-2"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="relative flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#3B82F6]/25 px-2 text-[11px] font-semibold text-[#93C5FD]">
                <motion.span
                  animate={{ opacity: [1, 0.35, 1], scale: [1, 0.82, 1] }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                  className="inline-flex"
                >
                  <IconCrosshair className="h-3.5 w-3.5" />
                </motion.span>
                <span>标定</span>
              </span>
              <span className="truncate text-[12px] font-medium text-[#F2F4F8]">
                {calibratingTarget.name}
              </span>
              {calibratingTarget.field && (
                <span className="shrink-0 rounded-full bg-[#3B82F6]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#93C5FD]">
                  {calibratingTarget.field}
                </span>
              )}
            </div>
            <span className="shrink-0 rounded-full bg-[#282A2E]/90 px-2 py-0.5 text-[10px] font-medium text-[#A1A7B3]">
              左键 · ESC取消
            </span>
          </motion.div>
        ) : showUipiWarning ? (
          <motion.div
            key="uipi-warning"
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center justify-between gap-2"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#FBBF24]/18 px-2 text-[11px] font-semibold text-[#FBBF24]">
                <IconShieldAlert className="h-3.5 w-3.5" />
                <span>权限隔离</span>
              </span>
              <span className="truncate text-[11.5px] font-medium text-[#FDE68A]">
                Resolve 以管理员运行，请在主窗提权
              </span>
            </div>
          </motion.div>
        ) : showWatchdogAlert && alert ? (
          <motion.div
            key={`alert-${alert.code}`}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center gap-2"
          >
            <span className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#FBBF24]/18 px-2 text-[11px] font-semibold text-[#FBBF24]">
              <IconShieldAlert className="h-3.5 w-3.5" />
              <span>看门狗</span>
            </span>
            <span className="truncate text-[11.5px] font-medium text-[#F2F4F8]">
              {alert.message}
            </span>
          </motion.div>
        ) : showLayoutNotice && layoutNotice ? (
          <motion.div
            key={`layout-${state.activeLayoutId}`}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center gap-2"
          >
            <span className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#38BDF8]/20 px-2.5 text-[11px] font-semibold text-[#38BDF8]">
              <IconLayers className="h-3 w-3" />
              <span>布局切换</span>
            </span>
            <span className="truncate text-[12px] font-medium text-[#F2F4F8]">
              {layoutNotice}
            </span>
          </motion.div>
        ) : hasHoldLayer ? (
          <motion.div
            key={`layer-${state.activeLayerId ?? state.activeLayerLabel}`}
            layout
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center gap-1.5"
          >
            <span
              title={state.activeLayerLabel ?? undefined}
              className="flex h-6 max-w-[96px] shrink-0 items-center gap-1 rounded-full bg-[#3B82F6] px-2 text-[11px] font-semibold text-white"
            >
              <IconLayers className="h-3 w-3 shrink-0" />
              <span className="truncate">{state.activeLayerLabel}</span>
            </span>

            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              {visibleHints.length > 0 ? (
                visibleHints.map((hint) => (
                  <motion.span
                    key={`${hint.key}-${hint.label}`}
                    layout
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={SPRING_SNAPPY}
                    className="flex min-w-0 shrink items-center gap-1 rounded-full bg-[#282A2E]/95 px-1.5 py-0.5 text-[10px]"
                  >
                    <span className="shrink-0 font-mono font-semibold text-[#60A5FA]">
                      {hint.key}
                    </span>
                    <span className="max-w-[52px] truncate text-[#D5DAE3]">
                      {hint.label}
                    </span>
                  </motion.span>
                ))
              ) : (
                <span className="truncate text-[11.5px] text-[#A1A7B3]">
                  {slotTitle}
                </span>
              )}
            </div>

            {hiddenHintCount > 0 && visibleHints.length > 0 && (
              <span className="shrink-0 rounded-full bg-[#282A2E]/80 px-1.5 py-0.5 text-[10px] font-medium text-[#A1A7B3]">
                +{hiddenHintCount}
              </span>
            )}

            <CursorLockIndicator active={lock.active} short={lock.short} title={lock.title} />
          </motion.div>
        ) : (
          <motion.div
            key={`mode-${state.mode}`}
            layout
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={SPRING_EXPRESSIVE}
            className="flex w-full min-w-0 items-center justify-between gap-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold ${modeSpec.pillClass}`}
              >
                {state.mode === "anchor" && <IconColorWheel className="h-3.5 w-3.5" />}
                {state.mode === "cursor" && <IconCursor className="h-3 w-3" />}
                {state.mode === "suspended" && <IconPause className="h-3 w-3" />}
                {state.mode === "idle" && (
                  <span className={`h-1.5 w-1.5 rounded-full ${modeSpec.dotClass}`} />
                )}
                <span>{modeSpec.label}</span>
              </span>

              <span className="truncate text-[12px] font-medium tracking-tight text-[#F2F4F8]">
                {slotTitle}
              </span>
              {nonDefaultLayoutLabel && state.mode === "anchor" && (
                <span
                  title={`当前布局：${nonDefaultLayoutLabel}`}
                  className="max-w-[74px] shrink-0 truncate rounded-full bg-[#282A2E]/90 px-2 py-0.5 text-[10px] font-medium text-[#93C5FD]"
                >
                  {nonDefaultLayoutLabel}
                </span>
              )}
            </div>

            <CursorLockIndicator active={lock.active} short={lock.short} title={lock.title} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function CursorLockIndicator({
  active,
  short,
  title,
}: {
  active: boolean;
  short: string;
  title: string;
}) {
  return (
    <motion.div
      layout
      title={title}
      animate={{
        backgroundColor: active ? "rgba(59, 130, 246, 0.22)" : "rgba(40, 42, 46, 0.72)",
      }}
      transition={SPRING_SNAPPY}
      className="flex h-6 shrink-0 items-center gap-1 rounded-full px-1.5"
    >
      <motion.span
        animate={
          active
            ? { scale: [1, 1.25, 1], opacity: [1, 0.7, 1] }
            : { scale: 1, opacity: 0.45 }
        }
        transition={
          active
            ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" }
            : SPRING_SNAPPY
        }
        className={`h-2 w-2 rounded-full ${active ? "bg-[#3B82F6]" : "bg-[#6F7684]"}`}
      />
      {active && short && (
        <span className="font-mono text-[10px] font-semibold text-[#60A5FA]">
          {short}
        </span>
      )}
    </motion.div>
  );
}

export function HudWindow() {
  const { state, ready } = useRuntimeState();
  const { alert } = useWatchdogAlert(4200);
  const preview = isMockMode();

  if (!preview) {
    // Real Tauri transparent overlay window (360x48px, click-through):
    // Keep DOM empty when Resolve is unfocused and neither calibrating nor alerting.
    const shouldRender =
      ready &&
      (state.isResolveFocused ||
        state.mode === "calibrating" ||
        alert !== null);
    if (!shouldRender) {
      return null;
    }
    return (
      <div className="flex h-full w-full items-center justify-center overflow-hidden bg-transparent">
        <HudCapsule state={state} alert={alert} ready={ready} />
      </div>
    );
  }

  // Browser offline preview stage (shows exact 360x48 frame reference + Mock switcher)
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center gap-4 overflow-hidden bg-[#0E1014]">
      <div className="text-xs font-medium text-[#6F7684]">
        HUD 透明穿透浮窗预览（Tauri 实机尺寸 360 × 48 px）
      </div>
      <div className="flex h-[48px] w-[360px] items-center justify-center rounded-[24px] bg-[#16171A]/70 outline-1 outline-dashed outline-[#282A2E]">
        <HudCapsule state={state} alert={alert} ready={ready} />
      </div>
      <Suspense fallback={null}>
        <LazyMockControlBar windowLabel="hud" state={state} />
      </Suspense>
    </div>
  );
}
