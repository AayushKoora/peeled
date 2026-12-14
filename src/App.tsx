// Stage 1 shell: Home → Run → Results, all plain HTML. Real screens arrive in stage 3.
import { useCallback, useMemo, useState } from 'react';
import { RunScreen, type FinishedRun } from './run/RunScreen';
import { replay, summarize } from './game/replay';
import { judgeRun } from './game/anticheat';

type Screen =
  | { name: 'home' }
  | { name: 'run'; seed: number; startedAtMs: number }
  | { name: 'results'; run: FinishedRun; startedAtMs: number; endedAtMs: number };

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [seedText, setSeedText] = useState('');

  const play = () => {
    const typed = Number(seedText);
    const seed = seedText.trim() !== '' && Number.isInteger(typed) && typed >= 0 && typed <= 0xffffffff
      ? typed : randomSeed();
    setScreen({ name: 'run', seed, startedAtMs: Date.now() });
  };

  const startedAtMs = screen.name === 'run' ? screen.startedAtMs : 0;
  const onDone = useCallback((run: FinishedRun) => {
    setScreen({ name: 'results', run, startedAtMs, endedAtMs: Date.now() });
  }, [startedAtMs]);

  if (screen.name === 'run') return <RunScreen key={screen.seed} seed={screen.seed} onDone={onDone} />;
  if (screen.name === 'results') return <Results {...screen} onHome={() => setScreen({ name: 'home' })} onAgain={play} />;

  return (
    <main className="home">
      <h1>Peeled</h1>
      <p>120 seconds. Type each answer; it slices itself when it's right.</p>
      <button className="big" onClick={play} autoFocus>Play</button>
      <details>
        <summary>Testing</summary>
        <label>Seed (blank = random) <input value={seedText} inputMode="numeric"
          onChange={(e) => setSeedText(e.target.value)} /></label>
      </details>
    </main>
  );
}

function Results({ run, startedAtMs, endedAtMs, onHome, onAgain }: {
  run: FinishedRun; startedAtMs: number; endedAtMs: number; onHome: () => void; onAgain: () => void;
}) {
  const { r, summary, verdict } = useMemo(() => {
    const r = replay(run.genVersion, run.seed, run.log);
    const verdict = judgeRun(r, { device: 'keyboard', startedAtMs, serverNowMs: endedAtMs });
    return { r, summary: summarize(r), verdict };
  }, [run, startedAtMs, endedAtMs]);
  const match = run.localScore === run.replayScore;

  return (
    <main className="results">
      <h1 data-testid="final-score">{run.finalScore}</h1>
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
      <p className="muted">{r.solves.length} solves replayed from {run.log.length} keystrokes.</p>
    </main>
  );
}
