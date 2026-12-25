/** Skins, wood and bronze. Everything here is tuned to D, the key of the score. */
import {
  drive,
  gainTo,
  grains,
  noise,
  ring,
  tone,
  vary,
  type Kit,
} from "./kit.ts";

/** Partials of an air-loaded circular membrane: ratio, level, relative decay. */
const SKIN = [
  [1, 1, 1],
  [1.51, 0.5, 0.62],
  [1.99, 0.36, 0.5],
  [2.44, 0.22, 0.36],
  [2.89, 0.16, 0.3],
  [3.4, 0.1, 0.24],
  [4.1, 0.1, 0.2],
  [5.3, 0.09, 0.15],
  [6.7, 0.07, 0.12],
  [8.3, 0.05, 0.09],
] as const;

interface Hit {
  at?: number;
  /** Stroke strength 0..1: louder and brighter. */
  v?: number;
  g?: number;
  to?: AudioNode;
}

function skin(
  k: Kit,
  o: Hit & {
    f: number;
    ring: number;
    drop: number;
    stick: number;
    thud: number;
    body: number;
  },
) {
  const at = o.at ?? 0;
  const v = o.v ?? 1;
  const g = o.g ?? 1;
  const f = o.f * vary(k, 0.012);
  const d = drive(k, 0.9 + v * 0.9, g, o.to);
  ring(k, {
    at,
    f,
    a: 0.0015,
    bend: [o.drop * (0.4 + 0.6 * v), 0.028],
    // Hitting off centre changes which partials speak.
    modes: SKIN.map(
      ([r, l, t], i) =>
        [
          r * vary(k, 0.006),
          l * (i ? (0.45 + 0.95 * v) * vary(k, 0.25) : 0.72) * 0.6,
          t * o.ring,
        ] as const,
    ),
    to: d,
  });
  // Air slapped by the head, then the stick itself.
  noise(k, {
    at,
    a: 0.001,
    d: 0.1 + 0.07 * v,
    g: o.body * (0.5 + 0.5 * v),
    color: "pink",
    f: [["bandpass", Math.max(340, o.f * 5), 0.6]],
    to: d,
  });
  tone(k, {
    at,
    a: 0.0008,
    d: 0.11,
    g: o.body * 0.35 * v,
    f: [
      [0, o.f * 7],
      [0.05, o.f * 3.6],
    ],
    to: d,
  });
  noise(k, {
    at,
    a: 0.0004,
    d: 0.022,
    g: o.stick * v,
    f: [["bandpass", 2100 * vary(k, 0.15), 0.8]],
    to: d,
  });
  tone(k, {
    at,
    a: 0.0004,
    d: 0.03,
    g: o.stick * 0.4 * v,
    f: [
      [0, 900],
      [0.012, 480],
    ],
    to: d,
  });
  if (o.thud)
    tone(k, {
      at,
      a: 0.001,
      d: 0.16,
      g: o.thud * v,
      f: [
        [0, o.f * 2.3],
        [0.05, o.f * 0.95],
      ],
      to: d,
    });
}

export const odaiko = (k: Kit, o: Hit = {}) =>
  skin(k, {
    ...o,
    f: 61.7,
    ring: 1.4,
    drop: 0.22,
    stick: 0.75,
    thud: 0.5,
    body: 1.9,
  });
export const nagado = (k: Kit, o: Hit = {}) =>
  skin(k, {
    ...o,
    f: 98,
    ring: 0.75,
    drop: 0.16,
    stick: 0.75,
    thud: 0.35,
    body: 1.1,
  });

/** Stick on the rim of the barrel. */
export function ka(k: Kit, o: Hit = {}) {
  const v = o.v ?? 1;
  const out = gainTo(k, (o.g ?? 1) * v, o.to);
  ring(k, {
    at: o.at,
    f: 610 * vary(k, 0.02),
    g: 0.6,
    modes: [
      [1, 1, 0.09],
      [1.72, 0.8, 0.07],
      [2.63, 0.7, 0.05],
      [4.1, 0.4, 0.035],
      [6.2, 0.25, 0.02],
    ],
    to: out,
  });
  noise(k, {
    at: o.at,
    a: 0.0003,
    d: 0.012,
    g: 0.9,
    f: [["highpass", 1800]],
    to: out,
  });
}

