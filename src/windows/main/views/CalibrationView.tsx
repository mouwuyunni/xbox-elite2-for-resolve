import { motion } from "framer-motion";
import type { AppProfile, RelativePoint, RuntimeState } from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import { IconCrosshair } from "../../../components/Icons";

interface CalibrationViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  onCancelPick: () => void;
}

function formatPoint(point?: RelativePoint): string {
  if (!point) return "未设置";
  return `${(point.relX * 100).toFixed(1)}%, ${(point.relY * 100).toFixed(1)}%`;
}

export function CalibrationView({
  state,
  profile,
  onCancelPick,
}: CalibrationViewProps) {
  const isCalibrating = state.mode === "calibrating";

  return (
    <div className="flex flex-col gap-4">
      {/* Top calibration banner */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[#1E1F22] p-5"
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-[#3B82F6]/20 text-[#60A5FA]">
            <IconCrosshair className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[#F2F4F8]">
                相对客户区坐标标定工作台
              </h2>
              <span className="rounded-full bg-[#282A2E] px-2.5 py-0.5 text-[10.5px] font-medium text-[#A1A7B3]">
                P2-A 骨架 · P2-B 接入拾取流
              </span>
            </div>
            <p className="mt-1 text-[12.5px] text-[#A1A7B3]">
              所有坐标按 Resolve 客户区相对比例（0.0 ~ 1.0）存储，自动适配多分辨率与 DPI 缩放。
            </p>
          </div>
        </div>

        {isCalibrating ? (
          <div className="flex items-center gap-2.5 rounded-full bg-[#3B82F6]/18 px-3.5 py-2">
            <span className="text-[12px] font-semibold text-[#93C5FD]">
              正在拾取：{state.activeSlotLabel || state.activeSlotId}
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={SPRING_SNAPPY}
              onClick={onCancelPick}
              className="rounded-full bg-[#282A2E] px-3 py-1 text-[11px] font-semibold text-[#F2F4F8] hover:bg-[#303338]"
            >
              取消拾取
            </motion.button>
          </div>
        ) : (
          <div className="rounded-full bg-[#16171A] px-3.5 py-2 text-[11.5px] text-[#A1A7B3]">
            当前布局：<span className="font-mono text-[#F2F4F8]">{profile?.activeLayoutId ?? "—"}</span>
          </div>
        )}
      </motion.section>

      {/* Bento grid per SlotPage */}
      <div className="grid grid-cols-12 gap-4">
        {(profile?.pages ?? []).map((page, pageIndex) => {
          const calibratedCount = page.slots.filter(
            (slot) => slot.calibrated !== false
          ).length;

          return (
            <motion.section
              key={page.id}
              custom={pageIndex + 1}
              variants={BENTO_CARD_VARIANTS}
              initial="initial"
              animate="animate"
              className="col-span-12 rounded-[24px] bg-[#1E1F22] p-5"
            >
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-[14.5px] font-semibold text-[#F2F4F8]">
                    {page.name}
                  </h3>
                  <span className="rounded-full bg-[#16171A] px-2.5 py-0.5 text-[11px] text-[#A1A7B3]">
                    {page.stickBinding === "left" ? "左摇杆绑定" : "右摇杆绑定"}
                  </span>
                </div>
                <span className="font-mono text-[11.5px] text-[#A1A7B3]">
                  已标定 {calibratedCount} / {page.slots.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {page.slots.map((slot) => {
                  const calibrated = slot.calibrated !== false;
                  const isActiveSlot = state.activeSlotId === slot.id;
                  return (
                    <div
                      key={slot.id}
                      className={`rounded-[18px] p-3.5 transition-colors ${
                        isActiveSlot ? "bg-[#282A2E]" : "bg-[#16171A]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-[#F2F4F8]">
                            {slot.label}
                          </div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-[#6F7684]">
                            {slot.id} · {slot.kind}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                            calibrated
                              ? "bg-[#34D399]/16 text-[#34D399]"
                              : "bg-[#282A2E] text-[#A1A7B3]"
                          }`}
                        >
                          {calibrated ? "已标定" : "待标定"}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
                        <CoordPill label="主锚点" value={calibrated ? formatPoint(slot.pos) : "待拾取"} />
                        <CoordPill label="联动亮度环" value={formatPoint(slot.secondaryPos)} />
                        <CoordPill label="局部复位点" value={formatPoint(slot.resetPos)} />
                        <CoordPill label="面板切页点" value={formatPoint(slot.panelSwitchPos)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.section>
          );
        })}
      </div>
    </div>
  );
}

function CoordPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] bg-[#1E1F22]/85 px-2.5 py-1.5">
      <div className="text-[9.5px] text-[#6F7684]">{label}</div>
      <div className="truncate font-mono text-[10.5px] text-[#D5DAE3]">{value}</div>
    </div>
  );
}
