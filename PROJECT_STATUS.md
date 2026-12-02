# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（应用显示名：`XD Resolve`）
* **当前阶段**：`XD Resolve v0.2.0 已推送标签触发 GitHub Actions 首次云端自动构建与签名发布（Phase 5 Batch 5-A/5-B/5-C 全部完成）`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` 锁定（已含 Batch 1、Batch 2、`check_for_updates` 与 Batch 5-A `open_external_url` / `install_update` / `update_progress`）。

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

### Phase 4：进阶能力与 V2 扩展池
- [x] 后端检查更新 IPC：`check_for_updates` 优先请求 Releases API，失败时从网页重定向恢复版本号和 Release 页面入口。
- [x] 前端接入：`src/config/release.ts` `checkGitHubUpdate` 在 Tauri 桌面环境优先调用 `invoke<UpdateCheckResult>("check_for_updates")`，非 Tauri 浏览器预览环境保留原有 `fetch` fallback。
- [x] `v0.1.4` 统一收口与发布：前后端显示名（窗口标题 / 托盘提示 / 产品名）统一为 `XD Resolve`（保持 `identifier` 不变），版本号对齐 `0.1.4`，已合流打包并通过 `gh` 发布 `v0.1.4`（附件 `XD-Resolve-v0.1.4.exe`）。
- [x] Batch 1 契约与前端：`docs/SPEC.md` 锁定 `haptics`、`hudPosition`、`isVirtualMouseDown`；完成光环按压缩圈与手感页震动/HUD 停靠卡片
- [x] Batch 1 后端（Codex）与发布：XInput 盲操微震、多屏 HUD 停靠、左键按压态与混合宏保序，已合流打包并通过 `gh` 发布 `v0.1.2`
- [x] Batch 2 契约与前端：`docs/SPEC.md` 锁定 `layouts`、`recenterDrag`、`prev_layout`/`next_layout` 与 `activeLayoutId`/`activeLayoutName`；完成总览/标定页多布局切换、新建（支持复制当前坐标）/删除、v1 无损迁移与手感页边缘重抓开关及边距滑块
- [x] Batch 2 后端（Codex）与发布：多布局坐标解析与 v1 无损迁移、`prev_layout`/`next_layout` 指令、屏幕边缘分段重抓（Re-center Drag）、主配置台手柄切布局自动同步，已合流打包并通过 `gh` 发布 `v0.1.3`
- [ ] Batch 3（按需拉取）：变频连发轴原语（剪辑页穿梭）、可视化贝塞尔曲线 / 宏与槽位编辑器

### Phase 5：开源产品化与自动更新体系
- [x] Batch 5-A 契约、前端与 CI/CD：`docs/SPEC.md` 锁定 `open_external_url`、`install_update` 与 `update_progress`；`src/config/release.ts`、`src/components/UpdateModal.tsx` 与 `MainWindow.tsx` 替换外链 `<a href>` 为受白名单保护的 IPC 调用并接入自动更新进度条；新增 `.github/workflows/release.yml` 自动测试、构建 NSIS、生成 `latest.json` 与 `SHA256SUMS.txt` 并发布 Release。
- [x] Batch 5-A 后端（Codex）：实现 `open_external_url`、接入 `tauri-plugin-updater` 与 `install_update`（下载进度推送 + 退出前安全释放看门狗与单实例锁）、配置 `tauri.conf.json` NSIS 与 updater 节点。
- [x] Batch 5-B 契约与前端：`docs/SPEC.md` 锁定 `AppProfile.startup`（`launchOnBoot` / `startMinimizedToTray`，默认均 `false`）、`export_diagnostics` 与 `open_logs_dir`；`src/ipc/` 与 `TuningView.tsx` 已新增「启动与常驻偏好」及「日志与一键诊断」卡片。
- [x] Batch 5-B 后端（Codex）：持久化 `startup` 并同步 `HKCU\...\Run` 注册表与静默托盘启动；落盘 AppData 滚动日志并实现 `export_diagnostics` / `open_logs_dir`。
- [x] Batch 5-C：首次启动 3 步引导（`OnboardingModal`）+ 开源门面（`README.md`、`LICENSE`、`.github/ISSUE_TEMPLATE/` 与 SmartScreen / SHA-256 说明）。

---

## 下一步交接入口（可直接复制给对应 AI）

### Phase 5 Batch 5-B 桌面验收

1. 在设置页分别切换「随 Windows 启动」与「启动时最小化到托盘」，检查当前用户 Run 项，实际注销再登录验证窗口显隐，并从托盘恢复主窗口。恢复默认配置后确认自启项清除。
2. 插拔手柄并触发一次看门狗告警，检查「导出诊断」中的当前布局、显示器 DPI 和最近日志，再验证「打开日志目录」。Batch 5-A 的签名 NSIS 覆盖升级仍待实机验收。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-02 | Antigravity | 发布 `XD Resolve v0.2.0`：在 `.github/workflows/release.yml` 新增自动提取 `src/config/release.ts` 当前版本更新日志并拼接安装说明写入 `release-body.md`；将 `package.json`、`src/config/release.ts`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 与 `Cargo.lock` 对齐至 `0.2.0` 并补齐 `v0.2.0` 更新日志；提交推送 `main` 并打 `v0.2.0` 标签触发 GitHub Actions 首次云端自动构建签名 NSIS、`latest.json` 与 `SHA256SUMS.txt`。 | `npm.cmd run build` 通过，`git push origin main` 与 `git push origin v0.2.0` 成功，已触发 GitHub Actions 工作流。 |
| 2026-12-02 | Codex | 完成 Batch 5-B 后端。在 `state/profile.rs`、`startup.rs`、`backend.rs`、`instance.rs`、`lib.rs` 与 `tauri.conf.json` 落实启动配置、Run 项同步与保存失败回滚、首次显隐及静默重复启动。在 `diagnostics.rs`、`updates.rs`、`update_install.rs` 接入 1 MiB × 3 滚动日志、诊断摘要与打开目录。同步 Cargo 清单/锁文件、`build.rs`、`capabilities/default.json`。实现 §3/§5 已定义的 startup、export_diagnostics、open_logs_dir 契约。 | 锁定依赖的 cargo check、cargo test（57/57）与严格 Clippy 通过。注册表测试使用临时 HKCU 子键；真实登录启动和设置页两项诊断操作待桌面联调。 |
| 2026-12-02 | Antigravity | 启动 Phase 5 Batch 5-B（契约与前端，未修改 `src-tauri/`）：在 `docs/SPEC.md` 锁定 `AppProfile.startup`（`launchOnBoot` / `startMinimizedToTray`，默认均 `false`）、`export_diagnostics` 与 `open_logs_dir`；更新 `src/ipc/{types,defaultProfile,validateProfile,client}.ts`；在 `TuningView.tsx` 新增「启动与常驻偏好」与「日志与一键诊断」Bento 卡片。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；暂未 `git commit`，待 Codex 完成 Batch 5-B 后端后统一联调提交。 |
| 2026-12-01 | Antigravity | 完成 Phase 5 Batch 5-C（纯前端与开源门面，未修改 `src-tauri/`）：新增首次启动 3 步引导弹窗 `src/components/OnboardingModal.tsx`（实时检测手柄连接、Resolve 前台与 UIPI 提权状态，并一键直达坐标标定页，仅在未标定且未完成引导时触发）；新增开源仓库基础文件 `README.md`（含功能亮点、默认键位表、SmartScreen 与 SHA-256 校验说明）、`LICENSE`（MIT）与 `.github/ISSUE_TEMPLATE/{bug_report,feature_request}.md`。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，已提交并推送 `origin/main`。 |
| 2026-12-01 | Antigravity | 完成 Phase 5 Batch 5-A 签名收口与合流提交：生成 Ed25519 签名密钥对（私钥存本机 `~/.tauri/xd-resolve.key` 并通过 `gh secret set` 写入 `TAURI_SIGNING_PRIVATE_KEY`），将公钥填入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`，统一提交并推送 Batch 5-A 全部前后端、CI/CD 与契约改动至 `origin/main`。 | `gh secret list` 确认私钥就绪，`npm.cmd run build` 通过，`git push origin main` 成功。 |
