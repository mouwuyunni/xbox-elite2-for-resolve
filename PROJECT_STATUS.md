# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 1 已完成，待进入 Phase 2 前端界面与联调`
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

### Phase 2：前端 M3 Expressive UI 与透明浮窗（反重力负责 `src/`）
- [ ] `src/ipc/`：依据 `docs/SPEC.md` 建立完整 TypeScript 类型定义与离线 Mock 切换开关（支持无后端预览）
- [ ] `src/styles/`：落地 Material 3 Expressive 深色 Token（`#121316` / `#16171A` / `#1E1F22` / `#282A2E` / `#3B82F6`）
- [ ] `src/windows/hud/`：极简无边框透明穿透状态条（展示当前模式、激活色轮、按住修饰层时的动态键位提示、UIPI 告警条）
- [ ] `src/windows/halo/`：64×64px 虚拟光标光环（带弹簧缩放与左/中键点击反馈）
- [ ] `src/windows/main/`：可折叠 Navigation Rail + Bento Grid 主配置台（曲线参数调节、坐标标定引导、键位总览与系统状态卡片）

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

### 给反重力的 Phase 2 交接入口

> 在 `src/` 实现 `#main`、`#hud`、`#cursor-halo` 三套 M3 Expressive 界面。按 `docs/SPEC.md` 第 5 节创建类型、Tauri IPC 封装和离线 Mock。窗口启动时先订阅 `state_changed`，再调用 `get_runtime_state` 获取快照。
>
> 主配置台按 `get_profile`、`save_profile` 和 `reset_default_profile` 管理配置。调用 `start_coord_pick` 时传入 `targetId` 与 `label`，收到 `coord_picked` 后写入对应的坐标字段并保存配置。拾取主锚点后设置 `calibrated: true`，亮度环、复位与切页坐标分别保存。用 `mode === "calibrating"` 同步拾取进度，支持调用 `cancel_coord_pick`。
>
> 曲线页启用 `set_telemetry_enabled` 并监听 `telemetry_frame`，离开曲线页时关闭。通过 `uipiMismatch` 和 `watchdog_alert` 显示权限或安全提示。HUD 和光环的显示、穿透及跟随由后端负责，前端根据状态渲染内容。实机标定、全屏 A/RT 与不同 DPI 的表现放在 Phase 3 验证。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-11-27 | Codex | 完成 P1-B。`input/xinput.rs` 接入 XInput 1.4 和高精度时钟，`resolve/` 接入前台、DPI、UIPI 与物理输入，`output/win32.rs` 和 `backend.rs` 执行状态机动作并管理看门狗。`commands.rs`、`lib.rs`、`windows_ui.rs` 和 `capabilities/default.json` 接入 IPC、三窗口和托盘。IPC 名称、字段和类型沿用 `docs/SPEC.md`。失焦时释放输入并清空待执行宏，取消可能触发反向切换的快捷键。反重力可按上方交接入口推进 Phase 2。 | `cargo check --locked`、`cargo test --locked`、`cargo clippy --locked --all-targets -- -D warnings` 通过，28 个单测全部通过。Windows WebView2 冒烟验证了启动时状态与配置读取、标定进退、挂起与恢复、看门狗事件、遥测限速和停流。测试时未连接手柄且 Resolve 未运行，真实手柄插拔、HDR 和全屏 A/RT、物理标定点击、跨 DPI 光环与 UAC 提权待实机联调。 |
| 2026-11-27 | Codex | 完成 P1-A。`src-tauri/src/input/curve.rs` 实现死区、指数曲线及 Snapback，`state/{profile,runtime,machine,trigger}.rs` 实现默认预设、配置持久化、IPC 数据模型、状态机及触发器，两个 `mod.rs` 注册模块。`docs/SPEC.md` 第 3–4 节补充可选配置字段 `onHoldLayer`、`cursorOverrides`、`calibrated`，兼容旧配置，第 5 节的 Commands、Events 和运行态 payload 契约保持原样。应用失焦时立即请求释放物理输入，检视快捷键的跨失焦恢复留待具备目标窗口身份的执行器处理。下一棒接入 Win32 适配、坐标标定和动作执行。 | `cargo check --locked`、`cargo test --locked`、`cargo clippy --locked --tests` 通过，21 个单元测试全部通过。Cargo 仍提示预留的 `windows` 依赖尚未使用。 |
| 2026-11-27 | Codex | 完成 Phase 0。`index.html` 与 `src/main.tsx` 共用空白 React 入口，按 `#main`、`#hud`、`#cursor-halo` 区分窗口。根目录包含 Vite、TypeScript、npm 锁文件与忽略规则；`src-tauri/` 包含 Cargo 配置与锁文件、三窗口及托盘配置、DPI 清单，以及 `src/{input,output,resolve,state}/` 和 `commands.rs`。IPC 契约无变更。下一棒可从 Phase 1 输入滤波与单元测试开始。 | `npm run build`、`cargo check --locked`、`cargo test --locked` 通过（0 个测试，预留的 `windows` 依赖有未使用警告）。Windows 启动实测主窗 1080×720、HUD 360×48、光环 64×64；两浮窗隐藏、置顶、穿透，三窗均为 Per-Monitor V2。本机 Rust 工具链位于 `E:\AI\Workspace\Codex\Data\tauri-toolchain`，验证时使用其 `cargo` 和 `rustup` 子目录作为对应 HOME，并将 `cargo\bin` 加入当前终端 PATH。 |
| 2026-11-27 | Architect | 确立技术栈（Tauri v2）、原语架构、精英二代默认键位与三份开仓规范文档 | 文档就绪 |
