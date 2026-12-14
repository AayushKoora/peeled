// src/game/replay.ts — shared by client and server.
import { applyKey, createEngine, type KeyLog, type SolveRecord } from './engine';
import type { Op } from './problems';

export type { KeyLog, SolveRecord } from './engine';

export interface ReplayResult {
  score: number;
  solves: SolveRecord[];
  lastKeyMs: number;      // -1 if no key counted
  gaps: number[];
  /** Op and wrong attempts on the problem left unsolved at the end. */
  unsolved: { op: Op; wrong: number };
}

export interface OpStats { n: number; avgMs: number | null; wrong: number }
export interface RunSummary {
  solves: number;
  ops: Record<Op, OpStats>;
  slowest: Array<{ text: string; op: Op; ms: number }>;
}

/** Assumes the log already passed validateKeyLog (anticheat.ts). */
export function replay(genVersion: number, seed: number, log: KeyLog): ReplayResult {
  const s = createEngine(genVersion, seed);
  for (const [t, key] of log) applyKey(s, t, key);
  return {
    score: s.solves.length,
    solves: s.solves,
    lastKeyMs: s.lastKeyMs,
    gaps: s.gaps,
    unsolved: { op: s.problem.op, wrong: s.wrong },
  };
}

const OPS: Op[] = ['+', '-', 'x', '/'];

export function summarize(r: ReplayResult): RunSummary {
  const ops = {} as Record<Op, OpStats>;
  const totals = {} as Record<Op, number>;
  for (const op of OPS) { ops[op] = { n: 0, avgMs: null, wrong: 0 }; totals[op] = 0; }
  for (const s of r.solves) {
    ops[s.op].n += 1;
    ops[s.op].wrong += s.wrong;
    totals[s.op] += s.ms;
  }
  ops[r.unsolved.op].wrong += r.unsolved.wrong;
  for (const op of OPS) if (ops[op].n > 0) ops[op].avgMs = Math.round(totals[op] / ops[op].n);

  const slowest = [...r.solves]
    .sort((a, b) => b.ms - a.ms || a.idx - b.idx)
    .slice(0, 5)
    .map(({ text, op, ms }) => ({ text, op, ms }));
  return { solves: r.score, ops, slowest };
}
