import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  isCalibratableSlot,
  resolveLayouts,
  type AppProfile,
  type RuntimeState,
  type WatchdogAlert,
} from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import {
  IconCheck,
  IconChevronRight,
  IconCrosshair,
  IconCurve,
  IconDownload,
  IconGamepad,
  IconLayers,
  IconPause,
  IconPlay,
  IconRotateCcw,
  IconShieldAlert,
  IconUpload,
} from "../../../components/Icons";
import {
  M3CookieButton,
  M3ScallopBadge,
  M3WavyProgressBar,
} from "../../../components/M3Expressive";
import { HudCapsule } from "../../hud";
import { CursorHaloGraphic } from "../../halo";
import type { MainViewId } from "../NavRail";

interface DashboardViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  alert: WatchdogAlert | null;
  saving: boolean;
  suspending: boolean;
  onToggleSuspend: () => void;
  onNavigate: (view: MainViewId) => void;
  onSwitchLayout: (layoutId: string) => void;
  onExportProfile: () => void;
  onImportProfileText: (raw: string) => Promise<void>;
  onImportError?: (title: string, detail?: string) => void;
  onResetDefault: () => Promise<boolean>;
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const MODE_LABELS: Record<
  RuntimeState["mode"],
  { label: string; shortCode: string; pill: string; active: boolean }
> = {
  anchor: { label: "调色锚点模式", shortCode: "AC", pill: "运行中", active: true },
  cursor: { label: "虚拟光标模式", shortCode: "CS", pill: "光标中", active: true },
  calibrating: { label: "坐标标定中", shortCode: "CB", pill: "标定中", active: true },
  suspended: { label: "映射已挂起", shortCode: "ZZ", pill: "已挂起", active: false },
  idle: { label: "待机监控中", shortCode: "ID", pill: "待机中", active: true },
};

const LOCK_LABELS: Record<RuntimeState["cursorLockOwner"], string> = {
  none: "空闲",
  left_stick: "左摇杆",
  right_stick: "右摇杆",
  trigger: "扳机轴",
};

