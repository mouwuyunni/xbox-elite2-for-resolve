# XD Resolve

面向 Windows 端 **DaVinci Resolve（达芬奇）** 调色工作流的 **Xbox 精英二代手柄（Elite Series 2）** 专属映射工具。

基于 **Tauri v2（Rust + React 19 + TypeScript + Tailwind CSS + Framer Motion）** 构建，主打低延迟原生 XInput 1.4 轮询、非线性调色手感、透明穿透 HUD / 虚拟光标光环，以及防死锁输入看门狗。

---

## 核心特性

- **原生 250Hz XInput 1.4 调色引擎**：亚像素累积拖拽、指数响应曲线、径向死区与 Snapback 回弹滤波，告别摇杆松手过冲。
- **多布局相对坐标标定**：按 `Resolve.exe` 窗口客户区相对比例（`0.0 ~ 1.0`）记录色轮、亮度环、复位点与切页图标，原生支持 Per-Monitor DPI Aware V2、多屏布局切换与连续引导标定。
- **屏幕边缘分段重抓（Re-center Drag）**：长行程拖拽贴近屏幕边缘时自动松键、回锚、续拖，全程受看门狗保护。
- **透明穿透悬浮层**：
  - `360×48` 极简 HUD 状态条：自动停靠 Resolve 所在显示器，实时展示当前色轮、修饰层提示与权限状态。
  - `64×64` 虚拟光标光环：紧凑小窗不覆盖全屏，不干扰达芬奇 GPU 视口渲染。
- **盲操微震反馈**：切槽轻震（首槽双震）、修饰层切换与看门狗拦截均有独立震动提示。
- **最高优先级防死锁看门狗**：一旦切出达芬奇、手动移动物理鼠标、手柄断连或挂起映射，无条件立即释放虚拟鼠标按键与修饰键。
- **内置签名自动更新**：支持软件内检查更新、一键下载校验并静默覆盖重启。

---

## 快速上手

1. 前往 [Releases](https://github.com/mouwuyunni/xbox-elite2-for-resolve/releases) 下载最新的 `*-setup.exe`（NSIS 安装包）并安装。
2. 连接 Xbox 精英二代手柄（蓝牙 / 无线接收器 / 有线均可），推荐在 Xbox Accessories 中设置背键：
   - **上排背键** = `LB / RB`（循环切换一级色轮）
   - **下排背键** = `LS / RS`（按住 `LS` 进入 30% 精调层；短按 `RS` 单节点对比 `Ctrl+D`，长按全局对比 `Shift+D`）
3. 打开 **DaVinci Resolve** 并进入调色页，首次启动 `XD Resolve` 时跟随 3 步引导进入「坐标标定页」，用「连续引导标定」依次点选色轮与亮度环中心即可开始调色。

---

## 默认键位速查

| 按键 | 默认层 | 按住 `LS`（30% 精调 + 扩展层） | 全屏检视层（长按 `A`） |
| :--- | :--- | :--- | :--- |
| **`LB` / `RB`** | 切换一级色轮（Lift / Gamma / Gain / Offset） | 切换左侧槽位页 | 锁定防误触 |
| **`LT` / `RT`** | 控制当前色轮亮度环 | 30% 慢速精调亮度环 | 扣住 `RT` 闪切 `Ctrl+D` 对比（松手还原） |
| **左摇杆** | 控制当前激活色轮 2D 拖拽 | 30% 精调色轮 | 锁定防误触 |
| **右摇杆 / 十字键** | 自动切 HDR 面板并拖拽 / 切换 HDR 分区 | 十字键切上/下片段与节点 | 锁定防误触 |
| **`Y`** | 短按 `Alt+S`（建 1 节点）/ 长按连建 4 节点 | `Alt+P`（并行节点） | — |
| **`B`** | `Ctrl+Z`（撤销） | `Ctrl+Shift+Z`（重做） | — |
| **`X`** | 切换【锚点调色模式】↔【虚拟光标模式】 | `Shift+H`（蒙版高亮） | — |
| **`A`** | 短按播放/暂停（光标模式为左键）/ 长按全屏检视 | 光标模式为中键吸色 | 松手自动退出全屏并还原 |
| **`View` / `Menu`** | 长按 `View` 挂起/恢复；`Menu` 呼出主配置台 | — | — |

---

## 安全提示（Windows SmartScreen 与哈希校验）

本项目为个人开源软件，尚未购买商业 EV 代码签名证书。首次下载运行安装包时，Windows Defender SmartScreen 可能会弹出「Windows 已保护你的电脑」提示：

- 所有正式安装包均由本仓库 [GitHub Actions](.github/workflows/release.yml) 基于公开源码自动构建并签名。
- 你可以在对应 Release 页面下载 `SHA256SUMS.txt`，在 PowerShell 中运行以下命令核对文件完整性：
  ```powershell
  Get-FileHash .\XD-Resolve_x.x.x_x64-setup.exe -Algorithm SHA256
  ```
- 核对无误后，在 SmartScreen 弹窗点击 **「更多信息」→「仍要运行」** 即可。

---

## 本地开发

环境要求：**Windows 10/11**、**Node.js 20+**、**Rust（stable）**、**WebView2 Runtime**。

```powershell
# 安装前端依赖
npm install

# 启动 Tauri 开发模式
npm run tauri dev

# 前端类型检查与构建
npm run build

# 后端编译与单元测试
cd src-tauri && cargo check --locked && cargo test --locked
```

---

## 开源协议

本项目采用 [MIT License](LICENSE) 开源。
