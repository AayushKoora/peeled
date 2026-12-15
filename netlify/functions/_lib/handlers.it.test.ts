// Integration tests: the real handlers on a real Postgres with sql/*.sql applied.
// Runs when PEELED_PG_HOST is set (scripts/sqltest/run-it.sh); skipped in the Netlify build.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { freshDatabase } from './pgDb.testkit';
import { dailyInfo, importGuest, setUsername, shareOpen, startRun, submitRun, type Deps } from './handlers';
import { hmac32 } from './dailySeed';
import { HttpError } from './http';
import type { Db } from './db';
import { problemAt } from '../../../src/game/problems';
import { COUNTDOWN_MS, RUN_MS, type KeyLog } from '../../../src/game/engine';
import { dayCentral } from '../../../src/game/daily';

const enabled = !!process.env.PEELED_PG_HOST;
const A = { id: '00000000-0000-0000-0000-0000000000a1' };
const B = { id: '00000000-0000-0000-0000-0000000000b2' };
const C = { id: '00000000-0000-0000-0000-0000000000c3' };

/** An honest-looking log for `seed`: varied thinking time, 60–140 ms between digits. */
function honestLog(seed: number, solves: number, start = 0): KeyLog {
  const log: KeyLog = [];
  let t = start;
  for (let i = 0; i < solves; i++) {
    t += 1500 + ((i * 7919) % 1300);
    const digits = String(problemAt(seed, i).answer);
    for (let d = 0; d < digits.length; d++) {
      if (d > 0) t += 60 + ((i * 31 + d * 17) % 80);
      log.push([t, digits[d]]);
    }
  }
  return log;
}

async function expectHttp(p: Promise<unknown>, status: number, code: string) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    expect({ status: (e as HttpError).status, code: (e as HttpError).code }).toEqual({ status, code });
    return e as HttpError;
  }
  throw new Error(`expected HTTP ${status} ${code}`);
}

