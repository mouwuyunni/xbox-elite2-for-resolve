import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  formatSlotSensitivityScale,
  normalizeSlotSensitivityEdit,
  SLOT_SENSITIVITY_MAX,
  SLOT_SENSITIVITY_MIN,
  SLOT_SENSITIVITY_PRESETS,
  SLOT_SENSITIVITY_STEP,
} from "./calibrationUtils";

interface SlotSensitivityControlProps {
  scale: number | undefined;
  disabled?: boolean;
  /**
   * "release" previews slider drag locally and commits once on pointer/key release (CalibrationView).
   * "immediate" updates draft state on every change (SlotManagerSection).
   */
  commitMode?: "release" | "immediate";
  compact?: boolean;
  onCommit: (nextScale: number | undefined) => void | Promise<boolean>;
}

export function SlotSensitivityControl({
  scale,
  disabled = false,
  commitMode = "immediate",
  compact = false,
  onCommit,
}: SlotSensitivityControlProps) {
  const actualValue =
    scale === undefined || !Number.isFinite(scale) ? 1.0 : scale;
  const [draftValue, setDraftValue] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const committedTargetRef = useRef<number | null>(null);
  const commitSeqRef = useRef(0);

  useEffect(() => {
    draftRef.current = null;
    committedTargetRef.current = null;
    setDraftValue(null);
  }, [scale]);

  const displayValue = draftValue ?? actualValue;
  const isExternalOutOfRange =
    displayValue > SLOT_SENSITIVITY_MAX + 1e-6 ||
    displayValue < SLOT_SENSITIVITY_MIN - 1e-6;
  const sliderValue = Math.min(
    SLOT_SENSITIVITY_MAX,
    Math.max(SLOT_SENSITIVITY_MIN, displayValue)
  );
  const sliderPct =
    ((sliderValue - SLOT_SENSITIVITY_MIN) /
      (SLOT_SENSITIVITY_MAX - SLOT_SENSITIVITY_MIN)) *
    100;

  const commitValue = (raw: number) => {
    const normalized = normalizeSlotSensitivityEdit(raw);
    const effectiveTarget = normalized ?? 1.0;
    const currentNormalized =
      scale === undefined || Math.abs(scale - 1) < 0.005 ? undefined : scale;
    if (
      normalized === currentNormalized ||
      (normalized !== undefined &&
        currentNormalized !== undefined &&
        Math.abs(normalized - currentNormalized) < 0.005)
    ) {
      draftRef.current = null;
      committedTargetRef.current = null;
      setDraftValue(null);
      return;
    }

    if (commitMode === "release") {
      // Guard against duplicate commit when onBlur fires right after onPointerUp
      if (
        committedTargetRef.current !== null &&
        Math.abs(committedTargetRef.current - effectiveTarget) < 0.005
      ) {
        return;
      }
      const seq = ++commitSeqRef.current;
      committedTargetRef.current = effectiveTarget;
      draftRef.current = null;
      // Keep draftValue displayed until `scale` prop updates or commit fails
      setDraftValue(effectiveTarget);
      const result = onCommit(normalized);
      if (
        typeof result === "object" &&
        result !== null &&
        typeof (result as PromiseLike<boolean>).then === "function"
      ) {
        void Promise.resolve(result)
          .then((ok) => {
            if (commitSeqRef.current !== seq) return;
            if (ok === false) {
              committedTargetRef.current = null;
              setDraftValue(null);
            }
          })
          .catch(() => {
            if (commitSeqRef.current !== seq) return;
            committedTargetRef.current = null;
            setDraftValue(null);
          });
      }
      return;
    }

    draftRef.current = null;
    setDraftValue(null);
    void onCommit(normalized);
  };

  const flushReleaseDraft = () => {
    if (commitMode !== "release" || draftRef.current === null) return;
    commitValue(draftRef.current);
  };

  const nudge = (delta: number) => {
    const base = isExternalOutOfRange ? sliderValue : displayValue;
    const snapped =
      Math.round((base + delta) / SLOT_SENSITIVITY_STEP) *
      SLOT_SENSITIVITY_STEP;
    commitValue(snapped);
  };

  const isDefault = Math.abs(displayValue - 1) < 0.005;

  return (
    <div
      style={
        {
          backgroundColor: compact
            ? "var(--m3-surface-card)"
            : "var(--m3-surface-recessed)",
          ...(compact ? { "--m3-slider-ring": "var(--m3-surface-card)" } : {}),
        } as CSSProperties
      }
      className={`flex flex-col gap-2 ${
        compact ? "rounded-[14px] px-3 py-2" : "rounded-[14px] px-3.5 py-2.5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            style={{ color: "var(--m3-text-subtle)" }}
            className="text-[10.5px] font-semibold"
          >
            单槽位灵敏度
          </span>
          {isExternalOutOfRange && (
            <span
              title="外部导入值（最高兼容 16×）；拖动滑块或点击快捷档将按 0.2× ~ 2.5× 调节"
              style={{
                backgroundColor: "var(--m3-warn-bg)",
                color: "var(--m3-warn-text)",
              }}
              className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
            >
              外部导入
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={disabled || (!isExternalOutOfRange && displayValue <= SLOT_SENSITIVITY_MIN + 1e-6)}
            title="微调 -0.05×"
            onClick={() => nudge(-SLOT_SENSITIVITY_STEP)}
            style={{
              backgroundColor: compact
                ? "var(--m3-surface-recessed)"
                : "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-bold hover:opacity-80 disabled:opacity-35"
          >
            -
          </button>
          <span
            style={{ color: "var(--m3-primary)" }}
            className="min-w-[44px] text-center font-mono text-[11px] font-bold tabular-nums"
          >
            {formatSlotSensitivityScale(displayValue)}
          </span>
          <button
            type="button"
            disabled={disabled || (!isExternalOutOfRange && displayValue >= SLOT_SENSITIVITY_MAX - 1e-6)}
            title="微调 +0.05×"
            onClick={() => nudge(SLOT_SENSITIVITY_STEP)}
            style={{
              backgroundColor: compact
                ? "var(--m3-surface-recessed)"
                : "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-bold hover:opacity-80 disabled:opacity-35"
          >
            +
          </button>
          {isDefault && (
            <span
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[9.5px]"
            >
              默认
            </span>
          )}
        </div>
      </div>

      {/* Fine-grained 0.2x ~ 2.5x slider (step 0.05x) */}
      <div className="flex items-center gap-2">
        <span
          style={{ color: "var(--m3-text-subtle)" }}
          className="font-mono text-[9.5px]"
        >
          {SLOT_SENSITIVITY_MIN.toFixed(1)}×
        </span>
        <input
          type="range"
          min={SLOT_SENSITIVITY_MIN}
          max={SLOT_SENSITIVITY_MAX}
          step={SLOT_SENSITIVITY_STEP}
          disabled={disabled}
          value={sliderValue}
          onChange={(e) => {
            const nextVal = Number(e.target.value);
            if (commitMode === "immediate") {
              commitValue(nextVal);
            } else {
              commitSeqRef.current += 1;
              committedTargetRef.current = null;
              draftRef.current = nextVal;
              setDraftValue(nextVal);
            }
          }}
          onPointerUp={flushReleaseDraft}
          onTouchEnd={flushReleaseDraft}
          onKeyUp={flushReleaseDraft}
          onBlur={flushReleaseDraft}
          style={{
            background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${sliderPct}%, var(--m3-track) ${sliderPct}%, var(--m3-track) 100%)`,
          }}
          className="m3-slider flex-1 disabled:opacity-45"
        />
        <span
          style={{ color: "var(--m3-text-subtle)" }}
          className="font-mono text-[9.5px]"
        >
          {SLOT_SENSITIVITY_MAX.toFixed(1)}×
        </span>
      </div>

      {/* Quick preset chips */}
      <div className="flex flex-wrap items-center gap-1">
        {SLOT_SENSITIVITY_PRESETS.map((preset) => {
          const active = Math.abs(displayValue - preset.value) < 0.01;
          return (
            <button
              key={preset.value}
              type="button"
              disabled={disabled}
              title={preset.hint}
              onClick={() => commitValue(preset.value)}
              style={
                active
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: compact
                        ? "var(--m3-surface-recessed)"
                        : "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors disabled:opacity-45"
            >
              {compact
                ? preset.label
                : preset.value === 0.4
                  ? "0.4× 压Offset"
                  : preset.value === 1.0
                    ? "1.0× 默认"
                    : preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
