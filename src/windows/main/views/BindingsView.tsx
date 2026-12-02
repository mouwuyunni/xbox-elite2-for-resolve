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
  IconRotateCcw,
  IconSearch,
} from "../../../components/Icons";
import {
  collectHoldLayers,
  createDefaultTrigger,
  deleteLayerBinding,
  getUsedLayerIdsInScope,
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
import type { LayerTab } from "./bindings/controllerDiagramUtils";
import { SlotManagerSection } from "./bindings/SlotManagerSection";

const DIAGRAM_EXPANDED_STORAGE_KEY = "xd-resolve.bindings-diagram-expanded.v1";

function loadInitialDiagramExpanded(): boolean {
  try {
    const raw = window.localStorage.getItem(DIAGRAM_EXPANDED_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
  } catch {
    // Ignore storage read errors
  }
  return true;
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
  const [activeLayer, setActiveLayer] = useState<LayerTab>("base");
  const [diagramExpanded, setDiagramExpanded] = useState<boolean>(
    loadInitialDiagramExpanded
  );
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<AppProfile | null>(() =>
    profile ? cloneProfile(profile) : null
  );
  const [modal, setModal] = useState<ModalState | null>(null);
  const prevProfileRef = useRef<AppProfile | null>(profile);
  const isDirtyRef = useRef(false);

  // Only stream 30Hz telemetry while the Bindings section is active AND the diagram is expanded.
  // Switching tabs, collapsing the diagram, or hiding the window to tray automatically stops the stream.
  const telemetry = useTelemetry(section === "bindings" && diagramExpanded);

  const handleToggleDiagramExpanded = useCallback(() => {
    setDiagramExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          DIAGRAM_EXPANDED_STORAGE_KEY,
          next ? "1" : "0"
        );
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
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
      // If only layout / coordinates changed externally (e.g. gamepad prev_layout / next_layout),
      // merge layout coords into the active draft without wiping unsaved bindings or slots.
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
    if (!activeLayer.startsWith("layer:")) return null;
    const id = activeLayer.slice("layer:".length);
    return holdLayers.find((item) => item.layer.layerId === id) ?? null;
  }, [activeLayer, holdLayers]);

  const rawEntries: Array<{
    keyName: string;
    trigger: TriggerConfig;
    cursorOnly: boolean;
  }> = useMemo(() => {
    if (!draft) return [];
    if (activeLayer === "base") {
      return Object.entries(draft.bindings).map(([keyName, trigger]) => ({
        keyName,
        trigger,
        cursorOnly: false,
      }));
    }
    if (activeLayer === "cursor") {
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
  }, [draft, activeLayer, activeHoldLayer]);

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

    if (activeLayer === "base") {
      scope = { kind: "base" };
      scopeLabel = "默认层";
      existingKeys = new Set(Object.keys(draft.bindings));
    } else if (activeLayer === "cursor") {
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
      allowHoldLayer: activeLayer === "base" || activeLayer === "cursor",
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
    if (activeLayer === "base") {
      scope = { kind: "base" };
      scopeLabel = "默认层";
    } else if (activeLayer === "cursor") {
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
      allowHoldLayer: activeLayer === "base" || activeLayer === "cursor",
      buttonKey: entry.keyName,
      trigger: entry.trigger,
    });
  };

  const handleDiagramEditKey = useCallback(
    (rawKey: string, targetLayer: LayerTab) => {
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
      return getUsedLayerIdsInScope(
        draft,
        modal.scope.kind,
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
    if (activeLayer === "base") {
      return Object.keys(draft.bindings).length < XINPUT_BUTTON_CATALOG.length;
    }
    if (activeLayer === "cursor") {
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
  }, [draft, activeLayer, activeHoldLayer]);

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

  return (
    <div className="flex flex-col gap-4">
      {/* Top Header & Section Switcher */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento flex flex-col gap-4 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold tracking-tight">
                键位映射、多步宏与槽位编辑器
              </h2>
              <span
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
              >
                上排背键 = LB/RB · 下排背键 = LS/RS
              </span>
            </div>
            <p
              style={{ color: "var(--m3-text-subtle)" }}
              className="mt-1 text-[12px]"
            >
              点击任意按键卡片即可可视化改键、录制组合键或编排多步宏；也可自定义槽位页与调色工具
            </p>
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: "bindings", label: "按键与宏映射" },
                { id: "slots", label: "槽位页与工具管理" },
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
                      : "var(--m3-surface-recessed)",
                    color: active
                      ? "var(--m3-on-primary)"
                      : "var(--m3-text-muted)",
                  }}
                  className="m3-seg-btn px-4 py-1.5 text-[12px] font-semibold"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Unsaved changes bar */}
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
              }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] px-4 py-3"
            >
              <div className="text-[12px] font-semibold">
                {validationError
                  ? `配置校验未通过：${validationError}`
                  : "检测到未保存的键位或槽位改动，点击右侧按钮立即热更新引擎"}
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
                  className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-55"
                >
                  <IconRotateCcw className="h-3.5 w-3.5" />
                  <span>放弃修改</span>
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
                  className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold disabled:opacity-45"
                >
                  <IconCheck className="h-3.5 w-3.5" />
                  <span>{saving ? "保存中..." : "保存并热更新"}</span>
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bindings layer toolbar */}
        {section === "bindings" && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                data-active={activeLayer === "base" ? "true" : "false"}
                onClick={() => setActiveLayer("base")}
                style={{
                  backgroundColor:
                    activeLayer === "base"
                      ? "var(--m3-primary)"
                      : "var(--m3-surface-recessed)",
                  color:
                    activeLayer === "base"
                      ? "var(--m3-on-primary)"
                      : "var(--m3-text-muted)",
                }}
                className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
              >
                默认层
              </button>

              {holdLayers.map(({ layer, hostKey }) => {
                const tabId: LayerTab = `layer:${layer.layerId}`;
                const active = activeLayer === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    data-active={active ? "true" : "false"}
                    onClick={() => setActiveLayer(tabId)}
                    style={{
                      backgroundColor: active
                        ? "var(--m3-primary)"
                        : "var(--m3-surface-recessed)",
                      color: active
                        ? "var(--m3-on-primary)"
                        : "var(--m3-text-muted)",
                    }}
                    className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
                  >
                    {layer.layerLabel} ({hostKey})
                  </button>
                );
              })}

              <button
                type="button"
                data-active={activeLayer === "cursor" ? "true" : "false"}
                onClick={() => setActiveLayer("cursor")}
                style={{
                  backgroundColor:
                    activeLayer === "cursor"
                      ? "var(--m3-primary)"
                      : "var(--m3-surface-recessed)",
                  color:
                    activeLayer === "cursor"
                      ? "var(--m3-on-primary)"
                      : "var(--m3-text-muted)",
                }}
                className="m3-seg-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
              >
                虚拟光标覆写
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                style={{ backgroundColor: "var(--m3-surface-recessed)" }}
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
                  className="w-[140px] bg-transparent text-[12px] outline-none placeholder:opacity-60"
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
                className="m3-morph-pill px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-45"
              >
                + 新增按键绑定
              </motion.button>

              {activeHoldLayer && (
                <button
                  type="button"
                  onClick={() => openCreateModal(true)}
                  style={{
                    backgroundColor: "var(--m3-cyan-bg)",
                    color: "var(--m3-cyan-text)",
                  }}
                  className="m3-morph-pill px-3 py-1.5 text-[11.5px] font-semibold"
                >
                  + 光标覆写
                </button>
              )}
            </div>
          </div>
        )}
      </motion.section>

      {/* Section 1: Bindings & Macros */}
      {section === "bindings" && (
        <>
          {/* Collapsible 3D Translucent Wireframe Xbox Elite Series 2 Diagram */}
          <ControllerDiagramPanel
            draft={draft}
            activeLayer={activeLayer}
            holdLayers={holdLayers}
            telemetry={telemetry}
            controllerConnected={controllerConnected}
            expanded={diagramExpanded}
            onToggleExpanded={handleToggleDiagramExpanded}
            onSelectLayer={setActiveLayer}
            onEditKey={handleDiagramEditKey}
          />

          {activeHoldLayer && (
            <motion.div
              custom={1}
              variants={BENTO_CARD_VARIANTS}
              initial="initial"
              animate="animate"
              style={{
                backgroundColor: "var(--m3-surface-card)",
                boxShadow: "var(--m3-card-shadow)",
                color: "var(--m3-text-muted)",
              }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-5 py-3 text-[12px]"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span
                  style={{
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }}
                  className="rounded-full px-2.5 py-0.5 font-semibold"
                >
                  {activeHoldLayer.layer.layerLabel}
                </span>
                <span>
                  激活按键：
                  <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                    {activeHoldLayer.hostKey}
                    {activeHoldLayer.viaTapHold ? "（长按）" : "（按住）"}
                  </strong>
                </span>
                {activeHoldLayer.layer.sensitivityScale !== undefined && (
                  <span>
                    摇杆灵敏度：
                    <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                      {Math.round(activeHoldLayer.layer.sensitivityScale * 100)}%
                    </strong>
                  </span>
                )}
                {activeHoldLayer.layer.lockAxes && (
                  <span>
                    轴锁定：
                    <strong style={{ color: "var(--m3-text)" }}>开启（防误触）</strong>
                  </span>
                )}
                {activeHoldLayer.layer.onEnter &&
                  activeHoldLayer.layer.onEnter.length > 0 && (
                    <span>
                      入层：
                      <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                        {summarizeSteps(activeHoldLayer.layer.onEnter)}
                      </strong>
                    </span>
                  )}
                {activeHoldLayer.layer.onExit &&
                  activeHoldLayer.layer.onExit.length > 0 && (
                    <span>
                      出层：
                      <strong style={{ color: "var(--m3-text)" }} className="font-mono">
                        {summarizeSteps(activeHoldLayer.layer.onExit)}
                      </strong>
                    </span>
                  )}
              </div>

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
                  style={{
                    backgroundColor: "var(--m3-surface-recessed)",
                    color: "var(--m3-text)",
                  }}
                  className="m3-morph-pill px-3 py-1 text-[11px] font-semibold"
                >
                  编辑修饰层属性
                </button>
              )}
            </motion.div>
          )}

          {filteredEntries.length === 0 ? (
            <div
              style={{ color: "var(--m3-text-subtle)" }}
              className="m3-bento p-8 text-center text-[13px]"
            >
              {query.trim()
                ? `未找到匹配「${query}」的键位配置`
                : "当前分层暂无绑定，点击右上角「+ 新增按键绑定」添加"}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredEntries.map((entry, idx) => {
                const info = summarizeTrigger(entry.trigger);
                const paddleHint = PADDLE_HINTS[entry.keyName];
                return (
                  <motion.div
                    key={`${activeLayer}-${entry.keyName}-${entry.cursorOnly ? "cursor" : "std"}`}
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          style={{
                            backgroundColor: "var(--m3-primary-container)",
                            color: "var(--m3-on-primary-container)",
                          }}
                          className="rounded-[12px] px-2.5 py-1 font-mono text-[12px] font-bold"
                        >
                          {entry.keyName}
                        </span>
                        {paddleHint && (
                          <span
                            style={{
                              backgroundColor: "var(--m3-tertiary-container)",
                              color: "var(--m3-on-tertiary-container)",
                            }}
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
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
                        style={{
                          backgroundColor: "var(--m3-surface-recessed)",
                          color: "var(--m3-text-muted)",
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
                      >
                        {info.badge}
                      </span>
                    </div>

                    <div className="text-[12.5px] leading-relaxed font-medium">
                      {info.summary}
                    </div>

                    <div
                      style={{ color: "var(--m3-primary)" }}
                      className="text-[11px] font-semibold opacity-70 transition-opacity group-hover:opacity-100"
                    >
                      点击编辑动作与宏步骤 →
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

      {/* Binding Edit Modal */}
      {modal && draft && (
        <BindingEditModal
          open
          mode={modal.mode}
          scopeLabel={modal.scopeLabel}
          allowHoldLayer={modal.allowHoldLayer}
          availableButtons={modalAvailableButtons}
          usedLayerIds={modalUsedLayerIds}
          runtimeMode={runtimeMode}
          slotCoordPresets={slotCoordPresets}
          initialKey={modal.buttonKey}
          initialTrigger={modal.trigger}
          onApply={(key, nextTrigger) => {
            const oldId = activeHoldLayer?.layer.layerId;
            setDraft((prev) => {
              if (!prev) return prev;
              const updated = setLayerBinding(prev, modal.scope, key, nextTrigger);
              if (oldId) {
                const newId =
                  nextTrigger.type === "hold_layer"
                    ? nextTrigger.layerId
                    : nextTrigger.type === "tap_hold"
                      ? nextTrigger.onHoldLayer?.layerId
                      : undefined;
                if (newId && newId !== oldId && activeLayer === `layer:${oldId}`) {
                  setActiveLayer(`layer:${newId}`);
                }
              }
              return updated;
            });
            setModal(null);
          }}
          onDelete={
            modal.mode === "edit"
              ? () => {
                  setDraft((prev) =>
                    prev
                      ? deleteLayerBinding(prev, modal.scope, modal.buttonKey)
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
