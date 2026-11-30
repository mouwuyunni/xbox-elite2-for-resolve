# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 2 已全部完成，待进入 Phase 3 前后端联调与达芬奇实机打磨`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` v0.1 锁定。

---

## 里程碑追踪

### Phase 0：工程初始化（已完成）
- [x] 完成 `AGENTS.md`、`docs/SPEC.md`、`PROJECT_STATUS.md` 开仓文档
- [x] 初始化 Tauri v2 + React 19 + TypeScript + Tailwind CSS + Framer Motion 脚手架
- [x] 配置多窗口（`main` / `hud` / `cursor-halo`）与系统托盘清单（`tauri.conf.json`）

### Phase 1：后端核心调色引擎（已完成）
- [x] `input/curve.rs`：径向死区、指数曲线、满偏速度换算与 Snapback 回弹滤波
- [x] `input/`：XInput 1.4 250Hz 轮询、扳机边沿、拖拽回中消抖与重新起手
- [x] `resolve/`：`Resolve.exe` 前台检测、Per-Monitor DPI V2、相对客户区坐标换算、UIPI 权限检查及提权重启
- [x] `output/`：`SendInput` 亚像素累积拖拽、硬件扫描码组合键与串行宏、滚轮原语、强制输入释放看门狗
- [x] `state/`：状态机、单光标抢占锁、4 种触发器、默认精英二代配置及 AppData JSON 持久化
- [x] P1-A 单测：配置与 IPC payload、曲线和 Snapback、抢占和安全释放、全屏检视层嵌套释放
- [x] `commands.rs`、`lib.rs`：注册第 5 节全部 9 个 Commands 和 4 类 Events，接入 Raw Input 坐标拾取
- [x] `windows_ui.rs`：托盘显示和隐藏配置台、挂起和恢复、安全退出，以及不激活前台的穿透浮窗
- [x] P1-B 验收：原生 IPC 冒烟通过，单测覆盖摇杆归一化与扳机边沿、抢占后回中、负坐标和亚像素累积

### Phase 2：前端 M3 Expressive UI 与透明浮窗（已完成）
- [x] `src/ipc/`：依据 `docs/SPEC.md` 建立完整 TypeScript 类型定义、9 Commands + 4 Events 封装与离线 Mock 切换开关（支持无后端预览与跨标签页同步）
- [x] `src/styles/`：落地 Material 3 Expressive 深色 Token（`#121316` / `#16171A` / `#1E1F22` / `#282A2E` / `#3B82F6`）、全局透明安全基线与 Framer Motion 弹簧预设
- [x] `src/windows/hud/`：极简无边框透明穿透状态条（适配 `360×48px`，展示模式徽章、激活色轮、按住修饰层动态键位提示、光标锁指示、标定提示与 UIPI/看门狗告警态）
- [x] `src/windows/halo/`：64×64px 虚拟光标光环（带呼吸光晕、中心准星微点、弹簧状态缩放与精调层内环反馈）
- [x] `src/windows/main/`（P2-A 外壳）：自定义深色无边框标题栏（拖动区、最小化/托盘隐藏、实时连接与挂起切换）+ 可折叠 Navigation Rail + 4 视图 Bento Grid 占位框架与实时只读数据接通
- [x] `src/windows/main/`（P2-B 业务流）：完整多点坐标标定闭环（主锚点/亮度环/复位点/切页图标拾取写入、整页同步切页图标、连续引导标定、单槽位灵敏度调节）、4 轴 6 参数曲线滑块编辑 + 预设 + 双摇杆/双扳机 30Hz 遥测、配置 JSON 导出/导入/恢复默认与全局 Toast 反馈

### Phase 3：联调与达芬奇实机打磨
- [ ] 前后端 IPC 联调与坐标拾取闭环验证
- [ ] 达芬奇单屏实测：一级色轮 + 亮度环 + HDR 切页 + `Ctrl+F` 全屏 `RT` 闪切 `Ctrl+D` 对比
- [ ] 手感参数调优（默认 `exponent`、`releaseDebounceMs`、`snapbackWindowMs`、`handshakeDelayMs`）

