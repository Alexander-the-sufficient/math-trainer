import { beforeEach, describe, expect, test } from 'vitest';
import { API, fileName, FOLDER, monthOf, normalizeRepo, SyncController, syncPass, type FetchLike } from './sync.ts';
import { emptySyncState, type KV, type SyncState } from './syncState.ts';
import type { Round } from './types.ts';

// ---------------------------------------------------------------------------
// In-memory fake of the GitHub endpoints the app uses.

interface FakeGitHub {
  fetch: FetchLike;
  repo: string;
  files: Map<string, { text: string; sha: string }>;
  calls: { method: string; path: string }[];
  repoExists: boolean;
  validToken: string;
  offline: boolean;
  /** respond 409 to the next N PUTs */
  rejectPuts: number;
  /** fail every request with this status */
  failWith: number | null;
}

const REPO = 'owner/data';

function fakeGitHub(): FakeGitHub {
  let shaSeq = 0;
  const gh: FakeGitHub = {
    repo: REPO,
    files: new Map(),
    calls: [],
    repoExists: true,
    validToken: 'tok',
    offline: false,
    rejectPuts: 0,
    failWith: null,
    fetch: async (url, init = {}) => {
      if (gh.offline) throw new TypeError('Failed to fetch');
      const method = init.method ?? 'GET';
      const path = url.slice(`${API}/repos/${gh.repo}`.length);
      gh.calls.push({ method, path });
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      const headers = new Headers(init.headers);
      expect(init.cache).toBe('no-store');
      if (gh.failWith) return json(gh.failWith, { message: 'fail' });
      if (headers.get('Authorization') !== `Bearer ${gh.validToken}`) return json(401, { message: 'Bad credentials' });
      if (!url.toLowerCase().startsWith(`${API}/repos/${gh.repo}`.toLowerCase()) || !gh.repoExists) return json(404, { message: 'Not Found' });

      if (path === '' && method === 'GET') return json(200, { full_name: gh.repo, permissions: { push: true } });
      if (path === `/contents/${FOLDER}` && method === 'GET') {
        if (gh.files.size === 0) return json(404, { message: 'Not Found' });
        return json(
          200,
          [...gh.files].map(([name, f]) => ({ type: 'file', name, path: `${FOLDER}/${name}`, sha: f.sha })),
        );
      }
      const m = path.match(new RegExp(`^/contents/${FOLDER}/(.+)$`));
      if (m && method === 'GET') {
        const f = gh.files.get(m[1]);
        if (!f) return json(404, { message: 'Not Found' });
        expect(headers.get('Accept')).toBe('application/vnd.github.raw+json');
        return new Response(f.text, { status: 200 });
      }
      if (m && method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { content: string; sha?: string; message: string };
        if (gh.rejectPuts > 0) {
          gh.rejectPuts--;
          return json(409, { message: 'conflict' });
        }
        const existing = gh.files.get(m[1]);
        if (existing && body.sha !== existing.sha) return json(409, { message: 'sha mismatch' });
        if (!existing && body.sha) return json(422, { message: 'sha given for new file' });
        const text = new TextDecoder().decode(Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)));
        const sha = `sha${++shaSeq}`;
        gh.files.set(m[1], { text, sha });
        return json(existing ? 200 : 201, { content: { name: m[1], sha } });
      }
      return json(404, { message: 'Not Found' });
    },
  };
  return gh;
}

// ---------------------------------------------------------------------------

const NOV = Date.UTC(2026, 10, 15);
const DEC = Date.UTC(2026, 11, 3);

let seq = 0;
function round(d: string, t: number): Round {
  seq++;
  return { id: `${d}-${seq}`, t: t + seq, d, mode: 's', a: [[0, 47, 39, 1200, 0]] };
}

function connected(deviceId: string): SyncState {
  return { ...emptySyncState(deviceId), repo: REPO, token: 'tok' };
}

