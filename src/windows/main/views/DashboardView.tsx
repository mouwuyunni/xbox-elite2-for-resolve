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
  IconDownload,
  IconRotateCcw,
  IconUpload,
} from "../../../components/Icons";
import { HudCapsule } from "../../hud";
import { CursorHaloGraphic } from "../../halo";
import type { MainViewId } from "../NavRail";

interface DashboardViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  alert: WatchdogAlert | null;
  saving: boolean;
  onNavigate: (view: MainViewId) => void;
  onSwitchLayout: (layoutId: string) => void;
  onExportProfile: () => void;
  onImportProfileText: (raw: string) => Promise<void>;
  onResetDefault: () => Promise<boolean>;
}

const MODE_LABELS: Record<RuntimeState["mode"], { label: string; desc: string }> = {
  anchor: { label: "调色锚点模式", desc: "摇杆与扳机直接驱动达芬奇色轮与滑块" },
  cursor: { label: "虚拟光标模式", desc: "左摇杆自由移动光标并显示 64×64 光环" },
  calibrating: { label: "坐标标定模式", desc: "映射已暂停，等待物理左键拾取锚点" },
  suspended: { label: "全局挂起", desc: "已清空全部输入占用，不响应手柄映射" },
  idle: { label: "待机监控", desc: "等待 Resolve 切至前台并连接精英手柄" },
};

const LOCK_LABELS: Record<RuntimeState["cursorLockOwner"], string> = {
  none: "空闲未占用",
  left_stick: "左摇杆占用中",
  right_stick: "右摇杆占用中",
  trigger: "左右扳机占用中",
};

