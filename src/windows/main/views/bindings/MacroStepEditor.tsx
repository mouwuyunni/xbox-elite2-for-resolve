import { useEffect, useRef, useState, type CSSProperties } from "react";
import type {
  InternalCommand,
  MacroStep,
  MouseButton,
  RelativePoint,
} from "../../../../ipc";
import { IconCrosshair } from "../../../../components/Icons";
import type { SlotCoordPreset } from "../../calibrationUtils";
import {
  INTERNAL_COMMAND_OPTIONS,
  keyboardEventToChord,
  MAX_MACRO_STEPS,
  MAX_WAIT_MS,
  MODIFIER_KEYS,
  PRIMARY_KEY_GROUPS,
  RESOLVE_CHORD_PRESETS,
  splitChordKeys,
} from "./bindingUtils";

export interface MacroCoordPickSupport {
  editorId: string;
  activePickKey: string | null;
  slotCoordPresets: SlotCoordPreset[];
  onStartCoordPick: (
    pickKey: string,
    onPicked: (pos: RelativePoint) => void
  ) => void;
  onCancelCoordPick: () => void;
}

interface MacroStepEditorProps {
  title: string;
  hint?: string;
  steps: MacroStep[];
  onChange: (next: MacroStep[]) => void;
  coordPick?: MacroCoordPickSupport;
}

const STEP_TYPE_LABELS: Record<MacroStep["type"], string> = {
  keyChord: "快捷键",
  internal: "内部指令",
  wait: "延时等待",
  scroll: "滚轮滚动",
  clickPoint: "点击坐标",
};

function createDefaultStep(type: MacroStep["type"]): MacroStep {
  switch (type) {
    case "keyChord":
      return { type: "keyChord", keys: ["Ctrl", "D"] };
    case "internal":
      return { type: "internal", command: "next_left_slot" };
    case "wait":
      return { type: "wait", ms: 80 };
    case "scroll":
      return { type: "scroll", delta: 120 };
    case "clickPoint":
      return { type: "clickPoint", pos: { relX: 0.5, relY: 0.5 }, button: "left" };
  }
}

const ALL_CATALOG_PRIMARY_KEYS = new Set(
  PRIMARY_KEY_GROUPS.flatMap((g) => g.keys)
);

/**
 * Module-level singleton coordinator ensuring only one keyboard shortcut recorder
 * can be active across the entire UI (macro steps, standalone slot repeat pickers, etc.).
 */
let activeCaptureToken: symbol | null = null;
let activeCaptureCancel: (() => void) | null = null;

function claimKeyboardCapture(token: symbol, cancel: () => void): void {
  if (activeCaptureToken && activeCaptureToken !== token && activeCaptureCancel) {
    const prevCancel = activeCaptureCancel;
    activeCaptureToken = null;
    activeCaptureCancel = null;
    prevCancel();
  }
  activeCaptureToken = token;
  activeCaptureCancel = cancel;
}

function releaseKeyboardCapture(token: symbol): void {
  if (activeCaptureToken === token) {
    activeCaptureToken = null;
    activeCaptureCancel = null;
  }
}

export interface BufferedNumberInputProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  onChange: (next: number) => void;
  onCommit?: (next: number) => void;
  style?: CSSProperties;
  className?: string;
}

