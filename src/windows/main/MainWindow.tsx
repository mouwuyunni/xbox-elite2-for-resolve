import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ipc,
  useCoordPicked,
  useProfile,
  useRuntimeState,
  useWatchdogAlert,
  type AnchorSlot,
  type AppProfile,
  type CoordPickResult,
  type RelativePoint,
} from "../../ipc";
import {
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
  VIEW_TRANSITION_VARIANTS,
} from "../../styles";
import { IconShieldAlert } from "../../components/Icons";
import { MockControlBar } from "../../components/MockControlBar";
import {
  ToastViewport,
  type ToastItem,
  type ToastTone,
} from "../../components/Toast";
import { TitleBar } from "./TitleBar";
import { NavRail, type MainViewId } from "./NavRail";
import { DashboardView } from "./views/DashboardView";
import { CalibrationView } from "./views/CalibrationView";
import { TuningView } from "./views/TuningView";
import { BindingsView } from "./views/BindingsView";
import {
  applyPanelSwitchToPage,
  applyPickedCoordinate,
  clearSlotCoordinate,
  COORD_FIELD_META,
  encodePickTarget,
  updateSlotSensitivityScale,
  type CoordField,
  type PendingCoordPick,
} from "./calibrationUtils";

export function MainWindow() {
  const { state } = useRuntimeState();
  const { profile, error: profileError, reload, save, resetDefault } = useProfile();
  const { alert, dismiss } = useWatchdogAlert(6000);

  const [activeView, setActiveView] = useState<MainViewId>("dashboard");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [restartingAdmin, setRestartingAdmin] = useState(false);
  const [saving, setSaving] = useState(false);

  const [pendingPick, setPendingPick] = useState<PendingCoordPick | null>(null);
  const [guidedQueueRemaining, setGuidedQueueRemaining] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const profileRef = useRef<AppProfile | null>(profile);
  profileRef.current = profile;

  const guidedQueueRef = useRef<Array<{ slot: AnchorSlot; field: CoordField }>>([]);
  const advancingQueueRef = useRef(false);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastTone, title: string, detail?: string) => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, tone, title, detail }]);
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, 3600);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const handleSaveProfile = useCallback(
    async (
      next: AppProfile,
      successTitle?: string,
      successDetail?: string
    ): Promise<boolean> => {
      setSaving(true);
      try {
        await save(next);
        if (successTitle) {
          pushToast("success", successTitle, successDetail);
        }
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pushToast("error", "保存配置失败", message);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [save, pushToast]
  );

  const handleResetDefault = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    try {
      await resetDefault();
      pushToast("success", "已恢复默认精英二代预设", "曲线与槽位配置已重置");
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      pushToast("error", "恢复默认配置失败", message);
      return false;
    } finally {
      setSaving(false);
    }
  }, [resetDefault, pushToast]);

  const startSinglePick = useCallback(
    async (slot: AnchorSlot, field: CoordField) => {
      const targetId = encodePickTarget(slot.id, field);
      const fieldMeta = COORD_FIELD_META[field];
      const displayLabel = `${slot.label} · ${fieldMeta.short}`;
      try {
        await ipc.startCoordPick(targetId, displayLabel);
        setPendingPick({
          targetId,
          slotId: slot.id,
          slotLabel: slot.label,
          field,
          displayLabel,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        advancingQueueRef.current = false;
        guidedQueueRef.current = [];
        setGuidedQueueRemaining(0);
        pushToast("error", "进入标定模式失败", message);
      } finally {
        advancingQueueRef.current = false;
      }
    },
    [pushToast]
  );

  const handleStartPick = useCallback(
    (slot: AnchorSlot, field: CoordField) => {
      guidedQueueRef.current = [];
      setGuidedQueueRemaining(0);
      void startSinglePick(slot, field);
    },
    [startSinglePick]
  );

  const handleStartGuidedPage = useCallback(
    (pageId: string) => {
      const current = profileRef.current;
      const page = current?.pages.find((item) => item.id === pageId);
      if (!page || page.slots.length === 0) return;

      const uncalibrated = page.slots.filter((slot) => slot.calibrated === false);
      const targets = uncalibrated.length > 0 ? uncalibrated : page.slots;
      const [first, ...rest] = targets;
      guidedQueueRef.current = rest.map((slot) => ({ slot, field: "pos" }));
      setGuidedQueueRemaining(rest.length);
      void startSinglePick(first, "pos");
      pushToast(
        "info",
        `已开启「${page.name}」连续标定`,
        `共 ${targets.length} 个主锚点，请依次在 Resolve 中点击`
      );
    },
    [startSinglePick, pushToast]
  );

  const handleCancelPick = useCallback(async () => {
    advancingQueueRef.current = false;
    guidedQueueRef.current = [];
    setGuidedQueueRemaining(0);
    setPendingPick(null);
    try {
      await ipc.cancelCoordPick();
      pushToast("info", "已取消坐标拾取");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      pushToast("error", "取消拾取失败", message);
    }
  }, [pushToast]);

  const handleCoordPicked = useCallback(
    (result: CoordPickResult) => {
      const current = profileRef.current;
      if (!current) return;
      const applied = applyPickedCoordinate(current, result);
      if (!applied) {
        pushToast("warn", "收到未知标定目标", result.targetId);
        return;
      }

      const fieldLabel = COORD_FIELD_META[applied.field].label;
      const coordText = `(${(result.relX * 100).toFixed(1)}%, ${(result.relY * 100).toFixed(1)}%) · ${result.clientWidth}×${result.clientHeight}`;

      if (guidedQueueRef.current.length > 0) {
        advancingQueueRef.current = true;
      }

      void handleSaveProfile(
        applied.nextProfile,
        `已保存 ${applied.slotLabel} · ${fieldLabel}`,
        coordText
      ).then((ok) => {
        if (!ok) {
          advancingQueueRef.current = false;
          guidedQueueRef.current = [];
          setGuidedQueueRemaining(0);
          setPendingPick(null);
          return;
        }
        const nextItem = guidedQueueRef.current.shift();
        setGuidedQueueRemaining(guidedQueueRef.current.length);
        if (nextItem) {
          window.setTimeout(() => {
            void startSinglePick(nextItem.slot, nextItem.field);
          }, 180);
        } else {
          advancingQueueRef.current = false;
          setPendingPick(null);
        }
      });
    },
    [handleSaveProfile, pushToast, startSinglePick]
  );

  useCoordPicked(handleCoordPicked);

  // Sync local pending indicator if backend leaves calibrating mode externally (e.g. ESC in Resolve)
  useEffect(() => {
    if (state.mode !== "calibrating" && !advancingQueueRef.current) {
      guidedQueueRef.current = [];
      setGuidedQueueRemaining(0);
      setPendingPick(null);
    }
  }, [state.mode]);

  // Allow pressing ESC while main window is focused to cancel calibration cleanly
  useEffect(() => {
    if (state.mode !== "calibrating") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void handleCancelPick();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state.mode, handleCancelPick]);

  const handleClearCoord = useCallback(
    (slot: AnchorSlot, field: CoordField) => {
      const current = profileRef.current;
      if (!current) return;
      const next = clearSlotCoordinate(current, slot.id, field);
      void handleSaveProfile(
        next,
        `已清除 ${slot.label} · ${COORD_FIELD_META[field].label}`
      );
    },
    [handleSaveProfile]
  );

  const handleApplyPanelSwitchToPage = useCallback(
    (pageId: string, point: RelativePoint) => {
      const current = profileRef.current;
      if (!current) return;
      const applied = applyPanelSwitchToPage(current, pageId, point);
      if (!applied) return;
      void handleSaveProfile(
        applied.nextProfile,
        `已同步「${applied.pageName}」全部切页坐标`,
        `覆盖本页 ${applied.count} 个槽位`
      );
    },
    [handleSaveProfile]
  );

  const handleChangeSlotScale = useCallback(
    (slot: AnchorSlot, scale: number | undefined) => {
      const current = profileRef.current;
      if (!current) return;
      const next = updateSlotSensitivityScale(current, slot.id, scale);
      const display = scale === undefined ? "1.0× (默认)" : `${scale.toFixed(1)}×`;
      void handleSaveProfile(next, `${slot.label} 灵敏度已调整为 ${display}`);
    },
    [handleSaveProfile]
  );

  const handleExportProfile = useCallback(() => {
    const current = profileRef.current;
    if (!current) return;
    const json = JSON.stringify(current, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `xbox-elite2-resolve-${current.activeLayoutId || "profile"}.json`;
    link.click();
    URL.revokeObjectURL(url);
    pushToast("success", "已导出配置 JSON", link.download);
  }, [pushToast]);

  const handleImportProfileText = useCallback(
    async (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as Partial<AppProfile>;
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          parsed.version !== 1 ||
          !Array.isArray(parsed.pages) ||
          typeof parsed.bindings !== "object"
        ) {
          pushToast("error", "导入失败", "JSON 结构不符合 AppProfile v1 规范");
          return;
        }
        await handleSaveProfile(
          parsed as AppProfile,
          "配置 JSON 导入成功",
          `已加载 ${parsed.pages.length} 个槽位页并热更新引擎`
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pushToast("error", "解析配置 JSON 失败", message);
      }
    },
    [handleSaveProfile, pushToast]
  );

  const handleToggleSuspend = async () => {
    setSuspending(true);
    try {
      await ipc.setSuspended(state.mode !== "suspended");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      pushToast("error", "切换挂起状态失败", message);
    } finally {
      setSuspending(false);
    }
  };

  const handleRestartAsAdmin = async () => {
    setRestartingAdmin(true);
    try {
      await ipc.restartAsAdmin();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      pushToast("error", "管理员提权重启失败", message);
    } finally {
      setRestartingAdmin(false);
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
          <div className="mx-auto flex max-w-[1160px] flex-col gap-4 pb-10">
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
                    saving={saving}
                    onNavigate={setActiveView}
                    onToggleSuspend={() => void handleToggleSuspend()}
                    onExportProfile={handleExportProfile}
                    onImportProfileText={handleImportProfileText}
                    onResetDefault={handleResetDefault}
                  />
                )}
                {activeView === "calibration" && (
                  <CalibrationView
                    state={state}
                    profile={profile}
                    pendingPick={pendingPick}
                    guidedQueueRemaining={guidedQueueRemaining}
                    saving={saving}
                    onStartPick={handleStartPick}
                    onStartGuidedPage={handleStartGuidedPage}
                    onCancelPick={() => void handleCancelPick()}
                    onClearCoord={handleClearCoord}
                    onApplyPanelSwitchToPage={handleApplyPanelSwitchToPage}
                    onChangeSlotScale={handleChangeSlotScale}
                  />
                )}
                {activeView === "tuning" && (
                  <TuningView
                    profile={profile}
                    saving={saving}
                    onSaveProfile={(next, title) => handleSaveProfile(next, title)}
                    onResetDefault={handleResetDefault}
                  />
                )}
                {activeView === "bindings" && <BindingsView profile={profile} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      <MockControlBar windowLabel="main" state={state} />
    </div>
  );
}
