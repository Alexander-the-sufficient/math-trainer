import { useEffect, useMemo, type ReactNode } from 'react';
import { defaultDrillTags, scoreSummary, tagStats } from '../../core/stats.ts';
import type { Round, TagId } from '../../core/types.ts';
import { ScoreChart } from '../components/ScoreChart.tsx';
import { targetIsControl } from '../time.ts';

export function Home({
  rounds,
  loaded,
  onStart,
  onDrill,
  onStats,
  syncLine,
}: {
  rounds: readonly Round[];
  loaded: boolean;
  onStart: () => void;
  onDrill: (tags: TagId[]) => void;
  onStats: () => void;
  syncLine: ReactNode;
}) {
  const summary = useMemo(() => scoreSummary(rounds), [rounds]);
  const drillTags = useMemo(() => defaultDrillTags(tagStats(rounds)), [rounds]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || targetIsControl(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart]);

  return (
    <div className="screen scroll home">
      <header className="home-head">
        <h1>Mental Math</h1>
      </header>

      <section className="home-numbers" aria-label="Scores">
        <div>
          <div className="big-number">{summary.best ?? '–'}</div>
          <div className="muted small">best</div>
        </div>
        <div>
          <div className="big-number">{summary.last10Avg !== null ? summary.last10Avg.toFixed(1) : '–'}</div>
          <div className="muted small">avg of last 10</div>
        </div>
      </section>

      <section className="home-chart" aria-label="Score history">
        <h2 className="small muted">Scores</h2>
        {summary.history.length > 0 ? (
          <ScoreChart history={summary.history} />
        ) : (
          <p className="muted small">{loaded ? 'Play a round to see your scores here.' : ' '}</p>
        )}
      </section>

      <nav className="home-actions">
        <button type="button" className="btn btn-primary btn-big" onClick={onStart}>
          Start <span className="kbd-hint">Enter</span>
        </button>
        <button type="button" className="btn btn-big" disabled={!drillTags} onClick={() => drillTags && onDrill(drillTags)}>
          Drill slowest 3
        </button>
        {!drillTags && loaded && <p className="muted small center">Drill unlocks once 3 trick types have 3 answers each. You can also pick types in Stats.</p>}
        <button type="button" className="btn btn-big" onClick={onStats}>
          Stats
        </button>
      </nav>

      <footer className="home-sync">{syncLine}</footer>
    </div>
  );
}
