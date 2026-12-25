import { memo, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../../../../styles";
import { clampSignedUnit, clampUnit } from "./controllerDiagramUtils";
import {
  BACK_HOTSPOTS,
  CONTROLLER_RENDER_ASSETS,
  FRONT_HOTSPOTS,
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  type ControllerSide,
  type StageHotspot,
} from "./controllerStageConfig";
import { EliteControllerSvg } from "./EliteControllerSvg";

export interface EliteControllerStageProps {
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
  hoveredKey: string | null;
  controllerConnected: boolean;
  onHoverKey: (key: string | null) => void;
  onSelectKey: (key: string) => void;
  onFlipComplete?: () => void;
}

const PRIMARY = "var(--m3-primary)";
const TERTIARY = "var(--m3-tertiary)";
const STICK_RETICLE_MAX = 18;

/**
 * Canonical anchor points inside the 800x550 overlay used by whisper-thin hairline leaders.
 * Works identically for both the M3 vector backdrop and future Blender orthographic renders.
 */
const FRONT_LEADER_ANCHORS: ReadonlyArray<readonly [string, number, number]> = [
  ["LT", 262, 54],
  ["LB", 196, 96],
  ["LS", 188, 175],
  ["DPAD", 262, 281],
  ["VIEW", 353, 160],
  ["MENU", 447, 160],
  ["RT", 538, 54],
  ["RB", 604, 96],
  ["ABXY", 632, 177],
  ["RS", 528, 273],
];

const BACK_LEADER_ANCHORS: ReadonlyArray<readonly [string, number, number]> = [
  ["BACK_RB", 266, 68],
  ["BACK_RT", 194, 88],
  ["P1", 276, 278],
  ["P2", 276, 310],
  ["BACK_LB", 534, 68],
  ["BACK_LT", 606, 88],
  ["P3", 524, 278],
  ["P4", 524, 310],
];

export const EliteControllerStage = memo(function EliteControllerStage(
  props: EliteControllerStageProps
) {
  const {
    side,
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
    onFlipComplete,
  } = props;

  const [failedAssets, setFailedAssets] = useState<Record<string, boolean>>({});
  const candidateSrc = CONTROLLER_RENDER_ASSETS[side];
  const renderSrc = candidateSrc && !failedAssets[candidateSrc] ? candidateSrc : null;

  const hotspots = side === "front" ? FRONT_HOTSPOTS : BACK_HOTSPOTS;
  const leaderAnchors = side === "front" ? FRONT_LEADER_ANCHORS : BACK_LEADER_ANCHORS;

  const lx = clampSignedUnit(rawLx);
  const ly = clampSignedUnit(rawLy);
  const rx = clampSignedUnit(rawRx);
  const ry = clampSignedUnit(rawRy);
  const lt = clampUnit(rawLt);
  const rt = clampUnit(rawRt);

  const isSpotActive = (spot: StageHotspot): boolean => {
    if (pressed.has(spot.buttonKey)) return true;
    if (spot.buttonKey === "LT" && lt >= triggerDeadzone) return true;
    if (spot.buttonKey === "RT" && rt >= triggerDeadzone) return true;
    if (!spot.isPaddle && spot.buttonKey === "LS" && Math.hypot(lx, ly) > leftDeadzone) return true;
    if (!spot.isPaddle && spot.buttonKey === "RS" && Math.hypot(rx, ry) > rightDeadzone) return true;
    return false;
  };

  const handleKeyDown = (e: KeyboardEvent<SVGGElement>, key: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelectKey(key);
    }
  };

  return (
    <div className="relative mx-auto w-full max-w-[540px] aspect-[16/11] select-none">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={side}
          initial={{ opacity: 0, scale: 0.96, rotateY: side === "back" ? -12 : 12 }}
          animate={{ opacity: 1, scale: 1, rotateY: 0 }}
          exit={{ opacity: 0, scale: 0.96, rotateY: side === "back" ? 12 : -12 }}
          transition={SPRING_EXPRESSIVE}
          onAnimationComplete={onFlipComplete}
          className="relative h-full w-full"
        >
          {/* Layer 1: Decoupled Hardware Backdrop (Blender Studio Render OR Soft M3 Vector) */}
          {renderSrc ? (
            <img
              src={renderSrc}
              alt={side === "front" ? "Xbox 精英二代正面图" : "Xbox 精英二代背面背键图"}
              draggable={false}
              onError={() =>
                setFailedAssets((prev) => ({ ...prev, [renderSrc]: true }))
              }
              className="pointer-events-none h-full w-full object-contain drop-shadow-[0_18px_32px_var(--elite-shadow)]"
            />
          ) : (
            <EliteControllerSvg
              side={side}
              rawLx={rawLx}
              rawLy={rawLy}
              rawRx={rawRx}
              rawRy={rawRy}
              rawLt={rawLt}
              rawRt={rawRt}
              leftDeadzone={leftDeadzone}
              rightDeadzone={rightDeadzone}
              triggerDeadzone={triggerDeadzone}
              pressed={pressed}
              selectedKey={null}
              hoveredKey={hoveredKey}
              controllerConnected={controllerConnected}
            />
          )}

          {/* Layer 2: Standardized 800x550 Interactive Hotspot & Hairline Anchor Overlay */}
          <svg
            viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
            className="absolute inset-0 h-full w-full overflow-visible"
            role="group"
            aria-label={side === "front" ? "手柄正面交互热区" : "手柄背面背键交互热区"}
          >
            {/* Live analog stick reticles when backed by static Blender renders */}
            {renderSrc && side === "front" && (
              <g pointerEvents="none">
                {[
                  { cx: 234, cy: 175, x: lx, y: ly, dz: leftDeadzone },
                  { cx: 483, cy: 273, x: rx, y: ry, dz: rightDeadzone },
                ].map((stick, i) => {
                  const mag = Math.hypot(stick.x, stick.y);
                  if (mag <= 0.03) return null;
                  const active = mag > stick.dz;
                  const dx = stick.x * STICK_RETICLE_MAX;
                  const dy = -stick.y * STICK_RETICLE_MAX;
                  return (
                    <g key={i} transform={`translate(${stick.cx} ${stick.cy})`}>
                      <line
                        x1="0"
                        y1="0"
                        x2={dx}
                        y2={dy}
                        stroke={active ? PRIMARY : "rgba(255,255,255,0.65)"}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <circle
                        cx={dx}
                        cy={dy}
                        r={active ? 5.5 : 4}
                        fill={active ? PRIMARY : "#FFFFFF"}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Interactive Hotspots (clean & borderless until hovered or pressed) */}
            {hotspots.map((spot) => {
              const down = pressed.has(spot.buttonKey);
              const active = isSpotActive(spot);
              const hovered = hoveredKey === spot.buttonKey;
              const accent = spot.isPaddle ? TERTIARY : PRIMARY;
              const showRing = hovered || active;

              const transform = spot.rotate
                ? `translate(${spot.cx} ${spot.cy}) rotate(${spot.rotate})`
                : `translate(${spot.cx} ${spot.cy})`;

              return (
                <g
                  key={spot.id}
                  transform={transform}
                  role="button"
                  tabIndex={0}
                  aria-label={spot.ariaLabel}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => onHoverKey(spot.buttonKey)}
                  onMouseLeave={() => onHoverKey(null)}
                  onClick={() => onSelectKey(spot.buttonKey)}
                  onKeyDown={(e) => handleKeyDown(e, spot.buttonKey)}
                >
                  {/* Generous transparent hit target */}
                  {spot.shape === "circle" ? (
                    <circle r={spot.rx + 5} fill="transparent" />
                  ) : (
                    <rect
                      x={-(spot.rx + 2)}
                      y={-(spot.ry + 2)}
                      width={(spot.rx + 2) * 2}
                      height={(spot.ry + 2) * 2}
                      rx={spot.ry + 2}
                      fill="transparent"
                    />
                  )}

                  {/* Halo highlight on hover or physical press */}
                  {spot.shape === "circle" ? (
                    <motion.circle
                      r={spot.rx}
                      animate={{
                        scale: down ? 0.94 : hovered ? 1.05 : 1,
                        opacity: showRing ? 1 : 0,
                      }}
                      transition={SPRING_SNAPPY}
                      style={{ transformOrigin: "0px 0px" }}
                      fill={accent}
                      fillOpacity={down ? 0.28 : hovered ? 0.14 : 0}
                      stroke={accent}
                      strokeWidth={down ? 2.6 : 1.8}
                    />
                  ) : (
                    <motion.rect
                      x={-spot.rx}
                      y={-spot.ry}
                      width={spot.rx * 2}
                      height={spot.ry * 2}
                      rx={spot.ry}
                      animate={{
                        scale: down ? 0.95 : hovered ? 1.04 : 1,
                        opacity: showRing ? 1 : 0,
                      }}
                      transition={SPRING_SNAPPY}
                      style={{ transformOrigin: "0px 0px" }}
                      fill={accent}
                      fillOpacity={down ? 0.3 : hovered ? 0.15 : 0}
                      stroke={accent}
                      strokeWidth={down ? 2.6 : 1.8}
                    />
                  )}

                  {/* Expanding physical press ripple */}
                  <AnimatePresence>
                    {down && (
                      <motion.circle
                        r={Math.min(spot.rx, spot.ry)}
                        fill="none"
                        pointerEvents="none"
                        stroke={accent}
                        strokeWidth="2.2"
                        initial={{ scale: 0.9, opacity: 0.85 }}
                        animate={{ scale: 1.95, opacity: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.42, ease: "easeOut" }}
                      />
                    )}
                  </AnimatePresence>
                </g>
              );
            })}

            {/* Fixed Hairline Anchor Points (independent of animations/hover) */}
            <g pointerEvents="none" fill="transparent">
              {leaderAnchors.map(([id, cx, cy]) => (
                <circle key={id} data-ctrl-anchor={id} cx={cx} cy={cy} r="2" />
              ))}
            </g>
          </svg>
        </motion.div>
      </AnimatePresence>
    </div>
  );
});
