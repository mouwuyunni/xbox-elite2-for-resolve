# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（应用显示名：`XD Resolve`）
* **当前阶段**：已完成全站 **2025 Material 3 Expressive** 视觉重构、通顶无框顶栏与无界精英二代 Core 正/背面高清图接入并发布 **`v0.2.5`**（推送 `origin/main` 与 `v0.2.5` 标签触发 GitHub Actions 自动签名打包 NSIS 安装包与 `latest.json`），待 CI 构建完成后由用户在线升级体验。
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
- [ ] 用户在新版执行[实机功能测试清单](docs/MANUAL_ACCEPTANCE.md)。重点验证精确式触摸板与手柄同帧接管、实际 Resolve 全屏窗口、混合 DPI、UAC 与签名 NSIS 交接。
- 后端审计的 3 项 P2（遥测队列、日志轮转失败、手动下载链接提示）和前端 P2-3（贴合个人习惯的时间线剪辑预设）留待实操反馈后统一发版。


---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-20 | Antigravity | 一步到位完成 **2025 Material 3 Expressive 全站视觉升级 + Antigravity 通顶无框顶栏 + 按键页无界开放画布**（未修改 `src-tauri/`、`docs/SPEC.md` 或 `AGENTS.md`，无 IPC 契约改动）：① **2025 中性冷灰白 + 高纯亮蓝体系、现代中文排版与 Expressive 组件**（`theme.css`、新增 `M3Expressive.tsx`）：将浅色底板由偏蓝灰升级为极净中性灰白（`#F4F5F7` 画布 / `#E6E8EC` 侧栏 / `#FFFFFF` 卡片 / `#1677FF` 电光亮蓝，深色同步纯炭灰），修正 `--font-sans`（优先 `MiSans` / `HarmonyOS Sans SC` / `PingFang SC` / `Noto Sans SC` / `Microsoft YaHei UI` 统一中英字重基线）与 `--font-mono`（切换 `Cascadia Mono` 并补齐中文无衬线回退，彻底根除 `font-mono` 中文回退新宋体问题），并落地 10 瓣花瓣大开关 `M3CookieButton`、8 瓣徽章 `M3ScallopBadge`、正弦波浪进度条 `M3WavyProgressBar` 与饱满现代开关 `M3Switch`；② **通顶极简侧栏 + 无边界轻顶栏**（`MainWindow.tsx`、`NavRail.tsx`、`TitleBar.tsx`）：侧栏收窄至 204px 单行极简项 + 3px 左侧亮蓝竖条指示器（移除紫色大 FAB 与厚重底部白盒），右侧 44px 透明融画布轻顶栏；③ **全站页面统一升级**（`DashboardView.tsx`、`SettingsView.tsx`、`TuningView.tsx`、`CalibrationView.tsx`）：开放 22px 粗体页标题直落画布，总览页落地柔和云朵+花瓣形主控大按钮与波浪进度条、布局切换条，设置/调校页全面切换 `M3Switch`；④ **无界按键画布 & 替换官方精英二代 Core 正/背面透明图**（`BindingsView.tsx`、`ControllerDiagramPanel.tsx`、`EliteControllerStage.tsx`、`EliteControllerSvg.tsx`、`controllerStageConfig.ts`、`assets/controller/elite2-front.webp`、`elite2-back.webp`）：将白色精英二代 Core 正/背面图进行纯白底去背、分区边缘去白毛边与统一等比居中归一化（`1600×1100` 透明 RGBA WebP，正/背同宽 `1280px`），并按 `800×550` 像素网格精准校准全 16 键、摇杆矢量中心、引线锚点与背面 `P1–P4` 背键插槽热区；⑤ **升版发版 `v0.2.5`**：同步 6 处版本元数据（`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src/config/release.ts`）与更新日志，提交推送 `origin/main` 及 `v0.2.5` 标签触发自动签名发布。已知遗留：待 GitHub Actions 完成构建后在线升级实机验收。下一棒建议：等待 CI 构建完成后，在软件内通过「检查更新 → 一键自动安装」升级至 `v0.2.5`。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，已打包 `elite2-front.webp`（129 KB）/ `elite2-back.webp`（134 KB）；CI 更新日志提取（3 条）与全处 `0.2.5` 版本元数据一致性校验通过；未修改 `src-tauri/src/`、`docs/SPEC.md` 或 `AGENTS.md`；已提交并推送 `main` 与 `v0.2.5` 标签。 |
| 2026-12-12 | Antigravity | 复核并快进合入 `exp/codex-elite-svg`（用户单次授权 Codex 重构 Xbox 精英二代实时按键图线绘），完成两处 SVG 加固并发布 **`v0.2.4`**（未修改 `src-tauri/src/` 任何 Rust 代码，仅同步版本元数据 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src/config/release.ts`，无 IPC 契约改动）：① **变更摘要**：重绘高比例精英二代 Core 单色线稿（紧贴肩键 LB/RB、开窗裁剪 LT/RT、16 刻度金属多面体十字键、中央竖排 3 指示灯与下沿 4 枚背键线框剪影），升级 45° 公共通道折线引线与进场缩放坐标补偿，清理 11 个废弃 `--m3-xray-*` Token 并补充浅/深色 `--elite-edge`；② **复核加固**：`Shoulder` 内 `<clipPath>` 补包 `<defs>`，下背键（P4/P2）透明点击热区顶部补齐 5px 覆盖完整轮廓；③ **发版推送**：升版 `0.2.4`、补齐 `CHANGELOG`、提交推送 `origin/main` 并打标签 `v0.2.4` 触发签名 NSIS 自动发布。已知遗留：待用户在线升级至 `v0.2.4` 并结合 4K 150% + 手柄完成实机验收。下一棒建议：等待 GitHub Actions 构建完成后，在软件内通过「检查更新 → 一键自动安装」升级体验新版线绘按键图。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；CI 更新日志提取（3 条）与全处 `0.2.4` 版本元数据一致性校验通过（`cargo test --locked` 与 NSIS 签名打包交由 GitHub Actions 自动执行）；已提交并推送 `main` 与 `v0.2.4` 标签，已清理本地实验分支 `exp/codex-elite-svg`。 |
| 2026-12-02 | Antigravity | 完成 v0.2.2 实机验收后前端 4 项专项改造并联合 Codex 后端改动发布 **`v0.2.3`**（未修改 `src-tauri/src/` 任何 Rust 代码，仅更新版本号元数据 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src/config/release.ts`；IPC Command/Event 签名沿用 `docs/SPEC.md`）：① **独立「设置」页 & 即时生效开关**（`SettingsView.tsx`、`TuningView.tsx`、`MainWindow.tsx`、`defaultProfile.ts`）；② **左侧 Navigation Rail 左下角重排**（`NavRail.tsx`、`Icons.tsx`）：「设置」与「检查更新」各占一行、移除「更新日志」文字入口、左下角版本号 80% 不透明度；③ **坐标标定页体验升级**（`calibrationUtils.ts`、`useCalibrationSession.ts`、`CalibrationView.tsx`、`BindingEditModal.tsx`）：`pick::<token>::` 会话归属校验防回调残留（保留 `::panelSwitchPos` 后缀）、连续引导暂停翻页/继续、悬浮「修改标定」、拖拽与按钮自由排序、切页激活态采样提醒；④ **HUD 自由停靠与默认顶部居中**（`HudDockControl.tsx`、`types.ts`、`defaultProfile.ts`、`validateProfile.ts`、`TuningView.tsx`）；⑤ 升版 `0.2.3`、补齐 `CHANGELOG`、提交推送 `origin/main` 并打标签 `v0.2.3` 触发签名 NSIS 自动发布。已知遗留：待用户由 `v0.2.2` 在线更新至 `v0.2.3` 并完成 4K 150% + 手柄联合实机复验。下一棒建议：等待 CI 发布完成后，在旧版内点击「检查更新 → 一键自动安装」验收自动更新与全部新增能力。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Vite SSR 逻辑断言（`V022_FRONTEND_SPECIAL_VERIFICATIONS_PASSED`）与 CI 发布说明提取校验通过；已提交并推送 `main` 与 `v0.2.3` 标签。 |
| 2026-12-02 | Codex | 修订 backend、resolve/physical、output/win32、state/machine 与 profile、windows_ui、Cargo.toml 及窗口测试。配置新增可选 panelSamples、扩展 hudPosition，自定义位置使用工作区可用行程千分比。Command/Event 签名沿用。下一棒复验 A/RT 松键顺序、雷蛇鼠标、取消后立即重标、HDR 点亮与 HUD 多屏；前端应核对已投递拾取结果的会话归属。 | cargo check 与 cargo test 通过，81 项常规测试；交互桌面另测 64 次，9×9 读回中位 6.31 ms、P95 7.00 ms，已移出手柄线程，端到端 <1 ms 尚未达到。 |
| 2026-12-02 | Antigravity | 完成 P2-A + `pressedButtons` + 3D 实时透视图代码复核并修复 2 处细节后统一推送 `origin/main`（未修改 `src-tauri/` 任何文件，无跨端 IPC 契约改动，暂不打标签发版）：① **子层宿主键与默认层继承语义对齐**（`controllerDiagramUtils.ts`、`ControllerDiagramPanel.tsx`、`BindingsView.tsx`）：严格对齐 `trigger.rs` 真实查表优先级，子层宿主键（如 `LS`、`A`）按住期间显示 `维持本层 · 松手退出...`（点击宿主键直达其修饰层定义），子层内同时存在的光标覆写一并展示，未单独覆写键显示 `继承` 默认层动作，修正虚拟光标层右摇杆/扳机轴空闲提示；② **实机 `macro_pick::` 坐标拾取 `Esc` 隔离加固**（`calibrationUtils.ts`、`useCalibrationSession.ts`、`BindingEditModal.tsx`、`MacroStepEditor.tsx`）：补充 `isMacroCoordPickActive` 与 `MACRO_PICK_DISPLAY_LABEL` 双重判定，消除实机 `activeSlotId` 非 `macro_pick::` 时对监听注册顺序的隐式依赖，并在发起屏幕拾取时自动退出键盘录制态。已知遗留：`docs/MANUAL_ACCEPTANCE.md` 实机验收与 P2-3 剪辑预设待用户实操后统一汇总发版。下一棒建议：用户继续完成达芬奇实机测试并反馈微调项。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；Vite SSR 逻辑断言（`DIAGRAM_INHERITANCE_AND_MACRO_ESC_VERIFIED`）全部通过；连同 `40f3d3b`、`9e93795` 一并推送 `origin/main`（无 Tag）。 |
