import type { GuestRun } from '../lib/guestStore';
import type { AccountState } from '../lib/account';
import type { StreakView } from '../lib/api';
import { bestFor } from '../lib/stats';
import { formatCountdown, useNow } from '../lib/useNow';
import { dailyNumber, dayCentral, nextMidnightCentral } from '../game/daily';

export function Home({ runs, todaysDaily, onPlay, onDaily, onOpenRun, onStats, onSettings, preload,
  account, guestName, streak, starting, notice, onSignIn }: {
  runs: GuestRun[];
  account: AccountState;
  guestName: string;
  streak: StreakView | null;
  starting: boolean;
  notice: string;
  onSignIn: () => void;
  todaysDaily: GuestRun | undefined;
  onPlay: () => void;
  onDaily: () => void;
  onOpenRun: (id: string) => void;
  onStats: () => void;
  onSettings: () => void;
  preload: () => void;
}) {
  const now = useNow();
  const signedIn = account.status === 'ready';
  const day = dayCentral(now);
  const number = dailyNumber(day);
  const kb = bestFor(runs, 'standard', 'keyboard');
  const touch = bestFor(runs, 'standard', 'touch');

  return (
    <main className="home">
      <header className="brand">
        <h1>Peeled</h1>
        <p className="tag">Mental math, sliced. 120 seconds, as many as you can.</p>
      </header>

      {notice && <p className="notice card" role="status">{notice}</p>}
      <section className="card play-card">
        <button className="big" onClick={onPlay} onPointerEnter={preload} onFocus={preload} disabled={starting} autoFocus>{starting ? 'Starting…' : 'Play'}</button>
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
            <button className="primary" onClick={onDaily} onPointerEnter={preload} disabled={starting}>Play the Daily</button>
          </>
        )}
        {streak && streak.current > 0 && <p>🔥 <b>{streak.current}</b>-day streak{streak.best > streak.current && <span className="muted"> · best {streak.best}</span>}</p>}
        {!signedIn && <p className="fine">Guest Dailies are just for you: they aren't ranked.</p>}
      </section>

      <nav className="row">
        <button onClick={onStats}>Stats</button>
        <button onClick={onSettings}>Settings</button>
      </nav>
      {account.status === 'ready' ? (
        <p className="fine">Signed in as <b>{account.profile.username}</b>.</p>
      ) : account.status === 'loading' ? (
        <p className="fine">Checking your account…</p>
      ) : (
        <p className="fine">Playing as <b>{guestName}</b> (guest). Your runs stay on this device.
          {account.status === 'signedOut' && <> <button className="link" onClick={onSignIn}>Sign in</button> to save them, keep a streak and get ranked.</>}
        </p>
      )}
    </main>
  );
}
