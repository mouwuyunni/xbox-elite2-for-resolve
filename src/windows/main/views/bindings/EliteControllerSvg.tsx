import { memo } from "react";
import { clampSignedUnit, clampUnit } from "./controllerDiagramUtils";
import {
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  type ControllerSide,
} from "./controllerStageConfig";

export interface EliteControllerSvgProps {
  side: ControllerSide;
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
  selectedKey: string | null;
  hoveredKey: string | null;
  controllerConnected: boolean;
}

const PRIMARY = "var(--m3-primary)";
const TERTIARY = "var(--m3-tertiary)";
const STICK_MAX_OFFSET = 17;

/**
 * Canonical 800x550 silhouette (16:11) matching the ergonomic Xbox Elite Series 2 Core proportions.
 * Center X = 400; width ~574px (113..687), height ~382px (90..472).
 */
const FRONT_SHELL_PATH = `
  M 314 96 H 486
  C 526 88 588 98 622 138
  C 640 160 650 186 662 222
  C 683 288 696 364 684 416
  C 676 452 648 474 614 472
  C 582 470 546 408 504 374
  Q 492 365 466 365 H 334 Q 308 365 296 374
  C 254 408 218 470 186 472
  C 152 474 124 452 116 416
  C 104 364 117 288 138 222
  C 150 186 160 160 178 138
  C 212 98 274 88 314 96 Z
`;

const FRONT_GRIP_LEFT_PATH = `
  M 176 138
  C 156 170 140 212 146 232
  C 152 248 168 262 188 282
  L 268 346
  Q 286 359 294 375
  L 196 482 H 92 V 130 Z
`;

const BACK_GRIP_LEFT_PATH = `
  M 192 148
  C 188 182 204 226 226 260
  L 278 344
  Q 290 362 296 378
  L 194 484 H 92 V 136 Z
`;

const FACE_BUTTONS = [
  { key: "Y", cx: 552, cy: 159 },
  { key: "B", cx: 591, cy: 198 },
  { key: "A", cx: 552, cy: 237 },
  { key: "X", cx: 513, cy: 198 },
] as const;

const DPAD_DIRECTIONS = [
  { key: "DPAD_UP", angle: 0 },
  { key: "DPAD_RIGHT", angle: 90 },
  { key: "DPAD_DOWN", angle: 180 },
  { key: "DPAD_LEFT", angle: 270 },
] as const;

