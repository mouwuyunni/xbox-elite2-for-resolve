import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  cloneProfile,
  ipc,
  resolveStartup,
  type AppProfile,
  type StartupConfig,
} from "../../../ipc";
import { APP_VERSION, type UpdateCheckResult } from "../../../config/release";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import {
  IconCopy,
  IconExternalLink,
  IconRefresh,
  IconSparkles,
} from "../../../components/Icons";
import { M3Switch } from "../../../components/M3Expressive";

interface SettingsViewProps {
  profile: AppProfile | null;
  saving: boolean;
  checkingUpdate: boolean;
  updateResult: UpdateCheckResult | null;
  onSaveProfile: (
    next: AppProfile,
    successTitle?: string,
    successDetail?: string
  ) => Promise<boolean>;
  onCheckUpdate: () => void;
  onOpenOnboarding: () => void;
}

export function SettingsView({
  profile,
  saving,
  checkingUpdate,
  updateResult,
  onSaveProfile,
  onCheckUpdate,
  onOpenOnboarding,
}: SettingsViewProps) {
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagFeedback, setDiagFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const startup = useMemo(() => resolveStartup(profile), [profile]);
  const hasUpdate = updateResult?.status === "update_available";

  const handleToggleStartup = async (
    key: keyof StartupConfig,
    label: string
  ) => {
    if (!profile || saving) return;
    const nextValue = !startup[key];
    const nextProfile = cloneProfile(profile);
    nextProfile.startup = {
      ...startup,
      [key]: nextValue,
    };
    await onSaveProfile(
      nextProfile,
      `${nextValue ? "已开启" : "已关闭"}${label}`,
      key === "launchOnBoot"
        ? nextValue
          ? "已写入 Windows 登录自启注册表"
          : "已移除 Windows 登录自启项"
        : nextValue
          ? "下次启动将静默最小化至系统托盘"
          : "下次启动将直接展示主配置台"
    );
  };

  const handleCopyDiagnostics = async () => {
    setDiagBusy(true);
    setDiagFeedback(null);
    try {
      const report = await ipc.exportDiagnostics();
      if (!navigator.clipboard?.writeText) {
        throw new Error(
          "当前环境不支持剪贴板 API，请改用「打开日志目录」手动收集"
        );
      }
      await navigator.clipboard.writeText(report.summaryText);
      setDiagFeedback({
        tone: "ok",
        text: `已复制诊断报告（${report.appVersion}），可直接粘贴至 GitHub Issue`,
      });
    } catch (err) {
      setDiagFeedback({
        tone: "error",
        text: `导出诊断失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setDiagBusy(false);
    }
  };

  const handleOpenLogsDir = async () => {
    setDiagFeedback(null);
    try {
      await ipc.openLogsDir();
    } catch (err) {
      setDiagFeedback({
        tone: "error",
        text: `无法打开日志目录：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-5">
      {/* Open Canvas 2025 M3 Expressive Title Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className="text-[22px] font-bold tracking-tight">设置</h1>
        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={onOpenOnboarding}
            style={{
              backgroundColor: "var(--m3-surface-card)",
              color: "var(--m3-text)",
              boxShadow: "var(--m3-card-shadow)",
            }}
            className="m3-morph-pill inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-[12px] font-semibold hover:opacity-85"
          >
            <IconSparkles
              style={{ color: "var(--m3-primary)" }}
              className="h-3.5 w-3.5"
            />
            <span>上手引导</span>
          </motion.button>

          <motion.button
            type="button"
            disabled={checkingUpdate}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={onCheckUpdate}
            style={
              hasUpdate
                ? {
                    backgroundColor: "var(--m3-primary)",
                    color: "var(--m3-on-primary)",
                  }
                : {
                    backgroundColor: "var(--m3-surface-card)",
                    color: "var(--m3-text)",
                    boxShadow: "var(--m3-card-shadow)",
                  }
            }
            className="m3-morph-pill inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-[12px] font-semibold disabled:opacity-55"
          >
            <IconRefresh
              className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
            />
            <span>
              {checkingUpdate
                ? "正在检查..."
                : hasUpdate && updateResult
                  ? `更新至 ${updateResult.latestVersion}`
                  : `检查更新 (v${APP_VERSION})`}
            </span>
          </motion.button>
        </div>
      </div>

      {/* Group 1: Startup & Resident (FlClash-style Grouped List Card with Hairline & M3Switch) */}
      <section className="flex flex-col gap-2">
        <div
          style={{ color: "var(--m3-text-muted)" }}
          className="px-2 text-[12.5px] font-semibold"
        >
          启动与常驻
        </div>
        <motion.div
          custom={0}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento overflow-hidden"
        >
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[14px] font-semibold">随 Windows 启动</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[12px]"
              >
                登录系统时自动在后台拉起 XD Resolve，即时生效
              </div>
            </div>
            <M3Switch
              checked={startup.launchOnBoot}
              disabled={!profile || saving}
              ariaLabel="随 Windows 启动"
              onChange={() =>
                void handleToggleStartup("launchOnBoot", "随 Windows 启动")
              }
            />
          </div>

          <div
            style={{ backgroundColor: "var(--m3-grid-line)" }}
            className="mx-5 h-[1px]"
          />

          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[14px] font-semibold">启动时最小化到托盘</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[12px]"
              >
                启动后静默驻留系统托盘，不自动弹出主窗口
              </div>
            </div>
            <M3Switch
              checked={startup.startMinimizedToTray}
              disabled={!profile || saving}
              ariaLabel="启动时最小化到托盘"
              onChange={() =>
                void handleToggleStartup(
                  "startMinimizedToTray",
                  "启动时最小化到托盘"
                )
              }
            />
          </div>
        </motion.div>
      </section>

      {/* Group 2: Logs & One-Click Diagnostics */}
      <section className="flex flex-col gap-2">
        <div
          style={{ color: "var(--m3-text-muted)" }}
          className="px-2 text-[12.5px] font-semibold"
        >
          诊断与日志
        </div>
        <motion.div
          custom={1}
          variants={BENTO_CARD_VARIANTS}
          initial="initial"
          animate="animate"
          className="m3-bento flex flex-col gap-3.5 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[14px] font-semibold">一键导出环境诊断报告</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[12px]"
              >
                提 GitHub Issue 时可快速复制脱敏系统摘要与滚动日志
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                disabled={diagBusy}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => void handleCopyDiagnostics()}
                style={{
                  backgroundColor: "var(--m3-primary)",
                  color: "var(--m3-on-primary)",
                }}
                className="m3-morph-pill inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-[12px] font-semibold disabled:opacity-55"
              >
                <IconCopy className="h-3.5 w-3.5" />
                <span>{diagBusy ? "正在收集..." : "复制诊断报告"}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => void handleOpenLogsDir()}
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text)",
                }}
                className="m3-morph-pill inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-[12px] font-semibold"
              >
                <IconExternalLink className="h-3.5 w-3.5" />
                <span>打开日志目录</span>
              </motion.button>
            </div>
          </div>

          {diagFeedback && (
            <div
              style={{
                backgroundColor:
                  diagFeedback.tone === "ok"
                    ? "var(--m3-ok-bg)"
                    : "var(--m3-warn-bg)",
                color:
                  diagFeedback.tone === "ok"
                    ? "var(--m3-ok-text)"
                    : "var(--m3-warn-text)",
              }}
              className="rounded-[14px] px-3.5 py-2 text-[12px] font-medium"
            >
              {diagFeedback.text}
            </div>
          )}
        </motion.div>
      </section>
    </div>
  );
}
