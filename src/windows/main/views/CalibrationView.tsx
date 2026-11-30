import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  isMockMode,
  mockBackend,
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
  IconClose,
  IconCopy,
  IconCrosshair,
  IconSparkles,
} from "../../../components/Icons";
import {
  COORD_FIELD_META,
  type CoordField,
  type PendingCoordPick,
} from "../calibrationUtils";

interface CalibrationViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  pendingPick: PendingCoordPick | null;
  guidedQueueRemaining: number;
  saving: boolean;
  onStartPick: (slot: AnchorSlot, field: CoordField) => void;
  onStartGuidedPage: (pageId: string) => void;
  onCancelPick: () => void;
  onClearCoord: (slot: AnchorSlot, field: CoordField) => void;
  onApplyPanelSwitchToPage: (pageId: string, point: RelativePoint) => void;
  onChangeSlotScale: (slot: AnchorSlot, scale: number | undefined) => void;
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
  saving,
  onStartPick,
  onStartGuidedPage,
  onCancelPick,
  onClearCoord,
  onApplyPanelSwitchToPage,
  onChangeSlotScale,
}: CalibrationViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>("all");
  const isCalibrating = state.mode === "calibrating";
  const mock = isMockMode();

  const pages = profile?.pages ?? [];
  const visiblePages = useMemo(
    () =>
      selectedPageId === "all"
        ? pages
        : pages.filter((page) => page.id === selectedPageId),
    [pages, selectedPageId]
  );

  const stats = useMemo(() => {
    const all = pages.flatMap((page) => page.slots);
    const done = all.filter((slot) => slot.calibrated !== false).length;
    return { done, total: all.length };
  }, [pages]);

  return (
    <div className="flex flex-col gap-4">
      {/* Top calibration header & filter */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="flex flex-col gap-4 rounded-[24px] bg-[#1E1F22] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-[#3B82F6]/20 text-[#60A5FA]">
              <IconCrosshair className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-semibold text-[#F2F4F8]">
                  相对客户区坐标标定工作台
                </h2>
                <span className="rounded-full bg-[#16171A] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#60A5FA]">
                  {stats.done} / {stats.total} 主锚点已标定
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-[#A1A7B3]">
                点击任意槽位点位卡即可进入拾取，再切回 DaVinci Resolve 窗口左键点击目标点自动写入保存。
              </p>
            </div>
          </div>

          {/* Page filter pills */}
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#16171A] p-1">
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

        {/* Active calibrating guidance bar */}
        <AnimatePresence>
          {isCalibrating && (
            <motion.div
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={SPRING_EXPRESSIVE}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[#1A263A] px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <motion.span
                    animate={{ scale: [1, 1.18, 1], opacity: [1, 0.55, 1] }}
                    transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3B82F6] text-white"
                  >
                    <IconCrosshair className="h-4 w-4" />
                  </motion.span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[#F2F4F8]">
                      <span>
                        正在拾取：{pendingPick?.displayLabel ?? (state.activeSlotLabel || "目标点")}
                      </span>
                      {guidedQueueRemaining > 0 && (
                        <span className="rounded-full bg-[#3B82F6]/28 px-2 py-0.5 text-[10.5px] font-semibold text-[#93C5FD]">
                          连续引导 · 剩余 {guidedQueueRemaining} 项
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[#93C5FD]">
                      请切回 DaVinci Resolve 窗口，物理鼠标左键点击目标点完成拾取（按 ESC 取消）
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {mock && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => mockBackend.simulateCoordPick()}
                      className="rounded-full bg-[#3B82F6] px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#2563EB]"
                    >
                      Mock 模拟点击拾取
                    </motion.button>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    transition={SPRING_SNAPPY}
                    onClick={onCancelPick}
                    className="rounded-full bg-[#282A2E] px-3.5 py-1.5 text-[11.5px] font-semibold text-[#F2F4F8] hover:bg-[#303338]"
                  >
                    取消拾取
                  </motion.button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Bento cards per SlotPage */}
      <div className="grid grid-cols-12 gap-4">
        {visiblePages.map((page, pageIndex) => {
          const calibratedCount = page.slots.filter(
            (slot) => slot.calibrated !== false
          ).length;
          const uncalibratedCount = page.slots.length - calibratedCount;

          return (
            <motion.section
              key={page.id}
              custom={pageIndex + 1}
              variants={BENTO_CARD_VARIANTS}
              initial="initial"
              animate="animate"
              className="col-span-12 rounded-[24px] bg-[#1E1F22] p-5"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-[15px] font-semibold text-[#F2F4F8]">
                    {page.name}
                  </h3>
                  <span className="rounded-full bg-[#16171A] px-2.5 py-0.5 text-[11px] text-[#A1A7B3]">
                    {page.stickBinding === "left" ? "左摇杆绑定" : "右摇杆绑定"}
                  </span>
                  <span className="font-mono text-[11.5px] text-[#A1A7B3]">
                    {calibratedCount} / {page.slots.length}
                  </span>
                </div>

                <motion.button
                  type="button"
                  disabled={saving || isCalibrating}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => onStartGuidedPage(page.id)}
                  className="flex items-center gap-1.5 rounded-full bg-[#3B82F6]/18 px-3.5 py-1.5 text-[11.5px] font-semibold text-[#60A5FA] transition-colors hover:bg-[#3B82F6]/28 disabled:opacity-45"
                >
                  <IconSparkles className="h-3.5 w-3.5" />
                  <span>
                    {uncalibratedCount > 0
                      ? `连续标定本页未标定主锚点 (${uncalibratedCount})`
                      : "重新连续标定本页主锚点"}
                  </span>
                </motion.button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {page.slots.map((slot) => {
                  const calibrated = slot.calibrated !== false;
                  const isSlotPicking =
                    isCalibrating && pendingPick?.slotId === slot.id;
                  const isActiveRuntime = state.activeSlotId === slot.id;

                  return (
                    <div
                      key={slot.id}
                      className={`flex flex-col justify-between gap-3 rounded-[20px] p-4 transition-colors ${
                        isSlotPicking
                          ? "bg-[#1D283B]"
                          : isActiveRuntime
                            ? "bg-[#24262B]"
                            : "bg-[#16171A]"
                      }`}
                    >
                      {/* Slot Header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] font-semibold text-[#F2F4F8]">
                            {slot.label}
                          </div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-[#6F7684]">
                            {slot.id} · {slot.kind === "drag_2d" ? "2D 拖拽" : "1D 水平"}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                            calibrated
                              ? "bg-[#34D399]/16 text-[#34D399]"
                              : "bg-[#282A2E] text-[#A1A7B3]"
                          }`}
                        >
                          {calibrated ? "已标定" : "待标定"}
                        </span>
                      </div>

                      {/* 4 interactive coordinate pick tiles */}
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
                            page.slots.length > 1;

                          return (
                            <div
                              key={field}
                              className={`group relative flex flex-col justify-between rounded-[14px] p-2.5 transition-colors ${
                                isPickingThis
                                  ? "bg-[#3B82F6]/26"
                                  : point
                                    ? "bg-[#1E1F22] hover:bg-[#282A2E]"
                                    : "bg-[#1E1F22]/65 hover:bg-[#282A2E]"
                              }`}
                            >
                              <button
                                type="button"
                                disabled={saving}
                                title={`${meta.label}：${meta.hint}`}
                                onClick={() => onStartPick(slot, field)}
                                className="flex w-full flex-col items-start text-left"
                              >
                                <div className="flex w-full items-center justify-between gap-1">
                                  <span
                                    className={`text-[10px] font-medium ${
                                      isPickingThis
                                        ? "text-[#93C5FD]"
                                        : field === "pos" && !calibrated
                                          ? "text-[#60A5FA]"
                                          : "text-[#6F7684]"
                                    }`}
                                  >
                                    {meta.short}
                                  </span>
                                </div>
                                <div
                                  className={`mt-1 w-full truncate font-mono text-[11px] font-medium ${
                                    isPickingThis
                                      ? "text-white"
                                      : point
                                        ? "text-[#F2F4F8]"
                                        : "text-[#6F7684]"
                                  }`}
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
                                    title="将该切页图标坐标同步到本页全部槽位"
                                    onClick={() =>
                                      onApplyPanelSwitchToPage(
                                        page.id,
                                        slot.panelSwitchPos!
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-full bg-[#3B82F6]/16 px-1.5 py-0.5 text-[9.5px] font-medium text-[#60A5FA] hover:bg-[#3B82F6]/28"
                                  >
                                    <IconCopy className="h-2.5 w-2.5" />
                                    <span>同步本页</span>
                                  </button>
                                ) : (
                                  <span className="text-[9.5px] text-[#6F7684]/80">
                                    {point ? "点击重拾" : "未拾取"}
                                  </span>
                                )}

                                {canClear && !isPickingThis && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    title={`清除${meta.label}`}
                                    onClick={() => onClearCoord(slot, field)}
                                    className="flex h-4 w-4 items-center justify-center rounded-full text-[#6F7684] opacity-70 transition-colors hover:bg-[#F87171]/20 hover:text-[#F87171] hover:opacity-100"
                                  >
                                    <IconClose className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Per-slot sensitivity scale fine-tune */}
                      <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[#1E1F22]/75 px-2.5 py-1.5">
                        <span className="text-[10.5px] text-[#6F7684]">
                          单槽位灵敏度
                        </span>
                        <div className="flex items-center gap-1">
                          {[0.6, 1.0, 1.4].map((preset) => {
                            const current = slot.sensitivityScale ?? 1.0;
                            const active = Math.abs(current - preset) < 0.01;
                            return (
                              <button
                                key={preset}
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  onChangeSlotScale(
                                    slot,
                                    preset === 1.0 ? undefined : preset
                                  )
                                }
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                  active
                                    ? "bg-[#3B82F6] text-white"
                                    : "bg-[#16171A] text-[#A1A7B3] hover:text-[#F2F4F8]"
                                }`}
                              >
                                {preset.toFixed(1)}×
                              </button>
                            );
                          })}
                        </div>
                      </div>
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
      className={`relative rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
        active ? "text-white" : "text-[#A1A7B3] hover:text-[#F2F4F8]"
      }`}
    >
      {active && (
        <motion.span
          layoutId="calibration-page-filter-pill"
          transition={SPRING_SNAPPY}
          className="absolute inset-0 rounded-full bg-[#3B82F6]"
        />
      )}
      <span className="relative z-10">{label}</span>
    </button>
  );
}
