// Every database call the functions make, behind one interface. supabaseDb() is what runs on
// Netlify (secret key, bypasses RLS). Tests run the same handlers on a local Postgres
// (_lib/pgDb.test-helper.ts) so the logic and the SQL are checked together.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { InputDevice, KeyLog } from '../../../src/game/engine';
import type { RunSummary } from '../../../src/game/replay';

export type RunMode = 'standard' | 'daily' | 'guest_import';
export type RunStatus = 'started' | 'verified' | 'flagged' | 'rejected' | 'abandoned';

export interface Profile {
  id: string; player_id: string; username: string; share_code: string;
  username_changed_at: string | null; guest_imported_at: string | null;
}

export interface RunRow {
  id: string; user_id: string; mode: RunMode; gen_version: number; seed: number;
  daily_day: string | null; started_at: string; status: RunStatus; score: number | null;
  device: InputDevice | null;
}

export interface Streak { current: number; best: number; last_day: string | null }

export interface FinishArgs {
  runId: string; status: RunStatus; score: number | null; device: InputDevice;
  keyLog: KeyLog | null; summary: RunSummary | null; flags: string[]; clientVersion: string;
}

export interface ImportRow {
  user_id: string; seed: number; gen_version: number; device: InputDevice; started_at: string;
  submitted_at: string; score: number; key_log: KeyLog; summary: RunSummary; client_version: string;
}

export interface Db {
  getProfile(userId: string): Promise<Profile | null>;
  /** 'taken': username in use. 'exists': this user already has a profile. */
  insertProfile(userId: string, username: string): Promise<Profile | 'taken' | 'exists'>;
  renameProfile(userId: string, username: string): Promise<Profile | 'taken'>;
  findDailyRun(userId: string, day: string): Promise<RunRow | null>;
  insertRun(row: { user_id: string; mode: 'standard' | 'daily'; seed: number; gen_version: number; daily_day?: string }): Promise<RunRow | 'duplicate'>;
  countRunsStartedSince(userId: string, sinceIso: string): Promise<number>;
  abandonStartedStandard(userId: string): Promise<void>;
  getRun(runId: string): Promise<RunRow | null>;
  /** Best verified score and verified run count, same mode and device. */
  baseline(userId: string, mode: RunMode, device: InputDevice): Promise<{ best: number; runs: number }>;
  finishRun(a: FinishArgs): Promise<'ok' | 'not_open'>;
  /** Share of today's verified Dailies with a strictly lower score, and how many there are. */
  dailyPercentile(day: string, score: number): Promise<{ percentile: number | null; players: number }>;
  getStreak(userId: string): Promise<Streak | null>;
  /** Sets guest_imported_at if it was null. False if it was already set. */
  claimGuestImport(userId: string): Promise<boolean>;
  insertImportedRuns(rows: ImportRow[]): Promise<void>;
  shareCodeExists(code: string): Promise<boolean>;
  insertShareOpen(code: string): Promise<string>;
  markSharePlayed(openId: string): Promise<void>;
  ping(): Promise<void>;
  expireStaleRuns(): Promise<number>;
}

const RUN_COLS = 'id, user_id, mode, gen_version, seed, daily_day, started_at, status, score, device';
const PROFILE_COLS = 'id, player_id, username, share_code, username_changed_at, guest_imported_at';

function fail(where: string, error: { message: string; code?: string }): never {
  throw new Error(`${where}: ${error.code ?? ''} ${error.message}`);
}