/** A device: its sync state plus its local rounds, as the app keeps them. */
class Device {
  state: SyncState;
  rounds: Round[] = [];
  constructor(id: string) {
    this.state = connected(id);
  }
  play(t: number, n = 1) {
    for (let i = 0; i < n; i++) this.rounds.push(round(this.state.deviceId, t));
  }
  async sync(gh: FakeGitHub, now = 1) {
    const res = await syncPass(this.state, this.rounds, gh.fetch, now);
    this.state = res.state;
    this.rounds.push(...res.incoming);
    return res;
  }
  ids() {
    return this.rounds.map((r) => r.id).sort();
  }
}

function remoteRounds(gh: FakeGitHub, name: string): Round[] {
  return JSON.parse(gh.files.get(name)!.text) as Round[];
}

let gh: FakeGitHub;
beforeEach(() => {
  gh = fakeGitHub();
});

describe('sync pass', () => {
  test('first sync into an empty repository uploads this device’s rounds', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 3);
    const res = await mac.sync(gh, 42);
    const name = fileName('mac00001', '2026-11');
    expect([...gh.files.keys()]).toEqual([name]);
    expect(remoteRounds(gh, name).map((r) => r.id)).toEqual(mac.ids());
    expect(res.incoming).toEqual([]);
    expect(mac.state.pushed).toEqual({ '2026-11': 3 });
    expect(mac.state.shas[name]).toBe(gh.files.get(name)!.sha);
    expect(mac.state.lastSync).toBe(42);
  });

  test('two devices exchange rounds in both directions', async () => {
    const mac = new Device('mac00001');
    const phone = new Device('phone001');
    mac.play(NOV, 2);
    await mac.sync(gh);
    phone.play(NOV, 3);
    await phone.sync(gh);
    expect(phone.rounds).toHaveLength(5);
    await mac.sync(gh);
    expect(mac.ids()).toEqual(phone.ids());
    // each device wrote only its own file
    expect([...gh.files.keys()].sort()).toEqual([fileName('mac00001', '2026-11'), fileName('phone001', '2026-11')]);
    expect(remoteRounds(gh, fileName('mac00001', '2026-11'))).toHaveLength(2);
  });

  test('repeating a pass adds no duplicates and re-downloads nothing unchanged', async () => {
    const mac = new Device('mac00001');
    const phone = new Device('phone001');
    phone.play(NOV, 2);
    await phone.sync(gh);
    mac.play(NOV, 1);
    await mac.sync(gh);
    gh.calls = [];
    await mac.sync(gh);
    await mac.sync(gh);
    expect(mac.rounds).toHaveLength(3);
    expect(gh.calls.filter((c) => c.method === 'GET' && c.path.startsWith(`/contents/${FOLDER}/`))).toEqual([]);
    expect(gh.calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });

  test('a changed file is downloaded again and only new rounds are added', async () => {
    const mac = new Device('mac00001');
    const phone = new Device('phone001');
    phone.play(NOV, 1);
    await phone.sync(gh);
    await mac.sync(gh);
    phone.play(NOV, 1);
    await phone.sync(gh);
    const res = await mac.sync(gh);
    expect(res.incoming).toHaveLength(1);
    expect(mac.ids()).toEqual(phone.ids());
  });

  test('rounds played offline upload at the next pass', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 1);
    await mac.sync(gh);
    mac.play(NOV, 2);
    gh.offline = true;
    const before = mac.state;
    await expect(mac.sync(gh)).rejects.toMatchObject({ kind: 'offline' });
    expect(mac.state).toBe(before);
    expect(mac.rounds).toHaveLength(3);
    gh.offline = false;
    await mac.sync(gh);
    expect(remoteRounds(gh, fileName('mac00001', '2026-11'))).toHaveLength(3);
  });

  test('history uploads when sync is connected after many rounds, one file per month', async () => {
    const mac = new Device('mac00001');
    mac.play(Date.UTC(2026, 8, 10), 20);
    mac.play(Date.UTC(2026, 9, 10), 20);
    mac.play(NOV, 20);
    await mac.sync(gh);
    expect([...gh.files.keys()].sort()).toEqual(['2026-09', '2026-10', '2026-11'].map((m) => fileName('mac00001', m)));
    expect([...gh.files.values()].map((f) => (JSON.parse(f.text) as Round[]).length)).toEqual([20, 20, 20]);
  });

  test('a new month starts a new file and only that month is pushed', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 2);
    await mac.sync(gh);
    const novSha = gh.files.get(fileName('mac00001', '2026-11'))!.sha;
    mac.play(DEC, 1);
    gh.calls = [];
    await mac.sync(gh);
    expect(gh.calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([`/contents/${FOLDER}/${fileName('mac00001', '2026-12')}`]);
    expect(gh.files.get(fileName('mac00001', '2026-11'))!.sha).toBe(novSha);
    expect(monthOf(Date.UTC(2026, 11, 31, 23, 59))).toBe('2026-12');
    expect(monthOf(Date.UTC(2027, 0, 1, 0, 0))).toBe('2027-01');
  });

  test('a rejected push is retried once after a fresh listing', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 1);
    await mac.sync(gh);
    mac.play(NOV, 1);
    gh.rejectPuts = 1;
    await mac.sync(gh);
    expect(remoteRounds(gh, fileName('mac00001', '2026-11'))).toHaveLength(2);
    expect(mac.state.pushed['2026-11']).toBe(2);
  });

  test('a push rejected twice fails the pass without losing anything', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 1);
    gh.rejectPuts = 2;
    await expect(mac.sync(gh)).rejects.toMatchObject({ kind: 'other' });
    expect(mac.rounds).toHaveLength(1);
    await mac.sync(gh);
    expect(remoteRounds(gh, fileName('mac00001', '2026-11'))).toHaveLength(1);
  });

  test('a stale own file is merged before it is overwritten', async () => {
    // Same device id in two browsers (e.g. restored state): the second must not drop the first's rounds.
    const a = new Device('mac00001');
    const b = new Device('mac00001');
    a.play(NOV, 1);
    await a.sync(gh);
    b.play(NOV, 1);
    await b.sync(gh);
    expect(remoteRounds(gh, fileName('mac00001', '2026-11'))).toHaveLength(2);
  });

  test('401 and 404 surface their messages and change nothing locally', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 1);
    gh.validToken = 'other';
    await expect(mac.sync(gh)).rejects.toMatchObject({ kind: 'auth', message: 'token invalid or expired' });
    gh.validToken = 'tok';
    gh.repoExists = false;
    await expect(mac.sync(gh)).rejects.toMatchObject({ kind: 'repo', message: 'repository not found or no access' });
    expect(mac.rounds).toHaveLength(1);
    expect(mac.state.pushed).toEqual({});
  });

  test('a device whose local data was wiped gets its history back', async () => {
    const mac = new Device('mac00001');
    mac.play(NOV, 3);
    await mac.sync(gh);
    mac.rounds = []; // storage cleared, sync state kept
    await mac.sync(gh);
    expect(mac.rounds).toHaveLength(3);
    expect(gh.files.size).toBe(1);
  });

  test('invalid remote content is ignored', async () => {
    gh.files.set(fileName('phone001', '2026-11'), { text: 'not json', sha: 'x1' });
    gh.files.set(fileName('tablet01', '2026-11'), { text: JSON.stringify([{ id: 1 }, round('tablet01', NOV)]), sha: 'x2' });
    gh.files.set('README.md', { text: '#', sha: 'x3' });
    const mac = new Device('mac00001');
    const res = await mac.sync(gh);
    expect(res.incoming).toHaveLength(1);
  });
});

