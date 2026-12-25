import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  isCalibratableSlot,
  isMockMode,
  mockBackend,
  resolveLayouts,
  type AnchorSlot,
  type AppProfile,
  type RelativePoint,
  type RuntimeState,
} from "../../../ipc";
import {
  BENTO_CARD_VARIANTS,
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
} from "../../../styles";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconCrosshair,
  IconEdit,
  IconGripVertical,
  IconPause,
  IconPlay,
  IconSparkles,
} from "../../../components/Icons";
import {
  COORD_FIELD_META,
  countLayoutCalibratedSlots,
  PANEL_SWITCH_ACTIVE_HINT,
  validateLayoutName,
  type CoordField,
  type PendingCoordPick,
} from "../calibrationUtils";
import type { GuidedPickItem } from "../useCalibrationSession";
import { SlotSensitivityControl } from "../SlotSensitivityControl";

interface CalibrationViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  pendingPick: PendingCoordPick | null;
  guidedQueueRemaining: number;
  isGuidedSession: boolean;
  isGuidedPaused: boolean;
  guidedTotal: number;
  guidedCompleted: number;
  nextGuidedItem: GuidedPickItem | null;
  saving: boolean;
  onStartPick: (slot: AnchorSlot, field: CoordField) => void;
  onStartGuidedPage: (pageId: string) => void;
  onPauseGuided: () => void;
  onResumeGuided: () => void;
  onCancelPick: () => void;
  onClearCoord: (slot: AnchorSlot, field: CoordField) => void;
  onApplyPanelSwitchToPage: (pageId: string, point: RelativePoint) => void;
  onChangeSlotScale: (
    slot: AnchorSlot,
    scale: number | undefined
  ) => void | Promise<boolean>;
  onReorderSlot: (pageId: string, fromIndex: number, toIndex: number) => void;
  onSwitchLayout: (layoutId: string) => void;
  onCreateLayout: (
    name: string,
    copyCurrent: boolean
  ) => void | boolean | Promise<boolean>;
  onRenameLayout: (
    layoutId: string,
    newName: string
  ) => void | boolean | Promise<boolean>;
  onDeleteLayout: (layoutId: string) => void | boolean | Promise<boolean>;
}

function formatPoint(point?: RelativePoint): string {
  if (!point) return "点击拾取";
  return `${(point.relX * 100).toFixed(1)}%, ${(point.relY * 100).toFixed(1)}%`;
}

const FIELDS: CoordField[] = [
  "pos",
  "secondaryPos",
  "resetPos",
  "panelSwitchPos",
];

