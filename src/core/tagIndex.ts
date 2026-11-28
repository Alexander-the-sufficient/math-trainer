import { RANGES } from './config.ts';
import { tagOf } from './method.ts';
import { OPS, type Question, type TagId } from './types.ts';

let all: Question[] | null = null;
let byTag: Map<TagId, Question[]> | null = null;

/** Every question of the default game: 21,780 in total. */
export function allQuestions(): readonly Question[] {
  if (!all) {
    all = [];
    for (const op of OPS) {
      const r = RANGES[op];
      for (let a = r.a[0]; a <= r.a[1]; a++) {
        for (let b = r.b[0]; b <= r.b[1]; b++) all.push({ op, a, b });
      }
    }
  }
  return all;
}

/** Every question grouped by trick type. Built once, on first use. */
export function questionsByTag(): ReadonlyMap<TagId, readonly Question[]> {
  if (!byTag) {
    byTag = new Map();
    for (const q of allQuestions()) {
      const tag = tagOf(q);
      let list = byTag.get(tag);
      if (!list) byTag.set(tag, (list = []));
      list.push(q);
    }
  }
  return byTag;
}

export function questionsForTag(tag: TagId): readonly Question[] {
  return questionsByTag().get(tag) ?? [];
}
