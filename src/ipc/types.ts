export type WindowLabel = "main" | "hud" | "cursor-halo";

export type MouseButton = "left" | "middle";

export interface RelativePoint {
  relX: number;
  relY: number;
}

export type AnchorKind = "drag_2d" | "drag_1d" | "key_repeat_1d";

export interface KeyRepeatConfig {
  negativeKeys: string[];
  positiveKeys: string[];
  minRateHz: number;
  maxRateHz: number;
  axis?: "x" | "y";
}

export interface AnchorSlot {
  id: string;
  label: string;
  kind: AnchorKind;
  button: MouseButton;
  pos: RelativePoint;
  calibrated?: boolean;
  secondaryPos?: RelativePoint;
  resetPos?: RelativePoint;
  panelSwitchPos?: RelativePoint;
  sensitivityScale?: number;
  repeatConfig?: KeyRepeatConfig;
}

export type StickBinding = "left" | "right";

export interface SlotPage {
  id: string;
  name: string;
  stickBinding: StickBinding;
  slots: AnchorSlot[];
}

export type InternalCommand =
  | "toggle_cursor_mode"
  | "prev_left_slot"
  | "next_left_slot"
  | "prev_right_slot"
  | "next_right_slot"
  | "prev_slot_page"
  | "next_slot_page"
  | "reset_active_slot"
  | "toggle_suspend"
  | "open_main_window"
  | "mouse_left_hold"
  | "mouse_middle_click"
  | "prev_layout"
  | "next_layout";

export type MacroStep =
  | { type: "keyChord"; keys: string[] }
  | { type: "wait"; ms: number }
  | { type: "clickPoint"; pos: RelativePoint; button: MouseButton }
  | { type: "scroll"; delta: number }
  | { type: "internal"; command: InternalCommand };

export interface HoldLayerConfig {
  type: "hold_layer";
  layerId: string;
  layerLabel: string;
  sensitivityScale?: number;
  lockAxes?: boolean;
  onEnter?: MacroStep[];
  onExit?: MacroStep[];
  overrides: Record<string, TriggerConfig>;
  cursorOverrides?: Record<string, TriggerConfig>;
}

export type TriggerConfig =
  | { type: "instant"; action: MacroStep[] }
  | {
      type: "tap_hold";
      holdMs: number;
      onTap: MacroStep[];
      onHold: MacroStep[];
      onDoubleTap?: MacroStep[];
      onHoldLayer?: HoldLayerConfig;
    }
  | {
      type: "momentary_toggle";
      onPress: MacroStep[];
      onRelease: MacroStep[];
    }
  | HoldLayerConfig;

export interface CurveControlPoint {
  x: number;
  y: number;
}

export interface StickCurveConfig {
  deadzone: number;
  exponent: number;
  maxSpeedPxPerSec: number;
  releaseDebounceMs: number;
  snapbackWindowMs: number;
  handshakeDelayMs: number;
  controlPoints?: CurveControlPoint[];
}

export interface CustomHudPosition {
  xPermille: number;
  yPermille: number;
}

export type HudPosition = "bottom" | "top" | "hidden" | CustomHudPosition;

export interface PanelSample {
  layoutId: string;
  pos: RelativePoint;
  rgb: [number, number, number];
}

export interface HapticsConfig {
  enabled: boolean;
  intensity: number;
  onSlotSwitch: boolean;
  onLayerSwitch: boolean;
  onSafetyAlert: boolean;
}

export interface SlotCoords {
  pos: RelativePoint;
  calibrated?: boolean;
  secondaryPos?: RelativePoint;
  resetPos?: RelativePoint;
  panelSwitchPos?: RelativePoint;
}

export interface LayoutPreset {
  id: string;
  name: string;
  coords: Record<string, SlotCoords>;
}

export interface RecenterDragConfig {
  enabled: boolean;
  edgeMarginPx: number;
}

export interface StartupConfig {
  launchOnBoot: boolean;
  startMinimizedToTray: boolean;
}

export interface DiagnosticsReport {
  generatedAt: string;
  appVersion: string;
  logDir: string;
  summaryText: string;
}

export type UpdateCheckResult =
  | {
      status: "up_to_date";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | {
      status: "update_available";
      currentVersion: string;
      latestVersion: string;
      publishedAt: string;
      notes: string;
      downloadUrl: string;
      hasExeAsset: boolean;
      assetName: string | null;
      releaseUrl: string;
      canAutoInstall?: boolean;
    }
  | {
      status: "no_release";
      currentVersion: string;
      message: string;
      releaseUrl: string;
    }
  | {
      status: "error";
      currentVersion: string;
      message: string;
      releaseUrl: string;
    };

export interface UpdateProgressEvent {
  stage: "downloading" | "installing" | "restarting" | "error";
  downloadedBytes: number;
  totalBytes: number | null;
  message?: string;
}

export interface AppProfile {
  version: number;
  activeLayoutId: string;
  layouts?: LayoutPreset[];
  recenterDrag?: RecenterDragConfig;
  leftStickCurve: StickCurveConfig;
  rightStickCurve: StickCurveConfig;
  triggerCurve: StickCurveConfig;
  cursorCurve: StickCurveConfig;
  pages: SlotPage[];
  bindings: Record<string, TriggerConfig>;
  cursorOverrides?: Record<string, TriggerConfig>;
  haptics?: HapticsConfig;
  panelSamples?: PanelSample[];
  hudPosition?: HudPosition;
  startup?: StartupConfig;
}

export type RuntimeMode =
  | "idle"
  | "suspended"
  | "anchor"
  | "cursor"
  | "calibrating";

export type CursorLockOwner = "none" | "left_stick" | "right_stick" | "trigger";

export interface ActiveHint {
  key: string;
  label: string;
}

export interface RuntimeState {
  mode: RuntimeMode;
  isResolveFocused: boolean;
  controllerConnected: boolean;
  uipiMismatch: boolean;
  activePageName: string;
  activeSlotId: string;
  activeSlotLabel: string;
  activeLayerId: string | null;
  activeLayerLabel: string | null;
  activeHints: ActiveHint[];
  cursorLockOwner: CursorLockOwner;
  isVirtualMouseDown?: boolean;
  activeLayoutId?: string;
  activeLayoutName?: string;
}

export interface TelemetryFrame {
  rawLx: number;
  rawLy: number;
  outDx: number;
  outDy: number;
  rawRx: number;
  rawRy: number;
  rawLt: number;
  rawRt: number;
  pressedButtons?: string[];
}

export interface CoordPickResult {
  targetId: string;
  relX: number;
  relY: number;
  clientWidth: number;
  clientHeight: number;
}

export interface WatchdogAlert {
  code: string;
  message: string;
}

export interface IpcEventMap {
  state_changed: RuntimeState;
  telemetry_frame: TelemetryFrame;
  coord_picked: CoordPickResult;
  watchdog_alert: WatchdogAlert;
  update_progress: UpdateProgressEvent;
}

export type IpcEventName = keyof IpcEventMap;
export type UnlistenFn = () => void;

export type MockScenarioId =
  | "anchor"
  | "idle"
  | "cursor"
  | "hold_precision"
  | "hold_inspect"
  | "calibrating"
  | "suspended"
  | "uipi_mismatch";

export interface MockScenarioMeta {
  id: MockScenarioId;
  label: string;
  description: string;
}
