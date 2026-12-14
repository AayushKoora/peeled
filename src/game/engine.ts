// The input rules from §3.3 as one step function. The live run (src/run) and replay
// (replay.ts, used by the server too) both drive this, so they can't disagree.
import { problemFor, type Op, type Problem } from './problems';

export const RUN_MS = 120_000;
export const COUNTDOWN_MS = 3_000;
export const MAX_BUFFER = 4;

/** One entry per key: [msSinceStart, key]. key is '0'-'9' or 'B' (Backspace). */
export type KeyLog = Array<[number, string]>;
export type InputDevice = 'keyboard' | 'touch';

export interface SolveRecord {
  idx: number; op: Op; text: string;
  shownAt: number; solvedAt: number; ms: number; wrong: number;
}

export interface EngineState {
  readonly genVersion: number;
  readonly seed: number;
  index: number;          // problem currently on the plate
  problem: Problem;
  answerText: string;
  buffer: string;
  shownAt: number;        // §3.4: time the current problem was shown
  wrong: number;          // wrong attempts on the current problem
  solves: SolveRecord[];
  /** Gaps between consecutive keystrokes on the same problem (soft flags, §9.3). */
  gaps: number[];
  lastKeyMs: number;      // -1 until the first accepted key
  prevKeyOnProblem: number; // -1 when no key yet on the current problem
}

export function isKey(k: string): boolean {
  return k === 'B' || (k.length === 1 && k >= '0' && k <= '9');
}

export function createEngine(genVersion: number, seed: number): EngineState {
  const problem = problemFor(genVersion, seed, 0);
  return {
    genVersion, seed, index: 0, problem, answerText: String(problem.answer),
    buffer: '', shownAt: 0, wrong: 0, solves: [], gaps: [], lastKeyMs: -1, prevKeyOnProblem: -1,
  };
}

/**
 * Apply one key at time t (ms since t = 0). Mutates and returns the solve if this key
 * solved the problem. Keys with t >= RUN_MS and unknown keys are ignored (return null).
 */
export function applyKey(s: EngineState, t: number, key: string): SolveRecord | null {
  if (t >= RUN_MS || !isKey(key)) return null;
  s.lastKeyMs = t;
  if (s.prevKeyOnProblem >= 0) s.gaps.push(t - s.prevKeyOnProblem);
  s.prevKeyOnProblem = t;

  if (key === 'B') {
    s.buffer = s.buffer.slice(0, -1);
    return null;
  }
  if (s.buffer.length >= MAX_BUFFER) return null;
  s.buffer += key;

  if (s.buffer === s.answerText) {
    const rec: SolveRecord = {
      idx: s.index, op: s.problem.op, text: s.problem.text,
      shownAt: s.shownAt, solvedAt: t, ms: t - s.shownAt, wrong: s.wrong,
    };
    s.solves.push(rec);
    s.index += 1;
    s.problem = problemFor(s.genVersion, s.seed, s.index);
    s.answerText = String(s.problem.answer);
    s.buffer = '';
    s.shownAt = t;
    s.wrong = 0;
    s.prevKeyOnProblem = -1;
    return rec;
  }
  if (s.buffer.length === s.answerText.length) s.wrong += 1;
  return null;
}
