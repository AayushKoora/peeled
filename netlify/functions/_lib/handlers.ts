// The logic of every function (§7), separate from Netlify's wiring so tests can run it against
// a real Postgres. Each takes the signed-in user (if any), the parsed body and its dependencies.
import { z } from 'zod';
import { GEN_VERSION } from '../../../src/game/problems';
import { replay, summarize } from '../../../src/game/replay';
import { judgeRun, validateKeyLog } from '../../../src/game/anticheat';
import { checkUsername } from '../../../src/game/username';
import { dailyNumber, dayCentral, daysBetween, nextMidnightCentral } from '../../../src/game/daily';
import { HttpError } from './http';
import { hmac32 } from './dailySeed';
import type { Db, Profile, RunRow, Streak } from './db';
import type { AuthedUser } from './auth';

export interface Deps {
  db: Db;
  dailySecret: string;
  now: () => number;
  randomSeed: () => number;
}

export const MAX_RUNS_PER_HOUR = 60;
export const RENAME_COOLDOWN_DAYS = 30;
export const MAX_IMPORT_RUNS = 200;

function parse<T>(schema: z.ZodType<T>, body: unknown, code = 'invalid_body'): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, code);
  return r.data;
}

const ms = (iso: string) => Date.parse(iso);

// ---------- daily-info (§7.1) ----------

export function dailyInfo(deps: Deps) {
  const now = deps.now();
  const day = dayCentral(now);
  return { day, number: dailyNumber(day), seed: hmac32(deps.dailySecret, day), resetsAt: nextMidnightCentral(now), serverNow: now };
}

// ---------- start-run (§7.2) ----------

const StartBody = z.object({ mode: z.enum(['standard', 'daily']) });

export interface StartResult {
  runId: string; seed: number; genVersion: number; startedAt: number; serverNow: number; resumed: boolean;
  mode: 'standard' | 'daily'; dailyDay: string | null; dailyNumber: number | null;
}

function startResult(row: RunRow, now: number, resumed: boolean): StartResult {
  return {
    runId: row.id, seed: Number(row.seed), genVersion: row.gen_version, startedAt: ms(row.started_at), serverNow: now,
    resumed, mode: row.mode as 'standard' | 'daily', dailyDay: row.daily_day,
    dailyNumber: row.daily_day ? dailyNumber(row.daily_day) : null,
  };
}

export async function startRun(deps: Deps, user: AuthedUser, body: unknown): Promise<StartResult> {
  const { mode } = parse(StartBody, body);
  const { db } = deps;
  if (!(await db.getProfile(user.id))) throw new HttpError(409, 'needs_username');
  const now = deps.now();

  if (mode === 'daily') {
    const day = dayCentral(now);
    let row = await db.findDailyRun(user.id, day);
    let resumed = true;
    if (!row) {
      const ins = await db.insertRun({ user_id: user.id, mode: 'daily', seed: hmac32(deps.dailySecret, day), gen_version: GEN_VERSION, daily_day: day });
      if (ins === 'duplicate') row = await db.findDailyRun(user.id, day); // lost a race: re-read
      else { row = ins; resumed = false; }
    }
    if (!row) throw new Error('daily run vanished');
    if (row.status !== 'started') {
      throw new HttpError(409, 'already_played', { runId: row.id, score: row.score, status: row.status });
    }
    return startResult(row, deps.now(), resumed);
  }

  // Per-user limit (§6.4) on standard runs only, so a Daily can always be resumed.
  if (await db.countRunsStartedSince(user.id, new Date(now - 3600_000).toISOString()) >= MAX_RUNS_PER_HOUR) {
    throw new HttpError(429, 'too_many_runs');
  }
  await db.abandonStartedStandard(user.id);
  const ins = await db.insertRun({ user_id: user.id, mode: 'standard', seed: deps.randomSeed(), gen_version: GEN_VERSION });
  if (ins === 'duplicate') throw new Error('standard insert collided');
  return startResult(ins, deps.now(), false);
}

// ---------- submit-run (§7.3) ----------

const SubmitBody = z.object({
  runId: z.uuid(),
  keyLog: z.unknown(),
  device: z.enum(['keyboard', 'touch']),
  clientVersion: z.string().max(64),
});

export interface StreakView { current: number; best: number; lastDay: string | null }
export interface SubmitResult {
  runId: string; score: number; status: 'verified' | 'flagged' | 'rejected';
  mode: string; dailyDay: string | null;
  percentile?: number | null; players?: number; streak?: StreakView;
}

/** The streak shown to the player: current only if the last day is today or yesterday (§5.5). */
export function visibleStreak(s: Streak | null, today: string): StreakView {
  if (!s) return { current: 0, best: 0, lastDay: null };
  const fresh = s.last_day != null && daysBetween(s.last_day, today) <= 1;
  return { current: fresh ? s.current : 0, best: s.best, lastDay: s.last_day };
}

async function storedResult(deps: Deps, row: RunRow): Promise<SubmitResult> {
  const out: SubmitResult = {
    runId: row.id, score: row.score ?? 0, status: row.status as SubmitResult['status'], mode: row.mode, dailyDay: row.daily_day,
  };
  if (row.mode === 'daily' && row.daily_day) {
    const p = await deps.db.dailyPercentile(row.daily_day, row.score ?? 0);
    out.percentile = p.percentile;
    out.players = p.players;
    out.streak = visibleStreak(await deps.db.getStreak(row.user_id), dayCentral(deps.now()));
  }
  return out;
}

