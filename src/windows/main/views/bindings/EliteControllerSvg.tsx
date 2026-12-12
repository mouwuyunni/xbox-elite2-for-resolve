import { memo, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SPRING_SNAPPY } from "../../../../styles";
import { clampSignedUnit, clampUnit, PADDLE_META } from "./controllerDiagramUtils";

export interface EliteControllerSvgProps {
  rawLx: number;
  rawLy: number;
  rawRx: number;
  rawRy: number;
  rawLt: number;
  rawRt: number;
  leftDeadzone: number;
  rightDeadzone: number;
  triggerDeadzone: number;
  pressed: Set<string>;
  hoveredKey: string | null;
  controllerConnected: boolean;
  onHoverKey: (key: string | null) => void;
  onSelectKey: (key: string) => void;
}

const PRIMARY = "var(--m3-primary)";
const PURPLE = "var(--m3-tertiary)";
// The white Core model stays monochrome in both application themes.
const INK = "#191919";
const SEAM = "#747474";
const WHITE = "#fff";
const EDGE = "var(--elite-edge)";
const STICK_MAX_OFFSET = 14.5;
const STICK_WELL_R = 34;
const STICK_CAP_R = 24;

const FACE_BUTTONS = [
  { key: "Y", cx: 406, cy: 93 },
  { key: "B", cx: 439, cy: 126 },
  { key: "X", cx: 373, cy: 126 },
  { key: "A", cx: 406, cy: 159 },
] as const;

// Front elevation. Reflect only the shell and hardware, never text or input vectors.
const SHELL = `
  M 213 43 H 347
  C 371 36 420 42 447 72
  C 461 88 468 108 477 135
  C 494 185 524 263 519 303
  Q 516 350 473 367
  C 450 365 412 299 378 275
  Q 371 271 349 271 H 211 Q 189 271 182 275
  C 148 299 110 365 87 367
  Q 44 350 41 303
  C 36 263 66 185 83 135
  C 92 108 99 88 113 72
  C 140 42 189 36 213 43 Z`;
const GRIP = `
  M 113 72 C 102 91 82 128 85 146
  C 86 156 95 164 108 178 L 172 251
  Q 182 262 181 275 L 99 379 H 26 V 70 Z`;

const Chassis = memo(function Chassis() {
  return (
    <g pointerEvents="none">
      <defs>
        <clipPath id="elite-outline-clip">
          <path d={SHELL} />
        </clipPath>
      </defs>

      <path d={SHELL} fill={WHITE} />
      <g clipPath="url(#elite-outline-clip)">
        <path d="M181 47 H379 L332 93 Q325 101 313 101 H247 Q235 101 228 93 Z"
          fill="none" stroke={SEAM} strokeWidth="1.1" />
        <path d="M213 48 H347" stroke={SEAM} />
        {[false, true].map((right) => (
          <g key={String(right)} transform={right ? "translate(560 0) scale(-1 1)" : undefined}>
            <path d={GRIP} fill={INK} stroke={INK} strokeWidth="1.6" />
            <path d="M83 157 Q85 162 103 181 L168 254 Q176 263 176 273
                     M87 361 C118 335 138 298 170 277
                     M48 311 C42 273 65 205 78 165"
              fill="none" stroke={WHITE} strokeOpacity=".65" strokeWidth="1" strokeLinecap="round" />
            <path d="M111 82 Q137 51 190 52" fill="none" stroke={SEAM} />
          </g>
        ))}
        <path d="M180 273 Q185 268 211 268 H349 Q375 268 380 273" fill="none" stroke={SEAM} />
      </g>
      <path d={SHELL} fill="none" stroke={EDGE} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />

      {/* The center pin, profile switch and three physical slots are not XInput buttons. */}
      <circle cx="280" cy="126" r="1.9" fill={INK} />
      <rect x="268" y="147" width="24" height="11" rx="5.5" fill={WHITE} stroke={SEAM} />
    </g>
  );
});

