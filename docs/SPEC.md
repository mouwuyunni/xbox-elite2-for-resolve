# SPEC.md — 系统规格、状态机与 IPC 契约

> 版本：`v0.1 (MVP Foundation)`  
> 演进原则：**锁定底层物理原语与安全状态机，上层调色槽位与键位配置全面 JSON 数据驱动**，后续新增达芬奇调色工具（色温/色调、色彩增强、对比度/轴心、蒙版、曲线等）无需重构后端引擎。

---

## 1. 产品范围与阶段规划

### MVP（V1：稳定上机完成达芬奇核心调色闭环）
* XInput 1.4 高频轮询（250Hz / 4ms）+ 死区 + 指数非线性曲线 + Snapback 回弹滤波。
* 通用物理原语执行器：`drag_2d`、`drag_1d`、`virtual_cursor`、`action_macro`、`scroll`。
* 通用按键触发器：`instant`、`tap_hold`、`momentary_toggle`、`hold_layer`。
* `Resolve.exe` 前台窗口感知、UIPI 权限检测、相对客户区坐标拾取器、安全看门狗。
* 三窗口体系：`main`（M3 Expressive 基础配置台）、`hud`（透明穿透状态条）、`cursor-halo`（轻量虚拟光标视觉光环）。

### V2（进阶效率与体验打磨）
* 可视化拖拽编辑响应曲线（贝塞尔/分段控制点）与实时摇杆矢量遥测图。
* 多布局坐标预设（单屏 / 开画廊 / 开浮动示波器一键切换）。
* 触达屏幕边缘自动分段重抓（Re-center Drag），突破单次拖拽行程上限。
* 可视化快捷键/多步宏编辑器与配置文件导入/导出。
* Raw HID 兼容探索（独立识别精英手柄背键，MVP 阶段沿用官方 Xbox Accessories 固件映射）。

---

## 2. 核心状态机与边界防护

### 2.1 顶层状态流转

```text
                [Resolve.exe 失焦]
   ┌──────────────────────────────────────────┐
   ▼                                          │
[Idle] ──(Resolve 激活 & 未挂起)──► [AnchorMode] ◄──(切换模式键)──► [CursorMode]
   ▲                                  │     ▲                          │
   │                                  │     │ (松开 hold_layer)         │
   │ (长按 View 挂起)                  ▼     │                          │
[Suspended]                      [HoldSubLayer] ◄──────────────────────┘
                                 (如 LS精调层 / Ctrl+F全屏检视层)

任何状态下触发前端标定命令 ──► [Calibrating]（暂停映射，捕获下一次物理鼠标左键坐标）──► 返回原状态
```

### 2.2 七项强制边界规则
1. **单光标互斥锁（Cursor Lock）**：`left_stick`、`right_stick`、`triggers` 竞争同一把 `CursorLock`。默认采用**抢占释放策略**：当新轴请求锁时，先对原持有轴发送 `MOUSEUP` 并复位，再交接给新轴（或可配置为严格先到先得）。
2. **回弹滤波（Snapback Filter）**：监测摇杆幅值快速衰减速率；当摇杆从大偏转急剧回中穿越原点时，开启 `45ms`（可配）反向过冲屏蔽窗，直接结束拖拽，避免色轮反向抽搐。
3. **防死锁看门狗（Watchdog）**：追踪当前后端按下的所有鼠标键与键盘修饰键。在窗口切走、手柄断连、检测到物理鼠标人工接管、触发急停或程序 Panic 时，立刻下发对应的 `UP` 事件清空状态。
4. **拖拽起手握手**：`SetCursorPos(anchor)` 后等待 `handshakeDelayMs`（默认 `12ms`）再发 `DOWN` 与相对位移 `MOUSEEVENTF_MOVE`，防止达芬奇 UI 线程丢帧。
5. **硬件扫描码宏时序**：组合键按 `Mod DOWN -> 10ms -> Key DOWN -> 15ms -> Key UP -> Mod UP` 发送；连发宏默认步间间隔 `40ms`。
6. **相对客户区坐标与 DPI**：基于 `GetClientRect` + `ClientToScreen` 将鼠标物理坐标归一化为 `(relX, relY) ∈ [0.0, 1.0]` 存储，规避窗口移动与 125%/150% DPI 缩放错位。
7. **权限隔离检测（UIPI）**：比对自身进程与 `Resolve.exe` 的完整性级别（Integrity Level）；若达芬奇以管理员运行而本工具为普通权限，向 HUD 推送 `uipiMismatch: true` 警示并提供一键提权重启命令。

