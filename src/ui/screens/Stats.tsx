import { useMemo, useState } from 'react';
import { MIN_RANKED, tagStats } from '../../core/stats.ts';
import type { Round, TagId } from '../../core/types.ts';
import { fmtSec } from '../time.ts';

export function Stats({
  rounds,
  onBack,
  onDrill,
}: {
  rounds: readonly Round[];
  onBack: () => void;
  onDrill: (tags: TagId[]) => void;
}) {
  const stats = useMemo(() => tagStats(rounds), [rounds]);
  const [selected, setSelected] = useState<ReadonlySet<TagId>>(new Set());

  const toggle = (tag: TagId) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });

  return (
    <div className="screen scroll stats">
      <header className="screen-head">
        <button type="button" className="back" onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>Trick types</h1>
      </header>
      <p className="muted small">
        Average of the latest 20 answers. Tap rows to pick types for a drill.
      </p>

      <table className="stats-table">
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col" className="num">
              Avg
            </th>
            <th scope="col">Trend</th>
            <th scope="col" className="num">
              Answers
            </th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => {
            const on = selected.has(s.info.tag);
            return (
              <tr
                key={s.info.tag}
                className={`${on ? 'selected' : ''}${s.ranked ? '' : ' unranked'}`}
                role="checkbox"
                aria-checked={on}
                tabIndex={0}
                onClick={() => toggle(s.info.tag)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggle(s.info.tag);
                  }
                }}
              >
                <td>
                  <span className="check" aria-hidden="true">
                    {on ? '✓' : ''}
                  </span>
                  {s.info.label}
                </td>
                <td className="num">{s.ranked && s.avgMs !== null ? fmtSec(s.avgMs) : <span className="muted small">not enough data</span>}</td>
                <td>
                  {s.trend === 'faster' && <span className="trend trend-faster">↓ faster</span>}
                  {s.trend === 'slower' && <span className="trend trend-slower">↑ slower</span>}
                </td>
                <td className="num muted">{s.n}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">A type needs {MIN_RANKED} answers to be ranked; trends appear after 30.</p>

      <footer className="actions sticky-actions">
        <button type="button" className="btn btn-primary" disabled={selected.size === 0} onClick={() => onDrill([...selected])}>
          Drill selected{selected.size ? ` (${selected.size})` : ''}
        </button>
        {selected.size > 0 && (
          <button type="button" className="btn" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        )}
      </footer>
    </div>
  );
}
