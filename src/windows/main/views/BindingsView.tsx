import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  cloneProfile,
  useTelemetry,
  validateAppProfile,
  type AppProfile,
  type RuntimeMode,
  type TriggerConfig,
} from "../../../ipc";
import {
  BENTO_CARD_VARIANTS,
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
} from "../../../styles";
import {
  IconCheck,
  IconGamepad,
  IconList,
  IconRotateCcw,
  IconSearch,
} from "../../../components/Icons";
import {
  collectHoldLayers,
  createDefaultTrigger,
  deleteLayerBinding,
  getUsedLayerIdsAcrossScopes,
  mergeExternalLayoutIntoDraft,
  PADDLE_HINTS,
  setLayerBinding,
  summarizeSteps,
  summarizeTrigger,
  XINPUT_BUTTON_CATALOG,
  type LayerScope,
} from "./bindings/bindingUtils";
import { collectCalibratedSlotCoordPresets } from "../calibrationUtils";
import { BindingEditModal } from "./bindings/BindingEditModal";
import { ControllerDiagramPanel } from "./bindings/ControllerDiagramPanel";
import {
  findHeldLayerCandidate,
  normalizePressedButtons,
  type LayerTab,
} from "./bindings/controllerDiagramUtils";
import { SlotManagerSection } from "./bindings/SlotManagerSection";

const VIEW_MODE_STORAGE_KEY = "xd-resolve.bindings-view-mode.v1";

type BindingsViewMode = "diagram" | "list";

function loadInitialViewMode(): BindingsViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === "list" || raw === "diagram") return raw;
  } catch {
    // Ignore storage read errors
  }
  return "diagram";
}

export interface ViewDirtyReport {
  dirty: boolean;
  canSave: boolean;
  save: () => Promise<boolean>;
}

interface BindingsViewProps {
  profile: AppProfile | null;
  runtimeMode?: RuntimeMode;
  controllerConnected?: boolean;
  saving: boolean;
  onSaveProfile: (next: AppProfile, successTitle?: string) => Promise<boolean>;
  onDirtyStateChange?: (report: ViewDirtyReport) => void;
}

type EditorSection = "bindings" | "slots";

interface ModalState {
  mode: "create" | "edit";
  scope: LayerScope;
  scopeLabel: string;
  allowHoldLayer: boolean;
  buttonKey: string;
  trigger: TriggerConfig;
}

function stripLayoutCoordsForCompare(profile: AppProfile): unknown {
  return {
    ...profile,
    activeLayoutId: "",
    layouts: undefined,
    pages: profile.pages.map((p) => ({
      ...p,
      slots: p.slots.map((s) => ({
        id: s.id,
        label: s.label,
        kind: s.kind,
        button: s.button,
        sensitivityScale: s.sensitivityScale,
        repeatConfig: s.repeatConfig,
      })),
    })),
  };
}

