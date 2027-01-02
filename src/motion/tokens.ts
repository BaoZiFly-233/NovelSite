/** Shared, semantic motion values. Keep choreography out of React render loops. */
export const motionTokens = {
  duration: {
    tap: 0.09,
    exit: 0.12,
    enter: 0.22,
    layout: 0.28,
    flight: 0.32,
    route: 0.28,
    back: 0.26,
  },
  reader: {
    comic: 260,
    episode: 300,
    chapter: 240,
    screen: 220,
    rapid: 160,
    jump: 220,
  },
  ease: {
    standard: [0.22, 1, 0.36, 1],
    leave: [0.4, 0, 1, 1],
    shape: [0.2, 1.32, 0.36, 1],
  },
  loading: {
    indicatorMs: 180,
    maxStaggerMs: 180,
    stepMs: 35,
    fadeMs: 320,
    replaceMs: 220,
  },
  carousel: {
    intervalMs: 5500,
    scrollTimeoutMs: 1200,
  },
} as const

export const standardEase = 'cubic-bezier(' + motionTokens.ease.standard.join(',') + ')'

export const motionStyles = {
  '--motion-enter': standardEase,
  '--motion-leave': 'cubic-bezier(' + motionTokens.ease.leave.join(',') + ')',
  '--shape-ease': 'cubic-bezier(' + motionTokens.ease.shape.join(',') + ')',
  '--motion-fade': motionTokens.loading.fadeMs + 'ms',
  '--motion-indicator': motionTokens.loading.indicatorMs + 'ms',
  '--motion-tabs': motionTokens.duration.enter + 's',
  '--motion-flight': motionTokens.duration.flight + 's',
  '--motion-layout': motionTokens.duration.layout + 's',
}
