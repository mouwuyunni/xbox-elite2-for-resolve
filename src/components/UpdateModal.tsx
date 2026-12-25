import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  APP_VERSION,
  CHANGELOG,
  GITHUB_REPO,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from "../config/release";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../styles";
import {
  IconCheck,
  IconClose,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconHistory,
  IconRefresh,
  IconShieldAlert,
} from "./Icons";

interface UpdateModalProps {
  open: boolean;
  checking: boolean;
  installing: boolean;
  installProgress: UpdateProgressEvent | null;
  result: UpdateCheckResult | null;
  onClose: () => void;
  onCheckNow: () => void;
  onOpenUrl: (url: string) => void;
  onInstallUpdate: () => void;
  onCopyUrl: (url: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const KIND_COLORS: Record<"新增" | "优化" | "修复", { bg: string; color: string }> = {
  新增: {
    bg: "var(--m3-primary-container)",
    color: "var(--m3-on-primary-container)",
  },
  优化: {
    bg: "var(--m3-tertiary-container)",
    color: "var(--m3-on-tertiary-container)",
  },
  修复: {
    bg: "var(--m3-ok-bg)",
    color: "var(--m3-ok-text)",
  },
};

export function UpdateModal({
  open,
  checking,
  installing,
  installProgress,
  result,
  onClose,
  onCheckNow,
  onOpenUrl,
  onInstallUpdate,
  onCopyUrl,
}: UpdateModalProps) {
  const isBusy = checking || installing;

  useEffect(() => {
    if (!open || installing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, installing, onClose]);
  const progressPercent =
    installProgress &&
    installProgress.totalBytes &&
    installProgress.totalBytes > 0
      ? Math.min(
          100,
          Math.round(
            (installProgress.downloadedBytes / installProgress.totalBytes) * 100
          )
        )
      : null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!installing) onClose();
          }}
          style={{ backgroundColor: "var(--m3-scrim)" }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={SPRING_EXPRESSIVE}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              boxShadow: "var(--m3-float-shadow)",
              color: "var(--m3-text)",
            }}
            className="flex max-h-[82vh] w-full max-w-[520px] flex-col overflow-hidden rounded-[28px]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <div className="flex items-center gap-3">
                <span
                  style={{
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-[14px]"
                >
                  <IconHistory className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[17px] font-semibold tracking-tight">
                    版本与更新日志
                  </h3>
                  <div
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11.5px]"
                  >
                    当前版本 v{APP_VERSION} · GitHub ({GITHUB_REPO})
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={installing}
                title={installing ? "正在安装更新，请勿关闭" : "关闭"}
                onClick={() => {
                  if (!installing) onClose();
                }}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex h-8 w-8 items-center justify-center hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="m3-scroll flex flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
              {/* Remote GitHub Release check card */}
              <div
                style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                className="flex flex-col gap-3 rounded-[22px] p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {result?.status === "update_available" ? (
                      <span
                        style={{
                          backgroundColor: "var(--m3-primary)",
                          color: "var(--m3-on-primary)",
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      >
                        <IconDownload className="h-3.5 w-3.5" />
                      </span>
                    ) : result?.status === "up_to_date" ? (
                      <span
                        style={{
                          backgroundColor: "var(--m3-ok-bg)",
                          color: "var(--m3-ok-text)",
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      >
                        <IconCheck className="h-3.5 w-3.5" />
                      </span>
                    ) : result?.status === "error" || result?.status === "no_release" ? (
                      <span
                        style={{
                          backgroundColor: "var(--m3-warn-bg)",
                          color: "var(--m3-warn-text)",
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      >
                        <IconShieldAlert className="h-3.5 w-3.5" />
                      </span>
                    ) : null}

                    <div>
                      <div className="text-[13px] font-semibold">
                        {checking
                          ? "正在连接 GitHub 检查最新版本..."
                          : result?.status === "update_available"
                            ? `发现新版本 ${result.latestVersion}`
                            : result?.status === "up_to_date"
                              ? `当前已是最新版本 (${result.latestVersion})`
                              : result?.status === "no_release"
                                ? "暂未检测到公开版本"
                                : result?.status === "error"
                                  ? "检查更新失败"
                                  : "检查 GitHub Releases 新版本"}
                      </div>
                      <div
                        style={{ color: "var(--m3-text-muted)" }}
                        className="mt-0.5 text-[11.5px]"
                      >
                        {checking
                          ? "拉取 github.com 最新 Release 信息"
                          : result?.status === "update_available"
                            ? `${result.publishedAt ? `发布于 ${result.publishedAt} · ` : ""}${result.assetName ?? "可前往下载新版本"}`
                            : result?.status === "no_release" || result?.status === "error"
                              ? result.message
                              : "点击右侧按钮立即拉取远程版本状态"}
                      </div>
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    disabled={isBusy}
                    whileTap={{ scale: 0.95 }}
                    transition={SPRING_SNAPPY}
                    onClick={onCheckNow}
                    style={{
                      backgroundColor: "var(--m3-primary-container)",
                      color: "var(--m3-on-primary-container)",
                    }}
                    className="m3-morph-pill flex shrink-0 items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-55"
                  >
                    <IconRefresh
                      className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`}
                    />
                    <span>{checking ? "检查中" : "检查更新"}</span>
                  </motion.button>
                </div>

                {/* Remote release notes + direct download/install actions when update available */}
                {result?.status === "update_available" && (
                  <div className="flex flex-col gap-2.5 pt-1">
                    {result.notes && (
                      <div
                        style={{
                          backgroundColor: "var(--m3-surface-card)",
                          color: "var(--m3-text-muted)",
                        }}
                        className="m3-scroll max-h-[120px] overflow-y-auto rounded-[16px] px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap"
                      >
                        {result.notes}
                      </div>
                    )}

                    {/* Auto-update progress bar */}
                    {installProgress && (
                      <div
                        style={{ backgroundColor: "var(--m3-surface-card)" }}
                        className="flex flex-col gap-1.5 rounded-[16px] px-3.5 py-2.5"
                      >
                        <div className="flex items-center justify-between text-[11.5px] font-medium">
                          <span
                            style={{
                              color:
                                installProgress.stage === "error"
                                  ? "var(--m3-warn-text)"
                                  : "var(--m3-text)",
                            }}
                          >
                            {installProgress.stage === "downloading"
                              ? "正在下载安装包并校验签名..."
                              : installProgress.stage === "installing"
                                ? "校验通过，正在释放看门狗并准备安装..."
                                : installProgress.stage === "restarting"
                                  ? "正在退出当前版本并自动覆盖安装..."
                                  : installProgress.message || "自动更新失败，请改用浏览器下载"}
                          </span>
                          {installProgress.stage === "downloading" && (
                            <span
                              style={{ color: "var(--m3-text-subtle)" }}
                              className="font-mono text-[11px]"
                            >
                              {progressPercent !== null
                                ? `${progressPercent}% (${formatBytes(installProgress.downloadedBytes)} / ${formatBytes(installProgress.totalBytes ?? 0)})`
                                : formatBytes(installProgress.downloadedBytes)}
                            </span>
                          )}
                        </div>
                        {installProgress.stage !== "error" && (
                          <div
                            style={{
                              backgroundColor: "var(--m3-surface-recessed)",
                            }}
                            className="h-2 w-full overflow-hidden rounded-full"
                          >
                            <div
                              style={{
                                backgroundColor: "var(--m3-primary)",
                                width:
                                  installProgress.stage === "downloading"
                                    ? `${progressPercent ?? 25}%`
                                    : "100%",
                              }}
                              className="h-full rounded-full transition-all duration-200"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {result.canAutoInstall ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={onInstallUpdate}
                          style={{
                            backgroundColor: "var(--m3-primary)",
                            color: "var(--m3-on-primary)",
                          }}
                          className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold disabled:opacity-55"
                        >
                          <IconDownload className="h-3.5 w-3.5" />
                          <span>
                            {installing ? "正在更新..." : "一键下载并安装"}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenUrl(result.downloadUrl)}
                          style={{
                            backgroundColor: "var(--m3-primary)",
                            color: "var(--m3-on-primary)",
                          }}
                          className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold"
                        >
                          {result.hasExeAsset ? (
                            <IconDownload className="h-3.5 w-3.5" />
                          ) : (
                            <IconExternalLink className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {result.hasExeAsset
                              ? "浏览器下载新版"
                              : "前往 Release 页面"}
                          </span>
                        </button>
                      )}
                      {(result.canAutoInstall || result.hasExeAsset) && (
                        <button
                          type="button"
                          disabled={installing}
                          onClick={() => onOpenUrl(result.releaseUrl)}
                          style={{
                            backgroundColor: "var(--m3-surface-elevated)",
                            color: "var(--m3-text)",
                          }}
                          className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium disabled:opacity-55"
                        >
                          <IconExternalLink className="h-3.5 w-3.5" />
                          <span>查看 Release</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onCopyUrl(result.downloadUrl)}
                        style={{
                          backgroundColor: "var(--m3-surface-elevated)",
                          color: "var(--m3-text-muted)",
                        }}
                        className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium"
                      >
                        <IconCopy className="h-3.5 w-3.5" />
                        <span>复制链接</span>
                      </button>
                    </div>
                  </div>
                )}

                {(result?.status === "error" || result?.status === "no_release") && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenUrl(result.releaseUrl)}
                      style={{
                        backgroundColor: "var(--m3-surface-elevated)",
                        color: "var(--m3-text)",
                      }}
                      className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium"
                    >
                      <IconExternalLink className="h-3.5 w-3.5" />
                      <span>在浏览器中打开 Releases</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCopyUrl(result.releaseUrl)}
                      style={{
                        backgroundColor: "var(--m3-surface-elevated)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="m3-morph-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium"
                    >
                      <IconCopy className="h-3.5 w-3.5" />
                      <span>复制链接</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Concise Changelog List */}
              <div className="flex flex-col gap-3">
                <div
                  style={{ color: "var(--m3-text-subtle)" }}
                  className="text-[11px] font-semibold tracking-wider uppercase"
                >
                  更新日志
                </div>

                {CHANGELOG.map((release) => (
                  <div
                    key={release.version}
                    style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                    className="flex flex-col gap-2.5 rounded-[22px] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[13.5px] font-semibold">
                        {release.version}
                      </span>
                      <span
                        style={{ color: "var(--m3-text-subtle)" }}
                        className="text-[11px]"
                      >
                        {release.date}
                      </span>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {release.items.map((item, idx) => {
                        const badge = KIND_COLORS[item.kind];
                        return (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-[12.5px] leading-snug"
                          >
                            <span
                              style={{
                                backgroundColor: badge.bg,
                                color: badge.color,
                              }}
                              className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            >
                              {item.kind}
                            </span>
                            <span style={{ color: "var(--m3-text)" }}>
                              {item.text}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
