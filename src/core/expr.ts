/**
 * Expression trees for method chains (PLAN.md 5.1).
 * The same tree is evaluated (to verify a step) and rendered (to display it),
 * so what is shown is exactly what was checked.
 */

export type BinOp = '+' | '-' | '*' | '/';

export type Expr =
  | { readonly k: 'n'; readonly v: number }
  | { readonly k: BinOp; readonly l: Expr; readonly r: Expr }
  /** display-only parentheses */
  | { readonly k: 'p'; readonly e: Expr };

type Operand = number | Expr;

export const num = (v: number): Expr => ({ k: 'n', v });
const lift = (x: Operand): Expr => (typeof x === 'number' ? num(x) : x);
const bin =
  (k: BinOp) =>
  (l: Operand, r: Operand): Expr => ({ k, l: lift(l), r: lift(r) });

export const add = bin('+');
export const sub = bin('-');
export const mul = bin('*');
export const div = bin('/');
export const paren = (e: Operand): Expr => ({ k: 'p', e: lift(e) });

export class InvalidExpression extends Error {}

const isNonNegInt = (x: number) => Number.isInteger(x) && x >= 0;

/**
 * Evaluates an expression. Throws InvalidExpression unless every literal and
 * every intermediate value is a non-negative integer and every division is exact.
 */
export function evaluate(e: Expr): number {
  switch (e.k) {
    case 'n':
      if (!isNonNegInt(e.v)) throw new InvalidExpression(`bad literal ${e.v}`);
      return e.v;
    case 'p':
      return evaluate(e.e);
    default: {
      const l = evaluate(e.l);
      const r = evaluate(e.r);
      let v: number;
      switch (e.k) {
        case '+':
          v = l + r;
          break;
        case '-':
          v = l - r;
          break;
        case '*':
          v = l * r;
          break;
        case '/':
          if (r === 0 || l % r !== 0) throw new InvalidExpression(`inexact division ${l} / ${r}`);
          v = l / r;
          break;
      }
      if (!isNonNegInt(v)) throw new InvalidExpression(`bad intermediate ${v}`);
      return v;
    }
  }
}

const PREC: Record<BinOp, number> = { '+': 1, '-': 1, '*': 2, '/': 2 };
const SYM: Record<BinOp, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

/** Renders with + − × ÷ and minimal parentheses. */
export function render(e: Expr, parentPrec = 0, isRight = false): string {
  if (e.k === 'n') return String(e.v);
  if (e.k === 'p') return `(${render(e.e)})`;
  const p = PREC[e.k];
  const s = `${render(e.l, p, false)} ${SYM[e.k]} ${render(e.r, p, true)}`;
  return p < parentPrec || (p === parentPrec && isRight) ? `(${s})` : s;
}
