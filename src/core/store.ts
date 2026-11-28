import { createStore, setMany, values } from 'idb-keyval';
import { isRound, type Round } from './types.ts';

/** Persistent round storage (PLAN.md 6.2). Rounds are immutable and never deleted. */
export interface RoundStore {
  loadAll(): Promise<Round[]>;
  save(rounds: readonly Round[]): Promise<void>;
}

/** IndexedDB implementation: one entry per round, keyed by id. */
export function idbRoundStore(dbName = 'mmt', storeName = 'rounds'): RoundStore {
  const store = createStore(dbName, storeName);
  return {
    async loadAll() {
      const all = await values<unknown>(store);
      return all.filter(isRound);
    },
    async save(rounds) {
      if (rounds.length) await setMany(rounds.map((r) => [r.id, r]), store);
    },
  };
}

/** In-memory implementation for tests. */
export function memoryRoundStore(initial: readonly Round[] = []): RoundStore {
  const map = new Map(initial.map((r) => [r.id, r]));
  return {
    async loadAll() {
      return [...map.values()];
    },
    async save(rounds) {
      for (const r of rounds) map.set(r.id, r);
    },
  };
}

/** The rounds in `incoming` that are valid and not yet in `known`. */
export function newRounds(known: ReadonlySet<string>, incoming: readonly unknown[]): Round[] {
  const seen = new Set(known);
  const out: Round[] = [];
  for (const r of incoming) {
    if (!isRound(r) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}
