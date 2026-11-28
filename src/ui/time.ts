/**
 * Timestamp of a DOM event in the performance.now() timebase (PLAN.md 4.2).
 * Falls back to performance.now() if a browser reports an epoch-based timeStamp.
 */
export function eventTime(e: { timeStamp: number }): number {
  const now = performance.now();
  return Math.abs(e.timeStamp - now) < 60_000 ? e.timeStamp : now;
}

export function fmtSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** True when a key event should not trigger a screen shortcut (a focused control handles it). */
export function targetIsControl(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && el !== document.body && /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(el.tagName);
}
