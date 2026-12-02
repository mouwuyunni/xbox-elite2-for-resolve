import { useEffect, useState } from "react";
import type { InternalCommand, MacroStep, MouseButton } from "../../../../ipc";
import {
  INTERNAL_COMMAND_OPTIONS,
  keyboardEventToChord,
  MAX_MACRO_STEPS,
  MAX_WAIT_MS,
  MODIFIER_KEYS,
  PRIMARY_KEY_GROUPS,
  RESOLVE_CHORD_PRESETS,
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

function splitChordKeys(keys: string[]): { mods: string[]; primary: string } {
  const modSet = new Set(MODIFIER_KEYS.map((m) => m.toUpperCase()));
  const mods: string[] = [];
  let primary = "D";
  for (const raw of keys) {
    const upper = raw.trim().toUpperCase();
    const matchedMod = MODIFIER_KEYS.find((m) => m.toUpperCase() === upper);
    if (matchedMod && modSet.has(upper)) {
      if (!mods.includes(matchedMod)) mods.push(matchedMod);
    } else if (raw.trim()) {
      primary = raw.trim();
    }
  }
  return { mods, primary };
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
                  <input
                    type="number"
                    min={0}
                    max={MAX_WAIT_MS}
                    step={10}
                    value={step.ms}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const clamped = Number.isFinite(raw)
                        ? Math.max(0, Math.min(MAX_WAIT_MS, Math.round(raw)))
                        : 0;
                      updateStep(index, { type: "wait", ms: clamped });
                    }}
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
                  <input
                    type="number"
                    step={30}
                    value={step.delta}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      updateStep(index, {
                        type: "scroll",
                        delta: Number.isFinite(raw) ? Math.round(raw) : 120,
                      });
                    }}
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
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={step.pos.relX}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        const relX = Number.isFinite(val)
                          ? Math.max(0, Math.min(1, val))
                          : 0.5;
                        updateStep(index, {
                          ...step,
                          pos: { ...step.pos, relX },
                        });
                      }}
                      style={{
                        backgroundColor: "var(--m3-surface-recessed)",
                        color: "var(--m3-text)",
                      }}
                      className="w-[72px] rounded-[10px] px-2 py-1 font-mono outline-none"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span style={{ color: "var(--m3-text-subtle)" }}>Y</span>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={step.pos.relY}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        const relY = Number.isFinite(val)
                          ? Math.max(0, Math.min(1, val))
                          : 0.5;
                        updateStep(index, {
                          ...step,
                          pos: { ...step.pos, relY },
                        });
                      }}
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

  const toggleMod = (mod: string) => {
    const nextMods = mods.includes(mod)
      ? mods.filter((m) => m !== mod)
      : [...mods, mod];
    onChange([...nextMods, primary]);
  };

  const setPrimary = (nextPrimary: string) => {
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
