import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { syncProfileLayouts } from "./defaultProfile";
import { mockBackend } from "./mock";
import type {
  AppProfile,
  CoordPickResult,
  DiagnosticsReport,
  IpcEventMap,
  IpcEventName,
  RuntimeState,
  TelemetryFrame,
  UnlistenFn,
  UpdateCheckResult,
  WatchdogAlert,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const search = new URLSearchParams(window.location.search);
  if (search.get("mock") === "1") return false;
  return typeof window.__TAURI_INTERNALS__ !== "undefined";
}

export function isMockMode(): boolean {
  return !isTauriRuntime();
}

export const INITIAL_RUNTIME_STATE: RuntimeState = {
  mode: "idle",
  isResolveFocused: false,
  controllerConnected: false,
  uipiMismatch: false,
  activePageName: "",
  activeSlotId: "",
  activeSlotLabel: "",
  activeLayerId: null,
  activeLayerLabel: null,
  activeHints: [],
  cursorLockOwner: "none",
  isVirtualMouseDown: false,
  activeLayoutId: "default",
  activeLayoutName: "默认单屏",
};

// Serialized telemetry toggle queue prevents out-of-order IPC calls during rapid hide/restore or tab switching.
let telemetryChain: Promise<void> = Promise.resolve();
let lastCommittedTelemetry: boolean | null = null;

function enqueueTelemetryToggle(enabled: boolean): Promise<void> {
  telemetryChain = telemetryChain
    .catch(() => {})
    .then(async () => {
      if (lastCommittedTelemetry === enabled) return;
      if (isMockMode()) {
        await mockBackend.setTelemetryEnabled(enabled);
      } else {
        await invoke<void>("set_telemetry_enabled", { enabled });
      }
      lastCommittedTelemetry = enabled;
    });
  return telemetryChain;
}

export const ipc = {
  async getRuntimeState(): Promise<RuntimeState> {
    if (isMockMode()) return mockBackend.getRuntimeState();
    return invoke<RuntimeState>("get_runtime_state");
  },

  async getProfile(): Promise<AppProfile> {
    if (isMockMode()) return mockBackend.getProfile();
    return invoke<AppProfile>("get_profile");
  },

  async saveProfile(profile: AppProfile): Promise<void> {
    if (isMockMode()) return mockBackend.saveProfile(profile);
    return invoke<void>("save_profile", { profile });
  },

  async resetDefaultProfile(): Promise<AppProfile> {
    if (isMockMode()) return mockBackend.resetDefaultProfile();
    return invoke<AppProfile>("reset_default_profile");
  },

  async setSuspended(suspended: boolean): Promise<void> {
    if (isMockMode()) return mockBackend.setSuspended(suspended);
    return invoke<void>("set_suspended", { suspended });
  },

  async startCoordPick(targetId: string, label: string): Promise<void> {
    if (isMockMode()) return mockBackend.startCoordPick(targetId, label);
    return invoke<void>("start_coord_pick", { targetId, label });
  },

  async cancelCoordPick(): Promise<void> {
    if (isMockMode()) return mockBackend.cancelCoordPick();
    return invoke<void>("cancel_coord_pick");
  },

  async setTelemetryEnabled(enabled: boolean): Promise<void> {
    return enqueueTelemetryToggle(enabled);
  },

  async restartAsAdmin(): Promise<void> {
    if (isMockMode()) return mockBackend.restartAsAdmin();
    return invoke<void>("restart_as_admin");
  },

  async exportDiagnostics(): Promise<DiagnosticsReport> {
    if (isMockMode()) {
      return {
        generatedAt: new Date().toISOString(),
        appVersion: "mock",
        logDir: "%APPDATA%\\io.github.mouwuyunni.xbox-elite2-for-resolve\\logs",
        summaryText:
          "[XD Resolve Mock Diagnostics]\nMode: Browser Mock Preview\nOS: Windows\nResolve Focused: false",
      };
    }
    return invoke<DiagnosticsReport>("export_diagnostics");
  },

  async openLogsDir(): Promise<void> {
    if (isMockMode()) {
      throw new Error("浏览器预览环境无法打开本地日志目录");
    }
    return invoke<void>("open_logs_dir");
  },

  async checkForUpdates(
    browserFallback: () => Promise<UpdateCheckResult>
  ): Promise<UpdateCheckResult> {
    if (isMockMode()) {
      return browserFallback();
    }
    return invoke<UpdateCheckResult>("check_for_updates");
  },

  async openExternalUrl(url: string): Promise<void> {
    if (isMockMode()) {
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) {
        throw new Error("浏览器拦截了新标签页，请使用「复制链接」手动打开");
      }
      return;
    }
    return invoke<void>("open_external_url", { url });
  },

  async installUpdate(): Promise<void> {
    if (isMockMode()) {
      throw new Error("浏览器预览环境不支持自动安装更新，请前往 GitHub Release 下载");
    }
    return invoke<void>("install_update");
  },

  async subscribe<K extends IpcEventName>(
    event: K,
    handler: (payload: IpcEventMap[K]) => void
  ): Promise<UnlistenFn> {
    if (isMockMode()) {
      return mockBackend.subscribe(event, handler);
    }
    const unlisten = await listen<IpcEventMap[K]>(event, (ev) => {
      handler(ev.payload);
    });
    return unlisten;
  },
};

