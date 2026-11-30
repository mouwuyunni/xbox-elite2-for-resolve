import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import type {
  AppProfile,
  HoldLayerConfig,
  InternalCommand,
  MacroStep,
  TriggerConfig,
} from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import { IconSearch } from "../../../components/Icons";

interface BindingsViewProps {
  profile: AppProfile | null;
}

type LayerTab = "base" | "ls_precision" | "fullscreen_inspect" | "cursor";

const LAYER_TABS: Array<{ id: LayerTab; label: string }> = [
  { id: "base", label: "默认层" },
  { id: "ls_precision", label: "LS 精调层" },
  { id: "fullscreen_inspect", label: "全屏检视层" },
  { id: "cursor", label: "虚拟光标覆写" },
];

const PADDLE_HINTS: Record<string, string> = {
  LB: "上排左背键",
  RB: "上排右背键",
  LS: "下排左背键",
  RS: "下排右背键",
};

const INTERNAL_LABELS: Record<InternalCommand, string> = {
  toggle_cursor_mode: "切换虚拟光标 / 调色锚点",
  prev_left_slot: "上一左摇杆槽位",
  next_left_slot: "下一左摇杆槽位",
  prev_right_slot: "上一右摇杆槽位",
  next_right_slot: "下一右摇杆槽位",
  prev_slot_page: "上一槽位页",
  next_slot_page: "下一槽位页",
  reset_active_slot: "重置当前激活槽位",
  toggle_suspend: "全局挂起 / 恢复",
  open_main_window: "呼出主配置台",
  mouse_left_hold: "鼠标左键按住",
  mouse_middle_click: "鼠标中键点击",
};

function summarizeSteps(steps: MacroStep[]): string {
  if (steps.length === 0) return "锁定 / 无动作";
  const parts = steps
    .filter((step) => step.type !== "wait")
    .map((step) => {
      switch (step.type) {
        case "keyChord":
          return step.keys.join("+");
        case "internal":
          return INTERNAL_LABELS[step.command] ?? step.command;
        case "clickPoint":
          return `点击 (${Math.round(step.pos.relX * 100)}%, ${Math.round(step.pos.relY * 100)}%)`;
        case "scroll":
          return step.delta > 0 ? `滚轮上 +${step.delta}` : `滚轮下 ${step.delta}`;
        default:
          return "";
      }
    });
  if (parts.length > 2 && parts.every((p) => p === parts[0])) {
    return `${parts[0]} × ${parts.length}`;
  }
  return parts.join(" → ");
}

function summarizeTrigger(trigger: TriggerConfig): {
  badge: string;
  summary: string;
} {
  switch (trigger.type) {
    case "instant":
      return {
        badge: "瞬时触发",
        summary: summarizeSteps(trigger.action),
      };
    case "tap_hold": {
      const tap =
        trigger.onTap.length > 0 ? `短按 ${summarizeSteps(trigger.onTap)}` : "";
      const hold = trigger.onHoldLayer
        ? `长按进入「${trigger.onHoldLayer.layerLabel}」`
        : trigger.onHold.length > 0
          ? `长按 ${summarizeSteps(trigger.onHold)}`
          : "";
      return {
        badge: `短/长按 ${trigger.holdMs}ms`,
        summary: [tap, hold].filter(Boolean).join(" · ") || "无动作",
      };
    }
    case "momentary_toggle":
      return {
        badge: "按住闪切",
        summary: `按住 ${summarizeSteps(trigger.onPress)}，松手还原`,
      };
    case "hold_layer":
      return {
        badge: "按住修饰层",
        summary: `${trigger.layerLabel}${
          trigger.sensitivityScale
            ? ` · 灵敏度 ${Math.round(trigger.sensitivityScale * 100)}%`
            : ""
        }`,
      };
  }
}

function findHoldLayer(
  profile: AppProfile | null,
  layerId: string
): HoldLayerConfig | null {
  if (!profile) return null;
  for (const trigger of Object.values(profile.bindings)) {
    if (trigger.type === "hold_layer" && trigger.layerId === layerId) {
      return trigger;
    }
    if (
      trigger.type === "tap_hold" &&
      trigger.onHoldLayer?.layerId === layerId
    ) {
      return trigger.onHoldLayer;
    }
  }
  return null;
}

