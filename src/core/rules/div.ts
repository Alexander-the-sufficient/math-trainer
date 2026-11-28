import { add, div, mul, sub } from '../expr.ts';
import { t, u, type Rule } from './types.ts';

/** Division D ÷ m = n (n is the quotient), in priority order (PLAN.md 5.3). */
export const DIV_RULES: readonly Rule[] = [
  {
    id: 'div-fact',
    tag: 'div:fact',
    apply: (_m, n) => (n <= 12 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'div-tens',
    tag: 'div:tens',
    apply: (m, n) => {
      if (!(m === 10 || u(n) === 0)) return null;
      return { ops: 1, chain: m === 10 || n === 100 ? [] : [mul(div((m * n) / 10, m), 10)] };
    },
  },
  {
    // quotient ends in 9, or is 98
    id: 'div-near-round',
    tag: 'div:near-round',
    apply: (m, n) => {
      if (!(n > 12 && (u(n) === 9 || n === 98))) return null;
      const k = 10 - u(n);
      const R = n + k;
      return { ops: 2, chain: [div(sub(m * R, m * k), m), sub(R, k)] };
    },
  },
  {
    id: 'div-halve',
    tag: 'div:d2',
    apply: (m) => (m === 2 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'div-halve2',
    tag: 'div:d4',
    apply: (m, n) => (m === 4 ? { ops: 2, chain: [div(2 * n, 2)] } : null),
  },
  {
    id: 'div-halve3',
    tag: 'div:d8',
    apply: (m, n) => (m === 8 ? { ops: 3, chain: [div(4 * n, 4), div(2 * n, 2)] } : null),
  },
  {
    id: 'div-d5',
    tag: 'div:d5',
    apply: (m, n) => (m === 5 ? { ops: 2, chain: [div(10 * n, 10)] } : null),
  },
  {
    // generic fallback: division via multiples
    id: 'div-chunk',
    tag: (m) => `div:d${m}`,
    apply: (m, n) => {
      if (!(n > 12 && u(n) !== 0)) return null;
      return { ops: 3, chain: [div(add(m * t(n), m * u(n)), m), add(t(n), u(n))] };
    },
  },
];