export function DashboardView({
  state,
  profile,
  alert,
  saving,
  onNavigate,
  onSwitchLayout,
  onExportProfile,
  onImportProfileText,
  onResetDefault,
}: DashboardViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const modeInfo = MODE_LABELS[state.mode];
  const layouts = resolveLayouts(profile);
  const activeLayout = layouts.find((l) => l.id === profile?.activeLayoutId) ?? layouts[0];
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
    totalSlots > 0 ? Math.round((calibratedCount / totalSlots) * 100) : 100;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    await onImportProfileText(text);
  };

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Hero runtime status + live dark Resolve viewport preview */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento-hero col-span-12 flex flex-col justify-between gap-5 p-6 lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span
              style={{
                backgroundColor: "var(--m3-primary-container)",
                color: "var(--m3-on-primary-container)",
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold tracking-wide"
            >
              <span
                style={{ backgroundColor: "var(--m3-primary)" }}
                className="h-1.5 w-1.5 rounded-full"
              />
              实时运行态
            </span>
            <h2 className="mt-2.5 text-[28px] font-bold leading-tight tracking-[-0.03em]">
              {modeInfo.label}
            </h2>
            <p
              style={{ color: "var(--m3-text-muted)" }}
              className="mt-1 text-[12.5px]"
            >
              {modeInfo.desc}
            </p>
          </div>
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] px-4 py-2.5 text-right"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              光标互斥锁
            </div>
            <div className="mt-0.5 text-[12.5px] font-semibold">
              {LOCK_LABELS[state.cursorLockOwner]}
            </div>
          </div>
        </div>

        {/* Active page / slot / layer summary tiles */}
        <div className="grid grid-cols-3 gap-2.5">
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] p-3.5"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              当前激活页
            </div>
            <div className="mt-1 truncate text-[13.5px] font-semibold">
              {state.activePageName || "—"}
            </div>
          </div>
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] p-3.5"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              激活调色槽位
            </div>
            <div className="mt-1 truncate text-[13.5px] font-semibold">
              {state.activeSlotLabel || "—"}
            </div>
          </div>
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] p-3.5"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              按住修饰层
            </div>
            <div
              style={{ color: "var(--m3-primary)" }}
              className="mt-1 truncate text-[13.5px] font-semibold"
            >
              {state.activeLayerLabel ?? "默认层"}
            </div>
          </div>
        </div>

        {/* Always-dark DaVinci viewport stage for authentic HUD + Cursor Halo preview */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] bg-[#15171C] px-4 py-3.5 text-[#F2F4F8]">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 text-[10.5px] font-medium text-[#8B93A3]">
              达芬奇暗场悬浮镜像（HUD 实时形态）
            </div>
            <div className="flex items-center">
              <HudCapsule state={state} alert={alert} />
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center">
            <div className="mb-0.5 text-[10px] font-medium text-[#8B93A3]">
              光环 64×64
            </div>
            <div className="rounded-[16px] bg-[#0F1115]">
              <CursorHaloGraphic state={state} />
            </div>
          </div>
        </div>
      </motion.section>

      {/* Calibration completion Bento card with M3 Expressive Thick Progress Bars */}
      <motion.section
        custom={1}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11px] font-semibold"
            >
              锚点坐标覆盖率 · 当前布局{" "}
              <span style={{ color: "var(--m3-text)" }}>
                {activeLayoutLabel}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className="text-[40px] font-bold leading-none tracking-[-0.04em] tabular-nums">
                {calibratedCount}
                <span
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[18px] font-medium"
                >
                  /{totalSlots}
                </span>
              </span>
              <span
                style={{
                  backgroundColor: "var(--m3-tertiary-container)",
                  color: "var(--m3-on-tertiary-container)",
                }}
                className="rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-bold"
              >
                {calibrationPct}%
              </span>
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("calibration")}
            style={{
              backgroundColor: "var(--m3-primary)",
              color: "var(--m3-on-primary)",
            }}
            className="m3-morph-pill px-4 py-2 text-[12px] font-semibold"
          >
            去标定坐标
          </motion.button>
        </div>

        {/* Quick layout preset switcher directly on Dashboard */}
        {layouts.length > 1 && (
          <div className="flex flex-wrap items-center gap-1">
            {layouts.map((layout) => {
              const active = layout.id === (profile?.activeLayoutId ?? "default");
              return (
                <button
                  key={layout.id}
                  type="button"
                  disabled={saving}
                  data-active={active ? "true" : "false"}
                  onClick={() => onSwitchLayout(layout.id)}
                  style={{
                    backgroundColor: active
                      ? "var(--m3-secondary-container)"
                      : "var(--m3-surface-recessed)",
                    color: active
                      ? "var(--m3-on-secondary-container)"
                      : "var(--m3-text-muted)",
                  }}
                  className="m3-seg-btn px-3 py-1 text-[11px] font-semibold disabled:opacity-50"
                >
                  {layout.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {(profile?.pages ?? []).map((page) => {
            const dragSlots = page.slots.filter(isCalibratableSlot);
            const done = dragSlots.filter((s) => s.calibrated !== false).length;
            const total = dragSlots.length;
            const ratio = total > 0 ? (done / total) * 100 : 100;
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => onNavigate("calibration")}
                style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                className="rounded-[18px] p-3.5 text-left transition-opacity hover:opacity-88"
              >
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-semibold">{page.name}</span>
                  <span
                    style={{ color: "var(--m3-text-muted)" }}
                    className="font-mono text-[11px]"
                  >
                    {total > 0 ? `${done}/${total}` : "免标定"} ·{" "}
                    {page.stickBinding === "left" ? "左摇杆" : "右摇杆"}
                  </span>
                </div>
                {/* Authentic M3 Expressive Gapped Linear Progress + Stop Indicator */}
                <div className="mt-2.5 flex h-2.5 items-center gap-1">
                  {ratio > 0 && (
                    <div
                      style={{
                        width: `${ratio}%`,
                        backgroundColor: "var(--m3-primary)",
                      }}
                      className="h-full shrink-0 rounded-full transition-all duration-300"
                    />
                  )}
                  {ratio < 100 && (
                    <div
                      style={{ backgroundColor: "var(--m3-track)" }}
                      className="relative h-full min-w-[12px] flex-1 rounded-full"
                    >
                      <span
                        style={{ backgroundColor: "var(--m3-primary)" }}
                        className="absolute top-1/2 right-1 h-1.5 w-1.5 -translate-y-1/2 rounded-full opacity-75"
                      />
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </motion.section>

      {/* Response curve digest */}
      <motion.section
        custom={2}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 p-6 md:col-span-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-[15px] font-semibold">响应曲线与防抖参数</div>
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11.5px]"
            >
              左摇杆当前生效曲线快照
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("tuning")}
            style={{
              backgroundColor: "var(--m3-surface-elevated)",
              color: "var(--m3-text)",
            }}
            className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
          >
            调校曲线
          </motion.button>
        </div>

        {profile ? (
          <div className="grid grid-cols-3 gap-2.5">
            <MetricTile
              label="径向死区"
              value={`${Math.round(profile.leftStickCurve.deadzone * 100)}%`}
            />
            <MetricTile
              label={
                profile.leftStickCurve.controlPoints &&
                profile.leftStickCurve.controlPoints.length > 0
                  ? "单调样条曲线"
                  : "指数曲线"
              }
              value={
                profile.leftStickCurve.controlPoints &&
                profile.leftStickCurve.controlPoints.length > 0
                  ? `自定义 (${profile.leftStickCurve.controlPoints.length}点)`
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
              label="Snapback 滤波"
              value={`${profile.leftStickCurve.snapbackWindowMs} ms`}
            />
            <MetricTile
              label="起手握手延时"
              value={`${profile.leftStickCurve.handshakeDelayMs} ms`}
            />
          </div>
        ) : (
          <div
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text-subtle)",
            }}
            className="rounded-[18px] p-4 text-xs"
          >
            正在读取配置...
          </div>
        )}
      </motion.section>

      {/* Bindings, safety & M3 Expressive Connected Button Group for Backup */}
      <motion.section
        custom={3}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 md:col-span-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[15px] font-semibold">配置管理与安全护栏</div>
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11.5px]"
            >
              JSON 备份导入 · UIPI 权限监测 · 一键恢复默认
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("bindings")}
            style={{
              backgroundColor: "var(--m3-surface-elevated)",
              color: "var(--m3-text)",
            }}
            className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold"
          >
            键位总览
          </motion.button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] p-3.5"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              已配置按键
            </div>
            <div className="mt-1 text-[18px] font-bold">
              {profile ? Object.keys(profile.bindings).length : 0} 键
            </div>
            <div
              style={{ color: "var(--m3-text-muted)" }}
              className="mt-0.5 text-[11px]"
            >
              含 LS 精调层 · A 全屏检视层
            </div>
          </div>
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="rounded-[18px] p-3.5"
          >
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[10.5px] font-medium"
            >
              UIPI 权限检查
            </div>
            <div
              style={{
                color: state.uipiMismatch
                  ? "var(--m3-warn-text)"
                  : "var(--m3-ok-text)",
              }}
              className="mt-1 text-[18px] font-bold"
            >
              {state.uipiMismatch ? "权限不匹配" : "正常一致"}
            </div>
            <div
              style={{ color: "var(--m3-text-muted)" }}
              className="mt-0.5 text-[11px]"
            >
              {state.uipiMismatch ? "需要管理员提权" : "可向 Resolve 正常注入"}
            </div>
          </div>
        </div>

        {/* M3 Expressive Connected Button Group — single clean horizontal row! */}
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
              className="flex items-center justify-between gap-2 rounded-full px-4 py-2"
            >
              <span
                style={{ color: "var(--m3-danger-text)" }}
                className="text-[11.5px] font-semibold"
              >
                确认清空当前标定并恢复默认？
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const ok = await onResetDefault();
                    if (ok) setConfirmReset(false);
                  }}
                  style={{
                    backgroundColor: "var(--m3-danger-text)",
                    color: "#FFFFFF",
                  }}
                  className="m3-morph-pill px-3 py-1 text-[11px] font-semibold"
                >
                  确认重置
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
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
          ) : (
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                disabled={!profile || saving}
                onClick={onExportProfile}
                style={{
                  backgroundColor: "var(--m3-surface-elevated)",
                  color: "var(--m3-text)",
                }}
                className="m3-seg-btn inline-flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-semibold hover:opacity-85 disabled:opacity-45"
              >
                <IconDownload
                  style={{ color: "var(--m3-primary)" }}
                  className="h-3.5 w-3.5"
                />
                <span>导出 JSON</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  backgroundColor: "var(--m3-surface-elevated)",
                  color: "var(--m3-text)",
                }}
                className="m3-seg-btn inline-flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-semibold hover:opacity-85 disabled:opacity-45"
              >
                <IconUpload
                  style={{ color: "var(--m3-ok-text)" }}
                  className="h-3.5 w-3.5"
                />
                <span>导入 JSON</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmReset(true)}
                style={{
                  backgroundColor: "var(--m3-surface-elevated)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-seg-btn inline-flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-semibold hover:opacity-85 disabled:opacity-45"
              >
                <IconRotateCcw className="h-3.5 w-3.5" />
                <span>恢复默认</span>
              </button>
            </div>
          )}
        </div>
      </motion.section>
    </div>
  );
}

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{ backgroundColor: "var(--m3-surface-recessed)" }}
      className="rounded-[18px] p-3"
    >
      <div
        style={{ color: "var(--m3-text-subtle)" }}
        className="text-[10.5px] font-medium"
      >
        {label}
      </div>
      <div className="mt-1 font-mono text-[14.5px] font-bold">{value}</div>
    </div>
  );
}