export function CalibrationView({
  state,
  profile,
  pendingPick,
  guidedQueueRemaining,
  isGuidedSession,
  isGuidedPaused,
  guidedTotal,
  guidedCompleted,
  nextGuidedItem,
  saving,
  onStartPick,
  onStartGuidedPage,
  onPauseGuided,
  onResumeGuided,
  onCancelPick,
  onClearCoord,
  onApplyPanelSwitchToPage,
  onChangeSlotScale,
  onReorderSlot,
  onSwitchLayout,
  onCreateLayout,
  onRenameLayout,
  onDeleteLayout,
}: CalibrationViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>("all");
  const [creatingLayout, setCreatingLayout] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [copyCurrentCoords, setCopyCurrentCoords] = useState(true);
  const [confirmDeleteLayoutId, setConfirmDeleteLayoutId] = useState<string | null>(null);
  const [renamingLayoutId, setRenamingLayoutId] = useState<string | null>(null);
  const [renameLayoutValue, setRenameLayoutValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [dragHandleSlotId, setDragHandleSlotId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    pageId: string;
    fromIndex: number;
  } | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const pendingLayoutActionRef = useRef<
    | { kind: "create"; name: string; prevIds: Set<string> }
    | { kind: "rename"; layoutId: string; newName: string }
    | null
  >(null);
  const prevSavingRef = useRef(saving);

  const isCalibrating = state.mode === "calibrating";
  const reorderDisabled = saving || isCalibrating || isGuidedPaused;
  const isPickingPanelSwitch =
    isCalibrating && pendingPick?.field === "panelSwitchPos";
  const mock = isMockMode();
  const layouts = useMemo(() => resolveLayouts(profile), [profile]);
  const activeLayoutId = profile?.activeLayoutId ?? "default";

  useEffect(() => {
    if (!dragHandleSlotId) return;
    const clearHandle = () => setDragHandleSlotId(null);
    window.addEventListener("pointerup", clearHandle);
    window.addEventListener("pointercancel", clearHandle);
    return () => {
      window.removeEventListener("pointerup", clearHandle);
      window.removeEventListener("pointercancel", clearHandle);
    };
  }, [dragHandleSlotId]);

  useEffect(() => {
    const pending = pendingLayoutActionRef.current;
    const wasSaving = prevSavingRef.current;
    prevSavingRef.current = saving;
    if (!pending) return;

    if (pending.kind === "create") {
      const created = layouts.some(
        (l) => !pending.prevIds.has(l.id) && l.name === pending.name
      );
      if (created) {
        pendingLayoutActionRef.current = null;
        setNewLayoutName("");
        setCreateError(null);
        setCreatingLayout(false);
        return;
      }
      if (wasSaving && !saving) {
        pendingLayoutActionRef.current = null;
      }
    } else if (pending.kind === "rename") {
      const renamed = layouts.some(
        (l) => l.id === pending.layoutId && l.name === pending.newName
      );
      if (renamed) {
        pendingLayoutActionRef.current = null;
        setRenamingLayoutId(null);
        setRenameLayoutValue("");
        setRenameError(null);
        return;
      }
      if (wasSaving && !saving) {
        pendingLayoutActionRef.current = null;
      }
    }
  }, [layouts, saving]);

  const handleCreateSubmit = async () => {
    const trimmed = newLayoutName.trim();
    const error = validateLayoutName(trimmed, layouts);
    if (error) {
      setCreateError(error);
      return;
    }
    setCreateError(null);
    const prevIds = new Set(layouts.map((l) => l.id));
    const result = onCreateLayout(trimmed, copyCurrentCoords);
    if (
      typeof result === "object" &&
      result !== null &&
      typeof (result as PromiseLike<boolean>).then === "function"
    ) {
      const ok = await result;
      if (ok) {
        setNewLayoutName("");
        setCreateError(null);
        setCreatingLayout(false);
      }
      return;
    }
    if (result === true) {
      setNewLayoutName("");
      setCreateError(null);
      setCreatingLayout(false);
      return;
    }
    if (result === false) return;
    pendingLayoutActionRef.current = { kind: "create", name: trimmed, prevIds };
  };

  const startRenamingLayout = (layoutId: string, currentName: string) => {
    if (renamingLayoutId === layoutId) {
      setRenamingLayoutId(null);
      setRenameLayoutValue("");
      setRenameError(null);
      return;
    }
    setConfirmDeleteLayoutId(null);
    setCreatingLayout(false);
    setCreateError(null);
    setRenamingLayoutId(layoutId);
    setRenameLayoutValue(currentName);
    setRenameError(null);
  };

  const handleRenameSubmit = async () => {
    if (!renamingLayoutId) return;
    const trimmed = renameLayoutValue.trim();
    const target = layouts.find((l) => l.id === renamingLayoutId);
    if (!target) {
      setRenamingLayoutId(null);
      setRenameError(null);
      return;
    }
    if (trimmed === target.name) {
      setRenamingLayoutId(null);
      setRenameError(null);
      return;
    }
    const error = validateLayoutName(trimmed, layouts, renamingLayoutId);
    if (error) {
      setRenameError(error);
      return;
    }
    setRenameError(null);
    const result = onRenameLayout(renamingLayoutId, trimmed);
    if (
      typeof result === "object" &&
      result !== null &&
      typeof (result as PromiseLike<boolean>).then === "function"
    ) {
      const ok = await result;
      if (ok) {
        setRenamingLayoutId(null);
        setRenameLayoutValue("");
        setRenameError(null);
      }
      return;
    }
    if (result === true) {
      setRenamingLayoutId(null);
      setRenameLayoutValue("");
      setRenameError(null);
      return;
    }
    if (result === false) return;
    pendingLayoutActionRef.current = {
      kind: "rename",
      layoutId: renamingLayoutId,
      newName: trimmed,
    };
  };

  const pages = profile?.pages ?? [];

  useEffect(() => {
    if (selectedPageId !== "all" && !pages.some((p) => p.id === selectedPageId)) {
      setSelectedPageId("all");
    }
  }, [pages, selectedPageId]);

  useEffect(() => {
    if (confirmDeleteLayoutId && !layouts.some((l) => l.id === confirmDeleteLayoutId)) {
      setConfirmDeleteLayoutId(null);
    }
    if (renamingLayoutId && !layouts.some((l) => l.id === renamingLayoutId)) {
      setRenamingLayoutId(null);
      setRenameLayoutValue("");
      setRenameError(null);
    }
  }, [layouts, confirmDeleteLayoutId, renamingLayoutId]);

  const visiblePages = useMemo(
    () =>
      selectedPageId === "all"
        ? pages
        : pages.filter((page) => page.id === selectedPageId),
    [pages, selectedPageId]
  );

  const stats = useMemo(() => {
    const all = pages.flatMap((page) => page.slots).filter(isCalibratableSlot);
    const done = all.filter((slot) => slot.calibrated !== false).length;
    return { done, total: all.length };
  }, [pages]);

  return (
    <div className="flex flex-col gap-4">
      {/* Open Canvas 2025 M3 Expressive Title & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px] font-bold tracking-tight">坐标标定</h1>
          <span
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-primary)",
              boxShadow: "var(--m3-card-shadow)",
            }}
            className="rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-bold"
          >
            {stats.done} / {stats.total} 已标定
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <FilterTab
            active={selectedPageId === "all"}
            label="全部页面"
            onClick={() => setSelectedPageId("all")}
          />
          {pages.map((page) => (
            <FilterTab
              key={page.id}
              active={selectedPageId === page.id}
              label={page.name}
              onClick={() => setSelectedPageId(page.id)}
            />
          ))}
        </div>
      </div>

      {/* Layout preset bar Bento card */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento flex flex-col gap-3 p-5"
      >

        {/* Multi-Layout Coordinate Preset Switcher & Creator */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="flex flex-col gap-2.5 rounded-[20px] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                style={{ color: "var(--m3-text-subtle)" }}
                className="mr-1 text-[11px] font-bold"
              >
                界面布局预设
              </span>
              {layouts.map((layout) => {
                const active = layout.id === activeLayoutId;
                const counts = profile
                  ? countLayoutCalibratedSlots(profile, layout)
                  : { done: 0, total: 0 };
                return (
                  <div
                    key={layout.id}
                    className="inline-flex items-center gap-0.5"
                  >
                    <button
                      type="button"
                      disabled={saving}
                      data-active={active ? "true" : "false"}
                      onClick={() => onSwitchLayout(layout.id)}
                      style={{
                        backgroundColor: active
                          ? "var(--m3-primary)"
                          : "var(--m3-surface-card)",
                        color: active
                          ? "var(--m3-on-primary)"
                          : "var(--m3-text)",
                      }}
                      className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11.5px] font-semibold disabled:opacity-50"
                    >
                      <span>{layout.name}</span>
                      <span className="font-mono text-[10px] opacity-75">
                        {counts.done}/{counts.total}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      title={`重命名布局「${layout.name}」`}
                      onClick={() => startRenamingLayout(layout.id, layout.name)}
                      style={
                        renamingLayoutId === layout.id
                          ? {
                              backgroundColor: "var(--m3-primary-container)",
                              color: "var(--m3-on-primary-container)",
                            }
                          : { color: "var(--m3-text-subtle)" }
                      }
                      className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full opacity-70 transition-colors hover:opacity-100 disabled:opacity-40"
                    >
                      <IconEdit className="h-2.5 w-2.5" />
                    </button>
                    {layouts.length > 1 && layout.id !== "default" && (
                      <button
                        type="button"
                        disabled={saving}
                        title={`删除布局「${layout.name}」`}
                        onClick={() => {
                          setRenamingLayoutId(null);
                          setRenameError(null);
                          setConfirmDeleteLayoutId((prev) =>
                            prev === layout.id ? null : layout.id
                          );
                        }}
                        className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--m3-text-muted)] opacity-75 transition-colors hover:bg-[#EF4444]/16 hover:text-[#DC2626] hover:opacity-100"
                      >
                        <IconClose className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setRenamingLayoutId(null);
                setRenameError(null);
                setConfirmDeleteLayoutId(null);
                setCreateError(null);
                setCreatingLayout((prev) => !prev);
              }}
              style={{
                backgroundColor: "var(--m3-tertiary-container)",
                color: "var(--m3-on-tertiary-container)",
              }}
              className="m3-morph-pill px-3 py-1 text-[11.5px] font-semibold"
            >
              {creatingLayout ? "收起" : "+ 新建布局"}
            </button>
          </div>

          <AnimatePresence>
            {renamingLayoutId && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={SPRING_EXPRESSIVE}
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      style={{ color: "var(--m3-text-muted)" }}
                      className="text-[11.5px] font-semibold"
                    >
                      重命名「
                      {layouts.find((l) => l.id === renamingLayoutId)?.name ??
                        renamingLayoutId}
                      」
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={renameLayoutValue}
                      onChange={(e) => {
                        setRenameLayoutValue(e.target.value);
                        if (renameError) setRenameError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleRenameSubmit();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          e.nativeEvent.stopPropagation();
                          setRenamingLayoutId(null);
                          setRenameError(null);
                        }
                      }}
                      placeholder="输入新的布局名称"
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text)",
                      }}
                      className="min-w-[180px] flex-1 rounded-full px-3.5 py-1.5 text-[12px] outline-none placeholder:opacity-55"
                    />
                    <button
                      type="button"
                      disabled={!renameLayoutValue.trim() || saving}
                      onClick={() => void handleRenameSubmit()}
                      style={{
                        backgroundColor: "var(--m3-primary)",
                        color: "var(--m3-on-primary)",
                      }}
                      className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
                    >
                      保存名称
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingLayoutId(null);
                        setRenameError(null);
                      }}
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="m3-morph-pill px-3 py-1.5 text-[11.5px] font-medium"
                    >
                      取消
                    </button>
                  </div>
                  {renameError && (
                    <div
                      style={{ color: "var(--m3-danger-text)" }}
                      className="text-[11px] font-semibold"
                    >
                      {renameError}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {confirmDeleteLayoutId && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={SPRING_EXPRESSIVE}
                className="overflow-hidden"
              >
                <div
                  style={{ backgroundColor: "var(--m3-danger-banner-bg)" }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2 text-[11.5px]"
                >
                  <span
                    style={{ color: "var(--m3-danger-text)" }}
                    className="font-semibold"
                  >
                    确认删除布局「
                    {layouts.find((l) => l.id === confirmDeleteLayoutId)?.name ??
                      confirmDeleteLayoutId}
                    」及其全部已拾取坐标？
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        const targetId = confirmDeleteLayoutId;
                        setConfirmDeleteLayoutId(null);
                        onDeleteLayout(targetId);
                      }}
                      style={{
                        backgroundColor: "var(--m3-danger-solid, #DC2626)",
                        color: "var(--m3-on-danger-solid, #FFFFFF)",
                      }}
                      className="m3-morph-pill shrink-0 whitespace-nowrap px-3 py-1 text-[11px] font-semibold disabled:opacity-50"
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLayoutId(null)}
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="m3-morph-pill px-2.5 py-1 text-[11px] font-medium"
                    >
                      取消
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {creatingLayout && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={SPRING_EXPRESSIVE}
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={newLayoutName}
                      onChange={(e) => {
                        setNewLayoutName(e.target.value);
                        if (createError) setCreateError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleCreateSubmit();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          e.nativeEvent.stopPropagation();
                          setCreatingLayout(false);
                          setCreateError(null);
                        }
                      }}
                      placeholder="输入布局名称（如：双屏展开节点）"
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text)",
                      }}
                      className="min-w-[200px] flex-1 rounded-full px-3.5 py-1.5 text-[12px] outline-none placeholder:opacity-55"
                    />
                    <label
                      style={{ color: "var(--m3-text-muted)" }}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px]"
                    >
                      <input
                        type="checkbox"
                        checked={copyCurrentCoords}
                        onChange={(e) => setCopyCurrentCoords(e.target.checked)}
                        className="accent-[var(--m3-primary)]"
                      />
                      <span>复制当前坐标</span>
                    </label>
                    <button
                      type="button"
                      disabled={!newLayoutName.trim() || saving}
                      onClick={() => void handleCreateSubmit()}
                      style={{
                        backgroundColor: "var(--m3-primary)",
                        color: "var(--m3-on-primary)",
                      }}
                      className="m3-morph-pill shrink-0 whitespace-nowrap px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
                    >
                      创建并切换
                    </button>
                  </div>
                  {createError && (
                    <div
                      style={{ color: "var(--m3-danger-text)" }}
                      className="text-[11px] font-semibold"
                    >
                      {createError}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Active calibrating / paused guided banner */}
        <AnimatePresence>
          {(isCalibrating || isGuidedPaused) && (
            <motion.div
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={SPRING_EXPRESSIVE}
              className="overflow-hidden"
            >
              {isGuidedPaused ? (
                <div
                  style={{
                    backgroundColor: "var(--m3-warn-banner-bg)",
                    color: "var(--m3-warn-text)",
                  }}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <span
                      style={{
                        backgroundColor: "var(--m3-warn-bg)",
                        color: "var(--m3-warn-text)",
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      <IconPause className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
                        <span>
                          连续引导已暂停 · 下一项：
                          {nextGuidedItem
                            ? `${nextGuidedItem.slot.label} · ${COORD_FIELD_META[nextGuidedItem.field].short}`
                            : "待继续"}
                        </span>
                        {guidedTotal > 0 && (
                          <span
                            style={{
                              backgroundColor: "var(--m3-warn-bg)",
                              color: "var(--m3-warn-text)",
                            }}
                            className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                          >
                            进度 {guidedCompleted} / {guidedTotal}
                          </span>
                        )}
                      </div>
                      <div
                        style={{ color: "var(--m3-warn-banner-sub)" }}
                        className="mt-0.5 text-[11.5px]"
                      >
                        当前已暂停拾取，可自由点击 DaVinci Resolve 翻页或切换面板（不会误记录坐标），就绪后点击「继续拾取」
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      onClick={onResumeGuided}
                      style={{
                        backgroundColor: "var(--m3-primary)",
                        color: "var(--m3-on-primary)",
                      }}
                      className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      <IconPlay className="h-3.5 w-3.5" />
                      <span>继续拾取</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      onClick={onCancelPick}
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text)",
                      }}
                      className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      结束引导
                    </motion.button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <motion.span
                      animate={{ scale: [1, 1.16, 1], opacity: [1, 0.6, 1] }}
                      transition={{
                        duration: 1.2,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                      style={{
                        backgroundColor: "var(--m3-primary)",
                        color: "var(--m3-on-primary)",
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      <IconCrosshair className="h-4 w-4" />
                    </motion.span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
                        <span>
                          正在拾取：
                          {pendingPick?.displayLabel ??
                            (state.activeSlotLabel || "目标点")}
                        </span>
                        {isGuidedSession && guidedTotal > 0 ? (
                          <span
                            style={{
                              backgroundColor: "var(--m3-primary)",
                              color: "var(--m3-on-primary)",
                            }}
                            className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                          >
                            连续引导 {Math.min(guidedTotal, guidedCompleted + 1)} /{" "}
                            {guidedTotal}
                          </span>
                        ) : (
                          guidedQueueRemaining > 0 && (
                            <span
                              style={{
                                backgroundColor: "var(--m3-primary)",
                                color: "var(--m3-on-primary)",
                              }}
                              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                            >
                              连续引导 · 剩余 {guidedQueueRemaining} 项
                            </span>
                          )
                        )}
                      </div>
                      {isPickingPanelSwitch ? (
                        <div
                          style={{
                            backgroundColor: "var(--m3-warn-banner-bg)",
                            color: "var(--m3-warn-text)",
                          }}
                          className="mt-1 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                        >
                          提示：{PANEL_SWITCH_ACTIVE_HINT}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11.5px] opacity-80">
                          请切回 DaVinci Resolve 窗口，物理鼠标左键点击目标点完成拾取（按 ESC 取消）
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {mock && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => mockBackend.simulateCoordPick()}
                        style={{
                          backgroundColor: "var(--m3-primary)",
                          color: "var(--m3-on-primary)",
                        }}
                        className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
                      >
                        Mock 模拟点击拾取
                      </motion.button>
                    )}
                    {isGuidedSession && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        transition={SPRING_SNAPPY}
                        onClick={onPauseGuided}
                        style={{
                          backgroundColor: "var(--m3-tertiary-container)",
                          color: "var(--m3-on-tertiary-container)",
                        }}
                        className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold"
                      >
                        <IconPause className="h-3.5 w-3.5" />
                        <span>暂停拾取（翻页用）</span>
                      </motion.button>
                    )}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      onClick={onCancelPick}
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text)",
                      }}
                      className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      取消拾取
                    </motion.button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Bento cards per SlotPage */}
      <div className="grid grid-cols-12 gap-4">
        {visiblePages.map((page, pageIndex) => {
          const calibratableSlots = page.slots.filter(isCalibratableSlot);
          const calibratedCount = calibratableSlots.filter(
            (slot) => slot.calibrated !== false
          ).length;
          const uncalibratedCount = calibratableSlots.length - calibratedCount;

          return (
            <motion.section
              key={page.id}
              custom={pageIndex + 1}
              variants={BENTO_CARD_VARIANTS}
              initial="initial"
              animate="animate"
              className="m3-bento col-span-12 p-6"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-[15.5px] font-bold">{page.name}</h3>
                  <span
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  >
                    {page.stickBinding === "left" ? "左摇杆绑定" : "右摇杆绑定"}
                  </span>
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="font-mono text-[11.5px]"
                  >
                    {calibratableSlots.length > 0
                      ? `${calibratedCount} / ${calibratableSlots.length}`
                      : "免标定页"}
                  </span>
                </div>

                {calibratableSlots.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {page.slots.length > 1 && (
                      <span
                        style={{ color: "var(--m3-text-subtle)" }}
                        className="text-[11px]"
                      >
                        拖拽卡片或点击 ‹ › 自由排序
                      </span>
                    )}
                    <motion.button
                      type="button"
                      disabled={saving || isCalibrating || isGuidedPaused}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => onStartGuidedPage(page.id)}
                      style={{
                        backgroundColor: "var(--m3-primary-container)",
                        color: "var(--m3-on-primary-container)",
                      }}
                      className="m3-morph-pill flex items-center gap-1.5 px-4 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
                    >
                      <IconSparkles className="h-3.5 w-3.5" />
                      <span>
                        {uncalibratedCount > 0
                          ? `连续标定本页未标定主锚点 (${uncalibratedCount})`
                          : "重新连续标定本页主锚点"}
                      </span>
                    </motion.button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {page.slots.map((slot, slotIdx) => {
                  const isRepeatSlot = !isCalibratableSlot(slot);
                  const calibrated = isRepeatSlot || slot.calibrated !== false;
                  const isSlotPicking =
                    isCalibrating &&
                    pendingPick?.slotId === slot.id &&
                    pendingPick?.field === "pos";
                  const isActiveRuntime = state.activeSlotId === slot.id;
                  const isDraggingThis =
                    dragState?.pageId === page.id &&
                    dragState.fromIndex === slotIdx;
                  const isDropTarget =
                    dragState?.pageId === page.id &&
                    dragState.fromIndex !== slotIdx &&
                    dragOverIndex === slotIdx;

                  return (
                    <div
                      key={slot.id}
                      draggable={
                        !reorderDisabled &&
                        page.slots.length > 1 &&
                        dragHandleSlotId === slot.id
                      }
                      onDragStart={(e) => {
                        if (
                          reorderDisabled ||
                          page.slots.length <= 1 ||
                          dragHandleSlotId !== slot.id
                        ) {
                          e.preventDefault();
                          return;
                        }
                        const target = e.target as HTMLElement | null;
                        if (target?.closest("input, select, textarea, button")) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", slot.id);
                        setDragState({ pageId: page.id, fromIndex: slotIdx });
                        setDragOverIndex(slotIdx);
                      }}
                      onDragOver={(e) => {
                        if (!dragState || dragState.pageId !== page.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverIndex !== slotIdx) {
                          setDragOverIndex(slotIdx);
                        }
                      }}
                      onDrop={(e) => {
                        if (!dragState || dragState.pageId !== page.id) return;
                        e.preventDefault();
                        const fromIndex = dragState.fromIndex;
                        setDragHandleSlotId(null);
                        setDragState(null);
                        setDragOverIndex(null);
                        if (fromIndex !== slotIdx) {
                          onReorderSlot(page.id, fromIndex, slotIdx);
                        }
                      }}
                      onDragEnd={() => {
                        setDragHandleSlotId(null);
                        setDragState(null);
                        setDragOverIndex(null);
                      }}
                      style={{
                        backgroundColor: isSlotPicking
                          ? "var(--m3-primary-container)"
                          : isActiveRuntime
                            ? "var(--m3-surface-elevated)"
                            : "var(--m3-surface-recessed)",
                        boxShadow: isDropTarget
                          ? "inset 0 0 0 2px var(--m3-primary)"
                          : undefined,
                        opacity: isDraggingThis ? 0.45 : 1,
                      }}
                      className="flex flex-col justify-between gap-3 rounded-[22px] p-4 transition-all"
                    >
                      {/* Slot Header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-1.5">
                          {page.slots.length > 1 && (
                            <span
                              title={
                                reorderDisabled
                                  ? "标定期间暂不可拖动排序"
                                  : "按住手柄拖拽调整槽位顺序"
                              }
                              onPointerDown={() => {
                                if (!reorderDisabled && page.slots.length > 1) {
                                  setDragHandleSlotId(slot.id);
                                }
                              }}
                              onPointerUp={() => setDragHandleSlotId(null)}
                              onPointerCancel={() => setDragHandleSlotId(null)}
                              style={{ color: "var(--m3-text-subtle)" }}
                              className={`mt-0.5 flex h-5 w-4 shrink-0 items-center justify-center opacity-55 transition-opacity hover:opacity-100 ${
                                reorderDisabled
                                  ? "cursor-default opacity-30"
                                  : "cursor-grab active:cursor-grabbing"
                              }`}
                            >
                              <IconGripVertical className="h-3.5 w-3.5" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                style={{
                                  backgroundColor: "var(--m3-surface-card)",
                                  color: "var(--m3-text-subtle)",
                                }}
                                className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-bold"
                              >
                                {slotIdx + 1}
                              </span>
                              <span className="truncate text-[14px] font-semibold">
                                {slot.label}
                              </span>
                            </div>
                            <div
                              style={{ color: "var(--m3-text-subtle)" }}
                              className="mt-0.5 font-mono text-[10.5px]"
                            >
                              {slot.id} ·{" "}
                              {slot.kind === "drag_2d"
                                ? "2D 拖拽"
                                : slot.kind === "drag_1d"
                                  ? "1D 水平"
                                  : "1D 变频连发"}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {page.slots.length > 1 && (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={reorderDisabled || slotIdx === 0}
                                title="向前移动一位"
                                onClick={() =>
                                  onReorderSlot(page.id, slotIdx, slotIdx - 1)
                                }
                                style={{
                                  backgroundColor: "var(--m3-surface-card)",
                                  color: "var(--m3-text-muted)",
                                }}
                                className="flex h-5 w-5 items-center justify-center rounded-full transition-opacity hover:opacity-100 disabled:opacity-30"
                              >
                                <IconChevronLeft className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  reorderDisabled ||
                                  slotIdx === page.slots.length - 1
                                }
                                title="向后移动一位"
                                onClick={() =>
                                  onReorderSlot(page.id, slotIdx, slotIdx + 1)
                                }
                                style={{
                                  backgroundColor: "var(--m3-surface-card)",
                                  color: "var(--m3-text-muted)",
                                }}
                                className="flex h-5 w-5 items-center justify-center rounded-full transition-opacity hover:opacity-100 disabled:opacity-30"
                              >
                                <IconChevronRight className="h-3 w-3" />
                              </button>
                            </div>
                          )}

                          {isRepeatSlot ? (
                            <span
                              style={{
                                backgroundColor: "var(--m3-primary-container)",
                                color: "var(--m3-on-primary-container)",
                              }}
                              className="shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                            >
                              免标定
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={saving || isSlotPicking}
                              title={
                                calibrated
                                  ? `点击单独重标「${slot.label}」主锚点`
                                  : `点击标定「${slot.label}」主锚点`
                              }
                              onClick={() => onStartPick(slot, "pos")}
                              style={
                                isSlotPicking
                                  ? {
                                      backgroundColor: "var(--m3-primary)",
                                      color: "var(--m3-on-primary)",
                                    }
                                  : calibrated
                                    ? {
                                        backgroundColor: "var(--m3-ok-bg)",
                                        color: "var(--m3-ok-text)",
                                      }
                                    : {
                                        backgroundColor: "var(--m3-surface-card)",
                                        color: "var(--m3-text-muted)",
                                      }
                              }
                              className="group/badge relative inline-flex h-[22px] min-w-[64px] shrink-0 items-center justify-center overflow-hidden rounded-full px-2.5 text-[10.5px] font-semibold transition-all disabled:opacity-75"
                            >
                              {isSlotPicking ? (
                                <span>拾取中...</span>
                              ) : (
                                <>
                                  <span className="transition-opacity duration-150 group-hover/badge:opacity-0 group-focus-visible/badge:opacity-0">
                                    {calibrated ? "已标定" : "待标定"}
                                  </span>
                                  <span
                                    style={{
                                      backgroundColor: "var(--m3-primary)",
                                      color: "var(--m3-on-primary)",
                                    }}
                                    className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover/badge:opacity-100 group-focus-visible/badge:opacity-100"
                                  >
                                    {calibrated ? "修改标定" : "立即标定"}
                                  </span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 4 interactive coordinate pick tiles OR repeat summary */}
                      {isRepeatSlot ? (
                        <div
                          style={{
                            backgroundColor: "var(--m3-surface-card)",
                            color: "var(--m3-text-muted)",
                          }}
                          className="flex flex-col gap-1.5 rounded-[16px] p-3 text-[11.5px]"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                            <span style={{ color: "var(--m3-text)" }} className="font-semibold">
                              {(slot.repeatConfig?.negativeKeys ?? ["Left"]).join("+")} ↔{" "}
                              {(slot.repeatConfig?.positiveKeys ?? ["Right"]).join("+")}
                            </span>
                            <span style={{ color: "var(--m3-primary)" }} className="font-semibold">
                              {slot.repeatConfig?.minRateHz ?? 2}–{slot.repeatConfig?.maxRateHz ?? 24} Hz
                            </span>
                          </div>
                          <div
                            style={{ color: "var(--m3-text-subtle)" }}
                            className="text-[10.5px] leading-relaxed"
                          >
                            {(slot.repeatConfig?.axis ?? "x") === "y" ? "垂直 Y 轴" : "水平 X 轴"}变频键盘扫描码连发，不占用鼠标光标，无需拾取屏幕坐标。
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {FIELDS.map((field) => {
                            const meta = COORD_FIELD_META[field];
                            const point =
                              field === "pos"
                                ? calibrated
                                  ? slot.pos
                                  : undefined
                                : slot[field];
                            const isPickingThis =
                              isCalibrating &&
                              pendingPick?.slotId === slot.id &&
                              pendingPick?.field === field;
                            const canClear = Boolean(point);
                            const canSyncPage =
                              field === "panelSwitchPos" &&
                              Boolean(slot.panelSwitchPos) &&
                              calibratableSlots.length > 1;

                            return (
                              <div
                                key={field}
                                style={{
                                  backgroundColor: isPickingThis
                                    ? "var(--m3-primary)"
                                    : "var(--m3-surface-card)",
                                  color: isPickingThis
                                    ? "var(--m3-on-primary)"
                                    : "var(--m3-text)",
                                }}
                                className="group relative flex flex-col justify-between rounded-[16px] p-2.5 transition-all hover:opacity-92"
                              >
                                <button
                                  type="button"
                                  disabled={saving}
                                  title={`${meta.label}：${meta.hint}`}
                                  onClick={() => onStartPick(slot, field)}
                                  className="flex w-full flex-col items-start text-left"
                                >
                                  <span
                                    style={{
                                      color: isPickingThis
                                        ? "rgba(255,255,255,0.85)"
                                        : field === "pos" && !calibrated
                                          ? "var(--m3-primary)"
                                          : "var(--m3-text-subtle)",
                                    }}
                                    className="text-[10px] font-semibold"
                                  >
                                    {meta.short}
                                  </span>
                                  <div
                                    style={{
                                      color: isPickingThis
                                        ? "#FFFFFF"
                                        : point
                                          ? "var(--m3-text)"
                                          : "var(--m3-text-subtle)",
                                    }}
                                    className="mt-1 w-full truncate font-mono text-[11px] font-semibold"
                                  >
                                    {isPickingThis ? "等待点击..." : formatPoint(point)}
                                  </div>
                                </button>

                                {/* Quick clear / sync actions */}
                                <div className="mt-1.5 flex items-center justify-between gap-1">
                                  {canSyncPage && slot.panelSwitchPos ? (
                                    <button
                                      type="button"
                                      disabled={saving}
                                      title="将该切页图标坐标同步到本页全部拖拽槽位"
                                      onClick={() =>
                                        onApplyPanelSwitchToPage(
                                          page.id,
                                          slot.panelSwitchPos!
                                        )
                                      }
                                      style={{
                                        backgroundColor: "var(--m3-primary-container)",
                                        color: "var(--m3-on-primary-container)",
                                      }}
                                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                                    >
                                      <IconCopy className="h-2.5 w-2.5" />
                                      <span>同步本页</span>
                                    </button>
                                  ) : (
                                    <span
                                      style={{
                                        color: isPickingThis
                                          ? "rgba(255,255,255,0.75)"
                                          : "var(--m3-text-subtle)",
                                      }}
                                      className="text-[9.5px]"
                                    >
                                      {point ? "点击重拾" : "未拾取"}
                                    </span>
                                  )}

                                  {canClear && !isPickingThis && (
                                    <button
                                      type="button"
                                      disabled={saving}
                                      title={`清除${meta.label}`}
                                      onClick={() => onClearCoord(slot, field)}
                                      className="flex h-4 w-4 items-center justify-center rounded-full text-[var(--m3-text-muted)] opacity-75 transition-colors hover:bg-[#EF4444]/18 hover:text-[#DC2626] hover:opacity-100"
                                    >
                                      <IconClose className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Per-slot sensitivity scale fine-tune */}
                      <SlotSensitivityControl
                        scale={slot.sensitivityScale}
                        disabled={saving}
                        commitMode="release"
                        compact
                        onCommit={(nextScale) =>
                          onChangeSlotScale(slot, nextScale)
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </motion.section>
          );
        })}
      </div>
    </div>
  );
}

function FilterTab({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        backgroundColor: active ? "var(--m3-primary)" : "var(--m3-surface-card)",
        color: active ? "var(--m3-on-primary)" : "var(--m3-text-muted)",
        boxShadow: active ? "none" : "var(--m3-card-shadow)",
      }}
      className="m3-morph-pill cursor-pointer px-3.5 py-1.5 text-[12px] font-semibold transition-colors"
    >
      {label}
    </button>
  );
}
