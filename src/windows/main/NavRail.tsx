import type { ComponentType, SVGProps } from "react";
import { motion } from "framer-motion";
import { isMockMode } from "../../ipc";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../../styles";
import {
  IconCrosshair,
  IconCurve,
  IconDashboard,
  IconGamepad,
  IconMenuCollapse,
} from "../../components/Icons";

export type MainViewId = "dashboard" | "calibration" | "tuning" | "bindings";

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
  layoutId: string;
  onSelect: (view: MainViewId) => void;
  onToggleCollapse: () => void;
}

export function NavRail({
  activeView,
  collapsed,
  layoutId,
  onSelect,
  onToggleCollapse,
}: NavRailProps) {
  const mock = isMockMode();

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 76 : 216 }}
      transition={SPRING_EXPRESSIVE}
      className="flex h-full shrink-0 flex-col justify-between bg-[#16171A] px-3 py-3"
    >
      <div className="flex flex-col gap-3">
        {/* Collapse toggle button */}
        <div className={`flex ${collapsed ? "justify-center" : "justify-between px-1"}`}>
          {!collapsed && (
            <span className="self-center text-[11px] font-semibold tracking-wider text-[#6F7684] uppercase">
              工作区导航
            </span>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleCollapse}
            title={collapsed ? "展开侧边导航" : "折叠侧边导航"}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1E1F22] text-[#A1A7B3] transition-colors hover:bg-[#282A2E] hover:text-[#F2F4F8]"
          >
            <IconMenuCollapse className="h-4 w-4" />
          </motion.button>
        </div>

        {/* Navigation items */}
        <nav className="flex flex-col gap-1.5" aria-label="主功能导航">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activeView;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                title={collapsed ? `${item.label} (${item.subtitle})` : undefined}
                className={`relative flex h-12 items-center rounded-[16px] transition-colors ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                } ${
                  active
                    ? "text-[#F2F4F8]"
                    : "text-[#A1A7B3] hover:bg-[#1E1F22] hover:text-[#F2F4F8]"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="nav-rail-active-pill"
                    transition={SPRING_EXPRESSIVE}
                    className="absolute inset-0 rounded-[16px] bg-[#282A2E]"
                  />
                )}
                <span
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] transition-colors ${
                    active ? "bg-[#3B82F6] text-white" : "text-current"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                {!collapsed && (
                  <div className="relative z-10 flex min-w-0 flex-col text-left">
                    <span className="truncate text-[13px] font-semibold leading-tight">
                      {item.label}
                    </span>
                    <span className="truncate text-[10.5px] text-[#6F7684]">
                      {item.subtitle}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom runtime environment chip */}
      <div
        className={`rounded-[16px] bg-[#1E1F22] ${
          collapsed ? "flex justify-center p-2" : "px-3 py-2.5"
        }`}
      >
        {collapsed ? (
          <span
            title={mock ? "离线 Mock 模式" : "Tauri 原生连接"}
            className={`h-2.5 w-2.5 rounded-full ${
              mock ? "bg-[#FBBF24]" : "bg-[#34D399]"
            }`}
          />
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6F7684]">数据通道</span>
              <span
                className={`font-semibold ${
                  mock ? "text-[#FBBF24]" : "text-[#34D399]"
                }`}
              >
                {mock ? "离线 Mock" : "Tauri IPC"}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6F7684]">当前布局</span>
              <span className="font-mono text-[#A1A7B3]">{layoutId}</span>
            </div>
          </div>
        )}
      </div>
    </motion.aside>
  );
}
