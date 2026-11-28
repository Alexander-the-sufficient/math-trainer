import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { tagInfo } from '../../core/catalog.ts';
import { bestMethod } from '../../core/method.ts';
import { present } from '../../core/question.ts';
import type { Digit, RoundSession } from '../../core/session.ts';
import { Keypad } from '../components/Keypad.tsx';
import { MethodChain } from '../components/MethodChain.tsx';
import { eventTime } from '../time.ts';

/** Ignore a Continue press this soon after the hint appears, so a trailing tap does not skip it. */
const HINT_GUARD_MS = 400;

export interface Run {
  readonly session: RoundSession;
  readonly mode: 's' | 'd';
  readonly tags: readonly string[] | null;
  /** epoch ms */
  readonly startedAt: number;
}

export function Game({ run, onFinish, onAbort }: { run: Run; onFinish: (run: Run) => void; onAbort: (run: Run) => void }) {
  const { session } = run;
  const st = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const hintShownAt = useRef(0);

  const dismissHint = useCallback(
    (t: number) => {
      if (t - hintShownAt.current < HINT_GUARD_MS) return;
      session.dismissHint(t);
    },
    [session],
  );

  // A button focused before the round (e.g. Start) must not react to keys typed during it.
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, []);

  // Timer: compares against the deadline inside the session; ticking twice is harmless.
  useEffect(() => {
    const id = window.setInterval(() => session.tick(performance.now()), 100);
    return () => window.clearInterval(id);
  }, [session]);

  useEffect(() => {
    if (st.phase === 'done' && !st.aborted) onFinish(run);
  }, [st.phase, st.aborted, run, onFinish]);

  useEffect(() => {
    if (st.phase === 'hint') hintShownAt.current = performance.now();
  }, [st.phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onAbort(run);
        return;
      }
      const t = eventTime(e);
      if (session.getSnapshot().phase === 'hint') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!e.repeat) dismissHint(t);
        }
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (!e.repeat) session.press(e.key as Digit, t);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        if (!e.repeat) session.press('back', t);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        if (!e.repeat) session.press('clear', t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, run, onAbort, dismissHint]);

  // Leaving the app mid-round discards the round (PLAN.md 4.2).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onAbort(run);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [run, onAbort]);

  const hint = st.phase === 'hint' ? st.hint : null;

  return (
    <div className="screen game">
      <header className="game-bar">
        <button type="button" className="quit" aria-label="Leave round" onClick={() => onAbort(run)}>
          ×
        </button>
        <span className="game-mode">{run.mode === 'd' ? 'Drill' : ''}</span>
        <span className="game-score" aria-label="Score">
          {st.score}
        </span>
        <span className="game-time" aria-label="Seconds left">
          {st.secondsLeft}
        </span>
      </header>

      {hint ? (
        <div className="stage">
          <div className="hint-card" role="dialog" aria-label="Method hint">
            <div className="hint-head">
              <span className="chip">{tagInfo(bestMethod(hint.q).tag).label}</span>
              <span className="hint-time">No answer in {Math.round(hint.ms / 1000)} s · clock stopped</span>
            </div>
            <div className="hint-q">
              {present(hint.q).text} = {present(hint.q).answer}
            </div>
            {bestMethod(hint.q).chain.length > 2 && <MethodChain method={bestMethod(hint.q)} className="hint-chain" />}
            <p className="hint-howto">{tagInfo(bestMethod(hint.q).tag).howTo}</p>
            <button
              type="button"
              className="btn btn-primary"
              onPointerDown={(e) => {
                e.preventDefault();
                dismissHint(eventTime(e));
              }}
            >
              Continue <span className="kbd-hint">Space</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="stage" aria-live="off">
          <div className="question">{st.questionText}</div>
          <div className="answer">{st.input || ' '}</div>
        </div>
      )}

      <Keypad onKey={(k, t) => session.press(k, t)} />
    </div>
  );
}
