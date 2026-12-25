// Raw material, drawn sample by sample once at start-up: noises, switches, disk heads, printer pins, broken glass,
// and the room it all happens in. Dense textures live here so that playing one costs a single source node.

import type { Dice } from "./theory";

export interface Tape {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
  /** Key switches and mouse buttons. */
  key: AudioBuffer[];
  /** A heavier contact closing, with bounce. */
  relay: AudioBuffer[];
  /** A floppy head stepping to a track. */
  seek: AudioBuffer[];
  /** A hard disk thinking. */
  chatter: AudioBuffer[];
  /** One line on a dot-matrix printer. */
  print: AudioBuffer[];
  /** A window falling to pixels. */
  debris: AudioBuffer[];
  crackle: AudioBuffer[];
  /** Loops: stepper motor, chain, static. */
  steps: AudioBuffer;
  chain: AudioBuffer;
  fizz: AudioBuffer;
  room: AudioBuffer;
}

/** Half a second of arithmetic, so the page gets the thread back between one thing and the next. */
export async function record(ctx: BaseAudioContext, d: Dice): Promise<Tape> {
  const breath = () =>
    new Promise<void>((next) => {
      setTimeout(next);
    });
  const sr = ctx.sampleRate;

  const roll = (
    seconds: number,
    draw: (x: Float32Array) => void,
    loop = false,
  ): AudioBuffer => {
    const n = Math.floor(seconds * sr),
      b = ctx.createBuffer(1, n, sr),
      x = b.getChannelData(0);
    draw(x);
    let peak = 1e-6;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
    const fade = loop ? 0 : Math.min(n >> 1, Math.floor(0.004 * sr));
    for (let i = 0; i < n; i++)
      x[i] *= (i >= n - fade ? (n - 1 - i) / fade : 1) / peak;
    return b;
  };
  /** A struck resonance. `loop` wraps its tail round to the start. */
  const ping = (
    x: Float32Array,
    at: number,
    f: number,
    t60: number,
    g: number,
    loop = false,
  ) => {
    const o = Math.floor(at * sr),
      n = Math.floor(t60 * sr),
      w = (2 * Math.PI * f) / sr,
      k = Math.exp(-6.9 / (t60 * sr));
    let e = g;
    for (let i = 0; i < n; i++, e *= k) {
      let j = o + i;
      if (j >= x.length) {
        if (!loop) return;
        j %= x.length;
      }
      x[j] += Math.sin(w * i) * e;
    }
  };
  const spit = (
    x: Float32Array,
    at: number,
    t60: number,
    g: number,
    loop = false,
  ) => {
    const o = Math.floor(at * sr),
      n = Math.floor(t60 * sr),
      k = Math.exp(-6.9 / (t60 * sr));
    let e = g,
      last = 0;
    for (let i = 0; i < n; i++, e *= k) {
      let j = o + i;
      if (j >= x.length) {
        if (!loop) return;
        j %= x.length;
      }
      const w = d() * 2 - 1;
      x[j] += (w - last * 0.5) * e;
      last = w;
    }
  };
  const blip = (
    x: Float32Array,
    at: number,
    f: number,
    dur: number,
    g: number,
  ) => {
    const o = Math.floor(at * sr),
      n = Math.floor(dur * sr),
      edge = 0.0015 * sr;
    for (let i = 0; i < n && o + i < x.length; i++) {
      const env = Math.min(1, i / edge, (n - i) / edge) * (1 - (i / n) * 0.7);
      x[o + i] += (((i * f) / sr) % 1 < 0.5 ? 1 : -1) * g * env;
    }
  };
  const many = (
    n: number,
    seconds: number,
    draw: (x: Float32Array, i: number) => void,
  ) => Array.from({ length: n }, (_, i) => roll(seconds, (x) => draw(x, i)));

  /** Noise that loops without a seam: the end is faded into what came before the beginning. */
  const noise = (seconds: number, step: () => number) =>
    roll(
      seconds,
      (x) => {
        const n = x.length,
          f = Math.floor(0.05 * sr),
          lead = new Float32Array(f);
        for (let i = 0; i < 4000; i++) step();
        for (let i = 0; i < f; i++) lead[i] = step();
        for (let i = 0; i < n; i++) x[i] = step();
        for (let i = 0; i < f; i++) {
          const t = i / f;
          x[n - f + i] =
            x[n - f + i] * Math.sqrt(1 - t) + lead[i] * Math.sqrt(t);
        }
      },
      true,
    );
  const flat = () => d() * 2 - 1;
  let p0 = 0,
    p1 = 0,
    p2 = 0,
    br = 0;
  const soft = () => {
    const w = flat();
    p0 = 0.99765 * p0 + w * 0.099;
    p1 = 0.963 * p1 + w * 0.2965;
    p2 = 0.57 * p2 + w * 1.0527;
    return p0 + p1 + p2 + w * 0.1848;
  };
  const deep = () => (br = br * 0.995 + flat() * 0.05);

  const contact = (x: Float32Array, at: number, g: number, pitch: number) => {
    spit(x, at, 0.004, g);
    ping(x, at, 1150 * pitch, 0.018, g * 0.5);
    ping(x, at, 2710 * pitch, 0.013, g * 0.45);
    ping(x, at, 4930 * pitch, 0.007, g * 0.3);
  };
  const step = (
    x: Float32Array,
    at: number,
    g: number,
    pitch: number,
    loop = false,
  ) => {
    spit(x, at, 0.003, g * 0.7, loop);
    ping(x, at, 310 * pitch, 0.022, g, loop);
    ping(x, at, 790 * pitch, 0.014, g * 0.6, loop);
    ping(x, at, 1730 * pitch, 0.008, g * 0.4, loop);
  };

  await breath();
  const white = noise(1.7, flat);
  await breath();
  const pink = noise(3.1, soft);
  await breath();
  const brown = noise(3.7, deep);
  await breath();
  const key = many(7, 0.09, (x) => {
    const p = d.range(0.85, 1.2),
      up = d.range(0.012, 0.02);
    spit(x, 0, 0.003, 0.7);
    ping(x, 0, 2300 * p, 0.012, 0.35);
    ping(x, 0, 620 * p, 0.022, 0.4);
    // Bottoming out, a moment later and duller than the switch itself.
    spit(x, up, 0.006, 0.9);
    ping(x, up, 1480 * p, 0.02, 0.4);
    ping(x, up, 340 * p, 0.04, 0.7);
    ping(x, up, 3900 * p, 0.009, 0.25);
  });
  await breath();
  const relay = many(4, 0.16, (x) => {
    const p = d.range(0.9, 1.12);
    contact(x, 0, 1, p);
    contact(x, d.range(0.004, 0.007), 0.6, p * 1.04);
    contact(x, d.range(0.011, 0.016), 0.35, p * 0.97);
    ping(x, 0.001, 176 * p, 0.12, 0.9);
    ping(x, 0.001, 420 * p, 0.05, 0.6);
  });
  await breath();
  const seek = many(3, 0.42, (x, i) => {
    const gap = [0.0118, 0.0088, 0.0147][i],
      n = Math.floor(0.3 / gap);
    for (let k = 0; k < n; k++)
      step(x, 0.002 + k * gap, 0.55 + 0.2 * d(), 1 + k * 0.006);
    step(x, 0.002 + n * gap + 0.012, 1.2, 0.62);
    ping(x, 0.002 + n * gap + 0.012, 120, 0.07, 1);
  });
  await breath();
  const chatter = many(4, 0.55, (x) => {
    let t = 0.002;
    while (t < 0.5) {
      const run = 1 + Math.floor(d() * 5),
        p = d.range(0.8, 1.35);
      for (let k = 0; k < run && t < 0.52; k++) {
        step(x, t, d.range(0.35, 1), p * 1.5);
        t += d.range(0.006, 0.013);
      }
      t += d.range(0.015, 0.085);
    }
  });
  await breath();
  const print = many(3, 0.62, (x) => {
    let t = 0.001;
    while (t < 0.58) {
      const glyph = d.range(0.022, 0.05),
        gap = 1 / d.pick([310, 370, 440]);
      for (let q = 0; q < glyph; q += gap) {
        spit(x, t + q, 0.0025, d.range(0.5, 1));
        ping(x, t + q, 2100, 0.005, 0.6);
        ping(x, t + q, 940, 0.007, 0.5);
      }
      t += glyph + d.range(0.004, 0.016);
    }
  });
  await breath();
  const debris = many(5, 1.05, (x) => {
    for (let k = 0; k < 26; k++)
      spit(x, d() ** 2 * 0.11, d.range(0.004, 0.03), d.range(0.3, 1));
    // Panes ring as they go, then the pieces come down as pixels: square, stepped, ever smaller and sparser.
    for (let k = 0; k < 16; k++)
      ping(
        x,
        d() ** 1.6 * 0.24,
        d.range(2400, 8200),
        d.range(0.04, 0.2),
        d.range(0.08, 0.3),
      );
    for (let k = 0; k < 46; k++) {
      const t = 0.02 + d() ** 1.5 * 0.92,
        fall = 1 - t * 0.55;
      blip(
        x,
        t,
        Math.round(d.range(8, 54) * fall) * 110,
        d.range(0.006, 0.02),
        d.range(0.1, 0.34) * (1 - t * 0.8),
      );
    }
  });
  await breath();
  const crackle = many(4, 0.26, (x) => {
    for (let k = 0; k < 15; k++) {
      const t = d() ** 2.2 * 0.22;
      spit(x, t, d.range(0.002, 0.008), d.range(0.3, 1));
      ping(x, t, d.range(1700, 5600), d.range(0.008, 0.035), d.range(0.2, 0.6));
    }
  });
  // Eight not-quite-equal steps at 40 a second; playback rate sets the speed of the motor.
  await breath();
  const steps = roll(
    0.2,
    (x) => {
      for (let k = 0; k < 8; k++)
        step(
          x,
          k * 0.025 + d.range(0, 0.0008),
          [1, 0.7, 0.85, 0.7, 0.95, 0.7, 0.85, 0.75][k],
          1,
          true,
        );
    },
    true,
  );
  await breath();
  const chain = roll(
    1.3,
    (x) => {
      for (let k = 0; k < 54; k++) {
        const t = d() * 1.29,
          p = d.range(0.8, 1.3),
          g = d.range(0.2, 1);
        ping(x, t, 2870 * p, 0.03, g, true);
        ping(x, t, 4610 * p, 0.045, g * 0.7, true);
        ping(x, t, 1340 * p, 0.02, g * 0.6, true);
      }
    },
    true,
  );
  await breath();
  const fizz = roll(
    1.9,
    (x) => {
      for (let k = 0; k < 210; k++)
        spit(x, d() * 1.88, d.range(0.001, 0.004), d() ** 3, true);
    },
    true,
  );
  await breath();
  const room = hall(ctx, d);
  return {
    white,
    pink,
    brown,
    key,
    relay,
    seek,
    chatter,
    print,
    debris,
    crackle,
    steps,
    chain,
    fizz,
    room,
  };
}

/** A small hard room at night: a few early slaps off desk and wall, then a dark tail. */
function hall(ctx: BaseAudioContext, d: Dice): AudioBuffer {
  const sr = ctx.sampleRate,
    n = Math.floor(1.5 * sr),
    b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr,
        k = 0.55 * Math.exp(-t * 5) + 0.05;
      lp += (d() * 2 - 1 - lp) * k;
      x[i] =
        lp *
        Math.exp(-t * 5.2) *
        Math.min(1, t / 0.012) *
        Math.min(1, (n - i) / (0.05 * sr));
    }
    for (const [at, g] of [
      [0.0071, 0.5],
      [0.0113, -0.4],
      [0.0192, 0.34],
      [0.0271, -0.24],
      [0.041, 0.2],
    ])
      x[Math.floor((at + c * 0.0017) * sr)] += g;
  }
  return b;
}
