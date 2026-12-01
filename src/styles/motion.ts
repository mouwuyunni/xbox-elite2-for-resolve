import type { Transition, Variants } from "framer-motion";

/**
 * Material 3 Expressive Spatial & Effects Spring Physics Presets.
 * Spatial springs allow lively, tactile overshoot; effects springs stay crisp.
 */
export const SPRING_EXPRESSIVE: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 25,
  mass: 0.85,
};

export const SPRING_SPATIAL: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 22,
  mass: 0.8,
};

export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 30,
  mass: 0.72,
};

export const SPRING_GENTLE: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 26,
  mass: 0.95,
};

export const SPRING_HALO: Transition = {
  type: "spring",
  stiffness: 480,
  damping: 24,
  mass: 0.65,
};

export const VIEW_TRANSITION_VARIANTS: Variants = {
  initial: { opacity: 0, y: 12, scale: 0.988 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SPRING_EXPRESSIVE,
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.992,
    transition: { duration: 0.13, ease: "easeOut" },
  },
};

export const BENTO_CARD_VARIANTS: Variants = {
  initial: { opacity: 0, y: 14, scale: 0.985 },
  animate: (index = 0) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      ...SPRING_EXPRESSIVE,
      delay: Math.min(index * 0.045, 0.22),
    },
  }),
};

export const HUD_CAPSULE_VARIANTS: Variants = {
  initial: { opacity: 0, y: 8, scale: 0.94 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SPRING_GENTLE,
  },
  exit: {
    opacity: 0,
    y: 6,
    scale: 0.95,
    transition: { duration: 0.16, ease: "easeOut" },
  },
};
