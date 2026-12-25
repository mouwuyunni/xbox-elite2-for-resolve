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
  PANEL_SWITCH_ACTIVE_HINT,
  reorderAnchorSlot,
  updateSlotSensitivityScale,
  type CoordField,
  type PendingCoordPick,
} from "./calibrationUtils";

export interface GuidedPickItem {
  slot: AnchorSlot;
  field: CoordField;
}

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

const EXTERNAL_EXIT_GRACE_MS = 120;

function resolveLatestSlot(
  profile: AppProfile | null,
  fallback: AnchorSlot
): AnchorSlot {
  if (!profile) return fallback;
  for (const page of profile.pages) {
    const found = page.slots.find((item) => item.id === fallback.id);
    if (found) return found;
  }
  return fallback;
}

/**
 * Self-contained calibration session coordinator.
 * Assigns a monotonic sessionId and unique per-pick token in `targetId` so stale,
 * cancelled, paused, or superseded `coord_picked` events can never write to old targets.
 */
export function useCalibrationSession({
  state,
  profile,
  saveProfile,
  pushToast,
}: UseCalibrationSessionOptions) {
  const [pendingPick, setPendingPick] = useState<PendingCoordPick | null>(null);
  const [guidedQueueRemaining, setGuidedQueueRemaining] = useState(0);
  const [isGuidedSession, setIsGuidedSession] = useState(false);
  const [isGuidedPaused, setIsGuidedPaused] = useState(false);
  const [guidedTotal, setGuidedTotal] = useState(0);
  const [guidedCompleted, setGuidedCompleted] = useState(0);
  const [nextGuidedItem, setNextGuidedItem] = useState<GuidedPickItem | null>(
    null
  );

  const profileRef = useRef<AppProfile | null>(profile);
  profileRef.current = profile;

  const sessionIdRef = useRef(0);
  const pickTokenSeqRef = useRef(0);
  const activePickTargetRef = useRef<string | null>(null);
  const activePickSessionRef = useRef<number | null>(null);
  const currentItemRef = useRef<GuidedPickItem | null>(null);
  const queueRef = useRef<GuidedPickItem[]>([]);
  const nextTimerRef = useRef<number | null>(null);
  const externalExitTimerRef = useRef<number | null>(null);
  const advancingRef = useRef(false);
  const sawCalibratingRef = useRef(false);
  const isGuidedSessionRef = useRef(false);
  const isGuidedPausedRef = useRef(false);

  const clearScheduledAdvance = useCallback(() => {
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
  }, []);

  const clearExternalExitTimer = useCallback(() => {
    if (externalExitTimerRef.current !== null) {
      window.clearTimeout(externalExitTimerRef.current);
      externalExitTimerRef.current = null;
    }
  }, []);

  const resetSessionLocal = useCallback(() => {
    sessionIdRef.current += 1;
    clearScheduledAdvance();
    clearExternalExitTimer();
    activePickTargetRef.current = null;
    activePickSessionRef.current = null;
    currentItemRef.current = null;
    advancingRef.current = false;
    sawCalibratingRef.current = false;
    isGuidedSessionRef.current = false;
    isGuidedPausedRef.current = false;
    queueRef.current = [];
    setGuidedQueueRemaining(0);
    setIsGuidedSession(false);
    setIsGuidedPaused(false);
    setGuidedTotal(0);
    setGuidedCompleted(0);
    setNextGuidedItem(null);
    setPendingPick(null);
  }, [clearScheduledAdvance, clearExternalExitTimer]);

  const startStep = useCallback(
    async (slot: AnchorSlot, field: CoordField, sessionId: number) => {
      if (sessionIdRef.current !== sessionId) return;
      const latestSlot = resolveLatestSlot(profileRef.current, slot);
      const pickToken = `${sessionId}_${++pickTokenSeqRef.current}`;
      const targetId = encodePickTarget(latestSlot.id, field, pickToken);
      const fieldMeta = COORD_FIELD_META[field];
      const displayLabel = `${latestSlot.label} · ${fieldMeta.short}`;

      clearExternalExitTimer();
      activePickTargetRef.current = targetId;
      activePickSessionRef.current = sessionId;
      currentItemRef.current = { slot: latestSlot, field };
      sawCalibratingRef.current = false;

      try {
        await ipc.startCoordPick(targetId, displayLabel);
        if (sessionIdRef.current !== sessionId) {
          // Session was cancelled, paused, or superseded while startCoordPick was awaiting.
          if (activePickTargetRef.current === targetId) {
            activePickTargetRef.current = null;
            activePickSessionRef.current = null;
          }
          // Only cancel backend calibration if no newer pick session has taken over.
          if (
            activePickSessionRef.current === null &&
            currentItemRef.current === null
          ) {
            void ipc.cancelCoordPick().catch(() => {});
          }
          return;
        }
        setPendingPick({
          targetId,
          slotId: latestSlot.id,
          slotLabel: latestSlot.label,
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
    [clearExternalExitTimer, pushToast, resetSessionLocal]
  );

  const startSinglePick = useCallback(
    (slot: AnchorSlot, field: CoordField) => {
      if (!isCalibratableSlot(slot)) return;
      resetSessionLocal();
      const sessionId = ++sessionIdRef.current;
      advancingRef.current = true;
      void startStep(slot, field, sessionId);
      if (field === "panelSwitchPos") {
        pushToast("info", "拾取切页图标（激活态采样）", PANEL_SWITCH_ACTIVE_HINT);
      }
    },
    [pushToast, resetSessionLocal, startStep]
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

      resetSessionLocal();
      const sessionId = ++sessionIdRef.current;
      const uncalibrated = calibratable.filter((slot) => slot.calibrated === false);
      const targets = uncalibrated.length > 0 ? uncalibrated : calibratable;
      const [first, ...rest] = targets;

      advancingRef.current = true;
      isGuidedSessionRef.current = true;
      isGuidedPausedRef.current = false;
      queueRef.current = rest.map((slot) => ({ slot, field: "pos" }));
      setIsGuidedSession(true);
      setIsGuidedPaused(false);
      setGuidedTotal(targets.length);
      setGuidedCompleted(0);
      setGuidedQueueRemaining(rest.length);
      setNextGuidedItem(null);
      void startStep(first, "pos", sessionId);

      pushToast(
        "info",
        `已开启「${page.name}」连续标定`,
        `共 ${targets.length} 个主锚点，如需翻页可随时点击「暂停拾取」`
      );
    },
    [pushToast, resetSessionLocal, startStep]
  );

  const pauseGuided = useCallback(async () => {
    if (!isGuidedSessionRef.current || isGuidedPausedRef.current) return;
    sessionIdRef.current += 1;
    clearScheduledAdvance();
    clearExternalExitTimer();
    activePickTargetRef.current = null;
    activePickSessionRef.current = null;
    advancingRef.current = false;
    sawCalibratingRef.current = false;

    if (currentItemRef.current) {
      queueRef.current.unshift(currentItemRef.current);
      currentItemRef.current = null;
    }

    isGuidedPausedRef.current = true;
    setIsGuidedPaused(true);
    setPendingPick(null);
    setGuidedQueueRemaining(queueRef.current.length);
    setNextGuidedItem(queueRef.current[0] ?? null);

    try {
      await ipc.cancelCoordPick();
    } catch {
      // Ignore if backend already left calibrating
    }
    pushToast(
      "info",
      "已暂停连续标定（可自由翻页）",
      "在 DaVinci Resolve 翻页或切换面板后，点击「继续拾取」恢复"
    );
  }, [clearExternalExitTimer, clearScheduledAdvance, pushToast]);

  const resumeGuided = useCallback(() => {
    if (!isGuidedSessionRef.current || !isGuidedPausedRef.current) return;
    const nextItem = queueRef.current.shift();
    if (!nextItem) {
      resetSessionLocal();
      return;
    }
    const refreshed: GuidedPickItem = {
      slot: resolveLatestSlot(profileRef.current, nextItem.slot),
      field: nextItem.field,
    };

    const sessionId = ++sessionIdRef.current;
    isGuidedPausedRef.current = false;
    advancingRef.current = true;
    setIsGuidedPaused(false);
    setGuidedQueueRemaining(queueRef.current.length);
    setNextGuidedItem(null);
    void startStep(refreshed.slot, refreshed.field, sessionId);
  }, [resetSessionLocal, startStep]);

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

      // Strict session + targetId ownership verification:
      // Reject any late/stale event after cancel, pause, or starting a new pick.
      const expectedTargetId = activePickTargetRef.current;
      const activeSession = sessionIdRef.current;
      if (
        !expectedTargetId ||
        result.targetId !== expectedTargetId ||
        activePickSessionRef.current !== activeSession
      ) {
        return;
      }

      // Consume this pick immediately so duplicate deliveries cannot apply twice.
      clearExternalExitTimer();
      activePickTargetRef.current = null;
      activePickSessionRef.current = null;
      currentItemRef.current = null;

      const current = profileRef.current;
      if (!current) {
        resetSessionLocal();
        return;
      }

      const applied = applyPickedCoordinate(current, result);
      if (!applied) {
        resetSessionLocal();
        pushToast("warn", "收到无效或未知标定目标", result.targetId);
        return;
      }

      const fieldLabel = COORD_FIELD_META[applied.field].label;
      const coordText = `(${(result.relX * 100).toFixed(1)}%, ${(result.relY * 100).toFixed(1)}%) · ${result.clientWidth}×${result.clientHeight}`;

      const wasGuided = isGuidedSessionRef.current;
      if (wasGuided) {
        setGuidedCompleted((prev) => prev + 1);
      }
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
        if (queueRef.current.length > 0) {
          setGuidedQueueRemaining(queueRef.current.length);
          clearScheduledAdvance();
          nextTimerRef.current = window.setTimeout(() => {
            nextTimerRef.current = null;
            if (
              sessionIdRef.current !== activeSession ||
              isGuidedPausedRef.current
            ) {
              return;
            }
            const nextItem = queueRef.current.shift();
            setGuidedQueueRemaining(queueRef.current.length);
            if (!nextItem) {
              advancingRef.current = false;
              sawCalibratingRef.current = false;
              isGuidedSessionRef.current = false;
              isGuidedPausedRef.current = false;
              setIsGuidedSession(false);
              setIsGuidedPaused(false);
              setGuidedTotal(0);
              setGuidedCompleted(0);
              setNextGuidedItem(null);
              setPendingPick(null);
              return;
            }
            void startStep(nextItem.slot, nextItem.field, activeSession);
          }, 180);
        } else {
          setGuidedQueueRemaining(0);
          advancingRef.current = false;
          sawCalibratingRef.current = false;
          isGuidedSessionRef.current = false;
          isGuidedPausedRef.current = false;
          setIsGuidedSession(false);
          setIsGuidedPaused(false);
          setGuidedTotal(0);
          setGuidedCompleted(0);
          setNextGuidedItem(null);
          setPendingPick(null);
        }
      });
    },
    [
      clearExternalExitTimer,
      clearScheduledAdvance,
      pushToast,
      resetSessionLocal,
      saveProfile,
      startStep,
    ]
  );

  useCoordPicked(handleCoordPicked);

  // Sync if backend exits calibrating externally (e.g. ESC while Resolve is focused).
  // Uses a brief grace window so a legitimate `coord_picked` queued right behind `state_changed`
  // is never dropped, while explicit cancel/pause always invalidates synchronously.
  useEffect(() => {
    if (state.mode === "calibrating") {
      if (activePickTargetRef.current !== null) {
        sawCalibratingRef.current = true;
      }
      clearExternalExitTimer();
      return;
    }

    if (
      sawCalibratingRef.current &&
      !advancingRef.current &&
      !isGuidedPausedRef.current &&
      activePickTargetRef.current !== null
    ) {
      const sessionAtExit = sessionIdRef.current;
      clearExternalExitTimer();
      externalExitTimerRef.current = window.setTimeout(() => {
        externalExitTimerRef.current = null;
        if (
          sessionIdRef.current === sessionAtExit &&
          !advancingRef.current &&
          !isGuidedPausedRef.current &&
          activePickTargetRef.current !== null
        ) {
          resetSessionLocal();
        }
      }, EXTERNAL_EXIT_GRACE_MS);
    }
  }, [state.mode, clearExternalExitTimer, resetSessionLocal]);

  // Allow ESC while main window is focused to cancel calibration cleanly
  // (Skip macro_pick:: sessions across both real Tauri and Mock so BindingEditModal handles ESC exclusively without closing.)
  useEffect(() => {
    if (state.mode !== "calibrating" && !isGuidedPaused) return;
    if (
      pendingPick === null &&
      !isGuidedPaused &&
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
    isGuidedPaused,
    cancelPick,
  ]);

  // Clean up any pending timers on unmount
  useEffect(
    () => () => {
      clearScheduledAdvance();
      clearExternalExitTimer();
    },
    [clearScheduledAdvance, clearExternalExitTimer]
  );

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
    async (slot: AnchorSlot, scale: number | undefined): Promise<boolean> => {
      const current = profileRef.current;
      if (!current) return false;
      const normalized = normalizeSlotSensitivityEdit(scale);
      const next = updateSlotSensitivityScale(current, slot.id, normalized);
      const display =
        normalized === undefined
          ? "1.0× (默认)"
          : formatSlotSensitivityScale(normalized);
      return saveProfile(next, `${slot.label} 灵敏度已调整为 ${display}`);
    },
    [saveProfile]
  );

  const reorderSlot = useCallback(
    (pageId: string, fromIndex: number, toIndex: number) => {
      const current = profileRef.current;
      if (!current) return;
      const reordered = reorderAnchorSlot(current, pageId, fromIndex, toIndex);
      if (!reordered) return;
      void saveProfile(
        reordered.nextProfile,
        `已调整「${reordered.pageName}」槽位顺序`,
        `已移动「${reordered.movedLabel}」`
      );
    },
    [saveProfile]
  );

  return {
    pendingPick,
    guidedQueueRemaining,
    isGuidedSession,
    isGuidedPaused,
    guidedTotal,
    guidedCompleted,
    nextGuidedItem,
    startSinglePick,
    startGuidedPage,
    pauseGuided,
    resumeGuided,
    cancelPick,
    clearCoord,
    applyPanelSwitch,
    changeSlotScale,
    reorderSlot,
  };
}
