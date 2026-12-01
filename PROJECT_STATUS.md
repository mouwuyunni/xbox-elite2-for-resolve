# PROJECT_STATUS.md — 项目进度与交接看板

* **项目名称**：`xbox-elite2-for-resolve`
* **当前阶段**：`Phase 3 审阅整改中（前端 P1/P2 与 M3 Expressive 精修已完工，待 Codex 完成后端 P0/P1 后合流发新版）`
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
- [ ] 后端审阅整改（P0/P1，Codex）：鼠标命中窗口校验、单实例唯一输出权、全屏中断逐项恢复、键名强校验与浮窗 ACL 收紧
- [ ] 汇整合流、重新打包 Release EXE 并通过 `gh` 自动发布 `v0.1.1` 到 GitHub Releases
- [ ] 手感参数长期打磨与后续功能拓展（HDR/顶栏深度使用、曲线细调与 V2 扩展项）

### Phase 4：V2 扩展池（按需拉取）
- [ ] 可视化贝塞尔响应曲线编辑器 + 实时摇杆矢量遥测仪表盘
- [ ] 多布局坐标预设（默认 / 开画廊 / 开浮动示波器）
- [ ] 屏幕边缘分段重抓（Re-center Drag）
- [ ] 可视化自定义宏与槽位页编辑器

---

## 下一步交接入口（可直接复制给对应 AI）

### 给 Codex 的后端审阅整改交接入口（v0.1.1 前置）

> 前端审阅项（标定会话拆分与竞态消除、槽位 `::` 末尾严格解码、隐藏至托盘自动停 30Hz 遥测、GitHub 更新严格 SemVer 与 8s 超时、JSON 导入与 Mock 强校验）以及 M3 Expressive 精修已推送至 `origin/main`。
>
> 请 Codex 在 `src-tauri/` 侧集中收口以下 4 项后端审阅问题（不改 `src/`，保持 IPC 契约不变）：
> 1. **【P0】鼠标按下/滚轮/起手拖拽命中窗口校验**：发 `DOWN`/滚轮/拖拽起手前验证光标下的实际窗口确属目标 `Resolve.exe` 主窗口（排除副屏其他应用与 Resolve 二级弹窗），命中失败则取消动作，安全 `UP` 仍须无条件放行。
> 2. **【P0】单实例唯一输出权与重复启动唤起**：启动输入线程前获取同一 Windows 登录会话的唯一互斥锁；重复双击 `.exe` 时直接唤起已驻留托盘的主配置台窗口并退出新实例；UAC 提权重启时显式交接/释放锁避免竞态。
> 3. **【P1】全屏 `A + RT` 中途物理鼠标/看门狗中断的逐动作恢复**：按每个已生效切换动作独立记录生效阶段，避免 `RT` 组合键尚未发出主键导致已生效的全屏 `Ctrl+F` 跳过退出恢复；失焦时继续禁止向非目标窗口补发快捷键。
> 4. **【P1】严格键名与 XInput 绑定保存校验 + 浮窗 ACL 收紧**：`profile.rs` 保存校验复用执行器扫描码支持键名表与标准 XInput 键表，限制 `wait.ms` 与宏长度并返回具体字段路径；通过 `build.rs` 与 `capabilities/default.json` 将写配置、标定、遥测开关、挂起和提权命令限定给 `main`，两浮窗仅保留只读状态与事件订阅。
>
> 完成后推送 `origin/main`，由反重力拉取汇整、打包最新 Release `.exe`、更新桌面并通过 `gh` 自动发布 GitHub Release `v0.1.1`。

---

