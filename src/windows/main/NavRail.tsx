import type { ComponentType, SVGProps } from "react";
import { motion } from "framer-motion";
import { APP_VERSION, type UpdateCheckResult } from "../../config/release";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY, SPRING_SPATIAL } from "../../styles";
import {
  IconCrosshair,
  IconCurve,
  IconDashboard,
  IconGamepad,
  IconMenuCollapse,
  IconRefresh,
  IconSettings,
} from "../../components/Icons";

export type MainViewId =
  | "dashboard"
  | "calibration"
  | "tuning"
  | "bindings"
  | "settings";

interface NavItem {
  id: MainViewId;
  label: string;
  subtitle: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "总览",
    subtitle: "Dashboard",
    Icon: IconDashboard,
  },
  {
    id: "calibration",
    label: "坐标标定",
    subtitle: "Calibration",
    Icon: IconCrosshair,
  },
  {
    id: "tuning",
    label: "手感与遥测",
    subtitle: "Tuning",
    Icon: IconCurve,
  },
  {
    id: "bindings",
    label: "键位映射",
    subtitle: "Bindings",
    Icon: IconGamepad,
  },
];

interface NavRailProps {
  activeView: MainViewId;
  collapsed: boolean;
  isCalibrating: boolean;
  hasUnsavedChanges?: boolean;
  checkingUpdate: boolean;
  updateResult: UpdateCheckResult | null;
  onSelect: (view: MainViewId) => void;
  onToggleCollapse: () => void;
  onQuickCalibrate: () => void;
  onCheckUpdate: () => void;
}

