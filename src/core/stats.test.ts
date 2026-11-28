import { describe, expect, test } from 'vitest';
import { tagOf } from './method.ts';
import { defaultDrillTags, scoreSummary, tagStats, trendOf } from './stats.ts';
import { memoryRoundStore, newRounds } from './store.ts';
import { questionsForTag } from './tagIndex.ts';
import { opIndex, type Answer, type Round, type TagId } from './types.ts';

let seq = 0;

/** Answers of one trick type with the given times. */
function answers(tag: TagId, times: number[]): Answer[] {
  const qs = questionsForTag(tag);
  return times.map((ms, i) => {
    const q = qs[i % qs.length];
    return [opIndex(q.op), q.a, q.b, ms, 0];
  });
}

function round(a: Answer[], opts: { t?: number; mode?: 's' | 'd'; d?: string } = {}): Round {
  seq++;
  return { id: `r${seq}`, t: opts.t ?? seq * 1000, d: opts.d ?? 'dev', mode: opts.mode ?? 's', a };
}

const statFor = (rounds: Round[], tag: TagId) => tagStats(rounds).find((s) => s.info.tag === tag)!;

describe('per trick type', () => {
  test('the average uses the latest 20 answers only', () => {
    const times = Array.from({ length: 25 }, (_, i) => 1000 + i * 100); // 1000..3400
    const s = statFor([round(answers('mul:x7', times))], 'mul:x7');
    expect(s.n).toBe(25);
    // latest 20 are 1500..3400 → mean 2450
    expect(s.avgMs).toBe(2450);
  });

  test('answers are ordered by round time across rounds and devices', () => {
    const old = round(answers('mul:x7', Array(20).fill(9000)), { t: 1, d: 'mac' });
    const recent = round(answers('mul:x7', Array(20).fill(1000)), { t: 2, d: 'phone' });
    // passed in the wrong order on purpose
    expect(statFor([recent, old], 'mul:x7').avgMs).toBe(1000);
  });

  test('drill and standard rounds both count', () => {
    const s = statFor([round(answers('div:d7', [2000, 2000]), { mode: 's' }), round(answers('div:d7', [4000]), { mode: 'd' })], 'div:d7');
    expect(s.n).toBe(3);
    expect(s.avgMs).toBeCloseTo(8000 / 3);
  });

  test('a type is ranked from 3 answers', () => {
    expect(statFor([round(answers('mul:x9', [1000, 1000]))], 'mul:x9').ranked).toBe(false);
    expect(statFor([round(answers('mul:x9', [1000, 1000, 1000]))], 'mul:x9').ranked).toBe(true);
  });

  test('ranked types come slowest first, unranked last', () => {
    const rounds = [
      round([...answers('mul:x7', [3000, 3000, 3000]), ...answers('add:round', [800, 800, 800]), ...answers('div:d12', [5000, 5000, 5000]), ...answers('mul:x9', [9000])]),
    ];
    const order = tagStats(rounds).map((s) => s.info.tag);
    expect(order.slice(0, 3)).toEqual(['div:d12', 'mul:x7', 'add:round']);
    expect(order).toHaveLength(35);
    expect(tagStats(rounds).find((s) => s.info.tag === 'mul:x9')!.ranked).toBe(false);
  });

  test('answers outside the default ranges are ignored', () => {
    const r = round([[2, 13, 50, 1000, 0], ...answers('mul:x7', [1000, 1000, 1000])]);
    expect(tagStats([r]).reduce((s, x) => s + x.n, 0)).toBe(3);
  });
});

describe('trend', () => {
  test('faster when the latest 20 beat the 20 before by more than 5%', () => {
    expect(trendOf([...Array(10).fill(4000), ...Array(20).fill(3000)])).toBe('faster');
    expect(trendOf([...Array(20).fill(3000), ...Array(20).fill(4000)])).toBe('slower');
  });

  test('none within 5%', () => {
    expect(trendOf([...Array(20).fill(3000), ...Array(20).fill(3100)])).toBeNull();
  });

  test('needs at least 10 answers before the latest 20', () => {
    expect(trendOf([...Array(9).fill(9000), ...Array(20).fill(1000)])).toBeNull();
    expect(trendOf([...Array(10).fill(9000), ...Array(20).fill(1000)])).toBe('faster');
  });

  test('is reported per trick type', () => {
    const r = round(answers('div:d8', [...Array(20).fill(5000), ...Array(20).fill(2000)]));
    expect(statFor([r], 'div:d8').trend).toBe('faster');
  });
});

describe('default drill', () => {
  test('picks the 3 slowest ranked types', () => {
    const r = round([
      ...answers('mul:x7', [3000, 3000, 3000]),
      ...answers('add:round', [800, 800, 800]),
      ...answers('div:d12', [5000, 5000, 5000]),
      ...answers('sub:count-up', [4000, 4000, 4000]),
      ...answers('mul:x9', [9000, 9000]), // unranked: slow but too few answers
    ]);
    expect(defaultDrillTags(tagStats([r]))).toEqual(['div:d12', 'sub:count-up', 'mul:x7']);
  });

  test('is unavailable until 3 types are ranked', () => {
    const r = round([...answers('mul:x7', [3000, 3000, 3000]), ...answers('add:round', [800, 800, 800])]);
    expect(defaultDrillTags(tagStats([r]))).toBeNull();
  });
});

describe('scores', () => {
  test('best, last-10 average and history come from standard rounds only', () => {
    const scores = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110];
    const rounds = scores.map((n, i) => round(answers('add:round', Array(n).fill(1000)), { t: 100 + i }));
    rounds.push(round(answers('mul:x7', Array(200).fill(1000)), { t: 1000, mode: 'd' }));
    const s = scoreSummary(rounds);
    expect(s.best).toBe(110);
    expect(s.last10Avg).toBe(65); // 20..110
    expect(s.history.map((h) => h.score)).toEqual(scores);
  });

  test('empty history', () => {
    expect(scoreSummary([])).toEqual({ best: null, last10Avg: null, history: [] });
  });
});

describe('store', () => {
  test('memory store round-trips and overwrites by id', async () => {
    const store = memoryRoundStore();
    const r = round(answers('mul:x7', [1000]));
    await store.save([r]);
    await store.save([r]);
    expect(await store.loadAll()).toEqual([r]);
  });

  test('newRounds keeps only valid, unknown, distinct rounds', () => {
    const a = round(answers('mul:x7', [1000]));
    const b = round(answers('mul:x7', [2000]));
    const out = newRounds(new Set([a.id]), [a, b, b, { id: 'x' }, null, { ...b, id: 'bad', a: [[9, 1, 1, 1, 1]] }]);
    expect(out).toEqual([b]);
  });

  test('tags are derived from the stored operands', () => {
    const [ans] = answers('div:d8', [1234]);
    expect(tagOf({ op: 'div', a: ans[1], b: ans[2] })).toBe('div:d8');
  });
});
