import { evaluate, num, render, type Expr } from './expr.ts';
import { present, questionKey } from './question.ts';
import { RULES, type Rule } from './rules/index.ts';
import type { Question, TagId } from './types.ts';

export interface Method {
  readonly ruleId: string;
  readonly tag: TagId;
  readonly ops: number;
  /** full chain: question, intermediate links, answer. Every link verified. */
  readonly chain: readonly Expr[];
}

export type InvalidHandler = (message: string) => void;

const logInvalid: InvalidHandler = (message) => console.error(message);

/** Rule arguments per operation (see rules/types.ts). */
function ruleArgs(q: Question): [number, number] {
  return q.op === 'sub' ? [q.a + q.b, q.a] : [q.a, q.b];
}

/**
 * Every applicable, verified method for a question, best first:
 * fewest ops, then rule priority (PLAN.md 5.2).
 * A chain with any link that does not evaluate to the true answer is dropped
 * and reported through onInvalid.
 */
export function methodsFor(
  q: Question,
  rules: readonly Rule[] = RULES[q.op],
  onInvalid: InvalidHandler = logInvalid,
): Method[] {
  const { expr, answer } = present(q);
  const [x, y] = ruleArgs(q);
  const found: { m: Method; priority: number }[] = [];

  rules.forEach((rule, priority) => {
    const res = rule.apply(x, y);
    if (!res) return;
    const chain = [expr, ...res.chain, num(answer)];
    for (const link of chain) {
      let value: number | null;
      try {
        value = evaluate(link);
      } catch {
        value = null;
      }
      if (value !== answer) {
        onInvalid(`method ${rule.id} failed verification for ${render(expr)}: ${render(link)} ≠ ${answer}`);
        return;
      }
    }
    const tag = typeof rule.tag === 'function' ? rule.tag(x, y) : rule.tag;
    found.push({ m: { ruleId: rule.id, tag, ops: res.ops, chain }, priority });
  });

  found.sort((p, q2) => p.m.ops - q2.m.ops || p.priority - q2.priority);
  return found.map((f) => f.m);
}

const cache = new Map<string, Method>();

/** The method shown for a question; its tag is the question's trick type. */
export function bestMethod(q: Question): Method {
  const key = questionKey(q);
  const hit = cache.get(key);
  if (hit) return hit;
  const m = methodsFor(q)[0];
  if (!m) throw new Error(`no method for ${key}`);
  cache.set(key, m);
  return m;
}

export function tagOf(q: Question): TagId {
  return bestMethod(q).tag;
}

/** The rendered links of a chain, e.g. ["9 × 78", "780 − 78", "702"]. */
export function chainParts(m: Method): string[] {
  return m.chain.map((e) => render(e));
}

export function chainText(m: Method): string {
  return chainParts(m).join(' = ');
}
