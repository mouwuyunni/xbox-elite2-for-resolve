import { memo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SPRING_SNAPPY } from "../../../../styles";
import { clampSignedUnit, clampUnit } from "./controllerDiagramUtils";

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

const STICK_WELL_R = 31;
const STICK_CAP_R = 20;
const STICK_MAX_OFFSET = 14.5;

const FACE_BUTTONS: Array<{
  key: "Y" | "B" | "X" | "A";
  cx: number;
  cy: number;
  accent: string;
  accentGlow: string;
}> = [
  { key: "Y", cx: 412, cy: 126, accent: "#F59E0B", accentGlow: "rgba(245, 158, 11, 0.36)" },
  { key: "B", cx: 444, cy: 158, accent: "#EF4444", accentGlow: "rgba(239, 68, 68, 0.36)" },
  { key: "X", cx: 380, cy: 158, accent: "#3B82F6", accentGlow: "rgba(59, 130, 246, 0.36)" },
  { key: "A", cx: 412, cy: 190, accent: "#10B981", accentGlow: "rgba(16, 185, 129, 0.36)" },
];

// Main outer silhouette of the Xbox Elite Series 2 controller (viewBox 0 0 560 400)
const SHELL_PATH =
  "M 188 82 " +
  "C 214 78, 246 80, 280 80 " +
  "C 314 80, 346 78, 372 82 " +
  "C 424 88, 464 106, 484 148 " +
  "C 502 186, 514 252, 506 312 " +
  "C 500 352, 472 372, 440 364 " +
  "C 408 356, 386 320, 366 292 " +
  "C 348 268, 326 264, 280 264 " +
  "C 234 264, 212 268, 194 292 " +
  "C 174 320, 152 356, 120 364 " +
  "C 88 372, 60 352, 54 312 " +
  "C 46 252, 58 186, 76 148 " +
  "C 96 106, 136 88, 188 82 Z";

// Subtle inner recessed contour for 3D bevel wireframe depth
const SHELL_INNER_PATH =
  "M 192 92 " +
  "C 216 88, 248 90, 280 90 " +
  "C 312 90, 344 88, 368 92 " +
  "C 416 98, 452 114, 471 152 " +
  "C 487 186, 498 248, 491 304 " +
  "C 486 338, 464 355, 439 349 " +
  "C 412 342, 392 310, 372 282 " +
  "C 354 256, 330 252, 280 252 " +
  "C 230 252, 206 256, 188 282 " +
  "C 168 310, 148 342, 121 349 " +
  "C 96 355, 74 338, 69 304 " +
  "C 62 248, 73 186, 89 152 " +
  "C 108 114, 144 98, 192 92 Z";