describe.skipIf(!enabled)('functions against Postgres', () => {
  let db: Db, client: pg.Client, drop: () => Promise<void>;
  let clock = 0; // ms added to the real clock, to simulate time passing on the server
  let seedCounter = 1000;
  const deps = (): Deps => ({ db, dailySecret: 'test-secret', now: () => Date.now() + clock, randomSeed: () => seedCounter++ });

  beforeAll(async () => {
    ({ db, client, drop } = await freshDatabase());
    await client.query('reset role');
    await client.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [A.id, B.id, C.id]);
    await client.query('set role service_role');
  });
  afterAll(async () => { await drop?.(); });

  it('daily-info uses the HMAC seed and Central day', () => {
    const d = dailyInfo(deps());
    expect(d.day).toBe(dayCentral());
    expect(d.seed).toBe(hmac32('test-secret', d.day));
    expect(d.resetsAt).toBeGreaterThan(d.serverNow);
  });

  it('start-run needs a username first', async () => {
    await expectHttp(startRun(deps(), A, { mode: 'standard' }), 409, 'needs_username');
  });

  it('set-username creates, rejects bad or taken names, and limits renames', async () => {
    await expectHttp(setUsername(deps(), A, { username: 'no' }), 400, 'username_format');
    await expectHttp(setUsername(deps(), A, { username: 'Sh1t_420' }), 400, 'username_blocked');
    await expectHttp(setUsername(deps(), A, { username: 'Admin' }), 400, 'username_reserved');
    const p = await setUsername(deps(), A, { username: 'SpicyMango42' });
    expect(p).toMatchObject({ username: 'SpicyMango42', created: true, guestImported: false });
    expect(p.shareCode).toMatch(/^[0-9a-f]{12}$/);
    await expectHttp(setUsername(deps(), B, { username: 'spicymango42' }), 409, 'taken');
    expect((await setUsername(deps(), B, { username: 'ZestyLime10' })).created).toBe(true);
    // first rename is free, the next within 30 days is refused
    expect((await setUsername(deps(), A, { username: 'SpicyMango' })).username).toBe('SpicyMango');
    await expectHttp(setUsername(deps(), A, { username: 'SpicyMango7' }), 429, 'rename_too_soon');
    expect((await setUsername(deps(), A, { username: 'SpicyMango' })).created).toBe(false); // same name: no-op
  });

  it('standard run: start, submit honest log, verified, on the board; retry returns the same result', async () => {
    const s = await startRun(deps(), A, { mode: 'standard' });
    expect(s).toMatchObject({ resumed: false, mode: 'standard', genVersion: 1 });
    const log = honestLog(s.seed, 40);
    clock = COUNTDOWN_MS + RUN_MS + 1000;
    const body = { runId: s.runId, keyLog: log, device: 'keyboard', clientVersion: 'test' };
    const r = await submitRun(deps(), A, body);
    expect(r).toMatchObject({ score: 40, status: 'verified', mode: 'standard' });
    expect(await submitRun(deps(), A, { ...body, keyLog: [] })).toEqual(r); // retry: stored result, new body ignored
    const board = (await client.query(`select score, username::text as name from public.public_scores where board = 'alltime'`)).rows;
    expect(board).toEqual([{ score: 40, name: 'SpicyMango' }]);
    clock = 0;
  });

  it('starting a new standard run abandons the open one, which then answers 410', async () => {
    const s1 = await startRun(deps(), A, { mode: 'standard' });
    const s2 = await startRun(deps(), A, { mode: 'standard' });
    expect(s2.runId).not.toBe(s1.runId);
    await expectHttp(submitRun(deps(), A, { runId: s1.runId, keyLog: [], device: 'keyboard', clientVersion: 't' }), 410, 'expired');
  });

  it('someone else’s run is not found', async () => {
    const s = await startRun(deps(), A, { mode: 'standard' });
    await expectHttp(submitRun(deps(), B, { runId: s.runId, keyLog: [], device: 'keyboard', clientVersion: 't' }), 404, 'run_not_found');
  });

  it('rejects a log that claims more time than has passed, and a malformed log', async () => {
    const s = await startRun(deps(), A, { mode: 'standard' });
    clock = 30_000; // only 30 s have passed on the server
    const r = await submitRun(deps(), A, { runId: s.runId, keyLog: honestLog(s.seed, 40), device: 'keyboard', clientVersion: 't' });
    expect(r.status).toBe('rejected');
    const s2 = await startRun(deps(), A, { mode: 'standard' });
    const bad = await submitRun(deps(), A, { runId: s2.runId, keyLog: [[5, 'x']], device: 'keyboard', clientVersion: 't' });
    expect(bad.status).toBe('rejected');
    const flags = (await client.query(`select flag_reasons from public.runs where id = $1`, [s2.runId])).rows[0].flag_reasons;
    expect(flags).toEqual(['invalid_log']);
    clock = 0;
    expect((await client.query(`select count(*)::int as n from public.public_scores where board = 'alltime'`)).rows[0].n).toBe(1);
  });

  it('never trusts the body for the seed: a log for another seed scores what it really solves', async () => {
    const s = await startRun(deps(), A, { mode: 'standard' });
    clock = COUNTDOWN_MS + RUN_MS + 1000;
    const r = await submitRun(deps(), A, { runId: s.runId, keyLog: honestLog(s.seed + 1, 40), device: 'keyboard', clientVersion: 't', seed: s.seed + 1 });
    expect(r.score).toBeLessThan(5);
    clock = 0;
  });

  it('Daily: one attempt, resume returns the same run and clock, percentile and streak on submit', async () => {
    const d1 = await startRun(deps(), B, { mode: 'daily' });
    expect(d1).toMatchObject({ resumed: false, mode: 'daily', dailyDay: dayCentral() });
    expect(d1.seed).toBe(hmac32('test-secret', dayCentral()));
    const again = await startRun(deps(), B, { mode: 'daily' });
    expect(again).toMatchObject({ runId: d1.runId, resumed: true, startedAt: d1.startedAt, seed: d1.seed });
    clock = COUNTDOWN_MS + RUN_MS + 1000;
    const r = await submitRun(deps(), B, { runId: d1.runId, keyLog: honestLog(d1.seed, 35), device: 'touch', clientVersion: 't' });
    expect(r).toMatchObject({ score: 35, status: 'verified', percentile: 0, players: 1, streak: { current: 1, best: 1 } });
    clock = 0;
    const e = await expectHttp(startRun(deps(), B, { mode: 'daily' }), 409, 'already_played');
    expect(e.extra).toMatchObject({ runId: d1.runId, score: 35, status: 'verified' });

    // a second player scoring more beats 50% (1 of 2 lower)
    const d2 = await startRun(deps(), A, { mode: 'daily' });
    clock = COUNTDOWN_MS + RUN_MS + 1000;
    const r2 = await submitRun(deps(), A, { runId: d2.runId, keyLog: honestLog(d2.seed, 45), device: 'keyboard', clientVersion: 't' });
    expect(r2).toMatchObject({ score: 45, percentile: 50, players: 2 });
    clock = 0;
    const daily = (await client.query(`select count(*)::int as n from public.public_scores where board = 'daily'`)).rows[0].n;
    expect(daily).toBe(2);
  });

  it('renaming updates the public board', async () => {
    clock = 31 * 86_400_000;
    await setUsername(deps(), A, { username: 'MangoMaster' });
    clock = 0;
    const names = (await client.query(`select distinct username::text as u from public.public_scores where player_id = (select player_id from public.profiles where id = $1)`, [A.id])).rows;
    expect(names).toEqual([{ u: 'MangoMaster' }]);
  });

  it('import-guest: once per account, replays every run, skips bad logs, keeps imports off the boards', async () => {
    await expectHttp(importGuest(deps(), C, { runs: [], clientVersion: 't' }), 409, 'needs_username');
    await setUsername(deps(), C, { username: 'FrostyFig33' });
    const runs = [1, 2, 3].map((seed) => ({ seed, keyLog: honestLog(seed, 20 + seed), playedAt: Date.now() - seed * 86_400_000, device: 'keyboard' }));
    runs.push({ seed: 9, keyLog: [[1, 'nope']] as unknown as KeyLog, playedAt: Date.now(), device: 'keyboard' });
    expect(await importGuest(deps(), C, { runs, clientVersion: 't' })).toEqual({ imported: 3, skipped: 1 });
    await expectHttp(importGuest(deps(), C, { runs, clientVersion: 't' }), 409, 'already_imported');
    const rows = (await client.query(`select score, status from public.runs where user_id = $1 order by score`, [C.id])).rows;
    expect(rows).toEqual([{ score: 21, status: 'verified' }, { score: 22, status: 'verified' }, { score: 23, status: 'verified' }]);
    const board = (await client.query(`select count(*)::int as n from public.public_scores where player_id = (select player_id from public.profiles where id = $1)`, [C.id])).rows[0].n;
    expect(board).toBe(0);
  });

  it('share-open records opens for real codes only', async () => {
    const code = (await client.query(`select share_code from public.profiles where id = $1`, [A.id])).rows[0].share_code;
    const open = await shareOpen(deps(), { action: 'open', code });
    expect(open.openId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await shareOpen(deps(), { action: 'open', code: '000000000000' })).toEqual({ openId: null });
    await shareOpen(deps(), { action: 'played', openId: open.openId });
    expect((await client.query(`select played from public.share_opens where id = $1`, [open.openId])).rows[0].played).toBe(true);
    await expectHttp(shareOpen(deps(), { action: 'open', code: '<script>' }), 400, 'invalid_body');
  });

  it('maintenance expires runs left started for over 24 h', async () => {
    const s = await startRun(deps(), B, { mode: 'standard' });
    await client.query('reset role');
    await client.query(`update public.runs set started_at = now() - interval '25 hours' where id = $1`, [s.runId]);
    await client.query('set role service_role');
    expect(await db.expireStaleRuns()).toBeGreaterThanOrEqual(1);
    expect((await db.getRun(s.runId))!.status).toBe('abandoned');
  });

  it('the per-user hourly limit stops a 61st standard run', async () => {
    await client.query('reset role');
    await client.query(`insert into public.runs (user_id, mode, seed, status) select $1, 'standard', g, 'abandoned' from generate_series(1, 60) g`, [C.id]);
    await client.query('set role service_role');
    await expectHttp(startRun(deps(), C, { mode: 'standard' }), 429, 'too_many_runs');
    expect((await startRun(deps(), C, { mode: 'daily' })).mode).toBe('daily'); // Dailies still start
  });
});
