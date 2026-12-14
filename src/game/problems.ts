// src/game/problems.ts — imported by the client AND by netlify/functions. FROZEN after launch.
// Never edit this file after the first production deploy. To change the generator, add
// problemAtV2, bump GEN_VERSION and route it in problemFor. Old runs replay with their own version.
export const GEN_VERSION = 1;
export type Op = '+' | '-' | 'x' | '/';
export interface Problem { a: number; b: number; op: Op; answer: number; text: string }

function rngFor(seed: number, index: number) {
  let h = ((seed >>> 0) ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

export function problemAt(seed: number, index: number): Problem {
  const r = rngFor(seed, index);
  const op = (['+', '-', 'x', '/'] as const)[int(r, 0, 3)];
  if (op === '+' || op === '-') {
    const a = int(r, 2, 100), b = int(r, 2, 100);
    return op === '+'
      ? { a, b, op, answer: a + b, text: `${a} + ${b}` }
      : { a: a + b, b: a, op, answer: b, text: `${a + b} − ${a}` };
  }
  const a = int(r, 2, 12), b = int(r, 2, 100);
  return op === 'x'
    ? { a, b, op, answer: a * b, text: `${a} × ${b}` }
    : { a: a * b, b: a, op, answer: b, text: `${a * b} ÷ ${a}` };
}

export function problemFor(genVersion: number, seed: number, index: number): Problem {
  if (genVersion === 1) return problemAt(seed, index);
  throw new Error(`unknown genVersion ${genVersion}`);
}
