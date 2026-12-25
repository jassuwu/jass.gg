/** Mulberry32 step. Pure: returns the next state and a float in [0,1). */
export function rngNext(state: number): number {
  return (state + 0x6d2b79f5) | 0;
}
export function rngFloat(state: number): number {
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Hash an integer (or two) to [0,1). For cosmetic, stateless randomness. */
export function hash(n: number, m = 0): number {
  return rngFloat(rngNext((n * 374761393 + m * 668265263) | 0));
}
/** Stateful generator for cosmetic code that does not touch the sim. */
export function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => rngFloat((s = rngNext(s)));
}
