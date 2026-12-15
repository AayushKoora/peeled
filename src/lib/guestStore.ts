// Guest data in localStorage under peeled:v1:guest (§11.6): name and the last 200 runs with
// their key logs. Personal bests and stats are derived from the runs, never stored twice.
import type { InputDevice, KeyLog } from '../game/engine';
import type { RunSummary } from '../game/replay';
import { makeGuestName } from './names';

export type GuestMode = 'standard' | 'daily';

export interface GuestRun {
  id: string;
  mode: GuestMode;
  genVersion: number;
  seed: number;
  keyLog: KeyLog;
  device: InputDevice;
  playedAt: number;          // ms since epoch (display only)
  score: number;
  summary: RunSummary;
  bestCombo: number;
  meanMs: number | null;     // mean solve time, for the combo baseline
  dailyDay?: string;         // Daily only: Central day it was played
  dailyNumber?: number;
}

export interface GuestData { v: 1; name: string; runs: GuestRun[] }

export const GUEST_KEY = 'peeled:v1:guest';
export const MAX_RUNS = 200;

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): KV | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

export function loadGuest(kv: KV | null = store()): GuestData {
  try {
    const raw = kv?.getItem(GUEST_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.v === 1 && typeof d.name === 'string' && Array.isArray(d.runs)) return d as GuestData;
    }
  } catch { /* corrupt: start fresh below */ }
  const fresh: GuestData = { v: 1, name: makeGuestName(), runs: [] };
  saveGuest(fresh, kv);
  return fresh;
}

/** Saves, dropping the oldest runs if storage is full. Returns what was actually kept. */
export function saveGuest(d: GuestData, kv: KV | null = store()): GuestData {
  if (!kv) return d;
  let data = d;
  for (;;) {
    try {
      kv.setItem(GUEST_KEY, JSON.stringify(data));
      return data;
    } catch {
      if (data.runs.length === 0) return data;
      data = { ...data, runs: data.runs.slice(Math.ceil(data.runs.length / 4)) };
    }
  }
}

export function addGuestRun(run: GuestRun, kv: KV | null = store()): GuestData {
  const d = loadGuest(kv);
  return saveGuest({ ...d, runs: [...d.runs, run].slice(-MAX_RUNS) }, kv);
}

export function guestDailyFor(d: GuestData, day: string): GuestRun | undefined {
  return d.runs.find((r) => r.mode === 'daily' && r.dailyDay === day);
}