export function BindingsView({ profile }: BindingsViewProps) {
  const [activeLayer, setActiveLayer] = useState<LayerTab>("base");
  const [query, setQuery] = useState("");

  const activeLayerMeta =
    activeLayer === "ls_precision" || activeLayer === "fullscreen_inspect"
      ? findHoldLayer(profile, activeLayer)
      : null;

  const rawEntries: Array<{ keyName: string; trigger: TriggerConfig; cursorOnly?: boolean }> =
    useMemo(() => {
      if (!profile) return [];
      if (activeLayer === "base") {
        return Object.entries(profile.bindings).map(([keyName, trigger]) => ({
          keyName,
          trigger,
        }));
      }
      if (activeLayer === "cursor") {
        return Object.entries(profile.cursorOverrides ?? {}).map(
          ([keyName, trigger]) => ({
            keyName,
            trigger,
            cursorOnly: true,
          })
        );
      }
      if (!activeLayerMeta) return [];
      const baseList = Object.entries(activeLayerMeta.overrides).map(
        ([keyName, trigger]) => ({ keyName, trigger })
      );
      const cursorList = Object.entries(activeLayerMeta.cursorOverrides ?? {}).map(
        ([keyName, trigger]) => ({ keyName, trigger, cursorOnly: true })
      );
      return [...baseList, ...cursorList];
    }, [profile, activeLayer, activeLayerMeta]);

  const filteredEntries = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return rawEntries;
    return rawEntries.filter((entry) => {
      const info = summarizeTrigger(entry.trigger);
      const paddle = PADDLE_HINTS[entry.keyName] ?? "";
      return (
        entry.keyName.toLowerCase().includes(trimmed) ||
        info.summary.toLowerCase().includes(trimmed) ||
        info.badge.toLowerCase().includes(trimmed) ||
        paddle.toLowerCase().includes(trimmed)
      );
    });
  }, [rawEntries, query]);

  return (
    <div className="flex flex-col gap-4">
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento flex flex-col gap-4 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold tracking-tight">
                精英二代背键与分层映射总览
              </h2>
              <span
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
              >
                上排背键 = LB/RB · 下排背键 = LS/RS
              </span>
            </div>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-1 text-[12px]"
            >
              硬件扫描码分步发送，规避中文输入法拦截；支持瞬时宏、短/长按与按住修饰层
            </p>
          </div>

          {/* Search box */}
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex items-center gap-2 rounded-full px-3.5 py-2"
          >
            <IconSearch
              style={{ color: "var(--m3-text-subtle)" }}
              className="h-3.5 w-3.5"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索键位或快捷键..."
              style={{ color: "var(--m3-text)" }}
              className="w-[160px] bg-transparent text-[12px] outline-none placeholder:opacity-60"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex flex-wrap items-center gap-1 rounded-full p-1"
          >
            {LAYER_TABS.map((tab) => {
              const active = tab.id === activeLayer;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveLayer(tab.id)}
                  style={{
                    color: active ? "var(--m3-on-primary)" : "var(--m3-text-muted)",
                  }}
                  className="relative rounded-full px-3.5 py-1 text-[11.5px] font-semibold transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="bindings-layer-pill"
                      transition={SPRING_SNAPPY}
                      style={{ backgroundColor: "var(--m3-primary)" }}
                      className="absolute inset-0 rounded-full"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <span
            style={{ color: "var(--m3-text-subtle)" }}
            className="text-[11.5px] font-medium"
          >
            共 {filteredEntries.length} 项绑定
          </span>
        </div>
      </motion.section>

      {activeLayerMeta && (
        <motion.div
          custom={1}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          style={{
            backgroundColor: "var(--m3-surface-card)",
            boxShadow: "var(--m3-card-shadow)",
            color: "var(--m3-text-muted)",
          }}
          className="flex flex-wrap items-center gap-3 rounded-[22px] px-5 py-3 text-[12px]"
        >
          <span
            style={{
              backgroundColor: "var(--m3-primary-container)",
              color: "var(--m3-on-primary-container)",
            }}
            className="rounded-full px-2.5 py-0.5 font-semibold"
          >
            {activeLayerMeta.layerLabel}
          </span>
          {activeLayerMeta.sensitivityScale !== undefined && (
            <span>
              摇杆灵敏度系数：
              <strong
                style={{ color: "var(--m3-text)" }}
                className="font-mono"
              >
                {Math.round(activeLayerMeta.sensitivityScale * 100)}%
              </strong>
            </span>
          )}
          {activeLayerMeta.lockAxes && (
            <span>
              轴锁定：
              <strong style={{ color: "var(--m3-text)" }}>开启（防误触）</strong>
            </span>
          )}
          {activeLayerMeta.onEnter && activeLayerMeta.onEnter.length > 0 && (
            <span>
              入层动作：
              <strong
                style={{ color: "var(--m3-text)" }}
                className="font-mono"
              >
                {summarizeSteps(activeLayerMeta.onEnter)}
              </strong>
            </span>
          )}
          {activeLayerMeta.onExit && activeLayerMeta.onExit.length > 0 && (
            <span>
              出层还原：
              <strong
                style={{ color: "var(--m3-text)" }}
                className="font-mono"
              >
                {summarizeSteps(activeLayerMeta.onExit)}
              </strong>
            </span>
          )}
        </motion.div>
      )}

      {filteredEntries.length === 0 ? (
        <div
          style={{ color: "var(--m3-text-subtle)" }}
          className="m3-bento p-8 text-center text-[13px]"
        >
          未找到匹配「{query}」的键位配置
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredEntries.map((entry, idx) => {
            const info = summarizeTrigger(entry.trigger);
            const paddleHint = PADDLE_HINTS[entry.keyName];
            return (
              <motion.div
                key={`${activeLayer}-${entry.keyName}-${entry.cursorOnly ? "cursor" : "std"}`}
                custom={idx % 6}
                variants={BENTO_CARD_VARIANTS}
                initial="initial"
                animate="animate"
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  boxShadow: "var(--m3-card-shadow)",
                }}
                className="flex flex-col justify-between gap-2.5 rounded-[22px] p-4 transition-transform duration-150 hover:-translate-y-0.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      style={{
                        backgroundColor: "var(--m3-primary-container)",
                        color: "var(--m3-on-primary-container)",
                      }}
                      className="rounded-[12px] px-2.5 py-1 font-mono text-[12px] font-bold"
                    >
                      {entry.keyName}
                    </span>
                    {paddleHint && (
                      <span
                        style={{
                          backgroundColor: "var(--m3-tertiary-container)",
                          color: "var(--m3-on-tertiary-container)",
                        }}
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      >
                        {paddleHint}
                      </span>
                    )}
                    {entry.cursorOnly && (
                      <span
                        style={{
                          backgroundColor: "var(--m3-cyan-bg)",
                          color: "var(--m3-cyan-text)",
                        }}
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      >
                        光标模式
                      </span>
                    )}
                  </div>
                  <span
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
                  >
                    {info.badge}
                  </span>
                </div>
                <div className="text-[12.5px] leading-relaxed font-medium">
                  {info.summary}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
