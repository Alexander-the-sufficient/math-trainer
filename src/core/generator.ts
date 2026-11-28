import { RANGES } from './config.ts';
import { sameQuestion } from './question.ts';
import { OPS, type Question } from './types.ts';

/** Returns a float in [0, 1). */
export type Rng = () => number;

/** Small seeded PRNG for deterministic tests. */
export function mulberry32(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng: Rng, lo: number, hi: number): number {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** Zetamac's default generator: operation uniformly, then operands uniformly. */
export function standardQuestion(rng: Rng): Question {
  const op = pick(rng, OPS);
  const r = RANGES[op];
  return { op, a: randInt(rng, r.a[0], r.a[1]), b: randInt(rng, r.b[0], r.b[1]) };
}

export interface QuestionSource {
  next(): Question;
}

/** Standard round source: never the same question twice in a row. */
export function standardSource(rng: Rng): QuestionSource {
  let last: Question | null = null;
  return {
    next() {
      let q = standardQuestion(rng);
      while (last && sameQuestion(q, last)) q = standardQuestion(rng);
      last = q;
      return q;
    },
  };
}
