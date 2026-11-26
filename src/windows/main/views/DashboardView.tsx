import { motion } from "framer-motion";
import type { AppProfile, RuntimeState, WatchdogAlert } from "../../../ipc";
import { BENTO_CARD_VARIANTS, SPRING_SNAPPY } from "../../../styles";
import { HudCapsule } from "../../hud";
import { CursorHaloGraphic } from "../../halo";
import type { MainViewId } from "../NavRail";

interface DashboardViewProps {
  state: RuntimeState;
  profile: AppProfile | null;
  alert: WatchdogAlert | null;
  onNavigate: (view: MainViewId) => void;
  onToggleSuspend: () => void;
}

const MODE_LABELS: Record<RuntimeState["mode"], { label: string; desc: string }> = {
  anchor: { label: "调色锚点模式", desc: "摇杆与扳机直接驱动达芬奇色轮与滑块" },
  cursor: { label: "虚拟光标模式", desc: "左摇杆自由移动光标并显示 64×64 光环" },
  calibrating: { label: "坐标标定模式", desc: "映射已暂停，等待物理左键拾取锚点" },
  suspended: { label: "全局挂起", desc: "已清空全部输入占用，不响应手柄映射" },
  idle: { label: "待机监控", desc: "等待 Resolve 切至前台并连接精英手柄" },
};

const LOCK_LABELS: Record<RuntimeState["cursorLockOwner"], string> = {
  none: "空闲未占用",
  left_stick: "左摇杆占用中",
  right_stick: "右摇杆占用中",
  trigger: "左右扳机占用中",
};

