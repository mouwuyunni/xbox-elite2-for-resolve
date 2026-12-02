import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "../ipc";

export const APP_VERSION = "0.2.1";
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

export type UpdateCheckResult =
  | {
      status: "up_to_date";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | {
      status: "update_available";
      currentVersion: string;
      latestVersion: string;
      publishedAt: string;
      notes: string;
      downloadUrl: string;
      hasExeAsset: boolean;
      assetName: string | null;
      releaseUrl: string;
      canAutoInstall?: boolean;
    }
  | {
      status: "no_release";
      currentVersion: string;
      message: string;
      releaseUrl: string;
    }
  | {
      status: "error";
      currentVersion: string;
      message: string;
      releaseUrl: string;
    };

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
  if (isTauriRuntime()) {
    try {
      return await invoke<UpdateCheckResult>("check_for_updates");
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

  return checkGitHubUpdateViaFetch();
}

export interface UpdateProgressEvent {
  stage: "downloading" | "installing" | "restarting" | "error";
  downloadedBytes: number;
  totalBytes: number | null;
  message?: string;
}

/**
 * 在系统默认浏览器中打开受白名单保护的外部链接；
 * 非 Tauri 浏览器预览环境降级为 window.open。
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("open_external_url", { url });
    return;
  }
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    throw new Error("浏览器拦截了新标签页，请使用「复制链接」手动打开");
  }
}

/**
 * 触发 Tauri 原生自动更新：下载校验 NSIS 安装包、释放看门狗与单实例锁并重启安装。
 */
export async function installAppUpdate(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("浏览器预览环境不支持自动安装更新，请前往 GitHub Release 下载");
  }
  await invoke<void>("install_update");
}

export async function listenUpdateProgress(
  handler: (event: UpdateProgressEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlisten = await listen<UpdateProgressEvent>("update_progress", (ev) => {
    handler(ev.payload);
  });
  return unlisten;
}
