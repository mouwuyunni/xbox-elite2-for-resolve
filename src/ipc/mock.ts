import {
  buildCoordsMapFromPages,
  cloneProfile,
  createDefaultProfile,
  resolveLayouts,
  syncProfileLayouts,
} from "./defaultProfile";
import { evaluateStickCurve } from "../windows/main/views/curveMath";
import { isMockMode } from "./runtime";
import { validateAppProfile } from "./validateProfile";
import type {
  AppProfile,
  CoordPickResult,
  CursorLockOwner,
  IpcEventMap,
  IpcEventName,
  MockScenarioId,
  MockScenarioMeta,
  RuntimeState,
  TelemetryFrame,
  UnlistenFn,
  WatchdogAlert,
} from "./types";

export const MOCK_SCENARIOS: MockScenarioMeta[] = [
  { id: "anchor", label: "调色锚点", description: "Resolve 前台 · 一级色轮 Gamma" },
  { id: "hold_precision", label: "LS 精调层", description: "30% 慢速精调 + 动态键位提示" },
  { id: "hold_inspect", label: "全屏检视层", description: "长按 A 全屏 · RT 按住闪切对比" },
  { id: "cursor", label: "虚拟光标", description: "悬浮光标模式 · 光环跟随激活" },
  { id: "calibrating", label: "标定中", description: "等待左键拾取目标坐标" },
  { id: "uipi_mismatch", label: "UIPI 告警", description: "Resolve 为管理员权限，需提权" },
  { id: "suspended", label: "已挂起", description: "全局映射暂停，释放所有输入" },
  { id: "idle", label: "空闲待机", description: "未聚焦 Resolve 或手柄待连接" },
];

type Listener<K extends IpcEventName> = (payload: IpcEventMap[K]) => void;

type BroadcastEnvelope =
  | { kind: "state"; state: RuntimeState; scenario: MockScenarioId }
  | { kind: "profile"; profile: AppProfile }
  | { kind: "alert"; alert: WatchdogAlert }
  | { kind: "coord_picked"; result: CoordPickResult };

function createScenarioState(scenario: MockScenarioId): RuntimeState {
  const base: RuntimeState = {
    mode: "anchor",
    isResolveFocused: true,
    controllerConnected: true,
    uipiMismatch: false,
    activePageName: "一级色轮",
    activeSlotId: "primary_gamma",
    activeSlotLabel: "Gamma 中灰",
    activeLayerId: null,
    activeLayerLabel: null,
    activeHints: [],
    cursorLockOwner: "none",
    isVirtualMouseDown: false,
    activeLayoutId: "default",
    activeLayoutName: "默认单屏",
  };

  switch (scenario) {
    case "idle":
      return {
        ...base,
        mode: "idle",
        isResolveFocused: false,
        controllerConnected: false,
        cursorLockOwner: "none",
      };
    case "suspended":
      return {
        ...base,
        mode: "suspended",
        isResolveFocused: true,
        controllerConnected: true,
        cursorLockOwner: "none",
      };
    case "anchor":
      return {
        ...base,
        mode: "anchor",
        cursorLockOwner: "left_stick",
      };
    case "cursor":
      return {
        ...base,
        mode: "cursor",
        activePageName: "虚拟光标",
        activeSlotId: "virtual_cursor",
        activeSlotLabel: "自由定位",
        cursorLockOwner: "left_stick",
      };
    case "calibrating":
      return {
        ...base,
        mode: "calibrating",
        activePageName: "一级色轮",
        activeSlotId: "primary_gamma",
        activeSlotLabel: "Gamma 中灰",
        cursorLockOwner: "none",
      };
    case "hold_precision":
      return {
        ...base,
        mode: "anchor",
        activeLayerId: "ls_precision",
        activeLayerLabel: "精调 30%",
        activeHints: [
          { key: "LB/RB", label: "切页" },
          { key: "RS", label: "重置节点" },
          { key: "Y", label: "并行节点" },
          { key: "B", label: "重做" },
          { key: "X", label: "高亮" },
        ],
        cursorLockOwner: "left_stick",
      };
    case "hold_inspect":
      return {
        ...base,
        mode: "anchor",
        activeLayerId: "fullscreen_inspect",
        activeLayerLabel: "全屏检视",
        activeHints: [{ key: "RT", label: "按住 Ctrl+D 对比" }],
        cursorLockOwner: "none",
      };
    case "uipi_mismatch":
      return {
        ...base,
        mode: "anchor",
        uipiMismatch: true,
        cursorLockOwner: "none",
      };
  }
}

