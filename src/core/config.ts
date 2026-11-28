import type { Op } from './types.ts';

/** Zetamac default operand ranges (PLAN.md 4.1). */
export const RANGES: Record<Op, { a: [number, number]; b: [number, number] }> = {
  add: { a: [2, 100], b: [2, 100] },
  sub: { a: [2, 100], b: [2, 100] },
  mul: { a: [2, 12], b: [2, 100] },
  div: { a: [2, 12], b: [2, 100] },
};

/** Round length. */
export const ROUND_MS = 120_000;
/** Review highlights answers strictly slower than this. */
export const FLAG_MS = 5_000;
/** In drills, a question still unanswered after this long stops the clock and shows its method. */
export const HINT_MS = 10_000;
/** Longest answer that can be typed. */
export const MAX_INPUT_DIGITS = 5;