function Thumbstick3D({
  id,
  cx,
  cy,
  rawX,
  rawY,
  deadzone,
  pressed,
  hovered,
  onHover,
  onSelect,
}: {
  id: "LS" | "RS";
  cx: number;
  cy: number;
  rawX: number;
  rawY: number;
  deadzone: number;
  pressed: boolean;
  hovered: boolean;
  onHover: (key: string | null) => void;
  onSelect: (key: string) => void;
}) {
  const x = clampSignedUnit(rawX);
  const y = clampSignedUnit(rawY);
  const mag = Math.min(1, Math.hypot(x, y));
  const dz = Math.min(0.45, Math.max(0.02, deadzone));
  const outsideDeadzone = mag > dz;
  // SVG +Y is down, XInput +Y is up -> invert Y
  const capDx = x * STICK_MAX_OFFSET;
  const capDy = -y * STICK_MAX_OFFSET;
  const baseDx = capDx * 0.42;
  const baseDy = capDy * 0.42;
  const dzRadius = STICK_WELL_R * dz;

  const active = pressed || outsideDeadzone;
  const highlighted = pressed || hovered;

  return (
    <g
      className="cursor-pointer"
      onMouseEnter={() => onHover(id)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onSelect(id)}
      role="button"
      tabIndex={0}
      aria-label={`编辑 ${id} 摇杆按键`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(id);
        }
      }}
    >
      {/* Press concentric ripple rings */}
      <AnimatePresence>
        {pressed && (
          <>
            <motion.circle
              key={`${id}-ripple-1`}
              cx={cx + capDx}
              cy={cy + capDy}
              r={STICK_CAP_R}
              fill="none"
              stroke="var(--m3-primary)"
              strokeWidth={1.8}
              style={{ transformOrigin: `${cx + capDx}px ${cy + capDy}px` }}
              initial={{ scale: 0.92, opacity: 0.85 }}
              animate={{ scale: 2.15, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.48, ease: "easeOut" }}
            />
            <motion.circle
              key={`${id}-ripple-2`}
              cx={cx + capDx}
              cy={cy + capDy}
              r={STICK_CAP_R}
              fill="none"
              stroke="var(--m3-tertiary)"
              strokeWidth={1.3}
              style={{ transformOrigin: `${cx + capDx}px ${cy + capDy}px` }}
              initial={{ scale: 0.88, opacity: 0.65 }}
              animate={{ scale: 1.75, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.34, ease: "easeOut" }}
            />
          </>
        )}
      </AnimatePresence>

      {/* Outer socket well */}
      <circle
        cx={cx}
        cy={cy}
        r={STICK_WELL_R}
        fill="var(--m3-xray-well-fill)"
        stroke={
          highlighted
            ? "var(--m3-primary)"
            : outsideDeadzone
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
        }
        strokeWidth={highlighted ? 2.1 : 1.4}
      />

      {/* Subtle crosshair axes inside socket */}
      <line
        x1={cx - STICK_WELL_R + 4}
        y1={cy}
        x2={cx + STICK_WELL_R - 4}
        y2={cy}
        stroke="var(--m3-xray-stroke-soft)"
        strokeWidth={0.85}
      />
      <line
        x1={cx}
        y1={cy - STICK_WELL_R + 4}
        x2={cx}
        y2={cy + STICK_WELL_R - 4}
        stroke="var(--m3-xray-stroke-soft)"
        strokeWidth={0.85}
      />

      {/* Dynamic deadzone threshold ring */}
      <circle
        cx={cx}
        cy={cy}
        r={Math.max(4, dzRadius)}
        fill={outsideDeadzone ? "rgba(37, 99, 235, 0.09)" : "none"}
        stroke={outsideDeadzone ? "var(--m3-primary)" : "var(--m3-xray-stroke)"}
        strokeOpacity={outsideDeadzone ? 0.7 : 0.45}
        strokeWidth={1}
        strokeDasharray="2.5 2.5"
      />

      {/* 3D parallax shaft connecting well center -> cap center */}
      <line
        x1={cx}
        y1={cy}
        x2={cx + capDx}
        y2={cy + capDy}
        stroke={active ? "var(--m3-primary)" : "var(--m3-xray-stroke)"}
        strokeWidth={active ? 3.2 : 2.2}
        strokeLinecap="round"
        opacity={mag > 0.03 ? 0.72 : 0.22}
      />

      {/* Lower parallax base ring (shifts 0.42x) */}
      <circle
        cx={cx + baseDx}
        cy={cy + baseDy}
        r={STICK_CAP_R - 2}
        fill="var(--m3-xray-depth-fill)"
        stroke="var(--m3-xray-stroke)"
        strokeWidth={1.1}
        opacity={0.75}
      />

      {/* Upper 3D concave cap (shifts 1.0x + press spring scale) */}
      <motion.g
        animate={{
          x: capDx,
          y: capDy,
          scale: pressed ? 0.89 : hovered ? 1.03 : 1,
        }}
        transition={pressed ? SPRING_SNAPPY : { type: "tween", duration: 0.045 }}
        style={{ transformOrigin: `${cx}px ${cy}px` }}
      >
        <circle
          cx={cx}
          cy={cy}
          r={STICK_CAP_R}
          fill={pressed ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            pressed || outsideDeadzone || hovered
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={pressed ? 2.4 : 1.7}
        />
        {/* Concave inner dish ring */}
        <circle
          cx={cx}
          cy={cy}
          r={STICK_CAP_R - 5.5}
          fill="none"
          stroke={pressed ? "rgba(255,255,255,0.55)" : "var(--m3-xray-stroke-soft)"}
          strokeWidth={1.15}
        />
        <text
          x={cx}
          y={cy + 3.8}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={pressed ? "var(--m3-on-primary)" : "var(--m3-text)"}
        >
          {id}
        </text>
      </motion.g>
    </g>
  );
}

