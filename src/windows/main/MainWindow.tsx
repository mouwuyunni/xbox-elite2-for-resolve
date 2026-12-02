import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ipc,
  useProfile,
  useRuntimeState,
  useWatchdogAlert,
  validateAppProfile,
  type AppProfile,
} from "../../ipc";
import {
  checkGitHubUpdate,
  installAppUpdate,
  listenUpdateProgress,
  openExternalUrl,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from "../../config/release";
import {
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
  VIEW_TRANSITION_VARIANTS,
} from "../../styles";
import { IconShieldAlert } from "../../components/Icons";
import { MockControlBar } from "../../components/MockControlBar";
import { OnboardingModal } from "../../components/OnboardingModal";
import { UpdateModal } from "../../components/UpdateModal";
import {
  ToastViewport,
  type ToastItem,
  type ToastTone,
} from "../../components/Toast";
import { TitleBar, type ThemeMode } from "./TitleBar";
import { NavRail, type MainViewId } from "./NavRail";
import { useCalibrationSession } from "./useCalibrationSession";
import {
  createLayoutPreset,
  deleteLayoutPreset,
  switchActiveLayout,
} from "./calibrationUtils";
import { DashboardView } from "./views/DashboardView";
import { CalibrationView } from "./views/CalibrationView";
import { TuningView } from "./views/TuningView";
import { BindingsView } from "./views/BindingsView";

const THEME_STORAGE_KEY = "xd-resolve-theme";

function loadInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return "light";
}

