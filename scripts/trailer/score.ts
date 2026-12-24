/**
 * THE SOUNDTRACK, written against `cuts.ts`: move a shot and its sounds go with
 * it. Everything is made here, a sample at a time, out of sines and noise, plus
 * two things the site already owns: the slap's own recordings (CC0) and the
 * four plucked voices of music-to-my-ai (`public/sounds/curtain/ATTRIBUTION.txt`).
 * What an act said while it was shot lies under it at the shot's `foley`.
 *
 *   bun scripts/trailer/score.ts [folder] [suffix of the takes]
 *
 * A minor, 150 to the minute. Bars of four from beat 8:
 *   -4  nothing        8  the slap       12  the kit comes in
 *   20  bass, sitar   28  behind glass   40  the quilt lands
 *   50  climbing      56  a knock, and one breath
 *   64  the blade, then nothing          72  the sheath clicks, it all falls
 *   81  the barrier   84  the words come down
 *   92  the curtain   96  everybody     103  under water, 117  nothing again
 */
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { at as sec, BEAT, CUTS, FPS, LENGTH, START, STROKES } from "./cuts";

const dir = process.argv[2] ?? "/tmp/jass-trailer";
const tail = process.argv[3] ?? "";
const SR = 48000;
/** How long some beats are, in seconds; `sec` is when one is. */
const span = (beats: number): number => (beats * BEAT) / FPS;
const N = Math.round(span(LENGTH) * SR);
const TAU = Math.PI * 2;

/* ---- buses ---- */

interface Bus {
  l: Float32Array;
  r: Float32Array;
}
const bus = (): Bus => ({ l: new Float32Array(N), r: new Float32Array(N) });
const drums = bus();
const bass = bus();
const music = bus();
const fx = bus();
const foley = bus();
const hall = bus();
/** Drier than the hall: the last drop, which has the whole room to itself. */
const after = bus();

let seed = 11;
const rnd = (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
};
const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const smooth = (x: number): number => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};

interface Put {
  g?: number;
  /** -1 left, 1 right, or a road between them over the life of the sound. */
  pan?: number | ((u: number) => number);
  /** How much of it the hall hears. */
  wet?: number;
}
/** The piece was written before the last cuts of the film, and its movements were
 * moved whole. Inside `moved(by, ...)` a beat is the number it was written
 * under, and lands that much later. */
let shift = 0;
function moved(by: number, play: () => void): void {
  shift = by;
  play();
  shift = 0;
}

/** Write `dur` seconds of `f(t, i)` at a beat. */
function put(
  to: Bus,
  beat: number,
  dur: number,
  { g = 1, pan = 0, wet = 0 }: Put,
  f: (t: number, i: number) => number,
): void {
  const from = Math.round(sec(beat + shift) * SR);
  const n = Math.round(dur * SR);
  for (let i = 0; i < n; i++) {
    const k = from + i;
    if (k < 0) {
      f(i / SR, i);
      continue;
    }
    if (k >= N) break;
    /* three milliseconds at the end, so nothing stops with a click */
    const v = f(i / SR, i) * g * Math.min(1, (n - i) / 144);
    const p = typeof pan === "function" ? pan(i / n) : pan;
    const a = ((p + 1) * Math.PI) / 4;
    const [l, r] = [v * Math.cos(a) * 1.4142, v * Math.sin(a) * 1.4142];
    to.l[k] += l;
    to.r[k] += r;
    if (wet) {
      hall.l[k] += l * wet;
      hall.r[k] += r * wet;
    }
  }
}

/** A state-variable filter: low, band and high from one step. */
class Svf {
  a = 0;
  b = 0;
  low = 0;
  band = 0;
  high = 0;
  run(x: number, f: number, q = 0.7): this {
    const g = Math.tan((Math.PI * clamp(f, 10, SR * 0.45)) / SR);
    const k = 1 / q;
    const v3 = x - this.b;
    const v1 = (this.a + g * v3) / (1 + g * (g + k));
    const v2 = this.b + g * v1;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1;
    this.high = x - k * v1 - v2;
    return this;
  }
}

/* ---- things the site owns ---- */

function decode(path: string, channels = 1): Float32Array {
  const { stdout } = spawnSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", path, "-ac", String(channels)],
      ...["-ar", String(SR), "-f", "f32le", "-"],
    ],
    { maxBuffer: 1 << 29 },
  );
  return new Float32Array(
    stdout.buffer.slice(
      stdout.byteOffset,
      stdout.byteOffset + (stdout.byteLength & ~3),
    ),
  );
}
const sounds = fileURLToPath(new URL("../../public/sounds", import.meta.url));
const clip = (name: string): Float32Array => {
  const d = decode(`${sounds}/ass/${name}.mp3`);
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  return d.map((v) => v / (top || 1));
};
const cracks = [1, 2, 3, 4].map((i) => clip(`crack-${i}`));
const bodies = [1, 2, 3].map((i) => clip(`body-${i}`));
const heart = clip("heart-1");

const at = (d: Float32Array, x: number): number => {
  const i = Math.floor(x);
  if (i < 0 || i + 1 >= d.length) return 0;
  return d[i] + (d[i + 1] - d[i]) * (x - i);
};
function hit(beat: number, d: Float32Array, rate: number, o: Put): void {
  put(drums, beat, d.length / SR / rate, o, (_, i) => at(d, i * rate));
}

/* Two recordings an octave, a fixed slot apart, as in `demos/curtain/voices.ts`. */
const VOICES = {
  kalimba: { samples: [67, 72, 79, 84], slot: 0.75 },
  piano: { samples: [60, 67, 72, 79, 84], slot: 1.45 },
  sitar: { samples: [60, 67, 72, 79, 84], slot: 1.45 },
  harp: { samples: [72, 79, 84], slot: 1.45 },
};
type Name = keyof typeof VOICES;
const tapes = Object.fromEntries(
  (Object.keys(VOICES) as Name[]).map((name) => {
    const d = decode(`${sounds}/curtain/${name}.mp3`);
    let i = 0;
    while (i < d.length && Math.abs(d[i]) < 0.02) i++;
    return [name, { d, shift: i - (0.05 + 0.002) * SR }];
  }),
) as Record<Name, { d: Float32Array; shift: number }>;