/**
 * Follows the backend handoff contract strictly:
 * subscribe to `state_changed` FIRST, then hydrate snapshot via `get_runtime_state`.
 */
export function useRuntimeState(): { state: RuntimeState; ready: boolean } {
  const [state, setState] = useState<RuntimeState>(INITIAL_RUNTIME_STATE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    let unlisten: UnlistenFn | undefined;

    void (async () => {
      try {
        const detach = await ipc.subscribe("state_changed", (next) => {
          if (!active) return;
          receivedEvent = true;
          setState(next);
          setReady(true);
        });
        if (!active) {
          detach();
          return;
        }
        unlisten = detach;
        const snapshot = await ipc.getRuntimeState();
        if (active && !receivedEvent) {
          setState(snapshot);
          setReady(true);
        }
      } catch (error) {
        console.error("[ipc] failed to initialize runtime state:", error);
      }
    })();

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  return { state, ready };
}

export function useProfile(): {
  profile: AppProfile | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  save: (next: AppProfile) => Promise<void>;
  resetDefault: () => Promise<void>;
} {
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const loaded = await ipc.getProfile();
      if (seqRef.current === seq) {
        setProfile(loaded);
      }
    } catch (err) {
      if (seqRef.current === seq) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seqRef.current === seq) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (next: AppProfile) => {
    const seq = ++seqRef.current;
    const normalized = syncProfileLayouts(next);
    await ipc.saveProfile(normalized);
    if (seqRef.current === seq) {
      setProfile(normalized);
    }
  }, []);

  const resetDefault = useCallback(async () => {
    const seq = ++seqRef.current;
    const next = await ipc.resetDefaultProfile();
    const normalized = syncProfileLayouts(next);
    if (seqRef.current === seq) {
      setProfile(normalized);
    }
  }, []);

  return { profile, loading, error, reload, save, resetDefault };
}

export function useWatchdogAlert(autoClearMs = 4500): {
  alert: WatchdogAlert | null;
  dismiss: () => void;
} {
  const [alert, setAlert] = useState<WatchdogAlert | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let unlisten: UnlistenFn | undefined;

    void ipc
      .subscribe("watchdog_alert", (payload) => {
        if (!active) return;
        setAlert(payload);
        if (timer !== undefined) window.clearTimeout(timer);
        if (autoClearMs > 0) {
          timer = window.setTimeout(() => {
            if (active) setAlert(null);
          }, autoClearMs);
        }
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });

    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
      unlisten?.();
    };
  }, [autoClearMs]);

  const dismiss = useCallback(() => setAlert(null), []);

  return { alert, dismiss };
}

function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState<boolean>(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );

  useEffect(() => {
    const sync = () => {
      setVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("pagehide", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("pagehide", sync);
    };
  }, []);

  return visible;
}

/**
 * Enables backend 30Hz telemetry ONLY when `enabled === true` AND the window is actually visible
 * (hiding the main window to tray automatically suspends the stream, restoring re-enables it).
 */
export function useTelemetry(enabled: boolean): TelemetryFrame | null {
  const [frame, setFrame] = useState<TelemetryFrame | null>(null);
  const visible = useDocumentVisible();
  const shouldStream = enabled && visible;

  useEffect(() => {
    if (!shouldStream) {
      setFrame(null);
      void ipc.setTelemetryEnabled(false).catch(() => {});
      return;
    }

    let active = true;
    let unlisten: UnlistenFn | undefined;

    void (async () => {
      try {
        const detach = await ipc.subscribe("telemetry_frame", (next) => {
          if (active) setFrame(next);
        });
        if (!active) {
          detach();
          return;
        }
        unlisten = detach;
        await ipc.setTelemetryEnabled(true);
      } catch (error) {
        console.error("[ipc] failed to enable telemetry:", error);
      }
    })();

    return () => {
      active = false;
      unlisten?.();
      void ipc.setTelemetryEnabled(false).catch(() => {});
    };
  }, [shouldStream]);

  return frame;
}

/**
 * Subscribes to `coord_picked` EXACTLY ONCE for the component lifetime via callback ref,
 * avoiding re-subscription gaps that could drop one-shot coordinate pick events.
 */
export function useCoordPicked(onPick?: (result: CoordPickResult) => void): CoordPickResult | null {
  const [lastPick, setLastPick] = useState<CoordPickResult | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | undefined;

    void ipc
      .subscribe("coord_picked", (result) => {
        if (!active) return;
        setLastPick(result);
        onPickRef.current?.(result);
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  return lastPick;
}
