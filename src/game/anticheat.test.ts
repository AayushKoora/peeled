import { describe, expect, it } from 'vitest';
import { ANTI_CHEAT, judgeRun, validateKeyLog } from './anticheat';
import { problemAt } from './problems';
import { replay, type KeyLog } from './replay';
import { COUNTDOWN_MS, RUN_MS } from './engine';

const SEED = 7;

/** A human-ish run: varied think time, 60–140 ms between digits. */
function humanLog(solves: number, think = (i: number) => 1400 + ((i * 7919) % 1500),
  gap = (i: number, t: number) => 60 + ((i * 31 + t) % 80)): KeyLog {
  const log: KeyLog = [];
  let t = 0;
  for (let i = 0; i < solves; i++) {
    t += think(i);
    const digits = String(problemAt(SEED, i).answer);
    for (let d = 0; d < digits.length; d++) {
      if (d > 0) t += gap(i, t);
      log.push([t, digits[d]]);
    }
  }
  return log;
}
const ctx = (over = {}) => ({ device: 'keyboard' as const, startedAtMs: 0, serverNowMs: COUNTDOWN_MS + RUN_MS + 1500, ...over });

describe('validateKeyLog', () => {
  it('accepts a good log', () => expect(validateKeyLog([[0, '1'], [0, 'B'], [5, '9']])).toBe(true));
  it.each([
    ['not an array', { a: 1 }],
    ['decreasing time', [[10, '1'], [9, '2']]],
    ['negative time', [[-1, '1']]],
    ['fractional time', [[1.5, '1']]],
    ['bad key', [[1, 'x']]],
    ['Enter', [[1, 'Enter']]],
    ['wrong tuple', [[1, '1', 2]]],
    ['too long', Array.from({ length: 2001 }, (_, i) => [i, '1'])],
  ])('rejects %s', (_n, log) => expect(validateKeyLog(log)).toBe(false));
});

describe('judgeRun', () => {
  it('verifies an ordinary run', () => {
    const r = replay(1, SEED, humanLog(45));
    expect(r.score).toBe(45);
    expect(judgeRun(r, ctx())).toEqual({ status: 'verified', flags: [] });
  });

  it('rejects a solve faster than MIN_SOLVE_MS', () => {
    const r = replay(1, SEED, humanLog(30, (i) => (i === 10 ? 20 : 1500)));
    expect(judgeRun(r, ctx()).status).toBe('rejected');
    expect(judgeRun(r, ctx()).flags).toContain('min_solve');
  });

  it('rejects a log that claims more time than has passed (wall clock)', () => {
    const r = replay(1, SEED, humanLog(45));
    const res = judgeRun(r, ctx({ serverNowMs: 30_000 }));
    expect(res).toEqual({ status: 'rejected', flags: ['wall_clock'] });
  });

  it('rejects a score over the cap', () => {
    const r = replay(1, SEED, humanLog(ANTI_CHEAT.SCORE_CAP + 1, () => 160));
    expect(r.score).toBe(ANTI_CHEAT.SCORE_CAP + 1);
    expect(judgeRun(r, ctx()).flags).toContain('score_cap');
  });

  it('flags too-even solve times', () => {
    const log: KeyLog = [];
    let t = 0;
    for (let i = 0; i < 30; i++) {
      const digits = String(problemAt(SEED, i).answer);
      t += 2000 - digits.length * 100;
      for (const ch of digits) { log.push([t, ch]); t += 100; }
      t -= 100;
    }
    const res = judgeRun(replay(1, SEED, log), ctx());
    expect(res.status).toBe('flagged');
    expect(res.flags).toContain('too_even');
  });

  it('flags machine-speed typing but not one quick roll', () => {
    const bot: KeyLog = [];
    let t = 0;
    for (let i = 0; i < 40; i++) { t += 1500 + (i % 5) * 400; for (const ch of String(problemAt(SEED, i).answer)) { bot.push([t, ch]); t += 5; } }
    expect(judgeRun(replay(1, SEED, bot), ctx()).flags).toContain('fast_typing');
    expect(judgeRun(replay(1, SEED, humanLog(45)), ctx()).flags).not.toContain('fast_typing');
  });

  it('flags a touch claim with keyboard-speed gaps', () => {
    const r = replay(1, SEED, humanLog(45, undefined, () => 40));
    expect(judgeRun(r, ctx({ device: 'touch' })).flags).toContain('device_mismatch');
    expect(judgeRun(replay(1, SEED, humanLog(45)), ctx({ device: 'touch' })).flags).not.toContain('device_mismatch');
  });

  it('flags late submits and big jumps', () => {
    const r = replay(1, SEED, humanLog(45));
    expect(judgeRun(r, ctx({ serverNowMs: COUNTDOWN_MS + RUN_MS + ANTI_CHEAT.LATE_SUBMIT_MS + 1 })).flags).toContain('late_submit');
    expect(judgeRun(r, ctx({ baseline: { best: 10, runs: 5 } })).flags).toContain('jump');
    expect(judgeRun(r, ctx({ baseline: { best: 10, runs: 4 } })).flags).not.toContain('jump');
  });
});
