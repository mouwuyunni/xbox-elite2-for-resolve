import { useState } from "react";
import { motion } from "framer-motion";
import type {
  AnchorKind,
  AnchorSlot,
  AppProfile,
  KeyRepeatConfig,
  MouseButton,
  StickBinding,
} from "../../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../../styles";
import {
  addAnchorSlot,
  addSlotPage,
  createDefaultKeyRepeatConfig,
  deleteAnchorSlot,
  deleteSlotPage,
  moveAnchorSlot,
  PRIMARY_KEY_GROUPS,
  updateAnchorSlot,
  updateSlotPage,
} from "./bindingUtils";

interface SlotManagerSectionProps {
  profile: AppProfile;
  onChangeProfile: (next: AppProfile) => void;
}

const KIND_LABELS: Record<AnchorKind, string> = {
  drag_2d: "2D 拖拽（色轮 / 平面）",
  drag_1d: "1D 水平拖拽（滑块 / 顶栏）",
  key_repeat_1d: "1D 变频连发（剪辑穿梭 · 需 Batch 3-B 后端）",
};

const QUICK_KEYS = PRIMARY_KEY_GROUPS.flatMap((g) => g.keys);

export function SlotManagerSection({
  profile,
  onChangeProfile,
}: SlotManagerSectionProps) {
  const [newPageName, setNewPageName] = useState("");
  const [newPageStick, setNewPageStick] = useState<StickBinding>("left");

  const [addingSlotPageId, setAddingSlotPageId] = useState<string | null>(null);
  const [newSlotLabel, setNewSlotLabel] = useState("");
  const [newSlotKind, setNewSlotKind] = useState<AnchorKind>("drag_1d");
  const [newSlotButton, setNewSlotButton] = useState<MouseButton>("left");

  const [editingSlot, setEditingSlot] = useState<{
    pageId: string;
    slotId: string;
  } | null>(null);

  const handleAddPage = () => {
    const res = addSlotPage(profile, newPageName, newPageStick);
    if (!res) return;
    onChangeProfile(res.nextProfile);
    setNewPageName("");
  };

  const handleAddSlot = (pageId: string) => {
    const res = addAnchorSlot(profile, pageId, {
      label: newSlotLabel,
      kind: newSlotKind,
      button: newSlotButton,
      repeatConfig:
        newSlotKind === "key_repeat_1d"
          ? createDefaultKeyRepeatConfig()
          : undefined,
    });
    if (!res) return;
    onChangeProfile(res.nextProfile);
    setNewSlotLabel("");
    setAddingSlotPageId(null);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Add new SlotPage card */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento flex flex-col gap-3 p-5"
      >
        <div>
          <h3 className="text-[15px] font-bold">新建槽位页（工具分组）</h3>
          <p
            style={{ color: "var(--m3-text-subtle)" }}
            className="mt-0.5 text-[11.5px]"
          >
            自定义调色工具分组（如曲线、色温/色调、锐化降噪或剪辑穿梭），新增后可前往「坐标标定」页拾取锚点
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newPageName}
            onChange={(e) => setNewPageName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAddPage();
            }}
            placeholder="输入槽位页名称，如：肤色精修 / 剪辑穿梭"
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="min-w-[220px] flex-1 rounded-[14px] px-3.5 py-2 text-[12.5px] outline-none"
          />

          <select
            value={newPageStick}
            onChange={(e) => setNewPageStick(e.target.value as StickBinding)}
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="rounded-[14px] px-3 py-2 text-[12px] font-semibold outline-none"
          >
            <option value="left">绑定左摇杆</option>
            <option value="right">绑定右摇杆</option>
          </select>

          <motion.button
            type="button"
            disabled={!newPageName.trim()}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={handleAddPage}
            style={{
              backgroundColor: "var(--m3-primary)",
              color: "var(--m3-on-primary)",
            }}
            className="m3-morph-pill px-4 py-2 text-[12px] font-semibold disabled:opacity-45"
          >
            + 新建槽位页
          </motion.button>
        </div>
      </motion.section>

      {/* Slot pages list */}
      {profile.pages.map((page, pageIdx) => (
        <motion.section
          key={page.id}
          custom={(pageIdx + 1) % 6}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento flex flex-col gap-3.5 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={page.name}
                onChange={(e) =>
                  onChangeProfile(
                    updateSlotPage(profile, page.id, { name: e.target.value })
                  )
                }
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text)",
                }}
                className="rounded-[12px] px-3 py-1 text-[14px] font-bold outline-none"
              />
              <select
                value={page.stickBinding}
                onChange={(e) =>
                  onChangeProfile(
                    updateSlotPage(profile, page.id, {
                      stickBinding: e.target.value as StickBinding,
                    })
                  )
                }
                style={{
                  backgroundColor: "var(--m3-primary-container)",
                  color: "var(--m3-on-primary-container)",
                }}
                className="rounded-full px-3 py-1 text-[11px] font-semibold outline-none"
              >
                <option value="left">左摇杆控制</option>
                <option value="right">右摇杆控制</option>
              </select>
              <span
                style={{ color: "var(--m3-text-subtle)" }}
                className="font-mono text-[11px]"
              >
                {page.id} · {page.slots.length} 个槽位
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setAddingSlotPageId((prev) =>
                    prev === page.id ? null : page.id
                  );
                  setNewSlotLabel("");
                  setNewSlotKind("drag_1d");
                  setNewSlotButton("left");
                }}
                style={{
                  backgroundColor: "var(--m3-primary-container)",
                  color: "var(--m3-on-primary-container)",
                }}
                className="m3-morph-pill px-3 py-1 text-[11.5px] font-semibold"
              >
                + 新增槽位
              </button>
              {profile.pages.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const res = deleteSlotPage(profile, page.id);
                    if (res) onChangeProfile(res.nextProfile);
                  }}
                  style={{
                    backgroundColor: "var(--m3-danger-bg)",
                    color: "var(--m3-danger-text)",
                  }}
                  className="m3-morph-pill px-3 py-1 text-[11.5px] font-semibold"
                >
                  删除页
                </button>
              )}
            </div>
          </div>

          {addingSlotPageId === page.id && (
            <div
              style={{ backgroundColor: "var(--m3-surface-recessed)" }}
              className="flex flex-wrap items-center gap-2 rounded-[18px] p-3"
            >
              <input
                type="text"
                value={newSlotLabel}
                onChange={(e) => setNewSlotLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddSlot(page.id);
                }}
                placeholder="槽位显示名（如：色温 Temp / 阴影 Shadow）"
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text)",
                }}
                className="min-w-[180px] flex-1 rounded-[12px] px-3 py-1.5 text-[12px] outline-none"
              />
              <select
                value={newSlotKind}
                onChange={(e) => setNewSlotKind(e.target.value as AnchorKind)}
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text)",
                }}
                className="rounded-[12px] px-2.5 py-1.5 text-[11.5px] font-semibold outline-none"
              >
                {(Object.keys(KIND_LABELS) as AnchorKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              {newSlotKind !== "key_repeat_1d" && (
                <select
                  value={newSlotButton}
                  onChange={(e) => setNewSlotButton(e.target.value as MouseButton)}
                  style={{
                    backgroundColor: "var(--m3-surface-card)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[12px] px-2.5 py-1.5 text-[11.5px] font-semibold outline-none"
                >
                  <option value="left">鼠标左键拖拽</option>
                  <option value="middle">鼠标中键拖拽</option>
                </select>
              )}
              <button
                type="button"
                disabled={!newSlotLabel.trim()}
                onClick={() => handleAddSlot(page.id)}
                style={{
                  backgroundColor: "var(--m3-primary)",
                  color: "var(--m3-on-primary)",
                }}
                className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
              >
                确认添加
              </button>
            </div>
          )}

          {page.slots.length === 0 ? (
            <div
              style={{
                backgroundColor: "var(--m3-surface-recessed)",
                color: "var(--m3-text-subtle)",
              }}
              className="rounded-[16px] px-4 py-4 text-center text-[12px]"
            >
              该槽位页暂无工具槽位，点击右上角「+ 新增槽位」添加。
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {page.slots.map((slot, slotIdx) => {
                const isEditing =
                  editingSlot?.pageId === page.id &&
                  editingSlot?.slotId === slot.id;
                return (
                  <SlotRow
                    key={slot.id}
                    slot={slot}
                    index={slotIdx}
                    total={page.slots.length}
                    expanded={isEditing}
                    onToggleExpand={() =>
                      setEditingSlot(
                        isEditing ? null : { pageId: page.id, slotId: slot.id }
                      )
                    }
                    onMove={(delta) =>
                      onChangeProfile(
                        moveAnchorSlot(profile, page.id, slot.id, delta)
                      )
                    }
                    onUpdate={(patch) =>
                      onChangeProfile(
                        updateAnchorSlot(profile, page.id, slot.id, patch)
                      )
                    }
                    onDelete={() => {
                      const res = deleteAnchorSlot(profile, page.id, slot.id);
                      if (res) onChangeProfile(res.nextProfile);
                      if (isEditing) setEditingSlot(null);
                    }}
                  />
                );
              })}
            </div>
          )}
        </motion.section>
      ))}
    </div>
  );
}

