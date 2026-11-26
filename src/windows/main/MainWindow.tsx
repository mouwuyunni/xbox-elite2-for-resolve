import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ipc,
  useProfile,
  useRuntimeState,
  useWatchdogAlert,
} from "../../ipc";
import {
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
  VIEW_TRANSITION_VARIANTS,
} from "../../styles";
import { IconShieldAlert } from "../../components/Icons";
import { MockControlBar } from "../../components/MockControlBar";
import { TitleBar } from "./TitleBar";
import { NavRail, type MainViewId } from "./NavRail";
import { DashboardView } from "./views/DashboardView";
import { CalibrationView } from "./views/CalibrationView";
import { TuningView } from "./views/TuningView";
import { BindingsView } from "./views/BindingsView";

export function MainWindow() {
  const { state } = useRuntimeState();
  const { profile, error: profileError, reload } = useProfile();
  const { alert, dismiss } = useWatchdogAlert(6000);

  const [activeView, setActiveView] = useState<MainViewId>("dashboard");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [restartingAdmin, setRestartingAdmin] = useState(false);

  const handleToggleSuspend = async () => {
    setSuspending(true);
    try {
      await ipc.setSuspended(state.mode !== "suspended");
    } catch (err) {
      console.error("[main] set_suspended failed:", err);
    } finally {
      setSuspending(false);
    }
  };

  const handleRestartAsAdmin = async () => {
    setRestartingAdmin(true);
    try {
      await ipc.restartAsAdmin();
    } catch (err) {
      console.error("[main] restart_as_admin failed:", err);
    } finally {
      setRestartingAdmin(false);
    }
  };

  const handleCancelPick = async () => {
    try {
      await ipc.cancelCoordPick();
    } catch (err) {
      console.error("[main] cancel_coord_pick failed:", err);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#121316] text-[#F2F4F8]">
      <TitleBar
        state={state}
        onToggleSuspend={() => void handleToggleSuspend()}
        suspending={suspending}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <NavRail
          activeView={activeView}
          collapsed={railCollapsed}
          layoutId={profile?.activeLayoutId ?? "default"}
          onSelect={setActiveView}
          onToggleCollapse={() => setRailCollapsed((prev) => !prev)}
        />

        <main className="m3-scroll flex-1 overflow-y-auto bg-[#121316] p-5">
          <div className="mx-auto flex max-w-[1160px] flex-col gap-4 pb-8">
            {/* UIPI privilege mismatch banner */}
            <AnimatePresence>
              {state.uipiMismatch && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={SPRING_EXPRESSIVE}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[#2A2318] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FBBF24]/20 text-[#FBBF24]">
                      <IconShieldAlert className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-[13px] font-semibold text-[#FDE68A]">
                        检测到 UIPI 权限隔离（DaVinci Resolve 正在以管理员身份运行）
                      </div>
                      <div className="text-[11.5px] text-[#D4B475]">
                        普通权限无法向管理员窗口发送模拟输入，请提权重启本工具以恢复映射。
                      </div>
                    </div>
                  </div>
                  <motion.button
                    type="button"
                    disabled={restartingAdmin}
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => void handleRestartAsAdmin()}
                    className="rounded-full bg-[#FBBF24] px-3.5 py-1.5 text-[12px] font-semibold text-[#121316] hover:bg-[#F59E0B]"
                  >
                    {restartingAdmin ? "正在请求提权..." : "以管理员重启"}
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Watchdog alert banner */}
            <AnimatePresence>
              {alert && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={SPRING_EXPRESSIVE}
                  className="flex items-center justify-between gap-3 rounded-[18px] bg-[#1E1F22] px-4 py-2.5"
                >
                  <div className="flex items-center gap-2.5 text-[12px]">
                    <span className="rounded-full bg-[#FBBF24]/18 px-2 py-0.5 text-[10.5px] font-semibold text-[#FBBF24]">
                      看门狗通知
                    </span>
                    <span className="text-[#F2F4F8]">{alert.message}</span>
                    <span className="font-mono text-[10.5px] text-[#6F7684]">
                      ({alert.code})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={dismiss}
                    className="rounded-full bg-[#282A2E] px-2.5 py-0.5 text-[11px] text-[#A1A7B3] hover:text-[#F2F4F8]"
                  >
                    知道了
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Profile load error banner */}
            {profileError && (
              <div className="flex items-center justify-between rounded-[18px] bg-[#2B1D20] px-4 py-3 text-[12px] text-[#FCA5A5]">
                <span>读取配置失败：{profileError}</span>
                <button
                  type="button"
                  onClick={() => void reload()}
                  className="rounded-full bg-[#3A2529] px-3 py-1 font-semibold text-[#FECACA]"
                >
                  重试
                </button>
              </div>
            )}

            {/* Active Bento view */}
            <AnimatePresence mode="wait">
              <motion.div
                key={activeView}
                variants={VIEW_TRANSITION_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {activeView === "dashboard" && (
                  <DashboardView
                    state={state}
                    profile={profile}
                    alert={alert}
                    onNavigate={setActiveView}
                    onToggleSuspend={() => void handleToggleSuspend()}
                  />
                )}
                {activeView === "calibration" && (
                  <CalibrationView
                    state={state}
                    profile={profile}
                    onCancelPick={() => void handleCancelPick()}
                  />
                )}
                {activeView === "tuning" && <TuningView profile={profile} />}
                {activeView === "bindings" && <BindingsView profile={profile} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <MockControlBar windowLabel="main" state={state} />
    </div>
  );
}
