export type Op = 'add' | 'sub' | 'mul' | 'div';
export const OPS: readonly Op[] = ['add', 'sub', 'mul', 'div'];

/**
 * A question is identified by its generator operands (PLAN.md 4.1):
 *   add: a + b            sub: (a + b) − a = b
 *   mul: a × b            div: (a × b) ÷ a = b
 */
export interface Question {
  readonly op: Op;
  readonly a: number;
  readonly b: number;
}

/** Trick type, e.g. "mul:x9". The full list lives in catalog.ts. */
export type TagId = string;

/** One answered question as stored: [op index, a, b, ms, errors]. */
export type Answer = [op: 0 | 1 | 2 | 3, a: number, b: number, ms: number, errors: number];

/** The only record that is stored and synced (PLAN.md 6.1). Immutable once written. */
export interface Round {
  readonly id: string;
  /** start, epoch ms */
  readonly t: number;
  /** id of the device that played it */
  readonly d: string;
  /** standard or drill */
  readonly mode: 's' | 'd';
  /** answered questions, in order */
  readonly a: readonly Answer[];
}

export function opIndex(op: Op): 0 | 1 | 2 | 3 {
  return OPS.indexOf(op) as 0 | 1 | 2 | 3;
}

export function answerQuestion(ans: Answer): Question {
  return { op: OPS[ans[0]], a: ans[1], b: ans[2] };
}

function isNonNegInt(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0;
}

/** Structural check for rounds that arrive from storage or sync. */
export function isRound(x: unknown): x is Round {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0) return false;
  if (!isNonNegInt(r.t)) return false;
  if (typeof r.d !== 'string') return false;
  if (r.mode !== 's' && r.mode !== 'd') return false;
  if (!Array.isArray(r.a)) return false;
  return r.a.every(
    (ans: unknown) =>
      Array.isArray(ans) &&
      ans.length === 5 &&
      ans.every(isNonNegInt) &&
      (ans[0] as number) <= 3,
  );
}
