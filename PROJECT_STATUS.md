# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 4 Batch 1 已合流打包 v0.1.2（桌面 EXE 与 v0.1.2 标签已就绪，待实机复核后可推进 Batch 2）`
* **架构状态**：需求原语、触发器模型、M3 Expressive 视觉规约与 IPC 契约已在 `docs/SPEC.md` v0.1 锁定（已含 Batch 1 `haptics` / `hudPosition` / `isVirtualMouseDown` 向后兼容扩展）。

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
- [x] Batch 1 契约与前端：`docs/SPEC.md` 锁定 `haptics`、`hudPosition`、`isVirtualMouseDown` 向后兼容字段；前端完成 `CursorHaloWindow` 左键按压缩圈与 `TuningView` 盲操震动/HUD 停靠配置卡片
- [x] Batch 1 后端（Codex）：XInput 盲操微震反馈、多屏 HUD 自动跟随 Resolve 显示器与停靠位、`isVirtualMouseDown` 透传、混合宏 `wait` 严格保序执行、前后端版本号统一为 `0.1.2`
- [x] Batch 1 汇整打包：完成 `v0.1.2` Release EXE 打包、桌面覆盖更新与 `v0.1.2` Git 标签推送
- [ ] Batch 2：多布局坐标预设（`layouts` 解耦 + 旧配置无损迁移 + 一键切换）与屏幕边缘分段重抓（Re-center Drag）
- [ ] Batch 3（按需拉取）：变频连发轴原语（剪辑页穿梭）、便携 `.exe` 一键热更新、可视化贝塞尔曲线 / 宏与槽位编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### v0.1.2 实机复核与 Batch 2 启动入口

> `v0.1.2` 已完成前后端合流打包并覆盖桌面端（`v0.1.2` 标签已推送）。
>
> **v0.1.2 实机复核项**：
> - 精英二代手柄实测：切槽轻震（24ms）、回到首槽双震、持续推未标定槽位仅提醒一次、失焦/挂起立即停震；
> - 混合 DPI 双屏实测：拖动 Resolve 到副屏验证 HUD 顶部/底部居中停靠，设为「仅标定时显示」时标定仍强制弹出（Resolve 不在前台时回退主屏居中）；
> - 虚拟光标按住 `A` 时确认 64×64 光环随按住/松开/看门狗释放实时缩圈与复原。
>
> 复核通过后即可进入 **Batch 2（多布局坐标预设 + 屏幕边缘分段重抓）**，先在 `docs/SPEC.md` 锁定 `layouts` Schema 与迁移规则再并行开发。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Antigravity | 拉取 Codex Batch 1 后端提交（`458a1a5`）完成 `v0.1.2` 前后端汇整合流。同步 `package.json` 与 `src/config/release.ts` 版本号至 `0.1.2` 并补充简短更新日志；执行 `tauri build --no-bundle` 编译优化版 Release `.exe` 并直接覆盖桌面端；推送 `v0.1.2` 标签至 `origin`。未改动 `src-tauri/` 与 IPC 契约。 | `tsc --noEmit && vite build` 与 `tauri build --no-bundle`（v0.1.2）零报错通过，桌面 `Xbox Elite 2 for Resolve.exe` 已更新。 |
| 2026-12-01 | Codex | 完成 Batch 1 后端。`src-tauri/src/input/xinput.rs` 与 `backend.rs` 调度 24 ms 脉冲、双震和强制归零。`resolve/` 与 `windows_ui.rs` 按主窗口显示器工作区停靠 HUD。`state/{profile,runtime,machine,trigger}.rs` 与 `output/win32.rs` 实现兼容字段、实际左键按压状态和混合宏保序及中断取消。`Cargo.toml`、`Cargo.lock` 与 `tauri.conf.json` 已对齐 0.1.2。IPC 实现对齐 4bae4dd 已锁定的三个字段，无新增命令或事件。 | `cargo check --locked`、`cargo test --locked`（42/42）、`cargo clippy --locked --all-targets -- -D warnings` 通过。手柄震感、真实 Resolve 混合 DPI 跨屏及光环联动待实机复核，下一棒由反重力汇整打包 v0.1.2。 |
| 2026-12-01 | Antigravity | 启动 Phase 4 Batch 1（契约先行 + 前端同步落地）。在 `docs/SPEC.md` 新增 3 个向后兼容字段：`AppProfile.haptics`、`AppProfile.hudPosition` 与 `RuntimeState.isVirtualMouseDown`，同步更新第 6 节多屏 HUD 定位说明；在 `src/ipc/` 补齐类型、默认解析、强校验与 Mock 开关；在 `CursorHaloWindow.tsx` 接入 `isVirtualMouseDown` 左键按压缩圈与高亮反馈；在 `TuningView.tsx` 新增「XInput 盲操微震反馈 + HUD 停靠位置」M3 Expressive Bento 配置卡片。未改动 `src-tauri/` 任何文件。下一棒交由 Codex 按 `docs/SPEC.md` 实现 Batch 1 后端四项能力。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过。 |
| 2026-12-01 | Antigravity | 拉取 Codex 后端四项整改（`39e80ed`）完成 `v0.1.1` 前后端汇整合流。更新 `package.json` 与 `src/config/release.ts` 版本号至 `v0.1.1` 并补充简短功能更新日志；执行 `tauri build --no-bundle` 重新编译独立 Release `.exe` 并覆盖桌面端；推送 `v0.1.1` 标签至 `origin`。未改动 `src-tauri/` 与 IPC 契约。遗留说明：当前命令会话 `gh auth status` 显示未登录，已附一键 `gh release create` 与网页发版直达入口供用户确认后发布。 | `tsc --noEmit && vite build` 与 `tauri build --no-bundle`（Release 优化编译）均零报错通过，桌面 `Xbox Elite 2 for Resolve.exe` 已更新。 |
| 2026-12-01 | Codex | 完成后端四项整改。resolve、output/win32 与 backend 校验主窗客户区命中并逐项恢复已发送的切换动作；instance、lib 与 commands 负责会话互斥、重复唤起和提权交接；state/profile 及 input/xinput 校验按键和宏边界；build.rs 与 capabilities 限定窗口权限。IPC 无变更。下一棒由反重力汇整并发布 v0.1.1。 | cargo check --locked、cargo test --locked（36/36）、cargo clippy --locked --all-targets -- -D warnings 通过。原生隔离桌面覆盖透明光环与二级窗口，命名对象测试覆盖交接；已核对构建生成的 ACL。实际 Resolve 窗口样式、双屏手柄联动与交互式 UAC 待发布前实测。 |
