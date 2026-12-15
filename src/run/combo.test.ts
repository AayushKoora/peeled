import { describe, expect, it } from 'vitest';
import { comboSolve, comboThreshold, createCombo, tierFor } from './combo';

describe('combo', () => {
  it('uses 3.0 s until there are 3 runs, then the rolling average', () => {
    expect(comboThreshold([])).toBe(3000);
    expect(comboThreshold([2000, 1000])).toBe(3000);
    expect(comboThreshold([9000, 2000, 1000, 1500])).toBe(1500);
  });
  it('counts fast solves, resets on a slow one, and reports tier ups', () => {
    const c = createCombo(2000);
    const ups = [1, 1, 1, 1, 1, 1].map(() => comboSolve(c, 1500));
    expect(ups).toEqual([false, false, true, false, false, true]);
    expect(c.tier).toBe(6);
    expect(comboSolve(c, 2500)).toBe(false);
    expect(c).toMatchObject({ count: 0, tier: 0, best: 6 });
  });
  it('tiers', () => {
    expect([2, 3, 9, 10, 14, 15, 40].map(tierFor)).toEqual([0, 3, 6, 10, 10, 15, 15]);
  });
});