describe('repository input', () => {
  test('accepts owner/name and github URLs', () => {
    expect(normalizeRepo(' owner/math-data ')).toBe('owner/math-data');
    expect(normalizeRepo('https://github.com/owner/math-data.git')).toBe('owner/math-data');
    expect(normalizeRepo('owner')).toBeNull();
    expect(normalizeRepo('a/b/c')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

function controller(kv = memoryKV(), rounds: Round[] = []) {
  let n = 0;
  const c = new SyncController({
    kv,
    fetch: gh.fetch,
    now: () => ++n,
    makeDeviceId: () => 'dev00001',
    getRounds: () => rounds,
    addRounds: async (rs) => void rounds.push(...rs),
  });
  return { c, kv, rounds };
}

describe('sync controller', () => {
  test('creates and keeps a device id', () => {
    const kv = memoryKV();
    expect(controller(kv).c.deviceId).toBe('dev00001');
    expect(JSON.parse(kv.data.get('mmt:sync')!).deviceId).toBe('dev00001');
  });

  test('connect checks access, stores settings and runs a first pass', async () => {
    const { c, kv, rounds } = controller(memoryKV(), [round('dev00001', NOV)]);
    expect(await c.connect('owner/data', 'wrong')).toBe('Token invalid or expired');
    expect(c.configured).toBe(false);
    expect(await c.connect('owner/data', 'tok')).toBeNull();
    expect(c.getSnapshot().status).toEqual({ kind: 'ok' });
    expect(c.getSnapshot().repo).toBe(REPO);
    expect(gh.files.size).toBe(1);
    expect(rounds).toHaveLength(1);
    const saved = JSON.parse(kv.data.get('mmt:sync')!);
    expect(saved.token).toBe('tok');
  });

  test('never runs two passes at once, and a trigger during a pass runs another after it', async () => {
    const rounds = [round('dev00001', NOV)];
    let inFlight = 0;
    let maxInFlight = 0;
    const slowFetch: FetchLike = async (url, init) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      try {
        return await gh.fetch(url, init);
      } finally {
        inFlight--;
      }
    };
    const c = new SyncController({
      kv: memoryKV(),
      fetch: slowFetch,
      now: () => 1,
      makeDeviceId: () => 'dev00001',
      getRounds: () => rounds,
      addRounds: async (rs) => void rounds.push(...rs),
    });
    await c.connect('owner/data', 'tok');
    const p1 = c.trigger();
    rounds.push(round('dev00001', NOV)); // finished while the first pass runs
    const p2 = c.trigger();
    const p3 = c.trigger();
    await Promise.all([p1, p2, p3]);
    expect(maxInFlight).toBe(1);
    // the round added during the first pass was pushed by the follow-up pass
    expect(remoteRounds(gh, fileName('dev00001', '2026-11'))).toHaveLength(2);
    expect(c.getSnapshot().status).toEqual({ kind: 'ok' });
  });

  test('errors become a status and keep the settings', async () => {
    const { c } = controller(memoryKV(), [round('dev00001', NOV)]);
    await c.connect('owner/data', 'tok');
    gh.failWith = 500;
    await c.trigger();
    expect(c.getSnapshot().status).toMatchObject({ kind: 'error', message: 'sync failed, will retry' });
    expect(c.configured).toBe(true);
    gh.failWith = null;
    await c.trigger();
    expect(c.getSnapshot().status).toEqual({ kind: 'ok' });
  });

  test('disconnect forgets repository and token but keeps the device id', async () => {
    const { c, kv } = controller();
    await c.connect('owner/data', 'tok');
    c.disconnect();
    expect(c.configured).toBe(false);
    expect(c.getSnapshot().status).toEqual({ kind: 'off' });
    const saved = JSON.parse(kv.data.get('mmt:sync')!);
    expect(saved).toMatchObject({ deviceId: 'dev00001', repo: null, token: null });
  });

  test('connecting a different repository uploads the history there; the same one keeps state', async () => {
    const { c, kv } = controller(memoryKV(), [round('dev00001', NOV)]);
    await c.connect('owner/data', 'tok');
    const pushedOnce = gh.calls.filter((x) => x.method === 'PUT').length;
    await c.connect('Owner/Data', 'tok'); // same repository, different case
    expect(gh.calls.filter((x) => x.method === 'PUT').length).toBe(pushedOnce);

    gh.repo = 'owner/other';
    gh.files.clear();
    expect(await c.connect('owner/other', 'tok')).toBeNull();
    expect(gh.files.has(fileName('dev00001', '2026-11'))).toBe(true);
    expect(JSON.parse(kv.data.get('mmt:sync')!)).toMatchObject({ repo: 'owner/other', pushed: { '2026-11': 1 } });
  });

  test('a trigger without settings does nothing', async () => {
    const { c } = controller();
    gh.calls = [];
    await c.trigger();
    expect(gh.calls).toEqual([]);
  });
});
