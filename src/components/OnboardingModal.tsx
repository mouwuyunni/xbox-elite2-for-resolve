import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { RuntimeState } from "../ipc";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../styles";
import {
  IconCheck,
  IconClose,
  IconCrosshair,
  IconFocus,
  IconGamepad,
  IconShieldAlert,
  IconSparkles,
} from "./Icons";

interface OnboardingModalProps {
  open: boolean;
  state: RuntimeState;
  restartingAdmin: boolean;
  onRestartAdmin: () => void;
  onStartCalibration: () => void;
  onDismiss: () => void;
}

const STEPS = [
  {
    id: 0,
    title: "连接 Xbox 精英二代手柄",
    subtitle: "确认蓝牙 / 接收器 / 有线连接正常，并核对背键固件映射",
  },
  {
    id: 1,
    title: "打开 DaVinci Resolve 并核对权限",
    subtitle: "仅在 Resolve.exe 处于前台时激活映射，避免干扰其他软件",
  },
  {
    id: 2,
    title: "完成首轮相对坐标标定",
    subtitle: "按 Resolve 窗口相对比例记录色轮与亮度环，自动适配缩放与多屏 DPI",
  },
] as const;

export function OnboardingModal({
  open,
  state,
  restartingAdmin,
  onRestartAdmin,
  onStartCalibration,
  onDismiss,
}: OnboardingModalProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) {
      setStep(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onDismiss]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onDismiss}
          style={{ backgroundColor: "var(--m3-scrim)" }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="欢迎使用 XD Resolve"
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
            className="flex w-full max-w-[540px] flex-col overflow-hidden rounded-[28px]"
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
                  <IconSparkles className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[17px] font-semibold tracking-tight">
                    欢迎使用 XD Resolve
                  </h3>
                  <div
                    style={{ color: "var(--m3-text-subtle)" }}
                    className="text-[11.5px]"
                  >
                    3 步快速上手 · 专为达芬奇调色打造的 Xbox 精英二代手柄映射台
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onDismiss}
                title="跳过引导"
                style={{
                  backgroundColor: "var(--m3-surface-recessed)",
                  color: "var(--m3-text-muted)",
                }}
                className="m3-morph-pill flex h-8 w-8 items-center justify-center hover:opacity-85"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {/* Stepper pill track */}
            <div className="flex items-center gap-2 px-6 pb-4">
              {STEPS.map((item, idx) => {
                const active = idx === step;
                const passed = idx < step;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStep(idx)}
                    style={{
                      backgroundColor: active
                        ? "var(--m3-primary)"
                        : passed
                          ? "var(--m3-primary-container)"
                          : "var(--m3-surface-recessed)",
                      color: active
                        ? "var(--m3-on-primary)"
                        : passed
                          ? "var(--m3-on-primary-container)"
                          : "var(--m3-text-muted)",
                    }}
                    className="m3-morph-pill flex flex-1 items-center justify-center gap-1.5 py-1.5 text-[11.5px] font-semibold transition-colors"
                  >
                    {passed ? (
                      <IconCheck className="h-3.5 w-3.5" />
                    ) : (
                      <span>{idx + 1}</span>
                    )}
                    <span className="truncate">
                      {idx === 0 ? "连接手柄" : idx === 1 ? "检测达芬奇" : "坐标标定"}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Step Body */}
            <div className="px-6 pb-5">
              <div
                style={{ backgroundColor: "var(--m3-surface-recessed)" }}
                className="flex flex-col gap-3.5 rounded-[22px] p-4"
              >
                <div>
                  <div className="text-[14px] font-semibold">
                    {STEPS[step].title}
                  </div>
                  <div
                    style={{ color: "var(--m3-text-muted)" }}
                    className="mt-0.5 text-[12px]"
                  >
                    {STEPS[step].subtitle}
                  </div>
                </div>

                {step === 0 && (
                  <div className="flex flex-col gap-2.5">
                    <div
                      style={{ backgroundColor: "var(--m3-surface-card)" }}
                      className="flex items-center justify-between rounded-[16px] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <IconGamepad
                          className="h-4 w-4"
                          style={{
                            color: state.controllerConnected
                              ? "var(--m3-ok-text)"
                              : "var(--m3-text-subtle)",
                          }}
                        />
                        <span className="text-[12.5px] font-medium">
                          XInput 手柄实时状态
                        </span>
                      </div>
                      <span
                        style={{
                          backgroundColor: state.controllerConnected
                            ? "var(--m3-ok-bg)"
                            : "var(--m3-warn-bg)",
                          color: state.controllerConnected
                            ? "var(--m3-ok-text)"
                            : "var(--m3-warn-text)",
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      >
                        {state.controllerConnected ? "已连接就绪" : "等待手柄连接"}
                      </span>
                    </div>

                    <div
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="rounded-[16px] px-3.5 py-2.5 text-[12px] leading-relaxed"
                    >
                      默认模板推荐在 Xbox Accessories 中将精英二代背键设为：
                      <strong style={{ color: "var(--m3-text)" }}>
                        上排背键 = LB / RB
                      </strong>
                      （切色轮），
                      <strong style={{ color: "var(--m3-text)" }}>
                        下排背键 = LS / RS
                      </strong>
                      （按住 30% 精调层 / 节点对比）。
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="flex flex-col gap-2.5">
                    <div
                      style={{ backgroundColor: "var(--m3-surface-card)" }}
                      className="flex items-center justify-between rounded-[16px] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <IconFocus
                          className="h-4 w-4"
                          style={{
                            color: state.isResolveFocused
                              ? "var(--m3-ok-text)"
                              : "var(--m3-text-subtle)",
                          }}
                        />
                        <span className="text-[12.5px] font-medium">
                          DaVinci Resolve 前台检测
                        </span>
                      </div>
                      <span
                        style={{
                          backgroundColor: state.isResolveFocused
                            ? "var(--m3-ok-bg)"
                            : "var(--m3-surface-elevated)",
                          color: state.isResolveFocused
                            ? "var(--m3-ok-text)"
                            : "var(--m3-text-muted)",
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      >
                        {state.isResolveFocused
                          ? "Resolve 在前台"
                          : "切回 Resolve 时自动激活"}
                      </span>
                    </div>

                    {state.uipiMismatch ? (
                      <div
                        style={{
                          backgroundColor: "var(--m3-warn-bg)",
                          color: "var(--m3-warn-text)",
                        }}
                        className="flex items-center justify-between gap-3 rounded-[16px] px-3.5 py-2.5 text-[12px]"
                      >
                        <div className="flex items-center gap-2">
                          <IconShieldAlert className="h-4 w-4 shrink-0" />
                          <span>
                            检测到 Resolve 以管理员运行，需同步提权才能注入鼠标拖拽
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={restartingAdmin}
                          onClick={onRestartAdmin}
                          style={{
                            backgroundColor: "var(--m3-primary)",
                            color: "var(--m3-on-primary)",
                          }}
                          className="m3-morph-pill shrink-0 px-3 py-1 text-[11px] font-semibold disabled:opacity-55"
                        >
                          {restartingAdmin ? "重启中..." : "提权重启"}
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          backgroundColor: "var(--m3-surface-card)",
                          color: "var(--m3-text-muted)",
                        }}
                        className="rounded-[16px] px-3.5 py-2.5 text-[12px] leading-relaxed"
                      >
                        内置防死锁看门狗：只要切出达芬奇、手动挪动鼠标或手柄断连，系统会瞬间松开所有虚拟按键，不会卡死界面。
                      </div>
                    )}
                  </div>
                )}

                {step === 2 && (
                  <div className="flex flex-col gap-2.5">
                    <div
                      style={{
                        backgroundColor: "var(--m3-surface-card)",
                        color: "var(--m3-text-muted)",
                      }}
                      className="flex items-start gap-2.5 rounded-[16px] px-3.5 py-3 text-[12px] leading-relaxed"
                    >
                      <IconCrosshair
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: "var(--m3-primary)" }}
                      />
                      <div>
                        点击下方按钮进入<strong style={{ color: "var(--m3-text)" }}>坐标标定页</strong>，使用「连续引导标定」在达芬奇调色页依次点击 Lift / Gamma / Gain / Offset 色轮中心与亮度环，约 30 秒即可完成首轮配置。
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer actions */}
            <div className="flex items-center justify-between px-6 pb-5">
              <button
                type="button"
                onClick={onDismiss}
                style={{ color: "var(--m3-text-subtle)" }}
                className="text-[12px] font-medium hover:opacity-80"
              >
                稍后再说
              </button>

              <div className="flex items-center gap-2">
                {step > 0 && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                    style={{
                      backgroundColor: "var(--m3-surface-recessed)",
                      color: "var(--m3-text)",
                    }}
                    className="m3-morph-pill px-4 py-2 text-[12px] font-semibold"
                  >
                    上一步
                  </motion.button>
                )}

                {step < STEPS.length - 1 ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                    style={{
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }}
                    className="m3-morph-pill px-5 py-2 text-[12px] font-semibold"
                  >
                    下一步
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
                    onClick={onStartCalibration}
                    style={{
                      backgroundColor: "var(--m3-primary)",
                      color: "var(--m3-on-primary)",
                    }}
                    className="m3-morph-pill inline-flex items-center gap-1.5 px-5 py-2 text-[12px] font-semibold"
                  >
                    <IconCrosshair className="h-3.5 w-3.5" />
                    <span>立即前往标定页</span>
                  </motion.button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
