# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（应用显示名：`XD Resolve`）
* **当前阶段**：`XD Resolve v0.1.4 已合流打包并发布至 GitHub Releases（待实机复核 v0.1.3 → v0.1.4 检查更新下载、跨版本托盘唤起与 Batch 2 调色功能）`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` 锁定（已含 Batch 1、Batch 2 与 `check_for_updates` 扩展）。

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
- [ ] Batch 3（按需拉取）：变频连发轴原语（剪辑页穿梭）、便携 `.exe` 一键热更新、可视化贝塞尔曲线 / 宏与槽位编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### v0.1.4 发布后实机复核清单
1. **检查更新闭环**：打开桌面备份的 `XD-Resolve-v0.1.3.exe`，点击左下角「检查更新」，确认绕过 403 限流检测到 `v0.1.4` 并成功打开下载入口获取 `XD-Resolve-v0.1.4.exe`。
2. **跨版本单实例唤起**：旧版驻留托盘时双击 `XD-Resolve-v0.1.4.exe`，核对 `FindWindowW` 新旧标题回退能顺利唤起主窗；退出旧版启动 `v0.1.4` 后，确认任务栏与托盘悬停名均显示 `XD Resolve` 且原有标定配置完好保留。
3. **Batch 2 达芬奇调色复核**：实测多布局切换（含手柄切布局同步配置台）以及左键色轮、中键槽位和混合 DPI 副屏的 Re-center Drag 边缘续拖与看门狗中断。
4. **下一阶段入口**：实测完成后按需启动 **Phase 4 Batch 3** 或在独立 `ui` 分支进行界面改版实验。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Antigravity | 完成 `XD Resolve v0.1.4` 前后端合流打包与自动发布：编译 `tauri build --no-bundle` 生成 `v0.1.4` Release EXE，统一提交本轮 `check_for_updates` 后端/前端、显示名统一与 `0.1.4` 版本改动（含 `src-tauri/src/updates.rs`），推送 `main` 与 `v0.1.4` 标签，并通过 `gh release create` 发布 `v0.1.4`（附件 `XD-Resolve-v0.1.4.exe`，更新说明不含更名项）。保留桌面 `XD-Resolve-v0.1.3.exe` 供直接实测「检查更新 → 下载 `v0.1.4`」。 | `tsc --noEmit && vite build`、`tauri build --no-bundle` 与 `gh release view v0.1.4` 均通过。 |
| 2026-12-01 | Codex | 完成 v0.1.4 后端收口。`tauri.conf.json` 的产品名、主窗标题与托盘提示均为 XD Resolve，应用标识沿用原值。`instance.rs` 优先查找新标题并回退旧标题，`lib.rs` 同步启动报错文案，`Cargo.toml` 和 `Cargo.lock` 的应用版本均为 0.1.4。本轮沿用已有 IPC 契约。 | `cargo check --locked`、`cargo test --locked`（52/52）及严格 Clippy 通过。改动留在本地，由反重力统一提交、打包并用 gh 发布，随后实测升级。 |
| 2026-12-01 | Antigravity | 筹备 `v0.1.4` 发布：将已验证跑通 `check_for_updates` 的 `v0.1.3` 测试 EXE 备份至桌面（`XD-Resolve-v0.1.3.exe`，供发布后直接实测 `v0.1.3 → v0.1.4` 弹窗下载）；将 `package.json` 与 `src/config/release.ts` 对齐至 `0.1.4` 并新增精简 `v0.1.4` 更新日志（不提及更名）；更新 `PROJECT_STATUS.md` 交接 Codex 同步后端显示名与 `0.1.4` 版本号。未改动 `src-tauri/` 任何文件。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过；暂未 `git commit`，待 Codex 完成后端收口后由反重力统一打包、提交并通过 `gh` 发布 `v0.1.4`。 |
| 2026-12-01 | Antigravity | 接入后端 `check_for_updates` IPC：修改 `src/config/release.ts`，在 `isTauriRuntime()` 下优先调用 `invoke<UpdateCheckResult>("check_for_updates")`，非 Tauri 浏览器预览环境保留原有 `fetch` fallback；按要求保持本地版本 `0.1.3` 不变且未改动 `src-tauri/` 任何文件；重新编译本地测试 EXE 供用户直接实测。 | `npm.cmd run build` 与 `tauri build --no-bundle` 均通过，用户实机点击「检查更新」绕过 403 并成功返回 `v0.1.3` 状态。 |
| 2026-12-01 | Codex | 在 `docs/SPEC.md` 定义无参命令 `check_for_updates`。`src-tauri/src/updates.rs` 实现 API 与网页降级并兼容现有 camelCase 返回类型；`src/lib.rs`、`build.rs`、`capabilities/default.json` 注册命令并授权主窗口，依赖见 `Cargo.toml` 和 `Cargo.lock`。 | `cargo check --locked`、`cargo test --locked`（52/52）通过，含本地 HTTP 403 → 302 → 标签页回归及附件、日志字段验证。下一棒由前端替换桌面直连请求并实机联调。 |