---

## 3. 数据驱动配置 Schema（`AppProfile`）

配置文件持久化在用户应用数据目录（`profile.json`），支持前端完整读写。

### 3.1 物理交互原语（`AnchorSlot` & `ActionPrimitive`）

```typescript
export type MouseButton = "left" | "middle";

export interface RelativePoint {
  relX: number; // 0.0 ~ 1.0，相对 Resolve.exe 客户区宽度
  relY: number; // 0.0 ~ 1.0，相对 Resolve.exe 客户区高度
}

export interface KeyRepeatConfig {
  negativeKeys: string[];         // 轴负向（默认向左）重复发送的扫描码键组合，如 ["Left"]
  positiveKeys: string[];         // 轴正向（默认向右）重复发送的扫描码键组合，如 ["Right"]
  minRateHz: number;              // 刚过死区时的最低连发频率（次/秒），默认 2.0 (0.5 ~ maxRateHz)
  maxRateHz: number;              // 满偏时的最高连发频率（次/秒），默认 24.0 (minRateHz ~ 60.0)
  axis?: "x" | "y";               // 采样轴方向，默认 "x"（水平）；可选 "y"（上下步进）
}

export interface AnchorSlot {
  id: string;                     // 如 "primary_gamma" / "topbar_temp" / "edit_shuttle"
  label: string;                  // HUD 显示名称，如 "Gamma 中灰" / "色温 Temp" / "时间线穿梭"
  kind: "drag_2d" | "drag_1d" | "key_repeat_1d"; // 2D 拖拽、1D 水平拖拽、或 1D 变频键盘连发轴
  button: MouseButton;            // 默认 "left"；检视器平移等场景可用 "middle"（key_repeat_1d 忽略）
  pos: RelativePoint;             // 拖拽起手中心点（key_repeat_1d 无需标定，可填 0,0）
  calibrated?: boolean;           // 默认 true。内置未标定拖拽槽位为 false，拾取 pos 后设为 true；key_repeat_1d 无需坐标标定
  secondaryPos?: RelativePoint;   // 可选联动轴（如一级色轮下方的亮度环坐标）
  resetPos?: RelativePoint;       // 可选局部复位小图标坐标（单独清零该色轮）
  panelSwitchPos?: RelativePoint; // 可选面板图标坐标（无样本时沿用起拖前点击切页；有样本时仅校验）
  sensitivityScale?: number;      // 单槽位灵敏度微调系数，默认 1.0
  repeatConfig?: KeyRepeatConfig; // 可选向后兼容字段；kind === "key_repeat_1d" 时必填
}

export interface SlotPage {
  id: string;                     // 如 "primary_wheels" / "hdr_wheels" / "topbar_sliders"
  name: string;                   // 如 "一级色轮" / "HDR 色轮" / "顶栏参数"
  stickBinding: "left" | "right"; // 绑定的摇杆
  slots: AnchorSlot[];
}
```

### 3.2 宏动作与触发器（`MacroStep` & `ButtonBinding`）

