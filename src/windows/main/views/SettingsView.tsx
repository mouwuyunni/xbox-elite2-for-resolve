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
  IconSettings,
  IconSparkles,
} from "../../../components/Icons";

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
    <div className="grid grid-cols-12 gap-4">
      {/* Header summary */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-wrap items-center justify-between gap-4 p-6"
      >
        <div className="flex items-start gap-3.5">
          <div
            style={{
              backgroundColor: "var(--m3-primary-container)",
              color: "var(--m3-on-primary-container)",
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px]"
          >
            <IconSettings className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[17px] font-bold tracking-tight">应用设置</h2>
            <p
              style={{ color: "var(--m3-text-muted)" }}
              className="mt-1 text-[12.5px]"
            >
              管理启动与托盘常驻、滚动日志诊断与新手引导，开关修改立即保存生效
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={onOpenOnboarding}
            style={{
              backgroundColor: "var(--m3-surface-recessed)",
              color: "var(--m3-text)",
            }}
            className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-semibold hover:opacity-85"
          >
            <IconSparkles
              style={{ color: "var(--m3-primary)" }}
              className="h-3.5 w-3.5"
            />
            <span>上手与背键引导</span>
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
                    backgroundColor: "var(--m3-primary-container)",
                    color: "var(--m3-on-primary-container)",
                  }
            }
            className="m3-morph-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-semibold disabled:opacity-55"
          >
            <IconRefresh
              className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
            />
            <span>
              {checkingUpdate
                ? "正在检查..."
                : hasUpdate && updateResult
                  ? `查看新版本 ${updateResult.latestVersion}`
                  : `检查更新 (v${APP_VERSION})`}
            </span>
          </motion.button>
        </div>
      </motion.section>

      {/* Startup & Resident Preferences (instant save) */}
      <motion.section
        custom={1}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-6"
      >
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[15.5px] font-bold">启动与常驻偏好</h3>
            <span
              style={{
                backgroundColor: "var(--m3-ok-bg)",
                color: "var(--m3-ok-text)",
              }}
              className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
            >
              即时生效
            </span>
          </div>
          <p
            style={{ color: "var(--m3-text-subtle)" }}
            className="mt-0.5 text-[11.5px]"
          >
            默认均关闭；点击下方开关后立即保存并热更新，无需额外确认
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex items-center justify-between gap-3 rounded-[18px] px-4 py-3.5"
          >
            <div>
              <div className="text-[13px] font-semibold">随 Windows 启动</div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[11.5px]"
              >
                登录系统时自动在后台拉起 XD Resolve
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={startup.launchOnBoot}
              disabled={!profile || saving}
              onClick={() =>
                void handleToggleStartup("launchOnBoot", "随 Windows 启动")
              }
              style={
                startup.launchOnBoot
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill shrink-0 px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
            >
              {startup.launchOnBoot ? "已开启" : "已关闭"}
            </button>
          </div>

          <div
            style={{ backgroundColor: "var(--m3-surface-recessed)" }}
            className="flex items-center justify-between gap-3 rounded-[18px] px-4 py-3.5"
          >
            <div>
              <div className="text-[13px] font-semibold">
                启动时最小化到托盘
              </div>
              <div
                style={{ color: "var(--m3-text-subtle)" }}
                className="mt-0.5 text-[11.5px]"
              >
                启动后静默驻留系统托盘，不自动弹出主配置台
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={startup.startMinimizedToTray}
              disabled={!profile || saving}
              onClick={() =>
                void handleToggleStartup(
                  "startMinimizedToTray",
                  "启动时最小化到托盘"
                )
              }
              style={
                startup.startMinimizedToTray
                  ? {
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }
                  : {
                      backgroundColor: "var(--m3-surface-card)",
                      color: "var(--m3-text-muted)",
                    }
              }
              className="m3-morph-pill shrink-0 px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
            >
              {startup.startMinimizedToTray ? "已开启" : "已关闭"}
            </button>
          </div>
        </div>
      </motion.section>

      {/* Logs & One-Click Diagnostics */}
      <motion.section
        custom={2}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="m3-bento col-span-12 flex flex-col justify-between gap-4 p-6 lg:col-span-6"
      >
        <div>
          <h3 className="text-[15.5px] font-bold">日志与一键诊断</h3>
          <p
            style={{ color: "var(--m3-text-subtle)" }}
            className="mt-0.5 text-[11.5px]"
          >
            遇到问题提 GitHub Issue 时，可一键复制脱敏环境报告与最近滚动日志
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <motion.button
              type="button"
              disabled={diagBusy}
              whileTap={{ scale: 0.96 }}
              transition={SPRING_SNAPPY}
              onClick={() => void handleCopyDiagnostics()}
              style={{
                backgroundColor: "var(--m3-primary-container)",
                color: "var(--m3-on-primary-container)",
              }}
              className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold disabled:opacity-55"
            >
              <IconCopy className="h-3.5 w-3.5" />
              <span>{diagBusy ? "正在收集..." : "一键复制诊断报告"}</span>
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
              className="m3-morph-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold"
            >
              <IconExternalLink className="h-3.5 w-3.5" />
              <span>打开日志目录</span>
            </motion.button>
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
              className="rounded-[14px] px-3.5 py-2 text-[11.5px] font-medium"
            >
              {diagFeedback.text}
            </div>
          )}
        </div>
      </motion.section>
    </div>
  );
}
