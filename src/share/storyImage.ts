// §11.2 story image: 1080×1920 PNG drawn with the 2D canvas API, same-origin only.
import type { RunSummary } from '../game/replay';
import type { InputDevice } from '../game/engine';
import { paletteColors, type Palette } from '../lib/settings';
import { OPS, OP_SYMBOL } from '../lib/stats';
import { opSpeeds, shareUrl, type Speed } from './textCard';

export interface StoryInput {
  mode: 'standard' | 'daily';
  dailyNumber?: number;
  device: InputDevice;
  score: number;
  bestCombo: number;
  newBest: boolean;
  percentile?: number | null;
  summary: RunSummary;
  palette: Palette;
  shareCode?: string | null;
}

const W = 1080, H = 1920;
const INK = '#2a1a0e';
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export async function buildStoryImage(i: StoryInput): Promise<File> {
  if (document.fonts?.ready) await document.fonts.ready;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;

  // background: sunny top, wooden dojo floor below
  g.fillStyle = '#ffd23f';
  g.fillRect(0, 0, W, H);
  const floorY = 1180;
  for (let x = 0, k = 0; x < W; x += 120, k++) {
    g.fillStyle = k % 2 ? '#b07040' : '#c0844e';
    g.fillRect(x, floorY, 120, H - floorY);
    g.fillStyle = '#7a4a24';
    g.fillRect(x, floorY, 4, H - floorY);
  }
  g.fillStyle = '#3e2716';
  g.fillRect(0, floorY - 14, W, 14);

  // title
  g.fillStyle = INK;
  g.textAlign = 'center';
  g.font = `bold 120px ${FONT}`;
  g.fillText('Peeled', W / 2, 200);
  g.font = `bold 60px ${FONT}`;
  const label = i.mode === 'daily' && i.dailyNumber ? `Daily #${i.dailyNumber}` : '120-second run';
  g.fillText(`${label}  ${i.device === 'touch' ? '📱' : '⌨️'}`, W / 2, 300);

  // score card
  roundRect(g, 140, 370, 800, 420, 48);
  g.fillStyle = '#fffaf0';
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = INK;
  g.font = `bold 300px ${FONT}`;
  g.fillText(String(i.score), W / 2, 680);
  g.font = `bold 48px ${FONT}`;
  const sub = [i.newBest ? 'New best!' : null, i.bestCombo >= 3 ? `best combo ${i.bestCombo}×` : null].filter(Boolean).join(' · ');
  if (sub) g.fillText(sub, W / 2, 755);

  // op squares, drawn (not emoji) with symbols so colour is never the only cue
  const col = paletteColors(i.palette);
  const fill: Record<Speed, string> = { fast: hex(col.good), steady: '#d9d2c5', slow: hex(col.bad), none: '#5a4a3a' };
  const word: Record<Speed, string> = { fast: 'fast', steady: 'steady', slow: 'slow', none: '—' };
  const speeds = opSpeeds(i.summary);
  const size = 190, gap = 30, x0 = (W - (size * 4 + gap * 3)) / 2, y0 = 850;
  OPS.forEach((op, k) => {
    const x = x0 + k * (size + gap);
    roundRect(g, x, y0, size, size, 32);
    g.fillStyle = fill[speeds[op]];
    g.fill();
    g.fillStyle = speeds[op] === 'steady' ? INK : '#ffffff';
    g.font = `bold 110px ${FONT}`;
    g.fillText(OP_SYMBOL[op], x + size / 2, y0 + 120);
    g.font = `bold 34px ${FONT}`;
    g.fillText(word[speeds[op]], x + size / 2, y0 + 168);
  });
  if (i.mode === 'daily' && i.percentile != null) {
    g.fillStyle = INK;
    g.font = `bold 52px ${FONT}`;
    g.fillText(`Beat ${i.percentile}% of players so far`, W / 2, 1120);
  }

  drawBanana(g, W / 2, 1500, i.newBest);

  // URL plate
  roundRect(g, 160, 1760, 760, 100, 50);
  g.fillStyle = '#fffaf0';
  g.fill();
  g.fillStyle = INK;
  g.font = `bold 46px ${FONT}`;
  g.fillText(shareUrl(i), W / 2, 1826);

  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
  const name = i.mode === 'daily' && i.dailyNumber ? `peeled-daily-${i.dailyNumber}.png` : `peeled-${i.score}.png`;
  return new File([blob], name, { type: 'image/png' });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The banana: sunglasses by default, arms up for a new best. */
function drawBanana(g: CanvasRenderingContext2D, cx: number, cy: number, cheer: boolean) {
  g.save();
  g.translate(cx, cy);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // arms
  g.strokeStyle = INK;
  g.lineWidth = 16;
  g.beginPath();
  if (cheer) { g.moveTo(-90, -20); g.lineTo(-190, -170); g.moveTo(90, -20); g.lineTo(190, -170); }
  else { g.moveTo(-90, 0); g.lineTo(-170, 70); g.lineTo(-120, 110); g.moveTo(90, 0); g.lineTo(170, 70); g.lineTo(120, 110); }
  g.stroke();
  // body: a curved crescent
  g.beginPath();
  g.moveTo(-40, -230);
  g.bezierCurveTo(130, -170, 150, 120, 30, 230);
  g.bezierCurveTo(-20, 270, -90, 250, -110, 200);
  g.bezierCurveTo(10, 120, 10, -100, -70, -200);
  g.closePath();
  g.fillStyle = '#ffe14d';
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = INK;
  g.stroke();
  // stem and tip
  g.fillStyle = '#6b4a1f';
  g.beginPath(); g.ellipse(-55, -228, 22, 14, -0.6, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(-100, 212, 14, 10, 0.4, 0, Math.PI * 2); g.fill();
  // sunglasses
  g.fillStyle = INK;
  g.beginPath(); g.ellipse(0, -60, 34, 24, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(74, -50, 30, 22, 0, 0, Math.PI * 2); g.fill();
  g.lineWidth = 8;
  g.beginPath(); g.moveTo(30, -58); g.lineTo(46, -55); g.stroke();
  // smirk
  g.lineWidth = 8;
  g.beginPath();
  if (cheer) g.arc(40, 10, 36, 0.1 * Math.PI, 0.9 * Math.PI);
  else { g.moveTo(10, 20); g.quadraticCurveTo(45, 38, 80, 8); }
  g.stroke();
  g.restore();
}
