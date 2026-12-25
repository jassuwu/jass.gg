/** Plucked strings by Karplus-Strong, computed straight into arrays. */
import { RATE, seeded, toBuffer } from "./kit.ts";

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface Pluck {
  freq: number;
  dur: number;
  /** Seconds to -60 dB. */
  t60: number;
  /** 0 dull .. 1 brilliant excitation. */
  bright: number;
  /** Loop damping 0..0.5: how fast the overtones die. */
  damp: number;
  /** Where along the string it is plucked, 0..0.5. */
  pos: number;
  /** Sawari: the buzz of the string against the neck. */
  buzz?: number;
  seed?: number;
}

export function pluck(o: Pluck): Float32Array {
  const rnd = seeded(o.seed ?? Math.round(o.freq * 10));
  const n = Math.ceil(o.dur * RATE);
  const out = new Float32Array(n);
  const period = RATE / o.freq;
  // The damping filter delays by about `damp` samples, the all-pass makes up the fraction.
  const whole = Math.floor(period - o.damp - 0.3);
  const frac = period - o.damp - whole;
  const ap = (1 - frac) / (1 + frac);
  const line = new Float32Array(whole);
  let lp = 0;
  const a = 0.08 + 0.92 * o.bright;
  for (let i = 0; i < whole; i++) {
    lp += a * (rnd() * 2 - 1 - lp);
    line[i] = lp;
  }
  const comb = Math.max(1, Math.round(whole * o.pos));
  const ex = line.slice();
  for (let i = 0; i < whole; i++)
    line[i] = ex[i] - ex[(i - comb + whole) % whole];
  const g = Math.pow(0.001, 1 / (o.freq * o.t60));
  let idx = 0;
  let prev = 0;
  let apX = 0;
  let apY = 0;
  let hp = 0;
  let hpPrev = 0;
  const buzz = o.buzz ?? 0;
  for (let i = 0; i < n; i++) {
    const x = line[idx];
    const f = g * ((1 - o.damp) * x + o.damp * prev);
    prev = x;
    const y = ap * f + apX - ap * apY;
    apX = f;
    apY = y;
    line[idx] = y;
    if (++idx === whole) idx = 0;
    let s = x;
    if (buzz) {
      // Hard-clipped copy, high-passed: overtones that outlive the pluck, as on a sawari neck.
      const c = Math.tanh(x * 7);
      hp = 0.82 * (hp + c - hpPrev);
      hpPrev = c;
      s += buzz * hp * Math.min(1, i / (RATE * 0.012));
    }
    out[i] = s;
  }
  const tail = Math.min(n, Math.floor(RATE * 0.06));
  for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
  return out;
}

/** In-place resonant peak: the body of the instrument. */
export function peak(d: Float32Array, f: number, q: number, gainDb: number) {
  const A = Math.pow(10, gainDb / 40);
  const w = (2 * Math.PI * f) / RATE;
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al / A;
  const b0 = (1 + al * A) / a0;
  const b1 = (-2 * Math.cos(w)) / a0;
  const b2 = (1 - al * A) / a0;
  const a2 = (1 - al / A) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - b1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    d[i] = y;
  }
}

/** The plectrum striking skin or wood under the string. */
function knock(
  d: Float32Array,
  freqs: readonly number[],
  len: number,
  g: number,
  noiseG: number,
  seed: number,
) {
  const rnd = seeded(seed);
  const n = Math.min(d.length, Math.floor(len * 6 * RATE));
  for (const f of freqs) {
    const w = (2 * Math.PI * f) / RATE;
    for (let i = 0; i < n; i++)
      d[i] +=
        g * Math.sin(w * i) * Math.exp(-i / (len * RATE)) * Math.min(1, i / 20);
  }
  let lp = 0;
  const m = Math.min(d.length, Math.floor(0.02 * RATE));
  for (let i = 0; i < m; i++) {
    lp += 0.45 * (rnd() * 2 - 1 - lp);
    d[i] += noiseG * lp * Math.exp(-i / (0.003 * RATE));
  }
}

export function shamisen(midi: number, seed = midi): AudioBuffer {
  const freq = midiHz(midi);
  const low = midi < 50;
  const d = pluck({
    freq,
    dur: low ? 1.8 : 1.1,
    t60: low ? 2.4 : Math.max(0.55, 1.5 - (midi - 50) * 0.028),
    bright: 0.92,
    damp: 0.24,
    pos: 0.09,
    buzz: low ? 0.3 : 0.16,
    seed,
  });
  peak(d, 420, 1.6, 6);
  peak(d, 900, 1.4, 5);
  peak(d, 2300, 1.2, 3);
  knock(d, low ? [170, 310] : [235, 410, 760], 0.016, 0.42, 0.9, seed + 5);
  return toBuffer(d);
}

export function koto(midi: number, seed = midi): AudioBuffer {
  const freq = midiHz(midi);
  const d = pluck({
    freq,
    dur: 2.6,
    t60: Math.max(1.4, 4.4 - (midi - 50) * 0.06),
    bright: 0.62,
    damp: 0.3,
    pos: 0.13,
    seed,
  });
  peak(d, 260, 1.2, 4);
  peak(d, 620, 1.5, 3);
  knock(d, [330, 690], 0.008, 0.18, 0.4, seed + 9);
  return toBuffer(d);
}
