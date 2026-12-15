// Test-only Db over node-postgres, acting as service_role on a local Postgres that has
// scripts/sqltest/supabase_stub.sql and sql/*.sql applied. Mirrors supabaseDb() query by query.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import type { Db, Profile, RunRow } from './db';

const ROOT = join(import.meta.dirname, '../../..');

export async function freshDatabase(): Promise<{ db: Db; client: pg.Client; drop: () => Promise<void> }> {
  const base = { host: process.env.PEELED_PG_HOST, port: Number(process.env.PEELED_PG_PORT ?? 5432), user: 'postgres' };
  const name = `peeled_it_${process.pid}_${Date.now()}`;
  const admin = new pg.Client({ ...base, database: 'postgres' });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const client = new pg.Client({ ...base, database: name });
  await client.connect();
  // Drop the psql-only \if block: run as a new Supabase project (no automatic table grants),
  // the stricter of the two defaults, so sql/04_grants.sql must do its job.
  const stub = readFileSync(join(ROOT, 'scripts/sqltest/supabase_stub.sql'), 'utf8').replace(/^\\if[\s\S]*?^\\endif\n/m, '');
  await client.query(stub);
  for (const f of readdirSync(join(ROOT, 'sql')).filter((f) => /^\d+_.*\.sql$/.test(f)).sort()) {
    await client.query(readFileSync(join(ROOT, 'sql', f), 'utf8'));
  }
  await client.query('set role service_role');
  return {
    db: pgDb(client),
    client,
    drop: async () => {
      await client.end();
      await admin.query(`drop database ${name}`);
      await admin.end();
    },
  };
}

const RUN_COLS = `id, user_id, mode, gen_version, seed::float8 as seed, daily_day::text as daily_day,
  to_json(started_at)#>>'{}' as started_at, status, score, device`;
const PROFILE_COLS = `id, player_id, username::text as username, share_code,
  to_json(username_changed_at)#>>'{}' as username_changed_at, to_json(guest_imported_at)#>>'{}' as guest_imported_at`;

export function pgDb(c: pg.Client): Db {
  const one = async <T,>(sql: string, args: unknown[] = []) => ((await c.query(sql, args)).rows[0] as T | undefined) ?? null;
  const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
  return {
    getProfile: (id) => one<Profile>(`select ${PROFILE_COLS} from public.profiles where id = $1`, [id]),
    async insertProfile(id, username) {
      try {
        return (await one<Profile>(`insert into public.profiles (id, username) values ($1, $2) returning ${PROFILE_COLS}`, [id, username]))!;
      } catch (e) {
        if (!isUnique(e)) throw e;
        return (e as Error).message.includes('profiles_pkey') ? 'exists' : 'taken';
      }
    },
    async renameProfile(id, username) {
      try {
        const p = (await one<Profile>(
          `update public.profiles set username = $2, username_changed_at = now() where id = $1 returning ${PROFILE_COLS}`, [id, username]))!;
        await c.query('update public.public_scores set username = $2 where player_id = $1', [p.player_id, username]);
        return p;
      } catch (e) {
        if (isUnique(e)) return 'taken';
        throw e;
      }
    },
    findDailyRun: (u, day) => one<RunRow>(
      `select ${RUN_COLS} from public.runs where user_id = $1 and mode = 'daily' and daily_day = $2`, [u, day]),
    async insertRun(r) {
      try {
        return (await one<RunRow>(
          `insert into public.runs (user_id, mode, seed, gen_version, daily_day) values ($1, $2, $3, $4, $5) returning ${RUN_COLS}`,
          [r.user_id, r.mode, r.seed, r.gen_version, r.daily_day ?? null]))!;
      } catch (e) {
        if (isUnique(e)) return 'duplicate';
        throw e;
      }
    },
    async countRunsStartedSince(u, since) {
      return Number((await c.query(`select count(*) from public.runs where user_id = $1 and mode in ('standard','daily') and started_at >= $2`, [u, since])).rows[0].count);
    },
    async abandonStartedStandard(u) {
      await c.query(`update public.runs set status = 'abandoned' where user_id = $1 and mode = 'standard' and status = 'started'`, [u]);
    },
    getRun: (id) => one<RunRow>(`select ${RUN_COLS} from public.runs where id = $1`, [id]),
    async baseline(u, mode, device) {
      const r = (await c.query(`select coalesce(max(score), 0) as best, count(*) as runs from public.runs
        where user_id = $1 and mode = $2 and device = $3 and status = 'verified'`, [u, mode, device])).rows[0];
      return { best: Number(r.best), runs: Number(r.runs) };
    },
    async finishRun(a) {
      try {
        await c.query('select public.finish_run($1, $2, $3, $4, $5, $6, $7, $8)', [a.runId, a.status, a.score, a.device,
          a.keyLog == null ? null : JSON.stringify(a.keyLog), a.summary == null ? null : JSON.stringify(a.summary), a.flags, a.clientVersion]);
        return 'ok';
      } catch (e) {
        if ((e as Error).message.includes('run_not_open')) return 'not_open';
        throw e;
      }
    },
    async dailyPercentile(day, score) {
      const r = (await c.query(`select count(*) as players, count(*) filter (where score < $2) as lower from public.runs
        where mode = 'daily' and daily_day = $1 and status = 'verified'`, [day, score])).rows[0];
      const players = Number(r.players);
      return { players, percentile: players ? Math.round((100 * Number(r.lower)) / players) : null };
    },
    getStreak: (u) => one(`select current, best, last_day::text as last_day from public.streaks where user_id = $1`, [u]),
    async claimGuestImport(u) {
      return ((await c.query(`update public.profiles set guest_imported_at = now() where id = $1 and guest_imported_at is null returning id`, [u])).rowCount ?? 0) > 0;
    },
    async insertImportedRuns(rows) {
      for (const r of rows) {
        await c.query(`insert into public.runs (user_id, mode, status, seed, gen_version, device, started_at, submitted_at, score, key_log, summary, client_version)
          values ($1, 'guest_import', 'verified', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [r.user_id, r.seed, r.gen_version, r.device, r.started_at, r.submitted_at, r.score, JSON.stringify(r.key_log), JSON.stringify(r.summary), r.client_version]);
      }
    },
    async shareCodeExists(code) {
      return ((await c.query('select 1 from public.profiles where share_code = $1', [code])).rowCount ?? 0) > 0;
    },
    async insertShareOpen(code) {
      return (await c.query('insert into public.share_opens (share_code) values ($1) returning id', [code])).rows[0].id;
    },
    async markSharePlayed(id) {
      await c.query('update public.share_opens set played = true where id = $1', [id]);
    },
    async ping() { await c.query('select 1 from public.profiles limit 1'); },
    async expireStaleRuns() {
      return (await c.query(`update public.runs set status = 'abandoned' where status = 'started' and started_at < now() - interval '24 hours'`)).rowCount ?? 0;
    },
  };
}
