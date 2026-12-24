import type { Planting } from "./plant";

/**
 * Fireflies gather over the days that had the most in them, so after dark the
 * year can still be read: more of them is more done.
 */
export interface Flies {
  count: number;
  /** x, height over the ground, z, how lit: four floats each. */
  at(clock: number, grow: number): Float32Array;
}

const TAU = Math.PI * 2;
const MOST = 180;

export function flies(planting: Planting): Flies {
  const days = planting.patches
    .filter((p) => p.day.level >= 3)
    .sort((a, b) => b.day.count - a.day.count);
  const homes: { x: number; z: number; top: number; r: number[] }[] = [];
  const golden = (n: number) => (n * 0.6180339887) % 1;
  days.forEach((p, i) => {
    const n =
      p.day.level === 4 ? 1 + Math.round(3 * p.day.growth ** 6) : i % 3 ? 0 : 1;
    for (let k = 0; k < n && homes.length < MOST; k++) {
      const s = homes.length + 1;
      homes.push({
        x: p.x,
        z: p.z,
        top: p.top,
        r: [
          golden(s),
          golden(s * 7 + 3),
          golden(s * 13 + 5),
          golden(s * 29 + 11),
        ],
      });
    }
  });
  const out = new Float32Array(Math.max(1, homes.length) * 4);
  return {
    count: homes.length,
    at(clock, grow) {
      homes.forEach(({ x, z, top, r }, i) => {
        const t = clock * (0.22 + 0.2 * r[0]) + r[1] * 90;
        const wide = 0.34 + 0.5 * r[2];
        // a slow wandering loop, with the little upward scoop they do when lit
        const beat = clock / (2.6 + 2.4 * r[3]) + r[0] * 7;
        const phase = beat - Math.floor(beat);
        const flash = Math.pow(
          Math.max(0, Math.sin(Math.min(1, phase * 2) * Math.PI)),
          2,
        );
        out[i * 4] =
          x + wide * Math.sin(t + r[2] * TAU) * Math.cos(t * 0.37 + r[3] * TAU);
        out[i * 4 + 1] =
          Math.max(0.1, top * grow * (0.5 + 0.55 * r[3])) +
          0.16 * Math.sin(t * 1.3 + r[1] * TAU) +
          0.1 * flash;
        out[i * 4 + 2] = z + wide * Math.cos(t * 0.83 + r[0] * TAU);
        out[i * 4 + 3] = 0.16 + 0.84 * flash;
      });
      return out;
    },
  };
}