```typescript
export type MacroStep =
  | { type: "keyChord"; keys: string[] }            // 如 ["Ctrl", "D"] / ["Alt", "S"]
  | { type: "wait"; ms: number }                    // 延时，如 80ms
  | { type: "clickPoint"; pos: RelativePoint; button: MouseButton }
  | { type: "scroll"; delta: number }               // 正数向上，负数向下
  | { type: "internal"; command: InternalCommand }; // 内部指令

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

export type TriggerConfig =
  | { type: "instant"; action: MacroStep[] }
  | {
      type: "tap_hold";
      holdMs: number;             // 默认 220ms
      onTap: MacroStep[];
      onHold: MacroStep[];
      onDoubleTap?: MacroStep[];
      onHoldLayer?: HoldLayerConfig; // 达到 holdMs 时进入，松手退出；onHold 在入层前执行
    }
  | {
      type: "momentary_toggle";   // 按住触发，松开自动还原（适合 Ctrl+D / Shift+H）
      onPress: MacroStep[];
      onRelease: MacroStep[];
    }
  | HoldLayerConfig;

export interface HoldLayerConfig {
  type: "hold_layer";
  layerId: string;
  layerLabel: string;             // HUD 展示的层名称
  sensitivityScale?: number;      // 如 0.30（精调慢速档）
  lockAxes?: boolean;             // true 时屏蔽摇杆与扳机的物理移动，保留层内按键覆写
  onEnter?: MacroStep[];          // 如 ["Ctrl", "F"]
  onExit?: MacroStep[];           // 如 ["Ctrl", "F"]
  overrides: Record<string, TriggerConfig>;
  cursorOverrides?: Record<string, TriggerConfig>; // 光标模式下优先于本层 overrides
}
```

### 3.3 响应曲线与全局参数

后端保存及导入的安全边界为 `releaseDebounceMs ≤ 300`、`snapbackWindowMs ≤ 150`、`handshakeDelayMs ≤ 60`（均为非负整数），`0 < maxSpeedPxPerSec ≤ 10000`，槽位及层的 `0 < sensitivityScale ≤ 16`。多层与槽位叠加后的实际移动速度上限为 10000 物理像素/秒，连发上限为 60 Hz。替换配置即结束当前标定。布局或槽位变化时丢弃旧宏尚未执行的坐标点击，同一宏主动切换后定义的点击仍按顺序生效。

自定义按住宏发生中断时，完整执行过的进入宏使用配置的键盘退出序列。仅执行了一部分的进入宏只对已实际发出的、且能与退出序列同键匹配的组合键做配对恢复。失焦时只释放物理输入。

