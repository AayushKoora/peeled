// App shell: Home, Run, Results, Stats, Settings, plus sign-in (Stage 4). Guests play fully
// offline; signed-in runs start and finish through /api/* and the server's score is final.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FinishedRun } from './run/RunScreen';
import type { Submitter } from './run/runController';
import { replay, summarize } from './game/replay';
import { dayCentral } from './game/daily';
import { GEN_VERSION } from './game/problems';
import { applyVolumes, unlockAudio } from './run/audio';
import { loadSettings, saveSettings, type Settings } from './lib/settings';
import { addGuestRun, guestDailyFor, loadGuest, type GuestData, type GuestRun } from './lib/guestStore';
import { comboThresholdFrom } from './lib/stats';
import { useAccount, type AccountRun } from './lib/account';
import { api, RetryableError, type StartRunResult, type StreakView, type SubmitRunResult } from './lib/api';
import { getDailyInfo, peekDailyInfo } from './lib/dailyInfo';
import { CONFIG } from './lib/config';
import { Home } from './screens/Home';
import { Results, type ServerResult } from './screens/Results';
import { Stats } from './screens/Stats';
import { SettingsScreen } from './screens/Settings';
import { AuthConfirm, guestImportPending, ImportOffer, PickUsername, SignIn } from './screens/Account';

// The run screen pulls in PixiJS; load it only when a run is about to start.
const RunScreen = lazy(() => import('./run/RunScreen').then((m) => ({ default: m.RunScreen })));
const preloadRun = () => void import('./run/RunScreen');

type RunSpec = {
  mode: 'standard' | 'daily'; seed: number; genVersion: number; dailyDay?: string; dailyNumber?: number;
  startedAt: number; runId?: string; // runId = a server run (signed in)
  comboMs: number;   // frozen at start, so an account refresh mid-run can't restart the scene
  offline?: boolean; // signed in but the server was unreachable: saved on this device only
};
type Screen =
  | { name: 'home' }
  | { name: 'run'; spec: RunSpec }
  | { name: 'results'; runId: string }
  | { name: 'stats' }
  | { name: 'settings' }
  | { name: 'signin' };

/** A run just finished on this device (guest, or signed-in with the server's verdict). */
type ShownRun = { run: GuestRun; server?: ServerResult };

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const PAGES = ['stats', 'settings', 'signin'] as const;
type Page = (typeof PAGES)[number];
const screenFromHash = (): Screen => {
  const h = location.hash.slice(1);
  return (PAGES as readonly string[]).includes(h) ? { name: h as Page } : { name: 'home' };
};
const meanMsOf = (r: ReturnType<typeof replay>) => (r.solves.length ? r.solves.reduce((a, s) => a + s.ms, 0) / r.solves.length : null);

export default function App() {
  if (location.pathname === '/auth/confirm') return <AuthConfirm onDone={() => location.replace('/')} />;
  return <Main />;
}

