import { add, sub } from '../expr.ts';
import { t, u, type Rule } from './types.ts';

/** Addition a + b, in priority order (PLAN.md 5.3). Carry means u(a) + u(b) ≥ 10. */
export const ADD_RULES: readonly Rule[] = [
  {
    id: 'add-round',
    tag: 'add:round',
    apply: (a, b) => (u(a) === 0 || u(b) === 0 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'add-no-carry',
    tag: 'add:no-carry',
    apply: (a, b) => {
      if (u(a) + u(b) >= 10) return null;
      if (a < 10 || b < 10) return { ops: 1, chain: [] };
      return { ops: 2, chain: [add(t(a) + t(b), u(a) + u(b))] };
    },
  },
  {
    id: 'add-compensate',
    tag: 'add:compensate',
    apply: (a, b) => {
      if (u(a) + u(b) < 10 || Math.max(u(a), u(b)) < 8) return null;
      // round up the addend with the larger units digit (tie: the second)
      const [r, o] = u(b) >= u(a) ? [b, a] : [a, b];
      const k = 10 - u(r);
      const R = r + k;
      return { ops: 2, chain: [sub(add(o, R), k), sub(o + R, k)] };
    },
  },
  {
    id: 'add-split',
    tag: 'add:carry',
    apply: (a, b) => {
      if (u(a) + u(b) < 10) return null;
      // keep the larger addend whole, split the smaller
      const [L, s] = a >= b ? [a, b] : [b, a];
      if (s < 10) {
        // bridge through ten: 47 + 6 = 50 + 3
        const k = 10 - u(L);
        return { ops: 1, chain: [add(L + k, s - k)] };
      }
      return { ops: 2, chain: [add(add(L, t(s)), u(s)), add(L + t(s), u(s))] };
    },
  },
];
