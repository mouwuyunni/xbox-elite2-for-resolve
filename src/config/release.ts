import {
  ipc,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from "../ipc";

export type { UpdateCheckResult, UpdateProgressEvent };

export const APP_VERSION = "0.2.6";
export const GITHUB_REPO = "mouwuyunni/xbox-elite2-for-resolve";
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;
const GITHUB_LATEST_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const FETCH_TIMEOUT_MS = 8000;

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export interface ChangelogRelease {
  version: string;
  date: string;
  items: Array<{ kind: "新增" | "优化" | "修复"; text: string }>;
}

/**
 * 简短面向用户的功能更新日志（只记录功能添加与修改）
 */
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "v0.2.6",
    date: "2026-12-25",
    items: [
      { kind: "修复", text: "修复键位映射与手感调校切页触发的无限重渲染报错，并修复曲线自定义控制点拖拽与双击加点的坐标偏移问题" },
      { kind: "修复", text: "修复精英二代正面 LT/RT 热区被 LB/RB 遮挡、正背面引导线与端点圆点被手柄图裁切、背面顶部引线交叉及摇杆误点亮 P2/P4 的问题，默认 1080×720 展开侧栏即可完整展示三栏引导线" },
      { kind: "修复", text: "重构键盘快捷键单实例录制并支持按物理键码识别 Shift+数字/符号与中文输入法按键，修复连续标定暂停丢点、快速切换拾取竞态、灵敏度滑块回弹闪烁及关闭修饰层时拾取复活" },
      { kind: "优化", text: "优化深色模式挂起态花瓣按钮与危险确认按钮的高对比度及防折行排版，改进 HUD 360px 精调层提示防裁切、波浪进度条正圆动态缩放与手感页底部悬浮保存条" },
      { kind: "优化", text: "后端 30Hz 遥测定向推送至主窗口并在隐藏/最小化到托盘时自动休眠，修复切页图标采样残留覆盖与中断无提示、提权重启不静默缩盘、更新下载进度 60ms 节流与主窗最小 880×620 约束" },
      { kind: "新增", text: "新增面向新用户的完整图文保姆级使用指南（docs/USER_GUIDE.md），附带 12 张全局与局部界面高清图解" },
    ],
  },
  {
    version: "v0.2.5",
    date: "2026-12-20",
    items: [
      { kind: "优化", text: "全站升级 2025 Material 3 Expressive 视觉语言：采用极净中性冷灰白与高纯电光蓝配色，引入 10 瓣花瓣主控大按钮、正弦波浪进度条与饱满现代开关，并优化中英统一字重与排版" },
      { kind: "优化", text: "重构通顶极简侧栏与 44px 无边界轻顶栏，移除多余的窗口标题外框与重胶囊包裹，为配置画布释放更大视觉空间" },
      { kind: "优化", text: "键位映射页重构为无界开放画布：支持「手柄视图 / 列表视图」二选一与「正面 / 背面 · 背键」翻转，替换为透明去背归一化 Xbox 精英二代 Core 正/背面高清图并精准校准全部热区与聚光极细引线" },
    ],
  },
  {
    version: "v0.2.4",
    date: "2026-12-12",
    items: [
      { kind: "优化", text: "重绘高精度 Xbox 精英二代单色工程线稿按键图：精准还原机身轮廓、紧贴肩部的 LB/RB 与开窗裁剪的 LT/RT 扳机、16 刻度金属多面体圆盘十字键及中央竖排配置灯" },
      { kind: "优化", text: "将 4 枚金属背键（P3=LB / P1=RB / P4=LS / P2=RS）调整为手柄下沿独立线框剪影，同步保留三点按压联动高亮、键盘无障碍与大热区点击改键" },
      { kind: "优化", text: "按键引导线升级为 45° 公共通道工程折线并新增进场缩放坐标补偿与卡片尺寸监听，兼顾浅色 / 深色双主题清晰度且避免折线交叉遮挡" },
    ],
  },
  {
    version: "v0.2.3",
    date: "2026-12-02",
    items: [
      { kind: "新增", text: "键位映射页新增可折叠 Xbox 精英二代半透明 3D 线框透视示意图与实时硬件按压动效，支持 16 键及背键联动高亮与按住层跟随" },
      { kind: "新增", text: "新增独立「设置」页（随 Windows 启动与启动最小化到托盘点击即刻保存生效、日志诊断与新手引导集中管理），并重排左侧导航栏左下角布局" },
      { kind: "新增", text: "HUD 悬浮胶囊默认调整为顶部居中以避开达芬奇左下角调色参数条，支持视口内直接拖拽自由停靠、快捷停靠角与千分比精调" },
      { kind: "优化", text: "坐标标定页支持连续引导「暂停拾取（翻页用）/ 继续」、卡片右上角悬浮「修改标定」、槽位拖拽/按钮自由排序、切页图标激活态高亮采样识别及单槽位 0.2×~2.5× 灵敏度调节" },
      { kind: "优化", text: "多步宏点击坐标支持屏幕拾取与已标定槽位复用，支持重命名全部布局预设，穿透浮窗独立拆包并在空闲态零动画唤醒" },
      { kind: "修复", text: "修复达芬奇全屏窗口识别、拖拽起手握手与 Idle 安全释放，彻底消除取消标定后旧点击及前端回调残留写入旧目标的问题" },
    ],
  },
  {
    version: "v0.2.2",
    date: "2026-12-02",
    items: [
      { kind: "修复", text: "加固输入释放重试、物理鼠标/触摸板同帧接管、达芬奇同进程子窗口隔离与边界重抓防护，消除极端时序下的残留按键与过期宏点击" },
      { kind: "优化", text: "升级损坏配置自动备份（profile.recovery.*.json）与保存失败原子回滚，加固签名更新下载限流校验及退出/UAC 单实例锁安全交接" },
      { kind: "修复", text: "补齐未保存草稿切页拦截与手柄切布局无损合并，修复变频连发槽位（key_repeat_1d）多布局状态、连续标定跳过及切回拖拽时的零点防呆" },
      { kind: "优化", text: "支持变频连发轴完整组合键与键盘录制，开放长按修饰层（onHoldLayer）属性编辑与跨模式同步，并在 HUD 实时提示布局切换名称" },
    ],
  },
  {
    version: "v0.2.1",
    date: "2026-12-02",
    items: [
      { kind: "新增", text: "可视化键位映射、多步宏录制与槽位页/工具管理器，支持键盘直接录制组合键、达芬奇常用预设与自定义槽位多布局同步" },
      { kind: "新增", text: "变频连发轴原语（key_repeat_1d）：支持时间线 X/Y 单轴变速步进穿梭（0.5 ~ 60 Hz），无需坐标标定且不占用鼠标光标" },
      { kind: "新增", text: "响应曲线自定义控制点：支持在曲线画布上增删并拖拽最多 4 个控制点（Fritsch–Carlson 单调样条），可一键恢复指数公式" },
      { kind: "修复", text: "修复老配置升级后可能误弹首次引导、自动更新安装中可误关弹窗及重入检查更新等交互边界问题" },
    ],
  },
  {
    version: "v0.2.0",
    date: "2026-12-02",
    items: [
      { kind: "新增", text: "切换为标准 NSIS 安装包并接入 Ed25519 签名自动更新，支持软件内一键下载、自动释放看门狗并静默覆盖重启" },
      { kind: "新增", text: "设置页新增「随 Windows 启动」与「启动时最小化到托盘」开关（默认均关闭）" },
      { kind: "新增", text: "本地滚动日志（1 MiB × 3 份）与一键复制脱敏诊断报告 / 打开日志目录工具" },
      { kind: "新增", text: "首次启动 3 步引导弹窗（手柄检测、Resolve 权限检查与一键前往标定）" },
      { kind: "修复", text: "更新弹窗点击外链改由后端白名单调用系统默认浏览器打开，解决 WebView2 拦截跳转失败问题" },
    ],
  },
  {
    version: "v0.1.4",
    date: "2026-12-01",
    items: [
      { kind: "优化", text: "检查更新迁移至后端执行，优先拉取 GitHub Releases API，并在 403 限流或超时时自动降级通过网页重定向识别最新版本" },
    ],
  },
  {
    version: "v0.1.3",
    date: "2026-12-01",
    items: [
      { kind: "新增", text: "多布局坐标预设（单屏 / 双屏等）：支持总览与标定页一键切换、新建（可复制当前坐标）与删除，旧版四类坐标自动无损迁移" },
      { kind: "新增", text: "支持手柄快捷键切换布局，切换时轻震提示、同步刷新配置台并广播当前布局名称" },
      { kind: "新增", text: "屏幕边缘分段重抓（Re-center Drag）：长行程拖拽贴近屏边自动松键回锚续拖，手感页支持开关与触发边距调节" },
    ],
  },
  {
    version: "v0.1.2",
    date: "2026-12-01",
    items: [
      { kind: "新增", text: "XInput 盲操微震反馈：切槽轻震（首槽双震）、切层提示与安全拦截提醒，支持强度与分项开关" },
      { kind: "新增", text: "双屏 HUD 自动跟随 Resolve 所在显示器，支持底部居中 / 顶部居中 / 仅标定显示" },
      { kind: "优化", text: "虚拟光标按住左键时 64×64 光环实时缩圈高亮反馈" },
      { kind: "修复", text: "含延时（wait）的混合宏严格按步骤顺序执行，失焦立即取消剩余步骤" },
    ],
  },
  {
    version: "v0.1.1",
    date: "2026-12-01",
    items: [
      { kind: "优化", text: "Material 3 Expressive 界面升级：增强浅/深色层次、快捷标定 FAB、连体形变按钮与间隙进度条" },
      { kind: "修复", text: "防双开单实例保护：托盘驻留时再次双击 EXE 直接唤起已有配置台，避免重复触发手柄动作" },
      { kind: "修复", text: "鼠标点击/滚轮/拖拽新增窗口命中校验，避免双屏副屏误点或 Resolve 弹窗错位" },
      { kind: "修复", text: "全屏检视中途被打断时准确恢复状态，并消除连续标定丢点与取消竞态" },
      { kind: "优化", text: "主窗隐藏至托盘后自动停止 30Hz 遥测省资源，强化导入配置校验与更新检查" },
    ],
  },
  {
    version: "v0.1.0",
    date: "2026-11-30",
    items: [
      { kind: "新增", text: "Xbox 精英二代手柄直连达芬奇一级色轮、亮度环与 HDR 调色映射" },
      { kind: "新增", text: "相对客户区多点坐标连续标定与 4 轴响应曲线实时调校" },
      { kind: "新增", text: "透明悬浮 HUD 状态条、64×64 虚拟光标光环与全屏闪切对比" },
      { kind: "新增", text: "Material 3 Expressive 浅色 / 深色双主题切换与白底连笔 XD 图标" },
      { kind: "新增", text: "GitHub 远程版本检查更新与更新日志弹窗" },
    ],
  },
];

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export function parseStrictSemver(raw: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(raw.trim());
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ?? null,
  };
}

