import type {
  AppProfile,
  InternalCommand,
  MacroStep,
  TelemetryFrame,
  TriggerConfig,
} from "../../../../ipc";
import type { DiscoveredHoldLayer } from "./bindingUtils";

export type LayerTab = "base" | "cursor" | `layer:${string}`;

export interface PaddleMeta {
  paddleCode: "P1" | "P2" | "P3" | "P4";
  positionLabel: string;
  shortLabel: string;
}

/**
 * Xbox Elite Series 2 firmware paddle mapping (front X-Ray perspective):
 * Upper-left P3 = LB, Upper-right P1 = RB, Lower-left P4 = LS, Lower-right P2 = RS.
 */
export const PADDLE_META: Record<string, PaddleMeta> = {
  LB: { paddleCode: "P3", positionLabel: "左上背键", shortLabel: "P3" },
  RB: { paddleCode: "P1", positionLabel: "右上背键", shortLabel: "P1" },
  LS: { paddleCode: "P4", positionLabel: "左下背键", shortLabel: "P4" },
  RS: { paddleCode: "P2", positionLabel: "右下背键", shortLabel: "P2" },
};

const COMPACT_INTERNAL_LABELS: Record<InternalCommand, string> = {
  toggle_cursor_mode: "切虚拟光标",
  prev_left_slot: "上一左槽位",
  next_left_slot: "下一左槽位",
  prev_right_slot: "上一右槽位",
  next_right_slot: "下一右槽位",
  prev_slot_page: "上一槽位页",
  next_slot_page: "下一槽位页",
  reset_active_slot: "重置当前槽位",
  toggle_suspend: "挂起/恢复",
  open_main_window: "呼出配置台",
  mouse_left_hold: "左键按住",
  mouse_middle_click: "鼠标中键",
  prev_layout: "上一布局",
  next_layout: "下一布局",
};

export interface ActionSummaryLine {
  tag: string;
  text: string;
  tone?: "default" | "accent" | "layer" | "locked" | "inherited" | "muted";
}

export interface CompactTriggerSummary {
  state: "bound" | "hold_layer" | "host_hold" | "locked" | "inherited" | "unbound";
  lines: ActionSummaryLine[];
}

export function normalizePressedButtons(
  frame: TelemetryFrame | null | undefined
): Set<string> {
  const out = new Set<string>();
  const raw = frame?.pressedButtons;
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (typeof item === "string") {
      const normalized = item.trim().toUpperCase();
      if (normalized) out.add(normalized);
    }
  }
  return out;
}