export function BufferedNumberInput({
  value,
  min,
  max,
  step,
  integer = false,
  onChange,
  onCommit,
  style,
  className,
}: BufferedNumberInputProps) {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => String(value));

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  const clampVal = (raw: number): number => {
    let next = integer ? Math.round(raw) : raw;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return next;
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={focused ? text : String(value)}
      onFocus={() => {
        setFocused(true);
        setText(String(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const trimmed = raw.trim();
        if (
          !trimmed ||
          trimmed === "-" ||
          trimmed === "." ||
          trimmed === "-."
        ) {
          return;
        }
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) return;
        const candidate = integer ? Math.round(parsed) : parsed;
        if (
          (min === undefined || candidate >= min) &&
          (max === undefined || candidate <= max)
        ) {
          onChange(candidate);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = text.trim();
        const parsed = Number(trimmed);
        if (!trimmed || !Number.isFinite(parsed)) {
          setText(String(value));
          onCommit?.(value);
          return;
        }
        const clamped = clampVal(parsed);
        if (onCommit) {
          onCommit(clamped);
        } else {
          onChange(clamped);
        }
        setText(String(clamped));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
      style={style}
      className={className}
    />
  );
}

export function MacroStepEditor({
  title,
  hint,
  steps,
  onChange,
  coordPick,
}: MacroStepEditorProps) {
  const [capturingIndex, setCapturingIndex] = useState<number | null>(null);
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const captureTokenRef = useRef<symbol | null>(null);
  if (!captureTokenRef.current) {
    captureTokenRef.current = Symbol("macro-step-capture");
  }
  const captureBtnRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());

  const cancelIfEditorPicking = () => {
    if (
      coordPick?.activePickKey &&
      coordPick.activePickKey.startsWith(`${coordPick.editorId}:`)
    ) {
      coordPick.onCancelCoordPick();
    }
  };

  useEffect(() => {
    if (capturingIndex === null) return;
    const token = captureTokenRef.current!;
    claimKeyboardCapture(token, () => setCapturingIndex(null));

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (
        event.key === "Escape" &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        setCapturingIndex(null);
        return;
      }
      const chord = keyboardEventToChord(event);
      if (!chord) return;
      const latest = stepsRef.current;
      const next = latest.map((step, i) =>
        i === capturingIndex ? ({ type: "keyChord", keys: chord } as MacroStep) : step
      );
      onChangeRef.current(next);
      setCapturingIndex(null);
    };

    const handleOutside = (event: MouseEvent | FocusEvent) => {
      const target = event.target;
      const activeBtn = captureBtnRefs.current.get(capturingIndex);
      if (activeBtn && target instanceof Node && activeBtn.contains(target)) {
        return;
      }
      setCapturingIndex(null);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleOutside, true);
    window.addEventListener("focusin", handleOutside, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleOutside, true);
      window.removeEventListener("focusin", handleOutside, true);
      releaseKeyboardCapture(token);
    };
  }, [capturingIndex]);

  const updateStep = (index: number, nextStep: MacroStep) => {
    onChange(steps.map((s, i) => (i === index ? nextStep : s)));
  };

  const removeStep = (index: number) => {
    setCapturingIndex(null);
    cancelIfEditorPicking();
    onChange(steps.filter((_, i) => i !== index));
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setCapturingIndex(null);
    cancelIfEditorPicking();
    const next = [...steps];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  const addStep = (type: MacroStep["type"]) => {
    if (steps.length >= MAX_MACRO_STEPS) return;
    onChange([...steps, createDefaultStep(type)]);
  };

  const addPresetChord = (keys: string[]) => {
    if (steps.length >= MAX_MACRO_STEPS) return;
    onChange([...steps, { type: "keyChord", keys: [...keys] }]);
  };

  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="flex flex-col gap-3 rounded-[20px] p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[12.5px] font-semibold">{title}</div>
          {hint && (
            <div style={{ color: "var(--m3-text-subtle)" }} className="text-[11px]">
              {hint}
            </div>
          )}
        </div>
        <span
          style={{
            backgroundColor: "var(--m3-surface-card)",
            color:
              steps.length >= MAX_MACRO_STEPS
                ? "var(--m3-warn-text)"
                : "var(--m3-text-subtle)",
          }}
          className="rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold"
        >
          {steps.length} / {MAX_MACRO_STEPS} 步
        </span>
      </div>

      {steps.length === 0 ? (
        <div
          style={{
            backgroundColor: "var(--m3-surface-card)",
            color: "var(--m3-text-subtle)",
          }}
          className="rounded-[14px] px-3.5 py-3 text-center text-[11.5px]"
        >
          当前为空（无动作 / 锁定防误触）。点击下方按钮添加宏步骤。
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {steps.map((step, index) => (
            <div
              key={index}
              style={{ backgroundColor: "var(--m3-surface-card)" }}
              className="flex flex-col gap-2 rounded-[16px] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    style={{
                      backgroundColor: "var(--m3-primary-container)",
                      color: "var(--m3-on-primary-container)",
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] font-bold"
                  >
                    {index + 1}
                  </span>
                  <select
                    value={step.type}
                    onChange={(e) => {
                      setCapturingIndex(null);
                      cancelIfEditorPicking();
                      updateStep(index, createDefaultStep(e.target.value as MacroStep["type"]));
                    }}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text)",
                    }}
                    className="rounded-[10px] px-2.5 py-1 text-[11.5px] font-semibold outline-none"
                  >
                    {(Object.keys(STEP_TYPE_LABELS) as Array<MacroStep["type"]>).map(
                      (stepType) => (
                        <option key={stepType} value={stepType}>
                          {STEP_TYPE_LABELS[stepType]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveStep(index, -1)}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-[8px] px-2 py-0.5 text-[11px] font-semibold disabled:opacity-35"
                    title="上移"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-[8px] px-2 py-0.5 text-[11px] font-semibold disabled:opacity-35"
                    title="下移"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStep(index)}
                    style={{
                      backgroundColor: "var(--m3-danger-bg)",
                      color: "var(--m3-danger-text)",
                    }}
                    className="rounded-[8px] px-2 py-0.5 text-[11px] font-semibold"
                  >
                    删除
                  </button>
                </div>
              </div>

              {step.type === "keyChord" && (
                <KeyChordRow
                  keys={step.keys}
                  capturing={capturingIndex === index}
                  captureButtonRef={(el) => {
                    captureBtnRefs.current.set(index, el);
                  }}
                  onToggleCapture={() =>
                    setCapturingIndex((prev) => (prev === index ? null : index))
                  }
                  onChange={(keys) => updateStep(index, { type: "keyChord", keys })}
                />
              )}

              {step.type === "internal" && (
                <select
                  value={step.command}
                  onChange={(e) =>
                    updateStep(index, {
                      type: "internal",
                      command: e.target.value as InternalCommand,
                    })
                  }
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="w-full rounded-[12px] px-3 py-1.5 text-[12px] font-medium outline-none"
                >
                  {INTERNAL_COMMAND_OPTIONS.map((opt) => (
                    <option key={opt.command} value={opt.command}>
                      [{opt.group}] {opt.label} ({opt.command})
                    </option>
                  ))}
                </select>
              )}

              {step.type === "wait" && (
                <div className="flex flex-wrap items-center gap-2">
                  <BufferedNumberInput
                    min={0}
                    max={MAX_WAIT_MS}
                    step={10}
                    integer
                    value={step.ms}
                    onChange={(clamped) =>
                      updateStep(index, { type: "wait", ms: clamped })
                    }
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text)",
                    }}
                    className="w-[96px] rounded-[10px] px-2.5 py-1 font-mono text-[12px] outline-none"
                  />
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11.5px]"
                  >
                    ms（上限 {MAX_WAIT_MS}ms）
                  </span>
                  <div className="flex items-center gap-1">
                    {[40, 80, 150, 300].map((presetMs) => (
                      <button
                        key={presetMs}
                        type="button"
                        onClick={() => updateStep(index, { type: "wait", ms: presetMs })}
                        style={{
                          backgroundColor: "var(--m3-surface-recessed)",
                          color: "var(--m3-text-muted)",
                        }}
                        className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                      >
                        {presetMs}ms
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step.type === "scroll" && (
                <div className="flex flex-wrap items-center gap-2">
                  <BufferedNumberInput
                    min={-2147483648}
                    max={2147483647}
                    step={30}
                    integer
                    value={step.delta}
                    onChange={(delta) =>
                      updateStep(index, { type: "scroll", delta })
                    }
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text)",
                    }}
                    className="w-[96px] rounded-[10px] px-2.5 py-1 font-mono text-[12px] outline-none"
                  />
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11.5px]"
                  >
                    正数向上，负数向下（标准 1 格 = ±120）
                  </span>
                  <button
                    type="button"
                    onClick={() => updateStep(index, { type: "scroll", delta: 120 })}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                  >
                    +120
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStep(index, { type: "scroll", delta: -120 })}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                  >
                    -120
                  </button>
                </div>
              )}

              {step.type === "clickPoint" && (() => {
                const stepPickKey = coordPick
                  ? `${coordPick.editorId}:${index}`
                  : null;
                const isPickingThis = Boolean(
                  stepPickKey && coordPick?.activePickKey === stepPickKey
                );
                const presets = coordPick?.slotCoordPresets ?? [];

                return (
                  <div className="flex flex-col gap-2 text-[11.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1">
                        <span style={{ color: "var(--m3-text-subtle)" }}>X</span>
                        <BufferedNumberInput
                          min={0}
                          max={1}
                          step={0.01}
                          value={step.pos.relX}
                          onChange={(relX) =>
                            updateStep(index, {
                              ...step,
                              pos: { ...step.pos, relX },
                            })
                          }
                          style={{
                            backgroundColor: "var(--m3-surface-recessed)",
                            color: "var(--m3-text)",
                          }}
                          className="w-[74px] rounded-[10px] px-2 py-1 font-mono outline-none"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span style={{ color: "var(--m3-text-subtle)" }}>Y</span>
                        <BufferedNumberInput
                          min={0}
                          max={1}
                          step={0.01}
                          value={step.pos.relY}
                          onChange={(relY) =>
                            updateStep(index, {
                              ...step,
                              pos: { ...step.pos, relY },
                            })
                          }
                          style={{
                            backgroundColor: "var(--m3-surface-recessed)",
                            color: "var(--m3-text)",
                          }}
                          className="w-[74px] rounded-[10px] px-2 py-1 font-mono outline-none"
                        />
                      </label>
                      <select
                        value={step.button}
                        onChange={(e) =>
                          updateStep(index, {
                            ...step,
                            button: e.target.value as MouseButton,
                          })
                        }
                        style={{
                          backgroundColor: "var(--m3-surface-recessed)",
                          color: "var(--m3-text)",
                        }}
                        className="rounded-[10px] px-2.5 py-1 font-semibold outline-none"
                      >
                        <option value="left">鼠标左键</option>
                        <option value="middle">鼠标中键</option>
                      </select>

                      {coordPick && stepPickKey && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isPickingThis) {
                              coordPick.onCancelCoordPick();
                              return;
                            }
                            setCapturingIndex(null);
                            coordPick.onStartCoordPick(stepPickKey, (pickedPos) => {
                              const latest = stepsRef.current;
                              const currentStep = latest[index];
                              if (!currentStep || currentStep.type !== "clickPoint") {
                                return;
                              }
                              onChangeRef.current(
                                latest.map((s, i) =>
                                  i === index && s.type === "clickPoint"
                                    ? {
                                        ...s,
                                        pos: {
                                          relX: pickedPos.relX,
                                          relY: pickedPos.relY,
                                        },
                                      }
                                    : s
                                )
                              );
                            });
                          }}
                          style={
                            isPickingThis
                              ? {
                                  backgroundColor: "var(--m3-primary)",
                                  color: "var(--m3-on-primary)",
                                }
                              : {
                                  backgroundColor: "var(--m3-primary-container)",
                                  color: "var(--m3-on-primary-container)",
                                }
                          }
                          className="m3-morph-pill inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
                        >
                          <IconCrosshair
                            className={`h-3 w-3 ${isPickingThis ? "animate-pulse" : ""}`}
                          />
                          <span>
                            {isPickingThis ? "等待点击 Resolve (取消)" : "屏幕拾取"}
                          </span>
                        </button>
                      )}
                    </div>

                    {coordPick && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value=""
                          onChange={(e) => {
                            const preset = presets.find((p) => p.id === e.target.value);
                            if (!preset) return;
                            if (coordPick.activePickKey) {
                              coordPick.onCancelCoordPick();
                            }
                            updateStep(index, {
                              ...step,
                              pos: {
                                relX: preset.pos.relX,
                                relY: preset.pos.relY,
                              },
                            });
                          }}
                          style={{
                            backgroundColor: "var(--m3-surface-recessed)",
                            color:
                              presets.length > 0
                                ? "var(--m3-text)"
                                : "var(--m3-text-subtle)",
                          }}
                          className="min-w-[220px] flex-1 rounded-[10px] px-2.5 py-1 text-[11px] font-medium outline-none"
                        >
                          <option value="">
                            {presets.length > 0
                              ? "复用当前布局已标定槽位坐标..."
                              : "当前布局暂无已标定槽位坐标"}
                          </option>
                          {presets.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.label} ({(preset.pos.relX * 100).toFixed(1)}%,{" "}
                              {(preset.pos.relY * 100).toFixed(1)}%)
                            </option>
                          ))}
                        </select>
                        <span
                          style={{ color: "var(--m3-text-subtle)" }}
                          className="font-mono text-[10.5px]"
                        >
                          ({(step.pos.relX * 100).toFixed(1)}%,{" "}
                          {(step.pos.relY * 100).toFixed(1)}%)
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      {/* Add step bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(STEP_TYPE_LABELS) as Array<MacroStep["type"]>).map((t) => (
          <button
            key={t}
            type="button"
            disabled={steps.length >= MAX_MACRO_STEPS}
            onClick={() => addStep(t)}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text)",
            }}
            className="m3-morph-pill px-2.5 py-1 text-[11px] font-semibold hover:opacity-85 disabled:opacity-40"
          >
            + {STEP_TYPE_LABELS[t]}
          </button>
        ))}

        <select
          value=""
          disabled={steps.length >= MAX_MACRO_STEPS}
          onChange={(e) => {
            const idx = Number(e.target.value);
            if (Number.isInteger(idx) && RESOLVE_CHORD_PRESETS[idx]) {
              addPresetChord(RESOLVE_CHORD_PRESETS[idx].keys);
            }
          }}
          style={{
            backgroundColor: "var(--m3-primary-container)",
            color: "var(--m3-on-primary-container)",
          }}
          className="rounded-full px-2.5 py-1 text-[11px] font-semibold outline-none disabled:opacity-40"
        >
          <option value="">+ 达芬奇常用预设...</option>
          {RESOLVE_CHORD_PRESETS.map((preset, i) => (
            <option key={preset.label} value={i}>
              {preset.label} ({preset.keys.join("+")})
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function StandaloneKeyChordPicker({
  keys,
  onChange,
}: {
  keys: string[];
  onChange: (keys: string[]) => void;
}) {
  const [capturing, setCapturing] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const captureTokenRef = useRef<symbol | null>(null);
  if (!captureTokenRef.current) {
    captureTokenRef.current = Symbol("standalone-chord-capture");
  }
  const captureBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!capturing) return;
    const token = captureTokenRef.current!;
    claimKeyboardCapture(token, () => setCapturing(false));

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (
        event.key === "Escape" &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        setCapturing(false);
        return;
      }
      const chord = keyboardEventToChord(event);
      if (!chord) return;
      onChangeRef.current(chord);
      setCapturing(false);
    };

    const handleOutside = (event: MouseEvent | FocusEvent) => {
      const target = event.target;
      if (
        captureBtnRef.current &&
        target instanceof Node &&
        captureBtnRef.current.contains(target)
      ) {
        return;
      }
      setCapturing(false);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleOutside, true);
    window.addEventListener("focusin", handleOutside, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleOutside, true);
      window.removeEventListener("focusin", handleOutside, true);
      releaseKeyboardCapture(token);
    };
  }, [capturing]);

  return (
    <KeyChordRow
      keys={keys}
      capturing={capturing}
      captureButtonRef={(el) => {
        captureBtnRef.current = el;
      }}
      onToggleCapture={() => setCapturing((prev) => !prev)}
      onChange={onChange}
    />
  );
}

function KeyChordRow({
  keys,
  capturing,
  captureButtonRef,
  onToggleCapture,
  onChange,
}: {
  keys: string[];
  capturing: boolean;
  captureButtonRef?: (el: HTMLButtonElement | null) => void;
  onToggleCapture: () => void;
  onChange: (keys: string[]) => void;
}) {
  const { mods, primary } = splitChordKeys(keys);
  const isOutOfCatalog =
    primary.length > 0 && !ALL_CATALOG_PRIMARY_KEYS.has(primary);

  const toggleMod = (mod: string) => {
    const nextMods = mods.includes(mod)
      ? mods.filter((m) => m !== mod)
      : [...mods, mod];
    const nextKeys = primary ? [...nextMods, primary] : nextMods;
    if (nextKeys.length === 0) {
      // Never leave an invalid empty chord array
      onChange([primary || "Space"]);
      return;
    }
    onChange(nextKeys);
  };

  const setPrimary = (nextPrimary: string) => {
    if (!nextPrimary) {
      if (mods.length > 0) onChange([...mods]);
      return;
    }
    onChange([...mods, nextPrimary]);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {MODIFIER_KEYS.map((mod) => {
        const active = mods.includes(mod);
        return (
          <button
            key={mod}
            type="button"
            onClick={() => toggleMod(mod)}
            style={
              active
                ? {
                    backgroundColor: "var(--m3-primary)",
                    color: "var(--m3-on-primary)",
                  }
                : {
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text-muted)",
                  }
            }
            className="rounded-[10px] px-2.5 py-1 font-mono text-[11px] font-bold"
          >
            {mod}
          </button>
        );
      })}

      <span style={{ color: "var(--m3-text-subtle)" }} className="text-[11px]">
        +
      </span>

      <select
        value={primary}
        onChange={(e) => setPrimary(e.target.value)}
        style={{
          backgroundColor: "var(--m3-surface-recessed)",
          color: "var(--m3-text)",
        }}
        className="rounded-[10px] px-2.5 py-1 font-mono text-[11.5px] font-bold outline-none"
      >
        {mods.length > 0 && primary === "" && (
          <option value="">（仅修饰键）</option>
        )}
        {isOutOfCatalog && <option value={primary}>{primary}</option>}
        {PRIMARY_KEY_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.keys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <button
        ref={captureButtonRef}
        type="button"
        onClick={onToggleCapture}
        style={
          capturing
            ? {
                backgroundColor: "var(--m3-warn-bg)",
                color: "var(--m3-warn-text)",
              }
            : {
                backgroundColor: "var(--m3-tertiary-container)",
                color: "var(--m3-on-tertiary-container)",
              }
        }
        className="m3-morph-pill ml-auto px-2.5 py-1 text-[11px] font-semibold"
      >
        {capturing ? "请按键盘组合键 (Esc 取消)..." : "键盘录制"}
      </button>
    </div>
  );
}
