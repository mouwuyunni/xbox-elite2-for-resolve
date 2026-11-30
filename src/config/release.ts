export const APP_VERSION = "0.1.0";
export const GITHUB_REPO = "mouwuyunni/xbox-elite2-for-resolve";
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;
const GITHUB_LATEST_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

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
    version: "v0.1.0",
    date: "2026-11-30",
    items: [
      { kind: "新增", text: "Xbox 精英二代手柄直连达芬奇一级色轮、亮度环与 HDR 调色映射" },
      { kind: "新增", text: "相对客户区多点坐标连续标定与 4 轴响应曲线实时调校" },
      { kind: "新增", text: "透明悬浮 HUD 状态条、64×64 虚拟光标光环与全屏闪切对比" },
      { kind: "新增", text: "顶部浅色 / 深色双主题切换与白底连笔 XD 图标" },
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
      assetName: string | null;
      releaseUrl: string;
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

function parseVersion(raw: string): number[] {
  return raw
    .trim()
    .replace(/^v/i, "")
    .split("-")[0]
    .split(".")
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/** Returns > 0 if `remote` is newer than `local`. */
export function compareVersions(remote: string, local: string): number {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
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

export async function checkGitHubUpdate(): Promise<UpdateCheckResult> {
  try {
    const response = await fetch(GITHUB_LATEST_API, {
      headers: {
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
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

    if (compareVersions(latestTag, APP_VERSION) > 0) {
      const exeAsset = (data.assets ?? []).find(
        (asset) =>
          typeof asset.name === "string" &&
          asset.name.toLowerCase().endsWith(".exe") &&
          typeof asset.browser_download_url === "string"
      );

      return {
        status: "update_available",
        currentVersion: APP_VERSION,
        latestVersion: latestTag.startsWith("v") ? latestTag : `v${latestTag}`,
        publishedAt: data.published_at ? data.published_at.slice(0, 10) : "",
        notes: (data.body ?? "").trim(),
        downloadUrl: exeAsset?.browser_download_url ?? releaseUrl,
        assetName: exeAsset?.name ?? null,
        releaseUrl,
      };
    }

    return {
      status: "up_to_date",
      currentVersion: APP_VERSION,
      latestVersion: latestTag.startsWith("v") ? latestTag : `v${latestTag}`,
      releaseUrl,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      status: "error",
      currentVersion: APP_VERSION,
      message: `无法连接 GitHub（${detail}）`,
      releaseUrl: GITHUB_RELEASES_PAGE,
    };
  }
}
