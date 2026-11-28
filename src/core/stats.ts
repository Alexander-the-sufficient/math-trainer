import { CATALOG, type TagInfo } from './catalog.ts';
import { tagOf } from './method.ts';
import { inRange } from './question.ts';
import { answerQuestion, type Round, type TagId } from './types.ts';

/** Averages use each trick type's latest answers only, so a fixed type drops down the list. */
export const RECENT_WINDOW = 20;
/** A type is ranked (and can be auto-drilled) once it has this many answers. */
export const MIN_RANKED = 3;
/** The trend needs at least this many answers in the earlier window. */
export const TREND_MIN_EARLIER = 10;
/** Relative change needed to call a trend faster or slower. */
export const TREND_THRESHOLD = 0.05;
/** How many types the default drill picks. */
export const DRILL_TAGS = 3;

export type Trend = 'faster' | 'slower' | null;

export interface TagStat {
  readonly info: TagInfo;
  /** total answers of this type */
  readonly n: number;
  /** mean ms of the latest RECENT_WINDOW answers; null with no answers */
  readonly avgMs: number | null;
  readonly trend: Trend;
  readonly ranked: boolean;
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function byTime(rounds: readonly Round[]): Round[] {
  return [...rounds].sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** Answer times per trick type, oldest first, from all rounds of all devices and both modes. */
export function timesByTag(rounds: readonly Round[]): Map<TagId, number[]> {
  const out = new Map<TagId, number[]>();
  for (const r of byTime(rounds)) {
    for (const ans of r.a) {
      const q = answerQuestion(ans);
      if (!q || !inRange(q)) continue;
      const tag = tagOf(q);
      let list = out.get(tag);
      if (!list) out.set(tag, (list = []));
      list.push(ans[3]);
    }
  }
  return out;
}

export function trendOf(times: readonly number[]): Trend {
  const recent = times.slice(-RECENT_WINDOW);
  const earlier = times.slice(-2 * RECENT_WINDOW, -RECENT_WINDOW);
  if (recent.length < RECENT_WINDOW || earlier.length < TREND_MIN_EARLIER) return null;
  const change = mean(recent) / mean(earlier) - 1;
  if (change < -TREND_THRESHOLD) return 'faster';
  if (change > TREND_THRESHOLD) return 'slower';
  return null;
}

/**
 * Stats for every trick type: ranked types slowest first, then unranked ones
 * in catalog order (PLAN.md 6.3, 7).
 */
export function tagStats(rounds: readonly Round[]): TagStat[] {
  const times = timesByTag(rounds);
  const stats = CATALOG.map((info): TagStat => {
    const ts = times.get(info.tag) ?? [];
    return {
      info,
      n: ts.length,
      avgMs: ts.length ? mean(ts.slice(-RECENT_WINDOW)) : null,
      trend: trendOf(ts),
      ranked: ts.length >= MIN_RANKED,
    };
  });
  const ranked = stats.filter((s) => s.ranked).sort((x, y) => y.avgMs! - x.avgMs!);
  return [...ranked, ...stats.filter((s) => !s.ranked)];
}

/** The default drill: the 3 slowest ranked types, or null until 3 types are ranked. */
export function defaultDrillTags(stats: readonly TagStat[]): TagId[] | null {
  const ranked = stats.filter((s) => s.ranked).sort((x, y) => y.avgMs! - x.avgMs!);
  if (ranked.length < DRILL_TAGS) return null;
  return ranked.slice(0, DRILL_TAGS).map((s) => s.info.tag);
}

export interface ScoreSummary {
  readonly best: number | null;
  readonly last10Avg: number | null;
  /** standard-round scores, oldest first */
  readonly history: readonly { t: number; score: number }[];
}

/** Best score, average of the last 10 and score history: standard rounds only. */
export function scoreSummary(rounds: readonly Round[]): ScoreSummary {
  const history = byTime(rounds)
    .filter((r) => r.mode === 's')
    .map((r) => ({ t: r.t, score: r.a.length }));
  if (history.length === 0) return { best: null, last10Avg: null, history };
  return {
    best: Math.max(...history.map((h) => h.score)),
    last10Avg: mean(history.slice(-10).map((h) => h.score)),
    history,
  };
}
