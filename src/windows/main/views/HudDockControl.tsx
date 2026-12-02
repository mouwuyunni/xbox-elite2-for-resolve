import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion } from "framer-motion";
import {
  clampHudPermille,
  isCustomHudPosition,
  type CustomHudPosition,
  type HudPosition,
} from "../../../ipc";
import { SPRING_SNAPPY } from "../../../styles";

interface HudDockControlProps {
  value: HudPosition;
  onChange: (next: HudPosition) => void;
}

const CAPSULE_W = 118;
const CAPSULE_H = 22;
const STAGE_PAD = 10;

const DEFAULT_CUSTOM_POS: CustomHudPosition = {
  xPermille: 960,
  yPermille: 30,
};

const QUICK_CUSTOM_ANCHORS: ReadonlyArray<{
  id: string;
  label: string;
  pos: CustomHudPosition;
}> = [
  { id: "top_left", label: "左上", pos: { xPermille: 20, yPermille: 20 } },
  { id: "top_right", label: "右上", pos: { xPermille: 980, yPermille: 20 } },
  { id: "upper_mid", label: "中上", pos: { xPermille: 500, yPermille: 120 } },
  { id: "bottom_right", label: "右下", pos: { xPermille: 980, yPermille: 960 } },
];

type ModeTabId = "top" | "bottom" | "custom" | "hidden";

const MODE_TABS: ReadonlyArray<{ id: ModeTabId; label: string; desc: string }> = [
  { id: "top", label: "顶部居中", desc: "默认推荐，避开达芬奇左下角调色参数条" },
  { id: "bottom", label: "底部居中", desc: "贴合 Resolve 显示器工作区底部居中" },
  { id: "custom", label: "自由停靠", desc: "按工作区可用行程千分比自由拖拽定位" },
  { id: "hidden", label: "仅标定显示", desc: "日常调色隐藏 HUD，标定自动弹出" },
];

function resolvePreviewPermille(value: HudPosition): CustomHudPosition {
  if (isCustomHudPosition(value)) {
    return value;
  }
  if (value === "bottom") {
    return { xPermille: 500, yPermille: 960 };
  }
  return { xPermille: 500, yPermille: 30 };
}

