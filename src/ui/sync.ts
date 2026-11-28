import { useSyncExternalStore } from 'react';
import { newDeviceId } from '../core/ids.ts';
import { SyncController, type SyncSnapshot } from '../core/sync.ts';
import type { KV } from '../core/syncState.ts';
import { appData } from './data.ts';

export const localKV: KV = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => localStorage.setItem(key, value),
};

export const sync = new SyncController({
  kv: localKV,
  fetch: (url, init) => fetch(url, init),
  now: () => Date.now(),
  makeDeviceId: newDeviceId,
  getRounds: () => appData.getSnapshot().rounds,
  addRounds: (rounds) => appData.addRemote(rounds),
});

export function getDeviceId(): string {
  return sync.deviceId;
}

export function useSync(): SyncSnapshot {
  return useSyncExternalStore(sync.subscribe, sync.getSnapshot);
}

let started = false;

/** Sync on start, after every round, when the app comes back, and when the network returns (PLAN.md 6.5). */
export function startSyncTriggers(): void {
  if (started) return;
  started = true;
  appData.onLocalRound = () => void sync.trigger();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sync.trigger();
  });
  window.addEventListener('online', () => void sync.trigger());
  void sync.trigger();
}

export function relativeTime(t: number, now = Date.now()): string {
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
