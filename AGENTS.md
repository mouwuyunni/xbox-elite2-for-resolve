# AGENTS.md — AI 协同开发规约

本项目为 **`xbox-elite2-for-resolve`**：面向 Windows 端 DaVinci Resolve（达芬奇）调色的 Xbox 精英二代手柄专属映射工具。

## 1. 技术栈与目录归属（强边界铁律）

项目采用 **Tauri v2（Rust 后端 + React 19 / TypeScript / Tailwind CSS / Framer Motion 前端）**。两个 AI 必须严格遵守单向修改权，严禁越界修改对方目录：

| 协作角色 | 专属代码目录 | 职责范围 | 禁区 |
| :--- | :--- | :--- | :--- |
| **反重力（Antigravity）** | `src/`、`index.html`、`tailwind.config.*`、`vite.config.*` | 主配置台、穿透 HUD 状态条、虚拟光标光环、M3 Expressive 动效与前端 Mock 层 | **严禁修改 `src-tauri/src/` 下的任何 Rust 代码** |
| **Codex** | `src-tauri/` | XInput 1.4 轮询、状态机、非线性曲线、SendInput 模拟、DPI/坐标映射、IPC Commands/Events | **严禁修改 `src/` 下的任何前端组件与样式文件** |
| **双端共享契约** | `docs/SPEC.md`、`PROJECT_STATUS.md` | IPC 协议、数据结构与进度同步 | 任何跨端字段修改必须**先更新 `docs/SPEC.md`**，严禁私自改名 |

---

##  2. 强制开工、文档权限与完工门禁（Definition of Done）

### 2.1 开工检查
每次新会话动手写代码前，必须依次执行：
1. 在终端执行 `git status`、`git pull --rebase` 与 `git log -n 5 --stat`，拉齐远程最新代码并确认上一棒改动。
2. **依赖自检**：若本地缺少 `node_modules/`，或本次 `git pull` 的变动包含 `package.json` / `package-lock.json`，立即执行 `npm install`（后端 Rust 依赖由 `cargo check` 自动补齐，无需手动安装）。
3. 通读 `AGENTS.md`、`docs/SPEC.md`、`PROJECT_STATUS.md`，确认当前阶段目标与禁区后再开工。

### 2.2 文档分级修改权
* `AGENTS.md`：**只读**。未经用户明确指示，严禁 AI 自行修改本文件。
* `docs/SPEC.md`：**契约先行**。仅当需要增删或修改 IPC Command/Event、状态机状态或配置 JSON 字段时修改；必须**先更新本文件，再写业务代码**。
* `PROJECT_STATUS.md`：**每轮必更**。任何代码或配置变更结束前必须更新勾选状态，并在「最近交接记录」顶部追加 1 条记录（仅保留最近 5 条，超出的直接删除旧条目）。

### 2.3 完工硬门禁（缺一即视为任务未完成）
结束本轮回复前，必须同时满足以下 4 项：
1. 编译/检查通过（Codex 跑通 `cargo check && cargo test`；反重力跑通 `npm run build`）。
2. 若涉及跨端字段变更，已同步更新 `docs/SPEC.md` 并核对 `camelCase` 一致性。
3. 已更新 `PROJECT_STATUS.md`（包含：变更摘要、涉及文件、是否改动 IPC、已知遗留问题、下一棒建议动作）。
4. 在最终回复末尾固定输出一行 **【文档同步状态】**，明确汇报已更新的文件及是否已执行 `git commit`。

---

## 3. 前端视觉与交互规范（反重力专属）

主配置台默认遵循 **Material 3 Expressive 浅色 / 深色双主题无边框风格**（默认浅色，顶部导航栏支持切换并本地持久化）；透明浮窗 `hud` 与 `cursor-halo` 始终保持深色半透明玻璃态以贴合达芬奇暗场视口：

* **布局架构**：主配置台采用 **可折叠 Navigation Rail / Drawer（含 Expressive 快捷操作 FAB 与底部更新卡片）** + **Bento Grid** 卡片布局。
* **浅色 Tonal 层级（默认，无边框色阶对比，禁止生硬 1px 高对比度框线）**：
  * 基础画布（Surface）：`#F0F4FB`
  * 侧边导航轨（Surface Container Low）：`#E5EDF9`
  * 容器卡片（Surface Container Lowest / Bento Card）：`#FFFFFF`
  * 内凹槽 / 悬浮态表面（Surface Container / High）：`#EBF1FA` / `#DFE9F7`
  * 核心主操作色与容器色（Primary / Secondary Container / Tertiary Container）：`#2563EB` / `#CFE0FC` / `#E9E1FF`
* **深色 Tonal 层级（切换深色主题时生效）**：
  * 基础画布（Canvas Base）：`#121316`
  * 侧边导航轨 / 内凹区（Rail / Recessed）：`#16171A`
  * 容器卡片（Container / Bento Card）：`#1E1F22`
  * 悬浮态 / 激活态表面（Elevated / Active）：`#282A2E`
  * 核心主操作色（Primary Action / Accent）：`#3B82F6`
* **动效语言**：使用 Framer Motion 空间弹簧物理缓动（Spatial Spring Physics Easing）搭配 M3 Expressive 形态细节（按压圆角形变 Shape Morphing、连体分段按钮组 Connected Button Group、带停靠点间隙进度条），避免机械线性过渡。
* **多窗口性能红线**：
  * `hud` 与 `cursor-halo` 必须保持透明、无边框、置顶且开启鼠标穿透（`ignoreCursorEvents = true`）。
  * `cursor-halo` 必须是紧凑小窗口（默认 `64x64px`），**严禁创建覆盖全屏的透明覆盖层**，以免干扰达芬奇 GPU 视口渲染。

---

## 4. 后端底层工程护栏（Codex 专属）

1. **原语数据驱动，禁止硬编码业务**：Rust 后端只实现通用物理原语（`drag_2d`、`drag_1d`、`virtual_cursor`、`action_macro`、`scroll`）与通用触发器（`instant`、`tap_hold`、`momentary_toggle`、`hold_layer`），不得把“一级色轮 / 色温 / 色彩增强”等具体调色工具写死在核心引擎逻辑中。
2. **输入安全与防死锁看门狗（最高优先级）**：
   - 必须维护全局**单光标互斥锁（Cursor Lock）**，同一时刻仅允许一个拖拽锚点占用光标。
   - 一旦发生前台窗口离开 `Resolve.exe`、手柄断连、用户手动移动物理鼠标、暂停映射或进程 Panic，后端必须**无条件立即补发 `MOUSEEVENTF_LEFTUP` / `MOUSEEVENTF_MIDDLEUP`** 及释放已按下的修饰键。
3. **手感与抗干扰**：
   - 摇杆释放必须经过 **Snapback（回弹过冲）滤波**。
   - `SetCursorPos` 跳转至锚点后保留可配置的握手延时（默认 `12ms`）再按下鼠标键。
   - 所有快捷键宏强制使用 **硬件扫描码（`KEYEVENTF_SCANCODE`）** 分步发送，避免被中文输入法拦截。
4. **高分屏与权限**：进程必须声明 `Per-Monitor DPI Aware V2`；所有拾取坐标按 `Resolve.exe` 窗口客户区相对比例（`0.0..=1.0`）存储；启动及切入前台时检测 UIPI 权限隔离状态并推送给前端。