function Nexus({ connected }: { connected: boolean }) {
  return (
    <g pointerEvents="none">
      <circle cx="280" cy="76" r="19.5" stroke={connected ? INK : SEAM} strokeWidth="1.2" fill={WHITE} />
      <circle cx="280" cy="76" r="17.8" fill={INK} />
      <path fill={WHITE} d="
        M267 64 Q269 61 272 62 Q275 62 280 65 Q285 62 288 62 Q291 61 293 64
        Q290 62 283 69 C290 77 295 85 292 89 Q291 84 280 75
        Q269 84 268 89 C265 85 270 77 277 69 Q270 62 267 64 Z" />
      {[197, 205, 213].map((y) => (
        <rect key={y} x="274.5" y={y - 1.6} width="11" height="3.2" rx="1.6"
          fill={INK} opacity={connected ? .95 : .57} />
      ))}
    </g>
  );
}

type KeyEvents = Pick<EliteControllerSvgProps, "onHoverKey" | "onSelectKey">;

// Place handlers on a stable group. Moving parts and the fixed hit area share one key.
function keyTarget({ onHoverKey, onSelectKey }: KeyEvents, key: string, label: string) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    className: "cursor-pointer",
    onMouseEnter: () => onHoverKey(key),
    onMouseLeave: () => onHoverKey(null),
    onClick: () => onSelectKey(key),
    onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelectKey(key);
      }
    },
  };
}

const TRIGGER = "M142 45 Q146 30 161 26 Q177 22 187 27 L202 40 L201 51 Z";
const BUMPER = "M111 75 Q116 56 139 45 C160 35 185 28 200 35 L213 42 V51 C193 45 137 50 111 75 Z";

function Shoulder({
  right, value, deadzone, pressed, hoveredKey, ...events
}: KeyEvents & Pick<EliteControllerSvgProps, "pressed" | "hoveredKey"> & {
  right: boolean;
  value: number;
  deadzone: number;
}) {
  const trigger = right ? "RT" : "LT";
  const bumper = right ? "RB" : "LB";
  const v = clampUnit(value);
  const active = pressed.has(trigger) || v >= deadzone;
  const down = pressed.has(bumper);
  const clip = "elite-" + trigger;
  return (
    <g transform={right ? "translate(560 0) scale(-1 1)" : undefined}>
      <g {...keyTarget(events, trigger, `编辑 ${trigger} 扳机`)}>
        <rect x="139" y="10" width="63" height="24" fill="transparent" />
        <defs>
          <clipPath id={clip}><path d={TRIGGER} /></clipPath>
          <clipPath id={clip + "-opening"}>
            <path d="M138 46 C160 35 185 28 200 35 L206 38 V16 H138 Z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clip}-opening)`}>
          <g transform={`translate(0 ${v * 6.5})`}>
            <path d={TRIGGER} fill={WHITE} />
            <g clipPath={`url(#${clip})`}>
              <rect x="142" y="21" width={60 * v} height="30" fill={PRIMARY} opacity={active ? 1 : .55} />
              <path d={`M${142 + 60 * deadzone} 24v19`} stroke={active ? WHITE : SEAM} strokeOpacity=".65" />
            </g>
            <path d={TRIGGER} fill="none" stroke={active || hoveredKey === trigger ? PRIMARY : INK}
              strokeWidth={active || hoveredKey === trigger ? 2.5 : 1.2} />
          </g>
        </g>
      </g>
      <g {...keyTarget(events, bumper, `编辑 ${bumper} 肩键`)}>
        <path d="M108 76 Q118 41 198 35 L216 42 V61 Q145 56 112 85 Z" fill="transparent" />
        <motion.g animate={{ y: down ? 3 : 0 }} transition={SPRING_SNAPPY}>
          <path d={BUMPER} fill={down ? PRIMARY : WHITE}
            stroke={down || hoveredKey === bumper ? PRIMARY : INK}
            strokeWidth={down || hoveredKey === bumper ? 2.2 : 1.25} />
          <path d="M122 60 Q147 42 184 37" fill="none" stroke={down ? WHITE : SEAM} />
        </motion.g>
      </g>
    </g>
  );
}

