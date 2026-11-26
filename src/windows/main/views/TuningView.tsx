import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useTelemetry, type AppProfile, type StickCurveConfig } from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";

interface TuningViewProps {
  profile: AppProfile | null;
}

type CurveKey =
  | "leftStickCurve"
  | "rightStickCurve"
  | "triggerCurve"
  | "cursorCurve";

const CURVE_TABS: Array<{ key: CurveKey; label: string }> = [
  { key: "leftStickCurve", label: "左摇杆" },
  { key: "rightStickCurve", label: "右摇杆" },
  { key: "triggerCurve", label: "扳机轴" },
  { key: "cursorCurve", label: "虚拟光标" },
];

function buildCurvePath(curve: StickCurveConfig): string {
  const points: string[] = [];
  const samples = 48;
  for (let i = 0; i <= samples; i++) {
    const xNorm = i / samples;
    const yNorm =
      xNorm <= curve.deadzone
        ? 0
        : Math.pow(
            (xNorm - curve.deadzone) / Math.max(0.001, 1 - curve.deadzone),
            curve.exponent
          );
    const svgX = 16 + xNorm * 228;
    const svgY = 144 - yNorm * 124;
    points.push(`${i === 0 ? "M" : "L"}${svgX.toFixed(1)},${svgY.toFixed(1)}`);
  }
  return points.join(" ");
}

