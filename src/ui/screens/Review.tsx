import { useEffect, useMemo, useState } from 'react';
import { tagInfo } from '../../core/catalog.ts';
import { FLAG_MS } from '../../core/config.ts';
import { bestMethod } from '../../core/method.ts';
import { present } from '../../core/question.ts';
import type { AnsweredQuestion } from '../../core/session.ts';
import { MethodChain } from '../components/MethodChain.tsx';
import { fmtSec, targetIsControl } from '../time.ts';

/** Keystrokes typed at the buzzer must not press a button (PLAN.md 7). */
const ARM_MS = 600;

export function Review({
  answered,
  mode,
  onAgain,
  onHome,
}: {
  answered: readonly AnsweredQuestion[];
  mode: 's' | 'd';
  onAgain: () => void;
  onHome: () => void;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setArmed(true), ARM_MS);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!armed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || targetIsControl(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onAgain();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onHome();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [armed, onAgain, onHome]);

  const rows = useMemo(
    () =>
      [...answered]
        .sort((x, y) => y.ms - x.ms)
        .map((a) => ({ ...a, p: present(a.q), method: bestMethod(a.q) })),
    [answered],
  );
  const flagged = rows.filter((r) => r.ms > FLAG_MS).length;
  const score = answered.filter((a) => !a.hinted).length;

  return (
    <div className="screen scroll review">
      <header className="review-head">
        <div className="big-number">{score}</div>
        <div className="muted">
          {mode === 'd' ? 'drill score' : 'score'} · {flagged} over {FLAG_MS / 1000} s
        </div>
      </header>

      {rows.length === 0 ? (
        <p className="muted center">No answers this round.</p>
      ) : (
        <ol className="review-list">
          {rows.map((r, i) => {
            const slow = r.ms > FLAG_MS;
            return (
              <li key={i} className={`review-row${slow ? ' flagged' : ''}`}>
                <div className="review-top">
                  <span className="review-q">
                    {r.p.text} = <strong>{r.p.answer}</strong>
                  </span>
                  <span className="review-ms">{fmtSec(r.ms)}</span>
                </div>
                <div className="review-meta">
                  <span className="chip">{tagInfo(r.method.tag).label}</span>
                  {r.hinted ? (
                    <span className="badge badge-slow" title="Not answered in time; the hint showed the answer">
                      no answer · hint
                    </span>
                  ) : (
                    slow && <span className="badge badge-slow">slow</span>
                  )}
                  {r.errors > 0 && (
                    <span className="badge badge-error" title="A wrong digit was typed">
                      ✗ mistake
                    </span>
                  )}
                </div>
                {r.method.chain.length > 2 && <MethodChain method={r.method} className={slow ? '' : 'muted'} />}
              </li>
            );
          })}
        </ol>
      )}

      <footer className="actions sticky-actions">
        <button type="button" className="btn btn-primary" disabled={!armed} onClick={onAgain}>
          Play again <span className="kbd-hint">Enter</span>
        </button>
        <button type="button" className="btn" disabled={!armed} onClick={onHome}>
          Home
        </button>
      </footer>
    </div>
  );
}
