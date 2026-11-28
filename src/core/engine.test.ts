import { describe, expect, test } from 'vitest';
import { CATALOG, isKnownTag } from './catalog.ts';
import { RANGES } from './config.ts';
import { add, div, evaluate, InvalidExpression, mul, num, paren, render, sub } from './expr.ts';
import { mulberry32, standardSource } from './generator.ts';
import { bestMethod, chainText, methodsFor } from './method.ts';
import { present, sameQuestion } from './question.ts';
import { RULES } from './rules/index.ts';
import { allQuestions, questionsByTag } from './tagIndex.ts';
import { BUCKETS, GOLDEN } from './fixtures/prototype.ts';
import type { Rule } from './rules/types.ts';

const throwOnInvalid = (msg: string) => {
  throw new Error(msg);
};

describe('expressions', () => {
  test('evaluate computes integer arithmetic', () => {
    expect(evaluate(sub(mul(7, 50), 7))).toBe(343);
    expect(evaluate(div(add(280, 63), 7))).toBe(49);
    expect(evaluate(paren(add(2, 3)))).toBe(5);
  });

  test('evaluate rejects fractions, negatives and inexact division', () => {
    expect(() => evaluate(div(7, 2))).toThrow(InvalidExpression);
    expect(() => evaluate(div(7, 0))).toThrow(InvalidExpression);
    expect(() => evaluate(sub(3, 5))).toThrow(InvalidExpression);
    expect(() => evaluate(num(-1))).toThrow(InvalidExpression);
    expect(() => evaluate(num(1.5))).toThrow(InvalidExpression);
    expect(() => evaluate(add(sub(2, 3), 5))).toThrow(InvalidExpression);
  });

  test('render uses real symbols and minimal parentheses', () => {
    expect(render(sub(add(47, 40), 1))).toBe('47 + 40 − 1');
    expect(render(div(sub(350, 7), 7))).toBe('(350 − 7) ÷ 7');
    expect(render(mul(div(42, 7), 10))).toBe('42 ÷ 7 × 10');
    expect(render(sub(10, sub(5, 2)))).toBe('10 − (5 − 2)');
    expect(render(add(paren(sub(100, 47)), paren(sub(132, 100))))).toBe('(100 − 47) + (132 − 100)');
  });
});

describe('questions', () => {
  test('present matches the Zetamac default operations', () => {
    expect(present({ op: 'add', a: 47, b: 39 })).toMatchObject({ text: '47 + 39', answer: 86 });
    expect(present({ op: 'sub', a: 47, b: 85 })).toMatchObject({ text: '132 − 47', answer: 85 });
    expect(present({ op: 'mul', a: 9, b: 78 })).toMatchObject({ text: '9 × 78', answer: 702 });
    expect(present({ op: 'div', a: 7, b: 49 })).toMatchObject({ text: '343 ÷ 7', answer: 49 });
  });

  test('the full question space has 21,780 questions', () => {
    const qs = allQuestions();
    expect(qs.length).toBe(21_780);
    const perOp = Object.fromEntries(['add', 'sub', 'mul', 'div'].map((op) => [op, qs.filter((q) => q.op === op).length]));
    expect(perOp).toEqual({ add: 9801, sub: 9801, mul: 1089, div: 1089 });
  });
});

describe('trick engine', () => {
  test('every question has at least one method and every link of every method verifies', () => {
    let methods = 0;
    for (const q of allQuestions()) {
      const ms = methodsFor(q, RULES[q.op], throwOnInvalid);
      expect(ms.length).toBeGreaterThan(0);
      const { answer } = present(q);
      for (const m of ms) {
        for (const link of m.chain) expect(evaluate(link)).toBe(answer);
        methods++;
      }
    }
    expect(methods).toBeGreaterThan(21_780);
  });

  test('questions per trick type match the prototype exactly (35 tags)', () => {
    const counts = Object.fromEntries([...questionsByTag()].map(([tag, qs]) => [tag, qs.length]));
    expect(Object.keys(counts).length).toBe(35);
    expect(counts).toEqual(BUCKETS);
  });

  test('every trick type has a catalog entry, and the catalog has nothing extra', () => {
    const tags = [...questionsByTag().keys()].sort();
    expect(CATALOG.map((c) => c.tag).sort()).toEqual(tags);
    for (const tag of tags) expect(isKnownTag(tag)).toBe(true);
    for (const c of CATALOG) {
      expect(c.label.length).toBeGreaterThan(0);
      expect(c.howTo.length).toBeGreaterThan(0);
    }
  });

  test.each(GOLDEN)('golden %s %i %i', (op, a, b, tag, ops, text) => {
    const m = bestMethod({ op, a, b });
    expect({ tag: m.tag, ops: m.ops, text: chainText(m) }).toEqual({ tag, ops, text });
  });

  test('a chain that fails verification is dropped and reported', () => {
    const bad: Rule = { id: 'bad', tag: 'add:bad', apply: (x, y) => ({ ops: 0, chain: [add(x, y + 1)] }) };
    const reported: string[] = [];
    const ms = methodsFor({ op: 'add', a: 47, b: 36 }, [bad, ...RULES.add], (m) => reported.push(m));
    expect(ms.map((m) => m.ruleId)).toEqual(['add-split']);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('bad');
  });

  test('a chain with an invalid intermediate (fraction) is dropped', () => {
    const bad: Rule = { id: 'frac', tag: 'mul:frac', apply: () => ({ ops: 0, chain: [mul(div(7, 2), 2)] }) };
    const reported: string[] = [];
    const ms = methodsFor({ op: 'mul', a: 7, b: 1 }, [bad], (m) => reported.push(m));
    expect(ms).toEqual([]);
    expect(reported).toHaveLength(1);
  });

  test('selection prefers fewer ops, then rule priority', () => {
    // 4 × 98: mul-near-round (2 ops, priority 2) beats mul-x4 (2 ops, priority 4)
    expect(bestMethod({ op: 'mul', a: 4, b: 98 }).ruleId).toBe('mul-near-round');
    // 12 × 12: fact (1 op) beats ×12 (3 ops)
    expect(bestMethod({ op: 'mul', a: 12, b: 12 }).ruleId).toBe('mul-fact');
  });
});

describe('standard generator', () => {
  test('operations are uniform, operands in range, no immediate repeats', () => {
    const rng = mulberry32(12345);
    const src = standardSource(rng);
    const N = 200_000;
    const counts = { add: 0, sub: 0, mul: 0, div: 0 };
    let prev = src.next();
    for (let i = 0; i < N; i++) {
      const q = src.next();
      counts[q.op]++;
      const r = RANGES[q.op];
      expect(q.a >= r.a[0] && q.a <= r.a[1] && q.b >= r.b[0] && q.b <= r.b[1]).toBe(true);
      expect(sameQuestion(q, prev)).toBe(false);
      prev = q;
    }
    for (const c of Object.values(counts)) {
      expect(c / N).toBeGreaterThan(0.24);
      expect(c / N).toBeLessThan(0.26);
    }
  });

  test('operands cover their full ranges', () => {
    const rng = mulberry32(7);
    const src = standardSource(rng);
    const seen = { mulA: new Set<number>(), addB: new Set<number>() };
    for (let i = 0; i < 100_000; i++) {
      const q = src.next();
      if (q.op === 'mul') seen.mulA.add(q.a);
      if (q.op === 'add') seen.addB.add(q.b);
    }
    expect(seen.mulA.size).toBe(11);
    expect(seen.addB.size).toBe(99);
  });
});
