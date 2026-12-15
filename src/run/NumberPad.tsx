// Phone number pad (§3.3): real <button>s, pointerdown for speed, keyboard/screen-reader
// activation through click with detail === 0. Never focuses a text field.
import type { PointerEvent as RPointerEvent, MouseEvent as RMouseEvent } from 'react';

const KEYS: Array<{ k: string; label: string; aria: string }> = [
  ...'123456789'.split('').map((d) => ({ k: d, label: d, aria: d })),
  { k: '0', label: '0', aria: '0' },
  { k: 'B', label: '⌫', aria: 'Delete' },
];

export function NumberPad({ onKey }: { onKey: (key: string, timeStamp: number) => void }) {
  const down = (k: string) => (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no focus, no emulated mouse events, no double-tap zoom
    onKey(k, e.timeStamp);
  };
  const click = (k: string) => (e: RMouseEvent<HTMLButtonElement>) => {
    if (e.detail === 0) onKey(k, e.timeStamp); // keyboard or assistive-tech activation only
  };
  return (
    <div className="pad" role="group" aria-label="Number pad">
      {KEYS.map(({ k, label, aria }) => (
        <button key={k} type="button" className={k === '0' ? 'pad-zero' : k === 'B' ? 'pad-del' : undefined}
          aria-label={aria} onPointerDown={down(k)} onClick={click(k)}>{label}</button>
      ))}
    </div>
  );
}
