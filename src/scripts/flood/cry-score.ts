/**
 * THE SCORE. What the crying does at every second, written down before it
 * starts, so it is the same performance every time and its volume can be added
 * up in advance. Seconds count from the moment the water is allowed to exist.
 *
 *    0   dry
 *    0.3 one lid turns wet. A beat of nothing
 *    1.1 the first tear, alone; it lets go at 2.8. A longer beat
 *    4.3 more of them, taking turns, quicker, with sniffs
 *   10.6 sobbing, in breaths
 *   19   the fountain, wail after wail
 *   44   half a second of perfect silence, then the loudest one
 *   76   the tank is where it was headed
 *
 * It used to take nine seconds longer to get to the fountain, and somebody who
 * did not know there was one had left by then.
 */

export type Act =
  | { t: number; do: "well"; side: 0 | 1; s: number }
  | { t: number; do: "tear"; side: 0 | 1; size: number; s: number }
  | { t: number; do: "sniff"; amp: number; s: number }
  | { t: number; do: "gulp"; amp: number }
  | { t: number; do: "huff"; amp: number }
  | { t: number; do: "start"; amp: number; s: number };

export interface Flow {
  /** Left and right eye, 1 = a steady wail. */
  l: number;
  r: number;
  /** Launch angle above the horizon, radians, outward. */
  lift: number;
  /** 0 … 1: how far the whole head has given in. */
  wail: number;
  /** 0 … 1: chest full, held. */
  held: number;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1D noise, -1 … 1, one feature per unit. */
export function noise(seed: number): (x: number) => number {
  const rnd = mulberry(seed);
  const v = Array.from({ length: 256 }, () => rnd() * 2 - 1);
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return v[i & 255] * (1 - u) + v[(i + 1) & 255] * u;
  };
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const SOB = 10.6;
export const WAIL = 19;
export const END = 76;

interface Pulse {
  t: number;
  amp: number;
  /** -1 all left … 1 all right. */
  lean: number;
}

interface Cry {
  /** When the sound comes; the breath before it is `gasp` long. */
  t: number;
  gasp: number;
  len: number;
  amp: number;
  how: "both" | "turns";
}

export interface Score {
  acts: readonly Act[];
  flow(t: number, out: Flow): Flow;
}

export function writeScore(seed: number): Score {
  const rnd = mulberry(seed);
  const n1 = noise(seed + 1);
  const n2 = noise(seed + 2);
  const n3 = noise(seed + 3);

  const acts: Act[] = [
    { t: 0.3, do: "well", side: 0, s: 0.9 },
    { t: 1.1, do: "tear", side: 0, size: 1, s: 1.7 },
    /* it lands at about 3.2. Nobody says anything */
    { t: 3.9, do: "gulp", amp: 0.7 },
    { t: 4.3, do: "well", side: 1, s: 0.6 },
    { t: 4.7, do: "tear", side: 1, size: 1, s: 1.2 },
    { t: 6.2, do: "sniff", amp: 0.8, s: 0.36 },
    { t: 6.6, do: "tear", side: 0, size: 1.05, s: 0.85 },
    { t: 7.2, do: "tear", side: 1, size: 0.95, s: 0.75 },
    { t: 7.8, do: "tear", side: 0, size: 1.1, s: 0.62 },
    { t: 7.85, do: "tear", side: 1, size: 1.1, s: 0.64 },
    { t: 8.5, do: "sniff", amp: 0.7, s: 0.16 },
    { t: 8.8, do: "sniff", amp: 1, s: 0.42 },
    { t: 9.25, do: "tear", side: 1, size: 1.05, s: 0.46 },
    { t: 9.5, do: "tear", side: 0, size: 1.1, s: 0.42 },
    { t: 9.75, do: "tear", side: 1, size: 1.1, s: 0.38 },
    { t: 9.95, do: "tear", side: 0, size: 1.15, s: 0.34 },
    { t: 10.15, do: "tear", side: 1, size: 1.2, s: 0.3 },
  ];

  /* sobbing: a hitch in, then the air leaving in lumps, each weaker */
  const pulses: Pulse[] = [];
  const gasps: { t: number; s: number }[] = [];
  let t = SOB;
  let k = 0;
  while (t < WAIL - 1.6) {
    const p = (t - SOB) / (WAIL - SOB);
    const gasp = 0.42 - 0.1 * p;
    acts.push({ t, do: "sniff", amp: 1 + 0.5 * p, s: gasp });
    gasps.push({ t, s: gasp });
    t += gasp;
    const count = 3 + Math.round(p * 2 + rnd());
    for (let i = 0; i < count; i++) {
      const amp = (0.15 + 0.62 * p * p) * (1 - 0.12 * i) * (0.9 + 0.2 * rnd());
      const lean = (k++ % 2 ? 1 : -1) * 0.5 * (1 - p) + 0.2 * (rnd() - 0.5);
      pulses.push({ t, amp, lean });
      acts.push({ t, do: "huff", amp: 0.7 + 0.5 * p });
      t += 0.3 - 0.05 * p + 0.05 * rnd();
    }
    t += 0.45 - 0.2 * p;
  }

  /* the wails */
  const cries: Cry[] = [];
  const song: [number, number, Cry["how"], number][] = [
    [6.6, 0.9, "both", 0.45],
    [5.4, 1.0, "both", 0.36],
    [6.6, 1.0, "turns", 0.4],
    [5.2, 0.95, "both", 0.34],
    [8.6, 1.45, "both", 0.62],
    [5.6, 1.0, "turns", 0.4],
    [6.2, 1.15, "both", 0.4],
    [7.0, 1.05, "both", 0.45],
    [9.0, 1.0, "turns", 0.4],
    [9.0, 1.0, "both", 0.4],
  ];
  t = WAIL;
  for (let i = 0; t < 400; i++) {
    const [len, amp, how, gasp] = song[i < song.length ? i : 5 + (i % 5)];
    acts.push({ t, do: "sniff", amp: gasp > 0.6 ? 2.6 : 1.7, s: gasp });
    t += gasp;
    cries.push({ t, gasp, len, amp, how });
    t += len;
  }
  acts.sort((a, b) => a.t - b.t);

  return {
    acts,
    flow(now, out) {
      out.l = out.r = out.wail = out.held = 0;
      out.lift = -1;
      if (now < SOB) return out;
      if (now < WAIL) {
        for (const p of pulses) {
          const s = now - p.t;
          if (s < 0 || s > 1.2) continue;
          const f = p.amp * smooth(0, 0.05, s) * Math.exp(-s / 0.17);
          out.l += f * (1 - p.lean);
          out.r += f * (1 + p.lean);
        }
        for (const g of gasps) if (now >= g.t && now < g.t + g.s) out.held = 1;
        const p = (now - SOB) / (WAIL - SOB);
        /* from running down the cheeks to leaving them */
        out.lift = -1.38 + 1.6 * p * p + 0.12 * n1(now * 1.1);
        out.wail = 0.35 * p;
        return out;
      }
      for (const c of cries) {
        const s = now - c.t;
        if (s < -c.gasp || s > c.len) continue;
        if (s < 0) {
          out.held = 1;
          out.lift = 0.6;
          return out;
        }
        const end = c.len - s;
        /* a burst, a long hold, and it runs out of air */
        let a = c.amp * smooth(0, 0.16, s) * (1 + 0.45 * Math.exp(-s / 0.35));
        a *= 0.25 + 0.75 * smooth(0, 1.7, end);
        /* the last second spits */
        const spit = smooth(1.5, 0.5, end);
        a *= 1 - spit * smooth(-0.1, 0.35, n3(now * 8.5));
        a *= smooth(0, 0.12, end);
        /* the voice: a tremor, and something slower under it */
        a *= 1 + 0.2 * n1(now * 8 + 70) + 0.2 * n1(now * 0.8);
        const sway =
          c.how === "turns"
            ? 0.85 * Math.sin(s * 4.6) * smooth(0, 0.6, s)
            : 0.24 * n2(now * 1.1);
        out.l = Math.max(0, a * (1 - sway));
        out.r = Math.max(0, a * (1 + sway));
        out.lift = 1.0 + 0.16 * n2(now * 0.6 + 40);
        out.wail =
          smooth(0, 0.3, s) * smooth(0, 0.8, end) * Math.min(1.3, c.amp);
        return out;
      }
      return out;
    },
  };
}
