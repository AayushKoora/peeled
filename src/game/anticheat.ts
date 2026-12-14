// Friends-scale checks from §9. Pure functions; submit-run calls them with server values.
import { COUNTDOWN_MS, RUN_MS, isKey, type InputDevice, type KeyLog } from './engine';
import type { ReplayResult } from './replay';

export const ANTI_CHEAT = {
  SCORE_CAP: 200,           // backstop; set after looking up top Zetamac scores
  MIN_SOLVE_MS: 150,        // shown → final correct digit
  CLOCK_SLACK_MS: 2000,
  COUNTDOWN_MS: COUNTDOWN_MS,
  TOO_EVEN_CV: 0.08, TOO_EVEN_MIN_SOLVES: 20,
  FAST_GAP_MS: 20, FAST_GAP_SHARE: 0.3, FAST_GAP_MIN_GAPS: 20,
  TOUCH_MEDIAN_GAP_MS: 60,
  LATE_SUBMIT_MS: 10 * 60_000,
  JUMP_POINTS: 25, JUMP_MIN_RUNS: 5,
  MAX_LOG_ENTRIES: 2000,
} as const;

/** §7.3 step 2: shape of the submitted log. */
export function validateKeyLog(x: unknown): x is KeyLog {
  if (!Array.isArray(x) || x.length > ANTI_CHEAT.MAX_LOG_ENTRIES) return false;
  let prev = 0;
  for (const e of x) {
    if (!Array.isArray(e) || e.length !== 2) return false;
    const [t, k] = e;
    if (typeof t !== 'number' || !Number.isSafeInteger(t) || t < prev) return false;
    if (typeof k !== 'string' || !isKey(k)) return false;
    prev = t;
  }
  return true;
}

export type RunVerdict = 'verified' | 'flagged' | 'rejected';

export interface JudgeContext {
  device: InputDevice;
  /** Server clock (ms) when the run row was inserted, and now. */
  startedAtMs: number;
  serverNowMs: number;
  /** Best verified score and verified run count on the same mode and device. */
  baseline?: { best: number; runs: number };
}

export function judgeRun(r: ReplayResult, ctx: JudgeContext): { status: RunVerdict; flags: string[] } {
  const A = ANTI_CHEAT;
  const hard: string[] = [];
  if (r.score > A.SCORE_CAP) hard.push('score_cap');
  if (r.solves.some((s) => s.ms < A.MIN_SOLVE_MS)) hard.push('min_solve');
  const elapsed = ctx.serverNowMs - ctx.startedAtMs;
  if (r.lastKeyMs > elapsed - A.COUNTDOWN_MS + A.CLOCK_SLACK_MS) hard.push('wall_clock');
  if (hard.length) return { status: 'rejected', flags: hard };

  const soft: string[] = [];
  if (r.solves.length >= A.TOO_EVEN_MIN_SOLVES && cv(r.solves.map((s) => s.ms)) < A.TOO_EVEN_CV) soft.push('too_even');
  if (r.gaps.length >= A.FAST_GAP_MIN_GAPS &&
      r.gaps.filter((g) => g < A.FAST_GAP_MS).length / r.gaps.length > A.FAST_GAP_SHARE) soft.push('fast_typing');
  if (ctx.device === 'touch' && r.gaps.length > 0 && median(r.gaps) < A.TOUCH_MEDIAN_GAP_MS) soft.push('device_mismatch');
  if (elapsed > A.COUNTDOWN_MS + RUN_MS + A.LATE_SUBMIT_MS) soft.push('late_submit');
  if (ctx.baseline && ctx.baseline.runs >= A.JUMP_MIN_RUNS && r.score > ctx.baseline.best + A.JUMP_POINTS) soft.push('jump');
  return { status: soft.length ? 'flagged' : 'verified', flags: soft };
}

export function cv(xs: number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  if (mean === 0) return 0;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length;
  return Math.sqrt(variance) / mean;
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
