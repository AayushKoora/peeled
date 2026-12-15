// Player settings, saved in localStorage under peeled:v1:settings (§10.5, §10.6).
export type MotionSetting = 'auto' | 'reduced' | 'full';
export type Palette = 'colorblind' | 'classic';

export interface Settings {
  motion: MotionSetting;
  palette: Palette;
  bigText: boolean;
  musicVolume: number; // 0–1
  sfxVolume: number;   // 0–1
  muted: boolean;
}

const KEY = 'peeled:v1:settings';
export const DEFAULT_SETTINGS: Settings = {
  motion: 'auto', palette: 'colorblind', bigText: false, musicVolume: 0.5, sfxVolume: 0.8, muted: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* storage blocked or corrupt: use defaults */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function prefersReducedMotion(s: Settings): boolean {
  if (s.motion === 'reduced') return true;
  if (s.motion === 'full') return false;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Colours that change with the palette setting: blue/orange/grey by default (§10.6). */
export function paletteColors(p: Palette) {
  return p === 'classic'
    ? { good: 0x2e9e44, warn: 0xe8b400, bad: 0xd8342c, neutral: 0x8a8a8a }
    : { good: 0x1f6fd1, warn: 0xf08a00, bad: 0xf08a00, neutral: 0x8a8a8a };
}