function createMockDefaultProfile(): AppProfile {
  const profile = createDefaultProfile();
  // Pre-calibrate two sample anchors in offline mock mode so Bento cards look informative immediately.
  const primary = profile.pages[0];
  if (primary?.slots[0]) {
    primary.slots[0].pos = { relX: 0.145, relY: 0.742 };
    primary.slots[0].secondaryPos = { relX: 0.145, relY: 0.858 };
    primary.slots[0].calibrated = true;
  }
  if (primary?.slots[1]) {
    primary.slots[1].pos = { relX: 0.285, relY: 0.742 };
    primary.slots[1].secondaryPos = { relX: 0.285, relY: 0.858 };
    primary.slots[1].resetPos = { relX: 0.324, relY: 0.648 };
    primary.slots[1].calibrated = true;
  }
  if (profile.layouts?.[0]) {
    profile.layouts[0].coords = buildCoordsMapFromPages(profile.pages);
  }
  return profile;
}

function readInitialMockQuery(): {
  scenario: MockScenarioId;
  staticTelemetry: boolean;
} {
  if (typeof window === "undefined") {
    return { scenario: "anchor", staticTelemetry: false };
  }
  const params = new URLSearchParams(window.location.search);
  const rawScenario = params.get("scenario");
  const validScenario = MOCK_SCENARIOS.some((s) => s.id === rawScenario)
    ? (rawScenario as MockScenarioId)
    : "anchor";
  const staticTelemetry = params.get("static") === "1";
  return { scenario: validScenario, staticTelemetry };
}

const INITIAL_MOCK_QUERY = readInitialMockQuery();

class MockBackendEngine {
  private scenario: MockScenarioId = INITIAL_MOCK_QUERY.scenario;
  private state: RuntimeState = createScenarioState(INITIAL_MOCK_QUERY.scenario);
  private preCalibrateState: RuntimeState | null = null;
  private calibrationTargetId: string | null = null;
  private profile: AppProfile = createMockDefaultProfile();
  private telemetryTimer: number | null = null;
  private telemetryPhase = 0;
  private mockPressedButtons = new Set<string>();
  private mockAutoDemo = !INITIAL_MOCK_QUERY.staticTelemetry;
  private mockStaticTelemetry = INITIAL_MOCK_QUERY.staticTelemetry;
  private mockLtLatched = false;
  private mockRtLatched = false;
  private channel: BroadcastChannel | null = null;

  private listeners: { [K in IpcEventName]: Set<Listener<K>> } = {
    state_changed: new Set(),
    telemetry_frame: new Set(),
    coord_picked: new Set(),
    watchdog_alert: new Set(),
    update_progress: new Set(),
  };