export function NavRail({
  activeView,
  collapsed,
  isCalibrating,
  hasUnsavedChanges = false,
  checkingUpdate,
  updateResult,
  onSelect,
  onToggleCollapse,
  onQuickCalibrate,
  onCheckUpdate,
}: NavRailProps) {
  const hasUpdate = updateResult?.status === "update_available";
  const isSettingsActive = activeView === "settings";

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 84 : 228 }}
      transition={SPRING_EXPRESSIVE}
      style={{ backgroundColor: "var(--m3-surface-rail)" }}
      className="flex h-full shrink-0 flex-col justify-between px-3 py-3.5 transition-colors duration-200"
    >
      <div className="flex flex-col gap-3.5">
        {/* Top rail collapse toggle */}
        <div
          className={`flex items-center ${
            collapsed ? "justify-center" : "justify-between px-1.5"
          }`}
        >
          {!collapsed && (
            <span
              style={{ color: "var(--m3-text-subtle)" }}
              className="text-[11px] font-bold tracking-wider uppercase"
            >
              工作区导航
            </span>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleCollapse}
            title={collapsed ? "展开侧边导航" : "折叠侧边导航"}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text-muted)",
            }}
            className="m3-morph-pill flex h-9 w-9 items-center justify-center shadow-[0_1px_4px_rgba(15,23,42,0.06)] hover:opacity-85"
          >
            <IconMenuCollapse className="h-4 w-4" />
          </motion.button>
        </div>

        {/* M3 Expressive Extended FAB (Tertiary Container Squircle -> Pill morph) */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.95 }}
          transition={SPRING_SPATIAL}
          onClick={onQuickCalibrate}
          title={isCalibrating ? "正在标定中" : "快速进入坐标标定"}
          style={{
            backgroundColor: isCalibrating
              ? "var(--m3-primary)"
              : "var(--m3-tertiary-container)",
            color: isCalibrating
              ? "var(--m3-on-primary)"
              : "var(--m3-on-tertiary-container)",
          }}
          className={`m3-expressive-fab flex h-12 items-center shadow-[0_4px_14px_rgba(109,74,255,0.12)] ${
            collapsed ? "mx-auto w-12 justify-center" : "w-full gap-2.5 px-4"
          }`}
        >
          <IconCrosshair
            className={`h-5 w-5 shrink-0 ${isCalibrating ? "animate-pulse" : ""}`}
          />
          {!collapsed && (
            <span className="truncate text-[13px] font-bold tracking-tight">
              {isCalibrating ? "坐标拾取中..." : "快速标定"}
            </span>
          )}
        </motion.button>

        {/* M3 Expressive Navigation Items (Secondary Container pill indicator) */}
        <nav className="flex flex-col gap-1.5" aria-label="主功能导航">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activeView;
            const Icon = item.Icon;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onClick={() => onSelect(item.id)}
                title={collapsed ? `${item.label} (${item.subtitle})` : undefined}
                style={{
                  color: active
                    ? "var(--m3-on-secondary-container)"
                    : "var(--m3-text-muted)",
                }}
                className={`relative flex h-12 items-center rounded-full transition-colors ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="nav-rail-active-pill"
                    transition={SPRING_SPATIAL}
                    style={{ backgroundColor: "var(--m3-secondary-container)" }}
                    className="absolute inset-0 rounded-full"
                  />
                )}
                <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
                  <Icon className="h-[19px] w-[19px]" />
                  {active && hasUnsavedChanges && (
                    <span
                      title="当前页面有未保存修改"
                      style={{
                        backgroundColor: "var(--m3-warn-text)",
                        boxShadow: "0 0 0 2px var(--m3-secondary-container)",
                      }}
                      className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full"
                    />
                  )}
                </span>
                {!collapsed && (
                  <div className="relative z-10 flex min-w-0 flex-col text-left">
                    <span
                      className={`truncate text-[13.5px] leading-tight ${
                        active ? "font-bold" : "font-medium"
                      }`}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        color: active
                          ? "var(--m3-on-secondary-container)"
                          : "var(--m3-text-subtle)",
                        opacity: active ? 0.72 : 1,
                      }}
                      className="truncate text-[10.5px]"
                    >
                      {item.subtitle}
                    </span>
                  </div>
                )}
              </motion.button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Settings, Check Update & Version Footer */}
      <div className="flex flex-col gap-2">
        <div
          style={{
            backgroundColor: "var(--m3-surface-card)",
            boxShadow: "var(--m3-card-shadow)",
          }}
          className={`rounded-[24px] transition-colors ${
            collapsed
              ? "flex flex-col items-center gap-1.5 p-2"
              : "flex flex-col gap-1.5 p-2.5"
          }`}
        >
          {collapsed ? (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={() => onSelect("settings")}
                title="设置 (Settings)"
                style={{
                  backgroundColor: isSettingsActive
                    ? "var(--m3-secondary-container)"
                    : "var(--m3-surface-recessed)",
                  color: isSettingsActive
                    ? "var(--m3-on-secondary-container)"
                    : "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex h-9 w-9 items-center justify-center"
              >
                <IconSettings className="h-4 w-4" />
              </motion.button>
              <motion.button
                type="button"
                disabled={checkingUpdate}
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={onCheckUpdate}
                title={
                  hasUpdate && updateResult
                    ? `发现新版本 ${updateResult.latestVersion}`
                    : "检查 GitHub 更新"
                }
                style={{
                  backgroundColor: hasUpdate
                    ? "var(--m3-primary)"
                    : "var(--m3-surface-recessed)",
                  color: hasUpdate ? "var(--m3-on-primary)" : "var(--m3-text)",
                }}
                className="m3-morph-pill relative flex h-9 w-9 items-center justify-center disabled:opacity-60"
              >
                <IconRefresh
                  className={`h-4 w-4 ${checkingUpdate ? "animate-spin" : ""}`}
                />
                {hasUpdate && (
                  <span
                    style={{ boxShadow: "0 0 0 2px var(--m3-surface-card)" }}
                    className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#F59E0B]"
                  />
                )}
              </motion.button>
            </>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => onSelect("settings")}
                style={
                  isSettingsActive
                    ? {
                        backgroundColor: "var(--m3-secondary-container)",
                        color: "var(--m3-on-secondary-container)",
                      }
                    : {
                        backgroundColor: "var(--m3-surface-recessed)",
                        color: "var(--m3-text)",
                      }
                }
                className="m3-morph-pill flex w-full items-center gap-2 px-3.5 py-2 text-[12px] font-bold transition-colors hover:opacity-90"
              >
                <IconSettings className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">设置</span>
              </motion.button>

              <motion.button
                type="button"
                disabled={checkingUpdate}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={onCheckUpdate}
                style={
                  hasUpdate
                    ? {
                        backgroundColor: "var(--m3-primary)",
                        color: "var(--m3-on-primary)",
                      }
                    : {
                        backgroundColor: "var(--m3-primary-container)",
                        color: "var(--m3-on-primary-container)",
                      }
                }
                className="m3-morph-pill flex w-full items-center justify-between gap-1.5 px-3.5 py-2 text-[12px] font-bold disabled:opacity-60"
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <IconRefresh
                    className={`h-3.5 w-3.5 shrink-0 ${checkingUpdate ? "animate-spin" : ""}`}
                  />
                  <span className="truncate">
                    {checkingUpdate
                      ? "正在检查..."
                      : hasUpdate
                        ? "查看新版本"
                        : "检查更新"}
                  </span>
                </span>
                {hasUpdate && updateResult && (
                  <span
                    style={{
                      backgroundColor: "rgba(255,255,255,0.22)",
                      color: "var(--m3-on-primary)",
                    }}
                    className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                  >
                    {updateResult.latestVersion}
                  </span>
                )}
              </motion.button>
            </>
          )}
        </div>

        {/* Bottom-left version indicator at 80% opacity */}
        <div
          className={`flex items-center ${
            collapsed ? "justify-center" : "justify-start px-2"
          }`}
        >
          <span
            style={{ color: "var(--m3-text)", opacity: 0.8 }}
            className={`font-mono font-bold ${
              collapsed ? "text-[10px]" : "text-[11.5px]"
            }`}
          >
            v{APP_VERSION}
          </span>
        </div>
      </div>
    </motion.aside>
  );
}
