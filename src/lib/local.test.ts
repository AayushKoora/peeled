import { describe, expect, it } from 'vitest';
import { addGuestRun, guestDailyFor, loadGuest, MAX_RUNS, type GuestRun } from './guestStore';
import { allGuestNames, makeGuestName } from './names';
import { bestFor, comboThresholdFrom, opAverages, personalBests, slowestRecent, weakestOp } from './stats';

function memoryKV(limit = Infinity) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('QuotaExceededError'); m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
}

let n = 0;
function fakeRun(over: Partial<GuestRun> = {}): GuestRun {
  n++;
  return {
    id: `r${n}`, mode: 'standard', genVersion: 1, seed: n, keyLog: [[100, '1']], device: 'keyboard',
    playedAt: n * 1000, score: 30 + (n % 7), bestCombo: 4, meanMs: 2000 + n,
    summary: { solves: 30, ops: {
      '+': { n: 8, avgMs: 1500, wrong: 0 }, '-': { n: 8, avgMs: 1800, wrong: 1 },
      x: { n: 7, avgMs: 2500, wrong: 0 }, '/': { n: 7, avgMs: 2200, wrong: 0 } },
      slowest: [{ text: `${n} × 9`, op: 'x', ms: 4000 + n }] },
    ...over,
  };
}

describe('guest names', () => {
  it('every possible name is a valid username shape', () => {
    const names = allGuestNames();
    expect(names.length).toBe(30 * 20 * 90);
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_]{3,16}$/);
    expect(makeGuestName()).toMatch(/^[A-Za-z]+\d{2}$/);
  });
});

describe('guest store', () => {
  it('creates a guest once and keeps the last 200 runs', () => {
    const kv = memoryKV();
    const name = loadGuest(kv).name;
    for (let i = 0; i < MAX_RUNS + 5; i++) addGuestRun(fakeRun(), kv);
    const d = loadGuest(kv);
    expect(d.name).toBe(name);
    expect(d.runs).toHaveLength(MAX_RUNS);
  });
  it('drops old runs instead of failing when storage is full', () => {
    const kv = memoryKV(20_000);
    for (let i = 0; i < 100; i++) addGuestRun(fakeRun(), kv);
    const d = loadGuest(kv);
    expect(d.runs.length).toBeGreaterThan(10);
    expect(d.runs.at(-1)!.id).toBe(`r${n}`);
  });
  it('survives corrupt data', () => {
    const kv = memoryKV();
    kv.setItem('peeled:v1:guest', '{nope');
    expect(loadGuest(kv).runs).toEqual([]);
  });
  it('finds today’s Daily', () => {
    const kv = memoryKV();
    addGuestRun(fakeRun({ mode: 'daily', dailyDay: '2027-01-02', dailyNumber: 19 }), kv);
    expect(guestDailyFor(loadGuest(kv), '2027-01-02')?.dailyNumber).toBe(19);
    expect(guestDailyFor(loadGuest(kv), '2027-01-03')).toBeUndefined();
  });
});

describe('stats', () => {
  it('averages per op weighted by solves, and finds the weakest', () => {
    const runs = [fakeRun(), fakeRun({ summary: { ...fakeRun().summary, ops: {
      '+': { n: 2, avgMs: 3000, wrong: 0 }, '-': { n: 0, avgMs: null, wrong: 0 },
      x: { n: 1, avgMs: 2500, wrong: 1 }, '/': { n: 1, avgMs: 2200, wrong: 0 } } } })];
    const avgs = opAverages(runs);
    expect(avgs.find((a) => a.op === '+')).toEqual({ op: '+', n: 10, wrong: 0, avgMs: 1800 });
    expect(avgs.find((a) => a.op === '-')!.avgMs).toBe(1800);
    expect(weakestOp(avgs)!.op).toBe('x');
  });
  it('personal bests per mode and device', () => {
    const runs = [fakeRun({ score: 40 }), fakeRun({ score: 50, device: 'touch' }), fakeRun({ score: 45 }), fakeRun({ mode: 'daily', score: 60 })];
    expect(personalBests(runs).map((b) => `${b.mode}/${b.device}=${b.score}`)).toEqual(['standard/keyboard=45', 'standard/touch=50', 'daily/keyboard=60']);
    expect(bestFor(runs, 'standard', 'keyboard')).toBe(45);
    expect(bestFor(runs, 'standard', 'touch')).toBe(50);
  });
  it('merges recent slowest problems and derives the combo baseline', () => {
    const runs = Array.from({ length: 25 }, () => fakeRun());
    const slow = slowestRecent(runs);
    expect(slow).toHaveLength(10);
    expect(slow[0].ms).toBeGreaterThan(slow[9].ms);
    expect(comboThresholdFrom(runs.slice(0, 2))).toBe(3000);
    expect(comboThresholdFrom(runs)).toBe(runs.slice(-3).reduce((a, r) => a + r.meanMs!, 0) / 3);
  });
});
