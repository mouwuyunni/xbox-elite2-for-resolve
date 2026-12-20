import { AnimatePresence, motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime, type RuntimeState } from "../../ipc";
import { SPRING_SNAPPY } from "../../styles";
import xdLogo from "../../assets/xd-logo.png";
import {
  IconClose,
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
  showBrand?: boolean;
  onToggleTheme: () => void;
  onToggleSuspend: () => void;
  suspending: boolean;
}

export function TitleBar({
  state,
  theme,
  showBrand = false,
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
    <header className="flex h-[44px] shrink-0 items-center justify-between px-4 transition-colors duration-200 select-none">
      {/* Open seamless draggable top expanse (shows subtle brand only when sidebar is collapsed) */}
      <div
        data-tauri-drag-region
        className="flex h-full min-w-0 flex-1 items-center gap-2.5"
      >
        <AnimatePresence initial={false}>
          {showBrand && (
            <motion.div
              key="collapsed-brand"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={SPRING_SNAPPY}
              data-tauri-drag-region
              className="flex items-center gap-2"
            >
              <img
                src={xdLogo}
                alt="XD"
                draggable={false}
                data-tauri-drag-region
                className="h-5 w-5 shrink-0 rounded-[6px]"
              />
              <span
                data-tauri-drag-region
                style={{ color: "var(--m3-text)" }}
                className="truncate text-[13px] font-semibold tracking-tight"
              >
                XD Resolve
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right: whisper-quiet borderless status + compact controls (Antigravity-style frameless chrome) */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Quiet inline runtime dots (zero capsule box) */}
        <div
          style={{ color: "var(--m3-text-subtle)" }}
          className="mr-1 hidden items-center gap-3 text-[11.5px] sm:flex"
        >
          <span className="inline-flex items-center gap-1.5">
            <span
              style={{
                backgroundColor: state.controllerConnected
                  ? "var(--m3-ok-dot)"
                  : "var(--m3-text-subtle)",
              }}
              className={`h-1.5 w-1.5 rounded-full ${
                state.controllerConnected ? "" : "opacity-45"
              }`}
            />
            <span
              style={{
                color: state.controllerConnected
                  ? "var(--m3-text-muted)"
                  : "var(--m3-text-subtle)",
              }}
              className="font-medium"
            >
              {state.controllerConnected ? "手柄已连接" : "手柄未连接"}
            </span>
          </span>

          <span className="hidden items-center gap-1.5 md:inline-flex">
            <span
              style={{
                backgroundColor: state.isResolveFocused
                  ? "var(--m3-primary)"
                  : "var(--m3-text-subtle)",
              }}
              className={`h-1.5 w-1.5 rounded-full ${
                state.isResolveFocused ? "" : "opacity-45"
              }`}
            />
            <span
              style={{
                color: state.isResolveFocused
                  ? "var(--m3-text-muted)"
                  : "var(--m3-text-subtle)",
              }}
              className="font-medium"
            >
              {state.isResolveFocused ? "Resolve 前台" : "等待聚焦"}
            </span>
          </span>
        </div>

        {/* Subtle Suspend / Active toggle */}
        <motion.button
          type="button"
          disabled={suspending}
          whileTap={{ scale: 0.95 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleSuspend}
          title={isSuspended ? "恢复手柄映射" : "暂停手柄映射"}
          style={
            isSuspended
              ? {
                  backgroundColor: "var(--m3-warn-bg)",
                  color: "var(--m3-warn-text)",
                }
              : {
                  backgroundColor: "var(--m3-ok-bg)",
                  color: "var(--m3-ok-text)",
                }
          }
          className="m3-morph-pill inline-flex h-7 cursor-pointer items-center gap-1.5 px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
        >
          {isSuspended ? (
            <>
              <IconPlay className="h-2.5 w-2.5" />
              <span>已挂起</span>
            </>
          ) : (
            <>
              <IconPause className="h-2.5 w-2.5" />
              <span>运行中</span>
            </>
          )}
        </motion.button>

        {/* Borderless icon-only Light / Dark toggle */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleTheme}
          title={theme === "light" ? "切换为深色外观" : "切换为浅色外观"}
          style={{ color: "var(--m3-text-muted)" }}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
        >
          <AnimatePresence mode="wait" initial={false}>
            {theme === "light" ? (
              <motion.span
                key="sun"
                initial={{ rotate: -60, opacity: 0, scale: 0.7 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: 60, opacity: 0, scale: 0.7 }}
                transition={SPRING_SNAPPY}
                className="flex items-center justify-center"
              >
                <IconSun className="h-3.5 w-3.5 text-[#D97706]" />
              </motion.span>
            ) : (
              <motion.span
                key="moon"
                initial={{ rotate: 60, opacity: 0, scale: 0.7 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: -60, opacity: 0, scale: 0.7 }}
                transition={SPRING_SNAPPY}
                className="flex items-center justify-center"
              >
                <IconMoon className="h-3.5 w-3.5 text-[#60A5FA]" />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>

        {/* Subtle divider before native frameless window controls */}
        <span
          style={{ backgroundColor: "var(--m3-grid-line)" }}
          className="mx-0.5 h-3.5 w-[1px] opacity-75"
          aria-hidden="true"
        />

        {/* Borderless Window Controls */}
        <button
          type="button"
          title="最小化"
          onClick={() => void handleMinimize()}
          style={{ color: "var(--m3-text-muted)" }}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
        >
          <IconMinimize className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="隐藏至系统托盘"
          onClick={() => void handleCloseToTray()}
          style={{ color: "var(--m3-text-muted)" }}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] transition-colors hover:bg-[#EF4444]/16 hover:text-[#DC2626]"
        >
          <IconClose className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
