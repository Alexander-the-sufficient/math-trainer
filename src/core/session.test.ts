import { describe, expect, test } from 'vitest';
import { drillSource } from './drill.ts';
import { mulberry32, type QuestionSource } from './generator.ts';
import { questionKey } from './question.ts';
import { buildRound, RoundSession, type Key } from './session.ts';
import { tagOf } from './method.ts';
import type { Question } from './types.ts';

/** Cycles through a fixed list of questions. */
function fixedSource(list: Question[]): QuestionSource {
  let i = 0;
  return { next: () => list[i++ % list.length] };
}

const Q1: Question = { op: 'add', a: 47, b: 39 }; // 86
const Q2: Question = { op: 'mul', a: 9, b: 78 }; // 702
const Q3: Question = { op: 'div', a: 7, b: 49 }; // 343 ÷ 7 = 49

function type(s: RoundSession, text: string, t: number) {
  for (const ch of text) s.press(ch as Key, t);
}

function session(opts: { list?: Question[]; hintAfterMs?: number | null; durationMs?: number } = {}) {
  const s = new RoundSession({
    source: fixedSource(opts.list ?? [Q1, Q2, Q3]),
    hintAfterMs: opts.hintAfterMs,
    durationMs: opts.durationMs,
  });
  s.start(0);
  return s;
}