```typescript
export interface CurveControlPoint {
  x: number;                  // 死区后归一化输入幅值，严格递增，范围 0.02 ~ 0.98（相邻间距 >= 0.02）
  y: number;                  // 归一化输出比例，单调非降，范围 0.0 ~ 1.0
}

export interface StickCurveConfig {
  deadzone: number;           // 默认 0.12 (0.0 ~ 0.4)
  exponent: number;           // 指数非线性度，默认 2.4 (1.0 ~ 4.0)
  maxSpeedPxPerSec: number;   // 满偏最大像素位移速率，默认 650
  releaseDebounceMs: number;  // 回中延时松开左键，默认 80ms
  snapbackWindowMs: number;   // 回弹过冲屏蔽窗，默认 45ms
  handshakeDelayMs: number;   // SetCursorPos 后等待按下延迟，默认 12ms
  controlPoints?: CurveControlPoint[]; // 可选向后兼容字段（0~4 个内部控制点）；省略或空数组时沿用 exponent 指数公式
}

export type HudPosition = "bottom" | "top" | "hidden" | { xPermille: number; yPermille: number }; // 0..1000 整数，按工作区扣除 HUD 尺寸后的可用行程定位

export interface HapticsConfig {
  enabled: boolean;          // 默认 true
  intensity: number;         // 0.0 ~ 1.0，默认 0.35（柔和盲操微震强度）
  onSlotSwitch: boolean;     // 切色轮/槽位微震（回到首槽位双脉冲），默认 true
  onLayerSwitch: boolean;    // 进出按住层或切换虚拟光标微震，默认 true
  onSafetyAlert: boolean;    // 看门狗释放 / UIPI 拦截 / 未标定拦截提醒震动，默认 true
}

export interface SlotCoords {
  pos: RelativePoint;
  calibrated?: boolean;           // 默认 true；未标定为 false
  secondaryPos?: RelativePoint;
  resetPos?: RelativePoint;
  panelSwitchPos?: RelativePoint;
}

export interface LayoutPreset {
  id: string;                     // 如 "default" / "gallery_open" / "scopes_open"
  name: string;                   // 如 "默认单屏" / "展开画廊" / "浮动示波器"
  coords: Record<string, SlotCoords>; // key 为 AnchorSlot.id
}

export interface RecenterDragConfig {
  enabled: boolean;               // 默认 true；触达屏幕/目标窗口边界时分段重抓
  edgeMarginPx: number;           // 触发边界距离（物理像素），默认 24 (范围 8 ~ 120)
}

export interface StartupConfig {
  launchOnBoot: boolean;          // 随 Windows 登录自启（HKCU Run），默认 false
  startMinimizedToTray: boolean;  // 启动时静默最小化到系统托盘，默认 false
}

export interface AppProfile {
  version: number;
  activeLayoutId: string;
  layouts?: LayoutPreset[];       // 可选向后兼容字段：多布局坐标表；省略时自动把 pages[].slots[] 迁入 activeLayoutId 布局
  recenterDrag?: RecenterDragConfig; // 可选向后兼容字段：省略时默认 { enabled: true, edgeMarginPx: 24 }
  leftStickCurve: StickCurveConfig;
  rightStickCurve: StickCurveConfig;
  triggerCurve: StickCurveConfig;
  cursorCurve: StickCurveConfig;
  pages: SlotPage[];
  bindings: Record<string, TriggerConfig>; // key 为标准 XInput 键名: "LB"|"RB"|"LS"|"RS"|"A"|"B"|"X"|"Y"|"DPAD_UP"|...
  cursorOverrides?: Record<string, TriggerConfig>; // 光标模式中，层内覆写优先，再查此表与 bindings
  haptics?: HapticsConfig;       // 可选向后兼容字段，省略时按默认柔和盲操震动补齐
  panelSamples?: Array<{ layoutId: string; pos: RelativePoint; rgb: [number,number,number] }>; // 同布局共享切页点的激活态 RGB；首次推杆时校验，失配需回中再试。旧配置保留原切页行为。
  hudPosition?: HudPosition;     // 可选向后兼容字段，默认 "top"；"hidden" 时仅在标定模式强制显示
  startup?: StartupConfig;       // 可选向后兼容字段，默认 { launchOnBoot: false, startMinimizedToTray: false }
}
```