function FrontView(props: Omit<EliteControllerSvgProps, "side">) {
  const {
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
    selectedKey,
    hoveredKey,
    controllerConnected,
  } = props;

  const lx = clampSignedUnit(rawLx);
  const ly = clampSignedUnit(rawLy);
  const rx = clampSignedUnit(rawRx);
  const ry = clampSignedUnit(rawRy);
  const lt = clampUnit(rawLt);
  const rt = clampUnit(rawRt);

  const renderStick = (
    id: "LS" | "RS",
    cx: number,
    cy: number,
    sx: number,
    sy: number,
    dz: number
  ) => {
    const down = pressed.has(id);
    const active = down || selectedKey === id || hoveredKey === id || Math.hypot(sx, sy) > dz;
    const dx = sx * STICK_MAX_OFFSET;
    const dy = -sy * STICK_MAX_OFFSET;
    const dzRadius = Math.max(5, Math.min(0.45, dz) * 41);

    return (
      <g transform={`translate(${cx} ${cy})`}>
        {/* Metallic recessed base ring */}
        <circle
          r="41"
          fill="url(#elite-front-well)"
          stroke={active ? PRIMARY : "var(--elite-metal-dark)"}
          strokeOpacity={active ? 0.85 : 0.45}
          strokeWidth={active ? 2 : 1.4}
        />
        <circle r="35" fill="var(--elite-well-bg)" stroke="var(--elite-metal-mid)" strokeWidth="1" />
        {/* Subtle deadzone guide */}
        <circle
          r={dzRadius}
          fill="none"
          stroke={active ? PRIMARY : "var(--elite-metal-dark)"}
          strokeOpacity={active ? 0.5 : 0.3}
          strokeDasharray="2.5 2.5"
          strokeWidth="1"
        />
        {/* Stem shadow */}
        <line
          x1="0"
          y1="0"
          x2={dx}
          y2={dy}
          stroke="var(--elite-stick-bottom)"
          strokeOpacity="0.45"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {/* Thumbstick cap */}
        <g transform={`translate(${dx} ${dy}) scale(${down ? 0.92 : 1})`}>
          <circle
            r="28"
            fill="url(#elite-front-stick)"
            stroke={down ? PRIMARY : active ? PRIMARY : "rgba(255,255,255,0.22)"}
            strokeWidth={down ? 2.4 : active ? 1.8 : 1}
          />
          {/* Knurled rim ring */}
          <circle
            r="24.5"
            fill="none"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="2.2"
            strokeDasharray="1.2 2.4"
          />
          {/* Concave inner dish */}
          <circle
            r="20"
            fill={down ? PRIMARY : "var(--elite-stick-bottom)"}
            fillOpacity={down ? 0.88 : 0.9}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
          />
          <text
            y="4"
            textAnchor="middle"
            fill="rgba(255,255,255,0.72)"
            fontFamily="var(--font-mono)"
            fontWeight="700"
            fontSize="10.5"
          >
            {id}
          </text>
        </g>
      </g>
    );
  };

  const renderShoulder = (right: boolean) => {
    const trigKey = right ? "RT" : "LT";
    const bumpKey = right ? "RB" : "LB";
    const v = right ? rt : lt;
    const trigActive = pressed.has(trigKey) || v >= triggerDeadzone;
    const bumpDown = pressed.has(bumpKey);

    const triggerPath = "M 218 98 Q 226 70 254 66 Q 280 62 296 76 L 310 95 L 306 108 Z";
    const bumperPath = "M 176 138 Q 186 112 218 98 C 248 86 286 80 306 90 L 318 99 V 111 C 288 103 214 110 176 138 Z";

    return (
      <g transform={right ? `translate(${STAGE_VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined}>
        {/* Trigger peeking above shoulder */}
        <g transform={`translate(0 ${v * 7})`}>
          <path
            d={triggerPath}
            fill="url(#elite-front-shell)"
            stroke={trigActive ? PRIMARY : "var(--elite-shell-stroke)"}
            strokeWidth={trigActive ? 2 : 1.3}
          />
          {v > 0.02 && (
            <path
              d={triggerPath}
              fill={PRIMARY}
              fillOpacity={0.22 + v * 0.45}
            />
          )}
        </g>

        {/* Shoulder Bumper */}
        <g transform={`translate(0 ${bumpDown ? 3 : 0})`}>
          <path
            d={bumperPath}
            fill={bumpDown ? PRIMARY : "url(#elite-front-shell)"}
            stroke={bumpDown ? PRIMARY : "var(--elite-shell-stroke)"}
            strokeWidth={bumpDown ? 2 : 1.35}
          />
          <path
            d="M 192 121 Q 226 98 282 91"
            fill="none"
            stroke={bumpDown ? "rgba(255,255,255,0.55)" : "var(--elite-shell-seam)"}
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </g>
      </g>
    );
  };

  return (
    <g>
      <defs>
        <filter id="elite-front-drop" x="-12%" y="-12%" width="124%" height="130%">
          <feDropShadow dx="0" dy="14" stdDeviation="16" floodColor="var(--elite-shadow)" />
        </filter>
        <linearGradient id="elite-front-shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--elite-shell-top)" />
          <stop offset="100%" stopColor="var(--elite-shell-bottom)" />
        </linearGradient>
        <linearGradient id="elite-front-grip" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="var(--elite-grip-top)" />
          <stop offset="100%" stopColor="var(--elite-grip-bottom)" />
        </linearGradient>
        <linearGradient id="elite-front-metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--elite-metal-light)" />
          <stop offset="52%" stopColor="var(--elite-metal-mid)" />
          <stop offset="100%" stopColor="var(--elite-metal-dark)" />
        </linearGradient>
        <radialGradient id="elite-front-well" cx="45%" cy="35%" r="65%">
          <stop offset="0%" stopColor="var(--elite-metal-light)" />
          <stop offset="100%" stopColor="var(--elite-metal-mid)" />
        </radialGradient>
        <radialGradient id="elite-front-stick" cx="38%" cy="30%" r="70%">
          <stop offset="0%" stopColor="var(--elite-stick-top)" />
          <stop offset="100%" stopColor="var(--elite-stick-bottom)" />
        </radialGradient>
        <clipPath id="elite-front-shell-clip">
          <path d={FRONT_SHELL_PATH} />
        </clipPath>
      </defs>

      {/* Triggers & Bumpers behind top shell */}
      {renderShoulder(false)}
      {renderShoulder(true)}

      {/* Main White Core Chassis */}
      <g filter="url(#elite-front-drop)">
        <path d={FRONT_SHELL_PATH} fill="url(#elite-front-shell)" />
      </g>

      <g clipPath="url(#elite-front-shell-clip)">
        {/* Top guide bezel recess */}
        <path
          d="M 284 96 H 516 L 464 156 Q 454 166 438 166 H 362 Q 346 166 336 156 Z"
          fill="var(--elite-shell-bottom)"
          fillOpacity="0.45"
          stroke="var(--elite-shell-seam)"
          strokeWidth="1.1"
        />

        {/* Curved rubberized dark grips (left & right mirrored) */}
        {[false, true].map((right) => (
          <g
            key={String(right)}
            transform={right ? `translate(${STAGE_VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined}
          >
            <path d={FRONT_GRIP_LEFT_PATH} fill="url(#elite-front-grip)" />
            {/* Soft ergonomic specular crease */}
            <path
              d="M 148 238 C 166 258 214 300 264 342 Q 282 356 286 372"
              fill="none"
              stroke="var(--elite-grip-highlight)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path
              d="M 132 410 C 126 364 136 298 156 250"
              fill="none"
              stroke="var(--elite-grip-highlight)"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </g>
        ))}

        {/* Bottom port trim */}
        <path
          d="M 296 365 Q 308 359 334 359 H 466 Q 492 359 504 365"
          fill="none"
          stroke="var(--elite-shell-seam)"
          strokeWidth="1.2"
        />
      </g>

      {/* Outer crisp tonal contour */}
      <path
        d={FRONT_SHELL_PATH}
        fill="none"
        stroke="var(--elite-shell-stroke)"
        strokeWidth="1.6"
      />

      {/* Xbox Nexus Guide Button */}
      <g transform="translate(400 132)">
        <circle
          r="23"
          fill="var(--elite-shell-top)"
          stroke={controllerConnected ? PRIMARY : "var(--elite-shell-stroke)"}
          strokeOpacity={controllerConnected ? 0.65 : 0.9}
          strokeWidth="1.6"
        />
        <circle r="19.5" fill="var(--elite-grip-bottom)" />
        <path
          fill={controllerConnected ? "#FFFFFF" : "rgba(255,255,255,0.78)"}
          d="M-13 -12 Q-10 -15 -6 -14 Q-2 -14 0 -11 Q2 -14 6 -14 Q10 -15 13 -12 Q9 -14 3 -6 C10 2 14 10 11 14 Q10 9 0 0 Q-10 9 -11 14 C-14 10 -10 2 -3 -6 Q-9 -14 -13 -12 Z"
        />
      </g>

      {/* Center Status Dot, Profile Button & 3 Profile LEDs */}
      <circle cx="400" cy="198" r="2.2" fill="var(--elite-metal-dark)" />
      <rect
        x="386"
        y="218"
        width="28"
        height="11"
        rx="5.5"
        fill="var(--elite-cap-bg)"
        stroke="var(--elite-shell-stroke)"
        strokeWidth="1.1"
      />
      {[264, 275, 286].map((y, i) => (
        <rect
          key={y}
          x="393"
          y={y}
          width="14"
          height="4"
          rx="2"
          fill={controllerConnected && i === 0 ? PRIMARY : "var(--elite-metal-dark)"}
          fillOpacity={controllerConnected && i === 0 ? 0.95 : 0.45}
        />
      ))}

      {/* View & Menu buttons */}
      {[
        { key: "VIEW", cx: 352 },
        { key: "MENU", cx: 448 },
      ].map(({ key, cx }) => {
        const down = pressed.has(key);
        return (
          <g key={key} transform={`translate(${cx} 200) scale(${down ? 0.92 : 1})`}>
            <circle
              r="14.5"
              fill={down ? PRIMARY : "var(--elite-cap-bg)"}
              stroke={down ? PRIMARY : "var(--elite-shell-stroke)"}
              strokeWidth="1.4"
            />
            <path
              d={
                key === "VIEW"
                  ? "M-4 1.5H-6.5V-5.5H1.5V-3 M-1.5 -1.5H6.5V5.5H-1.5Z"
                  : "M-5.5 -4H5.5 M-5.5 0H5.5 M-5.5 4H5.5"
              }
              fill="none"
              stroke={down ? "#FFFFFF" : "var(--elite-cap-text)"}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* 9-Faceted Brushed Metal D-Pad */}
      <g transform="translate(318 294)">
        <circle
          r="46"
          fill="url(#elite-front-metal)"
          stroke="var(--elite-metal-dark)"
          strokeOpacity="0.6"
          strokeWidth="1.4"
        />
        <circle r="41" fill="var(--elite-metal-mid)" fillOpacity="0.45" />
        {/* Metallic faceted cross arms + center dish */}
        {DPAD_DIRECTIONS.map(({ key, angle }) => {
          const down = pressed.has(key);
          return (
            <path
              key={key}
              transform={`rotate(${angle})`}
              d="M -15 -39 A 41 41 0 0 1 15 -39 L 13 -13 H -13 Z"
              fill={down ? PRIMARY : "var(--elite-metal-light)"}
              fillOpacity={down ? 0.85 : 0.85}
              stroke="var(--elite-metal-dark)"
              strokeOpacity="0.42"
              strokeWidth="1"
            />
          );
        })}
        <rect
          x="-13"
          y="-13"
          width="26"
          height="26"
          rx="3"
          fill="var(--elite-metal-mid)"
          stroke="var(--elite-metal-dark)"
          strokeOpacity="0.38"
          strokeWidth="1"
        />
      </g>

      {/* Left & Right Thumbsticks */}
      {renderStick("LS", 248, 198, lx, ly, leftDeadzone)}
      {renderStick("RS", 482, 294, rx, ry, rightDeadzone)}

      {/* Clear Glossy ABXY Buttons */}
      {FACE_BUTTONS.map(({ key, cx, cy }) => {
        const down = pressed.has(key);
        return (
          <g key={key} transform={`translate(${cx} ${cy}) scale(${down ? 0.91 : 1})`}>
            <circle
              r="19"
              fill={down ? PRIMARY : "var(--elite-cap-bg)"}
              stroke={down ? PRIMARY : "var(--elite-metal-dark)"}
              strokeOpacity={down ? 1 : 0.55}
              strokeWidth="1.5"
            />
            <circle
              r="15.5"
              fill="none"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1"
            />
            <text
              y="6"
              textAnchor="middle"
              fontSize="16"
              fontWeight="700"
              fill={down ? "#FFFFFF" : "var(--elite-cap-text)"}
            >
              {key}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function BackView(props: Omit<EliteControllerSvgProps, "side">) {
  const { rawLt, rawRt, triggerDeadzone, pressed, selectedKey, hoveredKey } = props;
  const lt = clampUnit(rawLt);
  const rt = clampUnit(rawRt);

  // Rear view mirrors left/right: left side = RT/RB/P1/P2, right side = LT/LB/P3/P4
  const renderRearShoulder = (isRightSideOfBack: boolean) => {
    const trigKey = isRightSideOfBack ? "LT" : "RT";
    const bumpKey = isRightSideOfBack ? "LB" : "RB";
    const v = isRightSideOfBack ? lt : rt;
    const trigActive = pressed.has(trigKey) || v >= triggerDeadzone;
    const bumpDown = pressed.has(bumpKey);

    const triggerPath = "M 218 112 Q 224 68 256 64 Q 286 64 298 88 L 306 114 Z";
    const bumperPath = "M 182 146 Q 196 118 228 106 C 254 98 286 96 306 106 L 314 122 C 276 116 218 124 182 146 Z";

    return (
      <g
        transform={
          isRightSideOfBack ? `translate(${STAGE_VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined
        }
      >
        <g transform={`translate(0 ${v * 6})`}>
          <path
            d={triggerPath}
            fill="url(#elite-back-shell)"
            stroke={trigActive ? PRIMARY : "var(--elite-shell-stroke)"}
            strokeWidth={trigActive ? 2 : 1.35}
          />
          {v > 0.02 && (
            <path d={triggerPath} fill={PRIMARY} fillOpacity={0.22 + v * 0.45} />
          )}
        </g>
        <g transform={`translate(0 ${bumpDown ? 3 : 0})`}>
          <path
            d={bumperPath}
            fill={bumpDown ? PRIMARY : "url(#elite-back-shell)"}
            stroke={bumpDown ? PRIMARY : "var(--elite-shell-stroke)"}
            strokeWidth={bumpDown ? 2 : 1.3}
          />
        </g>
      </g>
    );
  };

  const renderPaddle = (
    paddleCode: "P1" | "P2" | "P3" | "P4",
    linkedKey: string,
    rightSideOfBack: boolean,
    upper: boolean
  ) => {
    const down = pressed.has(linkedKey);
    const active = down || selectedKey === linkedKey || hoveredKey === linkedKey;

    // Drawn in left-of-back space (P1/P2), mirrored horizontally around X=400 for right-of-back (P3/P4)
    const upperPath =
      "M 342 268 H 276 Q 262 268 260 280 Q 260 292 276 292 H 342 Q 348 292 348 280 Q 348 268 342 268 Z";
    const lowerPath =
      "M 342 308 H 286 Q 272 308 262 320 L 240 356 Q 234 368 246 374 Q 258 378 268 366 L 288 334 Q 294 326 308 326 H 342 Q 348 326 348 317 Q 348 308 342 308 Z";

    const labelX = rightSideOfBack ? (upper ? 444 : 444) : (upper ? 356 : 356);
    const labelY = upper ? 284 : 321;

    return (
      <g key={paddleCode}>
        <g
          transform={
            rightSideOfBack ? `translate(${STAGE_VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined
          }
        >
          <path
            d={upper ? upperPath : lowerPath}
            fill={down ? TERTIARY : "url(#elite-back-paddle)"}
            stroke={active ? TERTIARY : "var(--elite-metal-dark)"}
            strokeWidth={active ? 2.2 : 1.4}
          />
          {/* Subtle brushed metal bevel */}
          {!down && (
            <path
              d={upper ? "M 272 275 H 338" : "M 284 315 H 338"}
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          )}
        </g>
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          fontFamily="var(--font-mono)"
          fontWeight="700"
          fontSize="10.5"
          fill={active ? TERTIARY : "var(--m3-text-subtle)"}
        >
          {paddleCode}
        </text>
      </g>
    );
  };

  return (
    <g>
      <defs>
        <filter id="elite-back-drop" x="-12%" y="-12%" width="124%" height="130%">
          <feDropShadow dx="0" dy="14" stdDeviation="16" floodColor="var(--elite-shadow)" />
        </filter>
        <linearGradient id="elite-back-shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--elite-shell-top)" />
          <stop offset="100%" stopColor="var(--elite-shell-bottom)" />
        </linearGradient>
        <linearGradient id="elite-back-grip" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="var(--elite-grip-top)" />
          <stop offset="100%" stopColor="var(--elite-grip-bottom)" />
        </linearGradient>
        <linearGradient id="elite-back-paddle" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--elite-metal-light)" />
          <stop offset="55%" stopColor="var(--elite-metal-mid)" />
          <stop offset="100%" stopColor="var(--elite-metal-dark)" />
        </linearGradient>
        <clipPath id="elite-back-shell-clip">
          <path d={FRONT_SHELL_PATH} />
        </clipPath>
      </defs>

      {/* Rear Triggers & Bumpers */}
      {renderRearShoulder(false)}
      {renderRearShoulder(true)}

      {/* Main Rear Shell */}
      <g filter="url(#elite-back-drop)">
        <path d={FRONT_SHELL_PATH} fill="url(#elite-back-shell)" />
      </g>

      <g clipPath="url(#elite-back-shell-clip)">
        {/* Rear rubber grips wrapping sides */}
        {[false, true].map((right) => (
          <g
            key={String(right)}
            transform={right ? `translate(${STAGE_VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined}
          >
            <path d={BACK_GRIP_LEFT_PATH} fill="url(#elite-back-grip)" />
            <path
              d="M 196 164 C 194 198 212 240 238 278 L 284 352"
              fill="none"
              stroke="var(--elite-grip-highlight)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        ))}

        {/* Subtle recessed backplate */}
        <rect
          x="306"
          y="160"
          width="188"
          height="198"
          rx="22"
          fill="var(--elite-shell-bottom)"
          fillOpacity="0.4"
          stroke="var(--elite-shell-seam)"
          strokeOpacity="0.65"
          strokeWidth="1.1"
        />
      </g>

      {/* Outer crisp tonal contour */}
      <path
        d={FRONT_SHELL_PATH}
        fill="none"
        stroke="var(--elite-shell-stroke)"
        strokeWidth="1.6"
      />

      {/* Top subtle XBOX wordmark */}
      <text
        x="400"
        y="126"
        textAnchor="middle"
        fontFamily="var(--font-sans)"
        fontWeight="700"
        fontSize="11"
        letterSpacing="3"
        fill="var(--elite-metal-dark)"
        opacity="0.65"
      >
        XBOX
      </text>

      {/* Dual 3-step Hair-Trigger Lock Sliders */}
      {[286, 514].map((x) => (
        <g key={x} transform={`translate(${x} 222)`}>
          <rect
            x="-7"
            y="-16"
            width="14"
            height="32"
            rx="7"
            fill="var(--elite-well-bg)"
            stroke="var(--elite-shell-seam)"
            strokeWidth="1.1"
          />
          <circle cy="-7" r="4.5" fill="var(--elite-grip-bottom)" />
        </g>
      ))}

      {/* 4 Magnetic Charging Contacts & Center Serial Slot */}
      {[376, 392, 408, 424].map((x) => (
        <circle
          key={x}
          cx={x}
          cy="242"
          r="3.2"
          fill="var(--elite-metal-dark)"
          opacity="0.6"
        />
      ))}
      <rect
        x="386"
        y="302"
        width="28"
        height="5"
        rx="2.5"
        fill="var(--elite-metal-dark)"
        opacity="0.45"
      />

      {/* 4 Brushed Metal Paddles: P1 (RB), P2 (RS) on left; P3 (LB), P4 (LS) on right */}
      {renderPaddle("P1", "RB", false, true)}
      {renderPaddle("P2", "RS", false, false)}
      {renderPaddle("P3", "LB", true, true)}
      {renderPaddle("P4", "LS", true, false)}
    </g>
  );
}

export const EliteControllerSvg = memo(function EliteControllerSvg(
  props: EliteControllerSvgProps
) {
  const { side, ...rest } = props;
  return (
    <svg
      viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
      className="pointer-events-none h-full w-full select-none"
      aria-hidden="true"
    >
      {side === "front" ? <FrontView {...rest} /> : <BackView {...rest} />}
    </svg>
  );
});
