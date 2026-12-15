// Stage 2 shell: Home (with settings) → Run → Results. Real screens arrive in stage 3.
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import type { FinishedRun } from './run/RunScreen';
import { replay, summarize } from './game/replay';
import { judgeRun } from './game/anticheat';
import { applyVolumes, unlockAudio } from './run/audio';
import { loadSettings, saveSettings, type Settings } from './lib/settings';

type Screen =
  | { name: 'home' }
  | { name: 'run'; seed: number; startedAtMs: number }
  | { name: 'results'; run: FinishedRun; startedAtMs: number; endedAtMs: number };

// The run screen pulls in PixiJS; load it only when a run starts.
const RunScreen = lazy(() => import('./run/RunScreen').then((m) => ({ default: m.RunScreen })));
const preloadRun = () => void import('./run/RunScreen');

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [seedText, setSeedText] = useState('');
  const [settings, setSettings] = useState<Settings>(loadSettings);

  const update = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    applyVolumes(next);
  };

  const play = () => {
    unlockAudio(settings); // must run synchronously inside the tap
    const typed = Number(seedText);
    const seed = seedText.trim() !== '' && Number.isInteger(typed) && typed >= 0 && typed <= 0xffffffff
      ? typed : randomSeed();
    setScreen({ name: 'run', seed, startedAtMs: Date.now() });
  };

  const startedAtMs = screen.name === 'run' ? screen.startedAtMs : 0;
  const onDone = useCallback((run: FinishedRun) => {
    setScreen({ name: 'results', run, startedAtMs, endedAtMs: Date.now() });
  }, [startedAtMs]);

  if (screen.name === 'run') {
    return (
      <Suspense fallback={<p className="loading">Loading the dojo…</p>}>
        <RunScreen key={screen.startedAtMs} seed={screen.seed} settings={settings} onDone={onDone} />
      </Suspense>
    );
  }
  if (screen.name === 'results') return <Results {...screen} onHome={() => setScreen({ name: 'home' })} onAgain={play} />;

  return (
    <main className="home">
      <h1>Peeled</h1>
      <p>120 seconds. Type each answer; the fruit slices itself when it's right.</p>
      <button className="big" onClick={play} onPointerEnter={preloadRun} onFocus={preloadRun} autoFocus>Play</button>
      <SettingsPanel settings={settings} update={update} />
      <details>
        <summary>Testing</summary>
        <label>Seed (blank = random) <input value={seedText} inputMode="numeric"
          onChange={(e) => setSeedText(e.target.value)} /></label>
      </details>
    </main>
  );
}

function SettingsPanel({ settings: s, update }: { settings: Settings; update: (p: Partial<Settings>) => void }) {
  return (
    <details className="settings">
      <summary>Settings</summary>
      <label>Motion{' '}
        <select value={s.motion} onChange={(e) => update({ motion: e.target.value as Settings['motion'] })}>
          <option value="auto">Match my device</option>
          <option value="reduced">Reduced</option>
          <option value="full">Full</option>
        </select>
      </label>
      <label>Colours{' '}
        <select value={s.palette} onChange={(e) => update({ palette: e.target.value as Settings['palette'] })}>
          <option value="colorblind">Colour-blind safe (blue/orange)</option>
          <option value="classic">Classic (green/yellow/red)</option>
        </select>
      </label>
      <label><input type="checkbox" checked={s.bigText} onChange={(e) => update({ bigText: e.target.checked })} /> Bigger problem text</label>
      <label>Music <input type="range" min={0} max={1} step={0.05} value={s.musicVolume}
        onChange={(e) => update({ musicVolume: Number(e.target.value) })} /></label>
      <label>Effects <input type="range" min={0} max={1} step={0.05} value={s.sfxVolume}
        onChange={(e) => update({ sfxVolume: Number(e.target.value) })} /></label>
      <label><input type="checkbox" checked={s.muted} onChange={(e) => update({ muted: e.target.checked })} /> Mute</label>
    </details>
  );
}

function Results({ run, startedAtMs, endedAtMs, onHome, onAgain }: {
  run: FinishedRun; startedAtMs: number; endedAtMs: number; onHome: () => void; onAgain: () => void;
}) {
  const { summary, verdict } = useMemo(() => {
    const r = replay(run.genVersion, run.seed, run.log);
    const verdict = judgeRun(r, { device: run.device ?? 'keyboard', startedAtMs, serverNowMs: endedAtMs });
    return { summary: summarize(r), verdict };
  }, [run, startedAtMs, endedAtMs]);
  const match = run.localScore === run.replayScore;

  return (
    <main className="results">
      <h1 data-testid="final-score">{run.finalScore}</h1>
      <p>Best combo {run.bestCombo}× · {run.device === 'touch' ? '📱 touch' : '⌨️ keyboard'}</p>
      <p data-testid="check" className={match ? 'ok' : 'bad'}>
        Live score {run.localScore} · replay of the log {run.replayScore} · {match ? 'match ✓' : 'MISMATCH ✗'}
      </p>
      <p>Seed {run.seed} · {run.log.length} keys · anti-cheat: <b>{verdict.status}</b>
        {verdict.flags.length > 0 && ` (${verdict.flags.join(', ')})`}</p>

      <table>
        <thead><tr><th>Op</th><th>Solved</th><th>Avg</th><th>Wrong</th></tr></thead>
        <tbody>
          {(['+', '-', 'x', '/'] as const).map((op) => (
            <tr key={op}><td>{op}</td><td>{summary.ops[op].n}</td>
              <td>{summary.ops[op].avgMs == null ? '—' : `${(summary.ops[op].avgMs / 1000).toFixed(2)} s`}</td>
              <td>{summary.ops[op].wrong}</td></tr>
          ))}
        </tbody>
      </table>
      {summary.slowest.length > 0 && <>
        <h2>Slowest</h2>
        <ol>{summary.slowest.map((s, i) => <li key={i}>{s.text} — {(s.ms / 1000).toFixed(2)} s</li>)}</ol>
      </>}
      <p className="actions">
        <button className="big" onClick={onAgain} autoFocus>Play again</button>
        <button onClick={onHome}>Home</button>
        <button onClick={() => navigator.clipboard.writeText(JSON.stringify({ seed: run.seed, log: run.log }))}>Copy log</button>
      </p>
    </main>
  );
}
