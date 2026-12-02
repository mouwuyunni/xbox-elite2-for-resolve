import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { HoldLayerConfig, TriggerConfig } from "../../../../ipc";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../../../../styles";
import { IconClose } from "../../../../components/Icons";
import {
  createDefaultTrigger,
  PADDLE_HINTS,
  XINPUT_BUTTON_CATALOG,
} from "./bindingUtils";
import { MacroStepEditor } from "./MacroStepEditor";

export interface BindingEditModalProps {
  open: boolean;
  mode: "create" | "edit";
  scopeLabel: string;
  allowHoldLayer: boolean;
  availableButtons: string[];
  initialKey: string;
  initialTrigger: TriggerConfig;
  onApply: (buttonKey: string, trigger: TriggerConfig) => void;
  onDelete?: () => void;
  onClose: () => void;
}

const TRIGGER_TYPES: Array<{ id: TriggerConfig["type"]; label: string }> = [
  { id: "instant", label: "瞬时触发" },
  { id: "tap_hold", label: "短按 / 长按" },
  { id: "momentary_toggle", label: "按住闪切" },
  { id: "hold_layer", label: "按住修饰层" },
];

export function BindingEditModal({
  open,
  mode,
  scopeLabel,
  allowHoldLayer,
  availableButtons,
  initialKey,
  initialTrigger,
  onApply,
  onDelete,
  onClose,
}: BindingEditModalProps) {
  const [buttonKey, setButtonKey] = useState(initialKey);
  const [trigger, setTrigger] = useState<TriggerConfig>(initialTrigger);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setButtonKey(initialKey);
    setTrigger(structuredClone(initialTrigger));
    setError(null);
  }, [open, initialKey, initialTrigger]);

  const visibleTriggerTypes = allowHoldLayer
    ? TRIGGER_TYPES
    : TRIGGER_TYPES.filter((t) => t.id !== "hold_layer");

  const handleSwitchType = (nextType: TriggerConfig["type"]) => {
    if (nextType === trigger.type) return;
    setTrigger(createDefaultTrigger(nextType, trigger));
    setError(null);
  };

  const handleApply = () => {
    const trimmedKey = buttonKey.trim().toUpperCase();
    if (!trimmedKey) {
      setError("请选择要绑定的手柄按键");
      return;
    }
    if (trigger.type === "tap_hold" && (!Number.isFinite(trigger.holdMs) || trigger.holdMs <= 0)) {
      setError("长按阈值必须大于 0 ms");
      return;
    }
    if (trigger.type === "hold_layer" && !trigger.layerId.trim()) {
      setError("修饰层 ID 不能为空");
      return;
    }
    if (trigger.type === "hold_layer" && !trigger.layerLabel.trim()) {
      setError("修饰层名称不能为空");
      return;
    }
    onApply(trimmedKey, trigger);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          style={{ backgroundColor: "var(--m3-scrim)" }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={SPRING_EXPRESSIVE}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              boxShadow: "var(--m3-float-shadow)",
              color: "var(--m3-text)",
            }}
            className="flex max-h-[86vh] w-full max-w-[660px] flex-col overflow-hidden rounded-[28px]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-[17px] font-bold tracking-tight">
                    {mode === "create" ? "新增按键映射" : `编辑按键：${buttonKey}`}
                  </h3>
                  <span
                    style={{
                      backgroundColor: "var(--m3-primary-container)",
                      color: "var(--m3-on-primary-container)",
                    }}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {scopeLabel}
                  </span>
                </div>
                <div
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="mt-0.5 text-[11.5px]"
                >
                  {PADDLE_HINTS[buttonKey]
                    ? `精英二代 ${PADDLE_HINTS[buttonKey]} · 所有修改将在主页面点击「保存并热更新」后生效`
                    : "所有修改将在主页面点击「保存并热更新」后热更新至引擎"}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex h-8 w-8 items-center justify-center hover:opacity-85"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="m3-scroll flex flex-1 flex-col gap-4 overflow-y-auto px-6 pb-4">
              {/* Target button selector (create mode) */}
              {mode === "create" && (
                <div className="flex flex-col gap-1.5">
                  <label
                    style={{ color: "var(--m3-text-muted)" }}
                    className="text-[12px] font-semibold"
                  >
                    选择手柄按键（XInput）
                  </label>
                  <select
                    value={buttonKey}
                    onChange={(e) => setButtonKey(e.target.value)}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text)",
                    }}
                    className="rounded-[14px] px-3.5 py-2 text-[12.5px] font-semibold outline-none"
                  >
                    {availableButtons.map((id) => {
                      const item = XINPUT_BUTTON_CATALOG.find((b) => b.id === id);
                      return (
                        <option key={id} value={id}>
                          {id}
                          {item?.paddleHint ? `（${item.paddleHint}）` : item && item.label !== id ? ` · ${item.label}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {/* Trigger type connected buttons */}
              <div className="flex flex-col gap-1.5">
                <span
                  style={{ color: "var(--m3-text-muted)" }}
                  className="text-[12px] font-semibold"
                >
                  触发器类型
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {visibleTriggerTypes.map((t) => {
                    const active = trigger.type === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-active={active ? "true" : "false"}
                        onClick={() => handleSwitchType(t.id)}
                        style={{
                          backgroundColor: active
                            ? "var(--m3-primary)"
                            : "var(--m3-surface-recessed)",
                          color: active
                            ? "var(--m3-on-primary)"
                            : "var(--m3-text-muted)",
                        }}
                        className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Trigger-specific editors */}
              {trigger.type === "instant" && (
                <MacroStepEditor
                  title="按下即执行动作（action）"
                  hint="留空可作为修饰层内的「锁定防误触」占位"
                  steps={trigger.action}
                  onChange={(action) => setTrigger({ type: "instant", action })}
                />
              )}

              {trigger.type === "tap_hold" && (
                <div className="flex flex-col gap-3">
                  <div
                    style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] px-4 py-3"
                  >
                    <div>
                      <div className="text-[12.5px] font-semibold">长按判定阈值</div>
                      <div
                        style={{ color: "var(--m3-text-subtle)" }}
                        className="text-[11px]"
                      >
                        按住超过此时长触发长按动作或进入长按修饰层
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={100}
                        max={800}
                        step={20}
                        value={Math.min(800, Math.max(100, trigger.holdMs))}
                        onChange={(e) =>
                          setTrigger({ ...trigger, holdMs: Number(e.target.value) })
                        }
                        className="w-[120px]"
                      />
                      <span
                        style={{ color: "var(--m3-primary)" }}
                        className="w-[54px] text-right font-mono text-[12.5px] font-bold"
                      >
                        {trigger.holdMs}ms
                      </span>
                    </div>
                  </div>

                  <MacroStepEditor
                    title="短按动作（onTap）"
                    steps={trigger.onTap}
                    onChange={(onTap) => setTrigger({ ...trigger, onTap })}
                  />

                  <MacroStepEditor
                    title="长按动作（onHold）"
                    hint={
                      trigger.onHoldLayer
                        ? `提示：该按键同时挂载了长按修饰层「${trigger.onHoldLayer.layerLabel}」，此动作将在入层前执行`
                        : undefined
                    }
                    steps={trigger.onHold}
                    onChange={(onHold) => setTrigger({ ...trigger, onHold })}
                  />

                  <MacroStepEditor
                    title="双击动作（onDoubleTap，可选）"
                    hint="留空则不启用双击分支，减少短按延迟"
                    steps={trigger.onDoubleTap ?? []}
                    onChange={(steps) =>
                      setTrigger({
                        ...trigger,
                        onDoubleTap: steps.length > 0 ? steps : undefined,
                      })
                    }
                  />

                  {trigger.onHoldLayer && (
                    <div
                      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                      className="flex items-center justify-between rounded-[16px] px-4 py-2.5 text-[11.5px]"
                    >
                      <span>
                        已挂载长按修饰层：
                        <strong className="ml-1">
                          {trigger.onHoldLayer.layerLabel}
                        </strong>{" "}
                        <span
                          style={{ color: "var(--m3-text-subtle)" }}
                          className="font-mono"
                        >
                          ({trigger.onHoldLayer.layerId})
                        </span>
                      </span>
                      <span style={{ color: "var(--m3-text-subtle)" }}>
                        可在顶部分层标签中编辑其层内键位
                      </span>
                    </div>
                  )}
                </div>
              )}

              {trigger.type === "momentary_toggle" && (
                <div className="flex flex-col gap-3">
                  <MacroStepEditor
                    title="按下时触发（onPress）"
                    hint="例如全屏对比时扣住 RT 发送 Ctrl+D"
                    steps={trigger.onPress}
                    onChange={(onPress) => setTrigger({ ...trigger, onPress })}
                  />
                  <MacroStepEditor
                    title="松开时还原（onRelease）"
                    hint="松开按键或看门狗中断时自动发送"
                    steps={trigger.onRelease}
                    onChange={(onRelease) => setTrigger({ ...trigger, onRelease })}
                  />
                </div>
              )}

              {trigger.type === "hold_layer" && (
                <HoldLayerMetaEditor
                  layer={trigger}
                  onChange={(nextLayer) => setTrigger(nextLayer)}
                />
              )}

              {error && (
                <div
                  style={{
                    backgroundColor: "var(--m3-danger-bg)",
                    color: "var(--m3-danger-text)",
                  }}
                  className="rounded-[14px] px-3.5 py-2 text-[12px] font-semibold"
                >
                  {error}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-6 py-4">
              <div>
                {mode === "edit" && onDelete && (
                  <button
                    type="button"
                    onClick={onDelete}
                    style={{
                      backgroundColor: "var(--m3-danger-bg)",
                      color: "var(--m3-danger-text)",
                    }}
                    className="m3-morph-pill px-3.5 py-1.5 text-[12px] font-semibold"
                  >
                    删除此绑定
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold"
                >
                  取消
                </button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={handleApply}
                  style={{
                    backgroundColor: "var(--m3-primary)",
                    color: "var(--m3-on-primary)",
                  }}
                  className="m3-morph-pill px-5 py-1.5 text-[12px] font-semibold"
                >
                  应用到草稿
                </motion.button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function HoldLayerMetaEditor({
  layer,
  onChange,
}: {
  layer: HoldLayerConfig;
  onChange: (next: HoldLayerConfig) => void;
}) {
  const scalePct = Math.round((layer.sensitivityScale ?? 1) * 100);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span
            style={{ color: "var(--m3-text-muted)" }}
            className="text-[11.5px] font-semibold"
          >
            修饰层显示名（HUD 展示）
          </span>
          <input
            type="text"
            value={layer.layerLabel}
            onChange={(e) => onChange({ ...layer, layerLabel: e.target.value })}
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="rounded-[14px] px-3 py-2 text-[12.5px] font-medium outline-none"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span
            style={{ color: "var(--m3-text-muted)" }}
            className="text-[11.5px] font-semibold"
          >
            修饰层 ID
          </span>
          <input
            type="text"
            value={layer.layerId}
            onChange={(e) => onChange({ ...layer, layerId: e.target.value })}
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="rounded-[14px] px-3 py-2 font-mono text-[12px] outline-none"
          />
        </label>
      </div>

      <div
        style={{ backgroundColor: "var(--m3-surface-recessed)" }}
        className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] px-4 py-3"
      >
        <div>
          <div className="text-[12.5px] font-semibold">层内摇杆灵敏度系数</div>
          <div style={{ color: "var(--m3-text-subtle)" }} className="text-[11px]">
            例如 30% 可作为精调慢速档，100% 保持原速
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={10}
            max={200}
            step={5}
            value={Math.min(200, Math.max(10, scalePct))}
            onChange={(e) => {
              const pct = Number(e.target.value);
              onChange({
                ...layer,
                sensitivityScale: pct === 100 ? undefined : Number((pct / 100).toFixed(2)),
              });
            }}
            className="w-[120px]"
          />
          <span
            style={{ color: "var(--m3-primary)" }}
            className="w-[46px] text-right font-mono text-[12.5px] font-bold"
          >
            {scalePct}%
          </span>
        </div>
      </div>

      <div
        style={{ backgroundColor: "var(--m3-surface-recessed)" }}
        className="flex items-center justify-between rounded-[18px] px-4 py-3"
      >
        <div>
          <div className="text-[12.5px] font-semibold">锁定摇杆与扳机（防误触）</div>
          <div style={{ color: "var(--m3-text-subtle)" }} className="text-[11px]">
            开启后按住本层期间屏蔽摇杆/扳机移动，适合全屏检视对比
          </div>
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...layer, lockAxes: !layer.lockAxes })}
          style={
            layer.lockAxes
              ? {
                  backgroundColor: "var(--m3-primary)",
                  color: "var(--m3-on-primary)",
                }
              : {
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text-muted)",
                }
          }
          className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
        >
          {layer.lockAxes ? "已开启" : "已关闭"}
        </button>
      </div>

      <MacroStepEditor
        title="入层动作（onEnter，可选）"
        steps={layer.onEnter ?? []}
        onChange={(steps) =>
          onChange({ ...layer, onEnter: steps.length > 0 ? steps : undefined })
        }
      />

      <MacroStepEditor
        title="出层还原（onExit，可选）"
        steps={layer.onExit ?? []}
        onChange={(steps) =>
          onChange({ ...layer, onExit: steps.length > 0 ? steps : undefined })
        }
      />
    </div>
  );
}