export function MainWindow() {
  const { state } = useRuntimeState();
  const { profile, error: profileError, reload, save, resetDefault } = useProfile();
  const { alert, dismiss } = useWatchdogAlert(6000);

  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [activeView, setActiveView] = useState<MainViewId>("dashboard");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [restartingAdmin, setRestartingAdmin] = useState(false);
  const [saving, setSaving] = useState(false);

  // Update checker & changelog dialog state
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const profileRef = useRef<AppProfile | null>(profile);
  profileRef.current = profile;

  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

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

  // Dedicated calibration session controller (isolated event lifecycle, session ID, cancellable timers)
  const calibration = useCalibrationSession({
    state,
    profile,
    saveProfile: handleSaveProfile,
    pushToast,
  });

  const { cancelPick } = calibration;
  const lastSyncedLayoutIdRef = useRef<string | null>(null);
  const profileActiveLayoutId = profile?.activeLayoutId;

  // Keep open configurator snapshot synced when the controller switches layouts (prev_layout / next_layout)
  useEffect(() => {
    const runtimeLayoutId = state.activeLayoutId;
    if (!runtimeLayoutId || !profileActiveLayoutId) return;

    if (profileActiveLayoutId === runtimeLayoutId) {
      lastSyncedLayoutIdRef.current = null;
      return;
    }

    if (saving) return;
    if (lastSyncedLayoutIdRef.current === runtimeLayoutId) return;

    lastSyncedLayoutIdRef.current = runtimeLayoutId;
    if (state.mode === "calibrating") {
      void cancelPick();
    }
    void reload();
  }, [
    state.activeLayoutId,
    state.mode,
    profileActiveLayoutId,
    saving,
    reload,
    cancelPick,
  ]);

  const handleSwitchLayout = useCallback(
    (layoutId: string) => {
      const current = profileRef.current;
      if (!current || current.activeLayoutId === layoutId) return;
      if (state.mode === "calibrating") {
        void calibration.cancelPick();
      }
      const switched = switchActiveLayout(current, layoutId);
      if (!switched) return;
      void handleSaveProfile(
        switched.nextProfile,
        `已切换布局：${switched.layoutName}`,
        "该布局对应的锚点坐标已生效"
      );
    },
    [calibration, handleSaveProfile, state.mode]
  );

  const handleCreateLayout = useCallback(
    (name: string, copyCurrent: boolean) => {
      const current = profileRef.current;
      if (!current) return;
      const created = createLayoutPreset(current, name, copyCurrent);
      if (!created) return;
      void handleSaveProfile(
        created.nextProfile,
        `已新建布局：${created.layout.name}`,
        copyCurrent ? "已复制当前布局坐标作为初始点位" : "已切换至新布局，可开始标定"
      );
    },
    [handleSaveProfile]
  );

  const handleDeleteLayout = useCallback(
    (layoutId: string) => {
      const current = profileRef.current;
      if (!current) return;
      const deleted = deleteLayoutPreset(current, layoutId);
      if (!deleted) {
        pushToast("warn", "无法删除最后一个布局");
        return;
      }
      void handleSaveProfile(
        deleted.nextProfile,
        `已删除布局：${deleted.removedName}`
      );
    },
    [handleSaveProfile, pushToast]
  );

  useEffect(() => {
    if (!profile || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    try {
      if (window.localStorage.getItem("xd-resolve.onboarding.v1") === "done") {
        return;
      }
    } catch {
      // Ignore storage read errors
    }
    const hasAnyCalibrated = profile.pages.some((page) =>
      page.slots.some((slot) => slot.calibrated !== false)
    );
    if (!hasAnyCalibrated) {
      setOnboardingOpen(true);
    }
  }, [profile]);

  const dismissOnboarding = useCallback(() => {
    setOnboardingOpen(false);
    try {
      window.localStorage.setItem("xd-resolve.onboarding.v1", "done");
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const handleOnboardingStartCalibration = useCallback(() => {
    dismissOnboarding();
    setActiveView("calibration");
  }, [dismissOnboarding]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listenUpdateProgress((progress) => {
      if (disposed) return;
      setUpdateProgress(progress);
      if (progress.stage === "error") {
        setInstallingUpdate(false);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleCheckUpdate = useCallback(
    async (openDialogAfter = true) => {
      if (checkingUpdate || installingUpdate) {
        if (openDialogAfter) {
          setUpdateModalOpen(true);
        }
        return;
      }
      setCheckingUpdate(true);
      setUpdateProgress(null);
      if (openDialogAfter) {
        setUpdateModalOpen(true);
      }
      const res = await checkGitHubUpdate();
      setUpdateResult(res);
      setCheckingUpdate(false);

      if (res.status === "update_available") {
        pushToast(
          "info",
          `发现新版本 ${res.latestVersion}`,
          res.canAutoInstall
            ? "可在更新弹窗中一键下载并自动安装"
            : res.hasExeAsset
              ? "可在更新弹窗中打开浏览器下载新版"
              : "可在更新弹窗中前往 Release 页面"
        );
      } else if (res.status === "up_to_date") {
        pushToast("success", "当前已是最新版本", `本地版本 v${res.currentVersion}`);
      } else if (res.status === "no_release") {
        pushToast("warn", "暂未检测到公开 Release", res.message);
      } else {
        pushToast("error", "检查更新失败", res.message);
      }
    },
    [checkingUpdate, installingUpdate, pushToast]
  );

  const handleOpenExternalUrl = useCallback(
    async (url: string) => {
      try {
        await openExternalUrl(url);
      } catch (err) {
        pushToast(
          "error",
          "无法打开系统浏览器",
          err instanceof Error ? err.message : String(err)
        );
      }
    },
    [pushToast]
  );

  const handleInstallUpdate = useCallback(async () => {
    if (installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateProgress({
      stage: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
    });
    try {
      await installAppUpdate();
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setInstallingUpdate(false);
      setUpdateProgress({
        stage: "error",
        downloadedBytes: 0,
        totalBytes: null,
        message: detail,
      });
      pushToast("error", "自动更新失败", detail);
    }
  }, [installingUpdate, pushToast]);

  const handleCopyDownloadUrl = useCallback(
    (url: string) => {
      void navigator.clipboard
        ?.writeText(url)
        .then(() => pushToast("success", "已复制下载链接", url))
        .catch(() => pushToast("warn", "复制失败，请直接点击下载按钮"));
    },
    [pushToast]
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
        const parsed: unknown = JSON.parse(raw);
        const validationError = validateAppProfile(parsed);
        if (validationError) {
          pushToast("error", "配置校验未通过", validationError);
          return;
        }
        const validProfile = parsed as AppProfile;
        await handleSaveProfile(
          validProfile,
          "配置 JSON 导入成功",
          `已加载 ${validProfile.pages.length} 个槽位页并热更新引擎`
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
    <div
      style={{
        backgroundColor: "var(--m3-surface)",
        color: "var(--m3-text)",
      }}
      className={`${
        theme === "light" ? "m3-theme-light" : "m3-theme-dark"
      } flex h-full w-full flex-col overflow-hidden transition-colors duration-200`}
    >
      <TitleBar
        state={state}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onToggleSuspend={() => void handleToggleSuspend()}
        suspending={suspending}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <NavRail
          activeView={activeView}
          collapsed={railCollapsed}
          isCalibrating={state.mode === "calibrating"}
          checkingUpdate={checkingUpdate}
          updateResult={updateResult}
          onSelect={setActiveView}
          onToggleCollapse={() => setRailCollapsed((prev) => !prev)}
          onQuickCalibrate={() => setActiveView("calibration")}
          onCheckUpdate={() => void handleCheckUpdate(true)}
          onOpenChangelog={() => setUpdateModalOpen(true)}
        />

        <main
          style={{ backgroundColor: "var(--m3-surface)" }}
          className="m3-scroll flex-1 overflow-y-auto p-5 transition-colors duration-200"
        >
          <div className="mx-auto flex max-w-[1160px] flex-col gap-4 pb-10">
            {/* UIPI privilege mismatch banner */}
            <AnimatePresence>
              {state.uipiMismatch && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={SPRING_EXPRESSIVE}
                  style={{ backgroundColor: "var(--m3-warn-banner-bg)" }}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <span
                      style={{
                        backgroundColor: "var(--m3-warn-bg)",
                        color: "var(--m3-warn-text)",
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      <IconShieldAlert className="h-4 w-4" />
                    </span>
                    <div>
                      <div
                        style={{ color: "var(--m3-warn-text)" }}
                        className="text-[13px] font-semibold"
                      >
                        检测到 UIPI 权限隔离（DaVinci Resolve 正在以管理员身份运行）
                      </div>
                      <div
                        style={{ color: "var(--m3-warn-banner-sub)" }}
                        className="text-[11.5px]"
                      >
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
                    className="m3-morph-pill bg-[#F59E0B] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#D97706]"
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
                  style={{
                    backgroundColor: "var(--m3-surface-card)",
                    boxShadow: "var(--m3-card-shadow)",
                  }}
                  className="flex items-center justify-between gap-3 rounded-[22px] px-4 py-2.5"
                >
                  <div className="flex items-center gap-2.5 text-[12px]">
                    <span
                      style={{
                        backgroundColor: "var(--m3-warn-bg)",
                        color: "var(--m3-warn-text)",
                      }}
                      className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                    >
                      看门狗通知
                    </span>
                    <span>{alert.message}</span>
                    <span
                      style={{ color: "var(--m3-text-subtle)" }}
                      className="font-mono text-[10.5px]"
                    >
                      ({alert.code})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={dismiss}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text-muted)",
                    }}
                    className="m3-morph-pill px-3 py-1 text-[11px] font-medium hover:opacity-80"
                  >
                    知道了
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Profile load error banner */}
            {profileError && (
              <div
                style={{
                  backgroundColor: "var(--m3-danger-banner-bg)",
                  color: "var(--m3-danger-text)",
                }}
                className="flex items-center justify-between rounded-[22px] px-4 py-3 text-[12px]"
              >
                <span>读取配置失败：{profileError}</span>
                <button
                  type="button"
                  onClick={() => void reload()}
                  style={{ backgroundColor: "var(--m3-danger-bg)" }}
                  className="m3-morph-pill px-3 py-1 font-semibold"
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
                    onSwitchLayout={handleSwitchLayout}
                    onExportProfile={handleExportProfile}
                    onImportProfileText={handleImportProfileText}
                    onResetDefault={handleResetDefault}
                  />
                )}
                {activeView === "calibration" && (
                  <CalibrationView
                    state={state}
                    profile={profile}
                    pendingPick={calibration.pendingPick}
                    guidedQueueRemaining={calibration.guidedQueueRemaining}
                    saving={saving}
                    onStartPick={calibration.startSinglePick}
                    onStartGuidedPage={calibration.startGuidedPage}
                    onCancelPick={() => void calibration.cancelPick()}
                    onClearCoord={calibration.clearCoord}
                    onApplyPanelSwitchToPage={calibration.applyPanelSwitch}
                    onChangeSlotScale={calibration.changeSlotScale}
                    onSwitchLayout={handleSwitchLayout}
                    onCreateLayout={handleCreateLayout}
                    onDeleteLayout={handleDeleteLayout}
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
                {activeView === "bindings" && (
                  <BindingsView
                    profile={profile}
                    saving={saving}
                    onSaveProfile={(next, title) => handleSaveProfile(next, title)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <OnboardingModal
        open={onboardingOpen}
        state={state}
        restartingAdmin={restartingAdmin}
        onRestartAdmin={() => void handleRestartAsAdmin()}
        onStartCalibration={handleOnboardingStartCalibration}
        onDismiss={dismissOnboarding}
      />
      <UpdateModal
        open={updateModalOpen}
        checking={checkingUpdate}
        installing={installingUpdate}
        installProgress={updateProgress}
        result={updateResult}
        onClose={() => {
          if (!installingUpdate) setUpdateModalOpen(false);
        }}
        onCheckNow={() => void handleCheckUpdate(false)}
        onOpenUrl={(url) => void handleOpenExternalUrl(url)}
        onInstallUpdate={() => void handleInstallUpdate()}
        onCopyUrl={handleCopyDownloadUrl}
      />
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      <MockControlBar windowLabel="main" state={state} />
    </div>
  );
}
