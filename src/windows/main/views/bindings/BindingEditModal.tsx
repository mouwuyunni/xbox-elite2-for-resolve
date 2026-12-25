import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ipc,
  isMockMode,
  mockBackend,
  useCoordPicked,
  type HoldLayerConfig,
  type RelativePoint,
  type RuntimeMode,
  type TriggerConfig,
} from "../../../../ipc";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../../../../styles";
import { IconClose, IconCrosshair } from "../../../../components/Icons";
import {
  MACRO_PICK_DISPLAY_LABEL,
  MACRO_PICK_PREFIX,
  setMacroCoordPickActive,
  type SlotCoordPreset,
} from "../../calibrationUtils";
import {
  createDefaultHoldLayerConfig,
  createDefaultTrigger,
  PADDLE_HINTS,
  XINPUT_BUTTON_CATALOG,
} from "./bindingUtils";
import { MacroStepEditor, type MacroCoordPickSupport } from "./MacroStepEditor";

export interface BindingEditModalProps {
  open: boolean;
  mode: "create" | "edit";
  scopeLabel: string;
  allowHoldLayer: boolean;
  availableButtons: string[];
  usedLayerIds?: ReadonlySet<string>;
  runtimeMode?: RuntimeMode;
  slotCoordPresets?: SlotCoordPreset[];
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

interface ActiveMacroPick {
  pickKey: string;
  targetId: string;
  onPicked: (pos: RelativePoint) => void;
  sawCalibrating: boolean;
}

export function BindingEditModal({
  open,
  mode,
  scopeLabel,
  allowHoldLayer,
  availableButtons,
  usedLayerIds,
  runtimeMode = "idle",
  slotCoordPresets = [],
  initialKey,
  initialTrigger,
  onApply,
  onDelete,
  onClose,
}: BindingEditModalProps) {
  const [buttonKey, setButtonKey] = useState(initialKey);
  const [trigger, setTrigger] = useState<TriggerConfig>(initialTrigger);
  const [error, setError] = useState<string | null>(null);
  const [activePickKey, setActivePickKey] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const savedHoldLayerRef = useRef<HoldLayerConfig | undefined>(undefined);
  const activePickRef = useRef<ActiveMacroPick | null>(null);
  const externalExitTimerRef = useRef<number | null>(null);
  const pickSeqRef = useRef(0);
  const pickSessionRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const runtimeModeRef = useRef<RuntimeMode>(runtimeMode);
  runtimeModeRef.current = runtimeMode;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const clearExternalExitTimer = useCallback(() => {
    if (externalExitTimerRef.current !== null) {
      window.clearTimeout(externalExitTimerRef.current);
      externalExitTimerRef.current = null;
    }
  }, []);

  const isWaitingResolvePick =
    runtimeMode === "calibrating" || activePickKey !== null;
  const isWaitingResolvePickRef = useRef(isWaitingResolvePick);
  isWaitingResolvePickRef.current = isWaitingResolvePick;

  const handleCancelCoordPick = useCallback(async () => {
    const hadLocalPick = activePickRef.current !== null;
    clearExternalExitTimer();
    pickSessionRef.current += 1;
    activePickRef.current = null;
    setMacroCoordPickActive(false);
    setActivePickKey(null);
    setPickError(null);
    if (hadLocalPick || runtimeModeRef.current === "calibrating") {
      try {
        await ipc.cancelCoordPick();
      } catch {
        // Ignore if backend already exited calibrating
      }
    }
  }, [clearExternalExitTimer]);

  const handleStartCoordPick = useCallback(
    async (pickKey: string, onPicked: (pos: RelativePoint) => void) => {
      clearExternalExitTimer();
      const session = ++pickSessionRef.current;
      const targetId = `${MACRO_PICK_PREFIX}${Date.now().toString(36)}_${++pickSeqRef.current}`;
      setPickError(null);
      activePickRef.current = {
        pickKey,
        targetId,
        onPicked,
        sawCalibrating: runtimeModeRef.current === "calibrating",
      };
      setMacroCoordPickActive(true);
      setActivePickKey(pickKey);
      try {
        await ipc.startCoordPick(targetId, MACRO_PICK_DISPLAY_LABEL);
        if (pickSessionRef.current !== session) {
          if (activePickRef.current === null) {
            setMacroCoordPickActive(false);
            void ipc.cancelCoordPick().catch(() => {});
          }
          return;
        }
        if (!openRef.current) {
          activePickRef.current = null;
          setMacroCoordPickActive(false);
          setActivePickKey(null);
          void ipc.cancelCoordPick().catch(() => {});
          return;
        }
      } catch (err) {
        if (pickSessionRef.current !== session) return;
        activePickRef.current = null;
        setMacroCoordPickActive(false);
        setActivePickKey(null);
        setPickError(err instanceof Error ? err.message : String(err));
      }
    },
    [clearExternalExitTimer]
  );

  const handleRequestClose = useCallback(() => {
    if (
      activePickRef.current !== null ||
      runtimeModeRef.current === "calibrating"
    ) {
      void handleCancelCoordPick();
    }
    onCloseRef.current();
  }, [handleCancelCoordPick]);

  useCoordPicked((result) => {
    const current = activePickRef.current;
    if (!current || result.targetId !== current.targetId) return;
    clearExternalExitTimer();
    const relX = Number(Math.min(1, Math.max(0, result.relX)).toFixed(4));
    const relY = Number(Math.min(1, Math.max(0, result.relY)).toFixed(4));
    activePickRef.current = null;
    setMacroCoordPickActive(false);
    setActivePickKey(null);
    setPickError(null);
    current.onPicked({ relX, relY });
  });

  // Sync if backend exits calibrating externally (e.g. Esc pressed while Resolve is focused)
  useEffect(() => {
    const current = activePickRef.current;
    if (!current) return;
    if (runtimeMode === "calibrating") {
      clearExternalExitTimer();
      current.sawCalibrating = true;
    } else if (current.sawCalibrating) {
      const expectedTargetId = current.targetId;
      clearExternalExitTimer();
      externalExitTimerRef.current = window.setTimeout(() => {
        externalExitTimerRef.current = null;
        if (activePickRef.current?.targetId === expectedTargetId) {
          activePickRef.current = null;
          setMacroCoordPickActive(false);
          setActivePickKey(null);
        }
      }, 120);
    }
  }, [runtimeMode, clearExternalExitTimer]);

  useEffect(() => {
    if (!open) {
      if (
        activePickRef.current !== null ||
        runtimeModeRef.current === "calibrating"
      ) {
        void handleCancelCoordPick();
      } else {
        setMacroCoordPickActive(false);
      }
      return;
    }
    setButtonKey(initialKey);
    const cloned = structuredClone(initialTrigger);
    setTrigger(cloned);
    savedHoldLayerRef.current =
      cloned.type === "hold_layer"
        ? structuredClone(cloned)
        : cloned.type === "tap_hold" && cloned.onHoldLayer
          ? structuredClone(cloned.onHoldLayer)
          : undefined;
    setError(null);
    setPickError(null);
  }, [open, initialKey, initialTrigger, handleCancelCoordPick]);

  // Cancel any in-flight pick on unmount
  useEffect(() => {
    return () => {
      clearExternalExitTimer();
      setMacroCoordPickActive(false);
      if (
        activePickRef.current !== null ||
        runtimeModeRef.current === "calibrating"
      ) {
        pickSessionRef.current += 1;
        activePickRef.current = null;
        void ipc.cancelCoordPick().catch(() => {});
      }
    };
  }, [clearExternalExitTimer]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (isWaitingResolvePickRef.current) {
        event.stopImmediatePropagation();
        void handleCancelCoordPick();
        return;
      }
      handleRequestClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, handleCancelCoordPick, handleRequestClose]);