function SlotRow({
  slot,
  index,
  total,
  expanded,
  onToggleExpand,
  onMove,
  onUpdate,
  onDelete,
}: {
  slot: AnchorSlot;
  index: number;
  total: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onMove: (delta: -1 | 1) => void;
  onUpdate: (patch: {
    label?: string;
    kind?: AnchorKind;
    button?: MouseButton;
    sensitivityScale?: number;
    repeatConfig?: KeyRepeatConfig;
  }) => void;
  onDelete: () => void;
}) {
  const repeat = slot.repeatConfig ?? createDefaultKeyRepeatConfig();

  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="flex flex-col gap-2.5 rounded-[18px] px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text-subtle)",
            }}
            className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] font-bold"
          >
            {index + 1}
          </span>
          <span className="text-[13px] font-semibold">{slot.label}</span>
          <span
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
          >
            {slot.kind === "drag_2d"
              ? "2D 拖拽"
              : slot.kind === "drag_1d"
                ? "1D 水平"
                : "1D 变频连发"}
          </span>
          {slot.kind !== "key_repeat_1d" && (
            <span
              style={{
                backgroundColor:
                  slot.calibrated !== false
                    ? "var(--m3-ok-bg)"
                    : "var(--m3-warn-bg)",
                color:
                  slot.calibrated !== false
                    ? "var(--m3-ok-text)"
                    : "var(--m3-warn-text)",
              }}
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            >
              {slot.calibrated !== false ? "已标定" : "待标定"}
            </span>
          )}
          <span
            style={{ color: "var(--m3-text-subtle)" }}
            className="font-mono text-[10.5px]"
          >
            {slot.id}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="rounded-[8px] px-2 py-0.5 text-[11px] font-semibold disabled:opacity-35"
          >
            ↑
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="rounded-[8px] px-2 py-0.5 text-[11px] font-semibold disabled:opacity-35"
          >
            ↓
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            style={{
              backgroundColor: expanded
                ? "var(--m3-primary)"
                : "var(--m3-surface-card)",
              color: expanded ? "var(--m3-on-primary)" : "var(--m3-text)",
            }}
            className="rounded-[8px] px-2.5 py-0.5 text-[11px] font-semibold"
          >
            {expanded ? "收起" : "编辑"}
          </button>
          <button
            type="button"
            onClick={onDelete}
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

      {expanded && (
        <div
          style={{ backgroundColor: "var(--m3-surface-card)" }}
          className="flex flex-col gap-3 rounded-[14px] p-3.5 text-[12px]"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px] font-semibold"
              >
                显示名称
              </span>
              <input
                type="text"
                value={slot.label}
                onChange={(e) => onUpdate({ label: e.target.value })}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text)",
                }}
                className="rounded-[10px] px-2.5 py-1.5 outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px] font-semibold"
              >
                交互原语类型
              </span>
              <select
                value={slot.kind}
                onChange={(e) =>
                  onUpdate({ kind: e.target.value as AnchorKind })
                }
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text)",
                }}
                className="rounded-[10px] px-2.5 py-1.5 font-semibold outline-none"
              >
                {(Object.keys(KIND_LABELS) as AnchorKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>

            {slot.kind !== "key_repeat_1d" ? (
              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  拖拽鼠标键
                </span>
                <select
                  value={slot.button}
                  onChange={(e) =>
                    onUpdate({ button: e.target.value as MouseButton })
                  }
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-semibold outline-none"
                >
                  <option value="left">鼠标左键</option>
                  <option value="middle">鼠标中键</option>
                </select>
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  采样轴方向
                </span>
                <select
                  value={repeat.axis ?? "x"}
                  onChange={(e) =>
                    onUpdate({
                      repeatConfig: {
                        ...repeat,
                        axis: e.target.value as "x" | "y",
                      },
                    })
                  }
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-semibold outline-none"
                >
                  <option value="x">水平轴（左右推动）</option>
                  <option value="y">垂直轴（上下推动）</option>
                </select>
              </label>
            )}
          </div>

          {slot.kind === "key_repeat_1d" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  负向连发键
                </span>
                <select
                  value={repeat.negativeKeys[0] ?? "Left"}
                  onChange={(e) =>
                    onUpdate({
                      repeatConfig: { ...repeat, negativeKeys: [e.target.value] },
                    })
                  }
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-mono font-bold outline-none"
                >
                  {QUICK_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  正向连发键
                </span>
                <select
                  value={repeat.positiveKeys[0] ?? "Right"}
                  onChange={(e) =>
                    onUpdate({
                      repeatConfig: { ...repeat, positiveKeys: [e.target.value] },
                    })
                  }
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-mono font-bold outline-none"
                >
                  {QUICK_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  最低频率 (Hz)
                </span>
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={repeat.minRateHz}
                  onChange={(e) => {
                    const val = Math.max(0.5, Math.min(30, Number(e.target.value) || 0.5));
                    onUpdate({
                      repeatConfig: {
                        ...repeat,
                        minRateHz: val,
                        maxRateHz: Math.max(val, repeat.maxRateHz),
                      },
                    });
                  }}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-mono outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold"
                >
                  最高频率 (Hz)
                </span>
                <input
                  type="number"
                  min={repeat.minRateHz}
                  max={60}
                  step={1}
                  value={repeat.maxRateHz}
                  onChange={(e) => {
                    const val = Math.max(
                      repeat.minRateHz,
                      Math.min(60, Number(e.target.value) || repeat.minRateHz)
                    );
                    onUpdate({
                      repeatConfig: { ...repeat, maxRateHz: val },
                    });
                  }}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="rounded-[10px] px-2.5 py-1.5 font-mono outline-none"
                />
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