interface Pluck extends Put {
  /** Seconds it rings. */
  ring?: number;
  /** How far open, in hertz. */
  open?: number;
  /** Bits left, for when it is being turned into text. */
  crush?: number;
}
function pluck(beat: number, name: Name, midi: number, o: Pluck = {}): void {
  const { ring = 0.9, open = 7000, crush = 0 } = o;
  const v = VOICES[name];
  const near = v.samples.reduce((a, b) =>
    Math.abs(b - midi) < Math.abs(a - midi) ? b : a,
  );
  const rate = 2 ** ((midi - near) / 12);
  const { d, shift } = tapes[name];
  const from = (0.05 + v.samples.indexOf(near) * v.slot) * SR + shift;
  const f = new Svf();
  const long = Math.min(ring, (v.slot - 0.08) / rate);
  let held = 0;
  put(music, beat, long, { wet: 0.3, ...o, g: (o.g ?? 1) * 1.7 }, (t, i) => {
    let x = at(d, from + i * rate) * Math.exp((-t / ring) * 4.2);
    if (crush) {
      if (i % crush === 0) held = Math.round(x * 24) / 24;
      x = held;
    }
    return f.run(x, open, 0.6).low;
  });
}

/* ---- drums ---- */

const kicks: [number, number][] = [];
function kick(beat: number, g = 1): void {
  kicks.push([beat + shift, g]);
  let ph = 0;
  put(drums, beat, 0.34, { g: g * 0.95 }, (t) => {
    ph += (TAU * (46 + 150 * Math.exp(-t / 0.022))) / SR;
    const click = t < 0.004 ? rnd() * 0.35 * (1 - t / 0.004) : 0;
    return Math.tanh(1.7 * Math.sin(ph) * Math.exp(-t / 0.13)) + click;
  });
}
function clap(beat: number, g = 1): void {
  const f = new Svf();
  const h = new Svf();
  put(drums, beat, 0.32, { g: g * 0.95, wet: 0.25 }, (t) => {
    const late = t - 0.026;
    const e =
      late < 0
        ? Math.exp(-(t % 0.0105) / 0.0035)
        : Math.exp(-late / 0.075) * (1 - 0.35 * smooth(late / 0.02));
    const x = f.run(rnd(), 1500, 0.9).band * 1.5;
    return h.run(x + rnd() * 0.12, 500).high * e;
  });
  /* the site's own slap is the snare */
  const c = cracks[Math.floor((beat * 7) % 4)];
  hit(beat, c, 1.05, { g: g * 0.6, wet: 0.12, pan: 0.08 });
}
function hat(beat: number, g = 1, long = 0.035, pan = 0.18): void {
  const f = new Svf();
  let ph = 0;
  put(drums, beat, Math.min(0.4, long * 5), { g: g * 0.46, pan }, (t) => {
    ph += 1 / SR;
    let m = 0;
    for (const p of [205.3, 369.6, 304.4, 522.7, 800, 540])
      m += (ph * p * 9) % 1 < 0.5 ? 1 : -1;
    const x = m * 0.11 + rnd() * 0.55;
    return f.run(x, 8200, 0.8).high * Math.exp(-t / long);
  });
}
function tom(beat: number, midi: number, g = 1, pan = 0): void {
  let ph = 0;
  put(drums, beat, 0.4, { g: g * 0.6, pan, wet: 0.1 }, (t) => {
    ph += (TAU * hz(midi) * (1 + 1.2 * Math.exp(-t / 0.03))) / SR;
    return (
      Math.sin(ph) * Math.exp(-t / 0.11) + rnd() * 0.12 * Math.exp(-t / 0.01)
    );
  });
}
function crash(beat: number, g = 1, long = 1.1): void {
  for (const side of [-0.7, 0.7]) {
    const f = new Svf();
    const parts = [1.0, 1.34, 1.79, 2.41, 2.93, 3.77].map(
      (k) => [k * (3130 + side * 70), rnd() * 3] as const,
    );
    put(drums, beat, long * 2.6, { g: g * 0.3, pan: side, wet: 0.2 }, (t) => {
      let m = 0;
      for (const [q, p] of parts)
        m += Math.sin(TAU * q * t + p + 2 * Math.sin(TAU * q * 1.41 * t));
      return (
        f.run(rnd() * 0.8 + m * 0.12, 4200, 0.7).high *
        Math.exp(-t / long) *
        (1 + 1.4 * Math.exp(-t / 0.02))
      );
    });
  }
}

/** An 808. `to` is where it slides, from `when` seconds in. */
function sub(
  beat: number,
  midi: number,
  beats: number,
  o: { g?: number; drive?: number; to?: number; when?: number } = {},
): void {
  const { g = 1, drive = 1.6, to = midi, when = 0.12 } = o;
  const dur = span(beats);
  let ph = 0;
  put(bass, beat, dur, { g: g * 0.62 }, (t) => {
    const slide = midi + (to - midi) * smooth((t - when) / 0.09);
    ph += (TAU * hz(slide) * (1 + 0.9 * Math.exp(-t / 0.012))) / SR;
    const e =
      Math.min(1, t / 0.002) * Math.exp((-t / Math.max(dur, 0.3)) * 1.1);
    const s = Math.sin(ph);
    /* its own harmonics, so a phone hears a note where there is only a floor */
    return (
      (Math.tanh(s * drive * 1.6) / Math.tanh(drive * 1.6)) * 0.82 * e +
      Math.tanh(Math.sin(ph * 2) * drive) * 0.16 * drive * 0.6 * e
    );
  });
}

/* ---- air ---- */

/** Something going past, or coming: the top of it is `peak` of the way in. */
function whoosh(
  beat: number,
  beats: number,
  o: Put & { peak?: number; lo?: number; hi?: number; q?: number } = {},
): void {
  const { peak = 0.5, lo = 300, hi = 4500, q = 1.1, g = 1 } = o;
  const dur = span(beats);
  for (const side of [-1, 1]) {
    const f = new Svf();
    const road = o.pan;
    const pan = (u: number): number =>
      clamp(
        (typeof road === "function" ? road(u) : (road ?? 0)) + side * 0.35,
        -1,
        1,
      );
    put(fx, beat, dur, { g: g * 0.5, pan, wet: o.wet ?? 0.15 }, (t) => {
      const u = t / dur;
      const e = u < peak ? (u / peak) ** 2.2 : ((1 - u) / (1 - peak)) ** 1.8;
      return f.run(rnd(), lo * (hi / lo) ** e, q).band * e * 1.6;
    });
  }
}
/** A rise that ends on its beat, where the thing it promised happens. */
function riser(to: number, beats: number, g = 1, midi = 57): void {
  const dur = span(beats);
  const f = new Svf();
  const n = new Svf();
  const ph = [0, 0.3, 0.6];
  put(fx, to - beats, dur, { g: g * 0.26, wet: 0.3 }, (t) => {
    const u = t / dur;
    let s = 0;
    for (let i = 0; i < 3; i++) {
      ph[i] += (hz(midi + 24 * u * u) * [1, 1.007, 0.501][i]) / SR;
      s += (ph[i] % 1) * 2 - 1;
    }
    const x = f.run(s * 0.4, 300 + 6500 * u * u, 1.6).low;
    const w = n.run(rnd(), 700 + 7000 * u * u, 1.2).band;
    return (x + w * 0.9) * u ** 1.7;
  });
}
function boom(beat: number, g = 1, midi = 33): void {
  let ph = 0;
  put(bass, beat, 1.6, { g: g * 0.7, wet: 0.05 }, (t) => {
    ph += (TAU * hz(midi) * (1 + 2.6 * Math.exp(-t / 0.05))) / SR;
    return Math.tanh(1.5 * Math.sin(ph) * Math.exp(-t / 0.42));
  });
}

