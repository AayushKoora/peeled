import { describe, expect, it } from 'vitest';
import { buildShareText, opSpeeds } from './textCard';
import type { RunSummary } from '../game/replay';

const summary: RunSummary = {
  solves: 41,
  ops: {
    '+': { n: 11, avgMs: 1650, wrong: 0 }, '-': { n: 10, avgMs: 1900, wrong: 1 },
    x: { n: 11, avgMs: 2400, wrong: 2 }, '/': { n: 9, avgMs: 2600, wrong: 0 },
  },
  slowest: [],
};

describe('text share card', () => {
  it('classifies op speed against the run average', () => {
    expect(opSpeeds(summary)).toEqual({ '+': 'fast', '-': 'steady', x: 'steady', '/': 'slow' });
  });
  it('matches the §11.1 layout', () => {
    const text = buildShareText({ mode: 'daily', dailyNumber: 12, device: 'keyboard', score: 47, bestCombo: 9,
      percentile: 82, summary, palette: 'colorblind', shareCode: '8f3a91c2d0e4' });
    expect(text).toBe('Peeled — Daily #12 ⌨️\nScore: 47 · best combo 9x · beat 82% so far\n➕🟦 ➖⬜ ✖️⬜ ➗🟧\npeeled.app/d/12?s=8f3a91c2d0e4');
  });
  it('guests get no share code, standard runs no Daily number, ops with no solves a black square', () => {
    const s2 = { ...summary, ops: { ...summary.ops, '/': { n: 0, avgMs: null, wrong: 0 } } };
    const text = buildShareText({ mode: 'standard', device: 'touch', score: 30, bestCombo: 2, summary: s2, palette: 'classic' });
    expect(text.split('\n')).toEqual(['Peeled — 120 s 📱', 'Score: 30', '➕🟩 ➖🟨 ✖️🟥 ➗⬛', 'peeled.app/']);
  });
});