const FINISHED = ['verified', 'flagged', 'rejected'];

export async function submitRun(deps: Deps, user: AuthedUser, body: unknown): Promise<SubmitResult> {
  const b = parse(SubmitBody, body);
  const { db } = deps;
  const row = await db.getRun(b.runId);
  if (!row || row.user_id !== user.id) throw new HttpError(404, 'run_not_found');
  if (FINISHED.includes(row.status)) return storedResult(deps, row); // retries are safe
  if (row.status === 'abandoned') throw new HttpError(410, 'expired');

  // A malformed log is a hard reject (§9.3): it spends the run, so a broken client can't retry forever.
  let finish;
  if (!validateKeyLog(b.keyLog)) {
    finish = { runId: row.id, status: 'rejected' as const, score: null, device: b.device, keyLog: null, summary: null, flags: ['invalid_log'], clientVersion: b.clientVersion };
  } else {
    // Seed, owner, mode and start time come only from the database row (§9.1).
    const r = replay(row.gen_version, Number(row.seed), b.keyLog);
    const baseline = row.mode === 'standard' || row.mode === 'daily' ? await db.baseline(user.id, row.mode, b.device) : undefined;
    const verdict = judgeRun(r, { device: b.device, startedAtMs: ms(row.started_at), serverNowMs: deps.now(), baseline });
    finish = { runId: row.id, status: verdict.status, score: r.score, device: b.device, keyLog: b.keyLog, summary: summarize(r), flags: verdict.flags, clientVersion: b.clientVersion };
  }
  await db.finishRun(finish); // 'not_open' means a concurrent submit won: return what it stored
  const after = await db.getRun(row.id);
  if (!after) throw new Error('run vanished');
  return storedResult(deps, after);
}

// ---------- set-username (§7.4) ----------

const UsernameBody = z.object({ username: z.string().max(32) });

export interface ProfileView { username: string; shareCode: string; usernameChangedAt: string | null; guestImported: boolean; created: boolean }
const view = (p: Profile, created: boolean): ProfileView => ({
  username: p.username, shareCode: p.share_code, usernameChangedAt: p.username_changed_at, guestImported: p.guest_imported_at != null, created,
});

export async function setUsername(deps: Deps, user: AuthedUser, body: unknown): Promise<ProfileView> {
  const { username } = parse(UsernameBody, body);
  const check = checkUsername(username);
  if (!check.ok) throw new HttpError(400, `username_${check.reason}`);
  const { db } = deps;

  const existing = await db.getProfile(user.id);
  if (!existing) {
    const r = await db.insertProfile(user.id, username);
    if (r === 'taken') throw new HttpError(409, 'taken');
    if (r !== 'exists') return view(r, true);
    // created concurrently: fall through to the rename rules
  }
  const p = existing ?? (await db.getProfile(user.id))!;
  if (p.username === username) return view(p, false);
  if (p.username_changed_at) {
    const next = ms(p.username_changed_at) + RENAME_COOLDOWN_DAYS * 86_400_000;
    if (deps.now() < next) throw new HttpError(429, 'rename_too_soon', { nextAllowedAt: next });
  }
  const r = await db.renameProfile(user.id, username);
  if (r === 'taken') throw new HttpError(409, 'taken');
  return view(r, false);
}

// ---------- import-guest (§7.5) ----------

const ImportBody = z.object({
  runs: z.array(z.object({
    seed: z.number().int().min(0).max(0xffffffff),
    genVersion: z.number().int().optional(),
    keyLog: z.unknown(),
    playedAt: z.number(),
    device: z.enum(['keyboard', 'touch']),
  })).max(MAX_IMPORT_RUNS),
  clientVersion: z.string().max(64),
});

export async function importGuest(deps: Deps, user: AuthedUser, body: unknown): Promise<{ imported: number; skipped: number }> {
  const b = parse(ImportBody, body);
  const { db } = deps;
  if (!(await db.getProfile(user.id))) throw new HttpError(409, 'needs_username');
  if (!(await db.claimGuestImport(user.id))) throw new HttpError(409, 'already_imported');
  const now = deps.now();
  const rows = [];
  let skipped = 0;
  for (const g of b.runs) {
    const gen = g.genVersion ?? GEN_VERSION;
    if (gen !== GEN_VERSION || !validateKeyLog(g.keyLog)) { skipped++; continue; }
    const r = replay(gen, g.seed, g.keyLog);
    // Clamp the claimed date into a sane window; it's display-only history.
    const at = new Date(Math.min(now, Math.max(Date.UTC(2026, 0, 1), g.playedAt))).toISOString();
    rows.push({ user_id: user.id, seed: g.seed, gen_version: gen, device: g.device, started_at: at, submitted_at: at,
      score: r.score, key_log: g.keyLog, summary: summarize(r), client_version: b.clientVersion });
  }
  await db.insertImportedRuns(rows);
  return { imported: rows.length, skipped };
}

// ---------- share-open (§7.7) ----------

const ShareBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), code: z.string().regex(/^[0-9a-f]{12}$/) }),
  z.object({ action: z.literal('played'), openId: z.uuid() }),
]);

export async function shareOpen(deps: Deps, body: unknown): Promise<{ openId: string | null }> {
  const b = parse(ShareBody, body);
  if (b.action === 'open') {
    if (!(await deps.db.shareCodeExists(b.code))) return { openId: null };
    return { openId: await deps.db.insertShareOpen(b.code) };
  }
  await deps.db.markSharePlayed(b.openId);
  return { openId: b.openId };
}
