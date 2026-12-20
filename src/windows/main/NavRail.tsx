import type { ComponentType, SVGProps } from "react";
import { motion } from "framer-motion";
import { APP_VERSION, type UpdateCheckResult } from "../../config/release";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY, SPRING_SPATIAL } from "../../styles";
import xdLogo from "../../assets/xd-logo.png";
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
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "仪表盘", Icon: IconDashboard },
  { id: "calibration", label: "坐标标定", Icon: IconCrosshair },
  { id: "tuning", label: "手感调校", Icon: IconCurve },
  { id: "bindings", label: "键位映射", Icon: IconGamepad },
  { id: "settings", label: "设置", Icon: IconSettings },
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
  onCheckUpdate,
}: NavRailProps) {
  const hasUpdate = updateResult?.status === "update_available";

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 68 : 204 }}
      transition={SPRING_EXPRESSIVE}
      style={{ backgroundColor: "var(--m3-surface-rail)" }}
      className="flex h-full shrink-0 flex-col justify-between px-2.5 pt-1.5 pb-3 transition-colors duration-200 select-none"
    >
      <div className="flex flex-col gap-3">
        {/* Integrated full-height top brand header */}
        <div
          data-tauri-drag-region
          className={`flex h-[38px] items-center ${
            collapsed ? "justify-center" : "justify-between px-1.5"
          }`}
        >
          {!collapsed && (
            <div
              data-tauri-drag-region
              className="flex min-w-0 items-center gap-2"
            >
              <img
                src={xdLogo}
                alt="XD"
                draggable={false}
                data-tauri-drag-region
                className="h-5.5 w-5.5 shrink-0 rounded-[6px]"
              />
              <span
                data-tauri-drag-region
                style={{ color: "var(--m3-text)" }}
                className="truncate text-[13px] font-semibold tracking-tight"
              >
                XD Resolve
              </span>
            </div>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleCollapse}
            title={collapsed ? "展开侧边栏" : "折叠侧边栏"}
            style={{ color: "var(--m3-text-muted)" }}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          >
            <IconMenuCollapse className="h-4 w-4" />
          </motion.button>
        </div>

        {/* Clean FlClash-style Single-Line Navigation */}
        <nav className="flex flex-col gap-1" aria-label="主功能导航">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activeView;
            const Icon = item.Icon;
            const showCalibPulse = item.id === "calibration" && isCalibrating;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.98 }}
                transition={SPRING_SNAPPY}
                onClick={() => onSelect(item.id)}
                title={collapsed ? item.label : undefined}
                style={{
                  color: active ? "var(--m3-text)" : "var(--m3-text-muted)",
                }}
                className={`relative flex h-10 cursor-pointer items-center rounded-[12px] transition-colors hover:bg-black/[0.035] dark:hover:bg-white/[0.045] ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="nav-rail-active-bg"
                    transition={SPRING_SPATIAL}
                    style={{ backgroundColor: "var(--m3-rail-active)" }}
                    className="absolute inset-0 rounded-[12px]"
                  />
                )}

                {/* Crisp 3px electric-blue vertical accent indicator (FlClash / modern desktop M3) */}
                {active && (
                  <motion.span
                    layoutId="nav-rail-active-bar"
                    transition={SPRING_SPATIAL}
                    style={{ backgroundColor: "var(--m3-primary)" }}
                    className="absolute top-2 bottom-2 left-1 w-[3px] rounded-full"
                  />
                )}

                <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center">
                  <Icon
                    style={{
                      color: active ? "var(--m3-primary)" : "currentColor",
                    }}
                    className="h-[18px] w-[18px] transition-colors"
                  />
                  {showCalibPulse && (
                    <span
                      style={{ backgroundColor: "var(--m3-primary)" }}
                      className="absolute -top-0.5 -right-0.5 h-2 w-2 animate-ping rounded-full"
                    />
                  )}
                  {active && hasUnsavedChanges && !showCalibPulse && (
                    <span
                      title="当前页面有未保存修改"
                      style={{ backgroundColor: "var(--m3-warn-text)" }}
                      className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full"
                    />
                  )}
                </span>

                {!collapsed && (
                  <span
                    className={`relative z-10 truncate text-[13.5px] ${
                      active ? "font-semibold" : "font-medium"
                    }`}
                  >
                    {item.label}
                  </span>
                )}
              </motion.button>
            );
          })}
        </nav>
      </div>

      {/* Minimal Borderless Footer: Check Update & Version */}
      <div className="flex flex-col gap-1.5">
        <motion.button
          type="button"
          disabled={checkingUpdate}
          whileTap={{ scale: 0.96 }}
          transition={SPRING_SNAPPY}
          onClick={onCheckUpdate}
          title={
            hasUpdate && updateResult
              ? `发现新版本 ${updateResult.latestVersion}`
              : "检查更新"
          }
          style={
            hasUpdate
              ? {
                  backgroundColor: "var(--m3-primary-container)",
                  color: "var(--m3-on-primary-container)",
                }
              : {
                  color: "var(--m3-text-muted)",
                }
          }
          className={`relative flex h-9 cursor-pointer items-center rounded-[11px] text-[12px] font-medium transition-colors hover:bg-black/[0.04] disabled:opacity-55 dark:hover:bg-white/[0.06] ${
            collapsed ? "justify-center px-0" : "justify-between px-3"
          }`}
        >
          <span className="inline-flex min-w-0 items-center gap-2.5">
            <IconRefresh
              className={`h-4 w-4 shrink-0 ${checkingUpdate ? "animate-spin" : ""}`}
            />
            {!collapsed && (
              <span className="truncate">
                {checkingUpdate
                  ? "检查更新中..."
                  : hasUpdate
                    ? "发现新版本"
                    : "检查更新"}
              </span>
            )}
          </span>
          {!collapsed && hasUpdate && updateResult && (
            <span
              style={{
                backgroundColor: "var(--m3-primary)",
                color: "#FFFFFF",
              }}
              className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
            >
              {updateResult.latestVersion}
            </span>
          )}
          {collapsed && hasUpdate && (
            <span
              style={{ backgroundColor: "var(--m3-primary)" }}
              className="absolute top-1.5 right-2.5 h-2 w-2 rounded-full"
            />
          )}
        </motion.button>

        <div
          className={`flex items-center ${
            collapsed ? "justify-center" : "justify-start px-3"
          }`}
        >
          <span
            style={{ color: "var(--m3-text-subtle)", opacity: 0.72 }}
            className="font-mono text-[10.5px] font-medium"
          >
            v{APP_VERSION}
          </span>
        </div>
      </div>
    </motion.aside>
  );
}