## 最近交接记录（Session Log）
| 日期 | 协作者 | 完成内容 | 验证状态 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Antigravity | 完成审阅第一档+第二档前端整改与 Material 3 Expressive 深度精修。新增 `src/windows/main/useCalibrationSession.ts`（独立会话 ID、单次稳定 `coord_picked` 监听、可取消定时器）与 `src/ipc/validateProfile.ts`（严格校验导入与 Mock 配置）；修复 `calibrationUtils.ts` 末尾字段严格解码（兼容含 `::` 槽位 ID 并拒绝未知字段）；升级 `client.ts` 让 `useProfile` 稳定引用、隐藏至托盘自动停 30Hz 遥测并串行化启停；升级 `release.ts`/`UpdateModal.tsx` 严格 SemVer 校验、8s 超时与按 `.exe` 资产切换按钮文案；全面强化 M3 Expressive Tonal 色阶、Hero 渐层卡、NavRail 快捷标定 FAB、连体胶囊形变按钮组与带停靠点间隙进度条；按用户明确授权更新 `AGENTS.md` 第 3 节为默认浅色双主题规范。未改动 `src-tauri/` 与 IPC 契约。下一棒交由 Codex 完成后端 P0/P1 四项整改后汇整合流发 `v0.1.1`。 | `npm.cmd run build`（`tsc --noEmit && vite build`）零报错通过，并通过 Node 回归脚本验证 `decodePickTarget`、`parseStrictSemver` 与 `validateAppProfile` 边界用例。 |
| 2026-11-30 | Codex | 审阅 v0.1.0（63fd0a8）的输入引擎、Win32 窗口、IPC、标定与配置界面。仅更新本看板，IPC 无变更。下一棒先处理鼠标点位命中与多实例输出互斥，再补全屏闪切中断恢复、标定取消、订阅生命周期及混合 DPI 验收。 | cargo check --locked、cargo test --locked（28/28）及 npm.cmd run build 通过。内存样例确认含双冒号的槽位 ID 会写错坐标、无版本号的发布标签会显示为最新。本轮未操作 Resolve 或手柄。 |
| 2026-11-30 | Antigravity | 全面升级前端为 Material 3 Expressive 浅色/深色双主题（默认浅色）。`src/styles/theme.css` 重构为双套 M3 Tonal 色阶与按压圆角形变（Shape Morphing）及粗轨道滑块；`TitleBar.tsx` 接入连笔 XD 徽标与顶部浅/深色弹簧切换开关；`NavRail.tsx` 升级为 M3 Secondary Container 激活胶囊并在左下角落地「版本 + 更新日志 + 检查更新」入口；新增 `src/config/release.ts` 与 `src/components/UpdateModal.tsx` 接入 GitHub Releases（方案 A）检查更新与简短功能更新日志；修复总览页右下角按钮换行并升级为 M3 连体分段按钮组与带停靠点粗进度条，HUD 实时镜像保留深色达芬奇视口画布。未改动 `src-tauri/` 任何代码与 IPC 契约。 | `npm.cmd run build` 与 `npm.cmd run tauri build -- --no-bundle` 零报错通过，已重新打包 Release `.exe`。 |
| 2026-11-30 | Antigravity | 实机验收一级色轮核心链路全部通过。按用户需求将应用图标 `src-tauri/icons/icon.ico` 替换为白底圆角连笔「XD」英文变体图标（7 档分辨率 16~256px），并执行 `tauri build --no-bundle` 生成独立 Release 可执行文件 `src-tauri/target/release/xbox-elite2-for-resolve.exe`（约 10.0 MB）。未改动 `src-tauri/src/` Rust 代码与 IPC 契约。下一棒结合长期实际调色体验按需推进手感调优与 Phase 4 扩展项。 | `npm.cmd run build` 与 `npm.cmd run tauri build -- --no-bundle` 零报错通过，Release `.exe` 已生成。 |
| 2026-11-30 | Antigravity | 启动 Tauri 桌面端联调时捕获 Windows 下 Vite 监听 `src-tauri/target/` 触发 `EBUSY` 报错；在 `vite.config.ts` 增加 `server.watch.ignored: ["**/src-tauri/**"]` 后恢复正常并已拉起 `xbox-elite2-for-resolve.exe`。未改动 IPC 契约及 `src-tauri/` 文件。下一棒继续按上方清单完成达芬奇与手柄实机验收。 | `npm.cmd run build` 零报错通过，`npm.cmd run tauri dev` 成功编译并在 Windows 拉起桌面端运行。 |