export function BindingsView({
  profile,
  runtimeMode = "idle",
  controllerConnected = false,
  saving,
  onSaveProfile,
  onDirtyStateChange,
}: BindingsViewProps) {
  const [section, setSection] = useState<EditorSection>("bindings");
  const [viewMode, setViewMode] = useState<BindingsViewMode>(loadInitialViewMode);
  const [activeLayer, setActiveLayer] = useState<LayerTab>("base");
  const [followHoldLayer, setFollowHoldLayer] = useState(true);
  const [liveFollowedLayerId, setLiveFollowedLayerId] = useState<string | null>(
    null
  );
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<AppProfile | null>(() =>
    profile ? cloneProfile(profile) : null
  );
  const [modal, setModal] = useState<ModalState | null>(null);
  const prevProfileRef = useRef<AppProfile | null>(profile);
  const isDirtyRef = useRef(false);

  // Only stream 30Hz telemetry while the Bindings section is active in Diagram mode.
  const telemetryActive = section === "bindings" && viewMode === "diagram";
  const telemetry = useTelemetry(telemetryActive);

  const handleSelectViewMode = useCallback((next: BindingsViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    const prevProfile = prevProfileRef.current;
    prevProfileRef.current = profile;
    if (!profile) {
      setDraft(null);
      return;
    }
    setDraft((currentDraft) => {
      if (!currentDraft || !isDirtyRef.current || !prevProfile) {
        return cloneProfile(profile);
      }
      const onlyLayoutChanged =
        JSON.stringify(stripLayoutCoordsForCompare(prevProfile)) ===
        JSON.stringify(stripLayoutCoordsForCompare(profile));
      if (onlyLayoutChanged) {
        return mergeExternalLayoutIntoDraft(currentDraft, profile);
      }
      return cloneProfile(profile);
    });
  }, [profile]);

  const holdLayers = useMemo(() => collectHoldLayers(draft), [draft]);
  const slotCoordPresets = useMemo(
    () => collectCalibratedSlotCoordPresets(draft),
    [draft]
  );

  // If the selected hold_layer tab was deleted, fall back to base layer
  useEffect(() => {
    if (!activeLayer.startsWith("layer:")) return;
    const id = activeLayer.slice("layer:".length);
    if (!holdLayers.some((item) => item.layer.layerId === id)) {
      setActiveLayer("base");
    }
  }, [activeLayer, holdLayers]);

  // Live physical hold-layer auto-following (unified with the single layer bar)
  const pressedButtons = useMemo(
    () => normalizePressedButtons(telemetry),
    [telemetry]
  );
  const heldCandidate = useMemo(
    () =>
      telemetryActive && followHoldLayer
        ? findHeldLayerCandidate(pressedButtons, holdLayers, draft)
        : null,
    [telemetryActive, followHoldLayer, pressedButtons, holdLayers, draft]
  );
  const heldCandidateId = heldCandidate?.layerId ?? null;
  const heldCandidateDelay = heldCandidate?.viaTapHold ? heldCandidate.holdMs : 0;

  useEffect(() => {
    if (!heldCandidateId) {
      setLiveFollowedLayerId(null);
      return;
    }
    if (heldCandidateDelay <= 0) {
      setLiveFollowedLayerId(heldCandidateId);
      return;
    }
    const timer = window.setTimeout(() => {
      setLiveFollowedLayerId(heldCandidateId);
    }, heldCandidateDelay);
    return () => window.clearTimeout(timer);
  }, [heldCandidateId, heldCandidateDelay]);

  const effectiveLayer: LayerTab = useMemo(() => {
    if (telemetryActive && followHoldLayer && liveFollowedLayerId) {
      const exists = holdLayers.some(
        (h) => h.layer.layerId === liveFollowedLayerId
      );
      if (exists) return `layer:${liveFollowedLayerId}` as LayerTab;
    }
    return activeLayer;
  }, [telemetryActive, followHoldLayer, liveFollowedLayerId, holdLayers, activeLayer]);

  const isAutoFollowing =
    telemetryActive &&
    followHoldLayer &&
    liveFollowedLayerId !== null &&
    effectiveLayer === `layer:${liveFollowedLayerId}`;

  const handleManualLayerClick = useCallback(
    (tab: LayerTab) => {
      setActiveLayer(tab);
      if (isAutoFollowing && tab !== effectiveLayer) {
        setFollowHoldLayer(false);
      }
    },
    [isAutoFollowing, effectiveLayer]
  );

  const isDirty = useMemo(() => {
    if (!profile || !draft) return false;
    return JSON.stringify(profile) !== JSON.stringify(draft);
  }, [profile, draft]);
  isDirtyRef.current = isDirty;

  const validationError = useMemo(() => {
    if (!draft || !isDirty) return null;
    return validateAppProfile(draft);
  }, [draft, isDirty]);

  const activeHoldLayer = useMemo(() => {
    if (!effectiveLayer.startsWith("layer:")) return null;
    const id = effectiveLayer.slice("layer:".length);
    return holdLayers.find((item) => item.layer.layerId === id) ?? null;
  }, [effectiveLayer, holdLayers]);

  const rawEntries: Array<{
    keyName: string;
    trigger: TriggerConfig;
    cursorOnly: boolean;
  }> = useMemo(() => {
    if (!draft) return [];
    if (effectiveLayer === "base") {
      return Object.entries(draft.bindings).map(([keyName, trigger]) => ({
        keyName,
        trigger,
        cursorOnly: false,
      }));
    }
    if (effectiveLayer === "cursor") {
      return Object.entries(draft.cursorOverrides ?? {}).map(
        ([keyName, trigger]) => ({
          keyName,
          trigger,
          cursorOnly: true,
        })
      );
    }
    if (!activeHoldLayer) return [];
    const baseList = Object.entries(activeHoldLayer.layer.overrides).map(
      ([keyName, trigger]) => ({ keyName, trigger, cursorOnly: false })
    );
    const cursorList = Object.entries(
      activeHoldLayer.layer.cursorOverrides ?? {}
    ).map(([keyName, trigger]) => ({ keyName, trigger, cursorOnly: true }));
    return [...baseList, ...cursorList];
  }, [draft, effectiveLayer, activeHoldLayer]);

  const filteredEntries = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return rawEntries;
    return rawEntries.filter((entry) => {
      const info = summarizeTrigger(entry.trigger);
      const paddle = PADDLE_HINTS[entry.keyName] ?? "";
      return (
        entry.keyName.toLowerCase().includes(trimmed) ||
        info.summary.toLowerCase().includes(trimmed) ||
        info.badge.toLowerCase().includes(trimmed) ||
        paddle.toLowerCase().includes(trimmed)
      );
    });
  }, [rawEntries, query]);

  const openCreateModal = (cursorOnly = false) => {
    if (!draft) return;
    let scope: LayerScope;
    let scopeLabel: string;
    let existingKeys: Set<string>;

    if (effectiveLayer === "base") {
      scope = { kind: "base" };
      scopeLabel = "默认层";
      existingKeys = new Set(Object.keys(draft.bindings));
    } else if (effectiveLayer === "cursor") {
      scope = { kind: "cursor" };
      scopeLabel = "虚拟光标覆写";
      existingKeys = new Set(Object.keys(draft.cursorOverrides ?? {}));
    } else if (activeHoldLayer) {
      scope = {
        kind: "hold_layer",
        layerId: activeHoldLayer.layer.layerId,
        cursorOnly,
      };
      scopeLabel = cursorOnly
        ? `${activeHoldLayer.layer.layerLabel} · 光标模式`
        : activeHoldLayer.layer.layerLabel;
      existingKeys = new Set(
        Object.keys(
          cursorOnly
            ? activeHoldLayer.layer.cursorOverrides ?? {}
            : activeHoldLayer.layer.overrides
        )
      );
    } else {
      return;
    }

    const available = XINPUT_BUTTON_CATALOG.map((b) => b.id).filter(
      (id) => !existingKeys.has(id)
    );
    if (available.length === 0) return;

    setModal({
      mode: "create",
      scope,
      scopeLabel,
      allowHoldLayer: effectiveLayer === "base" || effectiveLayer === "cursor",
      buttonKey: available[0],
      trigger: createDefaultTrigger("instant"),
    });
  };

  const openEditModal = (entry: {
    keyName: string;
    trigger: TriggerConfig;
    cursorOnly: boolean;
  }) => {
    if (!draft) return;
    let scope: LayerScope;
    let scopeLabel: string;
    if (effectiveLayer === "base") {
      scope = { kind: "base" };
      scopeLabel = "默认层";
    } else if (effectiveLayer === "cursor") {
      scope = { kind: "cursor" };
      scopeLabel = "虚拟光标覆写";
    } else if (activeHoldLayer) {
      scope = {
        kind: "hold_layer",
        layerId: activeHoldLayer.layer.layerId,
        cursorOnly: entry.cursorOnly,
      };
      scopeLabel = entry.cursorOnly
        ? `${activeHoldLayer.layer.layerLabel} · 光标模式`
        : activeHoldLayer.layer.layerLabel;
    } else {
      return;
    }

    setModal({
      mode: "edit",
      scope,
      scopeLabel,
      allowHoldLayer: effectiveLayer === "base" || effectiveLayer === "cursor",
      buttonKey: entry.keyName,
      trigger: entry.trigger,
    });
  };

  const handleDiagramEditKey = useCallback(
    (
      rawKey: string,
      targetLayer: LayerTab,
      options?: { cursorOnly?: boolean }
    ) => {
      if (!draft) return;
      const buttonKey = rawKey.trim().toUpperCase();
      if (!buttonKey) return;

      if (targetLayer !== activeLayer) {
        setActiveLayer(targetLayer);
      }

      if (targetLayer === "base") {
        const existing = draft.bindings[buttonKey];
        setModal({
          mode: existing ? "edit" : "create",
          scope: { kind: "base" },
          scopeLabel: "默认层",
          allowHoldLayer: true,
          buttonKey,
          trigger: existing ?? createDefaultTrigger("instant"),
        });
        return;
      }

      if (targetLayer === "cursor") {
        const existing = draft.cursorOverrides?.[buttonKey];
        setModal({
          mode: existing ? "edit" : "create",
          scope: { kind: "cursor" },
          scopeLabel: "虚拟光标覆写",
          allowHoldLayer: true,
          buttonKey,
          trigger: existing ?? createDefaultTrigger("instant"),
        });
        return;
      }

      const layerId = targetLayer.slice("layer:".length);
      const matched = holdLayers.find((item) => item.layer.layerId === layerId);
      if (!matched) return;

      const cursorOnly = Boolean(options?.cursorOnly);
      if (cursorOnly) {
        const existingCursor = matched.layer.cursorOverrides?.[buttonKey];
        setModal({
          mode: existingCursor ? "edit" : "create",
          scope: { kind: "hold_layer", layerId, cursorOnly: true },
          scopeLabel: `${matched.layer.layerLabel} · 光标模式`,
          allowHoldLayer: false,
          buttonKey,
          trigger: existingCursor ?? createDefaultTrigger("instant"),
        });
        return;
      }

      const existing = matched.layer.overrides[buttonKey];
      const isNoopLock =
        existing?.type === "instant" && existing.action.length === 0;
      if ((!existing || isNoopLock) && matched.hostKey.toUpperCase() === buttonKey) {
        const hostTrigger = matched.inCursorOnly
          ? draft.cursorOverrides?.[matched.hostKey]
          : draft.bindings[matched.hostKey];
        if (hostTrigger) {
          setModal({
            mode: "edit",
            scope: { kind: matched.inCursorOnly ? "cursor" : "base" },
            scopeLabel: matched.inCursorOnly
              ? "虚拟光标覆写（修饰层定义）"
              : "默认层（修饰层定义）",
            allowHoldLayer: true,
            buttonKey: matched.hostKey,
            trigger: hostTrigger,
          });
          return;
        }
      }
      setModal({
        mode: existing ? "edit" : "create",
        scope: { kind: "hold_layer", layerId, cursorOnly: false },
        scopeLabel: matched.layer.layerLabel,
        allowHoldLayer: false,
        buttonKey,
        trigger: existing ?? createDefaultTrigger("instant"),
      });
    },
    [draft, activeLayer, holdLayers]
  );

  const modalUsedLayerIds = useMemo(() => {
    if (!draft || !modal) return new Set<string>();
    if (modal.scope.kind === "base" || modal.scope.kind === "cursor") {
      return getUsedLayerIdsAcrossScopes(
        draft,
        modal.mode === "edit" ? modal.buttonKey : undefined
      );
    }
    return new Set<string>();
  }, [draft, modal]);

  const modalAvailableButtons = useMemo(() => {
    if (!draft || !modal) return [];
    if (modal.mode === "edit") return [modal.buttonKey];
    const scope = modal.scope;
    let used: Set<string>;
    if (scope.kind === "base") {
      used = new Set(Object.keys(draft.bindings));
    } else if (scope.kind === "cursor") {
      used = new Set(Object.keys(draft.cursorOverrides ?? {}));
    } else {
      const layer = holdLayers.find(
        (h) => h.layer.layerId === scope.layerId
      )?.layer;
      used = new Set(
        Object.keys(
          scope.cursorOnly
            ? layer?.cursorOverrides ?? {}
            : layer?.overrides ?? {}
        )
      );
    }
    return XINPUT_BUTTON_CATALOG.map((b) => b.id).filter((id) => !used.has(id));
  }, [draft, modal, holdLayers]);

  const canAddInCurrentLayer = useMemo(() => {
    if (!draft) return false;
    if (effectiveLayer === "base") {
      return Object.keys(draft.bindings).length < XINPUT_BUTTON_CATALOG.length;
    }
    if (effectiveLayer === "cursor") {
      return (
        Object.keys(draft.cursorOverrides ?? {}).length <
        XINPUT_BUTTON_CATALOG.length
      );
    }
    if (!activeHoldLayer) return false;
    return (
      Object.keys(activeHoldLayer.layer.overrides).length <
      XINPUT_BUTTON_CATALOG.length
    );
  }, [draft, effectiveLayer, activeHoldLayer]);

  const canAddCursorInHoldLayer = useMemo(() => {
    if (!activeHoldLayer) return false;
    return (
      Object.keys(activeHoldLayer.layer.cursorOverrides ?? {}).length <
      XINPUT_BUTTON_CATALOG.length
    );
  }, [activeHoldLayer]);

  const lastModalRef = useRef<ModalState | null>(null);
  const lastModalButtonsRef = useRef<string[]>([]);
  const lastModalUsedLayerIdsRef = useRef<Set<string>>(new Set());
  if (modal) {
    lastModalRef.current = modal;
    lastModalButtonsRef.current = modalAvailableButtons;
    lastModalUsedLayerIdsRef.current = modalUsedLayerIds;
  }
  const activeOrExitingModal = modal ?? lastModalRef.current;

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!draft || validationError) return false;
    const ok = await onSaveProfile(draft, "键位映射与槽位配置已保存并热更新");
    if (ok) {
      isDirtyRef.current = false;
    }
    return ok;
  }, [draft, validationError, onSaveProfile]);

  useEffect(() => {
    onDirtyStateChange?.({
      dirty: isDirty,
      canSave: isDirty && !validationError,
      save: handleSave,
    });
  }, [isDirty, validationError, handleSave, onDirtyStateChange]);

  useEffect(() => {
    return () => {
      onDirtyStateChange?.({
        dirty: false,
        canSave: false,
        save: async () => false,
      });
    };
  }, [onDirtyStateChange]);

  const handleRevert = () => {
    if (!profile) return;
    isDirtyRef.current = false;
    setDraft(cloneProfile(profile));
  };

  const layerTabs = useMemo(
    () =>
      [
        { id: "base" as LayerTab, label: "默认层" },
        ...holdLayers.map(({ layer, hostKey }) => ({
          id: `layer:${layer.layerId}` as LayerTab,
          label: `${layer.layerLabel} (${hostKey})`,
        })),
        { id: "cursor" as LayerTab, label: "虚拟光标" },
      ] as const,
    [holdLayers]
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Frameless Floating Command Strip (zero heavy card box) */}
      <div className="flex flex-col gap-2.5 px-1 pt-0.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Layer Switcher (in Bindings) OR Section Title (in Slots) */}
          {section === "bindings" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {layerTabs.map((tab) => {
                const active = effectiveLayer === tab.id;
                const liveNow = isAutoFollowing && active;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleManualLayerClick(tab.id)}
                    style={{
                      backgroundColor: liveNow
                        ? "var(--m3-tertiary)"
                        : active
                          ? "var(--m3-primary)"
                          : "var(--m3-surface-card)",
                      color:
                        liveNow || active
                          ? "#FFFFFF"
                          : "var(--m3-text-muted)",
                      boxShadow:
                        active || liveNow ? "none" : "var(--m3-card-shadow)",
                    }}
                    className="m3-morph-pill inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold transition-all hover:opacity-95"
                  >
                    {liveNow && (
                      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <h1 className="text-[22px] font-bold tracking-tight">
              槽位管理
            </h1>
          )}

          {/* Right: Compact Utility & Mode Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {section === "bindings" && viewMode === "list" && (
              <>
                <div
                  style={{ backgroundColor: "var(--m3-surface-card)" }}
                  className="flex items-center gap-2 rounded-full px-3.5 py-1.5"
                >
                  <IconSearch
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="h-3.5 w-3.5"
                  />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索键位或快捷键..."
                    style={{ color: "var(--m3-text)" }}
                    className="w-[136px] bg-transparent text-[12px] outline-none placeholder:opacity-60"
                  />
                </div>

                <motion.button
                  type="button"
                  disabled={!canAddInCurrentLayer}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => openCreateModal(false)}
                  style={{
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }}
                  className="m3-morph-pill px-3 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
                >
                  + 新增
                </motion.button>

                {activeHoldLayer && (
                  <button
                    type="button"
                    disabled={!canAddCursorInHoldLayer}
                    onClick={() => openCreateModal(true)}
                    style={{
                      backgroundColor: "var(--m3-cyan-bg)",
                      color: "var(--m3-cyan-text)",
                    }}
                    className="m3-morph-pill px-3 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
                  >
                    + 光标覆写
                  </button>
                )}
              </>
            )}

            {/* Diagram / List View Switcher */}
            {section === "bindings" && (
              <div className="flex items-center gap-0.5">
                {(
                  [
                    {
                      id: "diagram" as BindingsViewMode,
                      label: "手柄",
                      Icon: IconGamepad,
                    },
                    {
                      id: "list" as BindingsViewMode,
                      label: "列表",
                      Icon: IconList,
                    },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = viewMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-active={active ? "true" : "false"}
                      onClick={() => handleSelectViewMode(id)}
                      style={{
                        backgroundColor: active
                          ? "var(--m3-surface-card)"
                          : "var(--m3-surface-elevated)",
                        color: active
                          ? "var(--m3-text)"
                          : "var(--m3-text-muted)",
                      }}
                      className="m3-seg-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold"
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Bindings / Slots Switcher */}
            <div className="flex items-center gap-0.5">
              {(
                [
                  { id: "bindings", label: "按键映射" },
                  { id: "slots", label: "槽位管理" },
                ] as const
              ).map((tab) => {
                const active = section === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-active={active ? "true" : "false"}
                    onClick={() => setSection(tab.id)}
                    style={{
                      backgroundColor: active
                        ? "var(--m3-primary)"
                        : "var(--m3-surface-elevated)",
                      color: active
                        ? "var(--m3-on-primary)"
                        : "var(--m3-text-muted)",
                    }}
                    className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Whisper-quiet Hold Layer Metadata Line (no heavy white rectangle) */}
        {section === "bindings" && activeHoldLayer && (
          <div
            style={{ color: "var(--m3-text-subtle)" }}
            className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-0.5 text-[11.5px]"
          >
            <span>
              激活：
              <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                {activeHoldLayer.hostKey}
                {activeHoldLayer.viaTapHold ? " 长按" : " 按住"}
              </strong>
            </span>
            {activeHoldLayer.layer.sensitivityScale !== undefined && (
              <span>
                灵敏度{" "}
                <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                  {Math.round(activeHoldLayer.layer.sensitivityScale * 100)}%
                </strong>
              </span>
            )}
            {activeHoldLayer.layer.lockAxes && (
              <span>
                <strong style={{ color: "var(--m3-text)" }}>轴锁定</strong>
              </span>
            )}
            {activeHoldLayer.layer.onEnter &&
              activeHoldLayer.layer.onEnter.length > 0 && (
                <span>
                  入层{" "}
                  <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                    {summarizeSteps(activeHoldLayer.layer.onEnter)}
                  </strong>
                </span>
              )}
            {activeHoldLayer.layer.onExit &&
              activeHoldLayer.layer.onExit.length > 0 && (
                <span>
                  出层{" "}
                  <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                    {summarizeSteps(activeHoldLayer.layer.onExit)}
                  </strong>
                </span>
              )}
            {draft && (
              <button
                type="button"
                onClick={() => {
                  const scopeKind = activeHoldLayer.inCursorOnly
                    ? "cursor"
                    : "base";
                  const hostTable =
                    scopeKind === "cursor"
                      ? draft.cursorOverrides ?? {}
                      : draft.bindings;
                  const hostTrigger = hostTable[activeHoldLayer.hostKey];
                  if (!hostTrigger) return;
                  setModal({
                    mode: "edit",
                    scope: { kind: scopeKind },
                    scopeLabel:
                      scopeKind === "cursor"
                        ? "虚拟光标覆写 · 修饰层属性"
                        : "默认层 · 修饰层属性",
                    allowHoldLayer: true,
                    buttonKey: activeHoldLayer.hostKey,
                    trigger: hostTrigger,
                  });
                }}
                style={{ color: "var(--m3-primary)" }}
                className="cursor-pointer font-semibold underline decoration-dotted underline-offset-4 hover:opacity-80"
              >
                编辑层属性
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sticky Floating Unsaved Changes / Validation Bar */}
      <AnimatePresence>
        {isDirty && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_EXPRESSIVE}
            style={{
              backgroundColor: validationError
                ? "var(--m3-danger-banner-bg)"
                : "var(--m3-primary-container)",
              color: validationError
                ? "var(--m3-danger-text)"
                : "var(--m3-on-primary-container)",
              boxShadow: "var(--m3-float-shadow)",
            }}
            className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 rounded-full px-5 py-2"
          >
            <div className="text-[12px] font-semibold">
              {validationError
                ? `配置校验未通过：${validationError}`
                : "检测到未保存的键位或槽位改动"}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleRevert}
                style={{
                  backgroundColor: "var(--m3-surface-card)",
                  color: "var(--m3-text)",
                }}
                className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11.5px] font-semibold disabled:opacity-55"
              >
                <IconRotateCcw className="h-3.5 w-3.5" />
                <span>放弃</span>
              </button>
              <motion.button
                type="button"
                disabled={saving || Boolean(validationError)}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => void handleSave()}
                style={{
                  backgroundColor: "var(--m3-primary)",
                  color: "var(--m3-on-primary)",
                }}
                className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-1 text-[12px] font-semibold disabled:opacity-45"
              >
                <IconCheck className="h-3.5 w-3.5" />
                <span>{saving ? "保存中..." : "保存并热更新"}</span>
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Section 1: Bindings & Macros */}
      {section === "bindings" && (
        <>
          {/* Mode A: Boundless Open-Canvas Controller Stage */}
          {viewMode === "diagram" ? (
            <ControllerDiagramPanel
              draft={draft}
              effectiveLayer={effectiveLayer}
              holdLayers={holdLayers}
              telemetry={telemetry}
              controllerConnected={controllerConnected}
              followHoldLayer={followHoldLayer}
              isAutoFollowing={isAutoFollowing}
              onToggleFollowHoldLayer={() => setFollowHoldLayer((prev) => !prev)}
              onEditKey={handleDiagramEditKey}
            />
          ) : filteredEntries.length === 0 ? (
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="m3-bento p-8 text-center text-[13px]"
            >
              {query.trim()
                ? `未找到匹配「${query}」的键位配置`
                : "当前分层暂无绑定，点击右上角「+ 新增」添加"}
            </div>
          ) : (
            /* Mode B: Decluttered Card Grid List View */
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredEntries.map((entry, idx) => {
                const info = summarizeTrigger(entry.trigger);
                const paddleHint = PADDLE_HINTS[entry.keyName];
                return (
                  <motion.div
                    key={`${effectiveLayer}-${entry.keyName}-${entry.cursorOnly ? "cursor" : "std"}`}
                    custom={idx % 6}
                    variants={BENTO_CARD_VARIANTS}
                    initial="initial"
                    animate="animate"
                    onClick={() => openEditModal(entry)}
                    style={{
                      backgroundColor: "var(--m3-surface-card)",
                      boxShadow: "var(--m3-card-shadow)",
                    }}
                    className="group flex cursor-pointer flex-col justify-between gap-2.5 rounded-[22px] p-4 transition-transform duration-150 hover:-translate-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          style={{
                            backgroundColor: "var(--m3-primary-container)",
                            color: "var(--m3-on-primary-container)",
                          }}
                          className="rounded-[10px] px-2.5 py-0.5 font-mono text-[12px] font-bold"
                        >
                          {entry.keyName}
                        </span>
                        {paddleHint && (
                          <span
                            style={{ color: "var(--m3-tertiary)" }}
                            className="text-[11px] font-semibold"
                          >
                            {paddleHint}
                          </span>
                        )}
                        {entry.cursorOnly && (
                          <span
                            style={{
                              backgroundColor: "var(--m3-cyan-bg)",
                              color: "var(--m3-cyan-text)",
                            }}
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          >
                            光标模式
                          </span>
                        )}
                      </div>
                      <span
                        style={{ color: "var(--m3-text-subtle)" }}
                        className="text-[11px] font-medium"
                      >
                        {info.badge}
                      </span>
                    </div>

                    <div className="text-[13px] leading-relaxed font-semibold">
                      {info.summary}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Section 2: Slot Pages & Anchor Tools */}
      {section === "slots" && draft && (
        <SlotManagerSection profile={draft} onChangeProfile={setDraft} />
      )}

      {/* Binding Edit Modal (stays mounted during exit animation) */}
      {activeOrExitingModal && draft && (
        <BindingEditModal
          open={modal !== null}
          mode={activeOrExitingModal.mode}
          scopeLabel={activeOrExitingModal.scopeLabel}
          allowHoldLayer={activeOrExitingModal.allowHoldLayer}
          availableButtons={modal ? modalAvailableButtons : lastModalButtonsRef.current}
          usedLayerIds={modal ? modalUsedLayerIds : lastModalUsedLayerIdsRef.current}
          runtimeMode={runtimeMode}
          slotCoordPresets={slotCoordPresets}
          initialKey={activeOrExitingModal.buttonKey}
          initialTrigger={activeOrExitingModal.trigger}
          onApply={(key, nextTrigger) => {
            const targetScope = activeOrExitingModal.scope;
            const oldId = activeHoldLayer?.layer.layerId;
            const newId =
              nextTrigger.type === "hold_layer"
                ? nextTrigger.layerId.trim()
                : nextTrigger.type === "tap_hold"
                  ? nextTrigger.onHoldLayer?.layerId.trim()
                  : undefined;
            setDraft((prev) =>
              prev ? setLayerBinding(prev, targetScope, key, nextTrigger) : prev
            );
            if (oldId && newId && newId !== oldId && activeLayer === `layer:${oldId}`) {
              setActiveLayer(`layer:${newId}`);
            }
            setModal(null);
          }}
          onDelete={
            activeOrExitingModal.mode === "edit"
              ? () => {
                  const targetScope = activeOrExitingModal.scope;
                  const targetKey = activeOrExitingModal.buttonKey;
                  setDraft((prev) =>
                    prev
                      ? deleteLayerBinding(prev, targetScope, targetKey)
                      : prev
                  );
                  setModal(null);
                }
              : undefined
          }
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