const PADDLES = [
  { key: "LB", x: 227, y: 293, right: false, upper: true },
  { key: "RB", x: 333, y: 293, right: true, upper: true },
  { key: "LS", x: 167, y: 341, right: false, upper: false },
  { key: "RS", x: 393, y: 341, right: true, upper: false },
] as const;

const UPPER_PADDLE = "M-23 -6 Q-20 -11 -13 -8 L-4 -4 L18 -4 Q24 -4 24 2 Q24 8 18 8 H-17 Q-26 8 -23 -6 Z";
const LOWER_PADDLE = "M-22 2 L-3 -17 Q0 -20 6 -20 H21 Q25 -20 22 -15 L10 -10 L-7 11 Q-15 19 -22 13 Q-27 9 -22 2 Z";

function Paddles(props: EliteControllerSvgProps) {
  return PADDLES.map(({ key, x, y, right, upper }) => {
    const down = props.pressed.has(key);
    const hover = props.hoveredKey === key;
    const { paddleCode, positionLabel } = PADDLE_META[key];
    const color = down || hover ? PURPLE : EDGE;
    return (
      <g key={key} transform={`translate(${x} ${y})`}
        {...keyTarget(props, key, `${positionLabel} ${paddleCode}（联动 ${key}）`)}>
        <rect x="-28" y={upper ? -15 : -22} width="56" height={upper ? 34 : 44} fill="transparent" />
        <motion.g
          animate={{ scale: down ? 1.07 : hover ? 1.03 : 1, x: down ? (right ? -2 : 2) : 0 }}
          style={{ transformOrigin: "0px 0px" }}
          transition={SPRING_SNAPPY}
        >
          <path transform={right ? "scale(-1 1)" : undefined}
            d={upper ? UPPER_PADDLE : LOWER_PADDLE}
            stroke={color} strokeWidth={down || hover ? 2.4 : 1.6}
            fill={down ? PURPLE : "none"} />
        </motion.g>
        <text x={(right ? -1 : 1) * (upper ? 40 : 28)} y={upper ? 4 : 9}
          textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="700" fontSize="13"
          fill={down || hover ? PURPLE : "var(--m3-text-muted)"}>{paddleCode}</text>
      </g>
    );
  });
}

function Thumbstick({
  id, cx, cy, rawX, rawY, deadzone, pressed, hovered, ...events
}: KeyEvents & {
  id: "LS" | "RS";
  cx: number;
  cy: number;
  rawX: number;
  rawY: number;
  deadzone: number;
  pressed: boolean;
  hovered: boolean;
}) {
  const x = clampSignedUnit(rawX);
  const y = clampSignedUnit(rawY);
  const dz = Math.min(.45, Math.max(.02, deadzone));
  const dx = x * STICK_MAX_OFFSET;
  const dy = -y * STICK_MAX_OFFSET;
  const active = pressed || hovered || Math.hypot(x, y) > dz;
  return (
    <g transform={`translate(${cx} ${cy})`} {...keyTarget(events, id, `编辑 ${id} 摇杆按键`)}>
      <circle r={STICK_WELL_R} fill={WHITE} stroke={active ? PRIMARY : INK} strokeWidth={active ? 3 : 1.5} />
      <circle r="30" fill="#eee" stroke={INK} />
      <circle r={Math.max(4, STICK_WELL_R * dz)} fill="none" strokeDasharray="2 2" stroke={active ? PRIMARY : SEAM} />
      <line x2={dx} y2={dy} stroke={active ? PRIMARY : INK} strokeWidth="9" />
      <circle cx={dx * .42} cy={dy * .42} r="22" fill={INK} stroke={active ? PRIMARY : SEAM} />
      <motion.g
        animate={{ x: dx, y: dy, scale: pressed ? .89 : hovered ? 1.03 : 1 }}
        transition={pressed ? SPRING_SNAPPY : { type: "tween", duration: .045 }}
        style={{ transformOrigin: "0px 0px" }}
      >
        <circle r={STICK_CAP_R} fill={INK} stroke={active ? PRIMARY : INK} strokeWidth={active ? 2 : 1} />
        <circle r="21.5" fill="none" stroke={WHITE} strokeOpacity=".65" strokeWidth="2.2" strokeDasharray=".7 2.37" />
        <circle r="18" fill={pressed ? PRIMARY : INK} stroke={WHITE} strokeOpacity=".65" />
        <text y="4" textAnchor="middle" fill={WHITE} fontWeight="600" fontSize="11" fontFamily="var(--font-mono)">{id}</text>
        <AnimatePresence>
          {pressed && [0, 1].map((i) => (
            <motion.circle key={i} r={STICK_CAP_R} fill="none" pointerEvents="none"
              stroke={i ? PURPLE : PRIMARY} strokeWidth={i ? 1.3 : 1.8}
              initial={{ scale: .9, opacity: .85 }} animate={{ scale: i ? 1.75 : 2.15, opacity: 0 }}
              exit={{ opacity: 0 }} transition={{ duration: i ? .34 : .48, ease: "easeOut" }} />
          ))}
        </AnimatePresence>
      </motion.g>
    </g>
  );
}

