# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（应用显示名：`XD Resolve`）
* **当前阶段**：已完成 `v0.2.6` 前后端双端联合审阅（Codex 6 项后端修复逐行通过，并补齐 2 处前端协同收口：`MainWindow` 布局新建/删除/重命名异步返回与跨布局 `panelSamples` 重载对齐、`validateProfile.ts` `cursorOverrides`/`panelSamples` 显式 `null` 兼容），`npm run build` 零报错通过；待用户决定直接合流发版 `v0.2.6` 或结合 GPT 拓展建议排期。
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

- [x] 修订全屏窗口识别、拖拽握手与 Idle 安全释放；标定取消隔离旧点击及待投递事件；切页图标特征按布局持久化，HUD 支持自定义位置。
- [x] 反重力完成 v0.2.2 实机反馈前端专项改造：独立「设置」页（启动偏好点击即保存 + 日志诊断）、重排左侧 Navigation Rail 左下角、坐标标定页防回调残留与连续引导暂停翻页/悬浮重标/自由排序/切页激活态提示、以及 HUD 自由停靠控件与顶部默认位置对齐。
- [ ] 4K 150% + Viper V2 Pro 复验，确认实际 Resolve 全屏、HDR 图标对比度、鼠标接管、起拖延迟、连续标定翻页暂停与 HUD 自由停靠实机效果。

- [x] Codex 已补齐键位映射页所需的 16 键按压遥测。
- [x] 反重力接入 `pressedButtons` 并在 `BindingsView` 顶部完成可折叠 Xbox 精英二代半透明 3D 线框透视图、引导线说明卡片与实时硬件按压动效面板，并完成复核细节加固（子层宿主键维持提示与默认层继承回退展示、实机 `macro_pick::` 的 `Esc` 监听隔离）后推送 `origin/main`（实机前台组合键高亮、松开回弹与断连清空待手柄上机复核）。
- [x] 反重力复核并合入 `exp/codex-elite-svg`（经用户单次授权的精英二代高精度单色线绘重构、下沿 4 枚金属背键剪影、45° 通道折线引导线及缩放补偿），补齐 `<defs>` 规范包裹与下背键热区覆盖，构建零报错通过。
- [x] Codex 已修补后端审计的 3 项 P0 和 9 项 P1，并完成 Windows 自动化回归。
- [x] 反重力合入 `codex/backend-input-safety`，核对前端导入校验与 SPEC 新上限的提示，按现有流程构建签名包、更新版本并发布 `v0.2.2`。IPC Command、Event 与 JSON 字段保持兼容。
- [x] 反重力完成前端 P2-A 体验与性能增强包（P2-1 多步宏 `clickPoint` 屏幕拾取与槽位坐标复用、P2-2 单槽位灵敏度 `0.2×~2.5×` 精细调节、P2-4 多布局重命名与新手背键引导重开入口、P2-5 穿透浮窗按需懒加载拆包与零空闲动画唤醒），已复核并推送 `origin/main`（暂不打标签发版）。
- [x] 反重力完成 v0.2.5 全站交互与视觉深度审阅，并通过 3 路 Gemini Helium Swarm 并行修复全部前端 P0/P1 问题（`MainWindow` 死循环根除、手柄正面 `LT/RT` 防遮挡与 `z-30` 引导线层级、`1080×720` 默认三栏适配、背面 `P2/P4` 遥测防误亮、单实例快捷键录制与 `event.code`、SVG 曲线 `getScreenCTM().inverse()` 精准拖拽、标定竞态与滑块防闪烁、HUD 360px 精调层防裁切、深色模式实心按钮高对比度与防折行、`M3WavyProgressBar` 动态 `viewBox` 等），`1080×720` 8 项回归全 PASS。
- [x] 反重力完成面向小红书新用户的图文保姆级使用指南 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) 及 12 张纯净无水印全局/局部高清界面配图（`docs/guide-images/01~12`），同步微调浅色引导线对比度、翻面重算双阶段兜底及浏览器纯净预览参数（`?clean=1&static=1&scenario=`）。
- [x] Codex 按交接清单完成 6 项后端专项修复（30Hz 遥测定向推送与隐藏/最小化熔断、`panelSamples` 残留清理与孤儿过滤、`--take-output-from` 提权重启不静默缩盘、`update_progress` 下载节流、切页图标 120ms 采色中断告警、`minWidth/minHeight` 与 `stop` 幂等及配置非空校验对齐），已通过 Antigravity 双端联合审阅并完成前端协同收口。
- [ ] 用户在新版执行[实机功能测试清单](docs/MANUAL_ACCEPTANCE.md)。重点验证精确式触摸板与手柄同帧接管、实际 Resolve 全屏窗口、混合 DPI、UAC 与签名 NSIS 交接。
- 后端审计的 3 项 P2（遥测队列、日志轮转失败、手动下载链接提示）和前端 P2-3（贴合个人习惯的时间线剪辑预设）留待实操反馈后统一发版。


