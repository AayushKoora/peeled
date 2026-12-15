// Sign-in flow (§12.1): email + Turnstile → 6-digit code or button-confirm link → username → import.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { CONFIG } from '../lib/config';
import { loadTurnstile } from '../lib/turnstile';
import { api, type ProfileView } from '../lib/api';
import { checkUsername, USERNAME_HELP } from '../game/username';
import type { GuestData } from '../lib/guestStore';

const AUTH_ERRORS: Record<string, string> = {
  captcha_failed: 'The bot check failed. Try again.',
  over_email_send_rate_limit: 'Too many emails. Wait a minute and try again.',
  otp_expired: 'That code has expired or was already used. Ask for a new one.',
  email_address_invalid: 'That email address doesn’t look right.',
};
const authMessage = (e: { code?: string; message: string }) => AUTH_ERRORS[e.code ?? ''] ?? e.message;

function Turnstile({ onToken }: { onToken: (t: string | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let id: string | undefined, live = true;
    loadTurnstile().then(() => {
      if (!live || !el.current || !window.turnstile) return;
      id = window.turnstile.render(el.current, {
        sitekey: CONFIG.turnstileSiteKey,
        callback: (t: string) => onToken(t),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
        appearance: 'interaction-only',
      });
    }, () => live && setFailed(true));
    return () => { live = false; if (id) window.turnstile?.remove(id); };
  }, [onToken]);
  return (
    <>
      <div ref={el} className="turnstile" />
      {failed && <p className="error">Couldn’t load the bot check. Check your connection and reload.</p>}
    </>
  );
}

export function SignIn({ onBack, onSignedIn }: { onBack: () => void; onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0); // remount to get a fresh token
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsCaptcha = !!CONFIG.turnstileSiteKey;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    setBusy(true);
    const { error } = await supabase().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, captchaToken: captcha ?? undefined, emailRedirectTo: location.origin },
    });
    setBusy(false);
    setCaptcha(null);
    setCaptchaKey((k) => k + 1); // tokens are single-use
    if (error) { setError(authMessage(error)); return; }
    setStep('code');
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const { error } = await supabase().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) { setError(authMessage(error)); return; }
    onSignedIn();
  };

  return (
    <main className="page">
      <button className="back" onClick={onBack}>← Home</button>
      <h1>Sign in</h1>
      <p className="muted">Save your runs, keep a Daily streak and get on the boards. No password: we email you a code.</p>
      {step === 'email' ? (
        <form className="card form" onSubmit={send}>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" inputMode="email" required value={email}
            onChange={(e) => setEmail(e.target.value)} />
          {needsCaptcha && <Turnstile key={captchaKey} onToken={setCaptcha} />}
          <button className="primary" type="submit" disabled={busy || !email || (needsCaptcha && !captcha)}>
            {busy ? 'Sending…' : 'Email me a code'}
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
      ) : (
        <form className="card form" onSubmit={verify}>
          <p>We emailed <b>{email}</b>. Tap the link in the email, or type the code here if it has one.</p>
          <label htmlFor="code">Code</label>
          <input id="code" className="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
            maxLength={10} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <button className="primary" type="submit" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
          {error && <p className="error" role="alert">{error}</p>}
          <p className="fine">No email? Check spam, or <button type="button" className="link" onClick={() => { setStep('email'); setCode(''); }}>send a new code</button>.</p>
        </form>
      )}
    </main>
  );
}

/** /auth/confirm?token_hash=…&type=email: only the tap spends the token, so email scanners can't. */
export function AuthConfirm({ onDone }: { onDone: () => void }) {
  const params = new URLSearchParams(location.search);
  const tokenHash = params.get('token_hash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(tokenHash ? '' : 'This sign-in link is incomplete. Request a new one.');

  const confirm = async () => {
    if (!tokenHash) return;
    setBusy(true);
    const { error } = await supabase().auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
    setBusy(false);
    if (error) { setError(authMessage(error)); return; }
    history.replaceState(null, '', '/');
    onDone();
  };

  return (
    <main className="page center">
      <h1>Peeled</h1>
      <section className="card">
        <p>Tap to finish signing in on this device.</p>
        <button className="big" onClick={confirm} disabled={busy || !tokenHash}>{busy ? 'Signing in…' : 'Sign in to Peeled'}</button>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fine"><a href="/">Back to Peeled</a></p>
      </section>
    </main>
  );
}

export function PickUsername({ suggestion, onDone, onSignOut }: { suggestion: string; onDone: (p: ProfileView) => void; onSignOut: () => void }) {
  const [name, setName] = useState(suggestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const local = checkUsername(name);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!local.ok) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<ProfileView>('set-username', { username: name });
      if (r.ok) { onDone(r.data); return; }
      setError(r.error === 'taken' ? 'That name is taken. Try another.'
        : r.error.startsWith('username_') ? USERNAME_HELP[r.error.slice(9) as keyof typeof USERNAME_HELP] ?? 'Try another name.'
        : 'Couldn’t save that. Try again.');
    } catch {
      setError('Can’t reach Peeled. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <h1>Pick a name</h1>
      <p className="muted">This shows on the leaderboards. You can change it once a month.</p>
      <form className="card form" onSubmit={save}>
        <label htmlFor="uname">Username</label>
        <input id="uname" autoComplete="nickname" autoCapitalize="off" spellCheck={false} maxLength={16} value={name}
          onChange={(e) => setName(e.target.value)} aria-describedby="uname-help" />
        <p id="uname-help" className={local.ok ? 'fine' : 'error'}>{local.ok ? USERNAME_HELP.format : USERNAME_HELP[local.reason]}</p>
        <button className="primary" type="submit" disabled={busy || !local.ok}>{busy ? 'Saving…' : 'Save name'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <p className="fine"><button className="link" onClick={onSignOut}>Sign out</button></p>
    </main>
  );
}

const IMPORTED_KEY = 'peeled:v1:imported';

/** Offers the one-time upload of guest standard runs as stats history (§7.5). */
export function ImportOffer({ guest, onDone }: { guest: GuestData; onDone: () => void }) {
  const runs = guest.runs.filter((r) => r.mode === 'standard');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const doImport = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ imported: number }>('import-guest', {
        clientVersion: CONFIG.version,
        runs: runs.slice(-200).map((g) => ({ seed: g.seed, genVersion: g.genVersion, keyLog: g.keyLog, playedAt: g.playedAt, device: g.device })),
      });
      if (!r.ok && r.error !== 'already_imported') { setError('Couldn’t import. Try again later from Settings.'); return; }
      markImported();
      onDone();
    } catch {
      setError('Can’t reach Peeled. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <h1>Bring your guest runs?</h1>
      <section className="card">
        <p>You have <b>{runs.length}</b> runs on this device. Add them to your stats history? They won’t go on the leaderboards.</p>
        <div className="row">
          <button className="primary" onClick={doImport} disabled={busy}>{busy ? 'Importing…' : 'Yes, import them'}</button>
          <button onClick={() => { markImported(); onDone(); }} disabled={busy}>No thanks</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

function markImported() {
  // §7.5: the client renames its local key so the offer never repeats on this device.
  try {
    const raw = localStorage.getItem('peeled:v1:guest');
    if (raw) localStorage.setItem(IMPORTED_KEY, raw);
    localStorage.removeItem('peeled:v1:guest');
  } catch { /* ignore */ }
}

export function guestImportPending(guest: GuestData): boolean {
  return guest.runs.some((r) => r.mode === 'standard');
}