export function supabaseDb(admin: SupabaseClient): Db {
  return {
    async getProfile(userId) {
      const { data, error } = await admin.from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle();
      if (error) fail('getProfile', error);
      return data as Profile | null;
    },
    async insertProfile(userId, username) {
      const { data, error } = await admin.from('profiles').insert({ id: userId, username }).select(PROFILE_COLS).single();
      if (error?.code === '23505') return error.message.includes('profiles_pkey') ? 'exists' : 'taken';
      if (error) fail('insertProfile', error);
      return data as Profile;
    },
    async renameProfile(userId, username) {
      const { data, error } = await admin.from('profiles')
        .update({ username, username_changed_at: new Date().toISOString() })
        .eq('id', userId).select(PROFILE_COLS).single();
      if (error?.code === '23505') return 'taken';
      if (error) fail('renameProfile', error);
      const p = data as Profile;
      const up = await admin.from('public_scores').update({ username }).eq('player_id', p.player_id);
      if (up.error) fail('renameProfile/public_scores', up.error);
      return p;
    },
    async findDailyRun(userId, day) {
      const { data, error } = await admin.from('runs').select(RUN_COLS)
        .eq('user_id', userId).eq('mode', 'daily').eq('daily_day', day).maybeSingle();
      if (error) fail('findDailyRun', error);
      return data as RunRow | null;
    },
    async insertRun(row) {
      const { data, error } = await admin.from('runs').insert(row).select(RUN_COLS).single();
      if (error?.code === '23505') return 'duplicate';
      if (error) fail('insertRun', error);
      return data as RunRow;
    },
    async countRunsStartedSince(userId, sinceIso) {
      const { count, error } = await admin.from('runs').select('id', { count: 'exact', head: true })
        .eq('user_id', userId).in('mode', ['standard', 'daily']).gte('started_at', sinceIso);
      if (error) fail('countRunsStartedSince', error);
      return count ?? 0;
    },
    async abandonStartedStandard(userId) {
      const { error } = await admin.from('runs').update({ status: 'abandoned' })
        .eq('user_id', userId).eq('mode', 'standard').eq('status', 'started');
      if (error) fail('abandonStartedStandard', error);
    },
    async getRun(runId) {
      const { data, error } = await admin.from('runs').select(RUN_COLS).eq('id', runId).maybeSingle();
      if (error) fail('getRun', error);
      return data as RunRow | null;
    },
    async baseline(userId, mode, device) {
      const q = () => admin.from('runs').select('score', { count: 'exact' })
        .eq('user_id', userId).eq('mode', mode).eq('device', device).eq('status', 'verified');
      const { data, count, error } = await q().order('score', { ascending: false }).limit(1);
      if (error) fail('baseline', error);
      return { best: (data?.[0]?.score as number | undefined) ?? 0, runs: count ?? 0 };
    },
    async finishRun(a) {
      const { error } = await admin.rpc('finish_run', {
        p_run: a.runId, p_status: a.status, p_score: a.score, p_device: a.device, p_key_log: a.keyLog,
        p_summary: a.summary, p_flags: a.flags, p_client_version: a.clientVersion,
      });
      if (error?.message.includes('run_not_open')) return 'not_open';
      if (error) fail('finishRun', error);
      return 'ok';
    },
    async dailyPercentile(day, score) {
      const base = () => admin.from('runs').select('id', { count: 'exact', head: true })
        .eq('mode', 'daily').eq('daily_day', day).eq('status', 'verified');
      const [all, lower] = await Promise.all([base(), base().lt('score', score)]);
      if (all.error) fail('dailyPercentile', all.error);
      if (lower.error) fail('dailyPercentile', lower.error);
      const players = all.count ?? 0;
      return { players, percentile: players ? Math.round((100 * (lower.count ?? 0)) / players) : null };
    },
    async getStreak(userId) {
      const { data, error } = await admin.from('streaks').select('current, best, last_day').eq('user_id', userId).maybeSingle();
      if (error) fail('getStreak', error);
      return data as Streak | null;
    },
    async claimGuestImport(userId) {
      const { data, error } = await admin.from('profiles').update({ guest_imported_at: new Date().toISOString() })
        .eq('id', userId).is('guest_imported_at', null).select('id');
      if (error) fail('claimGuestImport', error);
      return (data?.length ?? 0) > 0;
    },
    async insertImportedRuns(rows) {
      if (!rows.length) return;
      const { error } = await admin.from('runs').insert(rows.map((r) => ({ ...r, mode: 'guest_import', status: 'verified' })));
      if (error) fail('insertImportedRuns', error);
    },
    async shareCodeExists(code) {
      const { count, error } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('share_code', code);
      if (error) fail('shareCodeExists', error);
      return (count ?? 0) > 0;
    },
    async insertShareOpen(code) {
      const { data, error } = await admin.from('share_opens').insert({ share_code: code }).select('id').single();
      if (error) fail('insertShareOpen', error);
      return (data as { id: string }).id;
    },
    async markSharePlayed(openId) {
      const { error } = await admin.from('share_opens').update({ played: true }).eq('id', openId);
      if (error) fail('markSharePlayed', error);
    },
    async ping() {
      const { error } = await admin.from('profiles').select('id').limit(1);
      if (error) fail('ping', error);
    },
    async expireStaleRuns() {
      const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
      const { data, error } = await admin.from('runs').update({ status: 'abandoned' })
        .eq('status', 'started').lt('started_at', cutoff).select('id');
      if (error) fail('expireStaleRuns', error);
      return data?.length ?? 0;
    },
  };
}
