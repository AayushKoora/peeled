// §10.4 combo. Cosmetic only: never affects the score.
export const COMBO_TIERS = [3, 6, 10, 15] as const;
export const DEFAULT_COMBO_MS = 3000;
const KEY = 'peeled:v1:comboBase';

export interface ComboState { count: number; tier: number; best: number; readonly thresholdMs: number }

export function createCombo(thresholdMs: number): ComboState {
  return { count: 0, tier: 0, best: 0, thresholdMs };
}

export function tierFor(count: number): number {
  let t = 0;
  for (const need of COMBO_TIERS) if (count >= need) t = need;
  return t;
}

/** Returns true if this solve reached a new tier. */
export function comboSolve(c: ComboState, ms: number): boolean {
  c.count = ms < c.thresholdMs ? c.count + 1 : 0;
  c.best = Math.max(c.best, c.count);
  const tier = tierFor(c.count);
  const up = tier > c.tier;
  c.tier = tier;
  return up;
}

/** Rolling average of the last 3 runs' mean solve times, or 3.0 s before 3 runs. */
export function comboThreshold(recentMeans: number[]): number {
  if (recentMeans.length < 3) return DEFAULT_COMBO_MS;
  const last = recentMeans.slice(-3);
  return last.reduce((a, b) => a + b, 0) / last.length;
}

export function loadRecentMeans(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'number' && x > 0) : [];
  } catch { return []; }
}

export function recordRunMean(meanMs: number) {
  if (!(meanMs > 0)) return;
  try { localStorage.setItem(KEY, JSON.stringify([...loadRecentMeans(), meanMs].slice(-3))); } catch { /* ignore */ }
}