/** Steel on air: hiss first, then the note the edge leaves behind. */
function slash(beat: number, g = 1, pan = 0, up = 1): void {
  const f = new Svf();
  put(
    fx,
    beat - 0.12,
    0.2,
    { g: g * 0.9, pan: (u) => pan * (1 - 2 * u), wet: 0.25 },
    (t) => {
      const u = t / 0.2;
      const e = Math.exp(-(((u - 0.26) / 0.13) ** 2)) + 0.25 * Math.exp(-u * 4);
      return (
        f.run(rnd(), 1800 + 7500 * Math.exp(-u * 3) * up, 1.5).band * e * 1.5
      );
    },
  );
  const parts = [2093, 3322, 4699, 6271, 8372, 9956].map(
    (q) => q * (0.97 + 0.03 * up),
  );
  put(fx, beat, 0.9, { g: g * 0.085, pan: -pan * 0.6, wet: 0.7 }, (t) => {
    let s = 0;
    parts.forEach((q, i) => {
      s += Math.sin(TAU * q * t + i) * Math.exp(-t * (3 + i * 1.7));
    });
    return s;
  });
}
/** A small hard thing on another: the sheath, a key, a card turning over. */
function tick(beat: number, g = 1, q = 3200, pan = 0, wet = 0.1): void {
  const f = new Svf();
  put(fx, beat, 0.07, { g: g * 0.5, pan, wet }, (t) => {
    const x = f.run(rnd() * Math.exp(-t / 0.0012) * 3, q, 6).band;
    return x + 0.3 * Math.sin(TAU * q * 1.51 * t) * Math.exp(-t / 0.006);
  });
}
/** One drop of water. */
function drip(to: Bus, beat: number, g = 1, q = 900, pan = 0): void {
  let ph = 0;
  put(to, beat, 0.16, { g: g * 0.5, pan, wet: 0 }, (t) => {
    ph += (TAU * q * (1 + 1.1 * smooth(t / 0.05))) / SR;
    return Math.sin(ph) * Math.min(1, t / 0.002) * Math.exp(-t / 0.028);
  });
}

function pad(
  beat: number,
  beats: number,
  notes: number[],
  o: { g?: number; open: (u: number) => number; in?: number; out?: number },
): void {
  const dur = span(beats);
  notes.forEach((m, k) => {
    for (const side of [-1, 1]) {
      const f = new Svf();
      const ph = [Math.abs(rnd()), Math.abs(rnd())];
      const q = [hz(m) * (1 + side * 0.0021), hz(m) * (1 - side * 0.0043)];
      const pan = side * (0.35 + 0.12 * k);
      put(music, beat, dur, { g: (o.g ?? 1) * 0.07, pan, wet: 0.45 }, (t) => {
        const u = t / dur;
        ph[0] += q[0] / SR;
        ph[1] += q[1] / SR;
        const s = (ph[0] % 1) + (ph[1] % 1) - 1;
        const e =
          smooth(t / (o.in ?? 0.3)) * smooth((dur - t) / (o.out ?? 0.3));
        return f.run(s, o.open(u), 0.9).low * e;
      });
    }
  });
}

/* ---- the piece ---- */

const s16 = (bar: number, step: number): number => bar + step / 4;

/* the tresillo everything hangs on, and what it sings over Am F C G */
const STEPS = [0, 3, 6, 8, 11, 14];
const HOOK = [
  [81, 84, 88, 86, 84, 81],
  [81, 84, 88, 91, 88, 84],
  [79, 84, 88, 86, 84, 79],
  [79, 83, 86, 91, 88, 86],
];
const ROOT = [33, 29, 36, 31];
const CHORD = [
  [57, 60, 64, 67],
  [57, 60, 65, 69],
  [55, 60, 64, 67],
  [55, 59, 62, 67],
];
/** Which of the four chords a bar is on. Beat 8 is home, and so are 40 and 72.
 * The televisions have a bar more than the tune does, and it waits on the
 * fifth. */
const turn = (beat: number): number => {
  const on = beat + shift;
  const b = on < 36 ? on : on - 4;
  return (((b - 8) / 4 + (b < 12 ? 0 : 1)) % 4) % 4;
};

function hook(
  bar: number,
  name: Name,
  o: Pluck & { up?: number; from?: number; to?: number } = {},
): void {
  const { up = 0, from = 0, to = 16, ...rest } = o;
  STEPS.forEach((s, i) => {
    if (s < from || s >= to) return;
    const g = (rest.g ?? 1) * (i % 3 === 0 ? 1 : 0.82);
    const pan = Math.sin(i * 2.1 + bar) * 0.35;
    pluck(s16(bar, s), name, HOOK[turn(bar)][i] + up, { pan, ...rest, g });
  });
}
/** Half time: heavy, and most of it air. */
function half(bar: number, g = 1): void {
  kick(bar, g);
  kick(s16(bar, 10), g * 0.8);
  clap(bar + 2, g);
  for (let i = 0; i < 16; i += 2) hat(s16(bar, i), i % 4 ? 0.5 : 0.8);
}
/** Five on the floor, the way they do it in Newark. */
function club(bar: number, g = 1, from = 0, to = 16): void {
  const on = (s: number): boolean => s >= from && s < to;
  for (const s of [0, 4, 8, 11, 14]) if (on(s)) kick(s16(bar, s), g);
  for (const s of [4, 12]) if (on(s)) clap(s16(bar, s), g * 0.85);
  for (let s = 0; s < 16; s++)
    if (on(s))
      hat(
        s16(bar, s),
        [0.5, 0.35, 0.95, 0.4][s % 4],
        s % 4 === 2 ? 0.07 : 0.028,
      );
  /* the bed squeaks in every one of these; here it is the slap */
  for (const s of [3, 7, 10])
    if (on(s))
      hit(s16(bar, s), cracks[s % 4], 1.35 + (s % 3) * 0.12, {
        g: 0.17 * g,
        pan: s % 2 ? -0.5 : 0.5,
        wet: 0.1,
      });
}
function low(bar: number, o: { drive?: number; g?: number } = {}): void {
  const r = ROOT[turn(bar)];
  sub(bar, r, 1.4, o);
  sub(s16(bar, 6), r, 0.9, { ...o, g: (o.g ?? 1) * 0.85 });
  sub(s16(bar, 11), r, 1.2, {
    ...o,
    to: r + (turn(bar) === 3 ? 2 : 7),
    when: 0.2,
  });
}
function roll(from: number, to: number, g = 1): void {
  for (let b = from; b < to - 0.01;) {
    const u = (b - from) / (to - from);
    clap(b, g * (0.25 + 0.6 * u));
    b += u < 0.5 ? 0.5 : u < 0.75 ? 0.25 : 0.125;
  }
}

