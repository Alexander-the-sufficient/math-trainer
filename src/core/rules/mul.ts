import { add, div, mul, sub } from '../expr.ts';
import { t, u, type Rule } from './types.ts';

/** Multiplication m × n (m ∈ 2..12 shown first), in priority order (PLAN.md 5.3). */
export const MUL_RULES: readonly Rule[] = [
  {
    id: 'mul-fact',
    tag: 'mul:fact',
    apply: (_m, n) => (n <= 12 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'mul-tens',
    tag: 'mul:tens',
    apply: (m, n) => {
      if (!(m === 10 || u(n) === 0)) return null;
      return { ops: 1, chain: m === 10 || n === 100 ? [] : [mul(m * (n / 10), 10)] };
    },
  },
  {
    // n ends in 9, or n = 98
    id: 'mul-near-round',
    tag: 'mul:near-round',
    apply: (m, n) => {
      if (!(n > 12 && (u(n) === 9 || n === 98))) return null;
      const k = 10 - u(n);
      const R = n + k;
      return { ops: 2, chain: [sub(m * R, m * k)] };
    },
  },
  {
    id: 'mul-x2',
    tag: 'mul:x2',
    apply: (m) => (m === 2 ? { ops: 1, chain: [] } : null),
  },
  {
    id: 'mul-x4',
    tag: 'mul:x4',
    apply: (m, n) => (m === 4 ? { ops: 2, chain: [mul(2, 2 * n)] } : null),
  },
  {
    id: 'mul-x5',
    tag: 'mul:x5',
    apply: (m, n) => {
      if (m !== 5) return null;
      return { ops: 2, chain: [n % 2 === 0 ? mul(10, n / 2) : div(10 * n, 2)] };
    },
  },
  {
    id: 'mul-x9',
    tag: 'mul:x9',
    apply: (m, n) => (m === 9 ? { ops: 2, chain: [sub(10 * n, n)] } : null),
  },
  {
    id: 'mul-x11',
    tag: 'mul:x11',
    apply: (m, n) => (m === 11 ? { ops: 2, chain: [add(10 * n, n)] } : null),
  },
  {
    id: 'mul-x12',
    tag: 'mul:x12',
    apply: (m, n) => (m === 12 ? { ops: 3, chain: [add(10 * n, 2 * n)] } : null),
  },
  {
    // generic fallback: tens + units
    id: 'mul-decomp',
    tag: (m) => `mul:x${m}`,
    apply: (m, n) => (n > 12 && u(n) !== 0 ? { ops: 3, chain: [add(m * t(n), m * u(n))] } : null),
  },
];
