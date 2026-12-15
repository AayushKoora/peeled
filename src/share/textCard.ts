// §11.1 text share card.
import type { Op } from '../game/problems';
import type { InputDevice } from '../game/engine';
import type { RunSummary } from '../game/replay';
import type { Palette } from '../lib/settings';
import { OPS } from '../lib/stats';

/** Placeholder until the domain is picked (§17). */
export const SITE_HOST = 'peeled.app';

export type Speed = 'fast' | 'steady' | 'slow' | 'none';

const OP_EMOJI: Record<Op, string> = { '+': '➕', '-': '➖', x: '✖️', '/': '➗' };
const SQUARES: Record<Palette, Record<Speed, string>> = {
  colorblind: { fast: '🟦', steady: '⬜', slow: '🟧', none: '⬛' },
  classic: { fast: '🟩', steady: '🟨', slow: '🟥', none: '⬛' },
};

/** Each op's average vs the run's overall average: <85% fast, 85–115% steady, >115% slow. */
export function opSpeeds(s: RunSummary): Record<Op, Speed> {
  let n = 0, total = 0;
  for (const op of OPS) { const o = s.ops[op]; if (o.avgMs != null) { n += o.n; total += o.avgMs * o.n; } }
  const overall = n ? total / n : 0;
  const out = {} as Record<Op, Speed>;
  for (const op of OPS) {
    const a = s.ops[op].avgMs;
    if (a == null || !overall) out[op] = 'none';
    else { const k = a / overall; out[op] = k < 0.85 ? 'fast' : k > 1.15 ? 'slow' : 'steady'; }
  }
  return out;
}

export interface ShareInput {
  mode: 'standard' | 'daily';
  dailyNumber?: number;
  device: InputDevice;
  score: number;
  bestCombo: number;
  percentile?: number | null;   // Daily only, when known
  summary: RunSummary;
  palette: Palette;
  shareCode?: string | null;    // signed-in players only (§11.1)
}

export function shareUrl(i: Pick<ShareInput, 'mode' | 'dailyNumber' | 'shareCode'>): string {
  const path = i.mode === 'daily' && i.dailyNumber ? `/d/${i.dailyNumber}` : '/';
  return `${SITE_HOST}${path}${i.shareCode ? `?s=${i.shareCode}` : ''}`;
}

export function buildShareText(i: ShareInput): string {
  const icon = i.device === 'touch' ? '📱' : '⌨️';
  const title = i.mode === 'daily' && i.dailyNumber ? `Peeled — Daily #${i.dailyNumber} ${icon}` : `Peeled — 120 s ${icon}`;
  const parts = [`Score: ${i.score}`];
  if (i.bestCombo >= 3) parts.push(`best combo ${i.bestCombo}x`);
  if (i.mode === 'daily' && i.percentile != null) parts.push(`beat ${i.percentile}% so far`);
  const speeds = opSpeeds(i.summary);
  const squares = OPS.map((op) => `${OP_EMOJI[op]}${SQUARES[i.palette][speeds[op]]}`).join(' ');
  return [title, parts.join(' · '), squares, shareUrl(i)].join('\n');
}