/* The page: nothing at all. Then what a hand would hear, and what it is about
   to do. */
tick(2, 0.2, 1500);
{
  /* held: one low string, pulled */
  let ph = 0;
  const f = new Svf();
  put(fx, 2.3, span(2.75), { g: 0.2, wet: 0.35 }, (t) => {
    const u = t / span(2.75);
    ph += (hz(33) * (1 + 0.5 * u * u)) / SR;
    return f.run((ph % 1) * 2 - 1, 120 + 900 * u * u, 2.4).low * u ** 1.6;
  });
}
/* let go: the air is taken out, and it is slow in there */
whoosh(4.8, 1.1, { peak: 0.25, lo: 200, hi: 3200, g: 0.42, wet: 0.5 });
boom(5, 0.5, 28);
hit(6, heart, 0.9, { g: 0.7, wet: 0.2 });
hit(7, heart, 0.9, { g: 0.9, wet: 0.2 });
whoosh(5.8, 2.2, { peak: 0.985, lo: 110, hi: 3600, g: 0.62, wet: 0.4 });
pad(5.2, 2.75, [33, 45, 52], {
  g: 1.6,
  open: (u) => 160 + 900 * u ** 3,
  in: 0.4,
  out: 0.03,
});

/* 8. The slap. */
hit(8, cracks[0], 0.92, { g: 1.0, wet: 0.5 });
hit(8, cracks[2], 0.7, { g: 0.55, wet: 0.3, pan: -0.2 });
hit(8, bodies[0], 0.75, { g: 0.95, wet: 0.2 });
hit(8.02, bodies[2], 0.6, { g: 0.6, wet: 0.2, pan: 0.2 });
kick(8, 1.1);
boom(8, 1.0);
crash(8, 0.5, 0.6);
sub(8, 33, 2.4, { drive: 1.3, g: 0.8 });
whoosh(10.6, 2.2, { peak: 0.35, lo: 200, hi: 3800, g: 0.65 });

/* The tune starts, on the heels of it, and the kit walks in. */
hook(8, "kalimba", { from: 6, g: 0.95 });
clap(10);
hat(9);
hat(9.5, 0.5);
kick(10.5, 0.8);
kick(11, 0.9);
for (const b of [10, 10.5, 11, 11.25, 11.5, 11.75]) hat(b, 0.55);
crash(11, 0.35, 0.35);
roll(11.25, 12, 0.6);

moved(-4, () => {
  /* 16 to 24. The lights come on, and so does the floor. */
  crash(16, 0.6);
  for (const bar of [16, 20]) {
    /* on 20 the page is strung, and it plays itself: the act's own strum is
       on top (`foley`), with a harp going down beside the hand */
    if (bar === 20) half(bar, 0.9);
    else club(bar);
    low(bar, { drive: 1.5 });
    hook(bar, "kalimba", bar === 20 ? { to: 6 } : {});
    CHORD[turn(bar)].forEach((m) => {
      for (const s of [2, 6, 10, 14])
        pluck(s16(bar, s), "piano", m, { g: 0.2, ring: 0.28, open: 2600 });
    });
  }
  whoosh(19.7, 0.9, {
    peak: 0.45,
    hi: 6000,
    g: 0.6,
    pan: (u) => 0.9 - 1.8 * u,
  });
  [96, 91, 88, 84, 81, 79, 76, 72, 69, 67, 64, 60].forEach((m, i) =>
    pluck(21.7 + i * 0.15, i % 2 ? "piano" : "harp", m, {
      g: 0.5,
      ring: 1.1,
      pan: 0.7 - i * 0.12,
      wet: 0.5,
    }),
  );
  tom(23.25, 45, 0.9, -0.4);
  tom(23.5, 43, 0.9, 0);
  tom(23.75, 40, 1, 0.4);

  /* 24 to 32. Down, after the hand; a receipt, and a voice underneath. */
  whoosh(23.7, 1.1, { peak: 0.4, lo: 180, hi: 4600, g: 0.6 });
  crash(24, 0.6);
  for (const bar of [24, 28]) {
    club(bar, 1, 0, bar === 28 ? 14 : 16);
    low(bar, { drive: 1.9 });
    hook(bar, "kalimba", { g: 0.85 });
    const line = turn(bar) === 0 ? [76, 79, 81] : [77, 76, 72];
    pluck(bar + 0.5, "sitar", line[0], { g: 0.6, ring: 1.3, pan: -0.3 });
    pluck(bar + 2, "sitar", line[1], { g: 0.55, ring: 1.2, pan: 0.3 });
    pluck(bar + 3.25, "sitar", line[2], { g: 0.6, ring: 1.3, pan: -0.1 });
    CHORD[turn(bar)].forEach((m) => {
      for (const s of [2, 6, 10, 14])
        pluck(s16(bar, s), "piano", m, { g: 0.24, ring: 0.3, open: 3000 });
    });
  }

  /* 32. It is torn off, and what is left is behind glass. */
  {
    const f = new Svf();
    let rip = 0;
    put(
      fx,
      31.9,
      0.62,
      { g: 0.62, pan: (u) => 0.8 - 1.6 * u, wet: 0.1 },
      (t, i) => {
        const u = t / 0.62;
        if (i % Math.round(SR / (90 + 260 * u)) === 0) rip = 1;
        rip *= 0.985;
        return (
          f.run(rnd() * (0.25 + rip), 1500 + 3800 * u, 0.8).band *
          smooth(u * 14) *
          (1 - u) ** 0.6
        );
      },
    );
  }
  kick(32);
  sub(32, 36, 3, { drive: 1.0, g: 0.7 });
  hook(32, "kalimba", { g: 0.75, open: 1500, wet: 0.7 });
  for (let i = 0; i < 8; i++) {
    const m = [84, 91, 88, 96, 91, 86, 93, 98][i];
    const p = Math.sin(i * 1.9) * 0.8;
    let a = 0;
    let b = 0;
    put(music, 32.5 + i * 0.5, 1.2, { g: 0.11, pan: p, wet: 0.7 }, (t) => {
      b += (TAU * hz(m) * 3.5) / SR;
      a += (TAU * hz(m)) / SR;
      return (
        Math.sin(a + 1.8 * Math.sin(b) * Math.exp(-t / 0.09)) *
        Math.exp(-t / 0.3)
      );
    });
  }
  clap(34, 0.45);
  pad(32, 8, [48, 55, 60, 64], { g: 0.8, open: (u) => 400 + 900 * u, in: 0.2 });
  sub(36, 31, 2.5, { drive: 1.0, g: 0.7 });
  hook(36, "kalimba", { g: 0.75, open: 1700, wet: 0.7 });
  kick(36, 0.7);
  /* and once more, higher and with the lid coming off: they are all on now,
     and they are all looking at you */
  kick(40, 0.8);
  clap(38, 0.45);
  sub(40, 31, 2.5, { drive: 1.1, g: 0.7 });
  hook(40, "kalimba", { g: 0.75, up: 12, open: 2600, wet: 0.6, to: 12 });
  pad(40, 4, [50, 55, 59, 65], {
    g: 0.9,
    open: (u) => 900 + 2600 * u * u,
    in: 0.2,
  });
  for (let i = 0; i < 16; i++)
    tick(
      36 + i / 2 + (i % 3) * 0.02,
      0.13 + i * 0.008,
      1500 + 900 * (i % 4),
      Math.sin(i * 2.3) * 0.9,
      0.3,
    );
});

