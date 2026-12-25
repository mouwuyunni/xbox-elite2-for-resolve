import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ipc,
  isCalibratableSlot,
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
  renameLayoutPreset,
  switchActiveLayout,
} from "./calibrationUtils";
import { DashboardView } from "./views/DashboardView";
import { CalibrationView } from "./views/CalibrationView";
import { TuningView } from "./views/TuningView";
import { BindingsView, type ViewDirtyReport } from "./views/BindingsView";
import { SettingsView } from "./views/SettingsView";

const THEME_STORAGE_KEY = "xd-resolve-theme";
const TOAST_DEFAULT_MS = 3600;
const TOAST_ERROR_MS = 5500;
const TOAST_RESUME_MIN_MS = 800;

interface ToastTimerEntry {
  timer: number | null;
  startedAt: number;
  remainingMs: number;
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned || "profile";
}

function collectPanelSwitchSignature(profile: AppProfile | null): string {
  if (!profile) return "";
  const pagePoints: string[] = [];
  for (const page of profile.pages) {
    for (const slot of page.slots) {
      if (slot.panelSwitchPos) {
        pagePoints.push(
          `${slot.id}:${slot.panelSwitchPos.relX.toFixed(6)},${slot.panelSwitchPos.relY.toFixed(6)}`
        );
      }
    }
  }
  const layoutPoints: string[] = [];
  for (const layout of profile.layouts ?? []) {
    const entries: string[] = [];
    for (const [slotId, coords] of Object.entries(layout.coords).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (coords.panelSwitchPos) {
        entries.push(
          `${slotId}:${coords.panelSwitchPos.relX.toFixed(6)},${coords.panelSwitchPos.relY.toFixed(6)}`
        );
      }
    }
    layoutPoints.push(`${layout.id}[${entries.join("|")}]`);
  }
  return `${profile.activeLayoutId}#${pagePoints.join(";")}#${layoutPoints.join(";")}`;
}