/** Returns > 0 if `remote` is strictly newer than `local`, null if either is non-semver. */
export function compareVersions(remote: string, local: string): number | null {
  const a = parseStrictSemver(remote);
  const b = parseStrictSemver(local);
  if (!a || !b) return null;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  // Stable release > prerelease of same x.y.z
  if (a.prerelease === null && b.prerelease !== null) return 1;
  if (a.prerelease !== null && b.prerelease === null) return -1;
  if (a.prerelease && b.prerelease) {
    return a.prerelease.localeCompare(b.prerelease);
  }
  return 0;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

async function checkGitHubUpdateViaFetch(): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(GITHUB_LATEST_API, {
      headers: {
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (response.status === 404) {
      return {
        status: "no_release",
        currentVersion: APP_VERSION,
        message: "GitHub 仓库暂无公开 Release（请确认仓库已设为 Public 并已发布版本）",
        releaseUrl: GITHUB_RELEASES_PAGE,
      };
    }

    if (!response.ok) {
      return {
        status: "error",
        currentVersion: APP_VERSION,
        message: `GitHub 接口返回 ${response.status}，请稍后重试`,
        releaseUrl: GITHUB_RELEASES_PAGE,
      };
    }

    const data = (await response.json()) as GitHubLatestRelease;
    const latestTag = (data.tag_name ?? data.name ?? "").trim();
    const releaseUrl = data.html_url ?? GITHUB_RELEASES_PAGE;

    if (!latestTag) {
      return {
        status: "no_release",
        currentVersion: APP_VERSION,
        message: "未解析到有效版本标签",
        releaseUrl,
      };
    }

    const cmp = compareVersions(latestTag, APP_VERSION);
    if (cmp === null) {
      return {
        status: "error",
        currentVersion: APP_VERSION,
        message: `远程标签「${latestTag}」不符合语义化版本（vX.Y.Z）格式`,
        releaseUrl,
      };
    }

    const normalizedTag = latestTag.startsWith("v") ? latestTag : `v${latestTag}`;

    if (cmp > 0) {
      const exeAsset = (data.assets ?? []).find(
        (asset) =>
          typeof asset.name === "string" &&
          asset.name.toLowerCase().endsWith(".exe") &&
          typeof asset.browser_download_url === "string"
      );

      return {
        status: "update_available",
        currentVersion: APP_VERSION,
        latestVersion: normalizedTag,
        publishedAt: data.published_at ? data.published_at.slice(0, 10) : "",
        notes: (data.body ?? "").trim(),
        downloadUrl: exeAsset?.browser_download_url ?? releaseUrl,
        hasExeAsset: Boolean(exeAsset),
        assetName: exeAsset?.name ?? null,
        releaseUrl,
      };
    }

    return {
      status: "up_to_date",
      currentVersion: APP_VERSION,
      latestVersion: normalizedTag,
      releaseUrl,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return {
        status: "error",
        currentVersion: APP_VERSION,
        message: `请求超时（>${FETCH_TIMEOUT_MS / 1000}s），请检查网络后重试`,
        releaseUrl: GITHUB_RELEASES_PAGE,
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return {
      status: "error",
      currentVersion: APP_VERSION,
      message: `无法连接 GitHub（${detail}）`,
      releaseUrl: GITHUB_RELEASES_PAGE,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function checkGitHubUpdate(): Promise<UpdateCheckResult> {
  try {
    return await ipc.checkForUpdates(checkGitHubUpdateViaFetch);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      status: "error",
      currentVersion: APP_VERSION,
      message: `检查更新调用失败（${detail}）`,
      releaseUrl: GITHUB_RELEASES_PAGE,
    };
  }
}

/**
 * 在系统默认浏览器中打开受白名单保护的外部链接；
 * 非 Tauri 浏览器预览环境降级为 window.open。
 */
export async function openExternalUrl(url: string): Promise<void> {
  await ipc.openExternalUrl(url);
}

/**
 * 触发 Tauri 原生自动更新：下载校验 NSIS 安装包、释放看门狗与单实例锁并重启安装。
 */
export async function installAppUpdate(): Promise<void> {
  await ipc.installUpdate();
}

export async function listenUpdateProgress(
  handler: (event: UpdateProgressEvent) => void
): Promise<() => void> {
  return ipc.subscribe("update_progress", handler);
}