moved(0, () => {
  /* the quilt is thrown on 37 and lies down on 40 */
  tick(37, 0.55, 1300, 0.3, 0.4);
  whoosh(36.9, 1.7, {
    peak: 0.4,
    lo: 90,
    hi: 900,
    q: 0.6,
    g: 0.9,
    pan: (u) => 0.5 - u,
  });
  whoosh(38.5, 1.5, { peak: 0.9, lo: 120, hi: 1500, q: 0.6, g: 0.7 });
  roll(38, 40, 0.55);

  /* 40. It lands, and the room is warm. */
  kick(40, 1.05);
  boom(40, 0.7, 33);
  hit(40, bodies[1], 0.5, { g: 0.7, wet: 0.3 });
  crash(40, 0.6);
  club(40, 1, 1, 13);
  low(40, { drive: 1.8 });
  hook(40, "harp", { g: 0.7, to: 9 });
  CHORD[turn(40)].forEach((m, k) => {
    for (const s of [0, 3, 6])
      pluck(s16(40, s), "piano", m + (k > 1 ? 0 : 12), {
        g: 0.3,
        ring: 0.42,
        open: 5200,
        pan: k * 0.25 - 0.4,
      });
  });
  /* 42. It opens, and there is daylight. */
  tick(42, 0.7, 3000, 0, 0.3);
  whoosh(41.7, 2, { peak: 0.45, lo: 500, hi: 8000, q: 0.5, g: 0.5 });
  [76, 81, 84, 88, 93].forEach((m, i) =>
    pluck(42 + i * 0.25, "harp", m, {
      g: 0.45,
      ring: 1.4,
      wet: 0.7,
      pan: i * 0.3 - 0.6,
    }),
  );

  /* 44 to 54. The row brings its own evening, and the band goes to half time:
     nothing in here hurries. A low swell comes up with it, and every line that
     stands up out of the glass has a note of its own, sung by the sitar. The
     row plays a record; that stays on the page, this is not it. */
  {
    const lamp = CUTS.find((c) => c.id === "lamp")!;
    const map = lamp.map!;
    /** The beat on which the act is at this second of its own. */
    const on = (act: number): number => {
      const i = Math.max(
        1,
        map.findIndex(([, a]) => a >= act),
      );
      const [[b0, a0], [b1, a1]] = [map[i - 1], map[i]];
      return lamp.beats[0] + b0 + ((act - a0) / (a1 - a0)) * (b1 - b0);
    };
    /* its clock starts this long after the scene does */
    const SONG = 0.74;
    const lit = on(0.3);
    tick(lit, 0.9, 1800, 0.1, 0.4);
    boom(lit, 0.8, 33);
    sub(lit, 33, 4.2, { drive: 1.4, g: 0.75 });
    pad(lit, 48 - lit, [45, 57, 60, 64, 71], {
      open: (u) => 380 + 2600 * u,
      in: 0.5,
      out: 0.25,
      g: 1.3,
    });
    pad(48, 4.6, [41, 53, 57, 60, 67], {
      open: (u) => 2900 - 900 * u,
      in: 0.2,
      out: 0.5,
      g: 1.3,
    });
    half(44, 0.85);
    half(48, 0.85);
    low(48, { drive: 1.5, g: 0.8 });
    hook(48, "harp", { g: 0.5, up: 0, wet: 0.6 });
    /* a note for every word, as it stands up */
    const SUNG: [number, number][] = [
      [0.32, 81],
      [0.88, 84],
      [1.04, 83],
      [1.28, 81],
      [1.52, 79],
      [1.76, 81],
      [4.01, 77],
      [4.17, 76],
    ];
    for (const [at, m] of SUNG) {
      const beat = on(at + SONG);
      const big = at === 0.32 || at === 0.88 || at === 4.01;
      pluck(beat, "sitar", m - 5, { g: big ? 0.72 : 0.5, ring: 1.3, wet: 0.5 });
      if (!big) continue;
      pluck(beat, "piano", m, { g: 0.45, ring: 1.4, wet: 0.6, pan: 0.2 });
      pluck(beat + 0.5, "harp", m + 12, { g: 0.3, ring: 1, wet: 0.7 });
    }
    /* the lamp goes out, a spark goes over, and it types what it heard */
    const out = on(4.66 + SONG);
    const land = on(5.25 + SONG);
    whoosh(out, land - out + 0.3, { peak: 0.8, lo: 400, hi: 5200, g: 0.4 });
    [84, 88, 91, 96].forEach((m, i) =>
      pluck(land + i * 0.09, "harp", m, {
        g: 0.55,
        ring: 1.5,
        wet: 0.7,
        pan: i * 0.2 - 0.3,
      }),
    );
    for (let i = 0; i < 15; i++)
      tick(land + i * 0.055, 0.22, 2300 + 500 * (i % 3), i * 0.05 - 0.3, 0.2);
    pad(land, 3, [48, 55, 60, 64, 67], {
      open: (u) => 1200 + 1500 * u,
      in: 0.15,
      out: 0.5,
      g: 0.9,
    });
  }

  /* 54. Up, and out at the top: the page, and somebody bringing something. */
  whoosh(53.7, 1, { peak: 0.35, hi: 4200, g: 0.6 });
  crash(54, 0.35, 0.4);

  /* 56 to 64. The one breath, and no drums at all. It lands: a knock on a
     wooden table, and then all of the type he has, a piece at a time. */
  boom(56, 0.8, 29);
  hit(56, bodies[2], 0.42, { g: 0.8, wet: 0.5 });
  tick(56, 0.7, 900, 0, 0.5);
  for (let i = 0; i < 190; i++) {
    /* most of them come in the middle, and the last ones take their time */
    const u = ((i + 0.5) / 190 + 0.12 * Math.sin((TAU * i) / 190)) ** 0.9;
    const b = 56.5 + 3.7 * u + rnd() * 0.05;
    tick(
      b,
      0.1 + 0.16 * Math.sin(Math.PI * u) * Math.abs(rnd()),
      1300 + 3600 * Math.abs(rnd()) * (1 - 0.4 * u),
      rnd() * 0.95 * (1 - 0.5 * u),
      0.35,
    );
  }
  whoosh(56.4, 1.6, {
    peak: 0.5,
    lo: 500,
    hi: 3400,
    q: 0.5,
    g: 0.4,
    pan: (u) => Math.sin(u * 7) * 0.7,
  });
  pad(56, 4.2, [41, 53, 57, 60, 64], {
    open: (u) => 500 + 900 * u,
    in: 0.25,
    g: 1.15,
  });
  pad(60, 4, [43, 55, 59, 62, 67], {
    open: (u) => 1400 + 5200 * u * u,
    in: 0.25,
    out: 0.12,
    g: 1.25,
  });
  [65, 69, 72, 76, 81, 84, 88, 93].forEach((m, i) =>
    pluck(56 + i / 2, i % 2 ? "harp" : "piano", m, {
      g: 0.62,
      ring: 1.4,
      pan: Math.sin(i * 1.7) * 0.6,
      wet: 0.7,
    }),
  );
  [67, 71, 74, 79, 83, 86, 91].forEach((m, i) =>
    pluck(60 + i / 2, i % 2 ? "harp" : "piano", m, {
      g: 0.68,
      ring: 1.4,
      pan: Math.sin(i * 1.9 + 1) * 0.6,
      wet: 0.7,
    }),
  );
  riser(64, 3, 0.8, 55);

  /* 64 to 72. The blade. Three on the beat, eleven in a roll, and time stops. */
  const HIS = [
    0.25, 0.41, 0.6, 0.95, 0.97, 0.99, 1.01, 1.03, 1.055, 1.08, 1.105, 1.13,
    1.155, 1.18,
  ];
  const drawn = CUTS.find((c) => c.id === "blade")!.beats[0] - shift;
  const when = (act: number): number => {
    const i = Math.max(
      1,
      STROKES.findIndex(([, a]) => a >= act),
    );
    const [[b0, a0], [b1, a1]] = [STROKES[i - 1], STROKES[i]];
    return drawn + b0 + ((act - a0) / (a1 - a0)) * (b1 - b0);
  };
  /* drawn */
  slash(64.15, 0.4, -0.5, 0.8);
  HIS.forEach((act, i) => {
    const b = when(act) + 0.03;
    const big = i < 3;
    slash(b, big ? 1 : 0.5 + i * 0.02, i % 2 ? 0.8 : -0.8, 1 + (i % 4) * 0.05);
    if (big) {
      kick(b, 1);
      sub(b, [33, 32, 31][i], 0.9, { drive: 2.2, g: 0.95 });
      hit(b, cracks[i], 0.6, { g: 0.45, wet: 0.5 });
    } else tom(b, 40 + i, 0.4, i % 2 ? 0.5 : -0.5);
  });
  sub(when(1.18) + 0.1, 28, 2, { drive: 1.4, g: 0.55 });
  /* what is left ringing, thinner and thinner, and a heart */
  put(fx, 69.3, span(2.62), { g: 0.05, wet: 0.6 }, (t) => {
    const u = t / span(2.62);
    return (
      (Math.sin(TAU * 3322 * t) + 0.6 * Math.sin(TAU * 3331 * t)) *
      smooth(t / 0.1) *
      (1 - 0.5 * u)
    );
  });
  hit(70, heart, 1, { g: 0.55 });
  hit(71, heart, 1, { g: 0.7 });
  whoosh(70.9, 1.05, { peak: 0.99, lo: 200, hi: 3000, g: 0.3 });

  /* 72. The sheath clicks. */
  tick(72, 1.0, 2600, 0, 0.6);
  tick(72.02, 0.8, 4300, 0.1, 0.6);
  kick(72, 1.15);
  boom(72, 1.0);
  crash(72, 1.0, 1.4);
  hit(72, bodies[0], 0.5, { g: 0.7, wet: 0.4 });
  {
    /* the page in pieces, high up and all around */
    for (let i = 0; i < 44; i++) {
      const b = 72.1 + (i / 44) ** 1.5 * 4;
      const q = 2600 + 5200 * Math.abs(rnd());
      const p = rnd() * 0.9;
      put(
        fx,
        b,
        0.22,
        { g: 0.09 * (1 - i / 60), pan: p, wet: 0.5 },
        (t) =>
          (Math.sin(TAU * q * t) + 0.5 * Math.sin(TAU * q * 2.76 * t)) *
          Math.exp(-t / 0.05),
      );
    }
  }
  for (const bar of [72, 76, 80, 84, 88]) {
    const end = bar === 80 ? 4 : 16;
    if (bar === 72) club(bar, 1.05, 1);
    else if (bar !== 84) club(bar, 1.05, 0, end);
    if (bar < 80 || bar > 80) low(bar, { drive: 3.2, g: 1.05 });
    if (bar !== 84) {
      hook(bar, "sitar", { g: 1.05, ring: 1.0, open: 9000, to: end });
      hook(bar, "kalimba", { g: 0.75, up: 12, open: 9000, to: end });
    }
    CHORD[turn(bar)].forEach((m, k) => {
      for (const s of [2, 6, 10, 14])
        if (s < end)
          pluck(s16(bar, s), "piano", m + 12, {
            g: 0.3,
            ring: 0.3,
            open: 6000,
            pan: k * 0.3 - 0.45,
          });
    });
  }
  sub(80, ROOT[2], 1, { drive: 3.2, g: 1.05 });
  whoosh(75.7, 1.5, { peak: 0.35, lo: 250, hi: 6000, g: 0.7 });
  crash(76, 0.6);
  /* 81. The cursor hits the barrier: see the tape stop, below. */
  kick(81, 1.1);
  boom(81, 0.9, 31);
  hit(81, cracks[3], 0.55, { g: 0.7, wet: 0.5 });
  crash(81, 0.8, 0.7);
  /* one more thing, removed */
  tick(83.5, 0.5, 2100, -0.2, 0.3);

  /* 84. All of the words, on the floor. */
  crash(84, 0.9);
  boom(84, 0.9);
  half(84, 1.1);
  hook(84, "sitar", { g: 0.9, up: -12 });
  hook(84, "kalimba", { g: 0.7 });
  roll(90, 91, 0.6);
});

