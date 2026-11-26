import type { Transition, Variants } from "framer-motion";

/**
 * Material 3 Expressive Spring Physics Presets.
 * Use physical spring damping instead of linear transitions across all windows.
 */
export const SPRING_EXPRESSIVE: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 0.9,
};

export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 560,
  damping: 36,
  mass: 0.75,
};

export const SPRING_GENTLE: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 28,
  mass: 1,
};

export const SPRING_HALO: Transition = {
  type: "spring",
  stiffness: 480,
  damping: 26,
  mass: 0.65,
};

export const VIEW_TRANSITION_VARIANTS: Variants = {
  initial: { opacity: 0, y: 10, scale: 0.99 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SPRING_EXPRESSIVE,
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.99,
    transition: { duration: 0.14, ease: "easeOut" },
  },
};

export const BENTO_CARD_VARIANTS: Variants = {
  initial: { opacity: 0, y: 12 },
  animate: (index = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      ...SPRING_EXPRESSIVE,
      delay: Math.min(index * 0.04, 0.2),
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
