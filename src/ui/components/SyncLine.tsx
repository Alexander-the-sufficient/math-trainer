import { relativeTime, useSync } from '../sync.ts';

/** One line of sync status on Home; opens the Sync screen. */
export function SyncLine({ onOpen }: { onOpen: () => void }) {
  const snap = useSync();
  let text: string;
  switch (snap.status.kind) {
    case 'off':
      text = 'Sync not set up';
      break;
    case 'syncing':
      text = 'Syncing…';
      break;
    case 'ok':
      text = snap.lastSync ? `Synced ${relativeTime(snap.lastSync)}` : 'Sync connected';
      break;
    case 'error':
      text = `Sync: ${snap.status.message}`;
      break;
  }
  return (
    <button type="button" className={`link${snap.status.kind === 'error' ? ' error' : ''}`} onClick={onOpen}>
      {text}
    </button>
  );
}
