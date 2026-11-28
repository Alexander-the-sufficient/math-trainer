import { useSyncExternalStore } from 'react';
import { idbRoundStore, newRounds, type RoundStore } from '../core/store.ts';
import type { Round } from '../core/types.ts';

export interface DataSnapshot {
  readonly loaded: boolean;
  /** every known round, all devices, in arrival order */
  readonly rounds: readonly Round[];
}

/** In-memory view of all rounds, backed by IndexedDB (PLAN.md 6.2). */
export class AppData {
  private snap: DataSnapshot = { loaded: false, rounds: [] };
  private readonly listeners = new Set<() => void>();
  private readonly ids = new Set<string>();
  private readonly store: RoundStore;
  private persistRequested = false;
  /** called after a round played on this device has been stored */
  onLocalRound: (() => void) | null = null;

  constructor(store: RoundStore) {
    this.store = store;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): DataSnapshot => this.snap;

  private initPromise: Promise<void> | null = null;

  init(): Promise<void> {
    this.initPromise ??= (async () => {
      try {
        this.merge(await this.store.loadAll());
      } catch (err) {
        console.error('could not load rounds', err);
      }
      this.set({ loaded: true });
    })();
    return this.initPromise;
  }

  /** A round just played on this device. */
  async addLocal(round: Round): Promise<void> {
    if (this.merge([round]).length === 0) return;
    try {
      await this.store.save([round]);
    } catch (err) {
      console.error('could not save round', err);
    }
    if (!this.persistRequested) {
      this.persistRequested = true;
      navigator.storage?.persist?.().catch(() => undefined);
    }
    this.onLocalRound?.();
  }

  /** Rounds that arrived by sync. Returns how many were new. */
  async addRemote(incoming: readonly unknown[]): Promise<number> {
    const fresh = this.merge(incoming);
    if (fresh.length) await this.store.save(fresh);
    return fresh.length;
  }

  private merge(incoming: readonly unknown[]): Round[] {
    const fresh = newRounds(this.ids, incoming);
    if (fresh.length) {
      for (const r of fresh) this.ids.add(r.id);
      this.set({ rounds: [...this.snap.rounds, ...fresh] });
    }
    return fresh;
  }

  private set(patch: Partial<DataSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }
}

export const appData = new AppData(idbRoundStore());

export function useAppData(): DataSnapshot {
  return useSyncExternalStore(appData.subscribe, appData.getSnapshot);
}
