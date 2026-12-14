// §3.2 run state machine. No DOM here: the screen feeds it frame times and key events,
// and reads state back. Times are on the performance.now() clock.
import { applyKey, createEngine, COUNTDOWN_MS, RUN_MS, isKey,
  type EngineState, type InputDevice, type KeyLog, type SolveRecord } from '../game/engine';
import { replay } from '../game/replay';

export type Phase = 'idle' | 'countdown' | 'running' | 'ending' | 'submitting' | 'results';

export interface SubmitResult { score: number }
export type Submitter = (log: KeyLog, device: InputDevice | null) => Promise<SubmitResult>;

export interface RunResults {
  localScore: number;   // what the live engine counted
  finalScore: number;   // the server's (or, for guests, the local replay's) score
  replayScore: number;  // local replay of the log, as a self-check
}

export class RunController {
  phase: Phase = 'idle';
  readonly engine: EngineState;
  readonly log: KeyLog = [];
  device: InputDevice | null = null;
  results: RunResults | null = null;
  private countdownStart = 0;
  private start = 0; // performance-clock time of t = 0
  private lastT = 0;
  private listeners = new Set<() => void>();
  private readonly genVersion: number;
  private readonly seed: number;
  private readonly submitter?: Submitter;

  constructor(opts: { genVersion: number; seed: number; submit?: Submitter }) {
    this.genVersion = opts.genVersion;
    this.seed = opts.seed;
    this.submitter = opts.submit;
    this.engine = createEngine(opts.genVersion, opts.seed);
  }

  /** Called on phase changes (not every frame or key). */
  onPhase(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  beginCountdown(now: number) {
    if (this.phase !== 'idle') return;
    this.countdownStart = now;
    this.setPhase('countdown');
  }

  countdownLeft(now: number): number {
    return Math.max(0, COUNTDOWN_MS - (now - this.countdownStart));
  }

  timeLeft(now: number): number {
    if (this.phase === 'countdown' || this.phase === 'idle') return RUN_MS;
    if (this.phase !== 'running') return 0;
    return Math.max(0, RUN_MS - (now - this.start));
  }

  /**
   * Call once per animation frame with the frame timestamp. When the countdown ends this
   * frame becomes t = 0: the caller must draw problem 0 in this same frame.
   */
  frame(now: number) {
    if (this.phase === 'countdown' && now - this.countdownStart >= COUNTDOWN_MS) {
      this.start = now;
      this.setPhase('running');
    }
    if (this.phase === 'running' && now - this.start >= RUN_MS) this.end();
  }

  /** Feed a key event. `eventTime` is event.timeStamp. Returns the solve if any. */
  key(eventTime: number, key: string, device: InputDevice): SolveRecord | null {
    if (this.phase !== 'running' || !isKey(key)) return null;
    // Whole ms since t = 0, clamped so the log is never negative or decreasing.
    const t = Math.max(this.lastT, Math.floor(eventTime - this.start));
    if (t >= RUN_MS) { this.end(); return null; }
    this.device ??= device; // locked by the first input event (§3.3)
    this.lastT = t;
    this.log.push([t, key]);
    return applyKey(this.engine, t, key);
  }

  private end() {
    if (this.phase !== 'running') return;
    this.setPhase('ending');
    const localScore = this.engine.solves.length;
    const replayScore = replay(this.genVersion, this.seed, this.log).score;
    if (!this.submitter) {
      this.results = { localScore, replayScore, finalScore: replayScore };
      this.setPhase('results');
      return;
    }
    this.setPhase('submitting');
    void this.submitWithRetry(this.submitter).then((res) => {
      this.results = { localScore, replayScore, finalScore: res.score };
      this.setPhase('results');
    });
  }

  private async submitWithRetry(submit: Submitter): Promise<SubmitResult> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await submit(this.log, this.device);
      } catch {
        const delay = Math.min(30_000, 1000 * 2 ** attempt);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  private setPhase(p: Phase) {
    this.phase = p;
    for (const fn of this.listeners) fn();
  }
}