moved(4, () => {
  /* 87 to 99. The curtain call. A held breath while it goes up, then everything
   at once: the whole tune, everybody on it, and the house on its feet. */
  crash(87, 0.7, 0.8);
  kick(87);
  /* the rope, and a lot of cloth */
  whoosh(87.7, 3.4, { peak: 0.45, lo: 160, hi: 2100, q: 0.6, g: 0.75 });
  for (let i = 0; i < 12; i++)
    tick(88 + i * 0.25, 0.16 + i * 0.012, 1100 + i * 90, i % 2 ? 0.5 : -0.5);
  half(88, 1);
  low(88, { drive: 2.0, g: 0.9 });
  hook(88, "harp", { g: 0.85, wet: 0.5 });
  hook(88, "piano", { g: 0.5, up: -12, wet: 0.4 });
  pad(88, 4, CHORD[turn(88)], { open: (u) => 500 + 5500 * u * u, g: 1.2 });
  riser(92, 2, 0.7, 57);
  roll(90.5, 92, 0.7);
  for (const bar of [92, 96]) {
    const end = bar === 96 ? 12 : 16;
    crash(bar, 0.95, 1.3);
    boom(bar, 0.6);
    club(bar, 1.1, 0, end);
    low(bar, { drive: 3.2, g: 1.05 });
    hook(bar, "sitar", { g: 1.0, ring: 1.0, open: 9000, to: end });
    hook(bar, "kalimba", { g: 0.8, up: 12, open: 9000, to: end });
    hook(bar, "harp", { g: 0.75, up: bar === 96 ? 7 : 0, to: end, wet: 0.4 });
    pad(bar, 4, [...CHORD[turn(bar)], CHORD[turn(bar)][0] + 24], {
      open: () => 5200,
      in: 0.02,
      g: 1.1,
    });
    CHORD[turn(bar)].forEach((m, k) => {
      for (const s of [0, 3, 6, 8, 11, 14])
        if (s < end)
          pluck(s16(bar, s), "piano", m + 12, {
            g: 0.34,
            ring: 0.4,
            open: 7000,
            pan: k * 0.3 - 0.45,
          });
    });
  }
  /* 96. It rains money. */
  for (let i = 0; i < 40; i++) {
    const b = 96 + (i / 40) * 3.6 + rnd() * 0.05;
    const q = 2900 + 2600 * Math.abs(rnd());
    put(
      fx,
      b,
      0.4,
      { g: 0.075, pan: rnd() * 0.9, wet: 0.4 },
      (t) =>
        (Math.sin(TAU * q * t) + 0.7 * Math.sin(TAU * q * 1.504 * t)) *
        Math.exp(-t / 0.09),
    );
  }
  /* 98. They bow, and the house claps with what the site has to clap with. */
  for (let i = 0; i < 90; i++) {
    const u = i / 90;
    hit(96.6 + u * 4.6, cracks[i % 4], 1.2 + 0.7 * Math.abs(rnd()), {
      g: 0.13 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7,
      pan: rnd() * 0.95,
      wet: 0.35,
    });
  }
});

