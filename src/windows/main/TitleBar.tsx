import { motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime, type RuntimeState } from "../../ipc";
import { SPRING_SNAPPY } from "../../styles";
import {
  IconClose,
  IconFocus,
  IconGamepad,
  IconMinimize,
  IconPause,
  IconPlay,
} from "../../components/Icons";

interface TitleBarProps {
  state: RuntimeState;
  onToggleSuspend: () => void;
  suspending: boolean;
}

export function TitleBar({ state, onToggleSuspend, suspending }: TitleBarProps) {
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
    <header className="flex h-[52px] shrink-0 items-center justify-between bg-[#121316] px-4 select-none">
      {/* Left draggable branding area */}
      <div
        data-tauri-drag-region
        className="flex h-full min-w-0 flex-1 items-center gap-3"
      >
        <div
          data-tauri-drag-region
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-[#3B82F6]/20 text-[#60A5FA]"
        >
          <IconGamepad className="pointer-events-none h-4 w-4" />
        </div>
        <div data-tauri-drag-region className="flex min-w-0 items-baseline gap-2">
          <span
            data-tauri-drag-region
            className="truncate text-[13.5px] font-semibold tracking-tight text-[#F2F4F8]"
          >
            Xbox Elite 2 for Resolve
          </span>
          <span
            data-tauri-drag-region
            className="hidden text-[11px] font-medium text-[#6F7684] sm:inline"
          >
            v0.1 · 调色控制中心
          </span>
        </div>
      </div>

      {/* Right live status pills + window buttons */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Controller connection pill */}
        <div className="flex items-center gap-1.5 rounded-full bg-[#1E1F22] px-2.5 py-1 text-[11.5px]">
          <span
            className={`h-2 w-2 rounded-full ${
              state.controllerConnected ? "bg-[#34D399]" : "bg-[#6F7684]"
            }`}
          />
          <IconGamepad className="h-3.5 w-3.5 text-[#A1A7B3]" />
          <span className="font-medium text-[#F2F4F8]">
            {state.controllerConnected ? "手柄已连接" : "手柄未连接"}
          </span>
        </div>

        {/* Resolve foreground focus pill */}
        <div className="hidden items-center gap-1.5 rounded-full bg-[#1E1F22] px-2.5 py-1 text-[11.5px] md:flex">
          <span
            className={`h-2 w-2 rounded-full ${
              state.isResolveFocused ? "bg-[#3B82F6]" : "bg-[#6F7684]"
            }`}
          />
          <IconFocus className="h-3.5 w-3.5 text-[#A1A7B3]" />
          <span className="font-medium text-[#F2F4F8]">
            {state.isResolveFocused ? "Resolve 前台" : "等待聚焦"}
          </span>
        </div>

        {/* Global suspend toggle */}
        <motion.button
          type="button"
          disabled={suspending}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleSuspend}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
            isSuspended
              ? "bg-[#FBBF24]/20 text-[#FBBF24] hover:bg-[#FBBF24]/28"
              : "bg-[#3B82F6] text-white hover:bg-[#2563EB]"
          }`}
        >
          {isSuspended ? (
            <>
              <IconPlay className="h-3 w-3" />
              <span>已挂起 · 点击恢复</span>
            </>
          ) : (
            <>
              <IconPause className="h-3 w-3" />
              <span>映射运行中</span>
            </>
          )}
        </motion.button>

        {/* Window action buttons */}
        <div className="ml-1 flex items-center gap-1 rounded-full bg-[#16171A] p-1">
          <button
            type="button"
            title="最小化"
            onClick={() => void handleMinimize()}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#A1A7B3] transition-colors hover:bg-[#282A2E] hover:text-[#F2F4F8]"
          >
            <IconMinimize className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="隐藏至系统托盘"
            onClick={() => void handleCloseToTray()}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#A1A7B3] transition-colors hover:bg-[#F87171]/20 hover:text-[#F87171]"
          >
            <IconClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
