# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（应用显示名：`XD Resolve`）
* **当前阶段**：`已完成 P2-A 增强、pressedButtons 遥测与 3D 实时透视图复核打磨并推送 origin/main，暂不打 Tag 发版，待用户完成达芬奇实机验收清单`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` 锁定（已含 Phase 4 Batch 1–3 与 Phase 5 全部契约）。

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
- [x] `src/styles/`：落地 Material 3 Expressive 浅/深色双主题 Tonal Token、全局透明安全基线与 Framer Motion 空间弹簧预设
- [x] `src/windows/hud/`：极简无边框透明穿透状态条（适配 `360×48px`，展示模式徽章、激活色轮、按住修饰层动态键位提示、光标锁指示、标定提示与 UIPI/看门狗告警态）
- [x] `src/windows/halo/`：64×64px 虚拟光标光环（带呼吸光晕、中心准星微点、弹簧状态缩放与精调层内环反馈）
- [x] `src/windows/main/`（P2-A 外壳）：自定义无边框标题栏（连笔 XD 徽标、浅/深色切换、拖动区、最小化/托盘隐藏、实时连接与挂起切换）+ 可折叠 Navigation Rail（含快捷标定 FAB 与左下角版本/检查更新/更新日志卡片）+ 4 视图 Bento Grid
- [x] `src/windows/main/`（P2-B 业务流）：完整多点坐标标定闭环（主锚点/亮度环/复位点/切页图标拾取写入、整页同步切页图标、连续引导标定、单槽位灵敏度调节）、4 轴 6 参数曲线滑块编辑 + 预设 + 双摇杆/双扳机 30Hz 遥测、配置 JSON 导出/导入/恢复默认与全局 Toast 反馈

### Phase 3：联调与达芬奇实机打磨（已完成）
- [x] 为主窗口补齐标题栏权限，标定期间向 HUD 传递目标点位名称
- [x] 前后端 IPC 联调与坐标拾取闭环验证
- [x] 达芬奇单屏实测：一级色轮 + 亮度环 + `LS` 精调层 + 虚拟光标光环 + `Ctrl+F` 全屏 `RT` 闪切 `Ctrl+D` 对比 + 看门狗（实机验收通过）
- [x] 完成 v0.1.0 六项总体代码审阅并完成前后端全部 P0/P1/P2 整改合流（v0.1.1）

### Phase 4：进阶能力与 V2 扩展池（已完成，已合流发版 `v0.2.1`）
- [x] 后端检查更新 IPC 与前端接入：`check_for_updates` 支持 API + 403/超时网页重定向降级；`v0.1.4` 统一 `XD Resolve` 显示名并发布
- [x] Batch 1（v0.1.2）：XInput 盲操微震、多屏 HUD 停靠、虚拟左键按压缩圈与混合宏保序
- [x] Batch 2（v0.1.3）：多布局坐标预设与 v1 无损迁移、手柄快捷切布局同步配置台、屏幕边缘分段重抓（Re-center Drag）
- [x] Batch 3-A（v0.2.1）：可视化键位映射、多步宏（键盘录制 / 达芬奇常用预设 / 32 步与扫描码强校验）与槽位页/工具管理器（多布局坐标同步）
- [x] Batch 3-B（v0.2.1）：无需标定的 `key_repeat_1d` 变频扫描码组合键原语（0.5 ~ 60 Hz）+ `controlPoints` Fritsch–Carlson 单调三次 Hermite 自定义曲线与 SVG 拖拽编辑

### Phase 5：开源产品化与自动更新体系（已完成，已发 `v0.2.0` / `v0.2.1`）
- [x] Batch 5-A：受白名单保护的 `open_external_url`、Ed25519 签名 NSIS 自动更新（`install_update` + `update_progress`）与 GitHub Actions 自动构建发布 CI
- [x] Batch 5-B：「随 Windows 启动」「启动时最小化到托盘」偏好 + 1 MiB × 3 滚动日志与一键导出脱敏诊断报告 / 打开日志目录
- [x] Batch 5-C：首次启动 3 步引导（`OnboardingModal`）+ 开源门面（`README.md`、`LICENSE`、Issue 模板），已完成前端代码审阅并修复 4 处细节隐患

---

## 下一步交接入口（可直接复制给对应 AI）

### 后端合流与实机验收

- [x] Codex 已补齐键位映射页所需的 16 键按压遥测。
- [x] 反重力接入 `pressedButtons` 并在 `BindingsView` 顶部完成可折叠 Xbox 精英二代半透明 3D 线框透视图、引导线说明卡片与实时硬件按压动效面板，并完成复核细节加固（子层宿主键维持提示与默认层继承回退展示、实机 `macro_pick::` 的 `Esc` 监听隔离）后推送 `origin/main`（实机前台组合键高亮、松开回弹与断连清空待手柄上机复核）。
- [x] Codex 已修补后端审计的 3 项 P0 和 9 项 P1，并完成 Windows 自动化回归。
- [x] 反重力合入 `codex/backend-input-safety`，核对前端导入校验与 SPEC 新上限的提示，按现有流程构建签名包、更新版本并发布 `v0.2.2`。IPC Command、Event 与 JSON 字段保持兼容。
- [x] 反重力完成前端 P2-A 体验与性能增强包（P2-1 多步宏 `clickPoint` 屏幕拾取与槽位坐标复用、P2-2 单槽位灵敏度 `0.2×~2.5×` 精细调节、P2-4 多布局重命名与新手背键引导重开入口、P2-5 穿透浮窗按需懒加载拆包与零空闲动画唤醒），已复核并推送 `origin/main`（暂不打标签发版）。
- [ ] 用户在新版执行[实机功能测试清单](docs/MANUAL_ACCEPTANCE.md)。重点验证精确式触摸板与手柄同帧接管、实际 Resolve 全屏窗口、混合 DPI、UAC 与签名 NSIS 交接。
- 后端审计的 3 项 P2（遥测队列、日志轮转失败、手动下载链接提示）和前端 P2-3（贴合个人习惯的时间线剪辑预设）留待实操反馈后统一发版。


---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-02 | Antigravity | 完成 P2-A + `pressedButtons` + 3D 实时透视图代码复核并修复 2 处细节后统一推送 `origin/main`（未修改 `src-tauri/` 任何文件，无跨端 IPC 契约改动，暂不打标签发版）：① **子层宿主键与默认层继承语义对齐**（`controllerDiagramUtils.ts`、`ControllerDiagramPanel.tsx`、`BindingsView.tsx`）：严格对齐 `trigger.rs` 真实查表优先级，子层宿主键（如 `LS`、`A`）按住期间显示 `维持本层 · 松手退出...`（点击宿主键直达其修饰层定义），子层内同时存在的光标覆写一并展示，未单独覆写键显示 `继承` 默认层动作，修正虚拟光标层右摇杆/扳机轴空闲提示；② **实机 `macro_pick::` 坐标拾取 `Esc` 隔离加固**（`calibrationUtils.ts`、`useCalibrationSession.ts`、`BindingEditModal.tsx`、`MacroStepEditor.tsx`）：补充 `isMacroCoordPickActive` 与 `MACRO_PICK_DISPLAY_LABEL` 双重判定，消除实机 `activeSlotId` 非 `macro_pick::` 时对监听注册顺序的隐式依赖，并在发起屏幕拾取时自动退出键盘录制态。已知遗留：`docs/MANUAL_ACCEPTANCE.md` 实机验收与 P2-3 剪辑预设待用户实操后统一汇总发版。下一棒建议：用户继续完成达芬奇实机测试并反馈微调项。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Vite SSR 逻辑断言（`DIAGRAM_INHERITANCE_AND_MACRO_ESC_VERIFIED`）全部通过；连同 `40f3d3b`、`9e93795` 一并推送 `origin/main`（无 Tag）。 |
| 2026-12-02 | Antigravity | 在 `BindingsView` 顶部落地可折叠 **Xbox 精英二代半透明 3D 线框透视示意图 + 引导线说明 + 实时按压动效面板**（未修改 `src-tauri/` 任何文件，未改 IPC 契约，沿用 `docs/SPEC.md` §5.3 `pressedButtons?: string[]`）：① **IPC 与 Mock 对齐**（`src/ipc/types.ts`、`src/ipc/mock.ts`、`src/components/MockControlBar.tsx`）：对齐可选 `pressedButtons?: string[]` 并在缺失/断连时安全回退 `[]`，Mock 遥测流支持扳机迟滞、自动演示与手选按键模拟；② **纯矢量 3D 线框与实时按压动效**（新增 `controllerDiagramUtils.ts`、`EliteControllerSvg.tsx`、`ControllerDiagramPanel.tsx`，更新 `src/styles/theme.css`、`src/components/Icons.tsx`）：X-Ray 透视 4 枚金属背键（`P3=LB`、`P1=RB`、`P4=LS`、`P2=RS`）并与对应正面按键及说明卡片三点同步发光微弹；`LT/RT` 线性液态填充、下压位移与动态死区刻度；`LS/RS` 双层 3D 视差倾倒、死区环与按压同心波纹；对称引导线覆盖全部 16 键及摇杆推拉功能，动态直读 `draft` 草稿；③ **跟随实机按住层与防打扰护栏**（`BindingsView.tsx`、`MainWindow.tsx`）：仅在「按键与宏页且示意图展开」时通过 `useTelemetry` 开启 30Hz 遥测，折叠状态持久化至 `localStorage`；支持「跟随实机按住层」自动切换/松手弹回与手动锁层查看，实机按键不弹窗、鼠标点击热区或卡片打开 `BindingEditModal`。已知遗留：待实机手柄核对配置台前台多键组合高亮、长按入层时机、松开回弹及断连清空表现。下一棒建议：在真机上联调实测并连同近期前端 P2-A 变更一并复核。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Vite SSR 逻辑断言（`CONTROLLER_DIAGRAM_ALL_CHECKS_PASSED`）覆盖缺失 `pressedButtons` 回退、P1–P4 映射、直连/长按修饰层检测、草稿摘要与 Mock 模拟均通过；已提交本地 `main`（暂不推送/发版）。 |
| 2026-12-02 | Codex | 在 `docs/SPEC.md` §5.3 和 `state/runtime.rs` 为 IPC 遥测帧新增可选 `pressedButtons`。`input/xinput.rs` 复用当前按键掩码与扳机迟滞，`backend.rs` 在断连时清空掩码，仅在 30Hz 推送时生成键名列表。下一棒接入前端动效并进行手柄实测。 | `cargo fmt --check`、`cargo check`、`cargo test` 通过（78/78），涵盖组合键、全部键名、扳机阈值及旧帧兼容。 |
| 2026-12-02 | Antigravity | 完成前端 P2-A 体验与性能增强包（未修改 `src-tauri/` 任何文件，无跨端 IPC 契约改动，暂不升版打标签）：① **P2-1**（`MacroStepEditor.tsx`、`BindingEditModal.tsx`、`BindingsView.tsx`、`useCalibrationSession.ts`、`calibrationUtils.ts`、`MainWindow.tsx`）：为 `clickPoint` 宏步骤新增「屏幕拾取」（复用 `macro_pick::` 前缀）与当前布局已标定槽位坐标下拉复用，`useCalibrationSession` 自动忽略 `macro_pick::` 不弹警告，弹窗内展示醒目等待状态条且按 `Esc` 仅取消本次拾取不关窗，关闭弹窗或切页自动 `cancelCoordPick`；② **P2-2**（新增 `SlotSensitivityControl.tsx`，更新 `CalibrationView.tsx`、`SlotManagerSection.tsx`、`calibrationUtils.ts`）：单槽位灵敏度升级为 `0.2× ~ 2.5×`（步进 `0.05×`）滑块/微调 + `0.4×/0.7×/1.0×/1.5×` 快捷档，支持外部导入最高 `16×` 正常回显；③ **P2-4**（`CalibrationView.tsx`、`calibrationUtils.ts`、`NavRail.tsx`、`MainWindow.tsx`、`Icons.tsx`）：支持重命名所有布局（含内置布局），侧边导航栏底部卡片新增「上手与背键引导」重开入口；④ **P2-5**（`src/main.tsx`、`src/ipc/runtime.ts`、`src/ipc/mock.ts`、`src/ipc/client.ts`、`src/ipc/index.ts`、`MockControlBar.tsx`、`CursorHaloWindow.tsx`、`HudWindow.tsx`）：按 `windowLabel` 改用 `React.lazy` 独立拆包（`CursorHaloWindow` 2.89 kB、`HudWindow` 9.46 kB，与 `MainWindow` 210 kB 隔离），`MockBackendEngine` 改为仅在 `isMockMode() === true` 时惰性实例化，实机非激活态直接卸载 `CursorHaloWindow` / `HudWindow` 动画节点消除后台帧唤醒。已知遗留：后端 3 项 P2 与其余前端体验项待实操反馈；下一棒由用户/团队复核 `origin/main` 变更后决定是否合流发版。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；自动化校验脚本（`P2A_ALL_VERIFICATIONS_PASSED`）覆盖 Vite 拆包隔离、实机零 Mock 实例化与零空闲动画渲染、`macro_pick::` 闭环、灵敏度钳制与 `16×` 回显、多布局重命名及引导入口全部通过；已提交推送 `origin/main`。 |
| 2026-12-02 | Antigravity | 合流 `codex/backend-input-safety` 并发布 `XD Resolve v0.2.2`（无跨端 IPC 契约变更，未修改 `src-tauri/src/` 任何 Rust 源码）：在 `src/ipc/validateProfile.ts` 补齐 `SPEC.md` §3.3 新增安全上限（`releaseDebounceMs ≤ 300`、`snapbackWindowMs ≤ 150`、`handshakeDelayMs ≤ 60`、`maxSpeedPxPerSec ≤ 10000`、`sensitivityScale ≤ 16`）；将 `package.json`、`package-lock.json`、`src/config/release.ts`（新增 `v0.2.2` 更新日志）、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 与 `Cargo.lock` 统一升级至 `0.2.2`，提交推送 `origin/main` 与 `v0.2.2` 标签触发 GitHub Actions 云端测试与签名构建发布。已知遗留：后端 3 项 P2 与前端 5 项 P2 体验补强留待长期实操反馈；下一棒由用户参照 `docs/MANUAL_ACCEPTANCE.md` 进行达芬奇实机验收。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Vite SSR 安全上限与 CI 更新日志提取校验（`RELEASE_V022_AND_BOUNDS_VERIFIED`）通过；已推送 `origin/main` 与 `v0.2.2`。 |
