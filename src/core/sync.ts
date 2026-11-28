/**
 * Sync through the owner's private GitHub repository (PLAN.md 6.5).
 *
 * Remote layout: rounds/<deviceId>_<YYYY-MM>.json, an array of that device's rounds
 * in that UTC month. Each device writes only its own files, so devices never
 * overwrite each other. Rounds are immutable, so merging is a union by id.
 */
import { newRounds } from './store.ts';
import { emptySyncState, loadSyncState, saveSyncState, type KV, type SyncState } from './syncState.ts';
import type { Round } from './types.ts';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const API = 'https://api.github.com';
export const FOLDER = 'rounds';
const FILE_RE = /^([0-9a-z]{4,16})_(\d{4}-\d{2})\.json$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export type SyncErrorKind = 'auth' | 'repo' | 'offline' | 'other';

const MESSAGES: Record<SyncErrorKind, string> = {
  auth: 'token invalid or expired',
  repo: 'repository not found or no access',
  offline: 'offline, will retry',
  other: 'sync failed, will retry',
};

export class SyncError extends Error {
  readonly kind: SyncErrorKind;
  constructor(kind: SyncErrorKind, message = MESSAGES[kind]) {
    super(message);
    this.kind = kind;
  }
}

export function monthOf(t: number): string {
  return new Date(t).toISOString().slice(0, 7);
}

export function fileName(deviceId: string, month: string): string {
  return `${deviceId}_${month}.json`;
}

