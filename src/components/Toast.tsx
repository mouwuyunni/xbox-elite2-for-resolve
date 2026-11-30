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
}

const TONE_STYLES: Record<
  ToastTone,
  { badge: string; accent: string; icon: "check" | "warn" | "info" }
> = {
  success: {
    badge: "bg-[#34D399]/18 text-[#34D399]",
    accent: "text-[#34D399]",
    icon: "check",
  },
  info: {
    badge: "bg-[#3B82F6]/20 text-[#60A5FA]",
    accent: "text-[#60A5FA]",
    icon: "info",
  },
  warn: {
    badge: "bg-[#FBBF24]/18 text-[#FBBF24]",
    accent: "text-[#FBBF24]",
    icon: "warn",
  },
  error: {
    badge: "bg-[#F87171]/18 text-[#F87171]",
    accent: "text-[#F87171]",
    icon: "warn",
  },
};

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex w-full max-w-[440px] -translate-x-1/2 flex-col gap-2 px-4">
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => {
          const style = TONE_STYLES[toast.tone];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.95 }}
              transition={SPRING_EXPRESSIVE}
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-[20px] bg-[#282A2E]/96 px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.52)] backdrop-blur-xl"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${style.badge}`}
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
                  <div className="truncate text-[12.5px] font-semibold text-[#F2F4F8]">
                    {toast.title}
                  </div>
                  {toast.detail && (
                    <div className="truncate text-[11px] text-[#A1A7B3]">
                      {toast.detail}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#A1A7B3] transition-colors hover:bg-[#1E1F22] hover:text-[#F2F4F8]"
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