describe('round engine', () => {
  test('starts with the first question and 120 seconds', () => {
    const s = session();
    const st = s.getSnapshot();
    expect(st.phase).toBe('running');
    expect(st.questionText).toBe('47 + 39');
    expect(st.secondsLeft).toBe(120);
  });

  test('auto-advances on the keystroke that completes the answer', () => {
    const s = session();
    s.press('8', 900);
    expect(s.getSnapshot().input).toBe('8');
    expect(s.getSnapshot().score).toBe(0);
    s.press('6', 1200);
    const st = s.getSnapshot();
    expect(st.score).toBe(1);
    expect(st.input).toBe('');
    expect(st.questionText).toBe('9 × 78');
    expect(st.answered).toEqual([{ q: Q1, ms: 1200, errors: 0 }]);
  });

  test('a prefix of a longer number does not advance', () => {
    // answer 49: typing "4" must wait, not complete a different answer
    const s = session({ list: [Q3] });
    s.press('4', 100);
    expect(s.getSnapshot().score).toBe(0);
    s.press('9', 200);
    expect(s.getSnapshot().score).toBe(1);
  });

  test('backspace and clear edit the input', () => {
    const s = session();
    type(s, '89', 100);
    s.press('back', 200);
    expect(s.getSnapshot().input).toBe('8');
    s.press('clear', 300);
    expect(s.getSnapshot().input).toBe('');
    type(s, '86', 400);
    expect(s.getSnapshot().score).toBe(1);
  });

  test('counts digit keystrokes that leave the correct prefix', () => {
    const s = session();
    s.press('9', 100); // "9" is not a prefix of "86": error 1
    s.press('9', 150); // already off the prefix: not counted again
    s.press('clear', 200);
    s.press('8', 300);
    s.press('5', 350); // "85": error 2
    s.press('back', 400);
    s.press('6', 500);
    expect(s.getSnapshot().answered[0]).toEqual({ q: Q1, ms: 500, errors: 2 });
  });

  test('input is capped at 5 digits', () => {
    const s = session({ list: [Q2] });
    type(s, '1111111', 100);
    expect(s.getSnapshot().input).toBe('11111');
    s.press('clear', 200);
    type(s, '702', 300);
    expect(s.getSnapshot().answered[0].errors).toBe(1);
  });

  test('times are keystroke to keystroke and add up to the elapsed time', () => {
    const s = session();
    type(s, '86', 1000);
    type(s, '702', 2500);
    type(s, '49', 4000);
    const ms = s.getSnapshot().answered.map((a) => a.ms);
    expect(ms).toEqual([1000, 1500, 1500]);
    expect(ms.reduce((x, y) => x + y, 0)).toBe(4000);
  });

  test('the countdown updates in whole seconds', () => {
    const s = session();
    s.tick(500);
    expect(s.getSnapshot().secondsLeft).toBe(120);
    s.tick(1000);
    expect(s.getSnapshot().secondsLeft).toBe(119);
    s.tick(119_001);
    expect(s.getSnapshot().secondsLeft).toBe(1);
  });

  test('the round ends at the deadline and the open question is dropped', () => {
    const s = session();
    type(s, '86', 1000);
    s.press('7', 119_000);
    s.tick(120_000);
    const st = s.getSnapshot();
    expect(st.phase).toBe('done');
    expect(st.aborted).toBe(false);
    expect(st.secondsLeft).toBe(0);
    expect(st.answered).toHaveLength(1);
  });

  test('a keystroke at or after the deadline ends the round and is ignored', () => {
    const s = session();
    s.press('8', 1000);
    s.press('6', 120_000);
    expect(s.getSnapshot().phase).toBe('done');
    expect(s.getSnapshot().answered).toHaveLength(0);
  });

  test('abort ends the round as aborted and ignores further input', () => {
    const s = session();
    type(s, '86', 1000);
    s.abort();
    s.press('7', 1100);
    const st = s.getSnapshot();
    expect(st.phase).toBe('done');
    expect(st.aborted).toBe(true);
    expect(st.answered).toHaveLength(1);
  });

  test('standard rounds never show hints, even after a slow answer', () => {
    const s = session({ hintAfterMs: null });
    type(s, '86', 30_000);
    expect(s.getSnapshot().phase).toBe('running');
  });

  describe('drill hint', () => {
    test('is not shown at exactly the threshold', () => {
      const s = session({ hintAfterMs: 10_000 });
      type(s, '86', 10_000);
      expect(s.getSnapshot().phase).toBe('running');
    });

    test('after a slow answer: clock stopped, digits ignored, next question timed from dismissal', () => {
      const s = session({ hintAfterMs: 10_000 });
      type(s, '86', 10_001);
      let st = s.getSnapshot();
      expect(st.phase).toBe('hint');
      expect(st.hint).toEqual({ q: Q1, ms: 10_001, errors: 0 });
      expect(st.score).toBe(1);
      expect(st.answered).toHaveLength(1);
      const secondsAtHint = st.secondsLeft;

      // the clock does not move while the hint is up, however long it stays
      s.tick(500_000);
      s.press('7', 500_000);
      st = s.getSnapshot();
      expect(st.phase).toBe('hint');
      expect(st.secondsLeft).toBe(secondsAtHint);
      expect(st.input).toBe('');

      s.dismissHint(600_000);
      st = s.getSnapshot();
      expect(st.phase).toBe('running');
      expect(st.hint).toBeNull();
      expect(st.questionText).toBe('9 × 78');

      type(s, '702', 601_000);
      expect(s.getSnapshot().answered[1].ms).toBe(1000);

      // remaining time was 120000 − 10001 = 109999 ms at the hint
      s.tick(600_000 + 109_998);
      expect(s.getSnapshot().phase).toBe('running');
      s.tick(600_000 + 109_999);
      expect(s.getSnapshot().phase).toBe('done');
    });
  });

  test('buildRound stores [op, a, b, ms, errors]', () => {
    const s = session();
    type(s, '86', 1000);
    type(s, '702', 2000);
    const r = buildRound({ id: 'r1', startedAt: 1_700_000_000_000, deviceId: 'dev1', mode: 's', answered: s.getSnapshot().answered });
    expect(r).toEqual({
      id: 'r1',
      t: 1_700_000_000_000,
      d: 'dev1',
      mode: 's',
      a: [
        [0, 47, 39, 1000, 0],
        [2, 9, 78, 1000, 0],
      ],
    });
  });

  test('subscribers are notified on change', () => {
    const s = session();
    let calls = 0;
    const off = s.subscribe(() => calls++);
    s.press('8', 100);
    s.tick(200); // same second: no change
    off();
    s.press('6', 300);
    expect(calls).toBe(1);
  });
});

describe('drill source', () => {
  test('emits only the chosen trick types and never repeats within 5 questions', () => {
    const tags = ['mul:x7', 'div:d8', 'sub:count-up'];
    const src = drillSource(tags, mulberry32(99));
    const recent: string[] = [];
    const seenTags = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const q = src.next();
      const tag = tagOf(q);
      expect(tags).toContain(tag);
      seenTags.add(tag);
      const key = questionKey(q);
      expect(recent).not.toContain(key);
      recent.push(key);
      if (recent.length > 5) recent.shift();
    }
    expect(seenTags.size).toBe(3);
  });

  test('ignores unknown trick types and rejects an empty selection', () => {
    expect(() => drillSource(['nope'], mulberry32(1))).toThrow();
    const src = drillSource(['nope', 'mul:x9'], mulberry32(1));
    expect(tagOf(src.next())).toBe('mul:x9');
  });
});
