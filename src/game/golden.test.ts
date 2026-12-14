// If this fails, problems.ts changed. Never "fix" it by regenerating the fixtures after launch:
// add problemAtV2 and bump GEN_VERSION instead (§0 rule 6).
import { describe, expect, it } from 'vitest';
import { GEN_VERSION, problemAt, problemFor } from './problems';
import seed1 from './fixtures/golden-seed-1.json';
import seed42 from './fixtures/golden-seed-42.json';
import seedMax from './fixtures/golden-seed-4294967295.json';

describe('golden problems (gen v1)', () => {
  const cases: Array<[number, unknown[]]> = [[1, seed1], [42, seed42], [4294967295, seedMax]];
  for (const [seed, fixture] of cases) {
    it(`seed ${seed}: first 50 problems are unchanged`, () => {
      expect(fixture).toHaveLength(50);
      expect(Array.from({ length: 50 }, (_, i) => problemAt(seed, i))).toEqual(fixture);
    });
  }
  it('GEN_VERSION is 1 and problemFor routes to it', () => {
    expect(GEN_VERSION).toBe(1);
    expect(problemFor(1, 42, 7)).toEqual(problemAt(42, 7));
    expect(() => problemFor(2, 42, 7)).toThrow();
  });
});

describe('generator properties', () => {
  it('stays inside the Zetamac default ranges', () => {
    let maxAnswer = 0;
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      for (let i = 0; i < 500; i++) {
        const p = problemAt(seed * 2654435761 >>> 0, i);
        seen.add(p.op);
        maxAnswer = Math.max(maxAnswer, p.answer);
        expect(Number.isInteger(p.answer) && p.answer >= 2).toBe(true);
        if (p.op === '+') { expect(p.a).toBeGreaterThanOrEqual(2); expect(p.a).toBeLessThanOrEqual(100); expect(p.b).toBeGreaterThanOrEqual(2); expect(p.b).toBeLessThanOrEqual(100); expect(p.answer).toBe(p.a + p.b); }
        if (p.op === '-') { expect(p.a - p.b).toBe(p.answer); expect(p.b).toBeLessThanOrEqual(100); expect(p.answer).toBeLessThanOrEqual(100); }
        if (p.op === 'x') { expect(p.a).toBeLessThanOrEqual(12); expect(p.b).toBeLessThanOrEqual(100); expect(p.answer).toBe(p.a * p.b); }
        if (p.op === '/') { expect(p.b * p.answer).toBe(p.a); expect(p.b).toBeLessThanOrEqual(12); expect(p.answer).toBeLessThanOrEqual(100); }
        expect(String(p.answer).length).toBeLessThanOrEqual(4);
      }
    }
    expect(seen.size).toBe(4);
    expect(maxAnswer).toBeLessThanOrEqual(1200);
  });

  it('problem i depends only on (seed, i), not call order', () => {
    const forward = Array.from({ length: 30 }, (_, i) => problemAt(99, i));
    const backward = Array.from({ length: 30 }, (_, i) => problemAt(99, 29 - i)).reverse();
    expect(backward).toEqual(forward);
  });
});
