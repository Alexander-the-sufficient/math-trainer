import { add, paren, sub } from '../expr.ts';
import { t, u, type Rule } from './types.ts';

/** Subtraction c − a (c is the displayed minuend), in priority order (PLAN.md 5.3). Borrow means u(c) < u(a). */
export const SUB_RULES: readonly Rule[] = [
  {
    id: 'sub-round',
    tag: 'sub:round',
    apply: (_c, a) => (u(a) === 0 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'sub-no-borrow',
    tag: 'sub:no-borrow',
    apply: (c, a) => {
      if (u(c) < u(a)) return null;
      if (a < 10) return { ops: 1, chain: [] };
      return { ops: 2, chain: [sub(sub(c, t(a)), u(a)), sub(c - t(a), u(a))] };
    },
  },
  {
    // difference ≤ 10 across a ten boundary
    id: 'sub-count-up-close',
    tag: 'sub:count-up',
    apply: (c, a) => {
      if (u(c) >= u(a) || c - a > 10) return null;
      const P = t(a) + 10;
      if (c === P) return { ops: 1, chain: [] };
      return { ops: 2, chain: [add(paren(sub(P, a)), paren(sub(c, P))), add(P - a, c - P)] };
    },
  },
  {
    id: 'sub-compensate',
    tag: 'sub:compensate',
    apply: (c, a) => {
      if (u(c) >= u(a) || u(a) < 8) return null;
      const k = 10 - u(a);
      const R = a + k;
      return { ops: 2, chain: [add(sub(c, R), k), add(c - R, k)] };
    },
  },
  {
    // minuend ≥ 100 > subtrahend
    id: 'sub-count-up-100',
    tag: 'sub:count-up',
    apply: (c, a) => {
      if (u(c) >= u(a) || !(a < 100 && c >= 100)) return null;
      if (c === 100) return { ops: 1, chain: [] };
      return {
        ops: 2,
        chain: [add(paren(sub(100, a)), paren(sub(c, 100))), add(100 - a, c - 100)],
      };
    },
  },
  {
    id: 'sub-split',
    tag: 'sub:borrow',
    apply: (c, a) => {
      if (u(c) >= u(a)) return null;
      if (a < 10) {
        // bridge down through ten: 83 − 7 = 80 − 4
        return { ops: 1, chain: u(c) === 0 ? [] : [sub(c - u(c), a - u(c))] };
      }
      return { ops: 2, chain: [sub(sub(c, t(a)), u(a)), sub(c - t(a), u(a))] };
    },
  },
];