> **多布局兼容与同步规则**：槽位定义与按键映射在所有布局间共享，仅锚点坐标按 `layouts[].coords[slotId]` 隔离。当 `layouts` 存在且命中 `activeLayoutId` 时，引擎以当前布局的坐标表为准；切换布局或保存标定坐标时同步写回 `pages[].slots[]` 以兼容旧版数据。旧版无 `layouts` 的 `profile.json` 加载时自动将现有 `pages[].slots[]` 迁入 `activeLayoutId` 布局，标定结果零丢失。
>
> **屏幕边缘分段重抓（Re-center Drag）护栏**：开启 `recenterDrag.enabled` 时，若拖拽中物理光标距 Resolve 客户区或所在显示器工作区边界小于 `edgeMarginPx`，后端在同一 `CursorLock` 所有者与同一目标窗口内按「`MOUSEUP` → 跳回锚点 → 等待 `handshakeDelayMs` → 命中校验并 `MOUSEDOWN`」续拖；任一子阶段均服从看门狗/失焦/物理鼠标接管立即中断。
>
> **变频连发轴原语（`key_repeat_1d`）规则**：当激活槽位 `kind === "key_repeat_1d"` 时，后端不移动或占用鼠标光标（无需坐标标定），仅沿 `repeatConfig.axis`（默认 `"x"`）读取经死区、Snapback 与响应曲线归一化的单轴输出 `u ∈ [0, 1]`，按 `rateHz = min(60, (minRateHz + (maxRateHz - minRateHz) * u) * scale)` 累积相位并重复通过硬件扫描码发送 `negativeKeys` / `positiveKeys`；首次越过死区时立即触发 1 次（零延迟步进），方向翻转、回中、`lockAxes`、失焦或挂起时立即清空相位并停止连发。校验约束：`negativeKeys`/`positiveKeys` 为非空合法扫描码键名数组，`0.5 <= minRateHz <= maxRateHz <= 60.0`。
>
> **自定义曲线控制点（`controlPoints`）规则**：当 `controlPoints` 非空（最多 4 个控制点，隐含首尾端点 `(0, 0)` 与 `(1, 1)`）时，前后端统一采用 **Fritsch-Carlson 单调三次 Hermite 插值** 计算死区后归一化输出比例 `y(u) ∈ [0, 1]`（保证平滑无过冲且单调非降）；当 `controlPoints` 省略或为空数组时，完全沿用原有 `u^exponent` 指数曲线公式，保证历史配置零回归。

---

## 4. 默认键位模板（适配 Xbox 精英二代背键习惯）

用户固件背键约定：**上排背键 = `LB / RB`**，**下排背键 = `LS / RS`**。

内置槽位在拾取坐标前使用 `calibrated: false`，`pos` 仅为占位。标定后才能从该槽位起手拖拽，亮度环和切页图标也使用分别拾取的坐标。

| 按键 | 默认层行为 | `LS` 按住层（30% 精调档 + 扩展层） | 全屏检视层（长按 `A` 触发 `hold_layer`） |
| :--- | :--- | :--- | :--- |
| **`LB` / `RB`（上排背键）** | 循环切换一级色轮（`Lift / Gamma / Gain / Offset`） | 切换左侧槽位页（如切到「顶栏参数：对比度/色温/色彩增强」） | 锁定防误触 |
| **`LS`（左下背键）** | **按住**：摇杆降速至 30% + 激活 `LS` 组合层 | — | — |
| **`RS`（右下背键）** | **短按**：`Ctrl+D`（单节点对比）<br>**长按**：`Shift+D`（全局对比） | `Ctrl+Home`（重置当前节点）<br>*(可改绑为复位当前单色轮)* | — |
| **`LT` / `RT`（左右扳机）** | 控制当前激活色轮下方的亮度环（`secondaryPos` 水平 `drag_1d`） | 30% 慢速精调当前亮度环 | **扣住 `RT`**：`momentary_toggle` 闪切 `Ctrl+D`（全屏反复对比前后效果，松手自动还原） |
| **右摇杆 / 十字键** | 右摇杆自动切 HDR 面板并拖拽；十字键切换 HDR 分区 | 十字键 `↑/↓` 切上/下片段，`←/→` 切上/下节点 | 锁定防误触 |
| **`Y`** | 短按 `Alt+S`（建 1 节点）/ 长按连建 4 节点 | `Alt+P`（新建并行节点） | — |
| **`B`** | `Ctrl+Z`（撤销） | `Ctrl+Shift+Z`（重做） | — |
| **`X`** | 切换【锚点调色模式】↔【悬浮虚拟光标模式】 | `Shift+H`（蒙版/抠像高亮开关） | — |
| **`A`** | **短按**：`Space` 播放/暂停（光标模式下为鼠标左键）<br>**长按**：进入全屏检视层（`onEnter: Ctrl+F`，`lockAxes: true`，松手自动退全屏） | 光标模式下 = 鼠标中键（吸取/复制调色）；调色模式下可绑 `Ctrl+Shift+W`（浮动示波器） | 维持全屏，松手自动还原 `Ctrl+D`（若按下）并发送 `Ctrl+F` 退出 |
| **`View` / `Menu`** | 长按 `View` 全局挂起/恢复；`Menu` 呼出主配置台 | 预留：`Ctrl+Alt+G` 抓静帧 / `Ctrl+W` 参考划像 | — |