function LinearTrigger3D({
  side,
  value,
  deadzone,
  pressed,
  hovered,
  onHover,
  onSelect,
}: {
  side: "LT" | "RT";
  value: number;
  deadzone: number;
  pressed: boolean;
  hovered: boolean;
  onHover: (key: string | null) => void;
  onSelect: (key: string) => void;
}) {
  const v = clampUnit(value);
  const dz = Math.min(0.45, Math.max(0.02, deadzone));
  const crossedDeadzone = v >= dz || pressed;
  const pct = Math.round(v * 100);
  const isLeft = side === "LT";

  // Trigger chamber geometry
  const x = isLeft ? 116 : 388;
  const y = 26;
  const w = 56;
  const h = 48;
  const clipId = isLeft ? "elite-lt-clip" : "elite-rt-clip";
  const path = isLeft
    ? `M ${x + 12} ${y} L ${x + w - 4} ${y + 4} L ${x + w} ${y + h} L ${x} ${y + h} Z`
    : `M ${x + 4} ${y + 4} L ${x + w - 12} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;

  const fillH = h * v;
  const fillY = y + h - fillH;
  const dzY = y + h - h * dz;
  const pressOffsetY = v * 6.5;

  return (
    <g
      className="cursor-pointer"
      onMouseEnter={() => onHover(side)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onSelect(side)}
      role="button"
      tabIndex={0}
      aria-label={`编辑 ${side} 扳机`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(side);
        }
      }}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={path} />
        </clipPath>
      </defs>

      {/* Percentage micro-badge */}
      <text
        x={x + w / 2}
        y={17}
        textAnchor="middle"
        fontSize="10"
        fontWeight="700"
        fontFamily="var(--font-mono)"
        fill={crossedDeadzone ? "var(--m3-primary)" : "var(--m3-text-subtle)"}
      >
        {side} {pct}%
      </text>

      {/* Outer translucent guide rail (stays stationary so depression travel is visible) */}
      <path
        d={path}
        fill="none"
        stroke="var(--m3-xray-stroke-soft)"
        strokeWidth={1}
        strokeDasharray="3 2.5"
      />

      {/* Moving 3D trigger cap + internal liquid fill */}
      <g transform={`translate(0, ${pressOffsetY.toFixed(2)})`}>
        {/* Translucent trigger body */}
        <path
          d={path}
          fill="var(--m3-xray-well-fill)"
          stroke={
            crossedDeadzone || hovered
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={crossedDeadzone || hovered ? 2.1 : 1.35}
        />

        {/* Liquid fill gauge clipped to trigger chamber */}
        <g clipPath={`url(#${clipId})`}>
          <rect
            x={x - 2}
            y={fillY}
            width={w + 4}
            height={fillH + 2}
            fill={
              crossedDeadzone
                ? "url(#elite-trigger-fill-active)"
                : "url(#elite-trigger-fill-idle)"
            }
          />
          {/* Liquid meniscus highlight */}
          {v > 0.02 && (
            <line
              x1={x}
              y1={fillY}
              x2={x + w}
              y2={fillY}
              stroke={crossedDeadzone ? "#93C5FD" : "var(--m3-primary)"}
              strokeWidth={1.6}
              opacity={0.9}
            />
          )}
          {/* Deadzone trigger threshold tick line */}
          <line
            x1={x + 2}
            y1={dzY}
            x2={x + w - 2}
            y2={dzY}
            stroke={crossedDeadzone ? "#FFFFFF" : "var(--m3-warn-text)"}
            strokeOpacity={crossedDeadzone ? 0.85 : 0.72}
            strokeWidth={1.2}
            strokeDasharray="3 2"
          />
        </g>

        {/* Center label */}
        <text
          x={x + w / 2}
          y={y + h * 0.56}
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={v > 0.55 ? "#FFFFFF" : "var(--m3-text)"}
        >
          {side}
        </text>
      </g>
    </g>
  );
}