moved(12, () => {
  /* 91 to 105. The water comes up over the band, and the band plays on. */
  for (const bar of [92, 96, 100]) {
    club(bar, 0.95, 0, bar === 100 ? 8 : 16);
    low(bar, { drive: 2.4 });
    hook(bar, "sitar", { g: 0.9, to: bar === 100 ? 9 : 16 });
    hook(bar, "kalimba", { g: 0.7, to: bar === 100 ? 9 : 16 });
  }
  whoosh(89.6, 2.2, { peak: 0.65, lo: 120, hi: 2400, q: 0.6, g: 0.9 });
  crash(91, 0.7);
  kick(91);
  {
    const f = new Svf();
    const g = new Svf();
    put(foley, 90.6, span(14.4), { g: 0.5 }, (t) => {
      const b = 90.6 + (t * FPS) / BEAT;
      const e =
        smooth((b - 90.6) / 1.6) *
        (0.35 +
          0.65 * Math.exp(-(((b - 92) / 1.2) ** 2)) +
          0.6 * Math.exp(-(((b - 102.4) / 1) ** 2))) *
        smooth((105 - b) / 2);
      const x = rnd();
      return (
        (f.run(x, 260, 0.6).low * 2.2 +
          g.run(x, 1500 - 900 * smooth((b - 101) / 2), 0.7).band * 0.4) *
        e
      );
    });
    for (let i = 0; i < 46; i++) {
      const b = 91.5 + i * 0.27 + rnd() * 0.12;
      if (b < 104.2)
        drip(
          foley,
          b,
          0.16 + 0.1 * Math.abs(rnd()),
          260 + 420 * Math.abs(rnd()),
          rnd() * 0.8,
        );
    }
  }
});
/* 117. One drop, in an empty room. */
drip(after, 117, 0.34, 820, 0.1);

/* ---- what the acts said ---- */

for (const cut of CUTS) {
  const path = `${dir}/${cut.id}${tail}.wav`;
  if (!cut.foley || !existsSync(path)) continue;
  const d = decode(path, 2);
  const next = CUTS[CUTS.indexOf(cut) + 1];
  /* the slap itself is in the band */
  const long =
    cut.id === "slap"
      ? 7.6 - START
      : cut.beats[1] - cut.beats[0] + (next?.join?.beats ?? 0) * 0.6;
  const n = Math.min(d.length / 2, Math.round(span(long) * SR));
  const from = Math.round(sec(cut.beats[0]) * SR);
  let top = 0;
  for (let i = 0; i < n * 2; i++) top = Math.max(top, Math.abs(d[i]));
  /* every act was mixed for its own page; here they have to share one */
  const g = (cut.foley * 0.8) / Math.max(top, 0.08);
  for (let i = 0; i < n && from + i < N; i++) {
    const e = Math.min(1, i / 400, (n - i) / 6000);
    foley.l[from + i] += d[i * 2] * g * e;
    foley.r[from + i] += d[i * 2 + 1] * g * e;
  }
  console.log(
    `${cut.id}: ${long} beats of its own sound, peak ${top.toFixed(3)}`,
  );
}

/* ---- the desk ---- */

/* The kick pushes everything else out of its way. */
const duck = new Float32Array(N).fill(1);
for (const [b, g] of kicks) {
  const from = Math.round(sec(b) * SR);
  for (let i = 0; i < SR * 0.3 && from + i < N; i++) {
    const v =
      1 -
      0.62 * Math.min(1, g) * Math.exp(-i / SR / 0.085) * Math.min(1, i / 60);
    duck[from + i] = Math.min(duck[from + i], v);
  }
}

