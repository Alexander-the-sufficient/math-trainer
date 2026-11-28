import { useState, type FormEvent } from 'react';
import { relativeTime, sync, useSync } from '../sync.ts';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function SyncScreen({ onBack }: { onBack: () => void }) {
  const snap = useSync();
  const [repo, setRepo] = useState(snap.repo ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await sync.connect(repo, token);
    setBusy(false);
    if (err) setError(err);
    else setToken('');
  };

  const connected = snap.repo !== null && snap.status.kind !== 'off';

  return (
    <div className="screen scroll sync">
      <header className="screen-head">
        <button type="button" className="back" onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>Sync</h1>
      </header>

      {connected ? (
        <section className="panel">
          <div>
            <div className="muted small">Repository</div>
            <div>{snap.repo}</div>
          </div>
          <div>
            <div className="muted small">Status</div>
            <div className={snap.status.kind === 'error' ? 'error-text' : ''}>
              {snap.status.kind === 'syncing' && 'Syncing…'}
              {snap.status.kind === 'error' && snap.status.message}
              {snap.status.kind === 'ok' && (snap.lastSync ? `Synced ${relativeTime(snap.lastSync)}` : 'Connected')}
            </div>
          </div>
          {snap.status.kind === 'error' && snap.status.errorKind === 'auth' && (
            <p className="small muted">Create a new token and connect again below.</p>
          )}
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={snap.status.kind === 'syncing'} onClick={() => void sync.trigger()}>
              Sync now
            </button>
            <button type="button" className="btn" onClick={() => sync.disconnect()}>
              Disconnect
            </button>
          </div>
          <p className="small muted">This device: {snap.deviceId}. Disconnecting keeps all rounds on this device.</p>
        </section>
      ) : (
        <section className="panel">
          <p className="small" style={{ margin: 0 }}>
            Rounds sync through a private GitHub repository you own. On each device, enter the same repository and a token for it.
          </p>
          <ol className="small muted" style={{ margin: 0, paddingLeft: '1.2em' }}>
            <li>Create a private repository, initialised with a README.</li>
            <li>
              Create a{' '}
              <a href={TOKEN_URL} target="_blank" rel="noreferrer">
                fine-grained token
              </a>{' '}
              with access to only that repository and “Contents: Read and write”.
            </li>
          </ol>
        </section>
      )}

      {(!connected || (snap.status.kind === 'error' && snap.status.errorKind === 'auth')) && (
        <form className="panel" onSubmit={connect}>
          <div className="field">
            <label htmlFor="repo">Repository</label>
            <input
              id="repo"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/name"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          <div className="field">
            <label htmlFor="token">Access token</label>
            <input
              id="token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_…"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          {error && <p className="error-text small" style={{ margin: 0 }}>{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
          <p className="small muted" style={{ margin: 0 }}>
            The token is stored only in this browser and sent only to api.github.com.
          </p>
        </form>
      )}
    </div>
  );
}
