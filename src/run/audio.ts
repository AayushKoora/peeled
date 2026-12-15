// Sound effects are synthesized with Web Audio (no files). Music uses Howler, loaded only
// when a track exists. Audio is unlocked by the Play tap (§10.5).
import type { Settings } from '../lib/settings';

/** Set once a licensed track is added to public/audio (and listed in CREDITS.md). */
const MUSIC_TRACK: string[] | null = null; // e.g. ['/audio/dojo.m4a', '/audio/dojo.ogg']

let ctx: AudioContext | null = null;
let sfxGain: GainNode | null = null;
let noise: AudioBuffer | null = null;
let settings: Settings | null = null;
type HowlLike = { play(): void; stop(): void; volume(v: number): void; unload(): void };
let music: HowlLike | null = null;

/** Call synchronously inside the Play tap handler. */
export function unlockAudio(s: Settings) {
  settings = s;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!sfxGain) {
      sfxGain = ctx.createGain();
      sfxGain.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
  } catch { ctx = null; }
  applyVolumes(s);
}

export function applyVolumes(s: Settings) {
  settings = s;
  if (sfxGain && ctx) sfxGain.gain.setValueAtTime(s.muted ? 0 : s.sfxVolume, ctx.currentTime);
  music?.volume(s.muted ? 0 : s.musicVolume);
}

export async function startMusic() {
  if (!MUSIC_TRACK || music || !settings) return;
  const { Howl } = await import('howler');
  music = new Howl({ src: MUSIC_TRACK, loop: true, html5: false, volume: settings.muted ? 0 : settings.musicVolume });
  music.play();
}

export function stopMusic() {
  music?.stop();
  music?.unload();
  music = null;
}

/** Swish + juicy thump. `pitch` varies it a little between slices. */
export function playSlice(pitch = 1) {
  if (!ctx || !sfxGain || !noise) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(5000 * pitch, t);
  bp.frequency.exponentialRampToValueAtTime(900 * pitch, t + 0.12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
  src.connect(bp).connect(g).connect(sfxGain);
  src.start(t);
  src.stop(t + 0.16);

  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(180 * pitch, t + 0.02);
  o.frequency.exponentialRampToValueAtTime(60, t + 0.14);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t + 0.02);
  og.gain.exponentialRampToValueAtTime(0.35, t + 0.03);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(og).connect(sfxGain);
  o.start(t + 0.02);
  o.stop(t + 0.17);
}

function blip(freq: number, dur: number, vol: number, type: OscillatorType = 'square') {
  if (!ctx || !sfxGain) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxGain);
  o.start(t);
  o.stop(t + dur + 0.01);
}

export const playTick = (urgent: boolean) => blip(urgent ? 1320 : 880, 0.05, 0.12);
export const playWrong = () => blip(140, 0.09, 0.12, 'triangle');
export const playCountdown = (go: boolean) => blip(go ? 1046 : 523, go ? 0.25 : 0.12, 0.15, 'sine');
export const playTier = () => { blip(784, 0.08, 0.12, 'sine'); setTimeout(() => blip(1175, 0.15, 0.12, 'sine'), 70); };
