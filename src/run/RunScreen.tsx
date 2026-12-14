// Stage 1: plain-HTML run screen. Stage 2 replaces the drawing with PixiJS; the controller stays.
// Per-frame values (timer, problem, buffer) are written straight to the DOM so the next problem
// is on screen in the same frame as the solving keystroke (§3.4, §10.2).
import { useEffect, useRef, useState } from 'react';
import { RunController, type Phase } from './runController';
import { GEN_VERSION } from '../game/problems';
import type { KeyLog } from '../game/engine';

export interface FinishedRun {
  seed: number; genVersion: number; log: KeyLog;
  localScore: number; replayScore: number; finalScore: number;
}

export function RunScreen({ seed, onDone }: { seed: number; onDone: (r: FinishedRun) => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const problemEl = useRef<HTMLDivElement>(null);
  const bufferEl = useRef<HTMLDivElement>(null);
  const timerEl = useRef<HTMLDivElement>(null);
  const scoreEl = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const run = new RunController({ genVersion: GEN_VERSION, seed });
    const draw = () => {
      const e = run.engine;
      if (run.phase === 'running') {
        problemEl.current!.textContent = `${e.problem.text} =`;
        bufferEl.current!.textContent = e.buffer || ' ';
      }
      scoreEl.current!.textContent = String(e.solves.length);
    };

    const offPhase = run.onPhase(() => {
      setPhase(run.phase);
      if (run.phase === 'results' && run.results) {
        onDone({ seed, genVersion: GEN_VERSION, log: run.log, ...run.results });
      }
    });

    let raf = 0;
    const loop = (now: number) => {
      run.frame(now);
      if (run.phase === 'countdown') {
        problemEl.current!.textContent = String(Math.ceil(run.countdownLeft(now) / 1000));
      } else {
        draw();
      }
      timerEl.current!.textContent = String(Math.ceil(run.timeLeft(now) / 1000));
      if (run.phase === 'countdown' || run.phase === 'running') raf = requestAnimationFrame(loop);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key === 'Backspace' ? 'B' : ev.key;
      if (k !== 'B' && !(k.length === 1 && k >= '0' && k <= '9')) return;
      ev.preventDefault();
      run.key(ev.timeStamp, k, 'keyboard');
      draw();
    };

    window.addEventListener('keydown', onKey);
    raf = requestAnimationFrame((now) => { run.beginCountdown(now); loop(now); });
    return () => {
      offPhase();
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [seed, onDone]);

  return (
    <div className="run" data-phase={phase}>
      <div className="hud">
        <div>Time <span ref={timerEl} data-testid="timer">120</span></div>
        <div>Score <span ref={scoreEl} data-testid="score">0</span></div>
      </div>
      <div className="plate" ref={problemEl} data-testid="problem">3</div>
      <div className="buffer" ref={bufferEl} data-testid="buffer">&nbsp;</div>
      {phase === 'countdown' && <p className="hint">Type answers with the number keys. No Enter needed.</p>}
      {(phase === 'ending' || phase === 'submitting') && <p className="hint">Checking…</p>}
    </div>
  );
}
