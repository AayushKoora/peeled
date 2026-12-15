import { describe, expect, it } from 'vitest';
import { checkUsername, nameForms, normalizeName } from './username';
import { allGuestNames } from '../lib/names';

describe('usernames', () => {
  it('checks the shape', () => {
    expect(checkUsername('ab')).toEqual({ ok: false, reason: 'format' });
    expect(checkUsername('a'.repeat(17))).toEqual({ ok: false, reason: 'format' });
    expect(checkUsername('has space')).toEqual({ ok: false, reason: 'format' });
    expect(checkUsername('Mango_Mike42')).toEqual({ ok: true });
  });
  it('blocks reserved names in any case', () => {
    expect(checkUsername('Admin').ok).toBe(false);
    expect(checkUsername('PEELED').ok).toBe(false);
    expect(checkUsername('b4n4n4').ok).toBe(false);
  });
  it('normalizes leetspeak, underscores and digits', () => {
    expect(normalizeName('B1tch_')).toBe('bitch');
    expect(nameForms('Sh1t_420')).toContain('shit');
    expect(checkUsername('Sh1t_420')).toEqual({ ok: false, reason: 'blocked' });
    expect(checkUsername('xxFUCKxx').ok).toBe(false);
    expect(checkUsername('N4z1_88').ok).toBe(false);
    expect(checkUsername('Peeled_1').ok).toBe(false);
  });
  it('allows fruit names that contain blocked substrings', () => {
    for (const n of ['Grape', 'Passionfruit', 'SpicyMango', 'Raccoon', 'Scunthorpe', 'Cocktail', 'Assassin', 'Grapefruit']) {
      expect(checkUsername(n)).toEqual({ ok: true });
    }
  });
  it('every guest name the generator can make passes', () => {
    const bad = allGuestNames().filter((n) => !checkUsername(n).ok);
    expect(bad).toEqual([]);
  });
});
