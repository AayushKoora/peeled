// §11.3 usernames. Shared by the client and netlify/functions/set-username.
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const RESERVED = ['admin', 'peeled', 'banana', 'support', 'mod', 'system', 'null', 'undefined'];

/**
 * Whole-name matches after normalizing. Kept as exact matches on purpose: substring matching
 * blocks innocent names (grape, passionfruit, spicy, raccoon, Scunthorpe).
 */
const EXACT = [
  'fuck', 'fucker', 'fucking', 'fuckyou', 'motherfucker', 'shit', 'shithead', 'bullshit', 'cunt', 'bitch',
  'bastard', 'ass', 'asshole', 'arse', 'arsehole', 'dick', 'dickhead', 'cock', 'cocksucker', 'pussy', 'twat',
  'wanker', 'whore', 'slut', 'rape', 'rapist', 'porn', 'sex', 'sexy', 'penis', 'vagina', 'boobs', 'tits',
  'cum', 'jizz', 'dildo', 'nazi', 'hitler', 'kkk', 'spic', 'chink', 'kike', 'coon', 'gook', 'retard',
  'retarded', 'tranny', 'fag', 'dyke', 'wetback', 'beaner', 'paki', 'killyourself', 'kys',
];
/** Substrings that are never innocent. Keep this list short and unambiguous. */
const CONTAINS = ['nigger', 'nigga', 'faggot', 'fuck', 'killyourself'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '$': 's', '@': 'a' };

/** Lowercase, map leetspeak, then strip underscores and any remaining digits (§11.3). */
export function normalizeName(name: string): string {
  return name.toLowerCase().split('').map((c) => LEET[c] ?? c).join('').replace(/[_0-9]/g, '');
}

/**
 * The forms checked against the lists: the §11.3 form, plus one that only maps digits inside
 * letters (so a number suffix like "Sh1t_420" isn't turned into letters "shitao").
 */
export function nameForms(name: string): string[] {
  const lower = name.toLowerCase().replace(/_/g, '');
  const inner = lower.replace(/[0-9$@]+$/, '').replace(/^[0-9]+/, '');
  const mapped = inner.split('').map((c) => LEET[c] ?? c).join('').replace(/[0-9]/g, '');
  return [...new Set([normalizeName(name), mapped])];
}

export type UsernameProblem = 'format' | 'reserved' | 'blocked';

export function checkUsername(name: string): { ok: true } | { ok: false; reason: UsernameProblem } {
  if (!USERNAME_RE.test(name)) return { ok: false, reason: 'format' };
  const lower = name.toLowerCase();
  const forms = nameForms(name);
  if (RESERVED.includes(lower) || forms.some((n) => RESERVED.includes(n))) return { ok: false, reason: 'reserved' };
  if (forms.some((n) => EXACT.includes(n) || CONTAINS.some((w) => n.includes(w)))) return { ok: false, reason: 'blocked' };
  return { ok: true };
}

export const USERNAME_HELP: Record<UsernameProblem, string> = {
  format: '3–16 letters, numbers or underscores.',
  reserved: 'That name is reserved. Try another.',
  blocked: 'That name isn’t allowed. Try another.',
};
