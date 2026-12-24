export const db = (x: number): number => Math.pow(10, x / 20);
export const clamp = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

/** Per-sample factor that falls 60 dB in `seconds`. */
export const fall = (seconds: number, rate: number): number =>
  Math.pow(10, -3 / Math.max(1, seconds * rate));

/** One-pole smoothing coefficient for a corner frequency. */
export const pole = (freq: number, rate: number): number =>
  1 - Math.exp((-2 * Math.PI * Math.min(freq, rate * 0.49)) / rate);

/** Denormals cost ten times as much as numbers. Flush them. */
export const flush = (x: number): number => (x < 1e-15 && x > -1e-15 ? 0 : x);
