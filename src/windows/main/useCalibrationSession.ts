import { useCallback, useEffect, useRef, useState } from "react";
import {
  ipc,
  isCalibratableSlot,
  useCoordPicked,
  type AnchorSlot,
  type AppProfile,
  type CoordPickResult,
  type RelativePoint,
  type RuntimeState,
} from "../../ipc";
import type { ToastTone } from "../../components/Toast";
import {
  applyPanelSwitchToPage,
  applyPickedCoordinate,
  clearSlotCoordinate,
  COORD_FIELD_META,
  encodePickTarget,
  formatSlotSensitivityScale,
  isMacroCoordPickActive,
  isMacroPickTarget,
  MACRO_PICK_DISPLAY_LABEL,
  normalizeSlotSensitivityEdit,
  updateSlotSensitivityScale,
  type CoordField,
  type PendingCoordPick,
} from "./calibrationUtils";

interface UseCalibrationSessionOptions {
  state: RuntimeState;
  profile: AppProfile | null;
  saveProfile: (
    next: AppProfile,
    successTitle?: string,
    successDetail?: string
  ) => Promise<boolean>;
  pushToast: (tone: ToastTone, title: string, detail?: string) => void;
}

/**
 * Self-contained calibration session coordinator.
 * Assigns a monotonic sessionId per run and tracks timer handles explicitly so ESC,
 * cancellation, or starting a new session can never race with an in-flight guided step.
 */
