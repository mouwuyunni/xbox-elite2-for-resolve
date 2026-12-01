# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 4 第一批进行中（SPEC 契约与前端交互已落盘，待 Codex 落地后端四项能力）`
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
- [x] `src/styles/`：落地 Material 3 Expressive 浅/深色双主题 Tonal Token、全局透明安全基线与 Framer Motion 空间弹簧预设
- [x] `src/windows/hud/`：极简无边框透明穿透状态条（适配 `360×48px`，展示模式徽章、激活色轮、按住修饰层动态键位提示、光标锁指示、标定提示与 UIPI/看门狗告警态）
- [x] `src/windows/halo/`：64×64px 虚拟光标光环（带呼吸光晕、中心准星微点、弹簧状态缩放与精调层内环反馈）
- [x] `src/windows/main/`（P2-A 外壳）：自定义无边框标题栏（连笔 XD 徽标、浅/深色切换、拖动区、最小化/托盘隐藏、实时连接与挂起切换）+ 可折叠 Navigation Rail（含快捷标定 FAB 与左下角版本/检查更新/更新日志卡片）+ 4 视图 Bento Grid
- [x] `src/windows/main/`（P2-B 业务流）：完整多点坐标标定闭环（主锚点/亮度环/复位点/切页图标拾取写入、整页同步切页图标、连续引导标定、单槽位灵敏度调节）、4 轴 6 参数曲线滑块编辑 + 预设 + 双摇杆/双扳机 30Hz 遥测、配置 JSON 导出/导入/恢复默认与全局 Toast 反馈

### Phase 3：联调与达芬奇实机打磨
- [x] 为主窗口补齐标题栏权限，标定期间向 HUD 传递目标点位名称
- [x] 前后端 IPC 联调与坐标拾取闭环验证
- [x] 达芬奇单屏实测：一级色轮 + 亮度环 + `LS` 精调层 + 虚拟光标光环 + `Ctrl+F` 全屏 `RT` 闪切 `Ctrl+D` 对比 + 看门狗（实机验收通过）
- [x] 完成 v0.1.0 六项总体代码审阅，记录下一轮输入安全与连续标定回归项
- [x] 前端审阅整改（P1/P2）+ M3 Expressive 深度精修（独立标定会话、末尾解码、托盘自动停遥测、严格 SemVer/超时、导入与 Mock 强校验）
- [x] 后端审阅整改（P0/P1，Codex）：鼠标命中窗口校验、单实例唯一输出权、全屏中断逐项恢复、键名强校验与浮窗 ACL 收紧
- [x] 汇整合流、重新打包 `v0.1.1` Release EXE 并更新桌面端与 `v0.1.1` Git 标签（待终端 `gh` 授权或网页一键发布 Release 附件）
- [ ] 手感参数长期打磨与后续功能拓展（HDR/顶栏深度使用、曲线细调与 V2 扩展项）

### Phase 4：进阶能力与 V2 扩展池
- [x] Batch 1 契约与前端：`docs/SPEC.md` 锁定 `haptics`、`hudPosition`、`isVirtualMouseDown` 向后兼容字段；前端完成 `CursorHaloWindow` 左键按压缩圈与 `TuningView` 盲操震动/HUD 停靠配置卡片
- [ ] Batch 1 后端（Codex）：XInput 盲操微震反馈、多屏 HUD 自动跟随 Resolve 显示器与停靠位、`isVirtualMouseDown` 透传、混合宏 `wait` 严格保序执行、同步后端版本号
- [ ] 多布局坐标预设（默认 / 开画廊 / 开浮动示波器）
- [ ] 屏幕边缘分段重抓（Re-center Drag）
- [ ] 可视化贝塞尔响应曲线编辑器 + 实时摇杆矢量遥测仪表盘
- [ ] 可视化自定义宏与槽位页编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### 给 Codex 的 Batch 1 后端开工入口