export function clampUnit(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function clampSignedUnit(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

export function compactSummarizeSteps(steps: MacroStep[]): string {
  if (steps.length === 0) return "锁定防误触";
  const parts = steps
    .filter((step) => step.type !== "wait")
    .map((step) => {
      switch (step.type) {
        case "keyChord":
          return step.keys.join("+");
        case "internal":
          return COMPACT_INTERNAL_LABELS[step.command] ?? step.command;
        case "clickPoint":
          return `点击(${Math.round(step.pos.relX * 100)}%,${Math.round(step.pos.relY * 100)}%)`;
        case "scroll":
          return step.delta > 0 ? `滚轮+${step.delta}` : `滚轮${step.delta}`;
        default:
          return "";
      }
    })
    .filter(Boolean);

  if (parts.length === 0) {
    const totalWait = steps.reduce(
      (sum, s) => sum + (s.type === "wait" ? s.ms : 0),
      0
    );
    return `延时 ${totalWait}ms`;
  }
  if (parts.length > 1 && parts.every((p) => p === parts[0])) {
    return `${parts[0]} ×${parts.length}`;
  }
  if (parts.length > 2) {
    return `${parts[0]} → ${parts[1]} +${parts.length - 2}`;
  }
  return parts.join(" → ");
}

export function summarizeCompactTrigger(
  trigger: TriggerConfig | undefined
): CompactTriggerSummary {
  if (!trigger) {
    return {
      state: "unbound",
      lines: [{ tag: "", text: "未绑定（点击添加）", tone: "muted" }],
    };
  }

  switch (trigger.type) {
    case "instant": {
      if (trigger.action.length === 0) {
        return {
          state: "locked",
          lines: [{ tag: "锁定", text: "屏蔽防误触", tone: "locked" }],
        };
      }
      return {
        state: "bound",
        lines: [
          {
            tag: "瞬时",
            text: compactSummarizeSteps(trigger.action),
            tone: "default",
          },
        ],
      };
    }

    case "tap_hold": {
      const lines: ActionSummaryLine[] = [];
      if (trigger.onTap.length > 0) {
        lines.push({
          tag: "短按",
          text: compactSummarizeSteps(trigger.onTap),
          tone: "default",
        });
      }
      if (trigger.onHoldLayer) {
        lines.push({
          tag: "长按层",
          text: `进入「${trigger.onHoldLayer.layerLabel}」`,
          tone: "layer",
        });
      } else if (trigger.onHold.length > 0) {
        lines.push({
          tag: "长按",
          text: compactSummarizeSteps(trigger.onHold),
          tone: "accent",
        });
      }
      if (trigger.onDoubleTap && trigger.onDoubleTap.length > 0) {
        lines.push({
          tag: "双击",
          text: compactSummarizeSteps(trigger.onDoubleTap),
          tone: "accent",
        });
      }
      if (lines.length === 0) {
        return {
          state: "locked",
          lines: [{ tag: "短/长按", text: "无动作", tone: "muted" }],
        };
      }
      return {
        state: trigger.onHoldLayer ? "hold_layer" : "bound",
        lines,
      };
    }

    case "momentary_toggle":
      return {
        state: "bound",
        lines: [
          {
            tag: "按住闪切",
            text: compactSummarizeSteps(trigger.onPress),
            tone: "accent",
          },
        ],
      };

    case "hold_layer": {
      const attrs: string[] = [];
      if (trigger.sensitivityScale !== undefined) {
        attrs.push(`${Math.round(trigger.sensitivityScale * 100)}% 速`);
      }
      if (trigger.lockAxes) {
        attrs.push("锁轴");
      }
      return {
        state: "hold_layer",
        lines: [
          {
            tag: "按住层",
            text:
              attrs.length > 0
                ? `${trigger.layerLabel} · ${attrs.join(" · ")}`
                : trigger.layerLabel,
            tone: "layer",
          },
        ],
      };
    }
  }
}

function flattenSummaryLines(lines: ActionSummaryLine[]): string {
  return lines
    .map((l) => (l.tag && l.tag !== "瞬时" ? `${l.tag} ${l.text}` : l.text))
    .join(" / ");
}

export interface ResolvedLayerContext {
  layerTab: LayerTab;
  label: string;
  triggers: Record<string, TriggerConfig>;
  cursorSubTriggers: Record<string, TriggerConfig>;
  fallbackTriggers: Record<string, TriggerConfig>;
  holdLayer: DiscoveredHoldLayer | null;
  lockAxes: boolean;
  sensitivityScale?: number;
}

export function resolveLayerContext(
  draft: AppProfile | null,
  layerTab: LayerTab,
  holdLayers: DiscoveredHoldLayer[]
): ResolvedLayerContext {
  if (!draft) {
    return {
      layerTab: "base",
      label: "默认层",
      triggers: {},
      cursorSubTriggers: {},
      fallbackTriggers: {},
      holdLayer: null,
      lockAxes: false,
    };
  }

  if (layerTab === "base") {
    return {
      layerTab: "base",
      label: "默认层",
      triggers: draft.bindings,
      cursorSubTriggers: {},
      fallbackTriggers: {},
      holdLayer: null,
      lockAxes: false,
    };
  }

  if (layerTab === "cursor") {
    return {
      layerTab: "cursor",
      label: "虚拟光标覆写",
      triggers: draft.cursorOverrides ?? {},
      cursorSubTriggers: {},
      fallbackTriggers: draft.bindings,
      holdLayer: null,
      lockAxes: false,
    };
  }

  const layerId = layerTab.slice("layer:".length);
  const matched = holdLayers.find((item) => item.layer.layerId === layerId) ?? null;
  if (!matched) {
    return {
      layerTab: "base",
      label: "默认层",
      triggers: draft.bindings,
      cursorSubTriggers: {},
      fallbackTriggers: {},
      holdLayer: null,
      lockAxes: false,
    };
  }

  const fallbackTriggers = matched.inCursorOnly
    ? { ...draft.bindings, ...(draft.cursorOverrides ?? {}) }
    : draft.bindings;

  return {
    layerTab,
    label: matched.layer.layerLabel,
    triggers: matched.layer.overrides,
    cursorSubTriggers: matched.layer.cursorOverrides ?? {},
    fallbackTriggers,
    holdLayer: matched,
    lockAxes: Boolean(matched.layer.lockAxes),
    sensitivityScale: matched.layer.sensitivityScale,
  };
}

/**
 * Resolves a key's effective compact summary for the active diagram layer,
 * faithfully mirroring `src-tauri/src/state/trigger.rs::binding()` lookup order:
 * 1) Explicit binding in the current layer (`triggers` + optional `cursorSubTriggers`)
 * 2) Sustaining host key of the active `HoldLayer` (`维持本层 · 松手退出...`)
 * 3) Fallback inheritance from `默认层` (`继承`) when not overridden in sublayer/cursor
 * 4) Unbound (`未绑定（点击添加）`)
 */
export function summarizeLayerKeyTrigger(
  keyName: string,
  layerCtx: ResolvedLayerContext
): CompactTriggerSummary {
  const key = keyName.trim().toUpperCase();
  if (!key) {
    return summarizeCompactTrigger(undefined);
  }

  if (layerCtx.layerTab === "base") {
    return summarizeCompactTrigger(layerCtx.triggers[key]);
  }

  // While a HoldLayer is active, its host key is physically held down to sustain the layer;
  // in `trigger.rs`, a held button cannot re-trigger an override on itself, and releasing it exits the layer.
  if (
    layerCtx.holdLayer &&
    layerCtx.holdLayer.hostKey.toUpperCase() === key
  ) {
    const onExit = layerCtx.holdLayer.layer.onExit;
    const exitText =
      onExit && onExit.length > 0
        ? `松手退出（${compactSummarizeSteps(onExit)}）`
        : `松手退出「${layerCtx.holdLayer.layer.layerLabel}」`;
    return {
      state: "host_hold",
      lines: [{ tag: "维持本层", text: exitText, tone: "layer" }],
    };
  }

  const explicit = layerCtx.triggers[key];
  const cursorSub = layerCtx.cursorSubTriggers[key];

  if (explicit) {
    const primary = summarizeCompactTrigger(explicit);
    if (layerCtx.layerTab.startsWith("layer:") && cursorSub) {
      const cursorSummary = summarizeCompactTrigger(cursorSub);
      return {
        state: primary.state,
        lines: [
          ...primary.lines,
          {
            tag: "光标",
            text: flattenSummaryLines(cursorSummary.lines),
            tone: "accent",
          },
        ],
      };
    }
    return primary;
  }

  if (layerCtx.layerTab.startsWith("layer:") && cursorSub) {
    const cursorSummary = summarizeCompactTrigger(cursorSub);
    const lines: ActionSummaryLine[] = [
      {
        tag: "光标",
        text: flattenSummaryLines(cursorSummary.lines),
        tone: "accent",
      },
    ];
    const inherited = layerCtx.fallbackTriggers[key];
    if (inherited) {
      lines.push({
        tag: "继承",
        text: flattenSummaryLines(summarizeCompactTrigger(inherited).lines),
        tone: "inherited",
      });
    }
    return { state: "bound", lines };
  }

  const fallback = layerCtx.fallbackTriggers[key];
  if (fallback) {
    const baseSummary = summarizeCompactTrigger(fallback);
    return {
      state: "inherited",
      lines: [
        {
          tag: "继承",
          text: flattenSummaryLines(baseSummary.lines),
          tone: "inherited",
        },
      ],
    };
  }

  return summarizeCompactTrigger(undefined);
}

export function summarizeStickPushRole(
  draft: AppProfile | null,
  stick: "left" | "right",
  layerCtx: ResolvedLayerContext
): string {
  if (layerCtx.lockAxes) {
    return "轴已锁定（防误触）";
  }

  const scaleSuffix =
    layerCtx.sensitivityScale !== undefined
      ? ` · ${Math.round(layerCtx.sensitivityScale * 100)}% 精调`
      : "";

  if (layerCtx.layerTab === "cursor") {
    return stick === "left"
      ? `悬浮虚拟光标移动${scaleSuffix}`
      : "虚拟光标模式下空闲";
  }

  const pageNames = (draft?.pages ?? [])
    .filter((page) => page.stickBinding === stick)
    .map((page) => page.name);

  if (pageNames.length === 0) {
    return stick === "left" ? `未配置左摇杆槽位页${scaleSuffix}` : `未配置右摇杆槽位页${scaleSuffix}`;
  }

  return `${pageNames.join(" / ")}${scaleSuffix}`;
}

export function summarizeTriggerAnalogRole(
  layerCtx: ResolvedLayerContext
): string {
  if (layerCtx.lockAxes) {
    return "扳机轴已锁定（防误触）";
  }
  const scaleSuffix =
    layerCtx.sensitivityScale !== undefined
      ? ` · ${Math.round(layerCtx.sensitivityScale * 100)}% 精调`
      : "";
  if (layerCtx.layerTab === "cursor") {
    return "虚拟光标模式下空闲";
  }
  return `当前色轮亮度环拖拽${scaleSuffix}`;
}

export interface HoldLayerTriggerCandidate {
  layerId: string;
  layerLabel: string;
  hostKey: string;
  viaTapHold: boolean;
  holdMs: number;
}

export function findHeldLayerCandidate(
  pressed: Set<string>,
  holdLayers: DiscoveredHoldLayer[],
  draft: AppProfile | null
): HoldLayerTriggerCandidate | null {
  if (!draft || pressed.size === 0 || holdLayers.length === 0) {
    return null;
  }

  // Prioritize direct hold_layer bindings first (instant activation, e.g. LS)
  for (const item of holdLayers) {
    if (!item.viaTapHold && pressed.has(item.hostKey.toUpperCase())) {
      return {
        layerId: item.layer.layerId,
        layerLabel: item.layer.layerLabel,
        hostKey: item.hostKey,
        viaTapHold: false,
        holdMs: 0,
      };
    }
  }

  // Then check tap_hold.onHoldLayer bindings (e.g. long-press A)
  for (const item of holdLayers) {
    if (item.viaTapHold && pressed.has(item.hostKey.toUpperCase())) {
      const table = item.inCursorOnly
        ? draft.cursorOverrides ?? {}
        : draft.bindings;
      const hostTrigger = table[item.hostKey];
      const holdMs =
        hostTrigger?.type === "tap_hold"
          ? Math.max(120, Math.min(800, hostTrigger.holdMs))
          : 220;
      return {
        layerId: item.layer.layerId,
        layerLabel: item.layer.layerLabel,
        hostKey: item.hostKey,
        viaTapHold: true,
        holdMs,
      };
    }
  }

  return null;
}