---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-25 | Antigravity | 完成 `v0.2.6` 前后端双端联合审阅，逐行核查 Codex 全部 9 个 `src-tauri/` 改动文件（6 项清单零缺陷通过），并顺手补齐 2 处前端协同收口（未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`，无 IPC 契约改动）：① **`MainWindow.tsx` 布局保存与 `panelSamples` 跨布局对齐**：将 `handleCreateLayout` / `handleDeleteLayout` / `handleRenameLayout` 改为 `async` 并返回 `Promise<boolean>`，与 `CalibrationView` 保存成功后再收起表单闭环；将 `hasPanelSwitchPosChange` 扩展为比对全布局 `layouts[].coords[].panelSwitchPos` 与 `activeLayoutId` 签名，确保删布局或清切页图标后自动 `reload()` 与后端 `merge_panel_samples` 过滤结果 1:1 对齐；② **`validateProfile.ts` `null` 兼容收口**：为 `layer.cursorOverrides`、`profile.cursorOverrides` 与 `profile.panelSamples` 补齐 `normalizeNullOptional`，与 Rust Serde `#[serde(default)]` 完全一致。已知遗留：本地改动尚未 `git commit` 与升版发包 `v0.2.6`。下一棒建议：确认是否立即统一提交、升版并打标签发布 `v0.2.6` 供小红书图文/录屏实机验收。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Codex 端 `cargo check && cargo test`（92 passed / 0 failed）+ `fmt`/`clippy` 已通过；严格未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`；暂未 `git commit`。 |
| 2026-12-22 | Codex | 完成 `v0.2.6` 六项后端修复。`backend.rs`、`windows_ui.rs`、`resolve/window_tests.rs` 实现 30 Hz 遥测仅发 `main`，隐藏或最小化时停发，保存成功后清除临时采样并按布局和坐标过滤孤儿样本，采色中断提示 `panel_sample_failed`，退出成功后去重、释放失败可重试。`lib.rs`、`instance.rs`、`commands.rs` 确保提权重启显示主窗并提示失败恢复步骤。`update_install.rs` 下载进度按 60 ms 节流并补发末次字节数。`tauri.conf.json` 设置主窗最小 880×620，`state/profile.rs` 对齐非空与同表层 ID 校验。IPC 签名和 JSON 字段未变。交回 Antigravity 联调，待实机复核托盘恢复、标定后重载与同坐标导入、UAC 和签名安装。 | 新增 11 项单测并扩展原生窗口与下载测试。`cargo check && cargo test` 通过，92 通过、0 失败、1 项交互桌面采色延迟测试按原设置忽略。隔离桌面隐藏、最小化及恢复验证通过，`cargo fmt --check` 和 Clippy 严格检查通过。未升版、未提交。 |
| 2026-12-20 | Antigravity | 完成全站交互与视觉深度审阅，并调度 3 路 Gemini Helium Swarm 一次性修复全部前端 P0/P1 与重点 P2 缺陷，同时完成面向小红书新用户的图文使用说明与 12 张纯净高清配图（未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`，无 IPC 契约改动，共修改 `src/` 下 28 个文件并新增 `docs/USER_GUIDE.md` 与 `docs/guide-images/`）：① **主壳体与深色主题**（`MainWindow.tsx`、`TitleBar.tsx`、`NavRail.tsx`、`DashboardView.tsx`、`theme.css`、`M3Expressive.tsx`、`OnboardingModal.tsx`、`UpdateModal.tsx`、`Toast.tsx`、`MockControlBar.tsx`、`mock.ts`）：根除内联 `onSaveProfile` 引发的 React `Maximum update depth exceeded` 死循环，新增 `--m3-warn-solid`/`--m3-danger-solid` 高对比度实心按钮 Token 与全局按钮手型光标，修复深色挂起态花瓣大按钮与确认按钮对比度及折行、`M3WavyProgressBar` 动态 `viewBox` 防圆点压扁、新建/删除布局退出标定与 `panelSwitchPos` 保存后自动 `reload()` 对齐样本、更新检查期间禁用一键安装、Toast 两行折行与悬停保活，浏览器预览新增 `?clean=1&static=1&scenario=` 纯净出图参数；② **无界手柄舞台与宏/槽位编辑器**（`BindingsView.tsx`、`ControllerDiagramPanel.tsx`、`EliteControllerStage.tsx`、`EliteControllerSvg.tsx`、`controllerStageConfig.ts`、`BindingEditModal.tsx`、`MacroStepEditor.tsx`、`SlotManagerSection.tsx`、`bindingUtils.ts`、`defaultProfile.ts`）：引导线提至 `z-30` 完整露出 18 个端点圆点并微调浅色引线对比度与翻面双阶段兜底重算、正面 `LT/RT` 热区移至 `LB/RB` 后防遮挡、收紧三栏 Grid 使 `1080×720` 展开侧栏稳出三栏引导线、背面 `P2/P4` 剔除摇杆位移且顶部按 `RB/RT`、`LB/LT` 去交叉、抽离单实例键盘录制协调器与 `event.code` 映射、补齐子层继承/次要文案与 `cursorOverrides` 入口、修复关修饰层拾取复活与 `minRateHz` 输入污染；③ **手感调校、坐标标定与 HUD**（`TuningView.tsx`、`CalibrationView.tsx`、`useCalibrationSession.ts`、`calibrationUtils.ts`、`SlotSensitivityControl.tsx`、`HudWindow.tsx`、`validateProfile.ts`）：曲线交互改用 `getScreenCTM().inverse()` 精准跟手、启用控制点禁用指数斜率、新增底部悬浮保存条、修复连续标定 180ms 暂停丢点与快切拾取误取消、卡片拖拽仅手柄激活与灵敏度松手防闪烁、布局重名校验与 `Esc` 隔离、HUD 360px 精调层限 2 条提示+独立 `+N` 徽标与 `layoutNotice` 防卡死、导入校验兼容 `null` 并对齐后端控制点精度；④ **小红书新手使用指南**（`docs/USER_GUIDE.md` + `docs/guide-images/01~12.png`）：采集 8 张全局 + 4 张局部高清纯净截图并编写 8 章节保姆级图文手册。已知遗留：6 项后端专项修复待 Codex 完成后统一复核；本次暂未执行 `git commit`。下一棒建议：将后端交接清单交付 Codex 完成 `src-tauri/` 修复并跑通 `cargo test`，随后交回反重力统一审阅与发版。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；默认 `1080×720` 浅/深色双主题 8 项浏览器实测回归全 PASS（Console 0 报错）；`docs/USER_GUIDE.md` 12 张配图肉眼复核与路径校验 12/12 通过；`git status` 确认零越界未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`；暂未 `git commit`。 |
| 2026-12-20 | Antigravity | 一步到位完成 **2025 Material 3 Expressive 全站视觉升级 + Antigravity 通顶无框顶栏 + 按键页无界开放画布**（未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`，无 IPC 契约改动）：① **2025 中性冷灰白 + 高纯亮蓝体系、现代中文排版与 Expressive 组件**（`theme.css`、新增 `M3Expressive.tsx`）：将浅色底板由偏蓝灰升级为极净中性灰白（`#F4F5F7` 画布 / `#E6E8EC` 侧栏 / `#FFFFFF` 卡片 / `#1677FF` 电光亮蓝，深色同步纯炭灰），修正 `--font-sans`（优先 `MiSans` / `HarmonyOS Sans SC` / `PingFang SC` / `Noto Sans SC` / `Microsoft YaHei UI` 统一中英字重基线）与 `--font-mono`（切换 `Cascadia Mono` 并补齐中文无衬线回退，彻底根除 `font-mono` 中文回退新宋体问题），并落地 10 瓣花瓣大开关 `M3CookieButton`、8 瓣徽章 `M3ScallopBadge`、正弦波浪进度条 `M3WavyProgressBar` 与饱满现代开关 `M3Switch`；② **通顶极简侧栏 + 无边界轻顶栏**（`MainWindow.tsx`、`NavRail.tsx`、`TitleBar.tsx`）：侧栏收窄至 204px 单行极简项 + 3px 左侧亮蓝竖条指示器（移除紫色大 FAB 与厚重底部白盒），右侧 44px 透明融画布轻顶栏；③ **全站页面统一升级**（`DashboardView.tsx`、`SettingsView.tsx`、`TuningView.tsx`、`CalibrationView.tsx`）：开放 22px 粗体页标题直落画布，总览页落地柔和云朵+花瓣形主控大按钮与波浪进度条、布局切换条，设置/调校页全面切换 `M3Switch`；④ **无界按键画布 & 替换官方精英二代 Core 正/背面透明图**（`BindingsView.tsx`、`ControllerDiagramPanel.tsx`、`EliteControllerStage.tsx`、`EliteControllerSvg.tsx`、`controllerStageConfig.ts`、`assets/controller/elite2-front.webp`、`elite2-back.webp`）：将白色精英二代 Core 正/背面图进行纯白底去背、分区边缘去白毛边与统一等比居中归一化（`1600×1100` 透明 RGBA WebP，正/背同宽 `1280px`），并按 `800×550` 像素网格精准校准全 16 键、摇杆矢量中心、引线锚点与背面 `P1–P4` 背键插槽热区；⑤ **升版发版 `v0.2.5`**：同步 6 处版本元数据（`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src/config/release.ts`）与更新日志，提交推送 `origin/main` 及 `v0.2.5` 标签触发自动签名发布。已知遗留：待 GitHub Actions 完成构建后在线升级实机验收。下一棒建议：等待 CI 构建完成后，在软件内通过「检查更新 → 一键自动安装」升级至 `v0.2.5`。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，已打包 `elite2-front.webp`（129 KB）/ `elite2-back.webp`（134 KB）；CI 更新日志提取（3 条）与全处 `0.2.5` 版本元数据一致性校验通过；未修改 `src-tauri/src/`、`docs/SPEC.md` 或 `AGENTS.md`；已提交并推送 `main` 与 `v0.2.5` 标签。 |
| 2026-12-12 | Antigravity | 复核并快进合入 `exp/codex-elite-svg`（用户单次授权 Codex 重构 Xbox 精英二代实时按键图线绘），完成两处 SVG 加固并发布 **`v0.2.4`**（未修改 `src-tauri/src/` 任何 Rust 代码，仅同步版本元数据 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src/config/release.ts`，无 IPC 契约改动）：① **变更摘要**：重绘高比例精英二代 Core 单色线稿（紧贴肩键 LB/RB、开窗裁剪 LT/RT、16 刻度金属多面体十字键、中央竖排 3 指示灯与下沿 4 枚背键线框剪影），升级 45° 公共通道折线引线与进场缩放坐标补偿，清理 11 个废弃 `--m3-xray-*` Token 并补充浅/深色 `--elite-edge`；② **复核加固**：`Shoulder` 内 `<clipPath>` 补包 `<defs>`，下背键（P4/P2）透明点击热区顶部补齐 5px 覆盖完整轮廓；③ **发版推送**：升版 `0.2.4`、补齐 `CHANGELOG`、提交推送 `origin/main` 并打标签 `v0.2.4` 触发签名 NSIS 自动发布。已知遗留：待用户在线升级至 `v0.2.4` 并结合 4K 150% + 手柄完成实机验收。下一棒建议：等待 GitHub Actions 构建完成后，在软件内通过「检查更新 → 一键自动安装」升级体验新版线绘按键图。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；CI 更新日志提取（3 条）与全处 `0.2.4` 版本元数据一致性校验通过（`cargo test --locked` 与 NSIS 签名打包交由 GitHub Actions 自动执行）；已提交并推送 `main` 与 `v0.2.4` 标签，已清理本地实验分支 `exp/codex-elite-svg`。 |
