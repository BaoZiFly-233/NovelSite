/** Shared, semantic motion values. Keep choreography out of React render loops. */
export const motionTokens = {
  duration: {
    tap: 0.09,
    exit: 0.12,
    enter: 0.22,
    layout: 0.28,
    flight: 0.32,
  },
  ease: {
    standard: [0.22, 1, 0.36, 1],
    leave: [0.4, 0, 1, 1],
    shape: [0.2, 1.32, 0.36, 1],
  },
  carousel: {
    intervalMs: 5500,
    scrollTimeoutMs: 1200,
  },
  list: {
    staggerSeconds: 0.024,
    exitDelaySeconds: 0,
  },
} as const

export const listMotion = {
  initial: { opacity: 0, y: 9 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -5, transition: { duration: motionTokens.duration.exit, ease: motionTokens.ease.leave } },
}