export function HudDockControl({ value, onChange }: HudDockControlProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastCustomRef = useRef<CustomHudPosition>(
    isCustomHudPosition(value) ? value : DEFAULT_CUSTOM_POS
  );
  const [dragging, setDragging] = useState(false);

  if (isCustomHudPosition(value)) {
    lastCustomRef.current = value;
  }

  const isCustom = isCustomHudPosition(value);
  const activeMode: ModeTabId = isCustom ? "custom" : value;
  const previewPos = resolvePreviewPermille(value);

  const updateFromClientPoint = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const innerW = Math.max(1, rect.width - STAGE_PAD * 2);
    const innerH = Math.max(1, rect.height - STAGE_PAD * 2);
    const freeW = Math.max(1, innerW - CAPSULE_W);
    const freeH = Math.max(1, innerH - CAPSULE_H);

    const relX = clientX - rect.left - STAGE_PAD - CAPSULE_W / 2;
    const relY = clientY - rect.top - STAGE_PAD - CAPSULE_H / 2;
    const xPermille = clampHudPermille((relX / freeW) * 1000);
    const yPermille = clampHudPermille((relY / freeH) * 1000);

    const next: CustomHudPosition = { xPermille, yPermille };
    lastCustomRef.current = next;
    onChange(next);
  };

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handleStagePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const handleSelectMode = (mode: ModeTabId) => {
    if (mode === "custom") {
      onChange({ ...lastCustomRef.current });
    } else {
      onChange(mode);
    }
  };

  const statusText = isCustom
    ? `自由停靠 · X ${(value.xPermille / 10).toFixed(0)}% / Y ${(value.yPermille / 10).toFixed(0)}%`
    : value === "top"
      ? "顶部居中 · 默认避开左下参数条"
      : value === "bottom"
        ? "底部居中"
        : "日常隐藏 · 标定时自动弹出";

  return (
    <div className="col-span-12 flex flex-col justify-between gap-3 lg:col-span-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15.5px] font-bold">HUD 停靠位置（多屏自动跟随）</h3>
          <span
            style={{
              backgroundColor: "var(--m3-primary-container)",
              color: "var(--m3-on-primary-container)",
            }}
            className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold"
          >
            {statusText}
          </span>
        </div>
        <p
          style={{ color: "var(--m3-text-subtle)" }}
          className="mt-0.5 text-[11.5px]"
        >
          默认停靠顶部避开左下角调色参数条；点击或拖拽下方视口中的胶囊可自由停靠
        </p>
      </div>

      {/* Interactive Mini DaVinci Resolve Monitor Stage */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        title="点击或拖拽胶囊自由调整 HUD 停靠位置"
        className={`relative h-[138px] w-full touch-none select-none overflow-hidden rounded-[20px] bg-[#15171C] ${
          dragging ? "cursor-grabbing" : "cursor-crosshair"
        }`}
      >
        {/* Subtle DaVinci Resolve Color Page schematic wireframe */}
        <div className="pointer-events-none absolute inset-2.5 flex flex-col justify-between">
          {/* Viewer area hint */}
          <div className="flex h-[56%] items-center justify-center rounded-[12px] bg-white/[0.03] outline-1 outline-white/[0.05]">
            <span className="text-[10px] font-medium text-[#6F7684]">
              DaVinci Resolve 显示器工作区（拖拽胶囊自由停靠）
            </span>
          </div>
          {/* Bottom grading wheels / parameter bar zone hint */}
          <div className="grid h-[36%] grid-cols-12 gap-1.5">
            <div className="col-span-7 flex items-center justify-center rounded-[10px] bg-[#F59E0B]/[0.08] outline-1 outline-dashed outline-[#F59E0B]/30">
              <span className="text-[9px] font-medium text-[#FBBF24]/75">
                左下调色参数条 / 色轮区
              </span>
            </div>
            <div className="col-span-5 flex items-center justify-center rounded-[10px] bg-white/[0.025] outline-1 outline-white/[0.04]">
              <span className="text-[9px] text-[#6F7684]/75">示波器 / 面板</span>
            </div>
          </div>
        </div>

        {/* Center guide hairlines while dragging */}
        {dragging && (
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/10" />
            <div className="absolute inset-x-0 top-1/2 h-px bg-white/10" />
          </div>
        )}

        {/* Draggable HUD Capsule Preview */}
        {value !== "hidden" ? (
          <motion.div
            animate={{
              scale: dragging ? 1.04 : 1,
            }}
            transition={SPRING_SNAPPY}
            style={{
              width: `${CAPSULE_W}px`,
              height: `${CAPSULE_H}px`,
              left: `calc(${STAGE_PAD}px + (100% - ${STAGE_PAD * 2 + CAPSULE_W}px) * ${previewPos.xPermille / 1000})`,
              top: `calc(${STAGE_PAD}px + (100% - ${STAGE_PAD * 2 + CAPSULE_H}px) * ${previewPos.yPermille / 1000})`,
            }}
            className="pointer-events-none absolute flex items-center justify-center gap-1.5 rounded-full bg-[#2563EB]/92 text-[9.5px] font-semibold text-white shadow-[0_4px_14px_rgba(37,99,235,0.5)] ring-1 ring-white/25"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#93C5FD]" />
            <span>HUD 悬浮胶囊</span>
          </motion.div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0F1115]/45">
            <span className="rounded-full bg-[#282A2E] px-3 py-1 text-[10px] font-medium text-[#A1A7B3]">
              日常隐藏 · 点击视口即可改为自由停靠
            </span>
          </div>
        )}
      </div>

      {/* Mode segmented selector */}
      <div className="grid grid-cols-4 gap-1">
        {MODE_TABS.map((opt) => {
          const active = activeMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-active={active ? "true" : "false"}
              title={opt.desc}
              onClick={() => handleSelectMode(opt.id)}
              style={{
                backgroundColor: active
                  ? "var(--m3-primary)"
                  : "var(--m3-surface-recessed)",
                color: active ? "var(--m3-on-primary)" : "var(--m3-text-muted)",
              }}
              className="m3-seg-btn py-2 text-[11px] font-semibold"
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Precision sliders & quick corners when in custom free-docking mode */}
      {isCustom && (
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="flex flex-col gap-2.5 rounded-[18px] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-semibold"
            >
              快捷停靠角
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {QUICK_CUSTOM_ANCHORS.map((anchor) => {
                const matched =
                  value.xPermille === anchor.pos.xPermille &&
                  value.yPermille === anchor.pos.yPermille;
                return (
                  <button
                    key={anchor.id}
                    type="button"
                    onClick={() => onChange({ ...anchor.pos })}
                    style={{
                      backgroundColor: matched
                        ? "var(--m3-primary)"
                        : "var(--m3-surface-card)",
                      color: matched
                        ? "var(--m3-on-primary)"
                        : "var(--m3-text-muted)",
                    }}
                    className="m3-morph-pill px-2 py-0.5 text-[10px] font-semibold"
                  >
                    {anchor.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span style={{ color: "var(--m3-text-muted)" }}>水平 X</span>
                <span
                  style={{ color: "var(--m3-primary)" }}
                  className="font-mono font-bold"
                >
                  {(value.xPermille / 10).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                step={10}
                value={value.xPermille}
                onChange={(e) =>
                  onChange({
                    xPermille: clampHudPermille(Number(e.target.value)),
                    yPermille: value.yPermille,
                  })
                }
                style={{
                  background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${value.xPermille / 10}%, var(--m3-track) ${value.xPermille / 10}%, var(--m3-track) 100%)`,
                }}
                className="m3-slider"
              />
            </label>

            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span style={{ color: "var(--m3-text-muted)" }}>垂直 Y</span>
                <span
                  style={{ color: "var(--m3-primary)" }}
                  className="font-mono font-bold"
                >
                  {(value.yPermille / 10).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                step={10}
                value={value.yPermille}
                onChange={(e) =>
                  onChange({
                    xPermille: value.xPermille,
                    yPermille: clampHudPermille(Number(e.target.value)),
                  })
                }
                style={{
                  background: `linear-gradient(to right, var(--m3-primary) 0%, var(--m3-primary) ${value.yPermille / 10}%, var(--m3-track) ${value.yPermille / 10}%, var(--m3-track) 100%)`,
                }}
                className="m3-slider"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