  constructor() {
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel("xbox-elite2-for-resolve-mock");
        this.channel.onmessage = (event: MessageEvent<BroadcastEnvelope>) => {
          const msg = event.data;
          if (!msg || typeof msg !== "object") return;
          if (msg.kind === "state") {
            this.scenario = msg.scenario;
            this.state = structuredClone(msg.state);
            this.emitLocal("state_changed", structuredClone(this.state));
          } else if (msg.kind === "profile") {
            this.profile = cloneProfile(msg.profile);
          } else if (msg.kind === "alert") {
            this.emitLocal("watchdog_alert", msg.alert);
          } else if (msg.kind === "coord_picked") {
            this.emitLocal("coord_picked", msg.result);
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private emitLocal<K extends IpcEventName>(event: K, payload: IpcEventMap[K]) {
    for (const listener of this.listeners[event]) {
      listener(payload);
    }
  }

  private broadcast(msg: BroadcastEnvelope) {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts.
    }
  }

  private commitState(next: RuntimeState, scenario = this.scenario) {
    this.scenario = scenario;
    this.state = structuredClone(next);
    this.emitLocal("state_changed", structuredClone(this.state));
    this.broadcast({ kind: "state", state: this.state, scenario: this.scenario });
  }

  subscribe<K extends IpcEventName>(event: K, handler: Listener<K>): UnlistenFn {
    const bucket = this.listeners[event];
    bucket.add(handler);
    return () => {
      bucket.delete(handler);
    };
  }

  getScenario(): MockScenarioId {
    return this.scenario;
  }

  setScenario(scenario: MockScenarioId) {
    this.preCalibrateState = null;
    this.calibrationTargetId = null;
    const next = createScenarioState(scenario);
    this.commitState(next, scenario);
    if (scenario === "uipi_mismatch") {
      this.triggerAlert(
        "uipi_mismatch",
        "达芬奇权限高于本工具，已执行输入释放"
      );
    }
  }

  setCursorLockOwner(owner: CursorLockOwner) {
    this.commitState({ ...this.state, cursorLockOwner: owner });
  }

  toggleVirtualMouseDown() {
    this.commitState({
      ...this.state,
      isVirtualMouseDown: !this.state.isVirtualMouseDown,
    });
  }

  toggleResolveFocus() {
    const focused = !this.state.isResolveFocused;
    const mode =
      this.state.mode === "suspended" || this.state.mode === "calibrating"
        ? this.state.mode
        : focused && this.state.controllerConnected
          ? "anchor"
          : "idle";
    this.commitState({
      ...this.state,
      isResolveFocused: focused,
      mode,
      cursorLockOwner: focused ? this.state.cursorLockOwner : "none",
    });
  }

  toggleControllerConnected() {
    const connected = !this.state.controllerConnected;
    const mode =
      this.state.mode === "suspended" || this.state.mode === "calibrating"
        ? this.state.mode
        : connected && this.state.isResolveFocused
          ? "anchor"
          : "idle";
    this.commitState({
      ...this.state,
      controllerConnected: connected,
      mode,
      cursorLockOwner: connected ? this.state.cursorLockOwner : "none",
    });
    if (!connected) {
      this.triggerAlert("controller_disconnected", "手柄断开，已执行输入释放");
    }
  }

  toggleUipiMismatch() {
    const uipiMismatch = !this.state.uipiMismatch;
    this.commitState({ ...this.state, uipiMismatch });
    if (uipiMismatch) {
      this.triggerAlert(
        "uipi_mismatch",
        "达芬奇权限高于本工具，已执行输入释放"
      );
    }
  }

  triggerAlert(code: string, message: string) {
    const alert: WatchdogAlert = { code, message };
    this.emitLocal("watchdog_alert", alert);
    this.broadcast({ kind: "alert", alert });
  }

  simulateCoordPick(relX?: number, relY?: number) {
    const targetId = this.calibrationTargetId ?? this.state.activeSlotId ?? "primary_gamma";
    // Produce deterministic yet varied realistic Resolve coordinates when not explicitly supplied.
    let hash = 0;
    for (let i = 0; i < targetId.length; i++) {
      hash = (hash * 31 + targetId.charCodeAt(i)) % 997;
    }
    const computedX = relX ?? Number((0.14 + (hash % 68) * 0.01).toFixed(3));
    const computedY =
      relY ??
      Number(
        (targetId.includes("secondaryPos")
          ? 0.855
          : targetId.includes("resetPos")
            ? 0.645
            : targetId.includes("panelSwitchPos")
              ? 0.612
              : 0.72 + ((hash >> 3) % 12) * 0.01
        ).toFixed(3)
      );
    const result: CoordPickResult = {
      targetId,
      relX: computedX,
      relY: computedY,
      clientWidth: 2560,
      clientHeight: 1440,
    };
    this.emitLocal("coord_picked", result);
    this.broadcast({ kind: "coord_picked", result });
    if (this.state.mode === "calibrating") {
      const restored = this.preCalibrateState ?? createScenarioState("anchor");
      this.preCalibrateState = null;
      this.calibrationTargetId = null;
      this.commitState(restored);
    }
  }

  async getRuntimeState(): Promise<RuntimeState> {
    return structuredClone(this.state);
  }

  async getProfile(): Promise<AppProfile> {
    return cloneProfile(this.profile);
  }

  async saveProfile(profile: AppProfile): Promise<void> {
    const error = validateAppProfile(profile);
    if (error) {
      throw new Error(error);
    }
    this.profile = syncProfileLayouts(profile);
    this.broadcast({ kind: "profile", profile: this.profile });
    const layouts = resolveLayouts(this.profile);
    const activeLayout = layouts.find((l) => l.id === this.profile.activeLayoutId);
    const firstLeftPage =
      this.profile.pages.find((p) => p.stickBinding === "left") ??
      this.profile.pages[0];
    const firstSlot = firstLeftPage?.slots[0];
    this.commitState({
      ...this.state,
      activeLayoutId: activeLayout?.id ?? this.profile.activeLayoutId,
      activeLayoutName: activeLayout?.name ?? "",
      ...(this.state.mode !== "cursor" && this.state.mode !== "calibrating"
        ? {
            activePageName: firstLeftPage?.name ?? "",
            activeSlotId: firstSlot?.id ?? "",
            activeSlotLabel: firstSlot?.label ?? "",
          }
        : {}),
    });
  }

  async resetDefaultProfile(): Promise<AppProfile> {
    this.profile = syncProfileLayouts(createDefaultProfile());
    this.broadcast({ kind: "profile", profile: this.profile });
    const firstPage = this.profile.pages[0];
    const firstSlot = firstPage?.slots[0];
    this.commitState({
      ...this.state,
      activeLayoutId: "default",
      activeLayoutName: "默认单屏",
      ...(this.state.mode !== "cursor" && this.state.mode !== "calibrating"
        ? {
            activePageName: firstPage?.name ?? "",
            activeSlotId: firstSlot?.id ?? "",
            activeSlotLabel: firstSlot?.label ?? "",
          }
        : {}),
    });
    return cloneProfile(this.profile);
  }

  async setSuspended(suspended: boolean): Promise<void> {
    if (suspended) {
      this.commitState(
        {
          ...this.state,
          mode: "suspended",
          activeLayerId: null,
          activeLayerLabel: null,
          activeHints: [],
          cursorLockOwner: "none",
        },
        "suspended"
      );
      this.triggerAlert("suspended", "映射已挂起，已执行输入释放");
    } else {
      const nextMode =
        this.state.isResolveFocused && this.state.controllerConnected
          ? "anchor"
          : "idle";
      this.commitState(
        {
          ...this.state,
          mode: nextMode,
        },
        nextMode === "anchor" ? "anchor" : "idle"
      );
    }
  }

  async startCoordPick(targetId: string, label: string): Promise<void> {
    if (this.state.mode !== "calibrating") {
      this.preCalibrateState = structuredClone(this.state);
    }
    this.calibrationTargetId = targetId;
    this.commitState(
      {
        ...this.state,
        mode: "calibrating",
        activeSlotId: targetId,
        activeSlotLabel: label,
        activeLayerId: null,
        activeLayerLabel: null,
        activeHints: [],
        cursorLockOwner: "none",
      },
      "calibrating"
    );
  }

  async cancelCoordPick(): Promise<void> {
    if (this.state.mode !== "calibrating") return;
    const restored = this.preCalibrateState ?? createScenarioState("anchor");
    this.preCalibrateState = null;
    this.calibrationTargetId = null;
    this.commitState(restored);
  }

  toggleMockButton(buttonKey: string): string[] {
    const key = buttonKey.trim().toUpperCase();
    if (!key) return Array.from(this.mockPressedButtons);
    if (this.mockPressedButtons.has(key)) {
      this.mockPressedButtons.delete(key);
    } else {
      this.mockPressedButtons.add(key);
    }
    return Array.from(this.mockPressedButtons);
  }

  clearMockButtons() {
    this.mockPressedButtons.clear();
  }

  getMockButtons(): string[] {
    return Array.from(this.mockPressedButtons);
  }

  setMockAutoDemo(enabled: boolean) {
    this.mockAutoDemo = enabled;
  }

  isMockAutoDemo(): boolean {
    return this.mockAutoDemo;
  }

  async setTelemetryEnabled(enabled: boolean): Promise<void> {
    if (enabled && this.telemetryTimer === null && typeof window !== "undefined") {
      const demoSequence: Array<{ buttons: string[]; duration: number }> = [
        { buttons: [], duration: 1.4 },
        { buttons: ["LB"], duration: 0.9 },
        { buttons: [], duration: 0.6 },
        { buttons: ["RB"], duration: 0.9 },
        { buttons: [], duration: 0.6 },
        { buttons: ["LS"], duration: 1.9 },
        { buttons: ["LS", "Y"], duration: 0.9 },
        { buttons: [], duration: 0.8 },
        { buttons: ["RS"], duration: 0.9 },
        { buttons: ["X"], duration: 0.8 },
        { buttons: ["DPAD_RIGHT"], duration: 0.8 },
        { buttons: ["A"], duration: 1.4 },
      ];
      const totalCycle = demoSequence.reduce((acc, s) => acc + s.duration, 0);

      this.telemetryTimer = window.setInterval(() => {
        if (!this.state.controllerConnected || this.mockStaticTelemetry) {
          this.mockLtLatched = false;
          this.mockRtLatched = false;
          this.emitLocal("telemetry_frame", {
            rawLx: 0,
            rawLy: 0,
            outDx: 0,
            outDy: 0,
            rawRx: 0,
            rawRy: 0,
            rawLt: 0,
            rawRt: 0,
            pressedButtons: Array.from(this.mockPressedButtons),
          });
          return;
        }

        this.telemetryPhase += 0.09;
        const t = this.telemetryPhase;
        const rawLx = Number((Math.sin(t) * 0.72).toFixed(3));
        const rawLy = Number((Math.sin(t * 0.63) * 0.58).toFixed(3));
        const mag = Math.hypot(rawLx, rawLy);
        const curve = this.profile.leftStickCurve;
        const ratio = evaluateStickCurve(Math.min(1, mag), curve);
        const gain = ratio * (curve.maxSpeedPxPerSec / 60);
        const outDx = mag > 0 ? Number(((rawLx / mag) * gain).toFixed(2)) : 0;
        const outDy = mag > 0 ? Number(((-rawLy / mag) * gain).toFixed(2)) : 0;
        const rawLt = Number(
          Math.max(0, Math.sin(t * 0.55) * 0.68 + 0.14).toFixed(3)
        );
        const rawRt = Number(
          Math.max(0, Math.cos(t * 0.55) * 0.78 + 0.12).toFixed(3)
        );

        // Mirror backend XInput trigger hysteresis (press >= 30/255, release < 24/255)
        if (!this.mockLtLatched && rawLt >= 30 / 255) this.mockLtLatched = true;
        else if (this.mockLtLatched && rawLt < 24 / 255) this.mockLtLatched = false;
        if (!this.mockRtLatched && rawRt >= 30 / 255) this.mockRtLatched = true;
        else if (this.mockRtLatched && rawRt < 24 / 255) this.mockRtLatched = false;

        const pressed = new Set<string>(this.mockPressedButtons);

        if (this.mockPressedButtons.size === 0) {
          if (this.scenario === "hold_precision") {
            pressed.add("LS");
          } else if (this.scenario === "hold_inspect") {
            pressed.add("A");
          } else if (this.mockAutoDemo) {
            const elapsedSec = (t / 0.09) * 0.033;
            let cursor = elapsedSec % totalCycle;
            for (const step of demoSequence) {
              if (cursor < step.duration) {
                for (const btn of step.buttons) pressed.add(btn);
                break;
              }
              cursor -= step.duration;
            }
          }
        }

        if (this.mockLtLatched) pressed.add("LT");
        if (this.mockRtLatched) pressed.add("RT");

        const frame: TelemetryFrame = {
          rawLx,
          rawLy,
          outDx,
          outDy,
          rawRx: Number((Math.cos(t * 0.5) * 0.48).toFixed(3)),
          rawRy: Number((Math.sin(t * 0.4) * 0.42).toFixed(3)),
          rawLt: Math.min(1, rawLt),
          rawRt: Math.min(1, rawRt),
          pressedButtons: Array.from(pressed),
        };
        this.emitLocal("telemetry_frame", frame);
      }, 33);
    } else if (!enabled && this.telemetryTimer !== null) {
      window.clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  async restartAsAdmin(): Promise<void> {
    this.commitState({ ...this.state, uipiMismatch: false });
    this.triggerAlert("elevated_mock", "离线 Mock：已模拟以管理员权限重启");
  }
}

let mockBackendInstance: MockBackendEngine | null = null;

export function hasMockBackendInstance(): boolean {
  return mockBackendInstance !== null;
}

/**
 * Lazily instantiates MockBackendEngine ONLY when running in mock mode.
 * In real Tauri runtime (`isMockMode() === false`), no default profile clone
 * or BroadcastChannel is ever created.
 */
export function getMockBackend(): MockBackendEngine {
  if (!isMockMode()) {
    throw new Error("MockBackendEngine is unavailable outside mock mode");
  }
  if (!mockBackendInstance) {
    mockBackendInstance = new MockBackendEngine();
  }
  return mockBackendInstance;
}

export const mockBackend: MockBackendEngine = new Proxy(
  {} as MockBackendEngine,
  {
    get(_target, prop, receiver) {
      const instance = getMockBackend();
      const value = Reflect.get(instance, prop, receiver);
      return typeof value === "function" ? value.bind(instance) : value;
    },
  }
);