export const EliteControllerSvg = memo(function EliteControllerSvg({
  rawLx,
  rawLy,
  rawRx,
  rawRy,
  rawLt,
  rawRt,
  leftDeadzone,
  rightDeadzone,
  triggerDeadzone,
  pressed,
  hoveredKey,
  controllerConnected,
  onHoverKey,
  onSelectKey,
}: EliteControllerSvgProps) {
  const lbActive = pressed.has("LB");
  const rbActive = pressed.has("RB");
  const lsActive = pressed.has("LS");
  const rsActive = pressed.has("RS");
  const ltActive = pressed.has("LT") || clampUnit(rawLt) >= triggerDeadzone;
  const rtActive = pressed.has("RT") || clampUnit(rawRt) >= triggerDeadzone;
  const viewActive = pressed.has("VIEW");
  const menuActive = pressed.has("MENU");
  const dpadUp = pressed.has("DPAD_UP");
  const dpadDown = pressed.has("DPAD_DOWN");
  const dpadLeft = pressed.has("DPAD_LEFT");
  const dpadRight = pressed.has("DPAD_RIGHT");
  const anyDpad = dpadUp || dpadDown || dpadLeft || dpadRight;

  const isHover = (key: string) => hoveredKey === key;

  return (
    <svg
      viewBox="0 0 560 392"
      className="h-auto w-full select-none overflow-visible"
      aria-label="Xbox 精英二代手柄 3D 线框实时透视图"
    >
      <defs>
        <linearGradient id="elite-shell-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--m3-xray-shell-top)" />
          <stop offset="100%" stopColor="var(--m3-xray-shell-bottom)" />
        </linearGradient>

        <linearGradient id="elite-trigger-fill-active" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#2563EB" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.88" />
        </linearGradient>

        <linearGradient id="elite-trigger-fill-idle" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.45" />
        </linearGradient>

        <linearGradient id="elite-paddle-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--m3-tertiary)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--m3-primary)" stopOpacity="0.10" />
        </linearGradient>

        <linearGradient id="elite-paddle-active" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--m3-tertiary)" stopOpacity="0.88" />
          <stop offset="100%" stopColor="var(--m3-primary)" stopOpacity="0.82" />
        </linearGradient>

        <filter id="elite-soft-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Subtle architectural perspective reference grid behind controller */}
      <g opacity={0.42} pointerEvents="none">
        <ellipse
          cx={280}
          cy={364}
          rx={196}
          ry={16}
          fill="var(--m3-xray-depth-fill)"
        />
        <line
          x1={280}
          y1={56}
          x2={280}
          y2={304}
          stroke="var(--m3-xray-rib)"
          strokeWidth={1}
          strokeDasharray="3 5"
        />
      </g>

      {/* ====================================================================
          LAYER 1: Linear Triggers (LT / RT) peeking above upper shoulders
         ==================================================================== */}
      <LinearTrigger3D
        side="LT"
        value={rawLt}
        deadzone={triggerDeadzone}
        pressed={pressed.has("LT")}
        hovered={isHover("LT")}
        onHover={onHoverKey}
        onSelect={onSelectKey}
      />
      <LinearTrigger3D
        side="RT"
        value={rawRt}
        deadzone={triggerDeadzone}
        pressed={pressed.has("RT")}
        hovered={isHover("RT")}
        onHover={onHoverKey}
        onSelect={onSelectKey}
      />

      {/* ====================================================================
          LAYER 2: Shoulder Bumpers (LB / RB)
         ==================================================================== */}
      {/* LB Bumper */}
      <motion.g
        className="cursor-pointer"
        animate={{ y: lbActive ? 3 : 0 }}
        transition={SPRING_SNAPPY}
        onMouseEnter={() => onHoverKey("LB")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("LB")}
        role="button"
        tabIndex={0}
        aria-label="编辑 LB 上排左肩键"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectKey("LB");
          }
        }}
      >
        <path
          d="M 96 106 C 110 82, 146 72, 196 72 L 198 88 C 154 88, 124 96, 108 116 Z"
          fill={lbActive ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            lbActive || isHover("LB")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={lbActive || isHover("LB") ? 2.1 : 1.4}
          filter={lbActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={147}
          y={90}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={lbActive ? "var(--m3-on-primary)" : "var(--m3-text)"}
        >
          LB
        </text>
      </motion.g>

      {/* RB Bumper */}
      <motion.g
        className="cursor-pointer"
        animate={{ y: rbActive ? 3 : 0 }}
        transition={SPRING_SNAPPY}
        onMouseEnter={() => onHoverKey("RB")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("RB")}
        role="button"
        tabIndex={0}
        aria-label="编辑 RB 上排右肩键"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectKey("RB");
          }
        }}
      >
        <path
          d="M 464 106 C 450 82, 414 72, 364 72 L 362 88 C 406 88, 436 96, 452 116 Z"
          fill={rbActive ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            rbActive || isHover("RB")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={rbActive || isHover("RB") ? 2.1 : 1.4}
          filter={rbActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={413}
          y={90}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={rbActive ? "var(--m3-on-primary)" : "var(--m3-text)"}
        >
          RB
        </text>
      </motion.g>

      {/* ====================================================================
          LAYER 3: 3D Micro-Elevated Translucent Wireframe Chassis
         ==================================================================== */}
      {/* Underside 3D extrusion plane (gives micro-elevated volume) */}
      <path
        d={SHELL_PATH}
        transform="translate(0, 10)"
        fill="var(--m3-xray-depth-fill)"
        stroke="var(--m3-xray-stroke-soft)"
        strokeWidth={1.15}
        strokeDasharray="4 4"
        pointerEvents="none"
      />

      {/* Main translucent glass shell */}
      <path
        d={SHELL_PATH}
        fill="url(#elite-shell-grad)"
        stroke="var(--m3-xray-stroke)"
        strokeWidth={1.75}
        pointerEvents="none"
      />

      {/* Inner bevel wireframe contour */}
      <path
        d={SHELL_INNER_PATH}
        fill="none"
        stroke="var(--m3-xray-stroke-soft)"
        strokeWidth={1}
        pointerEvents="none"
      />

      {/* X-Ray structural ribs & diamond grip contour lines */}
      <g pointerEvents="none" stroke="var(--m3-xray-rib)" strokeWidth={1} fill="none">
        {/* Center internal battery bay X-Ray wireframe */}
        <rect
          x={236}
          y={192}
          width={88}
          height={52}
          rx={12}
          strokeDasharray="3 3"
        />
        {/* Left & right rubberized grip contour ribs */}
        <path d="M 76 196 C 98 206, 114 236, 104 344" />
        <path d="M 65 232 C 86 244, 96 274, 88 338" strokeDasharray="3 3" />
        <path d="M 484 196 C 462 206, 446 236, 456 344" />
        <path d="M 495 232 C 474 244, 464 274, 472 338" strokeDasharray="3 3" />
        {/* Upper shoulder highlight ridges */}
        <path d="M 190 92 Q 280 99 370 92" strokeOpacity={0.7} />
      </g>

      {/* ====================================================================
          LAYER 4: X-RAY REAR METALLIC PADDLES (P3=LB, P1=RB, P4=LS, P2=RS)
          Visible right through the translucent chassis!
         ==================================================================== */}
      {/* Internal X-Ray linkage traces (front button <-> rear paddle) */}
      <g pointerEvents="none" fill="none">
        {/* LB <-> P3 */}
        <path
          d="M 134 102 C 110 132, 106 184, 134 226"
          stroke={lbActive ? "var(--m3-tertiary)" : "var(--m3-xray-paddle-stroke)"}
          strokeWidth={lbActive ? 2 : 1}
          strokeDasharray={lbActive ? undefined : "3 3"}
          opacity={lbActive ? 0.92 : 0.34}
        />
        {/* RB <-> P1 */}
        <path
          d="M 426 102 C 450 132, 454 184, 426 226"
          stroke={rbActive ? "var(--m3-tertiary)" : "var(--m3-xray-paddle-stroke)"}
          strokeWidth={rbActive ? 2 : 1}
          strokeDasharray={rbActive ? undefined : "3 3"}
          opacity={rbActive ? 0.92 : 0.34}
        />
        {/* LS <-> P4 */}
        <path
          d="M 142 190 C 138 228, 138 254, 144 278"
          stroke={lsActive ? "var(--m3-tertiary)" : "var(--m3-xray-paddle-stroke)"}
          strokeWidth={lsActive ? 2 : 1}
          strokeDasharray={lsActive ? undefined : "3 3"}
          opacity={lsActive ? 0.92 : 0.34}
        />
        {/* RS <-> P2 */}
        <path
          d="M 378 254 C 392 266, 404 272, 412 280"
          stroke={rsActive ? "var(--m3-tertiary)" : "var(--m3-xray-paddle-stroke)"}
          strokeWidth={rsActive ? 2 : 1}
          strokeDasharray={rsActive ? undefined : "3 3"}
          opacity={rsActive ? 0.92 : 0.34}
        />
      </g>

      {/* P3 Upper-Left Paddle (= LB) */}
      <motion.g
        className="cursor-pointer"
        animate={{
          scale: lbActive ? 1.07 : isHover("LB") ? 1.03 : 1,
          x: lbActive ? 2 : 0,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "130px 241px" }}
        onMouseEnter={() => onHoverKey("LB")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("LB")}
        role="button"
        tabIndex={0}
        aria-label="左上背键 P3（联动 LB）"
      >
        <path
          d="M 100 226 C 112 218, 144 224, 160 236 C 164 240, 162 252, 152 255 C 132 260, 104 252, 96 240 C 93 235, 95 229, 100 226 Z"
          fill={lbActive ? "url(#elite-paddle-active)" : "url(#elite-paddle-grad)"}
          stroke={
            lbActive || isHover("LB")
              ? "var(--m3-tertiary)"
              : "var(--m3-xray-paddle-stroke)"
          }
          strokeWidth={lbActive || isHover("LB") ? 2 : 1.25}
          strokeDasharray={lbActive ? undefined : "4 2.5"}
          filter={lbActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={129}
          y={241}
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={lbActive ? "#FFFFFF" : "var(--m3-tertiary)"}
        >
          P3·LB
        </text>
      </motion.g>

      {/* P1 Upper-Right Paddle (= RB) */}
      <motion.g
        className="cursor-pointer"
        animate={{
          scale: rbActive ? 1.07 : isHover("RB") ? 1.03 : 1,
          x: rbActive ? -2 : 0,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "430px 241px" }}
        onMouseEnter={() => onHoverKey("RB")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("RB")}
        role="button"
        tabIndex={0}
        aria-label="右上背键 P1（联动 RB）"
      >
        <path
          d="M 460 226 C 448 218, 416 224, 400 236 C 396 240, 398 252, 408 255 C 428 260, 456 252, 464 240 C 467 235, 465 229, 460 226 Z"
          fill={rbActive ? "url(#elite-paddle-active)" : "url(#elite-paddle-grad)"}
          stroke={
            rbActive || isHover("RB")
              ? "var(--m3-tertiary)"
              : "var(--m3-xray-paddle-stroke)"
          }
          strokeWidth={rbActive || isHover("RB") ? 2 : 1.25}
          strokeDasharray={rbActive ? undefined : "4 2.5"}
          filter={rbActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={431}
          y={241}
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={rbActive ? "#FFFFFF" : "var(--m3-tertiary)"}
        >
          P1·RB
        </text>
      </motion.g>

      {/* P4 Lower-Left Paddle (= LS) */}
      <motion.g
        className="cursor-pointer"
        animate={{
          scale: lsActive ? 1.07 : isHover("LS") ? 1.03 : 1,
          x: lsActive ? 2.5 : 0,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "145px 298px" }}
        onMouseEnter={() => onHoverKey("LS")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("LS")}
        role="button"
        tabIndex={0}
        aria-label="左下背键 P4（联动 LS）"
      >
        <path
          d="M 108 274 C 122 266, 158 272, 178 286 C 184 291, 181 308, 168 316 C 146 328, 114 322, 102 304 C 97 296, 99 280, 108 274 Z"
          fill={lsActive ? "url(#elite-paddle-active)" : "url(#elite-paddle-grad)"}
          stroke={
            lsActive || isHover("LS")
              ? "var(--m3-tertiary)"
              : "var(--m3-xray-paddle-stroke)"
          }
          strokeWidth={lsActive || isHover("LS") ? 2.1 : 1.3}
          strokeDasharray={lsActive ? undefined : "4 2.5"}
          filter={lsActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={142}
          y={299}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={lsActive ? "#FFFFFF" : "var(--m3-tertiary)"}
        >
          P4·LS
        </text>
      </motion.g>

      {/* P2 Lower-Right Paddle (= RS) */}
      <motion.g
        className="cursor-pointer"
        animate={{
          scale: rsActive ? 1.07 : isHover("RS") ? 1.03 : 1,
          x: rsActive ? -2.5 : 0,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "415px 298px" }}
        onMouseEnter={() => onHoverKey("RS")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("RS")}
        role="button"
        tabIndex={0}
        aria-label="右下背键 P2（联动 RS）"
      >
        <path
          d="M 452 274 C 438 266, 402 272, 382 286 C 376 291, 379 308, 392 316 C 414 328, 446 322, 458 304 C 463 296, 461 280, 452 274 Z"
          fill={rsActive ? "url(#elite-paddle-active)" : "url(#elite-paddle-grad)"}
          stroke={
            rsActive || isHover("RS")
              ? "var(--m3-tertiary)"
              : "var(--m3-xray-paddle-stroke)"
          }
          strokeWidth={rsActive || isHover("RS") ? 2.1 : 1.3}
          strokeDasharray={rsActive ? undefined : "4 2.5"}
          filter={rsActive ? "url(#elite-soft-glow)" : undefined}
        />
        <text
          x={418}
          y={299}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
          fill={rsActive ? "#FFFFFF" : "var(--m3-tertiary)"}
        >
          P2·RS
        </text>
      </motion.g>

      {/* ====================================================================
          LAYER 5: Center Xbox Nexus + Elite Series 2 3-LED Profile Indicator
         ==================================================================== */}
      <g pointerEvents="none">
        <circle
          cx={280}
          cy={124}
          r={18}
          fill="var(--m3-xray-cap-fill)"
          stroke={
            controllerConnected ? "var(--m3-ok-dot)" : "var(--m3-xray-stroke)"
          }
          strokeWidth={controllerConnected ? 1.8 : 1.3}
          opacity={controllerConnected ? 1 : 0.72}
        />
        {/* Stylised Xbox Nexus X arcs */}
        <path
          d="M 271 115 C 277 120, 283 128, 289 133 M 289 115 C 283 120, 277 128, 271 133"
          fill="none"
          stroke={
            controllerConnected ? "var(--m3-ok-text)" : "var(--m3-text-subtle)"
          }
          strokeWidth={2}
          strokeLinecap="round"
        />
        {/* Signature Elite Series 2 3-LED profile indicator dots */}
        <circle
          cx={269}
          cy={163}
          r={2.2}
          fill={controllerConnected ? "var(--m3-primary)" : "var(--m3-xray-stroke)"}
        />
        <circle cx={280} cy={163} r={2.2} fill="var(--m3-xray-stroke-soft)" />
        <circle cx={291} cy={163} r={2.2} fill="var(--m3-xray-stroke-soft)" />
        <rect
          x={270}
          y={173}
          width={20}
          height={4.5}
          rx={2.25}
          fill="var(--m3-xray-stroke-soft)"
        />
        <text
          x={280}
          y={224}
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="1.4"
          fontFamily="var(--font-mono)"
          fill="var(--m3-text-subtle)"
          opacity={0.78}
        >
          ELITE 2 · X-RAY
        </text>
      </g>

      {/* ====================================================================
          LAYER 6: VIEW & MENU Buttons
         ==================================================================== */}
      {/* VIEW */}
      <motion.g
        className="cursor-pointer"
        animate={{
          y: viewActive ? 2 : 0,
          scale: viewActive ? 0.9 : isHover("VIEW") ? 1.08 : 1,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "234px 158px" }}
        onMouseEnter={() => onHoverKey("VIEW")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("VIEW")}
        role="button"
        tabIndex={0}
        aria-label="编辑 VIEW 视图键"
      >
        <circle
          cx={234}
          cy={158}
          r={12.5}
          fill={viewActive ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            viewActive || isHover("VIEW")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={viewActive || isHover("VIEW") ? 2 : 1.3}
          filter={viewActive ? "url(#elite-soft-glow)" : undefined}
        />
        <rect
          x={228.5}
          y={153.5}
          width={6.5}
          height={5.5}
          rx={1}
          fill="none"
          stroke={viewActive ? "#FFFFFF" : "var(--m3-text-muted)"}
          strokeWidth={1.2}
        />
        <rect
          x={232.5}
          y={157}
          width={6.5}
          height={5.5}
          rx={1}
          fill={viewActive ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={viewActive ? "#FFFFFF" : "var(--m3-text-muted)"}
          strokeWidth={1.2}
        />
      </motion.g>

      {/* MENU */}
      <motion.g
        className="cursor-pointer"
        animate={{
          y: menuActive ? 2 : 0,
          scale: menuActive ? 0.9 : isHover("MENU") ? 1.08 : 1,
        }}
        transition={SPRING_SNAPPY}
        style={{ transformOrigin: "326px 158px" }}
        onMouseEnter={() => onHoverKey("MENU")}
        onMouseLeave={() => onHoverKey(null)}
        onClick={() => onSelectKey("MENU")}
        role="button"
        tabIndex={0}
        aria-label="编辑 MENU 菜单键"
      >
        <circle
          cx={326}
          cy={158}
          r={12.5}
          fill={menuActive ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            menuActive || isHover("MENU")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={menuActive || isHover("MENU") ? 2 : 1.3}
          filter={menuActive ? "url(#elite-soft-glow)" : undefined}
        />
        <path
          d="M 320.5 154.5 H 331.5 M 320.5 158 H 331.5 M 320.5 161.5 H 331.5"
          stroke={menuActive ? "#FFFFFF" : "var(--m3-text-muted)"}
          strokeWidth={1.45}
          strokeLinecap="round"
        />
      </motion.g>

      {/* ====================================================================
          LAYER 7: Dual 3D Parallax Thumbsticks (LS upper-left, RS lower-right)
         ==================================================================== */}
      <Thumbstick3D
        id="LS"
        cx={148}
        cy={158}
        rawX={rawLx}
        rawY={rawLy}
        deadzone={leftDeadzone}
        pressed={lsActive}
        hovered={isHover("LS")}
        onHover={onHoverKey}
        onSelect={onSelectKey}
      />

      <Thumbstick3D
        id="RS"
        cx={346}
        cy={232}
        rawX={rawRx}
        rawY={rawRy}
        deadzone={rightDeadzone}
        pressed={rsActive}
        hovered={isHover("RS")}
        onHover={onHoverKey}
        onSelect={onSelectKey}
      />

      {/* ====================================================================
          LAYER 8: Elite Series 2 Faceted Octagonal D-Pad
         ==================================================================== */}
      <g>
        {/* Outer octagonal metallic dish */}
        <polygon
          points="204,202 226,211 235,233 226,255 204,264 182,255 173,233 182,211"
          fill="var(--m3-xray-well-fill)"
          stroke={
            anyDpad ||
            isHover("DPAD_UP") ||
            isHover("DPAD_DOWN") ||
            isHover("DPAD_LEFT") ||
            isHover("DPAD_RIGHT")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={anyDpad ? 1.9 : 1.35}
        />
        {/* Facet diagonal lines */}
        <line
          x1={182}
          y1={211}
          x2={226}
          y2={255}
          stroke="var(--m3-xray-stroke-soft)"
          strokeWidth={0.9}
          pointerEvents="none"
        />
        <line
          x1={226}
          y1={211}
          x2={182}
          y2={255}
          stroke="var(--m3-xray-stroke-soft)"
          strokeWidth={0.9}
          pointerEvents="none"
        />

        {/* DPAD_UP */}
        <motion.path
          d="M 196 205 L 212 205 L 210 225 L 198 225 Z"
          className="cursor-pointer"
          animate={{ y: dpadUp ? 1.6 : 0 }}
          transition={SPRING_SNAPPY}
          fill={dpadUp ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            dpadUp || isHover("DPAD_UP")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={dpadUp || isHover("DPAD_UP") ? 1.8 : 1.1}
          onMouseEnter={() => onHoverKey("DPAD_UP")}
          onMouseLeave={() => onHoverKey(null)}
          onClick={() => onSelectKey("DPAD_UP")}
        />
        {/* DPAD_DOWN */}
        <motion.path
          d="M 198 241 L 210 241 L 212 261 L 196 261 Z"
          className="cursor-pointer"
          animate={{ y: dpadDown ? -1.4 : 0 }}
          transition={SPRING_SNAPPY}
          fill={dpadDown ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            dpadDown || isHover("DPAD_DOWN")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={dpadDown || isHover("DPAD_DOWN") ? 1.8 : 1.1}
          onMouseEnter={() => onHoverKey("DPAD_DOWN")}
          onMouseLeave={() => onHoverKey(null)}
          onClick={() => onSelectKey("DPAD_DOWN")}
        />
        {/* DPAD_LEFT */}
        <motion.path
          d="M 176 225 L 196 227 L 196 239 L 176 241 Z"
          className="cursor-pointer"
          animate={{ x: dpadLeft ? 1.6 : 0 }}
          transition={SPRING_SNAPPY}
          fill={dpadLeft ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            dpadLeft || isHover("DPAD_LEFT")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={dpadLeft || isHover("DPAD_LEFT") ? 1.8 : 1.1}
          onMouseEnter={() => onHoverKey("DPAD_LEFT")}
          onMouseLeave={() => onHoverKey(null)}
          onClick={() => onSelectKey("DPAD_LEFT")}
        />
        {/* DPAD_RIGHT */}
        <motion.path
          d="M 212 227 L 232 225 L 232 241 L 212 239 Z"
          className="cursor-pointer"
          animate={{ x: dpadRight ? -1.6 : 0 }}
          transition={SPRING_SNAPPY}
          fill={dpadRight ? "var(--m3-primary)" : "var(--m3-xray-cap-fill)"}
          stroke={
            dpadRight || isHover("DPAD_RIGHT")
              ? "var(--m3-primary)"
              : "var(--m3-xray-stroke)"
          }
          strokeWidth={dpadRight || isHover("DPAD_RIGHT") ? 1.8 : 1.1}
          onMouseEnter={() => onHoverKey("DPAD_RIGHT")}
          onMouseLeave={() => onHoverKey(null)}
          onClick={() => onSelectKey("DPAD_RIGHT")}
        />
        {/* Center pivot dimple */}
        <circle
          cx={204}
          cy={233}
          r={5.5}
          fill="var(--m3-xray-depth-fill)"
          stroke="var(--m3-xray-stroke-soft)"
          strokeWidth={1}
          pointerEvents="none"
        />
      </g>

      {/* ====================================================================
          LAYER 9: ABXY Face Buttons
         ==================================================================== */}
      {FACE_BUTTONS.map((btn) => {
        const isPressed = pressed.has(btn.key);
        const hovered = isHover(btn.key);
        return (
          <motion.g
            key={btn.key}
            className="cursor-pointer"
            animate={{
              y: isPressed ? 2.2 : 0,
              scale: isPressed ? 0.9 : hovered ? 1.07 : 1,
            }}
            transition={SPRING_SNAPPY}
            style={{ transformOrigin: `${btn.cx}px ${btn.cy}px` }}
            onMouseEnter={() => onHoverKey(btn.key)}
            onMouseLeave={() => onHoverKey(null)}
            onClick={() => onSelectKey(btn.key)}
            role="button"
            tabIndex={0}
            aria-label={`编辑 ${btn.key} 键`}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectKey(btn.key);
              }
            }}
          >
            {/* Outer glow halo on press */}
            {isPressed && (
              <circle
                cx={btn.cx}
                cy={btn.cy}
                r={19}
                fill={btn.accentGlow}
                pointerEvents="none"
              />
            )}
            <circle
              cx={btn.cx}
              cy={btn.cy}
              r={14.5}
              fill={isPressed ? btn.accent : "var(--m3-xray-cap-fill)"}
              stroke={
                isPressed || hovered ? btn.accent : "var(--m3-xray-stroke)"
              }
              strokeWidth={isPressed || hovered ? 2.2 : 1.4}
            />
            <text
              x={btn.cx}
              y={btn.cy + 4}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="800"
              fontFamily="var(--font-mono)"
              fill={isPressed ? "#FFFFFF" : btn.accent}
            >
              {btn.key}
            </text>
          </motion.g>
        );
      })}

      {/* ====================================================================
          LAYER 10: Leader-Line Measurement Anchor Nodes (`data-ctrl-anchor`)
         ==================================================================== */}
      <g pointerEvents="none">
        {(
          [
            { key: "LT", x: 114, y: 50, active: ltActive },
            { key: "LB", x: 96, y: 102, active: lbActive },
            { key: "LS", x: 114, y: 158, active: lsActive || Math.hypot(rawLx, rawLy) > leftDeadzone },
            { key: "DPAD", x: 173, y: 233, active: anyDpad },
            { key: "VIEW", x: 234, y: 143, active: viewActive },
            { key: "MENU", x: 326, y: 143, active: menuActive },
            { key: "RT", x: 446, y: 50, active: rtActive },
            { key: "RB", x: 464, y: 102, active: rbActive },
            { key: "ABXY", x: 458, y: 158, active: pressed.has("Y") || pressed.has("B") || pressed.has("X") || pressed.has("A") },
            { key: "RS", x: 382, y: 232, active: rsActive || Math.hypot(rawRx, rawRy) > rightDeadzone },
          ] as const
        ).map((node) => (
          <circle
            key={node.key}
            data-ctrl-anchor={node.key}
            cx={node.x}
            cy={node.y}
            r={node.active ? 3.8 : 2.6}
            fill={node.active ? "var(--m3-primary)" : "var(--m3-xray-stroke)"}
            opacity={node.active ? 1 : 0.72}
          />
        ))}
      </g>
    </svg>
  );
});
