// Local stats (§11.4), computed from runs. Signed-in players get the same from runs.summary.
import type { Op } from '../game/problems';
import type { InputDevice } from '../game/engine';
import { DEFAULT_COMBO_MS, comboThreshold } from '../run/combo';

export const OPS: Op[] = ['+', '-', 'x', '/'];
export const OP_NAMES: Record<Op, string> = { '+': 'Addition', '-': 'Subtraction', x: 'Multiplication', '/': 'Division' };
export const OP_SYMBOL: Record<Op, string> = { '+': '+', '-': '−', x: '×', '/': '÷' };

/** The fields stats need: a guest run or a signed-in run row both fit. */
export interface StatRun {
  mode: string; device: InputDevice; score: number; playedAt: number; meanMs: number | null; bestCombo?: number;
  summary: { solves: number; ops: Record<Op, { n: number; avgMs: number | null; wrong: number }>; slowest: Array<{ text: string; op: Op; ms: number }> };
}

export interface OpAverage { op: Op; n: number; avgMs: number | null; wrong: number }

export function opAverages(runs: StatRun[], last = 20): OpAverage[] {
  const recent = runs.slice(-last);
  return OPS.map((op) => {
    let n = 0, total = 0, wrong = 0;
    for (const r of recent) {
      const o = r.summary.ops[op];
      n += o.n; wrong += o.wrong;
      if (o.avgMs != null) total += o.avgMs * o.n;
    }
    return { op, n, wrong, avgMs: n ? Math.round(total / n) : null };
  });
}

/** Slowest operation by average, once it has at least 5 solves. */
export function weakestOp(avgs: OpAverage[]): OpAverage | null {
  const ok = avgs.filter((a) => a.n >= 5 && a.avgMs != null);
  if (ok.length < 2) return null;
  return ok.reduce((a, b) => (b.avgMs! > a.avgMs! ? b : a));
}

export function scoreSeries(runs: StatRun[], last = 50) {
  return runs.slice(-last).map((r) => ({ score: r.score, mode: r.mode, playedAt: r.playedAt }));
}

export interface Best { mode: string; device: InputDevice; score: number; playedAt: number }

export function personalBests(runs: StatRun[]): Best[] {
  const m = new Map<string, Best>();
  for (const r of runs) {
    const k = `${r.mode}|${r.device}`;
    const b = m.get(k);
    if (!b || r.score > b.score) m.set(k, { mode: r.mode, device: r.device, score: r.score, playedAt: r.playedAt });
  }
  return [...m.values()].sort((a, b) => (a.mode === b.mode ? a.device.localeCompare(b.device) : a.mode === 'standard' ? -1 : 1));
}

export function bestFor(runs: StatRun[], mode: string, device: InputDevice): number | null {
  let best: number | null = null;
  for (const r of runs) if (r.mode === mode && r.device === device && (best == null || r.score > best)) best = r.score;
  return best;
}

export function slowestRecent(runs: StatRun[], last = 20, top = 10) {
  return runs.slice(-last).flatMap((r) => r.summary.slowest).sort((a, b) => b.ms - a.ms).slice(0, top);
}

export function comboThresholdFrom(runs: StatRun[]): number {
  const means = runs.map((r) => r.meanMs).filter((x): x is number => typeof x === 'number' && x > 0);
  return means.length ? comboThreshold(means) : DEFAULT_COMBO_MS;
}