---

## 5. 前后端 IPC 契约（Tauri v2）

### 5.1 前端调用后端（Commands）

| Command 名称 | 入参 | 返回值 | 说明 |
| :--- | :--- | :--- | :--- |
| `get_runtime_state` | 无 | `RuntimeState` | 窗口初始化时拉取当前完整运行状态 |
| `get_profile` | 无 | `AppProfile` | 读取当前生效的配置 JSON |
| `save_profile` | `{ profile: AppProfile }` | `void` | 校验、持久化并热更新后端引擎状态 |
| `reset_default_profile` | 无 | `AppProfile` | 恢复默认精英手柄调色预设 |
| `set_suspended` | `{ suspended: boolean }` | `void` | 手动挂起或恢复映射 |
| `start_coord_pick` | `{ targetId: string, label: string }` | `void` | 进入坐标拾取模式，提示用户点击达芬奇界面目标点 |
| `cancel_coord_pick` | 无 | `void` | 取消当前拾取 |
| `set_telemetry_enabled` | `{ enabled: boolean }` | `void` | 主配置台打开曲线页时开启遥测流，关闭时立刻停流省资源 |
| `restart_as_admin` | 无 | `void` | 触发 UAC 提权重启以解决 UIPI 权限隔离 |
| `check_for_updates` | 无 | `UpdateCheckResult` | 异步检查最新公开 Release，当前版本取自应用包 |
| `open_external_url` | `{ url: string }` | `void` | 校验白名单（仅允许本仓库 `https://github.com/mouwuyunni/xbox-elite2-for-resolve/...`）后调用系统默认浏览器打开外链 |
| `install_update` | 无 | `void` | 读取 updater 签名元数据，限时下载并校验 NSIS 安装包，推送 `update_progress`；确认输入释放后才允许插件安装并交接单实例锁 |
| `export_diagnostics` | 无 | `DiagnosticsReport` | 汇总应用版本、系统与多屏 DPI、Resolve/UIPI 与手柄状态、配置摘要及最近滚动日志，返回可直接粘贴至 GitHub Issue 的诊断报告 |
| `open_logs_dir` | 无 | `void` | 在 Windows 资源管理器中打开 AppData 滚动日志目录 |

```typescript
type UpdateCheckResult = { currentVersion: string; releaseUrl: string } & (
  | { status: "up_to_date"; latestVersion: string }
  | { status: "update_available"; latestVersion: string; publishedAt: string;
      notes: string; downloadUrl: string; hasExeAsset: boolean; assetName: string | null;
      canAutoInstall?: boolean }
  | { status: "no_release" | "error"; message: string }
);
```

后端先查询 GitHub Releases API（或 `tauri-plugin-updater` 的 `latest.json` 元数据）。最新标签按语义化版本比较，`latestVersion` 带 `v` 前缀。发现更新时返回日志、发布日期（YYYY-MM-DD）及首个可下载的 `.exe` 附件；若 `tauri-plugin-updater` 同时检测到带签名的可自动安装更新包，则置 `canAutoInstall: true`。API 限流、超时、响应无效等失败时改查同仓库的网页 `/releases/latest`，跟随重定向从最终的 `/releases/tag/<tag>` 读取版本。网页降级时 `publishedAt` 和 `notes` 为空字符串；降级或无 `.exe` 时 `hasExeAsset` 为 `false`、`assetName` 为 `null`、`downloadUrl` 指向该版本的 Release 页面。网页返回 404 或转到 Release 列表时返回 `no_release`，其余网页失败返回 `error`，两者均附带 Release 列表链接。

### 5.2 后端推送前端（Events）

