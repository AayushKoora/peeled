import { useMemo, useRef, useState, type PointerEvent } from 'react';
import type { GuestRun } from '../lib/guestStore';
import { opAverages, OP_NAMES, OP_SYMBOL, personalBests, scoreSeries, slowestRecent, weakestOp } from '../lib/stats';

export function Stats({ runs, onBack }: { runs: GuestRun[]; onBack: () => void }) {
  const avgs = useMemo(() => opAverages(runs), [runs]);
  const weakest = weakestOp(avgs);
  const bests = personalBests(runs);
  const slow = slowestRecent(runs);
  const series = scoreSeries(runs);

  return (
    <main className="page stats">
      <button className="back" onClick={onBack}>← Home</button>
      <h1>Stats</h1>
      {runs.length === 0 ? (
        <section className="card"><p>No runs yet. Play one and your stats show up here.</p></section>
      ) : (
        <>
          {weakest && (
            <section className="card callout">
              <p>Your slowest operation lately is <b>{OP_NAMES[weakest.op].toLowerCase()}</b>, at{' '}
                <b className="num">{(weakest.avgMs! / 1000).toFixed(2)} s</b> a problem.</p>
            </section>
          )}

          <section className="card">
            <h2>Personal bests</h2>
            <div className="tiles">
              {bests.map((b) => (
                <div className="tile" key={`${b.mode}${b.device}`}>
                  <span className="tile-label">{b.mode === 'daily' ? 'Daily' : '120 s'} · {b.device === 'touch' ? '📱 touch' : '⌨️ keyboard'}</span>
                  <span className="tile-value num">{b.score}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Score, last {series.length} run{series.length === 1 ? '' : 's'}</h2>
            <ScoreChart points={series} />
            <details>
              <summary>Show as a table</summary>
              <table><thead><tr><th>#</th><th>Mode</th><th>Score</th><th>Played</th></tr></thead>
                <tbody>{series.map((p, i) => (
                  <tr key={i}><td>{i + 1}</td><td>{p.mode === 'daily' ? 'Daily' : '120 s'}</td><td className="num">{p.score}</td>
                    <td>{new Date(p.playedAt).toLocaleDateString()}</td></tr>))}</tbody></table>
            </details>
          </section>

          <section className="card">
            <h2>Average time per problem, last {Math.min(20, runs.length)} runs</h2>
            <OpBars avgs={avgs} />
          </section>

          {slow.length > 0 && (
            <section className="card">
              <h2>Slowest problems recently</h2>
              <ol className="slowest">
                {slow.map((s, i) => <li key={i}><span>{s.text}</span><span className="num">{(s.ms / 1000).toFixed(2)} s</span></li>)}
              </ol>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function OpBars({ avgs }: { avgs: ReturnType<typeof opAverages> }) {
  const max = Math.max(1, ...avgs.map((a) => a.avgMs ?? 0));
  return (
    <div className="bars" role="table" aria-label="Average time per operation">
      {avgs.map((a) => (
        <div className="bar-row" role="row" key={a.op}>
          <span className="bar-label" role="rowheader"><span aria-hidden>{OP_SYMBOL[a.op]}</span> {OP_NAMES[a.op]}</span>
          <span className="bar-track" role="cell">
            {a.avgMs != null && <span className="bar-fill" style={{ width: `${(100 * a.avgMs) / max}%` }} />}
          </span>
          <span className="bar-value num" role="cell">{a.avgMs == null ? '—' : `${(a.avgMs / 1000).toFixed(2)} s`}</span>
          <span className="bar-n" role="cell">{a.n} solved</span>
        </div>
      ))}
    </div>
  );
}

function ScoreChart({ points }: { points: Array<{ score: number; mode: string; playedAt: number }> }) {
  const W = 640, H = 240, L = 46, R = 12, T = 14, B = 32;
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  if (points.length === 0) return null;
  const maxY = Math.max(10, Math.ceil(Math.max(...points.map((p) => p.score)) / 10) * 10);
  const x = (i: number) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / maxY);
  const ticks = [0, maxY / 2, maxY];
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join('');

  const onMove = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    points.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
    setHover(best);
  };
  const h = hover != null ? points[hover] : null;

  return (
    <div className="chart">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scores of your last ${points.length} runs`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 8} y={y(t) + 7} className="axis" textAnchor="end">{t}</text>
          </g>
        ))}
        <path d={path} className="line" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.score)} r={hover === i ? 6 : 4}
            className={p.mode === 'daily' ? 'dot daily' : 'dot'} />
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cross" />}
        <text x={L} y={H - 4} className="axis">older</text>
        <text x={W - R} y={H - 4} className="axis" textAnchor="end">latest</text>
      </svg>
      <p className="chart-tip" aria-live="polite">
        {h ? <>Run {hover! + 1}: <b className="num">{h.score}</b> · {h.mode === 'daily' ? 'Daily' : '120 s'} · {new Date(h.playedAt).toLocaleDateString()}</>
          : <>Hover or drag over the chart for details. Hollow dots are Dailies.</>}
      </p>
    </div>
  );
}
