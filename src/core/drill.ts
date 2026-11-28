import { pick, type QuestionSource, type Rng } from './generator.ts';
import { questionKey } from './question.ts';
import { questionsForTag } from './tagIndex.ts';
import type { Question, TagId } from './types.ts';

const RECENT = 5;

/**
 * Drill source (PLAN.md 6.4): one of the chosen trick types uniformly, then a
 * question of that type uniformly; nothing asked in the last 5 questions.
 */
export function drillSource(
  tags: readonly TagId[],
  rng: Rng,
  lookup: (tag: TagId) => readonly Question[] = questionsForTag,
): QuestionSource {
  const usable = tags.filter((tag) => lookup(tag).length > 0);
  if (usable.length === 0) throw new Error('drill needs at least one known trick type');
  const recent: string[] = [];
  return {
    next() {
      let q: Question;
      let attempts = 0;
      do {
        q = pick(rng, lookup(pick(rng, usable)));
        attempts++;
      } while (recent.includes(questionKey(q)) && attempts < 100);
      recent.push(questionKey(q));
      if (recent.length > RECENT) recent.shift();
      return q;
    },
  };
}