export function DashboardView({
  state,
  profile,
  alert,
  onNavigate,
  onToggleSuspend,
}: DashboardViewProps) {
  const modeInfo = MODE_LABELS[state.mode];

  const allSlots = profile?.pages.flatMap((page) => page.slots) ?? [];
  const calibratedCount = allSlots.filter((slot) => slot.calibrated !== false).length;
  const totalSlots = allSlots.length;
  const calibrationPct =
    totalSlots > 0 ? Math.round((calibratedCount / totalSlots) * 100) : 0;

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Hero runtime status + live overlay preview */}
      <motion.section
        custom={0}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 flex flex-col justify-between gap-5 rounded-[24px] bg-[#1E1F22] p-5 lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3B82F6]/18 px-3 py-1 text-[11px] font-semibold text-[#60A5FA]">
              实时运行态
            </span>
            <h2 className="mt-2.5 text-[22px] font-semibold tracking-tight text-[#F2F4F8]">
              {modeInfo.label}
            </h2>
            <p className="mt-1 text-[12.5px] text-[#A1A7B3]">{modeInfo.desc}</p>
          </div>
          <div className="rounded-[16px] bg-[#16171A] px-3.5 py-2.5 text-right">
            <div className="text-[10.5px] text-[#6F7684]">光标互斥锁</div>
            <div className="mt-0.5 text-[12.5px] font-semibold text-[#F2F4F8]">
              {LOCK_LABELS[state.cursorLockOwner]}
            </div>
          </div>
        </div>

        {/* Active page / slot / layer summary tiles */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-[16px] bg-[#16171A] p-3">
            <div className="text-[10.5px] text-[#6F7684]">当前激活页</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-[#F2F4F8]">
              {state.activePageName || "—"}
            </div>
          </div>
          <div className="rounded-[16px] bg-[#16171A] p-3">
            <div className="text-[10.5px] text-[#6F7684]">激活调色槽位</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-[#F2F4F8]">
              {state.activeSlotLabel || "—"}
            </div>
          </div>
          <div className="rounded-[16px] bg-[#16171A] p-3">
            <div className="text-[10.5px] text-[#6F7684]">按住修饰层</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-[#60A5FA]">
              {state.activeLayerLabel ?? "默认层"}
            </div>
          </div>
        </div>

        {/* Live embedded preview of HUD + Cursor Halo */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] bg-[#16171A] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 text-[10.5px] font-medium text-[#6F7684]">
              HUD 胶囊实时形态镜像
            </div>
            <div className="flex items-center">
              <HudCapsule state={state} alert={alert} />
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center">
            <div className="mb-0.5 text-[10px] font-medium text-[#6F7684]">
              光环 64×64
            </div>
            <div className="rounded-[16px] bg-[#121316]">
              <CursorHaloGraphic state={state} />
            </div>
          </div>
        </div>
      </motion.section>

      {/* Calibration completion Bento card */}
      <motion.section
        custom={1}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 flex flex-col justify-between gap-4 rounded-[24px] bg-[#1E1F22] p-5 lg:col-span-5"
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[11px] font-semibold text-[#6F7684]">锚点坐标覆盖率</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[30px] font-semibold tracking-tight text-[#F2F4F8]">
                {calibratedCount}
                <span className="text-[16px] font-normal text-[#6F7684]">
                  /{totalSlots}
                </span>
              </span>
              <span className="rounded-full bg-[#282A2E] px-2.5 py-0.5 text-[11px] font-semibold text-[#60A5FA]">
                {calibrationPct}%
              </span>
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("calibration")}
            className="rounded-full bg-[#282A2E] px-3.5 py-1.5 text-[12px] font-semibold text-[#F2F4F8] transition-colors hover:bg-[#303338]"
          >
            前往标定
          </motion.button>
        </div>

        <div className="flex flex-col gap-2.5">
          {(profile?.pages ?? []).map((page) => {
            const done = page.slots.filter((s) => s.calibrated !== false).length;
            const total = page.slots.length;
            const ratio = total > 0 ? (done / total) * 100 : 0;
            return (
              <div key={page.id} className="rounded-[16px] bg-[#16171A] p-3">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#F2F4F8]">{page.name}</span>
                  <span className="font-mono text-[11px] text-[#A1A7B3]">
                    {done}/{total} · {page.stickBinding === "left" ? "左摇杆" : "右摇杆"}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#282A2E]">
                  <div
                    style={{ width: `${ratio}%` }}
                    className="h-full rounded-full bg-[#3B82F6] transition-all duration-300"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </motion.section>

      {/* Response curve digest */}
      <motion.section
        custom={2}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 rounded-[24px] bg-[#1E1F22] p-5 md:col-span-6"
      >
        <div className="mb-3.5 flex items-center justify-between">
          <div>
            <div className="text-[14px] font-semibold text-[#F2F4F8]">
              响应曲线与防抖参数
            </div>
            <div className="text-[11.5px] text-[#6F7684]">
              已加载自 AppProfile · 左摇杆默认曲线快照
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("tuning")}
            className="rounded-full bg-[#282A2E] px-3 py-1 text-[11.5px] font-semibold text-[#F2F4F8] hover:bg-[#303338]"
          >
            查看遥测
          </motion.button>
        </div>

        {profile ? (
          <div className="grid grid-cols-3 gap-2.5">
            <MetricTile
              label="径向死区"
              value={`${Math.round(profile.leftStickCurve.deadzone * 100)}%`}
            />
            <MetricTile
              label="指数曲线"
              value={profile.leftStickCurve.exponent.toFixed(1)}
            />
            <MetricTile
              label="满偏速度"
              value={`${profile.leftStickCurve.maxSpeedPxPerSec} px/s`}
            />
            <MetricTile
              label="回中消抖"
              value={`${profile.leftStickCurve.releaseDebounceMs} ms`}
            />
            <MetricTile
              label="Snapback 滤波"
              value={`${profile.leftStickCurve.snapbackWindowMs} ms`}
            />
            <MetricTile
              label="起手握手延时"
              value={`${profile.leftStickCurve.handshakeDelayMs} ms`}
            />
          </div>
        ) : (
          <div className="rounded-[16px] bg-[#16171A] p-4 text-xs text-[#6F7684]">
            正在读取配置...
          </div>
        )}
      </motion.section>

      {/* Bindings & safety quick card */}
      <motion.section
        custom={3}
        variants={BENTO_CARD_VARIANTS}
        initial="initial"
        animate="animate"
        className="col-span-12 flex flex-col justify-between gap-4 rounded-[24px] bg-[#1E1F22] p-5 md:col-span-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[14px] font-semibold text-[#F2F4F8]">
              精英二代按键与安全护栏
            </div>
            <div className="text-[11.5px] text-[#6F7684]">
              硬件扫描码宏 · 单光标互斥锁 · 失焦自动释放
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={() => onNavigate("bindings")}
            className="rounded-full bg-[#282A2E] px-3 py-1 text-[11.5px] font-semibold text-[#F2F4F8] hover:bg-[#303338]"
          >
            键位总览
          </motion.button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-[16px] bg-[#16171A] p-3">
            <div className="text-[10.5px] text-[#6F7684]">已配置按键</div>
            <div className="mt-1 text-[18px] font-semibold text-[#F2F4F8]">
              {profile ? Object.keys(profile.bindings).length : 0} 键
            </div>
            <div className="mt-0.5 text-[11px] text-[#A1A7B3]">
              含 LS 精调层 · A 全屏检视层
            </div>
          </div>
          <div className="rounded-[16px] bg-[#16171A] p-3">
            <div className="text-[10.5px] text-[#6F7684]">UIPI 权限检查</div>
            <div
              className={`mt-1 text-[18px] font-semibold ${
                state.uipiMismatch ? "text-[#FBBF24]" : "text-[#34D399]"
              }`}
            >
              {state.uipiMismatch ? "权限不匹配" : "正常一致"}
            </div>
            <div className="mt-0.5 text-[11px] text-[#A1A7B3]">
              {state.uipiMismatch ? "需要管理员提权" : "可向 Resolve 正常注入"}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[16px] bg-[#16171A] px-3.5 py-2.5">
          <div className="text-[12px] text-[#A1A7B3]">
            长按手柄 <span className="font-mono font-semibold text-[#F2F4F8]">View</span>{" "}
            可随时全局挂起 / 恢复
          </div>
          <button
            type="button"
            onClick={onToggleSuspend}
            className="rounded-full bg-[#282A2E] px-3 py-1 text-[11.5px] font-semibold text-[#F2F4F8] transition-colors hover:bg-[#303338]"
          >
            {state.mode === "suspended" ? "恢复映射" : "立即挂起"}
          </button>
        </div>
      </motion.section>
    </div>
  );
}

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[16px] bg-[#16171A] p-3">
      <div className="text-[10.5px] text-[#6F7684]">{label}</div>
      <div className="mt-1 font-mono text-[14px] font-semibold text-[#F2F4F8]">
        {value}
      </div>
    </div>
  );
}