const DIRECTIONS = [
  { key: "DPAD_UP", angle: 0, label: "上" },
  { key: "DPAD_RIGHT", angle: 90, label: "右" },
  { key: "DPAD_DOWN", angle: 180, label: "下" },
  { key: "DPAD_LEFT", angle: 270, label: "左" },
] as const;

const Disc = memo(function Disc() {
  return (
    <g pointerEvents="none">
      {Array.from({ length: 16 }, (_, i) => (
        <path key={i} transform={`rotate(${i * 22.5})`}
          d={i % 4 ? "M0 -43v-3" : "M0 -43v-5"} stroke={SEAM} strokeWidth={i % 4 ? 1 : 1.6} />
      ))}
      <circle r="40" fill={WHITE} />
      <circle r="37" fill="#efefef" stroke={SEAM} />
      {/* Four radial faces meet a square center. The corner facets stay unshaded. */}
      {[0, 90, 180, 270].map((angle) => (
        <path key={angle} transform={`rotate(${angle})`}
          d="M-13 -34.64 A37 37 0 0 1 13 -34.64 V-13 H-13 Z"
          fill={WHITE} stroke={SEAM} strokeWidth="1.1" />
      ))}
    </g>
  );
});

function Dpad(props: EliteControllerSvgProps) {
  const active = DIRECTIONS.some(({ key }) => props.pressed.has(key) || props.hoveredKey === key);
  return (
    <g transform="translate(215 205)">
      <Disc />
      <circle r="40" fill="none" stroke={active ? PRIMARY : INK} strokeWidth={active ? 2.4 : 1.6} />
      {DIRECTIONS.map(({ key, label, angle }) => {
        const down = props.pressed.has(key);
        const hover = props.hoveredKey === key;
        return (
          <g key={key} transform={`rotate(${angle})`} {...keyTarget(props, key, `编辑十字键${label}`)}>
            <path d="M0 0 L-29 -29 A41 41 0 0 1 29 -29 Z" fill="transparent" />
            <motion.path
              d="M-13 -35.7 A38 38 0 0 1 13 -35.7 V-13 H-13 Z"
              animate={{ y: down ? 1.6 : 0 }} transition={SPRING_SNAPPY}
              fill={PRIMARY} fillOpacity={down ? .96 : hover ? .35 : 0}
              stroke={down || hover ? PRIMARY : "none"} strokeWidth="1.8" />
          </g>
        );
      })}
    </g>
  );
}

const CENTER_KEYS = [
  { key: "VIEW", cx: 244, label: "视图键" },
  { key: "MENU", cx: 316, label: "菜单键" },
] as const;

