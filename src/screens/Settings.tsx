import type { Settings } from '../lib/settings';

export function SettingsScreen({ settings: s, update, onBack }: {
  settings: Settings; update: (p: Partial<Settings>) => void; onBack: () => void;
}) {
  return (
    <main className="page">
      <button className="back" onClick={onBack}>← Home</button>
      <h1>Settings</h1>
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
