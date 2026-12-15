import { useEffect, useMemo, useRef, useState } from 'react';
import type { GuestRun } from '../lib/guestStore';
import type { Settings } from '../lib/settings';
import { bestFor, OPS, OP_NAMES, OP_SYMBOL } from '../lib/stats';
import { buildShareText, opSpeeds, type Speed } from '../share/textCard';
import { buildStoryImage } from '../share/storyImage';
import { formatCountdown, useNow } from '../lib/useNow';
import { nextMidnightCentral } from '../game/daily';
import type { StreakView } from '../lib/api';

/** What the server said about a signed-in run ('offline'/'error': saved locally or not confirmed). */
export interface ServerResult {
  status: 'verified' | 'flagged' | 'rejected' | 'offline' | 'error';
  percentile?: number | null; players?: number; streak?: StreakView;
}

const STATUS_NOTE: Partial<Record<ServerResult['status'], string>> = {
  verified: '✓ Checked and saved',
  flagged: 'Saved. This run is waiting for a quick review before it shows on the boards.',
  rejected: 'This run didn’t pass the checks, so it isn’t counted.',
  offline: 'Played offline: saved on this device only, not to your account.',
  error: 'Couldn’t confirm this run with the server. The score shown is this device’s count.',
};

const SPEED_LABEL: Record<Speed, string> = { fast: 'Fast', steady: 'Steady', slow: 'Slow', none: '—' };

export function Results({ run, server, allRuns, settings, shareCode, onAgain, onHome }: {
  run: GuestRun; server?: ServerResult; allRuns: GuestRun[]; settings: Settings; shareCode?: string | null;
  onAgain: () => void; onHome: () => void;
}) {
  const counted = !server || server.status === 'verified' || server.status === 'flagged' || server.status === 'offline';
  const now = useNow();
  const prevBest = useMemo(
    () => bestFor(allRuns.filter((r) => r.id !== run.id && r.playedAt < run.playedAt), run.mode, run.device),
    [allRuns, run]);
  const newBest = counted && prevBest != null && run.score > prevBest;
  const firstRun = counted && prevBest == null;
  const speeds = opSpeeds(run.summary);
  const shareInput = { mode: run.mode, dailyNumber: run.dailyNumber, device: run.device, score: run.score,
    bestCombo: run.bestCombo, summary: run.summary, palette: settings.palette,
    percentile: server?.players && server.players > 1 ? server.percentile : null,
    shareCode: server && server.status !== 'offline' ? shareCode : null };
  const text = buildShareText(shareInput);

  const [copied, setCopied] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState('');
  const linkRef = useRef<HTMLAnchorElement>(null);

  // Build the PNG as soon as the screen opens, so the share tap needs no await (§11.2).
  useEffect(() => {
    let url: string | null = null, live = true;
    buildStoryImage({ ...shareInput, newBest }).then((f) => {
      if (!live) return;
      url = URL.createObjectURL(f);
      setFile(f); setImgUrl(url);
    }).catch(() => setShareNote('Couldn’t draw the image on this browser.'));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [run.id, settings.palette, newBest, text]);

  const copy = () => {
    setCopied(false);
    navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setShareNote('Copy failed: select the text above instead.'));
  };

  const shareImage = () => {
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).catch(() => { /* cancelled */ });
    } else {
      linkRef.current?.click(); // download fallback
      setShareNote('Image saved. Post it from your photos or downloads.');
    }
  };

  return (
    <main className="page results">
      <p className="eyebrow">{run.mode === 'daily' ? `Daily #${run.dailyNumber}` : '120-second run'} · {run.device === 'touch' ? '📱 touch' : '⌨️ keyboard'}</p>
      <h1 className="score num" data-testid="final-score">{run.score}</h1>
      <p className="badges">
        {newBest && <span className="badge best">New best! (was {prevBest})</span>}
        {firstRun && run.mode === 'standard' && <span className="badge">First run on {run.device === 'touch' ? 'touch' : 'keyboard'}</span>}
        {!newBest && prevBest != null && <span className="badge plain">Best {prevBest}</span>}
        {run.bestCombo >= 3 && <span className="badge plain">Best combo {run.bestCombo}×</span>}
      </p>
      {server && STATUS_NOTE[server.status] && <p className={`status-note status-${server.status}`} role="status">{STATUS_NOTE[server.status]}</p>}
      {run.mode === 'daily' && server?.players != null && (
        <p className="muted">{server.players <= 1 ? 'First to play today!' : `Beat ${server.percentile ?? 0}% of today’s players so far.`}
          {server.streak && server.streak.current > 0 && <> 🔥 {server.streak.current}-day streak.</>}</p>
      )}

      <section className="card">
        <h2>By operation</h2>
        <table className="ops">
          <thead><tr><th>Op</th><th>Solved</th><th>Avg time</th><th>Pace</th><th>Wrong</th></tr></thead>
          <tbody>
            {OPS.map((op) => {
              const o = run.summary.ops[op];
              return (
                <tr key={op}>
                  <td><span className="opsym" aria-hidden>{OP_SYMBOL[op]}</span> <span className="sr-only">{OP_NAMES[op]}</span></td>
                  <td className="num">{o.n}</td>
                  <td className="num">{o.avgMs == null ? '—' : `${(o.avgMs / 1000).toFixed(2)} s`}</td>
                  <td><span className={`pace pace-${speeds[op]} pal-${settings.palette}`}>{SPEED_LABEL[speeds[op]]}</span></td>
                  <td className="num">{o.wrong}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {run.summary.slowest.length > 0 && (
          <>
            <h3>Slowest this run</h3>
            <ol className="slowest">
              {run.summary.slowest.map((s, i) => <li key={i}><span>{s.text}</span><span className="num">{(s.ms / 1000).toFixed(2)} s</span></li>)}
            </ol>
          </>
        )}
      </section>

      <section className="card share">
        <h2>Share</h2>
        <pre className="share-text" data-testid="share-text">{text}</pre>
        <div className="row">
          <button className="primary" onClick={copy}>{copied ? 'Copied ✓' : 'Copy text'}</button>
          <button onClick={shareImage} disabled={!file}>{file ? 'Share image' : 'Drawing image…'}</button>
        </div>
        {shareNote && <p className="fine" role="status">{shareNote}</p>}
        {imgUrl && <img className="story-preview" src={imgUrl} alt={`Story image: score ${run.score}`} />}
        {imgUrl && file && <a ref={linkRef} href={imgUrl} download={file.name} hidden>download</a>}
      </section>

      <nav className="row">
        {run.mode === 'standard'
          ? <button className="big" onClick={onAgain} autoFocus>Play again</button>
          : <p className="muted">Next Daily in {formatCountdown(nextMidnightCentral(now) - now)}</p>}
        <button onClick={onHome}>Home</button>
      </nav>
    </main>
  );
}
