import type { Expr } from '../expr.ts';
import type { TagId } from '../types.ts';

export interface RuleResult {
  /** number of mental operations (PLAN.md 5.2) */
  readonly ops: number;
  /** intermediate links only; the engine adds the question and the answer */
  readonly chain: readonly Expr[];
}

/**
 * Rule arguments by operation:
 *   add (a, b) · sub (c, a) with c the displayed minuend · mul (m, n) · div (m, n) with n the quotient
 */
export interface Rule {
  readonly id: string;
  readonly tag: TagId | ((x: number, y: number) => TagId);
  readonly apply: (x: number, y: number) => RuleResult | null;
}

/** units digit */
export const u = (x: number) => x % 10;
/** x minus its units digit (47 → 40, 132 → 130) */
export const t = (x: number) => x - (x % 10);
