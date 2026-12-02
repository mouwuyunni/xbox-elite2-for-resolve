import { lazy, Suspense } from "react";
import { motion } from "framer-motion";
import { isMockMode, useRuntimeState, type RuntimeState } from "../../ipc";
import { SPRING_HALO } from "../../styles";

const LazyMockControlBar = lazy(() =>
  import("../../components/MockControlBar").then((m) => ({
    default: m.MockControlBar,
  }))
);

interface CursorHaloGraphicProps {
  state: RuntimeState;
}

/**
 * Pure 64x64px centered virtual cursor halo.
 * Outer ring stays within 52x52px so spring overshoot never clips inside 64x64.
 */
export function CursorHaloGraphic({ state }: CursorHaloGraphicProps) {
  const isPressed = Boolean(state.isVirtualMouseDown);
  const isEngaged = isPressed || state.cursorLockOwner !== "none";
  const isPrecision = Boolean(state.activeLayerLabel);
  const isWarn = state.uipiMismatch || state.mode === "suspended";

  const strokeColor = isWarn
    ? "#FBBF24"
    : isPressed
      ? "#60A5FA"
      : isPrecision
        ? "#38BDF8"
        : "#3B82F6";
  const glowColor = isWarn
    ? "rgba(251, 191, 36, 0.24)"
    : isPressed
      ? "rgba(96, 165, 250, 0.42)"
      : isPrecision
        ? "rgba(56, 189, 248, 0.28)"
        : "rgba(59, 130, 246, 0.30)";

  return (
    <div className="pointer-events-none relative flex h-[64px] w-[64px] items-center justify-center overflow-hidden bg-transparent">
      {/* Ambient soft radial aura */}
      <motion.div
        animate={{
          scale: isPressed ? 0.76 : isEngaged ? 0.84 : [0.95, 1.05, 0.95],
          opacity: isPressed ? 1 : isEngaged ? 0.9 : [0.55, 0.8, 0.55],
        }}
        transition={
          isEngaged
            ? SPRING_HALO
            : { duration: 2.2, repeat: Infinity, ease: "easeInOut" }
        }
        style={{
          background: `radial-gradient(circle, ${glowColor} 0%, rgba(59,130,246,0) 70%)`,
        }}
        className="absolute h-[52px] w-[52px] rounded-full"
      />

      {/* Main precision ring + cardinal ticks */}
      <motion.svg
        width="52"
        height="52"
        viewBox="0 0 52 52"
        fill="none"
        animate={{
          scale: isPressed ? 0.78 : isEngaged ? 0.85 : isPrecision ? 0.92 : 1,
          rotate: isPrecision ? 45 : 0,
        }}
        transition={SPRING_HALO}
        className="relative"
      >
        {/* Outer translucent ring */}
        <circle
          cx="26"
          cy="26"
          r="18"
          stroke={strokeColor}
          strokeOpacity={isPressed ? 1 : isEngaged ? 0.95 : 0.78}
          strokeWidth={isPressed ? 2.5 : isEngaged ? 2.2 : 1.75}
        />

        {/* Secondary precision dashed ring when hold layer active */}
        <motion.circle
          cx="26"
          cy="26"
          r="12"
          stroke={strokeColor}
          strokeWidth="1.2"
          strokeDasharray="3 3"
          animate={{ opacity: isPrecision ? 0.85 : 0 }}
          transition={SPRING_HALO}
        />

        {/* Cardinal crosshair ticks */}
        <g stroke={strokeColor} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.88">
          <line x1="26" y1="4.5" x2="26" y2="9" />
          <line x1="26" y1="43" x2="26" y2="47.5" />
          <line x1="4.5" y1="26" x2="9" y2="26" />
          <line x1="43" y1="26" x2="47.5" y2="26" />
        </g>
      </motion.svg>

      {/* Center targeting micro-dot */}
      <motion.div
        animate={{
          scale: isPressed ? 1.4 : isEngaged ? 1.25 : 1,
          backgroundColor: isWarn ? "#FDE68A" : "#F2F4F8",
        }}
        transition={SPRING_HALO}
        style={{
          boxShadow: `0 0 8px ${strokeColor}`,
        }}
        className="absolute h-[5px] w-[5px] rounded-full"
      />
    </div>
  );
}

export function CursorHaloWindow() {
  const { state } = useRuntimeState();
  const preview = isMockMode();

  if (!preview) {
    // Real Tauri 64x64px transparent click-through overlay:
    // Avoid mounting the repeat: Infinity breathing graphic when not in cursor mode
    // so the hidden overlay window produces zero background rAF wakeups.
    if (state.mode !== "cursor") {
      return null;
    }
    return (
      <div className="flex h-full w-full items-center justify-center overflow-hidden bg-transparent">
        <CursorHaloGraphic state={state} />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center gap-4 overflow-hidden bg-[#0E1014]">
      <div className="text-xs font-medium text-[#6F7684]">
        Cursor Halo 光环浮窗预览（Tauri 实机固定 64 × 64 px）
      </div>
      <div className="flex h-[64px] w-[64px] items-center justify-center rounded-[16px] bg-[#16171A] outline-1 outline-dashed outline-[#282A2E]">
        <CursorHaloGraphic state={state} />
      </div>
      <Suspense fallback={null}>
        <LazyMockControlBar windowLabel="cursor-halo" state={state} />
      </Suspense>
    </div>
  );
}
