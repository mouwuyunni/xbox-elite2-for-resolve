import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion } from "framer-motion";
import type {
  AnchorKind,
  AnchorSlot,
  AppProfile,
  KeyRepeatConfig,
  MouseButton,
  SlotPage,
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
  updateAnchorSlot,
  updateSlotPage,
} from "./bindingUtils";
import {
  BufferedNumberInput,
  StandaloneKeyChordPicker,
} from "./MacroStepEditor";
import { formatSlotSensitivityScale } from "../../calibrationUtils";
import { SlotSensitivityControl } from "../../SlotSensitivityControl";

interface SlotManagerSectionProps {
  profile: AppProfile;
  onChangeProfile: (next: AppProfile) => void;
}

const KIND_LABELS: Record<AnchorKind, string> = {
  drag_2d: "2D 拖拽（色轮 / 平面）",
  drag_1d: "1D 水平拖拽（滑块 / 顶栏）",
  key_repeat_1d: "1D 变频连发（剪辑穿梭 / 键盘步进）",
};

function slotHasCalibratedCoords(profile: AppProfile, slot: AnchorSlot): boolean {
  if (slot.kind === "key_repeat_1d") return false;
  if (
    slot.calibrated !== false ||
    Boolean(slot.secondaryPos || slot.resetPos || slot.panelSwitchPos)
  ) {
    return true;
  }
  for (const layout of profile.layouts ?? []) {
    const entry = layout.coords[slot.id];
    if (
      entry &&
      (entry.calibrated !== false ||
        Boolean(entry.secondaryPos || entry.resetPos || entry.panelSwitchPos))
    ) {
      return true;
    }
  }
  return false;
}

function pageHasCalibratedCoords(profile: AppProfile, page: SlotPage): boolean {
  return page.slots.some((slot) => slotHasCalibratedCoords(profile, slot));
}

