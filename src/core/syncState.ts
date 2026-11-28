/** Minimal key-value interface over localStorage, injectable for tests. */
export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const SYNC_KEY = 'mmt:sync';

/** Persisted sync state (PLAN.md 6.2, 6.5). */
export interface SyncState {
  /** random 8-character id of this device; part of its remote file names */
  readonly deviceId: string;
  /** "owner/name" of the private data repository */
  readonly repo: string | null;
  /** fine-grained personal access token for that repository */
  readonly token: string | null;
  /** remote file name → sha last downloaded or uploaded */
  readonly shas: Readonly<Record<string, string>>;
  /** month (YYYY-MM) → number of this device's rounds in its remote file for that month */
  readonly pushed: Readonly<Record<string, number>>;
  /** epoch ms of the last successful sync pass */
  readonly lastSync: number | null;
}

export function emptySyncState(deviceId: string): SyncState {
  return { deviceId, repo: null, token: null, shas: {}, pushed: {}, lastSync: null };
}

const isRecordOf = <T>(x: unknown, ok: (v: unknown) => v is T): x is Record<string, T> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && Object.values(x).every(ok);
const isString = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Loads the sync state, creating a device id on first run. Bad stored data falls back to defaults. */
export function loadSyncState(kv: KV, makeDeviceId: () => string): SyncState {
  let raw: unknown = null;
  try {
    raw = JSON.parse(kv.get(SYNC_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const deviceId = typeof r.deviceId === 'string' && /^[0-9a-z]{4,16}$/.test(r.deviceId) ? r.deviceId : makeDeviceId();
  const state: SyncState = {
    deviceId,
    repo: typeof r.repo === 'string' ? r.repo : null,
    token: typeof r.token === 'string' ? r.token : null,
    shas: isRecordOf(r.shas, isString) ? r.shas : {},
    pushed: isRecordOf(r.pushed, isCount) ? r.pushed : {},
    lastSync: typeof r.lastSync === 'number' ? r.lastSync : null,
  };
  if (deviceId !== r.deviceId) saveSyncState(kv, state);
  return state;
}

export function saveSyncState(kv: KV, state: SyncState): void {
  try {
    kv.set(SYNC_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('could not save sync state', err);
  }
}
