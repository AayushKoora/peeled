// Guest names (§11.6): adjective + fruit + 2 digits, made on the device, never reserved.
// Every name must fit ^[A-Za-z0-9_]{3,16}$ and pass the username filter (tested in Stage 4).
export const ADJECTIVES = ['Spicy', 'Zesty', 'Sunny', 'Juicy', 'Swift', 'Brave', 'Lucky', 'Jolly', 'Mellow',
  'Snappy', 'Peppy', 'Breezy', 'Crisp', 'Fuzzy', 'Golden', 'Mighty', 'Nimble', 'Plucky', 'Quick', 'Sharp',
  'Sneaky', 'Witty', 'Zippy', 'Cosmic', 'Bouncy', 'Chill', 'Dapper', 'Frosty', 'Rapid', 'Tidy'] as const;
export const FRUITS = ['Mango', 'Kiwi', 'Lime', 'Lemon', 'Plum', 'Peach', 'Pear', 'Apple', 'Melon', 'Grape',
  'Papaya', 'Guava', 'Lychee', 'Fig', 'Cherry', 'Banana', 'Berry', 'Orange', 'Durian', 'Quince'] as const;

export function makeGuestName(rand: () => number = Math.random): string {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  return `${pick(ADJECTIVES)}${pick(FRUITS)}${String(10 + Math.floor(rand() * 90))}`;
}

/** Every name the generator can make, for tests. */
export function allGuestNames(): string[] {
  const out: string[] = [];
  for (const a of ADJECTIVES) for (const f of FRUITS) for (let n = 10; n <= 99; n++) out.push(`${a}${f}${n}`);
  return out;
}
