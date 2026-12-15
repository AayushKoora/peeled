import { useState, type FormEvent } from 'react';
import type { Settings } from '../lib/settings';
import type { AccountState } from '../lib/account';
import { api, type ProfileView } from '../lib/api';
import { checkUsername, USERNAME_HELP } from '../game/username';

export function SettingsScreen({ settings: s, update, onBack, account, onRenamed, onSignOut }: {
  settings: Settings; update: (p: Partial<Settings>) => void; onBack: () => void;
  account: AccountState; onRenamed: () => void; onSignOut: () => void;
}) {
  return (
    <main className="page">
      <button className="back" onClick={onBack}>← Home</button>
      <h1>Settings</h1>
      {account.status === 'ready' && <AccountSection account={account} onRenamed={onRenamed} onSignOut={onSignOut} />}
      <section className="card form">
        <h2>Accessibility</h2>
        <label>Motion
          <select value={s.motion} onChange={(e) => update({ motion: e.target.value as Settings['motion'] })}>
            <option value="auto">Match my device</option>
            <option value="reduced">Reduced: no shake, fewer particles</option>
            <option value="full">Full</option>
          </select>
        </label>
        <label>Colours
          <select value={s.palette} onChange={(e) => update({ palette: e.target.value as Settings['palette'] })}>
            <option value="colorblind">Colour-blind safe (blue / grey / orange)</option>
            <option value="classic">Classic (green / yellow / red)</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={s.bigText} onChange={(e) => update({ bigText: e.target.checked })} /> Bigger problem text</label>
      </section>
      <section className="card form">
        <h2>Sound</h2>
        <label>Music <input type="range" min={0} max={1} step={0.05} value={s.musicVolume}
          onChange={(e) => update({ musicVolume: Number(e.target.value) })} /></label>
        <label>Effects <input type="range" min={0} max={1} step={0.05} value={s.sfxVolume}
          onChange={(e) => update({ sfxVolume: Number(e.target.value) })} /></label>
        <label className="check"><input type="checkbox" checked={s.muted} onChange={(e) => update({ muted: e.target.checked })} /> Mute everything</label>
      </section>
    </main>
  );
}

function AccountSection({ account, onRenamed, onSignOut }: {
  account: Extract<AccountState, { status: 'ready' }>; onRenamed: () => void; onSignOut: () => void;
}) {
  const [name, setName] = useState(account.profile.username);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState('');
  const local = checkUsername(name);
  const changed = name !== account.profile.username;

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (!local.ok || !changed) return;
    setBusy(true); setMsg('');
    try {
      const r = await api<ProfileView>('set-username', { username: name });
      if (r.ok) { setMsg('Saved.'); onRenamed(); return; }
      if (r.error === 'rename_too_soon') {
        const at = typeof r.body.nextAllowedAt === 'string' ? new Date(r.body.nextAllowedAt).toLocaleDateString() : 'later';
        setMsg(`You can change your name once a month. Next change: ${at}.`);
      } else if (r.error === 'taken') setMsg('That name is taken. Try another.');
      else if (r.error.startsWith('username_')) setMsg(USERNAME_HELP[r.error.slice(9) as keyof typeof USERNAME_HELP] ?? 'Try another name.');
      else setMsg('Couldn’t save that. Try again.');
    } catch {
      setMsg('Can’t reach Peeled. Check your connection and try again.');
    } finally { setBusy(false); }
  };

  const del = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await api<{ deleted: boolean }>('delete-account', {});
      if (r.ok) { onSignOut(); return; }
      setMsg('Couldn’t delete the account. Try again.');
    } catch {
      setMsg('Can’t reach Peeled. Check your connection and try again.');
    } finally { setBusy(false); }
  };

  return (
    <section className="card form">
      <h2>Account</h2>
      <p className="fine">Signed in{account.email ? <> as <b>{account.email}</b></> : null}.</p>
      <form onSubmit={rename}>
        <label htmlFor="rename">Username
          <input id="rename" autoCapitalize="off" spellCheck={false} maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {changed && !local.ok && <p className="error">{USERNAME_HELP[local.reason]}</p>}
        <button type="submit" disabled={busy || !changed || !local.ok}>Change name</button>
      </form>
      {msg && <p className="fine" role="status">{msg}</p>}
      <div className="row"><button onClick={onSignOut} disabled={busy}>Sign out</button></div>
      <details className="danger">
        <summary>Delete account</summary>
        <p className="fine">This removes your profile, runs, streak and leaderboard scores for good. Type <b>delete</b> to confirm.</p>
        <label htmlFor="del">Confirm <input id="del" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} autoCapitalize="off" /></label>
        <button className="danger" onClick={() => void del()} disabled={busy || confirmDelete.trim().toLowerCase() !== 'delete'}>Delete my account</button>
      </details>
    </section>
  );
}
