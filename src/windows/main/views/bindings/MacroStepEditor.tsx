import { useEffect, useState, type CSSProperties } from "react";
import type { InternalCommand, MacroStep, MouseButton } from "../../../../ipc";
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

interface MacroStepEditorProps {
  title: string;
  hint?: string;
  steps: MacroStep[];
  onChange: (next: MacroStep[]) => void;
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

export interface BufferedNumberInputProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  onChange: (next: number) => void;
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
          return;
        }
        const clamped = clampVal(parsed);
        onChange(clamped);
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
}: MacroStepEditorProps) {
  const [capturingIndex, setCapturingIndex] = useState<number | null>(null);

  useEffect(() => {
    if (capturingIndex === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape" && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        setCapturingIndex(null);
        return;
      }
      const chord = keyboardEventToChord(event);
      if (!chord) return;
      const next = steps.map((step, i) =>
        i === capturingIndex ? ({ type: "keyChord", keys: chord } as MacroStep) : step
      );
      onChange(next);
      setCapturingIndex(null);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [capturingIndex, steps, onChange]);

  const updateStep = (index: number, nextStep: MacroStep) => {
    onChange(steps.map((s, i) => (i === index ? nextStep : s)));
  };

  const removeStep = (index: number) => {
    if (capturingIndex === index) setCapturingIndex(null);
    onChange(steps.filter((_, i) => i !== index));
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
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
                    onChange={(e) =>
                      updateStep(index, createDefaultStep(e.target.value as MacroStep["type"]))
                    }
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

              {step.type === "clickPoint" && (
                <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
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
                      className="w-[72px] rounded-[10px] px-2 py-1 font-mono outline-none"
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
                      className="w-[72px] rounded-[10px] px-2 py-1 font-mono outline-none"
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
                </div>
              )}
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

  useEffect(() => {
    if (!capturing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (
        event.key === "Escape" &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        setCapturing(false);
        return;
      }
      const chord = keyboardEventToChord(event);
      if (!chord) return;
      onChange(chord);
      setCapturing(false);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [capturing, onChange]);

  return (
    <KeyChordRow
      keys={keys}
      capturing={capturing}
      onToggleCapture={() => setCapturing((prev) => !prev)}
      onChange={onChange}
    />
  );
}

function KeyChordRow({
  keys,
  capturing,
  onToggleCapture,
  onChange,
}: {
  keys: string[];
  capturing: boolean;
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
