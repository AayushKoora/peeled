import { describe, expect, it } from 'vitest';
import { problemAt } from './problems';
import { replay, summarize, type KeyLog } from './replay';
import { RUN_MS } from './engine';

const SEED = 42;
const ans = (i: number) => String(problemAt(SEED, i).answer);

/** Types answer i's digits starting at t, gap ms apart. */
function typeAnswer(log: KeyLog, t: number, text: string, gap = 80): number {
  for (const ch of text) { log.push([t, ch]); t += gap; }
  return t - gap;
}

describe('replay', () => {
  it('solves on the exact answer and times solves per §3.4', () => {
    const log: KeyLog = [];
    const end0 = typeAnswer(log, 1000, ans(0));
    const end1 = typeAnswer(log, end0 + 900, ans(1));
    const r = replay(1, SEED, log);
    expect(r.score).toBe(2);
    expect(r.solves[0]).toMatchObject({ idx: 0, shownAt: 0, solvedAt: end0, ms: end0 });
    expect(r.solves[1]).toMatchObject({ idx: 1, shownAt: end0, solvedAt: end1, ms: end1 - end0 });
    expect(r.lastKeyMs).toBe(end1);
  });

  it('counts a wrong attempt each time the buffer reaches the answer length', () => {
    const a = ans(0); // seed 42 problem 0 = 13 + 11 = 24
    expect(a).toBe('24');
    const log: KeyLog = [[100, '2'], [200, '5'], [300, 'B'], [400, '3'], [500, 'B'], [600, 'B'], [700, '2'], [800, '4']];
    const r = replay(1, SEED, log);
    expect(r.score).toBe(1);
    expect(r.solves[0].wrong).toBe(2);
  });

  it('caps the buffer at 4 characters', () => {
    // '24' is the answer; '9999' fills the buffer, then '2','4' are ignored until backspaced.
    const log: KeyLog = [[1, '9'], [2, '9'], [3, '9'], [4, '9'], [5, '2'], [6, '4']];
    expect(replay(1, SEED, log).score).toBe(0);
    log.push([7, 'B'], [8, 'B'], [9, 'B'], [10, 'B'], [11, '2'], [12, '4']);
    expect(replay(1, SEED, log).score).toBe(1);
  });

  it('ignores keys at or after 120 000 ms', () => {
    const log: KeyLog = [[RUN_MS - 2, '2'], [RUN_MS - 1, '4']];
    expect(replay(1, SEED, log).score).toBe(1);
    const late: KeyLog = [[RUN_MS - 1, '2'], [RUN_MS, '4']];
    const r = replay(1, SEED, late);
    expect(r.score).toBe(0);
    expect(r.lastKeyMs).toBe(RUN_MS - 1);
  });

  it('backspace on an empty buffer is harmless', () => {
    expect(replay(1, SEED, [[5, 'B'], [10, '2'], [20, '4']]).score).toBe(1);
  });

  it('records gaps only between keys on the same problem', () => {
    const log: KeyLog = [];
    const e0 = typeAnswer(log, 1000, ans(0), 50);  // 1 gap of 50
    typeAnswer(log, e0 + 700, ans(1), 70);
    const r = replay(1, SEED, log);
    expect(r.gaps[0]).toBe(50);
    expect(r.gaps.every((g) => g === 50 || g === 70)).toBe(true);
    expect(r.gaps).toHaveLength(ans(0).length - 1 + ans(1).length - 1);
  });

  it('summarize matches the §5.3 shape', () => {
    const log: KeyLog = [];
    let t = 0;
    for (let i = 0; i < 12; i++) t = typeAnswer(log, t + 1000 + i * 100, ans(i));
    const s = summarize(replay(1, SEED, log));
    expect(s.solves).toBe(12);
    expect(Object.keys(s.ops).sort()).toEqual(['+', '-', '/', 'x']);
    expect(Object.values(s.ops).reduce((n, o) => n + o.n, 0)).toBe(12);
    expect(s.slowest).toHaveLength(5);
    expect(s.slowest[0].ms).toBeGreaterThanOrEqual(s.slowest[4].ms);
    expect(JSON.stringify(s).length).toBeLessThan(600);
  });
});
