import { useCallback, useEffect, useRef, useState } from 'react';
import { HINT_MS, ROUND_MS } from '../core/config.ts';
import { drillSource } from '../core/drill.ts';
import { standardSource } from '../core/generator.ts';
import { newRoundId } from '../core/ids.ts';
import { buildRound, RoundSession, type AnsweredQuestion } from '../core/session.ts';
import type { TagId } from '../core/types.ts';
import { appData, useAppData } from './data.ts';
import { DrillStart } from './screens/DrillStart.tsx';
import { Game, type Run } from './screens/Game.tsx';
import { Home } from './screens/Home.tsx';
import { Review } from './screens/Review.tsx';
import { SyncLine } from './components/SyncLine.tsx';
import { Stats } from './screens/Stats.tsx';
import { SyncScreen } from './screens/Sync.tsx';
import { getDeviceId, startSyncTriggers } from './sync.ts';

type Screen =
  | { name: 'home' }
  | { name: 'stats' }
  | { name: 'sync' }
  | { name: 'drill'; tags: TagId[] }
  | { name: 'game'; run: Run }
  | { name: 'review'; run: Run; answered: readonly AnsweredQuestion[] };

/** Round length; `?dur=15` shortens it in development builds only (PLAN.md 8). */
function roundDurationMs(): number {
  if (import.meta.env.DEV) {
    const dur = Number(new URLSearchParams(location.search).get('dur'));
    if (dur > 0) return dur * 1000;
  }
  return ROUND_MS;
}

function newRun(mode: 's' | 'd', tags: readonly TagId[] | null): Run {
  const source = mode === 'd' && tags ? drillSource(tags, Math.random) : standardSource(Math.random);
  const session = new RoundSession({ source, durationMs: roundDurationMs(), hintAfterMs: mode === 'd' ? HINT_MS : null });
  session.start(performance.now());
  return { session, mode, tags, startedAt: Date.now() };
}

export function App() {
  const data = useAppData();
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const finished = useRef(new WeakSet<Run>());

  useEffect(() => {
    // local rounds first, then sync (which needs them to know what is new)
    void appData.init().then(startSyncTriggers);
  }, []);

  const goHome = useCallback(() => setScreen({ name: 'home' }), []);
  const play = useCallback((mode: 's' | 'd', tags: readonly TagId[] | null = null) => setScreen({ name: 'game', run: newRun(mode, tags) }), []);

  const onFinish = useCallback((run: Run) => {
    if (finished.current.has(run)) return;
    finished.current.add(run);
    const { answered } = run.session.getSnapshot();
    if (answered.length > 0) {
      void appData.addLocal(
        buildRound({ id: newRoundId(), startedAt: run.startedAt, deviceId: getDeviceId(), mode: run.mode, answered }),
      );
    }
    setScreen({ name: 'review', run, answered });
  }, []);

  const onAbort = useCallback((run: Run) => {
    run.session.abort();
    setScreen((s) => (s.name === 'game' && s.run === run ? { name: 'home' } : s));
  }, []);

  switch (screen.name) {
    case 'home':
      return (
        <Home
          rounds={data.rounds}
          loaded={data.loaded}
          onStart={() => play('s')}
          onDrill={(tags) => setScreen({ name: 'drill', tags })}
          onStats={() => setScreen({ name: 'stats' })}
          syncLine={<SyncLine onOpen={() => setScreen({ name: 'sync' })} />}
        />
      );
    case 'sync':
      return <SyncScreen onBack={goHome} />;
    case 'stats':
      return <Stats rounds={data.rounds} onBack={goHome} onDrill={(tags) => setScreen({ name: 'drill', tags })} />;
    case 'drill':
      return <DrillStart tags={screen.tags} rounds={data.rounds} onStart={() => play('d', screen.tags)} onBack={goHome} />;
    case 'game':
      return <Game key={screen.run.startedAt} run={screen.run} onFinish={onFinish} onAbort={onAbort} />;
    case 'review': {
      const { run } = screen;
      return <Review answered={screen.answered} mode={run.mode} onAgain={() => play(run.mode, run.tags)} onHome={goHome} />;
    }
  }
}
