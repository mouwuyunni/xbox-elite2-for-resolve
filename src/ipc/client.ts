import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { mockBackend } from "./mock";
import type {
  AppProfile,
  CoordPickResult,
  IpcEventMap,
  IpcEventName,
  RuntimeState,
  TelemetryFrame,
  UnlistenFn,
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
};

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
    if (isMockMode()) return mockBackend.setTelemetryEnabled(enabled);
    return invoke<void>("set_telemetry_enabled", { enabled });
  },

  async restartAsAdmin(): Promise<void> {
    if (isMockMode()) return mockBackend.restartAsAdmin();
    return invoke<void>("restart_as_admin");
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

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await ipc.getProfile();
      setProfile(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const save = async (next: AppProfile) => {
    await ipc.saveProfile(next);
    setProfile(next);
  };

  const resetDefault = async () => {
    const next = await ipc.resetDefaultProfile();
    setProfile(next);
  };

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

  return {
    alert,
    dismiss: () => setAlert(null),
  };
}

export function useTelemetry(enabled: boolean): TelemetryFrame | null {
  const [frame, setFrame] = useState<TelemetryFrame | null>(null);

  useEffect(() => {
    if (!enabled) {
      setFrame(null);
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
  }, [enabled]);

  return frame;
}

export function useCoordPicked(onPick?: (result: CoordPickResult) => void): CoordPickResult | null {
  const [lastPick, setLastPick] = useState<CoordPickResult | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | undefined;

    void ipc
      .subscribe("coord_picked", (result) => {
        if (!active) return;
        setLastPick(result);
        onPick?.(result);
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [onPick]);

  return lastPick;
}
