import { RANGES } from './config.ts';
import { add, div, mul, render, sub, type Expr } from './expr.ts';
import type { Question } from './types.ts';

export interface Presented {
  /** the question as displayed, e.g. 132 − 47 */
  readonly expr: Expr;
  readonly text: string;
  readonly answer: number;
}

/** How a question is displayed and what its answer is (PLAN.md 4.1). */
export function present(q: Question): Presented {
  const { a, b } = q;
  let expr: Expr;
  let answer: number;
  switch (q.op) {
    case 'add':
      expr = add(a, b);
      answer = a + b;
      break;
    case 'sub':
      expr = sub(a + b, a);
      answer = b;
      break;
    case 'mul':
      expr = mul(a, b);
      answer = a * b;
      break;
    case 'div':
      expr = div(a * b, a);
      answer = b;
      break;
  }
  return { expr, text: render(expr), answer };
}

export function questionKey(q: Question): string {
  return `${q.op}:${q.a}:${q.b}`;
}

/** True when the operands lie inside the default ranges, so the trick engine covers it. */
export function inRange(q: Question): boolean {
  const r = RANGES[q.op];
  return q.a >= r.a[0] && q.a <= r.a[1] && q.b >= r.b[0] && q.b <= r.b[1];
}

export function sameQuestion(x: Question, y: Question): boolean {
  return x.op === y.op && x.a === y.a && x.b === y.b;
}