function hasPanelSwitchPosChange(prev: AppProfile | null, next: AppProfile): boolean {
  if (!prev) return false;
  return collectPanelSwitchSignature(prev) !== collectPanelSwitchSignature(next);
}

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
  const dirtySaveRef = useRef<() => Promise<boolean>>(async () => false);
  const [viewDirty, setViewDirty] = useState<ViewDirtyReport>({
    dirty: false,
    canSave: false,
    save: () => dirtySaveRef.current(),
  });
  const handleDirtyStateChange = useCallback((report: ViewDirtyReport) => {
    dirtySaveRef.current = report.save;
    setViewDirty((prev) =>
      prev.dirty === report.dirty && prev.canSave === report.canSave
        ? prev
        : {
            dirty: report.dirty,
            canSave: report.canSave,
            save: () => dirtySaveRef.current(),
          }
    );
  }, []);
  const [pendingNavView, setPendingNavView] = useState<MainViewId | null>(null);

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
  const toastTimersRef = useRef<Map<number, ToastTimerEntry>>(new Map());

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
    const entry = toastTimersRef.current.get(id);
    if (entry && entry.timer !== null) {
      window.clearTimeout(entry.timer);
    }
    toastTimersRef.current.delete(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleToastDismiss = useCallback(
    (id: number, delayMs: number) => {
      const existing = toastTimersRef.current.get(id);
      if (existing && existing.timer !== null) {
        window.clearTimeout(existing.timer);
      }
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, delayMs);
      toastTimersRef.current.set(id, {
        timer,
        startedAt: Date.now(),
        remainingMs: delayMs,
      });
    },
    [dismissToast]
  );

  const pauseToast = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (!entry || entry.timer === null) return;
    window.clearTimeout(entry.timer);
    const elapsed = Math.max(0, Date.now() - entry.startedAt);
    toastTimersRef.current.set(id, {
      timer: null,
      startedAt: entry.startedAt,
      remainingMs: Math.max(TOAST_RESUME_MIN_MS, entry.remainingMs - elapsed),
    });
  }, []);

  const resumeToast = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry || entry.timer !== null) return;
      scheduleToastDismiss(id, Math.max(TOAST_RESUME_MIN_MS, entry.remainingMs));
    },
    [scheduleToastDismiss]
  );

  const pushToast = useCallback(
    (tone: ToastTone, title: string, detail?: string) => {
      const id = ++toastIdRef.current;
      const durationMs = tone === "error" ? TOAST_ERROR_MS : TOAST_DEFAULT_MS;
      setToasts((prev) => {
        const next = [...prev.slice(-2), { id, tone, title, detail }];
        const keptIds = new Set(next.map((item) => item.id));
        for (const [existingId, entry] of toastTimersRef.current.entries()) {
          if (!keptIds.has(existingId)) {
            if (entry.timer !== null) {
              window.clearTimeout(entry.timer);
            }
            toastTimersRef.current.delete(existingId);
          }
        }
        return next;
      });
      scheduleToastDismiss(id, durationMs);
    },
    [scheduleToastDismiss]
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const entry of timers.values()) {
        if (entry.timer !== null) {
          window.clearTimeout(entry.timer);
        }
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
      const shouldReloadSamples =
        hasPanelSwitchPosChange(profileRef.current, next) ||
        Boolean(successTitle?.includes("切页"));
      setSaving(true);
      try {
        await save(next);
        if (successTitle) {
          pushToast("success", successTitle, successDetail);
        }
        if (shouldReloadSamples) {
          await reload();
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
    [save, reload, pushToast]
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

  const ensureCalibrationExited = useCallback(
    (silent = false) => {
      if (
        state.mode === "calibrating" ||
        calibration.pendingPick !== null ||
        calibration.guidedQueueRemaining > 0 ||
        calibration.isGuidedSession ||
        calibration.isGuidedPaused
      ) {
        void cancelPick(
          silent ? { silent: true } : { reason: "切换页面已自动退出坐标拾取" }
        );
      }
    },
    [
      state.mode,
      calibration.pendingPick,
      calibration.guidedQueueRemaining,
      calibration.isGuidedSession,
      calibration.isGuidedPaused,
      cancelPick,
    ]
  );

  const commitNavigate = useCallback(
    (target: MainViewId) => {
      if (target !== activeView) {
        ensureCalibrationExited(false);
      }
      setPendingNavView(null);
      setActiveView(target);
    },
    [activeView, ensureCalibrationExited]
  );

  const requestSelectView = useCallback(
    (target: MainViewId) => {
      if (target === activeView) return;
      if (viewDirty.dirty) {
        setPendingNavView(target);
        return;
      }
      commitNavigate(target);
    },
    [activeView, viewDirty.dirty, commitNavigate]
  );

  useEffect(() => {
    if (!pendingNavView) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        setPendingNavView(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingNavView, saving]);

  const handleResetDefaultSafe = useCallback(async (): Promise<boolean> => {
    ensureCalibrationExited(true);
    return handleResetDefault();
  }, [ensureCalibrationExited, handleResetDefault]);
  const prevRuntimeLayoutIdRef = useRef<string | null>(null);
  const profileActiveLayoutId = profile?.activeLayoutId;

  // Keep open configurator snapshot synced only when the runtime layout itself changes externally
  useEffect(() => {
    const runtimeLayoutId = state.activeLayoutId;
    if (!runtimeLayoutId || !profileActiveLayoutId) return;
    if (saving) return;

    const prevRuntimeLayoutId = prevRuntimeLayoutIdRef.current;
    prevRuntimeLayoutIdRef.current = runtimeLayoutId;

    if (prevRuntimeLayoutId === null || prevRuntimeLayoutId === runtimeLayoutId) {
      return;
    }
    if (profileActiveLayoutId === runtimeLayoutId) {
      return;
    }

    ensureCalibrationExited(true);
    void reload();
  }, [
    state.activeLayoutId,
    profileActiveLayoutId,
    saving,
    reload,
    ensureCalibrationExited,
  ]);

  const handleSwitchLayout = useCallback(
    (layoutId: string) => {
      const current = profileRef.current;
      if (!current || current.activeLayoutId === layoutId) return;
      ensureCalibrationExited(true);
      const switched = switchActiveLayout(current, layoutId);
      if (!switched) return;
      void handleSaveProfile(
        switched.nextProfile,
        `已切换布局：${switched.layoutName}`,
        "该布局对应的锚点坐标已生效"
      );
    },
    [ensureCalibrationExited, handleSaveProfile]
  );

  const handleCreateLayout = useCallback(
    async (name: string, copyCurrent: boolean): Promise<boolean> => {
      const current = profileRef.current;
      if (!current) return false;
      ensureCalibrationExited(true);
      const created = createLayoutPreset(current, name, copyCurrent);
      if (!created) return false;
      return handleSaveProfile(
        created.nextProfile,
        `已新建布局：${created.layout.name}`,
        copyCurrent ? "已复制当前布局坐标作为初始点位" : "已切换至新布局，可开始标定"
      );
    },
    [ensureCalibrationExited, handleSaveProfile]
  );

  const handleDeleteLayout = useCallback(
    async (layoutId: string): Promise<boolean> => {
      const current = profileRef.current;
      if (!current) return false;
      const deleted = deleteLayoutPreset(current, layoutId);
      if (!deleted) {
        pushToast("warn", "无法删除最后一个布局");
        return false;
      }
      if (current.activeLayoutId === layoutId) {
        ensureCalibrationExited(true);
      }
      return handleSaveProfile(
        deleted.nextProfile,
        `已删除布局：${deleted.removedName}`
      );
    },
    [ensureCalibrationExited, handleSaveProfile, pushToast]
  );

  const handleRenameLayout = useCallback(
    async (layoutId: string, newName: string): Promise<boolean> => {
      const current = profileRef.current;
      if (!current) return false;
      const renamed = renameLayoutPreset(current, layoutId, newName);
      if (!renamed) return false;
      return handleSaveProfile(
        renamed.nextProfile,
        `已重命名布局：${renamed.newName}`,
        `原名称：${renamed.oldName}`
      );
    },
    [handleSaveProfile]
  );

  useEffect(() => {
    if (!profile || onboardingCheckedRef.current || updateModalOpen) return;
    onboardingCheckedRef.current = true;
    try {
      if (window.localStorage.getItem("xd-resolve.onboarding.v1") === "done") {
        return;
      }
    } catch {
      // Ignore storage read errors
    }
    const hasAnyCalibrated = profile.pages.some((page) =>
      page.slots.some(
        (slot) => isCalibratableSlot(slot) && slot.calibrated !== false
      )
    );
    if (!hasAnyCalibrated) {
      setOnboardingOpen(true);
    }
  }, [profile, updateModalOpen]);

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
    requestSelectView("calibration");
  }, [dismissOnboarding, requestSelectView]);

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
    if (installingUpdate || checkingUpdate) return;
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
  }, [installingUpdate, checkingUpdate, pushToast]);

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
    const safeLayout = sanitizeFilenamePart(current.activeLayoutId || "profile");
    link.href = url;
    link.download = `xbox-elite2-resolve-${safeLayout}.json`;
    link.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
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
        ensureCalibrationExited(true);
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
    [ensureCalibrationExited, handleSaveProfile, pushToast]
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
      } flex h-full w-full flex-row overflow-hidden transition-colors duration-200`}
    >
      <NavRail
        activeView={activeView}
        collapsed={railCollapsed}
        isCalibrating={state.mode === "calibrating"}
        hasUnsavedChanges={viewDirty.dirty}
        checkingUpdate={checkingUpdate}
        updateResult={updateResult}
        onSelect={requestSelectView}
        onToggleCollapse={() => setRailCollapsed((prev) => !prev)}
        onCheckUpdate={() => {
          ensureCalibrationExited(true);
          void handleCheckUpdate(true);
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar
          state={state}
          theme={theme}
          showBrand={railCollapsed}
          onToggleTheme={handleToggleTheme}
          onToggleSuspend={() => void handleToggleSuspend()}
          suspending={suspending}
        />

        <main
          style={{ backgroundColor: "var(--m3-surface)" }}
          className="m3-scroll flex-1 overflow-y-auto px-6 pt-2 pb-5 transition-colors duration-200"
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
                    style={{
                      backgroundColor: "var(--m3-warn-solid)",
                      color: "var(--m3-on-warn-solid)",
                    }}
                    className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-55"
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
                    suspending={suspending}
                    onToggleSuspend={() => void handleToggleSuspend()}
                    onNavigate={requestSelectView}
                    onSwitchLayout={handleSwitchLayout}
                    onExportProfile={handleExportProfile}
                    onImportProfileText={handleImportProfileText}
                    onImportError={(title, detail) => pushToast("error", title, detail)}
                    onResetDefault={handleResetDefaultSafe}
                  />
                )}
                {activeView === "calibration" && (
                  <CalibrationView
                    state={state}
                    profile={profile}
                    pendingPick={calibration.pendingPick}
                    guidedQueueRemaining={calibration.guidedQueueRemaining}
                    isGuidedSession={calibration.isGuidedSession}
                    isGuidedPaused={calibration.isGuidedPaused}
                    guidedTotal={calibration.guidedTotal}
                    guidedCompleted={calibration.guidedCompleted}
                    nextGuidedItem={calibration.nextGuidedItem}
                    saving={saving}
                    onStartPick={calibration.startSinglePick}
                    onStartGuidedPage={calibration.startGuidedPage}
                    onPauseGuided={() => void calibration.pauseGuided()}
                    onResumeGuided={calibration.resumeGuided}
                    onCancelPick={() => void calibration.cancelPick()}
                    onClearCoord={calibration.clearCoord}
                    onApplyPanelSwitchToPage={calibration.applyPanelSwitch}
                    onChangeSlotScale={calibration.changeSlotScale}
                    onReorderSlot={calibration.reorderSlot}
                    onSwitchLayout={handleSwitchLayout}
                    onCreateLayout={handleCreateLayout}
                    onRenameLayout={handleRenameLayout}
                    onDeleteLayout={handleDeleteLayout}
                  />
                )}
                {activeView === "tuning" && (
                  <TuningView
                    profile={profile}
                    saving={saving}
                    onSaveProfile={handleSaveProfile}
                    onResetDefault={handleResetDefaultSafe}
                    onDirtyStateChange={handleDirtyStateChange}
                  />
                )}
                {activeView === "bindings" && (
                  <BindingsView
                    profile={profile}
                    runtimeMode={state.mode}
                    controllerConnected={state.controllerConnected}
                    saving={saving}
                    onSaveProfile={handleSaveProfile}
                    onDirtyStateChange={handleDirtyStateChange}
                  />
                )}
                {activeView === "settings" && (
                  <SettingsView
                    profile={profile}
                    saving={saving}
                    checkingUpdate={checkingUpdate}
                    updateResult={updateResult}
                    onSaveProfile={handleSaveProfile}
                    onCheckUpdate={() => {
                      ensureCalibrationExited(true);
                      void handleCheckUpdate(true);
                    }}
                    onOpenOnboarding={() => {
                      ensureCalibrationExited(true);
                      setOnboardingOpen(true);
                    }}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Unsaved Draft Navigation Guard Modal */}
      <AnimatePresence>
        {pendingNavView !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!saving) setPendingNavView(null);
            }}
            style={{ backgroundColor: "var(--m3-scrim)" }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={SPRING_EXPRESSIVE}
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: "var(--m3-surface-card)",
                boxShadow: "var(--m3-float-shadow)",
                color: "var(--m3-text)",
              }}
              className="flex w-full max-w-[440px] flex-col gap-4 rounded-[26px] p-6"
            >
              <div className="flex items-start gap-3">
                <span
                  style={{
                    backgroundColor: "var(--m3-warn-bg)",
                    color: "var(--m3-warn-text)",
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                >
                  <IconShieldAlert className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-[16px] font-bold tracking-tight">
                    当前页面有未保存的修改
                  </h3>
                  <p
                    style={{ color: "var(--m3-text-muted)" }}
                    className="mt-1 text-[12.5px] leading-relaxed"
                  >
                    {viewDirty.canSave
                      ? "直接离开将丢弃尚未保存的曲线、键位或槽位草稿。是否先保存并热更新至引擎？"
                      : "当前草稿存在尚未通过校验的字段，无法直接保存。请返回完善，或放弃修改后切换页面。"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPendingNavView(null)}
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
                >
                  留在本页
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const target = pendingNavView;
                    dirtySaveRef.current = async () => false;
                    setViewDirty({
                      dirty: false,
                      canSave: false,
                      save: () => dirtySaveRef.current(),
                    });
                    commitNavigate(target);
                  }}
                  style={{
                    backgroundColor: "var(--m3-danger-bg)",
                    color: "var(--m3-danger-text)",
                  }}
                  className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
                >
                  放弃修改并切换
                </button>
                {viewDirty.canSave && (
                  <motion.button
                    type="button"
                    disabled={saving}
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => {
                      const target = pendingNavView;
                      void viewDirty.save().then((ok) => {
                        if (ok) {
                          commitNavigate(target);
                        }
                      });
                    }}
                    style={{
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }}
                    className="m3-morph-pill px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
                  >
                    {saving ? "保存中..." : "保存并切换"}
                  </motion.button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
      <ToastViewport
        toasts={toasts}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />
      <MockControlBar windowLabel="main" state={state} />
    </div>
  );
}