  const makeCoordPickSupport = (editorId: string): MacroCoordPickSupport => ({
    editorId,
    activePickKey,
    slotCoordPresets,
    onStartCoordPick: (pickKey, onPicked) => {
      void handleStartCoordPick(pickKey, onPicked);
    },
    onCancelCoordPick: () => {
      void handleCancelCoordPick();
    },
  });

  const visibleTriggerTypes = allowHoldLayer
    ? TRIGGER_TYPES
    : TRIGGER_TYPES.filter((t) => t.id !== "hold_layer");

  const handleSwitchType = (nextType: TriggerConfig["type"]) => {
    if (nextType === trigger.type) return;
    if (isWaitingResolvePickRef.current) {
      void handleCancelCoordPick();
    }
    if (trigger.type === "hold_layer") {
      savedHoldLayerRef.current = structuredClone(trigger);
    } else if (trigger.type === "tap_hold" && trigger.onHoldLayer) {
      savedHoldLayerRef.current = structuredClone(trigger.onHoldLayer);
    }
    setTrigger(
      createDefaultTrigger(nextType, trigger, savedHoldLayerRef.current)
    );
    setError(null);
  };

  const validateLayerMeta = (layer: HoldLayerConfig): string | null => {
    const id = layer.layerId.trim();
    const label = layer.layerLabel.trim();
    if (!id) return "修饰层 ID 不能为空";
    if (usedLayerIds?.has(id)) {
      return `修饰层 ID「${id}」已被当前层的其他按键占用，请更换唯一 ID`;
    }
    if (!label) return "修饰层显示名称不能为空";
    return null;
  };

