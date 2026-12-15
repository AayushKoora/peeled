// Stage 2 run screen: PixiJS canvas for the run, HTML number pad on phones.
// One requestAnimationFrame loop drives the controller and then renders, so a solve's
// next problem is drawn in the very next frame (§3.4, §10.2).
import { useEffect, useRef, useState } from 'react';
import { RunController, type Phase, type Submitter } from './runController';
import { RunScene } from './pixi/scene';
import { NumberPad } from './NumberPad';
import { comboSolve, createCombo } from './combo';
import { playCountdown, playSlice, playTick, playTier, playWrong, startMusic, stopMusic } from './audio';
import { GEN_VERSION } from '../game/problems';
import type { InputDevice, KeyLog } from '../game/engine';
import { prefersReducedMotion, type Settings } from '../lib/settings';

export interface FinishedRun {
  seed: number; genVersion: number; log: KeyLog; device: InputDevice | null;
  localScore: number; replayScore: number; finalScore: number; bestCombo: number;
}

const usePad = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function RunScreen({ seed, genVersion = GEN_VERSION, settings, comboThresholdMs, submit, onDone }: {
  seed: number; genVersion?: number; settings: Settings; comboThresholdMs: number;
  /** Signed-in runs: sends the log to submit-run (retried until acknowledged). */
  submit?: Submitter;
  onDone: (r: FinishedRun) => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [failed, setFailed] = useState(false);
  const [showPad] = useState(usePad);
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const padKey = useRef<(k: string, ts: number) => void>(() => {});

  useEffect(() => {
    let disposed = false;
    let scene: RunScene | null = null;
    let raf = 0;
    const run = new RunController({ genVersion, seed, submit });
    const combo = createCombo(comboThresholdMs);
    let lastCount = -1;

    const announce = () => { if (live.current) live.current.textContent = `${run.engine.problem.text} equals`; };

    const offPhase = run.onPhase(() => {
      setPhase(run.phase);
      if (run.phase === 'running') { void startMusic(); }
      if (run.phase === 'ending') stopMusic();
      if (run.phase === 'results' && run.results) {
        onDone({ seed, genVersion, log: run.log, device: run.device, bestCombo: combo.best, ...run.results });
      }
    });

    const press = (key: string, ts: number, device: InputDevice) => {
      if (!scene || run.phase !== 'running') return;
      const before = run.engine.wrong;
      const solved = run.key(ts, key, device);
      if (solved) {
        const now = performance.now();
        scene.slice(now);
        scene.showProblem(run.engine.problem.text, now);
        scene.setScore(run.engine.solves.length);
        const up = comboSolve(combo, solved.ms);
        scene.setCombo(combo.count, up, now);
        playSlice(0.9 + Math.random() * 0.25);
        if (up) playTier();
        announce();
      } else {
        scene.setBuffer(run.engine.buffer);
        if (run.engine.wrong > before) { scene.wrong(); playWrong(); }
      }
    };
    padKey.current = (k, ts) => press(k, ts, 'touch');

    const onKey = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key === 'Backspace' ? 'B' : ev.key;
      if (k !== 'B' && !(k.length === 1 && k >= '0' && k <= '9')) return;
      ev.preventDefault();
      press(k, ev.timeStamp, 'keyboard');
    };

    const loop = (now: number) => {
      if (!scene) return;
      const was = run.phase;
      run.frame(now);
      if (run.phase === 'countdown') {
        const n = Math.ceil(run.countdownLeft(now) / 1000);
        if (n !== lastCount) { lastCount = n; scene.showCountdown(n); playCountdown(false); }
      } else if (was === 'countdown' && run.phase === 'running') {
        scene.showProblem(run.engine.problem.text, now); // this frame is t = 0
        playCountdown(true);
        announce();
      }
      const left = run.phase === 'countdown' ? 120_000 : run.timeLeft(now);
      if (scene.setTime(left) && run.phase === 'running') playTick(left <= 5000);
      scene.render(now, run.phase === 'running' ? left : 0);
      if (run.phase === 'countdown' || run.phase === 'running') raf = requestAnimationFrame(loop);
    };

    RunScene.create(host.current!, { settings, reducedMotion: prefersReducedMotion(settings) })
      .then((s) => {
        if (disposed) { s.destroy(); return; }
        scene = s;
        window.addEventListener('keydown', onKey);
        raf = requestAnimationFrame((now) => { run.beginCountdown(now - 1); loop(now); });
      })
      .catch((e) => { console.error(e); if (!disposed) setFailed(true); });

    return () => {
      disposed = true;
      offPhase();
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      stopMusic();
      scene?.destroy();
    };
    }, [seed, genVersion, settings, comboThresholdMs, submit, onDone]);

  return (
    <div className={`run-screen${showPad ? ' with-pad' : ''}`} data-phase={phase}>
      <div className="stage" ref={host} data-testid="stage" />
      <div className="sr-only" aria-live="polite" ref={live} />
      {failed && <p className="run-error">This browser couldn't start the game graphics. Try another browser.</p>}
      {(phase === 'ending' || phase === 'submitting') && <p className="checking">{submit ? 'Saving your run…' : 'Checking…'}</p>}
      {showPad && <NumberPad onKey={(k, ts) => padKey.current(k, ts)} />}
    </div>
  );
}