export function TuningView({ profile }: TuningViewProps) {
  const [selectedKey, setSelectedKey] = useState<CurveKey>("leftStickCurve");
  // Automatically enables backend 30Hz telemetry while TuningView is mounted, and stops on unmount.
  const telemetry = useTelemetry(true);

  const curve: StickCurveConfig | null = profile ? profile[selectedKey] : null;
  const curvePath = useMemo(() => (curve ? buildCurvePath(curve) : ""), [curve]);

  const rawX = telemetry?.rawLx ?? 0;
  const rawY = telemetry?.rawLy ?? 0;
  const dotX = 64 + rawX * 48;
  const dotY = 64 - rawY * 48;

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Left: Curve readout & preview */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 flex flex-col gap-4 rounded-[24px] bg-[#1E1F22] p-5 lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[#F2F4F8]">
                非线性手感曲线
              </h2>
              <span className="rounded-full bg-[#282A2E] px-2.5 py-0.5 text-[10.5px] font-medium text-[#A1A7B3]">
                P2-B 解锁滑块实时编辑
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#6F7684]">
              径向死区 + 指数增益 + Snapback 回弹滤波参数只读预览
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-full bg-[#16171A] p-1">
            {CURVE_TABS.map((tab) => {
              const active = tab.key === selectedKey;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSelectedKey(tab.key)}
                  className={`relative rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    active ? "text-white" : "text-[#A1A7B3] hover:text-[#F2F4F8]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="curve-tab-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-[#3B82F6]"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* SVG curve chart */}
        <div className="rounded-[20px] bg-[#16171A] p-4">
          <svg viewBox="0 0 260 160" className="h-[180px] w-full">
            {/* Subtle grid lines */}
            <g stroke="#282A2E" strokeWidth="1">
              <line x1="16" y1="144" x2="244" y2="144" />
              <line x1="16" y1="20" x2="16" y2="144" />
              <line x1="16" y1="82" x2="244" y2="82" strokeDasharray="3 4" />
              <line x1="130" y1="20" x2="130" y2="144" strokeDasharray="3 4" />
            </g>
            {/* Deadzone shaded area */}
            {curve && (
              <rect
                x="16"
                y="20"
                width={curve.deadzone * 228}
                height="124"
                fill="rgba(59, 130, 246, 0.10)"
                rx="4"
              />
            )}
            {/* Linear reference */}
            <line
              x1="16"
              y1="144"
              x2="244"
              y2="20"
              stroke="#363940"
              strokeDasharray="4 4"
              strokeWidth="1.2"
            />
            {/* Active exponential curve */}
            {curvePath && (
              <path
                d={curvePath}
                fill="none"
                stroke="#3B82F6"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            )}
          </svg>
        </div>

        {/* Parameter readouts */}
        {curve && (
          <div className="grid grid-cols-3 gap-2.5">
            <ParamCard label="径向死区" value={`${(curve.deadzone * 100).toFixed(0)}%`} />
            <ParamCard label="指数斜率" value={curve.exponent.toFixed(2)} />
            <ParamCard label="满偏速度" value={`${curve.maxSpeedPxPerSec} px/s`} />
            <ParamCard label="回中释放消抖" value={`${curve.releaseDebounceMs} ms`} />
            <ParamCard label="Snapback 屏蔽" value={`${curve.snapbackWindowMs} ms`} />
            <ParamCard label="拖拽握手延时" value={`${curve.handshakeDelayMs} ms`} />
          </div>
        )}
      </motion.section>

      {/* Right: Live 30Hz Telemetry card */}
      <motion.section
        custom={1}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 flex flex-col justify-between gap-4 rounded-[24px] bg-[#1E1F22] p-5 lg:col-span-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-[#F2F4F8]">
              实时 30Hz 遥测流
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#6F7684]">
              打开本页自动启流，切换其他页面自动停流
            </p>
          </div>
          <span className="flex items-center gap-1.5 rounded-full bg-[#34D399]/16 px-2.5 py-1 text-[10.5px] font-semibold text-[#34D399]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
            {telemetry ? "接收中" : "等待帧"}
          </span>
        </div>

        {/* 2D Stick vector preview */}
        <div className="flex items-center justify-center rounded-[20px] bg-[#16171A] py-5">
          <svg width="128" height="128" viewBox="0 0 128 128">
            <circle cx="64" cy="64" r="52" fill="#121316" />
            <circle
              cx="64"
              cy="64"
              r={curve ? curve.deadzone * 52 : 7}
              fill="rgba(59,130,246,0.14)"
            />
            <line x1="12" y1="64" x2="116" y2="64" stroke="#282A2E" strokeWidth="1" />
            <line x1="64" y1="12" x2="64" y2="116" stroke="#282A2E" strokeWidth="1" />
            <line
              x1="64"
              y1="64"
              x2={dotX}
              y2={dotY}
              stroke="#3B82F6"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx={dotX} cy={dotY} r="5.5" fill="#60A5FA" />
          </svg>
        </div>

        {/* Numeric telemetry readout */}
        <div className="grid grid-cols-2 gap-2">
          <ParamCard
            label="左摇杆 Raw (LX, LY)"
            value={
              telemetry
                ? `${telemetry.rawLx.toFixed(2)}, ${telemetry.rawLy.toFixed(2)}`
                : "0.00, 0.00"
            }
          />
          <ParamCard
            label="映射输出 (dX, dY)"
            value={
              telemetry
                ? `${telemetry.outDx.toFixed(1)}, ${telemetry.outDy.toFixed(1)}`
                : "0.0, 0.0"
            }
          />
          <ParamCard
            label="右摇杆 Raw (RX, RY)"
            value={
              telemetry
                ? `${telemetry.rawRx.toFixed(2)}, ${telemetry.rawRy.toFixed(2)}`
                : "0.00, 0.00"
            }
          />
          <ParamCard
            label="左右扳机 (LT / RT)"
            value={
              telemetry
                ? `${Math.round(telemetry.rawLt * 100)}% / ${Math.round(telemetry.rawRt * 100)}%`
                : "0% / 0%"
            }
          />
        </div>
      </motion.section>
    </div>
  );
}

function ParamCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[16px] bg-[#16171A] px-3 py-2.5">
      <div className="text-[10.5px] text-[#6F7684]">{label}</div>
      <div className="mt-0.5 font-mono text-[13px] font-semibold text-[#F2F4F8]">
        {value}
      </div>
    </div>
  );
}