/** Small rope-tensioned drum, cranked very tight. */
export function shime(k: Kit, o: Hit = {}) {
  const at = o.at ?? 0;
  const v = o.v ?? 1;
  const out = gainTo(k, o.g ?? 1, o.to);
  ring(k, {
    at,
    f: 392 * vary(k, 0.008),
    bend: [0.1 * v, 0.012],
    g: 0.55,
    modes: [
      [1, 0.8, 0.14],
      [1.58, 0.9, 0.12],
      [2.12, 0.6, 0.09],
      [2.62, 0.45, 0.07],
      [3.4, 0.3 * v, 0.05],
      [4.9, 0.2 * v, 0.03],
    ],
    to: out,
  });
  noise(k, {
    at,
    a: 0.0004,
    d: 0.05,
    g: 0.5 * v,
    f: [["bandpass", 2600, 0.7]],
    to: out,
  });
  noise(k, {
    at,
    a: 0.0003,
    d: 0.01,
    g: 0.8 * v,
    f: [["highpass", 3500]],
    to: out,
  });
}

/** Hand gong of the festival bands. Damped = the palm on the back of it. */
export function kane(k: Kit, o: Hit & { damped?: boolean } = {}) {
  const at = o.at ?? 0;
  const v = o.v ?? 1;
  const t = o.damped ? 0.09 : 0.62;
  const out = gainTo(k, (o.g ?? 1) * 0.5, o.to);
  ring(k, {
    at,
    f: 1175 * vary(k, 0.004),
    modes: [
      [1, 0.5, t],
      [1.483, 0.8, t * 0.9],
      [1.497, 0.5, t * 0.9],
      [2.13, 0.7, t * 0.75],
      [2.71, 0.6 * v, t * 0.6],
      [3.46, 0.5 * v, t * 0.45],
      [4.38, 0.4 * v, t * 0.35],
      [5.9, 0.25 * v, t * 0.22],
    ],
    to: out,
  });
  noise(k, {
    at,
    a: 0.0003,
    d: 0.012,
    g: 0.7 * v,
    f: [["highpass", 4200]],
    to: out,
  });
}

/** Two bars of hard oak clapped together: the sound that opens every kabuki curtain. */
export function hyoshigi(k: Kit, o: Hit & { f?: number } = {}) {
  const at = o.at ?? 0;
  const v = o.v ?? 1;
  const out = gainTo(k, (o.g ?? 1) * v, o.to);
  const f = (o.f ?? 1480) * vary(k, 0.006);
  // Two bars, never quite the same length.
  for (const [r, g] of [
    [1, 0.8],
    [1.034, 0.65],
  ] as const) {
    ring(k, {
      at,
      f: f * r,
      g,
      modes: [
        [1, 1, 0.17],
        [2.756, 0.55, 0.075],
        [5.404, 0.28, 0.035],
      ],
      to: out,
    });
  }
  noise(k, {
    at,
    a: 0.0002,
    d: 0.009,
    g: 1.1,
    f: [["bandpass", 4200, 0.6]],
    to: out,
  });
}

/** Mokugyo: the hollow wooden fish. Round, warm, faintly silly. */
export function moku(k: Kit, o: Hit & { f?: number } = {}) {
  const at = o.at ?? 0;
  const v = o.v ?? 1;
  const out = gainTo(k, (o.g ?? 1) * v, o.to);
  const f = (o.f ?? 440) * vary(k, 0.006);
  ring(k, {
    at,
    f,
    a: 0.001,
    bend: [0.05, 0.01],
    modes: [
      [1, 1, 0.15],
      [2.42, 0.28, 0.06],
      [3.9, 0.1, 0.03],
    ],
    to: out,
  });
  noise(k, {
    at,
    a: 0.0006,
    d: 0.018,
    g: 0.3,
    f: [["bandpass", f * 3.2, 0.8]],
    to: out,
  });
}

/** Sticks bouncing: hits at t0 speeding up to t1, soft to loud. */
export function roll(
  k: Kit,
  hit: (k: Kit, o: Hit) => void,
  o: {
    at: number;
    dur: number;
    from: number;
    to: number;
    v0: number;
    v1: number;
    g?: number;
  },
) {
  let t = 0;
  while (t < o.dur) {
    const u = t / o.dur;
    hit(k, {
      at: Math.max(0, o.at + t + (k.rnd() - 0.5) * 0.004),
      v: (o.v0 + (o.v1 - o.v0) * u * u) * vary(k, 0.1),
      g: o.g,
    });
    t += o.from * Math.pow(o.to / o.from, u);
  }
}

/** Iron on iron, for chains: many tiny inharmonic pings. */
export function links(
  k: Kit,
  o: {
    at?: number;
    dur: number;
    rate: number | readonly (readonly [number, number])[];
    g: number;
    to?: AudioNode;
  },
) {
  for (const f of [
    [1900, 2300],
    [3100, 3500],
    [4700, 5600],
  ] as const) {
    grains(k, {
      at: o.at,
      dur: o.dur,
      rate: o.rate,
      g: o.g,
      len: [0.006, 0.028],
      f,
      dirt: 0.12,
      to: o.to,
    });
  }
}
