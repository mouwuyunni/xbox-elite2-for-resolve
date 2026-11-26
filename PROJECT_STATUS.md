# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 1 · P1-A 已完成，待接入 P1-B 平台适配`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` v0.1 锁定。

---

## 里程碑追踪

### Phase 0：工程初始化（已完成）
- [x] 完成 `AGENTS.md`、`docs/SPEC.md`、`PROJECT_STATUS.md` 开仓文档
- [x] 初始化 Tauri v2 + React 19 + TypeScript + Tailwind CSS + Framer Motion 脚手架
- [x] 配置多窗口（`main` / `hud` / `cursor-halo`）与系统托盘清单（`tauri.conf.json`）

### Phase 1：后端核心调色引擎（Codex 负责 `src-tauri/`）
- [x] `input/curve.rs`：径向死区、指数曲线、满偏速度换算与 Snapback 回弹滤波
- [ ] `input/`：XInput 1.4 250Hz 轮询、扳机边沿、拖拽回中消抖与重新起手
- [ ] `resolve/`：`Resolve.exe` 前台检测、Per-Monitor DPI V2、相对客户区坐标换算与 UIPI 权限检查
- [ ] `output/`：`SendInput` 相对位移拖拽、硬件扫描码组合键与串行宏、滚轮原语、强制 `MOUSEUP` 看门狗
- [x] `state/`：状态机、单光标抢占锁、4 种触发器、默认精英二代配置及 AppData JSON 持久化
- [x] P1-A 单测：配置与 IPC payload、曲线和 Snapback、抢占和安全释放、全屏检视层嵌套释放
- [ ] `commands.rs`：实现 `docs/SPEC.md` 第 5 节全部 Commands、Events 与坐标拾取钩子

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

### 给 Codex 的 P1-B 交接入口
> 接入 XInput 轮询、Resolve 前台及 UIPI 检测与 SendInput 执行器。以同一单调时钟向状态机送入按键边沿和定时更新，按顺序消费抽象动作。轴抢占时取消旧握手、位移和消抖，保留该轴 Snapback 屏蔽窗，并等待下一次起手。看门狗动作优先取消待发送输出并补发鼠标与修饰键释放。
> 使用系统 AppData 下的应用目录接入配置读写。坐标拾取后设置 `calibrated: true`，分别保存亮度环和面板切页坐标。按 `docs/SPEC.md` 第 5 节接入 Commands、Events 和遥测节流。

### 给反重力的首轮指令入口
> 请先阅读 `AGENTS.md`、`docs/SPEC.md` 和 `PROJECT_STATUS.md`。当前进入 Phase 2：
> 1. 在 `src/` 下搭建 React + TypeScript + Tailwind CSS + Framer Motion 多窗口入口（`main` / `hud` / `cursor-halo`），并先依据 `docs/SPEC.md` 第 5 节实现强类型 IPC 封装与本地 Mock 模拟器（方便脱离后端独立调试所有状态）。
> 2. 严格遵循 `AGENTS.md` 第 3 节的 Material 3 Expressive 深色无边框规范（`#121316` / `#16171A` / `#1E1F22` / `#282A2E` / `#3B82F6`、Navigation Rail、Bento Grid、弹簧动效）完成三套界面。
> 3. 严禁修改 `src-tauri/` 目录，完成后更新 `PROJECT_STATUS.md`。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-11-27 | Codex | 完成 P1-A。`src-tauri/src/input/curve.rs` 实现死区、指数曲线及 Snapback，`state/{profile,runtime,machine,trigger}.rs` 实现默认预设、配置持久化、IPC 数据模型、状态机及触发器，两个 `mod.rs` 注册模块。`docs/SPEC.md` 第 3–4 节补充可选配置字段 `onHoldLayer`、`cursorOverrides`、`calibrated`，兼容旧配置，第 5 节的 Commands、Events 和运行态 payload 契约保持原样。应用失焦时立即请求释放物理输入，检视快捷键的跨失焦恢复留待具备目标窗口身份的执行器处理。下一棒接入 Win32 适配、坐标标定和动作执行。 | `cargo check --locked`、`cargo test --locked`、`cargo clippy --locked --tests` 通过，21 个单元测试全部通过。Cargo 仍提示预留的 `windows` 依赖尚未使用。 |
| 2026-11-27 | Codex | 完成 Phase 0。`index.html` 与 `src/main.tsx` 共用空白 React 入口，按 `#main`、`#hud`、`#cursor-halo` 区分窗口。根目录包含 Vite、TypeScript、npm 锁文件与忽略规则；`src-tauri/` 包含 Cargo 配置与锁文件、三窗口及托盘配置、DPI 清单，以及 `src/{input,output,resolve,state}/` 和 `commands.rs`。IPC 契约无变更。下一棒可从 Phase 1 输入滤波与单元测试开始。 | `npm run build`、`cargo check --locked`、`cargo test --locked` 通过（0 个测试，预留的 `windows` 依赖有未使用警告）。Windows 启动实测主窗 1080×720、HUD 360×48、光环 64×64；两浮窗隐藏、置顶、穿透，三窗均为 Per-Monitor V2。本机 Rust 工具链位于 `E:\AI\Workspace\Codex\Data\tauri-toolchain`，验证时使用其 `cargo` 和 `rustup` 子目录作为对应 HOME，并将 `cargo\bin` 加入当前终端 PATH。 |
| 2026-11-27 | Architect | 确立技术栈（Tauri v2）、原语架构、精英二代默认键位与三份开仓规范文档 | 文档就绪 |