function RequiredNameInput({
  value,
  placeholder,
  onChange,
  style,
  className,
}: {
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  style?: CSSProperties;
  className?: string;
}) {
  const lastValidRef = useRef(value.trim() || placeholder);
  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed) {
      lastValidRef.current = trimmed;
    }
  }, [value]);

  const isEmpty = value.trim().length === 0;

  return (
    <div className="flex flex-col gap-0.5">
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
          const trimmed = e.target.value.trim();
          if (!trimmed) {
            onChange(lastValidRef.current);
          } else if (trimmed !== value) {
            onChange(trimmed);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
        style={{
          ...style,
          boxShadow: isEmpty
            ? "0 0 0 1.5px var(--m3-danger-solid, #DC2626)"
            : style?.boxShadow,
        }}
        className={className}
      />
      {isEmpty && (
        <span
          style={{ color: "var(--m3-danger-text)" }}
          className="text-[10.5px] font-medium"
        >
          名称不能为空，失焦将恢复原名称
        </span>
      )}
    </div>
  );
}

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

  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [confirmDeleteSlotKey, setConfirmDeleteSlotKey] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const scheduleConfirmReset = () => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmDeletePageId(null);
      setConfirmDeleteSlotKey(null);
      confirmTimerRef.current = null;
    }, 3500);
  };

  const rightStickPages = profile.pages.filter((p) => p.stickBinding === "right");
  const primaryRightPage = rightStickPages[0];
  const rightStickOccupied = rightStickPages.length >= 1;

  useEffect(() => {
    if (rightStickOccupied && newPageStick === "right") {
      setNewPageStick("left");
    }
  }, [rightStickOccupied, newPageStick]);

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
            自定义调色或剪辑穿梭分组。肩键切页（LS + LB/RB）用于轮换「左摇杆」的多个槽位页；右摇杆固定常驻单个槽位页（十字键切换页内槽位）。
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
            <option value="left">绑定左摇杆（支持肩键多页轮换）</option>
            <option value="right" disabled={rightStickOccupied}>
              {rightStickOccupied
                ? `绑定右摇杆（已由「${primaryRightPage?.name ?? "右摇杆页"}」常驻）`
                : "绑定右摇杆（单页常驻）"}
            </option>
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
              <RequiredNameInput
                value={page.name}
                placeholder="槽位页名称"
                onChange={(nextName) =>
                  onChangeProfile(
                    updateSlotPage(profile, page.id, { name: nextName })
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
                <option
                  value="right"
                  disabled={
                    page.stickBinding !== "right" && rightStickOccupied
                  }
                >
                  {page.stickBinding !== "right" && rightStickOccupied
                    ? "右摇杆控制（已占用）"
                    : "右摇杆控制"}
                </option>
              </select>
              {page.stickBinding === "right" &&
                primaryRightPage &&
                page.id !== primaryRightPage.id && (
                  <span
                    style={{
                      backgroundColor: "var(--m3-warn-bg)",
                      color: "var(--m3-warn-text)",
                    }}
                    className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                  >
                    右摇杆仅首页面生效，请改绑左摇杆
                  </span>
                )}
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
              {profile.pages.length > 1 && (() => {
                const needsConfirm = pageHasCalibratedCoords(profile, page);
                const armed = confirmDeletePageId === page.id;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (needsConfirm && !armed) {
                        setConfirmDeleteSlotKey(null);
                        setConfirmDeletePageId(page.id);
                        scheduleConfirmReset();
                        return;
                      }
                      setConfirmDeletePageId(null);
                      const res = deleteSlotPage(profile, page.id);
                      if (res) onChangeProfile(res.nextProfile);
                    }}
                    style={
                      armed
                        ? {
                            backgroundColor: "var(--m3-danger-solid, #DC2626)",
                            color: "var(--m3-on-danger-solid, #FFFFFF)",
                          }
                        : {
                            backgroundColor: "var(--m3-danger-bg)",
                            color: "var(--m3-danger-text)",
                          }
                    }
                    className="m3-morph-pill shrink-0 whitespace-nowrap px-3 py-1 text-[11.5px] font-semibold"
                  >
                    {armed ? "确认删除？" : "删除页"}
                  </button>
                );
              })()}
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
                const slotKey = `${page.id}:${slot.id}`;
                const needsConfirm = slotHasCalibratedCoords(profile, slot);
                const armedDelete = confirmDeleteSlotKey === slotKey;
                return (
                  <SlotRow
                    key={slot.id}
                    slot={slot}
                    index={slotIdx}
                    total={page.slots.length}
                    expanded={isEditing}
                    confirmingDelete={armedDelete}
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
                      if (needsConfirm && !armedDelete) {
                        setConfirmDeletePageId(null);
                        setConfirmDeleteSlotKey(slotKey);
                        scheduleConfirmReset();
                        return;
                      }
                      setConfirmDeleteSlotKey(null);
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
  confirmingDelete,
  onToggleExpand,
  onMove,
  onUpdate,
  onDelete,
}: {
  slot: AnchorSlot;
  index: number;
  total: number;
  expanded: boolean;
  confirmingDelete: boolean;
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
          {slot.sensitivityScale !== undefined &&
            Math.abs(slot.sensitivityScale - 1) >= 0.005 && (
              <span
                style={{
                  backgroundColor: "var(--m3-tertiary-container)",
                  color: "var(--m3-on-tertiary-container)",
                }}
                className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              >
                {formatSlotSensitivityScale(slot.sensitivityScale)}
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
            style={
              confirmingDelete
                ? {
                    backgroundColor: "var(--m3-danger-solid, #DC2626)",
                    color: "var(--m3-on-danger-solid, #FFFFFF)",
                  }
                : {
                    backgroundColor: "var(--m3-danger-bg)",
                    color: "var(--m3-danger-text)",
                  }
            }
            className="shrink-0 whitespace-nowrap rounded-[8px] px-2 py-0.5 text-[11px] font-semibold"
          >
            {confirmingDelete ? "确认删除？" : "删除"}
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
              <RequiredNameInput
                value={slot.label}
                placeholder="槽位显示名称"
                onChange={(nextLabel) => onUpdate({ label: nextLabel })}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text)",
                }}
                className="w-full rounded-[10px] px-2.5 py-1.5 outline-none"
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

          <SlotSensitivityControl
            scale={slot.sensitivityScale}
            commitMode="immediate"
            onCommit={(nextScale) => onUpdate({ sensitivityScale: nextScale })}
          />

          {slot.kind === "key_repeat_1d" && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11px] font-semibold"
                  >
                    负向连发组合键（左推 / 下推，支持修饰键与键盘录制）
                  </span>
                  <StandaloneKeyChordPicker
                    keys={
                      repeat.negativeKeys.length > 0
                        ? repeat.negativeKeys
                        : ["Left"]
                    }
                    onChange={(negativeKeys) =>
                      onUpdate({
                        repeatConfig: { ...repeat, negativeKeys },
                      })
                    }
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11px] font-semibold"
                  >
                    正向连发组合键（右推 / 上推，支持修饰键与键盘录制）
                  </span>
                  <StandaloneKeyChordPicker
                    keys={
                      repeat.positiveKeys.length > 0
                        ? repeat.positiveKeys
                        : ["Right"]
                    }
                    onChange={(positiveKeys) =>
                      onUpdate({
                        repeatConfig: { ...repeat, positiveKeys },
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11px] font-semibold"
                  >
                    最低频率 (Hz，刚过死区 0.5 ~ 60)
                  </span>
                  <BufferedNumberInput
                    min={0.5}
                    max={60}
                    step={0.5}
                    value={repeat.minRateHz}
                    onChange={(val) => {
                      const clamped = Number(
                        Math.max(0.5, Math.min(60, val)).toFixed(2)
                      );
                      onUpdate({
                        repeatConfig: {
                          ...repeat,
                          minRateHz: clamped,
                        },
                      });
                    }}
                    onCommit={(val) => {
                      const clamped = Number(
                        Math.max(0.5, Math.min(60, val)).toFixed(2)
                      );
                      onUpdate({
                        repeatConfig: {
                          ...repeat,
                          minRateHz: clamped,
                          maxRateHz: Math.max(clamped, repeat.maxRateHz),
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
                    最高频率 (Hz，满偏速度 minRateHz ~ 60)
                  </span>
                  <BufferedNumberInput
                    min={repeat.minRateHz}
                    max={60}
                    step={1}
                    value={repeat.maxRateHz}
                    onChange={(val) => {
                      const clamped = Number(
                        Math.max(repeat.minRateHz, Math.min(60, val)).toFixed(2)
                      );
                      onUpdate({
                        repeatConfig: { ...repeat, maxRateHz: clamped },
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
            </div>
          )}
        </div>
      )}
    </div>
  );
}
