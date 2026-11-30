import { AnimatePresence, motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime, type RuntimeState } from "../../ipc";
import { APP_VERSION } from "../../config/release";
import { SPRING_SNAPPY } from "../../styles";
import xdLogo from "../../assets/xd-logo.png";
import {
  IconClose,
  IconFocus,
  IconGamepad,
  IconMinimize,
  IconMoon,
  IconPause,
  IconPlay,
  IconSun,
} from "../../components/Icons";

export type ThemeMode = "light" | "dark";

interface TitleBarProps {
  state: RuntimeState;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onToggleSuspend: () => void;
  suspending: boolean;
}

export function TitleBar({
  state,
  theme,
  onToggleTheme,
  onToggleSuspend,
  suspending,
}: TitleBarProps) {
  const isSuspended = state.mode === "suspended";

  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    try {
      await getCurrentWindow().minimize();
    } catch (error) {
      console.warn("[window] minimize failed:", error);
    }
  };

  const handleCloseToTray = async () => {
    if (!isTauriRuntime()) return;
    try {
      await getCurrentWindow().close();
    } catch {
      try {
        await getCurrentWindow().hide();
      } catch (error) {
        console.warn("[window] close/hide failed:", error);
      }
    }
  };

  return (
    <header
      style={{ backgroundColor: "var(--m3-surface)" }}
      className="flex h-[56px] shrink-0 items-center justify-between px-4 transition-colors duration-200 select-none"
    >
      {/* Left draggable brand area with custom cursive XD logo */}
      <div
        data-tauri-drag-region
        className="flex h-full min-w-0 flex-1 items-center gap-3"
      >
        <img
          src={xdLogo}
          alt="XD"
          draggable={false}
          data-tauri-drag-region
          className="h-8 w-8 shrink-0 rounded-[9px] shadow-[0_2px_8px_rgba(15,23,42,0.12)]"
        />
        <div data-tauri-drag-region className="flex min-w-0 items-baseline gap-2">
          <span
            data-tauri-drag-region
            style={{ color: "var(--m3-text)" }}
            className="truncate text-[14px] font-semibold tracking-tight"
          >
            Xbox Elite 2 for Resolve
          </span>
          <span
            data-tauri-drag-region
            style={{ color: "var(--m3-text-subtle)" }}
            className="hidden font-mono text-[11px] font-medium sm:inline"
          >
            v{APP_VERSION}
          </span>
        </div>
      </div>

      {/* Right: status chips + Light/Dark toggle + primary suspend action + window controls */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Read-only tonal status group */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="flex items-center gap-1 rounded-full p-1"
        >
          <div className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px]">
            <span
              style={{
                backgroundColor: state.controllerConnected
                  ? "var(--m3-ok-dot)"
                  : "var(--m3-text-subtle)",
              }}
              className="h-2 w-2 rounded-full"
            />
            <IconGamepad
              style={{ color: "var(--m3-text-muted)" }}
              className="h-3.5 w-3.5"
            />
            <span
              style={{ color: "var(--m3-text)" }}
              className="font-medium"
            >
              {state.controllerConnected ? "手柄已连接" : "手柄未连接"}
            </span>
          </div>

          <div className="hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] md:flex">
            <span
              style={{
                backgroundColor: state.isResolveFocused
                  ? "var(--m3-primary)"
                  : "var(--m3-text-subtle)",
              }}
              className="h-2 w-2 rounded-full"
            />
            <IconFocus
              style={{ color: "var(--m3-text-muted)" }}
              className="h-3.5 w-3.5"
            />
            <span
              style={{ color: "var(--m3-text)" }}
              className="font-medium"
            >
              {state.isResolveFocused ? "Resolve 前台" : "等待聚焦"}
            </span>
          </div>
        </div>

        {/* Light / Dark Mode Expressive Switch */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.92 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleTheme}
          title={theme === "light" ? "切换为深色外观" : "切换为浅色外观"}
          style={{
            backgroundColor: "var(--m3-surface-recessed)",
            color: "var(--m3-text)",
          }}
          className="m3-morph-pill flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium hover:opacity-85"
        >
          <AnimatePresence mode="wait" initial={false}>
            {theme === "light" ? (
              <motion.span
                key="sun"
                initial={{ rotate: -65, opacity: 0, scale: 0.7 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: 65, opacity: 0, scale: 0.7 }}
                transition={SPRING_SNAPPY}
                className="flex items-center gap-1.5"
              >
                <IconSun className="h-3.5 w-3.5 text-[#D97706]" />
                <span className="hidden sm:inline">浅色</span>
              </motion.span>
            ) : (
              <motion.span
                key="moon"
                initial={{ rotate: 65, opacity: 0, scale: 0.7 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: -65, opacity: 0, scale: 0.7 }}
                transition={SPRING_SNAPPY}
                className="flex items-center gap-1.5"
              >
                <IconMoon className="h-3.5 w-3.5 text-[#60A5FA]" />
                <span className="hidden sm:inline">深色</span>
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>

        {/* Global suspend toggle */}
        <motion.button
          type="button"
          disabled={suspending}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleSuspend}
          style={
            isSuspended
              ? {
                  backgroundColor: "var(--m3-warn-bg)",
                  color: "var(--m3-warn-text)",
                }
              : {
                  backgroundColor: "var(--m3-primary)",
                  color: "var(--m3-on-primary)",
                }
          }
          className="m3-morph-pill flex h-8 items-center gap-1.5 px-3.5 text-[11.5px] font-semibold"
        >
          {isSuspended ? (
            <>
              <IconPlay className="h-3 w-3" />
              <span>已挂起 · 恢复</span>
            </>
          ) : (
            <>
              <IconPause className="h-3 w-3" />
              <span>映射运行中</span>
            </>
          )}
        </motion.button>

        {/* Window action buttons */}
        <div
          style={{ backgroundColor: "var(--m3-surface-recessed)" }}
          className="ml-0.5 flex items-center gap-0.5 rounded-full p-1"
        >
          <button
            type="button"
            title="最小化"
            onClick={() => void handleMinimize()}
            style={{ color: "var(--m3-text-muted)" }}
            className="m3-morph-pill flex h-7 w-7 items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
          >
            <IconMinimize className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="隐藏至系统托盘"
            onClick={() => void handleCloseToTray()}
            style={{ color: "var(--m3-text-muted)" }}
            className="m3-morph-pill flex h-7 w-7 items-center justify-center hover:bg-[#EF4444]/16 hover:text-[#DC2626]"
          >
            <IconClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