  const handleApply = () => {
    const trimmedKey = buttonKey.trim().toUpperCase();
    if (!trimmedKey) {
      setError("请选择要绑定的手柄按键");
      return;
    }
    if (
      trigger.type === "tap_hold" &&
      (!Number.isSafeInteger(trigger.holdMs) || trigger.holdMs <= 0)
    ) {
      setError("长按阈值必须为大于 0 ms 的整数");
      return;
    }
    if (trigger.type === "hold_layer") {
      const layerErr = validateLayerMeta(trigger);
      if (layerErr) {
        setError(layerErr);
        return;
      }
      if (isWaitingResolvePickRef.current) {
        void handleCancelCoordPick();
      }
      onApply(trimmedKey, {
        ...trigger,
        layerId: trigger.layerId.trim(),
        layerLabel: trigger.layerLabel.trim(),
      });
      return;
    }
    if (trigger.type === "tap_hold" && trigger.onHoldLayer) {
      const layerErr = validateLayerMeta(trigger.onHoldLayer);
      if (layerErr) {
        setError(layerErr);
        return;
      }
      if (isWaitingResolvePickRef.current) {
        void handleCancelCoordPick();
      }
      onApply(trimmedKey, {
        ...trigger,
        onHoldLayer: {
          ...trigger.onHoldLayer,
          layerId: trigger.onHoldLayer.layerId.trim(),
          layerLabel: trigger.onHoldLayer.layerLabel.trim(),
        },
      });
      return;
    }
    if (isWaitingResolvePickRef.current) {
      void handleCancelCoordPick();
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
          onClick={handleRequestClose}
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
                onClick={handleRequestClose}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex h-8 w-8 items-center justify-center hover:opacity-85"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {/* Active coordinate pick waiting banner (pinned above scroll body) */}
            <AnimatePresence>
              {isWaitingResolvePick && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={SPRING_EXPRESSIVE}
                  className="overflow-hidden px-6 pb-3"
                >
                  <div
                    style={{
                      backgroundColor: "var(--m3-primary-container)",
                      color: "var(--m3-on-primary-container)",
                    }}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-[18px] px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <motion.span
                        animate={{ scale: [1, 1.16, 1], opacity: [1, 0.55, 1] }}
                        transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                        style={{
                          backgroundColor: "var(--m3-primary)",
                          color: "var(--m3-on-primary)",
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      >
                        <IconCrosshair className="h-3.5 w-3.5" />
                      </motion.span>
                      <div>
                        <div className="text-[12.5px] font-bold">
                          正在等待点击 Resolve 窗口（按 Esc 取消拾取）
                        </div>
                        <div className="text-[11px] opacity-80">
                          切回 DaVinci Resolve 左键点击目标位置将自动回填坐标，按 Esc 仅取消本次拾取不会关闭弹窗
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isMockMode() && (
                        <button
                          type="button"
                          onClick={() => mockBackend.simulateCoordPick()}
                          style={{
                            backgroundColor: "var(--m3-primary)",
                            color: "var(--m3-on-primary)",
                          }}
                          className="m3-morph-pill px-3 py-1 text-[11px] font-semibold"
                        >
                          Mock 模拟拾取
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCancelCoordPick()}
                        style={{
                          backgroundColor: "var(--m3-surface-card)",
                          color: "var(--m3-text)",
                        }}
                        className="m3-morph-pill px-3 py-1 text-[11px] font-semibold"
                      >
                        取消拾取
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {pickError && (
              <div className="px-6 pb-2">
                <div
                  style={{
                    backgroundColor: "var(--m3-danger-bg)",
                    color: "var(--m3-danger-text)",
                  }}
                  className="rounded-[14px] px-3.5 py-2 text-[11.5px] font-semibold"
                >
                  启动坐标拾取失败：{pickError}
                </div>
              </div>
            )}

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
                  coordPick={makeCoordPickSupport("instant_action")}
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
                    <div className="flex items-center gap-2.5">
                      <div className="w-[132px]">
                        <input
                          type="range"
                          min={100}
                          max={800}
                          step={20}
                          value={Math.min(800, Math.max(100, trigger.holdMs))}
                          onChange={(e) =>
                            setTrigger({
                              ...trigger,
                              holdMs: Math.round(Number(e.target.value)),
                            })
                          }
                          style={{
                            background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${((Math.min(800, Math.max(100, trigger.holdMs)) - 100) / 700) * 100}%, var(--m3-track) ${((Math.min(800, Math.max(100, trigger.holdMs)) - 100) / 700) * 100}%, var(--m3-track) 100%)`,
                          }}
                          className="m3-slider"
                        />
                      </div>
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
                    coordPick={makeCoordPickSupport("tap_hold_onTap")}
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
                    coordPick={makeCoordPickSupport("tap_hold_onHold")}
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
                    coordPick={makeCoordPickSupport("tap_hold_onDoubleTap")}
                  />

                  {(allowHoldLayer || Boolean(trigger.onHoldLayer)) && (
                    <div
                      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                      className="flex flex-col gap-3 rounded-[18px] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[12.5px] font-semibold">
                            长按进入修饰层（onHoldLayer，可选）
                          </div>
                          <div
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[11px]"
                          >
                            按住达到阈值时进入专属子层（如长按 A 全屏检视），松手自动退层还原
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (trigger.onHoldLayer) {
                              if (isWaitingResolvePickRef.current) {
                                void handleCancelCoordPick();
                              }
                              savedHoldLayerRef.current = structuredClone(
                                trigger.onHoldLayer
                              );
                              const next = { ...trigger };
                              delete next.onHoldLayer;
                              setTrigger(next);
                            } else {
                              const nextLayer = createDefaultHoldLayerConfig(
                                savedHoldLayerRef.current
                              );
                              savedHoldLayerRef.current = nextLayer;
                              setTrigger({ ...trigger, onHoldLayer: nextLayer });
                            }
                          }}
                          style={
                            trigger.onHoldLayer
                              ? {
                                  backgroundColor: "var(--m3-primary)",
                                  color: "var(--m3-on-primary)",
                                }
                              : {
                                  backgroundColor: "var(--m3-surface-card)",
                                  color: "var(--m3-text-muted)",
                                }
                          }
                          className="m3-morph-pill px-3.5 py-1 text-[11.5px] font-semibold"
                        >
                          {trigger.onHoldLayer ? "已挂载修饰层" : "未启用"}
                        </button>
                      </div>

                      {trigger.onHoldLayer && (
                        <div
                          style={{ backgroundColor: "var(--m3-surface-card)" }}
                          className="rounded-[16px] p-3.5"
                        >
                          <HoldLayerMetaEditor
                            layer={trigger.onHoldLayer}
                            editorPrefix="tap_hold_layer"
                            makeCoordPickSupport={makeCoordPickSupport}
                            onChange={(nextLayer) => {
                              savedHoldLayerRef.current = nextLayer;
                              setTrigger({ ...trigger, onHoldLayer: nextLayer });
                            }}
                          />
                        </div>
                      )}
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
                    coordPick={makeCoordPickSupport("momentary_onPress")}
                  />
                  <MacroStepEditor
                    title="松开时还原（onRelease）"
                    hint="松开按键或看门狗中断时自动发送"
                    steps={trigger.onRelease}
                    onChange={(onRelease) => setTrigger({ ...trigger, onRelease })}
                    coordPick={makeCoordPickSupport("momentary_onRelease")}
                  />
                </div>
              )}

              {trigger.type === "hold_layer" && (
                <HoldLayerMetaEditor
                  layer={trigger}
                  editorPrefix="hold_layer"
                  makeCoordPickSupport={makeCoordPickSupport}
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
                    onClick={() => {
                      if (isWaitingResolvePickRef.current) {
                        void handleCancelCoordPick();
                      }
                      onDelete();
                    }}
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
                  onClick={handleRequestClose}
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
  editorPrefix,
  makeCoordPickSupport,
  onChange,
}: {
  layer: HoldLayerConfig;
  editorPrefix: string;
  makeCoordPickSupport: (editorId: string) => MacroCoordPickSupport;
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
        <div className="flex items-center gap-2.5">
          <div className="w-[132px]">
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
                  sensitivityScale:
                    pct === 100 ? undefined : Number((pct / 100).toFixed(2)),
                });
              }}
              style={{
                background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${((Math.min(200, Math.max(10, scalePct)) - 10) / 190) * 100}%, var(--m3-track) ${((Math.min(200, Math.max(10, scalePct)) - 10) / 190) * 100}%, var(--m3-track) 100%)`,
              }}
              className="m3-slider"
            />
          </div>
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
        coordPick={makeCoordPickSupport(`${editorPrefix}_onEnter`)}
      />

      <MacroStepEditor
        title="出层还原（onExit，可选）"
        steps={layer.onExit ?? []}
        onChange={(steps) =>
          onChange({ ...layer, onExit: steps.length > 0 ? steps : undefined })
        }
        coordPick={makeCoordPickSupport(`${editorPrefix}_onExit`)}
      />
    </div>
  );
}
