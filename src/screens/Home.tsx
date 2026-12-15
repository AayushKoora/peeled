import type { GuestData, GuestRun } from '../lib/guestStore';
import { bestFor } from '../lib/stats';
import { formatCountdown, useNow } from '../lib/useNow';
import { dailyNumber, dayCentral, nextMidnightCentral } from '../game/daily';

export function Home({ guest, todaysDaily, onPlay, onDaily, onOpenRun, onStats, onSettings, preload }: {
  guest: GuestData;
  todaysDaily: GuestRun | undefined;
  onPlay: () => void;
  onDaily: () => void;
  onOpenRun: (id: string) => void;
  onStats: () => void;
  onSettings: () => void;
  preload: () => void;
}) {
  const now = useNow();
  const day = dayCentral(now);
  const number = dailyNumber(day);
  const kb = bestFor(guest.runs, 'standard', 'keyboard');
  const touch = bestFor(guest.runs, 'standard', 'touch');

  return (
    <main className="home">
      <header className="brand">
        <h1>Peeled</h1>
        <p className="tag">Mental math, sliced. 120 seconds, as many as you can.</p>
      </header>

      <section className="card play-card">
        <button className="big" onClick={onPlay} onPointerEnter={preload} onFocus={preload} autoFocus>Play</button>
        <p className="muted">
          {kb == null && touch == null ? 'No runs yet. Type each answer; no Enter needed.'
            : <>Best {kb != null && <>⌨️ <b>{kb}</b></>}{kb != null && touch != null && ' · '}{touch != null && <>📱 <b>{touch}</b></>}</>}
        </p>
      </section>

      <section className="card daily-card">
        <h2>Daily #{number}</h2>
        {todaysDaily ? (
          <>
            <p>You scored <b className="num">{todaysDaily.score}</b> today.</p>
            <p className="muted">Next Daily in {formatCountdown(nextMidnightCentral(now) - now)}</p>
            <button onClick={() => onOpenRun(todaysDaily.id)}>See result &amp; share</button>
          </>
        ) : (
          <>
            <p className="muted">Same problems for everyone today. One try.</p>
            <button className="primary" onClick={onDaily} onPointerEnter={preload}>Play the Daily</button>
          </>
        )}
        <p className="fine">Guest Dailies are just for you: they aren't ranked.</p>
      </section>

      <nav className="row">
        <button onClick={onStats}>Stats</button>
        <button onClick={onSettings}>Settings</button>
      </nav>
      <p className="fine">Playing as <b>{guest.name}</b> (guest). Your runs stay on this device.</p>
    </main>
  );
}