> `docs/SPEC.md` 已按「契约先行」锁定 3 个向后兼容字段：`AppProfile.haptics?: HapticsConfig`、`AppProfile.hudPosition?: "bottom" | "top" | "hidden"`、`RuntimeState.isVirtualMouseDown?: boolean`；前端 `src/` 侧类型、校验、Mock、光环按压反馈及手感页「盲操微震 + HUD 停靠」界面已同步就绪并推送至 `origin/main`。
>
> 请 Codex 在 `src-tauri/` 侧完成 Batch 1 四项后端能力（不改动 `src/`）：
> 1. **XInput 盲操微震反馈**：接入 `XInputSetState` 短脉冲马达控制，遵守 `profile.haptics`（省略时走默认：`enabled: true, intensity: 0.35` 全开）；切色轮/槽位短震（切回第 1 个槽位双脉冲）、进出按住层/切虚拟光标短震、看门狗/UIPI/未标定拦截提醒震；暂停/失焦/断连/退出时确保马达归零。
> 2. **双屏 HUD 自动跟随 Resolve 显示器与停靠位**：在 `windows_ui.rs` 依据 `Resolve.exe` 所在显示器工作区（`MonitorFromWindow` + `GetMonitorInfoW`）将 `hud` 居中停靠在底部或顶部（遵循 `profile.hudPosition`，`hidden` 时日常隐藏但 `mode === "calibrating"` 仍强制显示）。
> 3. **虚拟光标左键按下态 + 混合宏 `wait` 顺序修正**：`RuntimeState` 补 `is_virtual_mouse_down: bool`（`camelCase`：`isVirtualMouseDown`），在虚拟光标 `mouse_left_hold` 期间置 `true`；修正含 `wait` 与 `internal` 的混合宏按声明顺序执行，不再提前触发 `wait` 之后的内部指令。
> 4. **同步后端版本元数据**：将 `src-tauri/Cargo.toml` 与 `src-tauri/tauri.conf.json` 版本号同步至 `0.1.2`（或与下一发版对齐）。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Antigravity | 启动 Phase 4 Batch 1（契约先行 + 前端同步落地）。在 `docs/SPEC.md` 新增 3 个向后兼容字段：`AppProfile.haptics`、`AppProfile.hudPosition` 与 `RuntimeState.isVirtualMouseDown`，同步更新第 6 节多屏 HUD 定位说明；在 `src/ipc/` 补齐类型、默认解析、强校验与 Mock 开关；在 `CursorHaloWindow.tsx` 接入 `isVirtualMouseDown` 左键按压缩圈与高亮反馈；在 `TuningView.tsx` 新增「XInput 盲操微震反馈 + HUD 停靠位置」M3 Expressive Bento 配置卡片。未改动 `src-tauri/` 任何文件。下一棒交由 Codex 按 `docs/SPEC.md` 实现 Batch 1 后端四项能力。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过。 |
| 2026-12-01 | Antigravity | 拉取 Codex 后端四项整改（`39e80ed`）完成 `v0.1.1` 前后端汇整合流。更新 `package.json` 与 `src/config/release.ts` 版本号至 `v0.1.1` 并补充简短功能更新日志；执行 `tauri build --no-bundle` 重新编译独立 Release `.exe` 并覆盖桌面端；推送 `v0.1.1` 标签至 `origin`。未改动 `src-tauri/` 与 IPC 契约。遗留说明：当前命令会话 `gh auth status` 显示未登录，已附一键 `gh release create` 与网页发版直达入口供用户确认后发布。 | `tsc --noEmit && vite build` 与 `tauri build --no-bundle`（Release 优化编译）均零报错通过，桌面 `Xbox Elite 2 for Resolve.exe` 已更新。 |
| 2026-12-01 | Codex | 完成后端四项整改。resolve、output/win32 与 backend 校验主窗客户区命中并逐项恢复已发送的切换动作；instance、lib 与 commands 负责会话互斥、重复唤起和提权交接；state/profile 及 input/xinput 校验按键和宏边界；build.rs 与 capabilities 限定窗口权限。IPC 无变更。下一棒由反重力汇整并发布 v0.1.1。 | cargo check --locked、cargo test --locked（36/36）、cargo clippy --locked --all-targets -- -D warnings 通过。原生隔离桌面覆盖透明光环与二级窗口，命名对象测试覆盖交接；已核对构建生成的 ACL。实际 Resolve 窗口样式、双屏手柄联动与交互式 UAC 待发布前实测。 |
| 2026-12-01 | Antigravity | 完成审阅第一档+第二档前端整改与 Material 3 Expressive 深度精修。新增 `src/windows/main/useCalibrationSession.ts`（独立会话 ID、单次稳定 `coord_picked` 监听、可取消定时器）与 `src/ipc/validateProfile.ts`（严格校验导入与 Mock 配置）；修复 `calibrationUtils.ts` 末尾字段严格解码（兼容含 `::` 槽位 ID 并拒绝未知字段）；升级 `client.ts` 让 `useProfile` 稳定引用、隐藏至托盘自动停 30Hz 遥测并串行化启停；升级 `release.ts`/`UpdateModal.tsx` 严格 SemVer 校验、8s 超时与按 `.exe` 资产切换按钮文案；全面强化 M3 Expressive Tonal 色阶、Hero 渐层卡、NavRail 快捷标定 FAB、连体胶囊形变按钮组与带停靠点间隙进度条；按用户明确授权更新 `AGENTS.md` 第 3 节为默认浅色双主题规范。未改动 `src-tauri/` 与 IPC 契约。下一棒交由 Codex 完成后端 P0/P1 四项整改后汇整合流发 `v0.1.1`。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，并通过 Node 回归脚本验证 `decodePickTarget`、`parseStrictSemver` 与 `validateAppProfile` 边界用例。 |
| 2026-11-30 | Codex | 审阅 v0.1.0（63fd0a8）的输入引擎、Win32 窗口、IPC、标定与配置界面。仅更新本看板，IPC 无变更。下一棒先处理鼠标点位命中与多实例输出互斥，再补全屏闪切中断恢复、标定取消、订阅生命周期及混合 DPI 验收。 | cargo check --locked、cargo test --locked（28/28）及 npm.cmd run build 通过。内存样例确认含双冒号的槽位 ID 会写错坐标、无版本号的发布标签会显示为最新。本轮未操作 Resolve 或手柄。 |