const ANCHORS = [
  ["LT", 152, 28], ["LB", 115, 64], ["LS", 118, 126], ["DPAD", 174, 205],
  ["VIEW", 244, 113], ["MENU", 316, 113],
  ["RT", 408, 28], ["RB", 445, 64], ["ABXY", 457, 126], ["RS", 381, 201],
] as const;

export const EliteControllerSvg = memo(function EliteControllerSvg(props: EliteControllerSvgProps) {
  const {
    rawLx, rawLy, rawRx, rawRy, rawLt, rawRt, leftDeadzone, rightDeadzone,
    triggerDeadzone, pressed, hoveredKey, controllerConnected, onHoverKey, onSelectKey,
  } = props;
  const events = { onHoverKey, onSelectKey };
  return (
    <svg viewBox="0 0 560 392" className="h-auto w-full select-none overflow-visible"
      aria-label="Xbox 精英二代实时按键图">
      <Chassis />
      <Paddles {...props} />
      {[false, true].map((right) => (
        <Shoulder key={String(right)} right={right} value={right ? rawRt : rawLt}
          deadzone={triggerDeadzone} pressed={pressed} hoveredKey={hoveredKey} {...events} />
      ))}
      <Nexus connected={controllerConnected} />
      {CENTER_KEYS.map(({ key, cx, label }) => {
        const down = pressed.has(key);
        const hover = hoveredKey === key;
        return (
          <g key={key} transform={`translate(${cx} 126)`} {...keyTarget(events, key, `编辑 ${key} ${label}`)}>
            <circle r="15" fill="transparent" />
            <motion.g
              animate={{ y: down ? 2 : 0, scale: down ? .9 : hover ? 1.08 : 1 }}
              transition={SPRING_SNAPPY} style={{ transformOrigin: "0px 0px" }}
            >
              <circle r="11" fill={down ? PRIMARY : WHITE} stroke={down || hover ? PRIMARY : INK}
                strokeWidth={down || hover ? 2 : 1} />
              <path d={key === "VIEW" ? "M-3 1H-5V-5H2V-3 M-1 -1H6V5H-1Z" : "M-5 -4H5 M-5 0H5 M-5 4H5"}
                fill="none" stroke={down ? WHITE : INK} strokeWidth="1.4" strokeLinecap="round" />
            </motion.g>
          </g>
        );
      })}
      <Thumbstick id="LS" cx={154} cy={126} rawX={rawLx} rawY={rawLy} deadzone={leftDeadzone}
        pressed={pressed.has("LS")} hovered={hoveredKey === "LS"} {...events} />
      <Thumbstick id="RS" cx={345} cy={201} rawX={rawRx} rawY={rawRy} deadzone={rightDeadzone}
        pressed={pressed.has("RS")} hovered={hoveredKey === "RS"} {...events} />
      <Dpad {...props} />
      {FACE_BUTTONS.map(({ key, cx, cy }) => {
        const down = pressed.has(key);
        const hover = hoveredKey === key;
        return (
          <g key={key} transform={`translate(${cx} ${cy})`} {...keyTarget(events, key, `编辑 ${key} 键`)}>
            <circle r="19" fill={down ? INK : "transparent"} />
            <motion.g
              animate={{ y: down ? 2.2 : 0, scale: down ? .9 : hover ? 1.07 : 1 }}
              transition={SPRING_SNAPPY} style={{ transformOrigin: "0px 0px" }}
            >
              <circle r="16.5" fill={WHITE} stroke={INK} strokeWidth={hover || down ? 2.6 : 1.5} />
              <text y="5.75" textAnchor="middle" fontSize="17" fontWeight="650" fill={INK}>{key}</text>
            </motion.g>
          </g>
        );
      })}
      {/* Keep measurement independent of stick travel, spring transforms and hover. */}
      <g pointerEvents="none" fill="transparent">
        {ANCHORS.map(([key, cx, cy]) => (
          <circle key={key} data-ctrl-anchor={key} cx={cx} cy={cy} r="2" />
        ))}
      </g>
    </svg>
  );
});
