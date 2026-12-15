// Stage 3 app shell: Home, Run, Results, Stats, Settings, all local (no network).
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { FinishedRun } from './run/RunScreen';
import { replay, summarize } from './game/replay';
import { dailyNumber, dayCentral, placeholderDailySeed } from './game/daily';
import { applyVolumes, unlockAudio } from './run/audio';
import { loadSettings, saveSettings, type Settings } from './lib/settings';
import { addGuestRun, guestDailyFor, loadGuest, type GuestData, type GuestRun } from './lib/guestStore';
import { comboThresholdFrom } from './lib/stats';
import { Home } from './screens/Home';
import { Results } from './screens/Results';
import { Stats } from './screens/Stats';
import { SettingsScreen } from './screens/Settings';

// The run screen pulls in PixiJS; load it only when a run is about to start.
const RunScreen = lazy(() => import('./run/RunScreen').then((m) => ({ default: m.RunScreen })));
const preloadRun = () => void import('./run/RunScreen');

type RunSpec = { mode: 'standard' | 'daily'; seed: number; dailyDay?: string; dailyNumber?: number; startedAt: number };
type Screen =
  | { name: 'home' }
  | { name: 'run'; spec: RunSpec }
  | { name: 'results'; runId: string }
  | { name: 'stats' }
  | { name: 'settings' };

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const PAGES = ['stats', 'settings'] as const;
const screenFromHash = (): Screen => {
  const h = location.hash.slice(1);
  return (PAGES as readonly string[]).includes(h) ? { name: h as 'stats' | 'settings' } : { name: 'home' };
};

export default function App() {
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [guest, setGuest] = useState<GuestData>(() => loadGuest());

  useEffect(() => {
    try { localStorage.removeItem('peeled:v1:comboBase'); } catch { /* stage 2 leftover */ }
    // Fetch the game code soon after load, so a run still starts if the connection drops.
    const t = setTimeout(preloadRun, 1200);
    const onHash = () => setScreen((s) => (s.name === 'run' ? s : screenFromHash()));
    addEventListener('hashchange', onHash);
    return () => { clearTimeout(t); removeEventListener('hashchange', onHash); };
  }, []);

  const go = (name: 'home' | 'stats' | 'settings') => {
    const hash = name === 'home' ? '' : `#${name}`;
    if (location.hash !== hash) history.pushState(null, '', hash || location.pathname);
    setScreen({ name } as Screen);
  };

  const update = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    applyVolumes(next);
  };

  const today = dayCentral();
  const todaysDaily = guestDailyFor(guest, today);

  const start = (spec: Omit<RunSpec, 'startedAt'>) => {
    unlockAudio(settings); // must run synchronously inside the tap
    setScreen({ name: 'run', spec: { ...spec, startedAt: Date.now() } });
  };
  const playStandard = () => start({ mode: 'standard', seed: randomSeed() });
  const playDaily = () => {
    if (todaysDaily) { setScreen({ name: 'results', runId: todaysDaily.id }); return; }
    // The streak day is the day the run started (§4).
    start({ mode: 'daily', seed: placeholderDailySeed(today), dailyDay: today, dailyNumber: dailyNumber(today) });
  };

  const spec = screen.name === 'run' ? screen.spec : null;
  const onDone = useCallback((f: FinishedRun) => {
    if (!spec) return;
    const r = replay(f.genVersion, f.seed, f.log);
    const run: GuestRun = {
      id: crypto.randomUUID(), mode: spec.mode, genVersion: f.genVersion, seed: f.seed, keyLog: f.log,
      device: f.device ?? 'keyboard', playedAt: Date.now(), score: r.score, summary: summarize(r),
      bestCombo: f.bestCombo, meanMs: r.solves.length ? r.solves.reduce((a, s) => a + s.ms, 0) / r.solves.length : null,
      ...(spec.mode === 'daily' ? { dailyDay: spec.dailyDay, dailyNumber: spec.dailyNumber } : {}),
    };
    setGuest(addGuestRun(run));
    setScreen({ name: 'results', runId: run.id });
  }, [spec]);

  const comboMs = useMemo(() => comboThresholdFrom(guest.runs), [guest.runs]);

  const homeEl = (
    <Home guest={guest} todaysDaily={todaysDaily} onPlay={playStandard} onDaily={playDaily}
      onOpenRun={(id) => setScreen({ name: 'results', runId: id })} onStats={() => go('stats')} onSettings={() => go('settings')} preload={preloadRun} />
  );

  switch (screen.name) {
    case 'run':
      return (
        <Suspense fallback={<p className="loading">Loading the dojo…</p>}>
          <RunScreen key={screen.spec.startedAt} seed={screen.spec.seed} settings={settings}
            comboThresholdMs={comboMs} onDone={onDone} />
        </Suspense>
      );
    case 'results': {
      const run = guest.runs.find((r) => r.id === screen.runId);
      if (!run) return homeEl;
      return <Results run={run} allRuns={guest.runs} settings={settings} onAgain={playStandard} onHome={() => go('home')} />;
    }
    case 'stats':
      return <Stats runs={guest.runs} onBack={() => go('home')} />;
    case 'settings':
      return <SettingsScreen settings={settings} update={update} onBack={() => go('home')} />;
    default:
      return homeEl;
  }
}
