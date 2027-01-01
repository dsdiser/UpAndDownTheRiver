export const trickCardArrivalMs = 320;
export const reducedTrickHoldMs = 1050;
const impactStartMs = trickCardArrivalMs - 35;
const impactDurationMs = 120;
const stackStartMs = impactStartMs + impactDurationMs + 40;
const stackCardDurationMs = 260;
const stackStaggerMs = 140;
const stackHoldMs = 450;
const collectDurationMs = 550;

export const trickAnimationTiming = {
  '--card-arrival': `${trickCardArrivalMs}ms`,
  '--impact-start': `${impactStartMs}ms`,
  '--impact-duration': `${impactDurationMs}ms`,
  '--stack-start': `${stackStartMs}ms`,
  '--stack-card-duration': `${stackCardDurationMs}ms`,
  '--stack-stagger': `${stackStaggerMs}ms`,
  '--collect-duration': `${collectDurationMs}ms`,
};

export function trickCollectionDelayMs(cardCount: number) {
  return stackStartMs + Math.max(0, cardCount - 1) * stackStaggerMs + stackCardDurationMs + stackHoldMs;
}

export function trickCollectionFallbackMs(cardCount: number) {
  return trickCollectionDelayMs(cardCount) + collectDurationMs + 220;
}
