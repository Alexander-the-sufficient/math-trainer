import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

interface Point {
  readonly t: number;
  readonly score: number;
}

const H = 120;
const PAD = { top: 12, right: 36, bottom: 12, left: 30 };

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Standard-round scores over time: one line, end value labelled, crosshair + tooltip on hover/touch. */
export function ScoreChart({ history }: { history: readonly Point[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [hover, setHover] = useState<number | null>(null);

  const n = history.length;
  const scores = history.map((h) => h.score);
  let lo = Math.min(...scores);
  let hi = Math.max(...scores);
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (s: number) => PAD.top + (1 - (s - lo) / (hi - lo)) * plotH;

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = n === 1 ? 0 : Math.round(((px - PAD.left) / plotW) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  const ticks = [...new Set([Math.max(...scores), Math.min(...scores)])];
  const last = history[n - 1];
  const path = history.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(h.score).toFixed(1)}`).join('');
  const hv = hover !== null ? history[hover] : null;

  return (
    <div className="chart" ref={ref}>
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={H}
          role="img"
          aria-label={`Scores of ${n} standard rounds, latest ${last.score}, range ${Math.min(...scores)} to ${Math.max(...scores)}`}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((s) => (
            <g key={s}>
              <line className="chart-grid" x1={PAD.left} x2={PAD.left + plotW} y1={y(s)} y2={y(s)} />
              <text className="chart-tick" x={PAD.left - 6} y={y(s)} dy="0.32em" textAnchor="end">
                {s}
              </text>
            </g>
          ))}
          {n > 1 && <path className="chart-line" d={path} />}
          <circle className="chart-dot" cx={x(n - 1)} cy={y(last.score)} r={4} />
          <text className="chart-end" x={x(n - 1) + 8} y={y(last.score)} dy="0.32em">
            {last.score}
          </text>
          {hv && hover !== null && (
            <g>
              <line className="chart-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top - 4} y2={H - PAD.bottom + 4} />
              <circle className="chart-dot chart-dot-hover" cx={x(hover)} cy={y(hv.score)} r={5} />
            </g>
          )}
        </svg>
      )}
      {hv && hover !== null && (
        <div
          className="chart-tip"
          style={{ left: Math.min(Math.max(x(hover), 70), width - 70), top: 0 }}
          role="status"
        >
          <strong>{hv.score}</strong> · round {hover + 1} · {fmtDate(hv.t)}
        </div>
      )}
    </div>
  );
}