/** Accepts "owner/name" or a github.com URL; returns "owner/name" or null. */
export function normalizeRepo(input: string): string | null {
  const s = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  return REPO_RE.test(s) ? s : null;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

interface Gh {
  readonly repo: string;
  readonly token: string;
  readonly fetch: FetchLike;
}

async function request(g: Gh, path: string, init: RequestInit = {}, accept = 'application/vnd.github+json'): Promise<Response> {
  try {
    return await g.fetch(`${API}/repos/${g.repo}${path}`, {
      ...init,
      // A cached listing would hand back a stale sha and the push would be rejected.
      cache: 'no-store',
      headers: { Accept: accept, Authorization: `Bearer ${g.token}`, ...init.headers },
    });
  } catch {
    throw new SyncError('offline');
  }
}

function errorFor(status: number): SyncError {
  if (status === 401) return new SyncError('auth');
  if (status === 403 || status === 404) return new SyncError('repo');
  return new SyncError('other');
}

/** Verifies that the repository exists and the token can write to it. */
export async function checkRepo(g: Gh): Promise<void> {
  const res = await request(g, '');
  if (!res.ok) throw errorFor(res.status);
  const body = (await res.json().catch(() => null)) as { permissions?: { push?: boolean } } | null;
  if (body?.permissions && body.permissions.push === false) {
    throw new SyncError('repo', 'token cannot write to this repository');
  }
}

/** name → sha of every round file in the folder. A missing folder is an empty one. */
async function listFiles(g: Gh): Promise<Map<string, string>> {
  const res = await request(g, `/contents/${FOLDER}`);
  if (res.status === 404) {
    await checkRepo(g); // distinguishes "no folder yet" from "no repository"
    return new Map();
  }
  if (!res.ok) throw errorFor(res.status);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new SyncError('other');
  const out = new Map<string, string>();
  for (const e of body as { type?: unknown; name?: unknown; sha?: unknown }[]) {
    if (e?.type === 'file' && typeof e.name === 'string' && FILE_RE.test(e.name) && typeof e.sha === 'string') {
      out.set(e.name, e.sha);
    }
  }
  return out;
}

async function readFile(g: Gh, name: string): Promise<unknown[]> {
  const res = await request(g, `/contents/${FOLDER}/${name}`, {}, 'application/vnd.github.raw+json');
  if (!res.ok) throw errorFor(res.status);
  try {
    const data: unknown = JSON.parse(await res.text());
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Returns the new sha, or null when the push was rejected as stale (409/422). */
async function writeFile(g: Gh, name: string, rounds: readonly Round[], sha: string | undefined): Promise<string | null> {
  const body = { message: `Update ${name}`, content: toBase64(JSON.stringify(rounds)), ...(sha ? { sha } : {}) };
  const res = await request(g, `/contents/${FOLDER}/${name}`, {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  if (res.status === 409 || res.status === 422) return null;
  if (!res.ok) throw errorFor(res.status);
  const data = (await res.json().catch(() => null)) as { content?: { sha?: unknown } } | null;
  const newSha = data?.content?.sha;
  if (typeof newSha !== 'string') throw new SyncError('other');
  return newSha;
}

export interface PassResult {
  readonly state: SyncState;
  /** rounds from other files that were not known locally */
  readonly incoming: Round[];
}

/**
 * One sync pass: list, pull changed files, push this device's months that changed.
 * Pure apart from `fetch`: the caller stores `incoming` and persists `state`.
 */
export async function syncPass(state: SyncState, local: readonly Round[], fetch: FetchLike, now: number): Promise<PassResult> {
  if (!state.repo || !state.token) throw new SyncError('other', 'sync is not set up');
  const g: Gh = { repo: state.repo, token: state.token, fetch };

  // With no local rounds (fresh install, cleared storage) remembered shas are meaningless: re-read everything.
  const remembered = local.length === 0 ? {} : state.shas;
  const shas: Record<string, string> = {};
  const pushed: Record<string, number> = { ...state.pushed };
  const known = new Set(local.map((r) => r.id));
  const incoming: Round[] = [];

  const pull = async (listing: Map<string, string>, only?: string) => {
    for (const [name, sha] of listing) {
      if (only && name !== only) continue;
      if ((shas[name] ?? remembered[name]) !== sha) {
        const fresh = newRounds(known, await readFile(g, name));
        for (const r of fresh) known.add(r.id);
        incoming.push(...fresh);
      }
      shas[name] = sha;
    }
  };

  // 1–2. list and pull
  let listing = await listFiles(g);
  await pull(listing);

  // 3. push this device's months whose remote file is missing or out of date
  const own = new Map<string, Round[]>();
  for (const r of [...local, ...incoming]) {
    if (r.d !== state.deviceId) continue;
    const m = monthOf(r.t);
    let list = own.get(m);
    if (!list) own.set(m, (list = []));
    list.push(r);
  }
  for (const [month, rounds] of [...own].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const name = fileName(state.deviceId, month);
    if (listing.has(name) && pushed[month] === rounds.length) continue;
    rounds.sort((x, y) => x.t - y.t);

    let sha = await writeFile(g, name, rounds, listing.get(name));
    if (sha === null) {
      // Stale sha: refresh the listing, merge that file, retry once.
      listing = await listFiles(g);
      await pull(listing, name);
      const merged = [...local, ...incoming].filter((r) => r.d === state.deviceId && monthOf(r.t) === month).sort((x, y) => x.t - y.t);
      sha = await writeFile(g, name, merged, listing.get(name));
      if (sha === null) throw new SyncError('other');
      pushed[month] = merged.length;
    } else {
      pushed[month] = rounds.length;
    }
    shas[name] = sha;
  }

  return { state: { ...state, shas, pushed, lastSync: now }, incoming };
}

// ---------------------------------------------------------------------------

export type SyncStatus =
  | { readonly kind: 'off' }
  | { readonly kind: 'syncing' }
  | { readonly kind: 'ok' }
  | { readonly kind: 'error'; readonly message: string; readonly errorKind: SyncErrorKind };

export interface SyncSnapshot {
  readonly status: SyncStatus;
  readonly repo: string | null;
  readonly lastSync: number | null;
  readonly deviceId: string;
}

export interface SyncDeps {
  readonly kv: KV;
  readonly fetch: FetchLike;
  readonly now: () => number;
  readonly makeDeviceId: () => string;
  /** all rounds known locally */
  readonly getRounds: () => readonly Round[];
  /** stores rounds that arrived by sync */
  readonly addRounds: (rounds: Round[]) => Promise<unknown>;
}

/** Runs sync passes one at a time and exposes a status for the UI. */
export class SyncController {
  private state: SyncState;
  private snap: SyncSnapshot;
  private readonly deps: SyncDeps;
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;

  constructor(deps: SyncDeps) {
    this.deps = deps;
    this.state = loadSyncState(deps.kv, deps.makeDeviceId);
    this.snap = this.snapshot(this.state.repo && this.state.token ? { kind: 'ok' } : { kind: 'off' });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SyncSnapshot => this.snap;

  get deviceId(): string {
    return this.state.deviceId;
  }

  get configured(): boolean {
    return !!(this.state.repo && this.state.token);
  }

  /** Starts a pass; if one is running, another runs right after it. Never throws. */
  trigger(): Promise<void> {
    if (!this.configured) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.pass();
        } while (this.again && this.configured);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Verifies access, stores the settings and runs a first pass. Returns an error message or null. */
  async connect(repoInput: string, tokenInput: string): Promise<string | null> {
    const repo = normalizeRepo(repoInput);
    const token = tokenInput.trim();
    if (!repo) return 'Enter the repository as owner/name.';
    if (!token) return 'Paste the access token.';
    try {
      await checkRepo({ repo, token, fetch: this.deps.fetch });
    } catch (err) {
      return err instanceof SyncError ? capitalize(err.message) : 'Could not reach GitHub.';
    }
    await this.running?.catch(() => undefined);
    const sameRepo = this.state.repo?.toLowerCase() === repo.toLowerCase();
    this.save({
      ...(sameRepo ? this.state : { ...emptySyncState(this.state.deviceId), lastSync: null }),
      repo,
      token,
    });
    await this.trigger();
    return this.snap.status.kind === 'error' ? capitalize(this.snap.status.message) : null;
  }

  /** Forgets the repository and token; local rounds stay. */
  disconnect(): void {
    this.again = false;
    this.save(emptySyncState(this.state.deviceId));
    this.setStatus({ kind: 'off' });
  }

  private async pass(): Promise<void> {
    this.setStatus({ kind: 'syncing' });
    const before = this.state;
    try {
      const { state, incoming } = await syncPass(before, this.deps.getRounds(), this.deps.fetch, this.deps.now());
      if (incoming.length) await this.deps.addRounds(incoming);
      // a disconnect during the pass wins
      if (this.state === before) this.save(state);
      this.setStatus(this.configured ? { kind: 'ok' } : { kind: 'off' });
    } catch (err) {
      const e = err instanceof SyncError ? err : new SyncError('other');
      if (!(err instanceof SyncError)) console.error('sync failed', err);
      this.setStatus(this.configured ? { kind: 'error', message: e.message, errorKind: e.kind } : { kind: 'off' });
    }
  }

  private save(state: SyncState): void {
    this.state = state;
    saveSyncState(this.deps.kv, state);
    this.snap = this.snapshot(this.snap.status);
    this.emit();
  }

  private setStatus(status: SyncStatus): void {
    this.snap = this.snapshot(status);
    this.emit();
  }

  private snapshot(status: SyncStatus): SyncSnapshot {
    return { status, repo: this.state.repo, lastSync: this.state.lastSync, deviceId: this.state.deviceId };
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
