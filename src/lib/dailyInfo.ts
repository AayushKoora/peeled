// Today's Daily (§7.1). Cached per Central day, so a Daily can start without the network once
// it has been fetched today. Guest-only builds (no server) use the public placeholder seed.
import { api, type DailyInfo } from './api';
import { HAS_SERVER } from './config';
import { dailyNumber, dayCentral, nextMidnightCentral, placeholderDailySeed } from '../game/daily';

const KEY = 'peeled:v1:dailyInfo';

function cached(): DailyInfo | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DailyInfo | null;
    return d && d.day === dayCentral() ? d : null;
  } catch { return null; }
}

export function localDailyInfo(): DailyInfo {
  const now = Date.now();
  const day = dayCentral(now);
  return { day, number: dailyNumber(day), seed: placeholderDailySeed(day), resetsAt: nextMidnightCentral(now), serverNow: now };
}

/** Today's Daily, or null if it can't be fetched (offline and nothing cached). */
export async function getDailyInfo(): Promise<DailyInfo | null> {
  if (!HAS_SERVER) return localDailyInfo();
  const c = cached();
  if (c) return c;
  try {
    const r = await api<DailyInfo>('daily-info', undefined, { auth: false });
    if (!r.ok) return null;
    try { localStorage.setItem(KEY, JSON.stringify(r.data)); } catch { /* ignore */ }
    return r.data;
  } catch {
    return null;
  }
}

export function peekDailyInfo(): DailyInfo | null {
  return HAS_SERVER ? cached() : localDailyInfo();
}