### Phase 4：V2 扩展池（按需拉取）
- [ ] 可视化贝塞尔响应曲线编辑器 + 实时摇杆矢量遥测仪表盘
- [ ] 多布局坐标预设（默认 / 开画廊 / 开浮动示波器）
- [ ] 屏幕边缘分段重抓（Re-center Drag）
- [ ] 可视化自定义宏与槽位页编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### 进入 Phase 3 联调与实机打磨的准备工作

> Phase 1（后端）与 Phase 2（前端）均已完工，前后端可直接合流启动 Tauri 桌面端并连接 Xbox 精英二代手柄 + DaVinci Resolve 进行实机验证。
>
> **联调前小修（请 Codex 在 `src-tauri/` 侧补齐）**：
> 1. 在 `src-tauri/capabilities/default.json` 为 `main` 窗口补充无边框标题栏所需权限：`core:window:allow-start-dragging`、`core:window:allow-minimize`、`core:window:allow-close`、`core:window:allow-hide`（避免点击自定义标题栏拖动/最小化/关闭至托盘被 Tauri v2 ACL 拦截）。
> 2. 确认标定模式期间 `hud` 窗口的 `activeSlotLabel` 显示：目前后端 `runtime_state()` 仍回传当前选中的槽位名而非 `calibration.label`（主窗内前端已通过本地 `pendingPick` 展示精确目标点名称，如希望 HUD 浮窗也同步显示 `start_coord_pick` 传入的 `label`，可在 `state/machine.rs` 的 `runtime_state()` 中于 `Calibrating` 分支优先输出 `calibration.label`）。
>
> **实机验收清单**：
> - 连接精英二代手柄 → 启动 Tauri → 在「手感与遥测」页确认 30Hz 双摇杆与 LT/RT 数值实时响应；
> - 在「坐标标定」页使用「连续标定」拾取一级色轮（Lift/Gamma/Gain/Offset）、亮度环、HDR 面板切页图标并同步整页；
> - 切回 Resolve 实测：摇杆调色、LT/RT 亮度环、`LS` 30% 精调层 + HUD 动态提示、`X` 虚拟光标 + 64×64 光环、长按 `A` 全屏 + `RT` 闪切 `Ctrl+D` 对比、失焦/物理鼠标接管看门狗自动释放。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-11-30 | Antigravity | 完成 P2-B（Phase 2 全部收官）。新增 `src/components/Toast.tsx` 与 `src/windows/main/calibrationUtils.ts`，完善 `CalibrationView.tsx` 多点坐标拾取闭环（主锚点/亮度环/复位点/切页图标、`coord_picked` 自动写入保存、整页同步切页图标、连续引导标定、单槽位灵敏度调节与 ESC 取消）；完善 `TuningView.tsx` 4 轴 6 参数 M3 滑块编辑、3 组手感预设、响应曲线实时输入点叠加、双摇杆矢量靶盘 + 双扳机进度条及恢复出厂预设；增强 `BindingsView.tsx` 实时检索与背键标签；增强 `DashboardView.tsx` 配置 JSON 导出/导入与重置；完善 `MainWindow.tsx` 标定队列与全局 Toast 调度。未改动 IPC 契约及 `src-tauri/` 任何文件。遗留给 Codex/Phase 3：`capabilities/default.json` 需为 `main` 补齐 `core:window:allow-*` 权限，且建议 `machine.rs` 在 `Calibrating` 态于 `activeSlotLabel` 透传 `calibration.label` 供 HUD 展示。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，产物 `dist/` 构建成功。 |
| 2026-11-27 | Antigravity | 完成 P2-A。`src/ipc/` 实现对齐 `docs/SPEC.md` 的全量 TypeScript 类型、9 Commands + 4 Events 封装及带跨标签页同步的离线 Mock 引擎；`src/styles/` 落地 M3 Expressive 深色无边框色阶与 Framer Motion 弹簧预设，并确保全局 `html/body/#root` 保持透明；`src/windows/hud/` 与 `src/windows/halo/` 实现适配 `360×48` 与 `64×64` 的透明浮窗；`src/windows/main/` 与 `src/main.tsx` 实现无边框标题栏、可折叠 Navigation Rail 与 4 视图 Bento 骨架（已接通 `RuntimeState`、`AppProfile` 与遥测启停）。未改动 IPC 契约及 `src-tauri/` 任何文件。遗留事项：无边框标题栏原生拖动/最小化/隐藏需 Codex 后续在 `capabilities/default.json` 为 `main` 补齐 `core:window:allow-*` 权限；下一棒进入 P2-B 补齐标定拾取写入与曲线编辑交互。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，产物 `dist/` 构建成功。 |
| 2026-11-27 | Codex | 完成 P1-B。`input/xinput.rs` 接入 XInput 1.4 和高精度时钟，`resolve/` 接入前台、DPI、UIPI 与物理输入，`output/win32.rs` 和 `backend.rs` 执行状态机动作并管理看门狗。`commands.rs`、`lib.rs`、`windows_ui.rs` 和 `capabilities/default.json` 接入 IPC、三窗口和托盘。IPC 名称、字段和类型沿用 `docs/SPEC.md`。失焦时释放输入并清空待执行宏，取消可能触发反向切换的快捷键。反重力可按上方交接入口推进 Phase 2。 | `cargo check --locked`、`cargo test --locked`、`cargo clippy --locked --all-targets -- -D warnings` 通过，28 个单测全部通过。Windows WebView2 冒烟验证了启动时状态与配置读取、标定进退、挂起与恢复、看门狗事件、遥测限速和停流。测试时未连接手柄且 Resolve 未运行，真实手柄插拔、HDR 和全屏 A/RT、物理标定点击、跨 DPI 光环与 UAC 提权待实机联调。 |
| 2026-11-27 | Codex | 完成 P1-A。`src-tauri/src/input/curve.rs` 实现死区、指数曲线及 Snapback，`state/{profile,runtime,machine,trigger}.rs` 实现默认预设、配置持久化、IPC 数据模型、状态机及触发器，两个 `mod.rs` 注册模块。`docs/SPEC.md` 第 3–4 节补充可选配置字段 `onHoldLayer`、`cursorOverrides`、`calibrated`，兼容旧配置，第 5 节的 Commands、Events 和运行态 payload 契约保持原样。应用失焦时立即请求释放物理输入，检视快捷键的跨失焦恢复留待具备目标窗口身份的执行器处理。下一棒接入 Win32 适配、坐标标定和动作执行。 | `cargo check --locked`、`cargo test --locked`、`cargo clippy --locked --tests` 通过，21 个单元测试全部通过。Cargo 仍提示预留的 `windows` 依赖尚未使用。 |
| 2026-11-27 | Codex | 完成 Phase 0。`index.html` 与 `src/main.tsx` 共用空白 React 入口，按 `#main`、`#hud`、`#cursor-halo` 区分窗口。根目录包含 Vite、TypeScript、npm 锁文件与忽略规则；`src-tauri/` 包含 Cargo 配置与锁文件、三窗口及托盘配置、DPI 清单，以及 `src/{input,output,resolve,state}/` 和 `commands.rs`。IPC 契约无变更。下一棒可从 Phase 1 输入滤波与单元测试开始。 | `npm run build`、`cargo check --locked`、`cargo test --locked` 通过（0 个测试，预留的 `windows` 依赖有未使用警告）。Windows 启动实测主窗 1080×720、HUD 360×48、光环 64×64；两浮窗隐藏、置顶、穿透，三窗均为 Per-Monitor V2。本机 Rust 工具链位于 `E:\AI\Workspace\Codex\Data\tauri-toolchain`，验证时使用其 `cargo` 和 `rustup` 子目录作为对应 HOME，并将 `cargo\bin` 加入当前终端 PATH。 |
