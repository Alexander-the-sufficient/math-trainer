import type { PointerEvent } from 'react';
import type { Key } from '../../core/session.ts';
import { eventTime } from '../time.ts';

const LAYOUT: readonly Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];
const LABEL: Partial<Record<Key, string>> = { clear: 'C', back: '⌫' };
const ARIA: Partial<Record<Key, string>> = { clear: 'Clear', back: 'Backspace' };

function release(e: PointerEvent<HTMLButtonElement>) {
  e.currentTarget.classList.remove('down');
}

/** On-screen keypad for touch devices; fires on pointerdown, never on click (PLAN.md 7). */
export function Keypad({ onKey }: { onKey: (key: Key, t: number) => void }) {
  return (
    <div className="keypad" role="group" aria-label="Keypad">
      {LAYOUT.map((k) => (
        <button
          key={k}
          type="button"
          tabIndex={-1}
          className={`key${k === 'clear' || k === 'back' ? ' key-fn' : ''}`}
          aria-label={ARIA[k] ?? k}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.classList.add('down');
            onKey(k, eventTime(e));
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerLeave={release}
          onContextMenu={(e) => e.preventDefault()}
        >
          {LABEL[k] ?? k}
        </button>
      ))}
    </div>
  );
}