/* The hall: eight lines feeding each other. */
{
  const size = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map((n) =>
    Math.round(((n * SR) / 44100) * 1.9),
  );
  const line = size.map((n) => new Float32Array(n));
  const damp = new Float32Array(8);
  const out = new Float32Array(8);
  const hpL = new Svf();
  const hpR = new Svf();
  for (let i = 0; i < N; i++) {
    const [x, y] = [hall.l[i], hall.r[i]];
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      const v = line[k][i % size[k]];
      damp[k] += (v - damp[k]) * 0.42;
      out[k] = damp[k];
      sum += damp[k];
    }
    for (let k = 0; k < 8; k++)
      line[k][i % size[k]] =
        (out[k] - sum * 0.25) * 0.86 + (k % 2 ? y : x) * 0.35;
    hall.l[i] = hpL.run(out[0] + out[2] - out[4] + out[6], 180).high * 0.75;
    hall.r[i] = hpR.run(out[1] + out[3] - out[5] + out[7], 180).high * 0.75;
  }
}

const beatOf = (i: number): number => ((i / SR) * FPS) / BEAT + START;
/** How open the whole mix is, in hertz, along the film. */
function open(b: number): number {
  if (b < 102.8) return 20000;
  const down = smooth((b - 102.8) / 2.4);
  const deep = smooth((b - 112) / 3);
  return 20000 ** (1 - down) * 620 ** down * (1 - deep) + 150 * deep;
}
/** The fader. The last drop has to be the loudest thing in it, so the rest is
 * held a little under. */
const level = (b: number): number => {
  if (b > 112.5) return 0.62 * smooth((116.6 - b) / 4.1);
  if (b > 102.8) return 1 - 0.38 * smooth((b - 102.8) / 2.4);
  if (b > 71.9) return 1;
  return b < 9 ? 1 : b < 20 ? 0.74 : b < 56 ? 0.8 : 0.95;
};

const mix = bus();
for (let i = 0; i < N; i++) {
  const d = duck[i];
  for (const c of ["l", "r"] as const)
    mix[c][i] =
      drums[c][i] * 0.85 +
      Math.tanh(bass[c][i] * 1.1) * (0.35 + 0.65 * d) * 0.62 +
      music[c][i] * (0.25 + 0.75 * d) * 1.9 +
      fx[c][i] * 1.25 +
      hall[c][i] * (0.4 + 0.6 * d) * 1.2;
}

/* 81 to 83: into the barrier, and the record is stopped by hand. Nothing, for
   a beat, before the words come down. */
{
  const from = Math.round(sec(81.12) * SR);
  const to = Math.round(sec(82.9) * SR);
  const end = Math.round(sec(83.4) * SR);
  for (const c of ["l", "r"] as const) {
    const was = mix[c].slice(from, end);
    let x = 0;
    const f = new Svf();
    for (let i = from; i < end; i++) {
      const u = (i - from) / (to - from);
      const rate = Math.max(0, 1 - u) ** 1.3;
      const v = u < 1 ? at(was, x) : 0;
      x += rate;
      mix[c][i] = f.run(v, 200 + 14000 * rate, 0.7).low * smooth((1 - u) * 6);
    }
  }
}

const sides = [new Svf(), new Svf(), new Svf(), new Svf()];
for (let i = 0; i < N; i++) {
  const b = beatOf(i);
  const f = open(b);
  const g = level(b);
  (["l", "r"] as const).forEach((c, k) => {
    let v = mix[c][i];
    if (f < 19000) v = sides[k].run(v, f, 0.9).low;
    v = v * g + foley[c][i] * (b < 112.5 ? 0.62 : 0.62 * smooth((117 - b) / 3));
    /* under everything there is nothing: 28 hertz and down is only heat */
    v = sides[k + 2].run(v, 28, 0.7).high;
    mix[c][i] = (Math.tanh(v * 0.62) / 0.62) * 0.7 + after[c][i];
  });
}

/** A gain that never lets a peak past `top`, and looks 4 ms ahead. */
function limit(m: Bus, gain: number, top: number): void {
  const ahead = Math.round(SR * 0.004);
  const need = new Float32Array(N + ahead);
  for (let i = 0; i < N; i++) {
    const v = Math.max(Math.abs(m.l[i]), Math.abs(m.r[i])) * gain;
    /* between two samples it can be higher than either */
    const w = i
      ? Math.max(
          Math.abs(m.l[i] * 1.12 - m.l[i - 1] * 0.12),
          Math.abs(m.r[i] * 1.12 - m.r[i - 1] * 0.12),
        ) * gain
      : v;
    need[i] = Math.min(1, top / Math.max(v, w, 1e-9));
  }
  let g = 1;
  const hold: number[] = [];
  for (let i = 0; i < N; i++) {
    const n = i + ahead;
    while (hold.length && need[hold[hold.length - 1]] >= need[n]) hold.pop();
    hold.push(n);
    while (hold[0] < i) hold.shift();
    const want = n < N ? need[hold[0]] : 1;
    g = want < g ? g + (want - g) * 0.06 : g + (want - g) * 0.0004;
    const k = Math.min(g, need[i]) * gain;
    m.l[i] *= k;
    m.r[i] *= k;
  }
}
function save(name: string, m: Bus): void {
  const out = Buffer.alloc(44 + N * 8);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + N * 8, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(3, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 8, 28);
  out.writeUInt16LE(8, 32);
  out.writeUInt16LE(32, 34);
  out.write("data", 36);
  out.writeUInt32LE(N * 8, 40);
  for (let i = 0; i < N; i++) {
    out.writeFloatLE(m.l[i], 44 + i * 8);
    out.writeFloatLE(m.r[i], 48 + i * 8);
  }
  writeFileSync(`${dir}/${name}.wav`, out);
}
/** Loudness and true peak, as ffmpeg hears them. */
function hear(name: string): { lufs: number; peak: number } {
  const { stderr } = spawnSync("ffmpeg", [
    ...["-hide_banner", "-nostats", "-i", `${dir}/${name}.wav`],
    ...["-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"],
  ]);
  const s = String(stderr);
  const last = s.slice(s.lastIndexOf("Summary"));
  return {
    lufs: Number(/I:\s+(-?[\d.]+)/.exec(last)?.[1]),
    peak: Number(/Peak:\s+(-?[\d.]+)/.exec(last)?.[1]),
  };
}

const raw = { l: mix.l.slice(), r: mix.r.slice() };
let gain = 1;
let got = { lufs: 0, peak: 0 };
for (let i = 0; i < 6; i++) {
  mix.l.set(raw.l);
  mix.r.set(raw.r);
  limit(mix, gain, 0.79);
  save("music", mix);
  got = hear("music");
  console.log(
    `gain ${gain.toFixed(3)}: ${got.lufs} LUFS, true peak ${got.peak} dB`,
  );
  if (Math.abs(got.lufs + 14) < 0.15) break;
  gain *= 10 ** ((-14 - got.lufs) / 20);
}
for (const [name, m] of Object.entries({
  drums,
  bass,
  music: music,
  fx,
  foley,
  hall,
}))
  save(`stem-${name}`, m);