function Main() {
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [guest, setGuest] = useState<GuestData>(() => loadGuest());
  const { account, refresh, signOut } = useAccount();
  const [shown, setShown] = useState<ShownRun | null>(null);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState('');
  const [importSkipped, setImportSkipped] = useState(false);
  const serverResult = useRef<SubmitRunResult | null>(null);

  useEffect(() => {
    try { localStorage.removeItem('peeled:v1:comboBase'); } catch { /* stage 2 leftover */ }
    // Fetch the game code soon after load, so a run still starts if the connection drops.
    const t = setTimeout(preloadRun, 1200);
    void getDailyInfo(); // warm today's Daily so it can start offline later
    const onHash = () => setScreen((s) => (s.name === 'run' ? s : screenFromHash()));
    addEventListener('hashchange', onHash);
    return () => { clearTimeout(t); removeEventListener('hashchange', onHash); };
  }, []);

  const go = (name: 'home' | Page) => {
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

  const signedIn = account.status === 'ready';
  const runs: GuestRun[] = signedIn ? account.runs : guest.runs;
  const today = dayCentral();
  const todaysDaily = signedIn ? account.runs.find((r) => r.mode === 'daily' && r.dailyDay === today) : guestDailyFor(guest, today);
  const streak: StreakView | null = signedIn ? account.streak : null;

  const begin = (spec: Omit<RunSpec, 'startedAt' | 'comboMs'>) => {
    serverResult.current = null;
    setNotice('');
    setScreen({ name: 'run', spec: { ...spec, comboMs: comboThresholdFrom(runs), startedAt: Date.now() } });
  };

  /** Signed in: ask the server for a run row first (spends a Daily attempt). */
  const startServerRun = async (mode: 'standard' | 'daily') => {
    setStarting(true);
    setNotice('');
    try {
      const r = await api<StartRunResult>('start-run', { mode });
      if (r.ok) {
        const d = r.data;
        begin({ mode: d.mode, seed: d.seed, genVersion: d.genVersion, runId: d.runId,
          ...(d.dailyDay ? { dailyDay: d.dailyDay, dailyNumber: d.dailyNumber ?? undefined } : {}) });
        return;
      }
      if (r.error === 'needs_username') { await refresh(); return; }
      if (r.error === 'already_played') {
        await refresh();
        const status = String(r.body.status ?? '');
        setNotice(status === 'rejected'
          ? 'You’ve used today’s Daily. That run didn’t pass the checks, so it isn’t counted.'
          : `You’ve already played today’s Daily (score ${String(r.body.score ?? '?')}).`);
        return;
      }
      if (r.error === 'too_many_runs') { setNotice('That’s a lot of runs this hour. Take a short break and try again.'); return; }
      setNotice('Couldn’t start a run. Try again.');
    } catch (e) {
      if (!(e instanceof RetryableError)) throw e;
      if (mode === 'standard') {
        // Offline: play anyway, saved on this device only.
        begin({ mode: 'standard', seed: randomSeed(), genVersion: GEN_VERSION, offline: true });
      } else {
        setNotice('Can’t reach Peeled. A signed-in Daily needs a connection to start.');
      }
    } finally {
      setStarting(false);
    }
  };

  const playStandard = () => {
    unlockAudio(settings); // must run synchronously inside the tap
    if (signedIn) void startServerRun('standard');
    else begin({ mode: 'standard', seed: randomSeed(), genVersion: GEN_VERSION });
  };

  const playDaily = async () => {
    unlockAudio(settings);
    if (todaysDaily) { openRun(todaysDaily.id); return; }
    if (signedIn) { void startServerRun('daily'); return; }
    // Guest Daily: the public daily-info seed (cached per day), not ranked. The streak day is
    // the day the run started (§4).
    const info = peekDailyInfo() ?? (setStarting(true), await getDailyInfo());
    setStarting(false);
    if (!info) { setNotice('Can’t load today’s Daily. Check your connection and try again.'); return; }
    begin({ mode: 'daily', seed: info.seed, genVersion: GEN_VERSION, dailyDay: info.day, dailyNumber: info.number });
  };

  const openRun = (id: string) => {
    const run = runs.find((r) => r.id === id);
    if (!run) return;
    setShown({ run, server: 'status' in run ? { status: (run as AccountRun).status } : undefined });
    setScreen({ name: 'results', runId: id });
  };

  const spec = screen.name === 'run' ? screen.spec : null;
  const runId = spec?.runId;

  const submit = useMemo<Submitter | undefined>(() => {
    if (!runId) return undefined;
    return async (log, device) => {
      const r = await api<SubmitRunResult>('submit-run', {
        runId, keyLog: log, device: device ?? 'keyboard', clientVersion: CONFIG.version,
      }, { keepalive: true });
      if (r.ok) { serverResult.current = r.data; return { score: r.data.score }; }
      if (r.error === 'invalid_session' || r.error === 'sign_in_required') throw new RetryableError(r.error);
      // run_not_found / expired / bad request: retrying won't help. Show the local score, marked.
      serverResult.current = null;
      console.error('submit-run', r.status, r.error);
      return { score: -1 };
    };
  }, [runId]);

  const onDone = useCallback((f: FinishedRun) => {
    if (!spec) return;
    const r = replay(f.genVersion, f.seed, f.log);
    const base: GuestRun = {
      id: crypto.randomUUID(), mode: spec.mode, genVersion: f.genVersion, seed: f.seed, keyLog: f.log,
      device: f.device ?? 'keyboard', playedAt: Date.now(), score: r.score, summary: summarize(r),
      bestCombo: f.bestCombo, meanMs: meanMsOf(r),
      ...(spec.mode === 'daily' ? { dailyDay: spec.dailyDay, dailyNumber: spec.dailyNumber } : {}),
    };
    if (spec.runId) {
      const s = serverResult.current;
      const run = { ...base, id: s?.runId ?? spec.runId, score: s?.score ?? r.score };
      setShown({ run, server: s ? { status: s.status, percentile: s.percentile, players: s.players, streak: s.streak }
        : { status: 'error' } });
      void refresh();
      setScreen({ name: 'results', runId: run.id });
      return;
    }
    setGuest(addGuestRun(base));
    setShown({ run: base, server: spec.offline ? { status: 'offline' } : undefined });
    setScreen({ name: 'results', runId: base.id });
  }, [spec, refresh]);

  // Account steps that come before anything else (§12.1: username, then optional import).
  if (account.status === 'needsUsername' && screen.name !== 'run') {
    return <PickUsername suggestion={guest.name} onDone={() => void refresh()} onSignOut={() => void signOut()} />;
  }
  if (signedIn && !account.profile.guest_imported_at && !importSkipped && guestImportPending(guest) && screen.name !== 'run') {
    return <ImportOffer guest={guest} onDone={() => { setImportSkipped(true); setGuest(loadGuest()); void refresh(); }} />;
  }

  const homeEl = (
    <Home runs={runs} todaysDaily={todaysDaily} onPlay={playStandard} onDaily={() => void playDaily()}
      onOpenRun={openRun} onStats={() => go('stats')} onSettings={() => go('settings')} preload={preloadRun}
      account={account} guestName={guest.name} streak={streak} starting={starting}
      notice={notice} onSignIn={() => go('signin')} />
  );

  switch (screen.name) {
    case 'run':
      return (
        <Suspense fallback={<p className="loading">Loading the dojo…</p>}>
          <RunScreen key={screen.spec.startedAt} seed={screen.spec.seed} genVersion={screen.spec.genVersion}
            settings={settings} comboThresholdMs={screen.spec.comboMs} submit={submit} onDone={onDone} />
        </Suspense>
      );
    case 'results': {
      if (!shown || shown.run.id !== screen.runId) return homeEl;
      return <Results run={shown.run} server={shown.server} allRuns={runs} settings={settings}
        shareCode={signedIn ? account.profile.share_code : null}
        onAgain={playStandard} onHome={() => go('home')} />;
    }
    case 'stats':
      return <Stats runs={runs} onBack={() => go('home')} />;
    case 'settings':
      return <SettingsScreen settings={settings} update={update} onBack={() => go('home')}
        account={account} onRenamed={() => void refresh()} onSignOut={() => void signOut().then(() => go('home'))} />;
    case 'signin':
      if (account.status === 'off') return homeEl;
      if (account.status !== 'signedOut' && account.status !== 'loading') { queueMicrotask(() => go('home')); return homeEl; }
      return <SignIn onBack={() => go('home')} onSignedIn={() => { void refresh().then(() => go('home')); }} />;
    default:
      return homeEl;
  }
}
