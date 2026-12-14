import { describe, expect, it } from 'vitest';
import { RunController } from './runController';
import { replay } from '../game/replay';
import { validateKeyLog } from '../game/anticheat';
import { COUNTDOWN_MS, RUN_MS } from '../game/engine';

/** Drives a full run with a fake clock: 60 fps frames, a sloppy typist, and some typos. */
function simulate(seed: number) {
  const run = new RunController({ genVersion: 1, seed });
  const phases: string[] = [];
  run.onPhase(() => phases.push(run.phase));
  let now = 1000.3;
  run.beginCountdown(now);
  let nextKey = now + COUNTDOWN_MS + 900;
  let typo = 0;
  while (run.phase === 'countdown' || run.phase === 'running') {
    now += 16.7;
    run.frame(now);
    while (run.phase === 'running' && nextKey <= now) {
      const ans = String(run.engine.problem.answer);
      const typed = run.engine.buffer;
      let k: string;
      if (typed.length && !ans.startsWith(typed)) k = 'B';
      else if (++typo % 23 === 0) k = '7';
      else k = ans[typed.length];
      const solved = run.key(nextKey + 0.37, k, 'keyboard');
      nextKey += solved ? 1200 + ((nextKey * 13) % 1700) : 70 + ((nextKey * 7) % 90);
    }
  }
  return { run, phases };
}

describe('RunController', () => {
  it('ignores keys during the countdown', () => {
    const run = new RunController({ genVersion: 1, seed: 1 });
    run.beginCountdown(0);
    expect(run.key(10, '5', 'keyboard')).toBeNull();
    expect(run.log).toHaveLength(0);
  });

  for (const seed of [1, 42, 123456789, 4294967295]) {
    it(`seed ${seed}: a full 120 s run scores the same as replaying its own log`, () => {
      const { run, phases } = simulate(seed);
      expect(phases).toEqual(['countdown', 'running', 'ending', 'results']);
      expect(run.engine.solves.length).toBeGreaterThan(30);
      expect(validateKeyLog(run.log)).toBe(true);
      expect(run.log.every(([t]) => t >= 0 && t < RUN_MS)).toBe(true);
      expect(run.results).toEqual({
        localScore: run.engine.solves.length,
        replayScore: run.engine.solves.length,
        finalScore: run.engine.solves.length,
      });
      expect(replay(1, seed, run.log).solves).toEqual(run.engine.solves);
      expect(run.device).toBe('keyboard');
    });
  }

  it('uses the server score when it differs, retrying failed submits', async () => {
    let calls = 0;
    const run = new RunController({ genVersion: 1, seed: 5, submit: async () => {
      if (++calls < 2) throw new Error('offline');
      return { score: 3 };
    } });
    run.beginCountdown(0);
    run.frame(COUNTDOWN_MS);
    run.frame(COUNTDOWN_MS + RUN_MS);
    expect(run.phase).toBe('submitting');
    await new Promise((r) => setTimeout(r, 1200));
    expect(run.phase).toBe('results');
    expect(calls).toBe(2);
    expect(run.results?.finalScore).toBe(3);
  });
});