| Event 名称 | Payload 类型 | 触发时机 |
| :--- | :--- | :--- |
| `state_changed` | `RuntimeState` | 模式切换、色轮/槽位变更、按住层进出、达芬奇焦距变化、手柄连断或权限告警时推送 |
| `telemetry_frame` | `TelemetryFrame` | 仅当 `telemetry_enabled = true` 时按 30Hz 节流推送摇杆输入与映射输出矢量 |
| `coord_picked` | `CoordPickResult` | 标定模式下捕获到物理鼠标点击时回传相对坐标 |
| `watchdog_alert` | `{ code: string, message: string }` | 看门狗强制解锁、手柄断连或宏发送异常时推送轻量提示 |
| `update_progress` | `UpdateProgressEvent` | 调用 `install_update` 下载与安装新版期间持续推送下载字节进度、安装/重启阶段或错误信息 |

### 5.3 核心状态 Payload 定义

```typescript
export interface RuntimeState {
  mode: "idle" | "suspended" | "anchor" | "cursor" | "calibrating";
  isResolveFocused: boolean;
  controllerConnected: boolean;
  uipiMismatch: boolean;
  activePageName: string;          // 如 "一级色轮"
  activeSlotId: string;
  activeSlotLabel: string;         // 如 "Gamma 中灰"
  activeLayerId: string | null;    // 如 "ls_precision" | "fullscreen_inspect" | null
  activeLayerLabel: string | null; // 如 "精调 30%" | "全屏检视"
  activeHints: Array<{ key: string; label: string }>; // 供 HUD 在按住修饰层时动态展示提示
  cursorLockOwner: "none" | "left_stick" | "right_stick" | "trigger";
  isVirtualMouseDown?: boolean;    // 虚拟光标模式下左键按住状态（默认 false），供 cursor-halo 呈现按压缩圈反馈
  activeLayoutId?: string;         // 当前生效布局 ID（如 "default"）
  activeLayoutName?: string;       // 当前生效布局显示名（如 "默认单屏"）
}

export interface TelemetryFrame {
  rawLx: number; rawLy: number;
  outDx: number; outDy: number;
  rawRx: number; rawRy: number;
  rawLt: number; rawRt: number;
  pressedButtons?: string[]; // 当前按下的标准大写键名，例如 ["LB", "A"]。无按键或手柄断连时为 []。
}

export interface CoordPickResult {
  targetId: string;
  relX: number;
  relY: number;
  clientWidth: number;
  clientHeight: number;
}

export interface UpdateProgressEvent {
  stage: "downloading" | "installing" | "restarting" | "error";
  downloadedBytes: number;
  totalBytes: number | null;
  message?: string;
}

export interface DiagnosticsReport {
  generatedAt: string;
  appVersion: string;
  logDir: string;
  summaryText: string;
}
```

---

## 6. 多窗口规格

| Window Label | 尺寸与定位 | 窗口属性 | 显示时机 |
| :--- | :--- | :--- | :--- |
| `main` | `1080x720`（可缩放，居中） | 自定义无边框标题栏（浅/深色双主题） | 点击系统托盘图标或手柄 `Menu` 键唤出，关闭时隐藏至托盘 |
| `hud` | 紧凑胶囊条（约 `360x48px`，按 `Resolve.exe` 所在显示器工作区停靠于底部居中、顶部居中或自定义位置，由 `hudPosition` 控制） | `transparent: true`、`decorations: false`、`alwaysOnTop: true`、`skipTaskbar: true`、**鼠标穿透** | `Resolve.exe` 处于前台且 `hudPosition !== "hidden"` 时显示；`mode === "calibrating"` 时无论停靠配置如何均强制显示 |
| `cursor-halo` | `64x64px` 跟随光标中心 | `transparent: true`、`decorations: false`、`alwaysOnTop: true`、`skipTaskbar: true`、**鼠标穿透** | 仅在 `mode === "cursor"` 时由后端通过 `SetWindowPos` 贴合光标移动显示 |
