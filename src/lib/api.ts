// Calls to /api/* (Netlify Functions). Network failures, 429 and 5xx throw (worth retrying);
// other 4xx come back as { ok: false } with the server's short error code.
import { accessToken } from './supabase';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; body: Record<string, unknown> };

export class RetryableError extends Error {}

export async function api<T>(path: string, body?: unknown, opts: { auth?: boolean; keepalive?: boolean } = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (opts.auth !== false) {
    const token = await accessToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body), keepalive: opts.keepalive,
    });
  } catch {
    throw new RetryableError('network');
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return { ok: true, data: json as T };
  if (res.status === 429 && json.error !== 'too_many_runs' && json.error !== 'rename_too_soon') throw new RetryableError('rate_limited');
  if (res.status >= 500) throw new RetryableError(String(json.error ?? res.status));
  return { ok: false, status: res.status, error: String(json.error ?? 'error'), body: json };
}

// Response shapes (mirror netlify/functions/_lib/handlers.ts)
export interface DailyInfo { day: string; number: number; seed: number; resetsAt: number; serverNow: number }
export interface StartRunResult {
  runId: string; seed: number; genVersion: number; startedAt: number; serverNow: number; resumed: boolean;
  mode: 'standard' | 'daily'; dailyDay: string | null; dailyNumber: number | null;
}
export interface StreakView { current: number; best: number; lastDay: string | null }
export interface SubmitRunResult {
  runId: string; score: number; status: 'verified' | 'flagged' | 'rejected'; mode: string; dailyDay: string | null;
  percentile?: number | null; players?: number; streak?: StreakView;
}
export interface ProfileView { username: string; shareCode: string; usernameChangedAt: string | null; guestImported: boolean; created: boolean }
