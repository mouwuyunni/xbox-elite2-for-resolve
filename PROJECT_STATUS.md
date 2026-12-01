# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`（界面显示名：`XD Resolve`）
* **当前阶段**：`Phase 4 Batch 2 已合流打包并发布 v0.1.3（待实机复核边缘重抓、多布局与 v0.1.2 → v0.1.3 更新检查）`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` 锁定（已含 Batch 1 与 Batch 2 向后兼容扩展）。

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
- [x] Batch 1 契约与前端：`docs/SPEC.md` 锁定 `haptics`、`hudPosition`、`isVirtualMouseDown`；完成光环按压缩圈与手感页震动/HUD 停靠卡片
- [x] Batch 1 后端（Codex）与发布：XInput 盲操微震、多屏 HUD 停靠、左键按压态与混合宏保序，已合流打包并通过 `gh` 发布 `v0.1.2`
- [x] Batch 2 契约与前端：`docs/SPEC.md` 锁定 `layouts`、`recenterDrag`、`prev_layout`/`next_layout` 与 `activeLayoutId`/`activeLayoutName`；完成总览/标定页多布局切换、新建（支持复制当前坐标）/删除、v1 无损迁移与手感页边缘重抓开关及边距滑块
- [x] Batch 2 后端（Codex）与发布：多布局坐标解析与 v1 无损迁移、`prev_layout`/`next_layout` 指令、屏幕边缘分段重抓（Re-center Drag）、主配置台手柄切布局自动同步，已合流打包并通过 `gh` 发布 `v0.1.3`
- [ ] Batch 3（按需拉取）：变频连发轴原语（剪辑页穿梭）、便携 `.exe` 一键热更新、可视化贝塞尔曲线 / 宏与槽位编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### v0.1.3 发布后实机复核清单
1. **应用内更新闭环**：打开桌面现有的 `v0.1.2` 软件，点击左下角「检查更新」，确认能检测到 `v0.1.3` 并提供新版 EXE 下载入口。
2. **v1 配置无损迁移与多布局同步**：运行 `v0.1.3` 后核对原有 `v0.1.2` 四类坐标（主锚点/亮度环/复位点/切页点）完好保留；在主配置台打开状态下用手柄触发切布局，确认配置台自动刷新为新布局，随后微调曲线或坐标保存时不会覆盖回旧布局。
3. **屏幕边缘重抓（Re-center Drag）**：在左键色轮、中键槽位与混合 DPI 副屏分别连续向屏边推动，核对触边松键回锚续拖、松杆停止、失焦中断及物理鼠标接管时均无卡键。
4. **下一阶段入口**：实机验收通过后，可按需启动 **Phase 4 Batch 3**（变频连发轴原语 / 便携 EXE 一键热更新 / 可视化编辑器）或在独立 `ui` 分支实验界面改版。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Antigravity | 拉取 Codex Batch 2 后端提交（`91224cd`）完成 `v0.1.3` 前后端合流与发布：`MainWindow.tsx` 接入 `state.activeLayoutId` 变化自动 `reload()` 同步配置台快照（含标定中自动取消与防重复请求）；`src/ipc/client.ts` `useProfile` 增加单调序列号防并发覆盖；将前端应用名（`index.html`、`TitleBar.tsx`）更新为 `XD Resolve`；对齐 `package.json` 与 `src/config/release.ts` 至 `0.1.3`（更新日志仅记 Batch 2 功能项）；未改动 `src-tauri/` 任何文件；保留桌面 `v0.1.2` 供用户实测「检查更新」；通过 `gh release create` 自动发布 `v0.1.3` 并上传 Release EXE。 | `tsc --noEmit && vite build`、`tauri build --no-bundle` 与 `gh release view v0.1.3` 均通过。待用户实机核验 `v0.1.2 → v0.1.3` 更新检查、手柄切布局与边缘重抓。 |
| 2026-12-01 | Codex | Batch 2 后端完成。`state/profile.rs` 迁移旧标定并同步当前布局的四类坐标；`state/machine.rs`、`state/runtime.rs`、`backend.rs` 接入安全切布局、轻震、状态广播和后台持久化。`output/win32.rs`、`output/win32/drag.rs`、`resolve/mod.rs` 实现可中断的边界重抓并保留握手期间的位移。`Cargo.toml`、`Cargo.lock`、`tauri.conf.json` 已对齐 0.1.3。IPC 实现对齐 9d73b88 已锁定字段和内部指令。 | `cargo check --locked`、`cargo test --locked`（50/50）、严格 Clippy 均通过。下一棒由反重力同步配置台的手柄布局变化、实测边缘重抓、打包并用 gh 发布 v0.1.3，再从 v0.1.2 验证更新。 |
| 2026-12-01 | Antigravity | 启动 Phase 4 Batch 2（契约先行 + 前端落地）。在 `docs/SPEC.md` 锁定 `SlotCoords`、`LayoutPreset`、`RecenterDragConfig`、`AppProfile.layouts`/`recenterDrag`、`InternalCommand`（`prev_layout`/`next_layout`）与 `RuntimeState.activeLayoutId`/`activeLayoutName`；在 `src/ipc/` 补齐类型、默认 3 布局预设、v1 无损迁移、严格校验与 Mock 同步；在 `calibrationUtils.ts` 实现多布局坐标双写同步与增删切换；在 `CalibrationView.tsx` 与 `DashboardView.tsx` 落地多布局一键切换与新建（支持复制当前坐标）/删除；在 `TuningView.tsx` 落地 Re-center Drag 开关与触发边距滑块。未改动 `src-tauri/` 任何文件。下一棒交由 Codex 完成 Batch 2 后端落地。 | `npm.cmd run build` 零报错通过，Node 回归脚本验证 v1 无损迁移、切布局隔离、新建复制与 `recenterDrag` 校验全部通过（`BATCH2_CHECKS_PASSED`）。 |
| 2026-12-01 | Antigravity | 拉取 Codex Batch 1 后端提交（`458a1a5`）完成 `v0.1.2` 前后端汇整合流，并通过 `gh release create` 自动发布 `v0.1.2` 至 GitHub Releases（已验证附件 `xbox-elite2-for-resolve.exe` 上传完成）。同步 `package.json` 与 `src/config/release.ts` 至 `0.1.2` 并覆盖桌面端 EXE。 | `tsc --noEmit && vite build`、`tauri build --no-bundle` 与 `gh release view v0.1.2` 均通过。 |
| 2026-12-01 | Codex | 完成 Batch 1 后端。`src-tauri/src/input/xinput.rs` 与 `backend.rs` 调度 24 ms 脉冲、双震和强制归零。`resolve/` 与 `windows_ui.rs` 按主窗口显示器工作区停靠 HUD。`state/{profile,runtime,machine,trigger}.rs` 与 `output/win32.rs` 实现兼容字段、实际左键按压状态和混合宏保序及中断取消。`Cargo.toml`、`Cargo.lock` 与 `tauri.conf.json` 已对齐 0.1.2。IPC 实现对齐 4bae4dd 已锁定的三个字段，无新增命令或事件。 | `cargo check --locked`、`cargo test --locked`（42/42）、`cargo clippy --locked --all-targets -- -D warnings` 通过。手柄震感、真实 Resolve 混合 DPI 跨屏及光环联动待实机复核，下一棒由反重力汇整打包 v0.1.2。 |