export function DashboardView({
  state,
  profile,
  alert,
  saving,
  suspending,
  onToggleSuspend,
  onNavigate,
  onSwitchLayout,
  onExportProfile,
  onImportProfileText,
  onImportError,
  onResetDefault,
}: DashboardViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const isSuspended = state.mode === "suspended";
  const modeInfo = MODE_LABELS[state.mode];
  const layouts = resolveLayouts(profile);
  const activeLayout =
    layouts.find((l) => l.id === profile?.activeLayoutId) ?? layouts[0];
  const activeLayoutLabel =
    activeLayout?.name ||
    state.activeLayoutName ||
    profile?.activeLayoutId ||
    "默认单屏";

  const calibratableSlots = (
    profile?.pages.flatMap((page) => page.slots) ?? []
  ).filter(isCalibratableSlot);
  const calibratedCount = calibratableSlots.filter(
    (slot) => slot.calibrated !== false
  ).length;
  const totalSlots = calibratableSlots.length;
  const calibrationPct =
    profile && totalSlots > 0
      ? Math.round((calibratedCount / totalSlots) * 100)
      : 0;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const detail = `文件大小 ${sizeMb} MiB，超过 2 MiB 上限`;
      if (onImportError) {
        onImportError("配置文件过大", detail);
      } else {
        console.warn("[import] file too large:", detail);
      }
      return;
    }
    try {
      const text = await file.text();
      await onImportProfileText(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (onImportError) {
        onImportError("读取配置文件失败", message);
      } else {
        console.warn("[import] read failed:", message);
      }
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Open Canvas 2025 M3 Expressive Page Title Row */}
      <div className="flex items-center justify-between px-1">
        <h1 className="text-[22px] font-bold tracking-tight">仪表盘</h1>
        <div
          title={
            state.uipiMismatch
              ? "检测到 UIPI 权限不匹配"
              : "权限与看门狗状态正常"
          }
          style={{
            backgroundColor: state.uipiMismatch
              ? "var(--m3-warn-bg)"
              : "var(--m3-ok-bg)",
            color: state.uipiMismatch
              ? "var(--m3-warn-text)"
              : "var(--m3-ok-text)",
          }}
          className="flex h-9 w-9 items-center justify-center rounded-full"
        >
          {state.uipiMismatch ? (
            <IconShieldAlert className="h-4 w-4" />
          ) : (
            <IconCheck className="h-4 w-4" />
          )}
        </div>
      </div>

      {/* Main 12-Col Bento Grid */}
      <div className="grid grid-cols-12 gap-3.5">
        {/* Hero Status Card with 2025 M3 Expressive Cloud Accent + Scalloped Cookie Button */}
        <motion.section
          custom={0}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento relative col-span-12 flex flex-col justify-between gap-4 overflow-hidden p-5 lg:col-span-7"
        >
          {/* Soft organic cloud accent behind the scalloped cookie toggle (FlClash signature) */}
          <svg
            viewBox="0 0 260 200"
            aria-hidden="true"
            className="pointer-events-none absolute -top-2 -right-4 h-[196px] w-[230px] opacity-85"
          >
            <path
              d="M 96 14 C 145 -6 218 4 252 46 L 260 198 L 122 198 C 82 194 64 164 68 134 C 71 112 52 96 42 74 C 31 50 56 30 96 14 Z"
              fill={
                isSuspended
                  ? "var(--m3-warn-bg)"
                  : "var(--m3-primary-container)"
              }
              opacity="0.72"
            />
          </svg>

          <div className="relative z-10 flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              {/* Top status micro-row */}
              <div className="flex items-center gap-2">
                <span
                  style={{ color: "var(--m3-text-muted)" }}
                  className="text-[12.5px] font-medium"
                >
                  状态
                </span>
                <span
                  style={{
                    backgroundColor: isSuspended
                      ? "var(--m3-warn-bg)"
                      : "var(--m3-ok-bg)",
                    color: isSuspended
                      ? "var(--m3-warn-text)"
                      : "var(--m3-ok-text)",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                >
                  <span
                    style={{
                      backgroundColor: isSuspended
                        ? "var(--m3-warn-text)"
                        : "var(--m3-ok-dot)",
                    }}
                    className="h-1.5 w-1.5 rounded-full"
                  />
                  {modeInfo.pill}
                </span>
              </div>

              {/* Scalloped badge + Mode title + concise meta chips */}
              <div className="flex items-center gap-3">
                <M3ScallopBadge tone={isSuspended ? "neutral" : "primary"} size={44}>
                  {modeInfo.shortCode}
                </M3ScallopBadge>
                <div className="min-w-0">
                  <div className="truncate text-[22px] font-bold leading-tight tracking-tight">
                    {modeInfo.label}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      style={{
                        backgroundColor: "var(--m3-surface-recessed)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    >
                      {state.activePageName || "未选页"}
                    </span>
                    <span
                      style={{
                        backgroundColor: "var(--m3-surface-recessed)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    >
                      {state.activeSlotLabel || "未选槽位"}
                    </span>
                    <span
                      style={{
                        backgroundColor: "var(--m3-surface-recessed)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    >
                      {state.activeLayerLabel ?? "默认层"} · 锁{" "}
                      {LOCK_LABELS[state.cursorLockOwner]}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Iconic 10-Lobe Scalloped M3 Expressive Cookie Pause/Play Toggle */}
            <div className="pr-1">
              <M3CookieButton
                active={!isSuspended}
                disabled={suspending}
                size={76}
                title={isSuspended ? "点击恢复映射" : "点击暂停挂起映射"}
                onClick={onToggleSuspend}
              >
                {isSuspended ? (
                  <IconPlay className="ml-0.5 h-7 w-7" />
                ) : (
                  <IconPause className="h-7 w-7" />
                )}
              </M3CookieButton>
            </div>
          </div>

          {/* Dark DaVinci Resolve HUD & Halo Live Preview Strip */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 rounded-[18px] bg-[#14161B] px-4 py-3 text-[#F2F4F8]">
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 text-[10.5px] font-medium text-[#8B93A3]">
                达芬奇暗场悬浮预览
              </div>
              <div className="flex min-w-0 max-w-full items-center overflow-hidden">
                <HudCapsule state={state} alert={alert} />
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-center">
              <div className="mb-0.5 text-[10px] font-medium text-[#8B93A3]">
                光环
              </div>
              <div className="rounded-[14px] bg-[#0D0F13]">
                <CursorHaloGraphic state={state} />
              </div>
            </div>
          </div>
        </motion.section>

        {/* Calibration Coverage Card with Authentic Wavy Progress Bar */}
        <motion.section
          custom={1}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-5 lg:col-span-5"
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <IconCrosshair
                  style={{ color: "var(--m3-text-muted)" }}
                  className="h-4 w-4"
                />
                <span
                  style={{ color: "var(--m3-text-muted)" }}
                  className="text-[12.5px] font-medium"
                >
                  坐标覆盖 · {activeLayoutLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("calibration")}
                style={{ color: "var(--m3-text-subtle)" }}
                className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] font-medium transition-colors hover:opacity-80"
              >
                <span>去标定</span>
                <IconChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[32px] font-bold leading-none tracking-[-0.03em] tabular-nums">
                  {profile ? `${calibrationPct}%` : "—"}
                </span>
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[12.5px] font-medium"
                >
                  已标定
                </span>
              </div>
              <span
                style={{ color: "var(--m3-text-muted)" }}
                className="shrink-0 whitespace-nowrap text-[12px] font-medium tabular-nums"
              >
                {profile ? `${calibratedCount} / ${totalSlots} 锚点` : "—"}
              </span>
            </div>

            {/* 2025 M3 Expressive Wavy Progress Bar */}
            <M3WavyProgressBar percent={calibrationPct} height={14} />
          </div>

          {/* Clean page completion rows */}
          <div className="flex flex-col gap-1.5">
            {(profile?.pages ?? []).map((page) => {
              const dragSlots = page.slots.filter(isCalibratableSlot);
              const done = dragSlots.filter((s) => s.calibrated !== false).length;
              const total = dragSlots.length;
              const allDone = total === 0 || done === total;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => onNavigate("calibration")}
                  style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                  className="flex cursor-pointer items-center justify-between rounded-[14px] px-3.5 py-2.5 text-left transition-colors hover:opacity-85"
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{
                        backgroundColor: allDone
                          ? "var(--m3-ok-dot)"
                          : "var(--m3-primary)",
                      }}
                      className="h-1.5 w-1.5 rounded-full"
                    />
                    <span className="text-[12.5px] font-semibold">{page.name}</span>
                  </div>
                  <span
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11px] font-medium tabular-nums"
                  >
                    {total > 0 ? `${done}/${total}` : "免标定"} ·{" "}
                    {page.stickBinding === "left" ? "左摇杆" : "右摇杆"}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* Middle FlClash-Style Quick Action Strip: Layout Bar + 2 Expressive Jump Pills */}
        <motion.section
          custom={2}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento col-span-12 flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:col-span-7"
        >
          <div className="flex items-center gap-2 pl-1">
            <IconLayers
              style={{ color: "var(--m3-text-muted)" }}
              className="h-4 w-4"
            />
            <span className="text-[13px] font-semibold">界面布局</span>
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5">
            {layouts.map((layout) => {
              const active = layout.id === (profile?.activeLayoutId ?? "default");
              return (
                <motion.button
                  key={layout.id}
                  type="button"
                  disabled={saving}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => onSwitchLayout(layout.id)}
                  style={{
                    backgroundColor: active
                      ? "var(--m3-primary)"
                      : "var(--m3-surface-recessed)",
                    color: active ? "var(--m3-on-primary)" : "var(--m3-text)",
                  }}
                  className="m3-morph-pill cursor-pointer px-4 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-50"
                >
                  {layout.name}
                </motion.button>
              );
            })}
          </div>
        </motion.section>

        <div className="col-span-12 grid grid-cols-2 gap-3.5 lg:col-span-5">
          <motion.button
            custom={2}
            variants={BENTO_CARD_VARIANTS}
            initial="initial"
            animate="animate"
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => onNavigate("bindings")}
            className="m3-bento flex cursor-pointer items-center justify-between gap-2.5 px-4 py-3 text-left transition-transform hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <span
                style={{ backgroundColor: "var(--m3-primary)", color: "#FFFFFF" }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              >
                <IconGamepad className="h-4 w-4" />
              </span>
              <span className="text-[13px] font-semibold">键位映射</span>
            </div>
            <IconChevronRight
              style={{ color: "var(--m3-text-subtle)" }}
              className="h-4 w-4 shrink-0"
            />
          </motion.button>

          <motion.button
            custom={2}
            variants={BENTO_CARD_VARIANTS}
            initial="initial"
            animate="animate"
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => onNavigate("tuning")}
            className="m3-bento flex cursor-pointer items-center justify-between gap-2.5 px-4 py-3 text-left transition-transform hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <span
                style={{ backgroundColor: "var(--m3-primary)", color: "#FFFFFF" }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              >
                <IconCurve className="h-4 w-4" />
              </span>
              <span className="text-[13px] font-semibold">手感调校</span>
            </div>
            <IconChevronRight
              style={{ color: "var(--m3-text-subtle)" }}
              className="h-4 w-4 shrink-0"
            />
          </motion.button>
        </div>

        {/* Bottom Left: Response Curve Snapshot */}
        <motion.section
          custom={3}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento col-span-12 p-5 md:col-span-6"
        >
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-[14px] font-semibold">左摇杆曲线参数</span>
            <button
              type="button"
              onClick={() => onNavigate("tuning")}
              style={{ color: "var(--m3-text-subtle)" }}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] font-medium hover:opacity-80"
            >
              <span>调校</span>
              <IconChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {profile ? (
            <div className="grid grid-cols-3 gap-2">
              <MetricTile
                label="径向死区"
                value={`${Math.round(profile.leftStickCurve.deadzone * 100)}%`}
              />
              <MetricTile
                label={
                  profile.leftStickCurve.controlPoints &&
                  profile.leftStickCurve.controlPoints.length > 0
                    ? "样条曲线"
                    : "指数曲线"
                }
                value={
                  profile.leftStickCurve.controlPoints &&
                  profile.leftStickCurve.controlPoints.length > 0
                    ? `${profile.leftStickCurve.controlPoints.length} 点`
                    : profile.leftStickCurve.exponent.toFixed(2)
                }
              />
              <MetricTile
                label="满偏速度"
                value={`${profile.leftStickCurve.maxSpeedPxPerSec} px/s`}
              />
              <MetricTile
                label="回中消抖"
                value={`${profile.leftStickCurve.releaseDebounceMs} ms`}
              />
              <MetricTile
                label="Snapback"
                value={`${profile.leftStickCurve.snapbackWindowMs} ms`}
              />
              <MetricTile
                label="起手握手"
                value={`${profile.leftStickCurve.handshakeDelayMs} ms`}
              />
            </div>
          ) : (
            <div
              style={{
                backgroundColor: "var(--m3-surface-recessed)",
                color: "var(--m3-text-subtle)",
              }}
              className="rounded-[16px] p-4 text-xs"
            >
              正在读取配置...
            </div>
          )}
        </motion.section>

        {/* Bottom Right: Config Backup & Safety Guardrails */}
        <motion.section
          custom={4}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-5 md:col-span-6"
        >
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold">配置与安全状态</span>
            <span
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11.5px]"
            >
              {profile ? `${Object.keys(profile.bindings).length} 键已映射` : "—"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div
              style={{ backgroundColor: "var(--m3-surface-recessed)" }}
              className="rounded-[16px] px-4 py-3"
            >
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px] font-medium"
              >
                UIPI 权限状态
              </div>
              <div
                style={{
                  color: state.uipiMismatch
                    ? "var(--m3-warn-text)"
                    : "var(--m3-ok-text)",
                }}
                className="mt-1 text-[16px] font-bold"
              >
                {state.uipiMismatch ? "需要提权" : "正常一致"}
              </div>
            </div>

            <div
              style={{ backgroundColor: "var(--m3-surface-recessed)" }}
              className="rounded-[16px] px-4 py-3"
            >
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[11px] font-medium"
              >
                达芬奇窗口
              </div>
              <div className="mt-1 text-[16px] font-bold">
                {state.isResolveFocused ? "已聚焦" : "等待切入"}
              </div>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            {confirmReset ? (
              <div
                style={{ backgroundColor: "var(--m3-danger-banner-bg)" }}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] px-3.5 py-2"
              >
                <span
                  style={{ color: "var(--m3-danger-text)" }}
                  className="shrink-0 whitespace-nowrap text-[11.5px] font-semibold"
                >
                  确认重置？
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const ok = await onResetDefault();
                      if (ok) setConfirmReset(false);
                    }}
                    style={{
                      backgroundColor: "var(--m3-danger-solid)",
                      color: "var(--m3-on-danger-solid)",
                    }}
                    className="m3-morph-pill shrink-0 cursor-pointer whitespace-nowrap px-3 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-55"
                  >
                    确认
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    style={{
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="m3-morph-pill shrink-0 cursor-pointer whitespace-nowrap px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-85"
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={!profile || saving}
                  onClick={onExportProfile}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="m3-morph-pill inline-flex cursor-pointer items-center justify-center gap-1.5 py-2 text-[12px] font-semibold transition-colors hover:opacity-80 disabled:opacity-45"
                >
                  <IconDownload
                    style={{ color: "var(--m3-primary)" }}
                    className="h-3.5 w-3.5"
                  />
                  <span>导出配置</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="m3-morph-pill inline-flex cursor-pointer items-center justify-center gap-1.5 py-2 text-[12px] font-semibold transition-colors hover:opacity-80 disabled:opacity-45"
                >
                  <IconUpload
                    style={{ color: "var(--m3-ok-text)" }}
                    className="h-3.5 w-3.5"
                  />
                  <span>导入配置</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmReset(true)}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text-muted)",
                  }}
                  className="m3-morph-pill inline-flex cursor-pointer items-center justify-center gap-1.5 py-2 text-[12px] font-semibold transition-colors hover:opacity-80 disabled:opacity-45"
                >
                  <IconRotateCcw className="h-3.5 w-3.5" />
                  <span>恢复默认</span>
                </button>
              </div>
            )}
          </div>
        </motion.section>
      </div>
    </div>
  );
}

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="min-w-0 rounded-[15px] px-3 py-2.5"
    >
      <div
        style={{ color: "var(--m3-text-subtle)" }}
        className="truncate text-[10.5px] font-medium"
      >
        {label}
      </div>
      <div className="mt-0.5 shrink-0 whitespace-nowrap text-[13.5px] font-bold tabular-nums">
        {value}
      </div>
    </div>
  );
}
