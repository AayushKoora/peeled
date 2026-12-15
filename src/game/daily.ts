// Daily day/number/reset rules (§4). Shared with netlify/functions: the server decides the
// day; the browser uses this only for display and the guest Daily until Stage 4.
export const DAILY_TZ = 'America/Chicago';
/** Set to the real launch date before shipping (§17 open item). Daily #1 is this day. */
export const LAUNCH_DAY = '2026-12-01'; // PLACEHOLDER

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: DAILY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: DAILY_TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** YYYY-MM-DD in Central time. */
export function dayCentral(ms: number = Date.now()): string {
  return dayFmt.format(new Date(ms));
}

export function daysBetween(fromDay: string, toDay: string): number {
  const toUtc = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
  return Math.round((toUtc(toDay) - toUtc(fromDay)) / 86_400_000);
}

export function dailyNumber(day: string): number {
  return daysBetween(LAUNCH_DAY, day) + 1;
}

/** Central offset from UTC at instant ms, in ms (e.g. −6 h = −21 600 000). */
function offsetAt(ms: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant of the next midnight in Central time (handles daylight saving). */
export function nextMidnightCentral(ms: number = Date.now()): number {
  const [y, m, d] = dayCentral(ms).split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d + 1); // tomorrow 00:00 as if it were UTC
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t); // second pass settles DST-change days
  return t;
}

/**
 * Stage 3 placeholder Daily seed so guests can play offline. Stage 4 replaces this with the
 * server's secret HMAC seed from /api/daily-info. Not secret: anyone can compute it.
 */
export function placeholderDailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `peeled-daily-${day}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
