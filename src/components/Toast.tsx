import { AnimatePresence, motion } from "framer-motion";
import { SPRING_EXPRESSIVE } from "../styles";
import { IconCheck, IconClose, IconShieldAlert } from "./Icons";

export type ToastTone = "success" | "info" | "warn" | "error";

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
}

interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  onPause?: (id: number) => void;
  onResume?: (id: number) => void;
}

const TONE_VARS: Record<
  ToastTone,
  { bg: string; fg: string; icon: "check" | "warn" | "info" }
> = {
  success: {
    bg: "var(--m3-ok-bg)",
    fg: "var(--m3-ok-text)",
    icon: "check",
  },
  info: {
    bg: "var(--m3-primary-container)",
    fg: "var(--m3-on-primary-container)",
    icon: "info",
  },
  warn: {
    bg: "var(--m3-warn-bg)",
    fg: "var(--m3-warn-text)",
    icon: "warn",
  },
  error: {
    bg: "var(--m3-danger-bg)",
    fg: "var(--m3-danger-text)",
    icon: "warn",
  },
};

export function ToastViewport({
  toasts,
  onDismiss,
  onPause,
  onResume,
}: ToastViewportProps) {
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex w-full max-w-[440px] -translate-x-1/2 flex-col gap-2 px-4">
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => {
          const style = TONE_VARS[toast.tone];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.95 }}
              transition={SPRING_EXPRESSIVE}
              onMouseEnter={() => onPause?.(toast.id)}
              onMouseLeave={() => onResume?.(toast.id)}
              style={{
                backgroundColor: "var(--m3-surface-card)",
                boxShadow: "var(--m3-float-shadow)",
                color: "var(--m3-text)",
              }}
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-[22px] px-4 py-3 backdrop-blur-xl"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  style={{ backgroundColor: style.bg, color: style.fg }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                >
                  {style.icon === "check" ? (
                    <IconCheck className="h-4 w-4" />
                  ) : style.icon === "warn" ? (
                    <IconShieldAlert className="h-4 w-4" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-current" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-semibold">
                    {toast.title}
                  </div>
                  {toast.detail && (
                    <div
                      title={toast.detail}
                      style={{ color: "var(--m3-text-muted)" }}
                      className="line-clamp-2 break-words text-[11px]"
                    >
                      {toast.detail}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭通知"
                onClick={() => onDismiss(toast.id)}
                style={{ color: "var(--m3-text-muted)" }}
                className="m3-morph-pill flex h-6 w-6 shrink-0 items-center justify-center hover:opacity-75"
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
