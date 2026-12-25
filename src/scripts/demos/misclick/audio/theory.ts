// Keys and scales. Notes are MIDI numbers; a degree is a step of the current scale and may run past the octave.

export interface Key {
  root: number;
  scale: readonly number[];
}

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function note(k: Key, degree: number, octave = 0): number {
  const n = k.scale.length,
    o = Math.floor(degree / n);
  return k.root + 12 * (octave + o) + k.scale[degree - o * n];
}

export const clamp01 = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Dice {
  (): number;
  range(a: number, b: number): number;
  pick<T>(list: readonly T[]): T;
  chance(p: number): boolean;
}

/** Seeded, so the check script hears the same thing twice. */
export function dice(seed: number): Dice {
  let s = seed | 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, {
    range: (a: number, b: number) => a + (b - a) * next(),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  });
}