export function useCalibrationSession({
  state,
  profile,
  saveProfile,
  pushToast,
}: UseCalibrationSessionOptions) {
  const [pendingPick, setPendingPick] = useState<PendingCoordPick | null>(null);
  const [guidedQueueRemaining, setGuidedQueueRemaining] = useState(0);

  const profileRef = useRef<AppProfile | null>(profile);
  profileRef.current = profile;

  const sessionIdRef = useRef(0);
  const queueRef = useRef<Array<{ slot: AnchorSlot; field: CoordField }>>([]);
  const nextTimerRef = useRef<number | null>(null);
  const advancingRef = useRef(false);

  const clearScheduledAdvance = useCallback(() => {
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
  }, []);

  const resetSessionLocal = useCallback(() => {
    sessionIdRef.current += 1;
    clearScheduledAdvance();
    advancingRef.current = false;
    queueRef.current = [];
    setGuidedQueueRemaining(0);
    setPendingPick(null);
  }, [clearScheduledAdvance]);

  const startStep = useCallback(
    async (slot: AnchorSlot, field: CoordField, sessionId: number) => {
      if (sessionIdRef.current !== sessionId) return;
      const targetId = encodePickTarget(slot.id, field);
      const fieldMeta = COORD_FIELD_META[field];
      const displayLabel = `${slot.label} · ${fieldMeta.short}`;

      try {
        await ipc.startCoordPick(targetId, displayLabel);
        if (sessionIdRef.current !== sessionId) {
          // Session was cancelled or superseded while startCoordPick was awaiting.
          void ipc.cancelCoordPick().catch(() => {});
          return;
        }
        setPendingPick({
          targetId,
          slotId: slot.id,
          slotLabel: slot.label,
          field,
          displayLabel,
        });
      } catch (err) {
        if (sessionIdRef.current !== sessionId) return;
        const message = err instanceof Error ? err.message : String(err);
        resetSessionLocal();
        pushToast("error", "进入标定模式失败", message);
      } finally {
        if (sessionIdRef.current === sessionId) {
          advancingRef.current = false;
        }
      }
    },
    [pushToast, resetSessionLocal]
  );

  const startSinglePick = useCallback(
    (slot: AnchorSlot, field: CoordField) => {
      if (!isCalibratableSlot(slot)) return;
      clearScheduledAdvance();
      const sessionId = ++sessionIdRef.current;
      advancingRef.current = true;
      queueRef.current = [];
      setGuidedQueueRemaining(0);
      void startStep(slot, field, sessionId);
    },
    [clearScheduledAdvance, startStep]
  );

  const startGuidedPage = useCallback(
    (pageId: string) => {
      const current = profileRef.current;
      const page = current?.pages.find((item) => item.id === pageId);
      if (!page || page.slots.length === 0) return;

      const calibratable = page.slots.filter(isCalibratableSlot);
      if (calibratable.length === 0) {
        pushToast("info", "本页均为免标定连发槽位", "变频连发轴无需拾取屏幕坐标");
        return;
      }

      clearScheduledAdvance();
      const sessionId = ++sessionIdRef.current;
      const uncalibrated = calibratable.filter((slot) => slot.calibrated === false);
      const targets = uncalibrated.length > 0 ? uncalibrated : calibratable;
      const [first, ...rest] = targets;

      advancingRef.current = true;
      queueRef.current = rest.map((slot) => ({ slot, field: "pos" }));
      setGuidedQueueRemaining(rest.length);
      void startStep(first, "pos", sessionId);

      pushToast(
        "info",
        `已开启「${page.name}」连续标定`,
        `共 ${targets.length} 个主锚点，请依次在 Resolve 中点击`
      );
    },
    [clearScheduledAdvance, startStep, pushToast]
  );

  const cancelPick = useCallback(
    async (options?: { silent?: boolean; reason?: string }) => {
      resetSessionLocal();
      try {
        await ipc.cancelCoordPick();
        if (!options?.silent) {
          pushToast("info", options?.reason ?? "已取消坐标拾取");
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pushToast("error", "取消拾取失败", message);
      }
    },
    [pushToast, resetSessionLocal]
  );

  const handleCoordPicked = useCallback(
    (result: CoordPickResult) => {
      if (isMacroPickTarget(result.targetId)) {
        return;
      }
      const activeSession = sessionIdRef.current;
      const current = profileRef.current;
      if (!current) return;

      const applied = applyPickedCoordinate(current, result);
      if (!applied) {
        pushToast("warn", "收到无效或未知标定目标", result.targetId);
        return;
      }

      const fieldLabel = COORD_FIELD_META[applied.field].label;
      const coordText = `(${(result.relX * 100).toFixed(1)}%, ${(result.relY * 100).toFixed(1)}%) · ${result.clientWidth}×${result.clientHeight}`;

      if (queueRef.current.length > 0) {
        advancingRef.current = true;
      }

      void saveProfile(
        applied.nextProfile,
        `已保存 ${applied.slotLabel} · ${fieldLabel}`,
        coordText
      ).then((ok) => {
        if (sessionIdRef.current !== activeSession) return;
        if (!ok) {
          resetSessionLocal();
          return;
        }
        const nextItem = queueRef.current.shift();
        setGuidedQueueRemaining(queueRef.current.length);
        if (nextItem) {
          clearScheduledAdvance();
          nextTimerRef.current = window.setTimeout(() => {
            nextTimerRef.current = null;
            if (sessionIdRef.current !== activeSession) return;
            void startStep(nextItem.slot, nextItem.field, activeSession);
          }, 180);
        } else {
          advancingRef.current = false;
          setPendingPick(null);
        }
      });
    },
    [clearScheduledAdvance, pushToast, resetSessionLocal, saveProfile, startStep]
  );

  useCoordPicked(handleCoordPicked);

  // Sync if backend exits calibrating externally (e.g. ESC while Resolve is focused)
  useEffect(() => {
    if (state.mode !== "calibrating" && !advancingRef.current) {
      resetSessionLocal();
    }
  }, [state.mode, resetSessionLocal]);

  // Allow ESC while main window is focused to cancel calibration cleanly
  // (Skip macro_pick:: sessions across both real Tauri and Mock so BindingEditModal handles ESC exclusively without closing.)
  useEffect(() => {
    if (state.mode !== "calibrating") return;
    if (
      pendingPick === null &&
      (isMacroCoordPickActive() ||
        isMacroPickTarget(state.activeSlotId) ||
        state.activeSlotLabel === MACRO_PICK_DISPLAY_LABEL)
    ) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isMacroCoordPickActive()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        void cancelPick();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    state.mode,
    state.activeSlotId,
    state.activeSlotLabel,
    pendingPick,
    cancelPick,
  ]);

  // Clean up any pending advance timer on unmount
  useEffect(() => () => clearScheduledAdvance(), [clearScheduledAdvance]);

  const clearCoord = useCallback(
    (slot: AnchorSlot, field: CoordField) => {
      const current = profileRef.current;
      if (!current) return;
      const next = clearSlotCoordinate(current, slot.id, field);
      void saveProfile(
        next,
        `已清除 ${slot.label} · ${COORD_FIELD_META[field].label}`
      );
    },
    [saveProfile]
  );

  const applyPanelSwitch = useCallback(
    (pageId: string, point: RelativePoint) => {
      const current = profileRef.current;
      if (!current) return;
      const applied = applyPanelSwitchToPage(current, pageId, point);
      if (!applied) return;
      void saveProfile(
        applied.nextProfile,
        `已同步「${applied.pageName}」全部切页坐标`,
        `覆盖本页 ${applied.count} 个槽位`
      );
    },
    [saveProfile]
  );

  const changeSlotScale = useCallback(
    (slot: AnchorSlot, scale: number | undefined) => {
      const current = profileRef.current;
      if (!current) return;
      const normalized = normalizeSlotSensitivityEdit(scale);
      const next = updateSlotSensitivityScale(current, slot.id, normalized);
      const display =
        normalized === undefined
          ? "1.0× (默认)"
          : formatSlotSensitivityScale(normalized);
      void saveProfile(next, `${slot.label} 灵敏度已调整为 ${display}`);
    },
    [saveProfile]
  );

  return {
    pendingPick,
    guidedQueueRemaining,
    startSinglePick,
    startGuidedPage,
    cancelPick,
    clearCoord,
    applyPanelSwitch,
    changeSlotScale,
  };
}
