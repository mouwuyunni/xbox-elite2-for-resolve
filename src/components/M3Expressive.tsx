import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { SPRING_SNAPPY, SPRING_SPATIAL } from "../styles";

/**
 * Generates a smooth organic M3 Expressive scalloped / "Cookie" SVG path
 * using polar modulation `r(θ) = baseR + amp * cos(lobes * θ)`.
 */
function buildCookiePath(
  lobes = 10,
  baseR = 44,
  amp = 4.2,
  cx = 50,
  cy = 50,
  steps = 120
): string {
  const parts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const r = baseR + amp * Math.cos(lobes * theta);
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    parts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${parts.join(" ")} Z`;
}

const COOKIE_10_PATH = buildCookiePath(10, 44, 4.2);
const COOKIE_8_PATH = buildCookiePath(8, 43, 4.8);

interface M3CookieButtonProps {
  active: boolean;
  disabled?: boolean;
  size?: number;
  title?: string;
  onClick: () => void;
  children: ReactNode;
}

/**
 * 2025 Material 3 Expressive scalloped "Cookie" primary toggle button.
 * Gently rotates while active and springs playfully on press.
 */
export function M3CookieButton({
  active,
  disabled = false,
  size = 76,
  title,
  onClick,
  children,
}: M3CookieButtonProps) {
  return (
    <motion.button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title}
      onClick={onClick}
      whileHover={disabled ? undefined : { scale: 1.06 }}
      whileTap={disabled ? undefined : { scale: 0.92 }}
      transition={SPRING_SPATIAL}
      style={{ width: size, height: size }}
      className="relative inline-flex shrink-0 cursor-pointer items-center justify-center outline-none disabled:cursor-not-allowed disabled:opacity-55"
    >
      <motion.svg
        viewBox="0 0 100 100"
        animate={{ rotate: active ? 18 : 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="absolute inset-0 h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <path
          d={COOKIE_10_PATH}
          fill={active ? "var(--m3-primary)" : "var(--m3-warn-text)"}
          style={{
            filter: active
              ? "drop-shadow(0 8px 18px rgba(22, 119, 255, 0.34))"
              : "drop-shadow(0 8px 16px rgba(245, 158, 11, 0.28))",
            transition: "fill 220ms ease, filter 220ms ease",
          }}
        />
      </motion.svg>
      <span className="relative z-10 flex items-center justify-center text-white">
        {children}
      </span>
    </motion.button>
  );
}

/**
 * Small M3 Expressive 8-lobe scalloped decorative badge (e.g. mode glyph / emblem).
 */
export function M3ScallopBadge({
  children,
  tone = "neutral",
  size = 42,
}: {
  children: ReactNode;
  tone?: "neutral" | "primary";
  size?: number;
}) {
  return (
    <div
      style={{ width: size, height: size }}
      className="relative inline-flex shrink-0 items-center justify-center"
    >
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path
          d={COOKIE_8_PATH}
          fill={
            tone === "primary"
              ? "var(--m3-primary-container)"
              : "var(--m3-surface-recessed)"
          }
        />
      </svg>
      <span
        style={{
          color:
            tone === "primary"
              ? "var(--m3-on-primary-container)"
              : "var(--m3-text-muted)",
        }}
        className="relative z-10 flex items-center justify-center font-mono text-[12px] font-bold"
      >
        {children}
      </span>
    </div>
  );
}

interface M3WavyProgressBarProps {
  /** Completion percentage 0..100 */
  percent: number;
  /** Visual height in px (default 14) */
  height?: number;
}

/**
 * Authentic 2025 Material 3 Expressive Wavy Linear Progress Indicator:
 * crisp sine wave for filled progress + flat gapped track + trailing stop dot.
 */
export function M3WavyProgressBar({
  percent,
  height = 14,
}: M3WavyProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, percent));
  const width = 260;
  const midY = 7;
  const amp = 3.2;
  const wavelength = 16;
  const fillEndX = Math.max(0, (clamped / 100) * width);

  let wavePath = "";
  if (fillEndX > 2) {
    const step = 2;
    const pts: string[] = [];
    for (let x = 2; x <= fillEndX; x += step) {
      const y = midY + Math.sin((x / wavelength) * Math.PI * 2) * amp;
      pts.push(`${pts.length === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(2)}`);
    }
    if (fillEndX % step !== 0) {
      const y = midY + Math.sin((fillEndX / wavelength) * Math.PI * 2) * amp;
      pts.push(`L${fillEndX.toFixed(1)} ${y.toFixed(2)}`);
    }
    wavePath = pts.join(" ");
  }

  const trackStartX = Math.min(width - 6, fillEndX > 0 ? fillEndX + 8 : 2);
  const trackEndX = width - 8;

  return (
    <svg
      viewBox={`0 0 ${width} 14`}
      preserveAspectRatio="none"
      style={{ height }}
      className="w-full overflow-visible"
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {/* Flat inactive remaining track */}
      {clamped < 99 && trackEndX > trackStartX && (
        <line
          x1={trackStartX}
          y1={midY}
          x2={trackEndX}
          y2={midY}
          stroke="var(--m3-track)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}

      {/* Trailing stop indicator dot */}
      {clamped < 100 && (
        <circle
          cx={width - 2.5}
          cy={midY}
          r="2.2"
          fill="var(--m3-primary)"
          opacity="0.72"
        />
      )}

      {/* Expressive sine-wave filled progress */}
      {wavePath && (
        <path
          d={wavePath}
          fill="none"
          stroke="var(--m3-primary)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

interface M3SwitchProps {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: () => void;
}

/**
 * Plump 2025 Material 3 Expressive toggle switch (FlClash-style).
 */
export function M3Switch({
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}: M3SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      style={{
        backgroundColor: checked ? "var(--m3-primary)" : "var(--m3-track)",
      }}
      className="relative inline-flex h-[28px] w-[48px] shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 outline-none disabled:cursor-not-allowed disabled:opacity-45"
    >
      <motion.span
        layout
        transition={SPRING_SNAPPY}
        style={{
          marginLeft: checked ? "auto" : "0px",
          boxShadow: "0 1px 4px rgba(15, 23, 42, 0.22)",
        }}
        className="block h-[22px] w-[22px] rounded-full bg-white"
      />
    </button>
  );
}
