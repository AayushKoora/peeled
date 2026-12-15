// Signed-in state: Supabase session, own profile, own finished runs and streak (read via RLS).
import { useCallback, useEffect, useState } from 'react';
import { HAS_SERVER } from './config';
import { supabase } from './supabase';
import type { GuestRun } from './guestStore';
import type { StreakView } from './api';
import type { RunSummary } from '../game/replay';
import { dailyNumber, dayCentral, daysBetween } from '../game/daily';

export interface ProfileRow {
  username: string; share_code: string; username_changed_at: string | null; guest_imported_at: string | null;
}

/** A finished run from the server, in the same shape the screens use for guest runs. */
export type AccountRun = GuestRun & { status: 'verified' | 'flagged' };

export type AccountState =
  | { status: 'off' }               // guest-only build
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'needsUsername'; userId: string; email: string | null }
  | { status: 'ready'; userId: string; email: string | null; profile: ProfileRow; runs: AccountRun[]; streak: StreakView };

interface RunRowLite {
  id: string; mode: 'standard' | 'daily' | 'guest_import'; device: 'keyboard' | 'touch'; score: number;
  summary: RunSummary; submitted_at: string; daily_day: string | null; status: 'verified' | 'flagged';
  seed: number; gen_version: number;
}

function meanOf(s: RunSummary): number | null {
  let n = 0, total = 0;
  for (const o of Object.values(s.ops)) if (o.avgMs != null) { n += o.n; total += o.avgMs * o.n; }
  return n ? total / n : null;
}

export function toAccountRun(r: RunRowLite): AccountRun {
  return {
    id: r.id, mode: r.mode === 'daily' ? 'daily' : 'standard', genVersion: r.gen_version, seed: Number(r.seed), keyLog: [],
    device: r.device, playedAt: Date.parse(r.submitted_at), score: r.score, summary: r.summary, bestCombo: 0,
    meanMs: meanOf(r.summary), status: r.status,
    ...(r.daily_day ? { dailyDay: r.daily_day, dailyNumber: dailyNumber(r.daily_day) } : {}),
  };
}

export function streakView(row: { current: number; best: number; last_day: string | null } | null): StreakView {
  if (!row) return { current: 0, best: 0, lastDay: null };
  const fresh = row.last_day != null && daysBetween(row.last_day, dayCentral()) <= 1;
  return { current: fresh ? row.current : 0, best: row.best, lastDay: row.last_day };
}

async function load(userId: string, email: string | null): Promise<AccountState> {
  const sb = supabase();
  const { data: profile, error } = await sb.from('profiles')
    .select('username, share_code, username_changed_at, guest_imported_at').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (!profile) return { status: 'needsUsername', userId, email };
  const [runs, streak] = await Promise.all([
    sb.from('runs').select('id, mode, device, score, summary, submitted_at, daily_day, status, seed, gen_version')
      .in('status', ['verified', 'flagged']).order('submitted_at', { ascending: true }).limit(1000),
    sb.from('streaks').select('current, best, last_day').maybeSingle(),
  ]);
  if (runs.error) throw runs.error;
  return {
    status: 'ready', userId, email, profile: profile as ProfileRow,
    runs: ((runs.data ?? []) as RunRowLite[]).filter((r) => r.summary).map(toAccountRun),
    streak: streakView(streak.data as never),
  };
}

export function useAccount(): { account: AccountState; refresh: () => Promise<void>; signOut: () => Promise<void> } {
  const [account, setAccount] = useState<AccountState>(HAS_SERVER ? { status: 'loading' } : { status: 'off' });

  const sync = useCallback(async () => {
    if (!HAS_SERVER) return;
    const { data } = await supabase().auth.getSession();
    const u = data.session?.user;
    if (!u) { setAccount({ status: 'signedOut' }); return; }
    try {
      setAccount(await load(u.id, u.email ?? null));
    } catch (e) {
      console.error(e);
      // Offline or Supabase unreachable: keep playing as a guest until it comes back.
      setAccount((a) => (a.status === 'ready' ? a : { status: 'signedOut' }));
    }
  }, []);

  useEffect(() => {
    if (!HAS_SERVER) return;
    void sync();
    const { data } = supabase().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(() => void sync(), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [sync]);

  const signOut = useCallback(async () => {
    await supabase().auth.signOut();
    setAccount({ status: 'signedOut' });
  }, []);

  return { account, refresh: sync, signOut };
}
