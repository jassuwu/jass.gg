/**
 * THE BAND. One tune (`tune.ts`), and everybody on the bill plays it on what
 * they brought: music-to-my-ai's kalimba, piano, sitar and harp have the
 * melody; the F75 is under every note as a key going down; its snake's square
 * wave, eight at a time, is the brass; the names of the rows are glass;
 * better-splitwise's printer keeps time; the money is the subway's own bells.
 * The drummer is ass, and so is the audience: every clap in the applause is
 * one of its slaps, thirty people each with their own hands.
 *
 * It is recorded, not performed. `warm()` plays the whole thing once, faster
 * than it can be heard, and the show is that one recording started at the
 * right second. Every sound in it is a function that gives its next sample, so
 * a note costs what it costs to hear and nothing before or after. (It was two
 * thousand audio nodes first, and those cost something each for the whole half
 * minute: thirteen seconds to record, and most of half a core to play live
 * through a scene that needs the machine.) It is also the only way to know
 * that what was measured is what is played, since nobody could listen on the
 * night it was written.
 *
 * What cannot be recorded is the reader: their coins, and what the house does
 * about them. Those are made as they happen.
 */
import { context, isMuted, load, play } from "@/scripts/sound";
import { CUE } from "./cues";
import {
  ARPS,
  BRASS,
  COINS,
  GLASS,
  homeAt,
  LAST,
  NOTES,
  OFF,
  PAH,
  PENT,
  SPACE,
  STEP,
  VOICE,
} from "./tune";
import { nearest, VOICES, type VoiceName } from "./voices";

/**
 * JASS'S KNOBS. `LEVEL` is the whole show on the bus's full rung. The recording
 * peaks well short of full, so it can go up to about 1.5 as well as down.
 * `MIX` is the desk, 1 being where it was left: `tune` is the four voices,
 * `keys` the switches under them, `band` the bass, brass and off beats, `drums`
 * the drums, `cast` the cat, glass, printer, eye and coins, `house` the
 * applause, and `stage` the rope, the cloth, the sword and the pen.
 */
export const LEVEL = 1;
export const MIX = {
  tune: 1,
  keys: 1,
  band: 1,
  drums: 1,
  cast: 1,
  house: 1,
  stage: 1,
};
/** What the reader adds, against the recording. */
const HAND = { coin: 0.9, cheer: 0.8 };

export interface Band {
  /** The reader threw a coin: it leaves the hand. `pan` is -1 to 1. */
  toss(pan: number): void;
  /** It hits the boards. `n` counts them, and a run of them climbs. */
  land(pan: number, force: number, n: number): void;
  /** They clapped, or threw something. The house joins in for a moment. */
  cheer(amount: number): void;
  /** Out now, short of a click. */
  stop(): void;
}

const NAMES: VoiceName[] = ["kalimba", "piano", "sitar", "harp"];
/* How hot each recording was cut is not how loud it should be here, and a
   kalimba is over in a fifth of a second where a sitar is not. `long` is the
   shortest a note may ring; where it sits is `pan`. */
const DESK = [
  { gain: 0.8, long: 0.6, pan: -0.12, wet: 0.3 },
  { gain: 0.36, long: 0.2, pan: -0.3, wet: 0.16 },
  { gain: 0.52, long: 0.24, pan: 0.26, wet: 0.2 },
  { gain: 0.56, long: 0.9, pan: 0.34, wet: 0.32 },
] as const;

/** ass's recordings, the ones that sound like hands. */
const SLAPS = ["crack-1", "crack-2", "crack-3", "crack-4", "body-1", "body-2"];
const FILES = [
  ...NAMES.map((n) => `/sounds/curtain/${n}.mp3`),
  "/sounds/ass/pat-2.mp3",
  "/sounds/ass/heart-1.mp3",
  "/sounds/nya.mp3",
  "/vergil.m4a",
  ...SLAPS.map((n) => `/sounds/ass/${n}.mp3`),
];
const [PAT, HEART, NYA, BLADE, SLAP] = [4, 5, 6, 7, 8] as const;

interface Tape {
  show: AudioBuffer;
  house: AudioBuffer;
}
let tape: Promise<Tape | undefined> | undefined;

/** Fetch, decode and record. Never throws: no tape is a silent show. */
export async function warm(): Promise<void> {
  if (isMuted()) return;
  await (tape ??= record().catch(() => undefined));
}

/** Fifteen megabytes that a page at rest has no use for. */
export function free(): void {
  tape = undefined;
}

/* ---- what everything is made of ---- */

/* Seeded, so the recording is the same one every time. */
let seed = 0;
const dice = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return (seed >>> 0) / 4294967296;
};
const either = (spread: number): number => (dice() * 2 - 1) * spread;
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const TAU = 2 * Math.PI;

type Strip = Float32Array<ArrayBuffer>;
/** Both ears, what is sent to the walls, and where in the show it begins. */
interface Room {
  at: number;
  l: Strip;
  r: Strip;
  wet: Strip;
}
/** A place in a room: how much of a sound there goes to each strip. */
interface Seat {
  in: Room;
  l: number;
  r: number;
  wet: number;
}
/** Asked for one sample at a time, in order. */
type Sound = (i: number) => number;
/** Where a filter starts, where it ends, and how narrow it is. */
type Sweep = readonly [from: number, to: number, q: number];
const LOW = 0;
const BAND = 1;

/** Let whatever else is on the page have the thread. */
const rest = (): Promise<void> => new Promise((go) => setTimeout(go));

/** The bench: every sound in the piece is one of these, written into a room. */
function bench(rate: number) {
  const jobs: { to: Seat; at: number; long: number; f: Sound }[] = [];
  const lay = (to: Seat, at: number, long: number, f: Sound): void => {
    jobs.push({ to, at, long, f });
  };

  /** Up in a straight line, then away. */
  const swell = (rise: number, fall: number): Sound => {
    const up = Math.max(1, rise * rate);
    const k = 6 / (fall * rate);
    return (i) => (i < up ? i / up : Math.exp((up - i) * k));
  };
  /** One filter, low pass or band pass, whose pitch can move as it runs. */
  const filter = (kind: number, q: number, f: Sound) => {
    let a = 0;
    let b = 0;
    let g = 0;
    let n = 0;
    const k = 1 / q;
    return (x: number, i: number): number => {
      if (n++ % 32 === 0)
        g = Math.tan((Math.PI * Math.min(f(i), rate * 0.45)) / rate);
      const v = (a + g * (x - b)) / (1 + g * (g + k));
      const w = b + g * v;
      a = 2 * v - a;
      b = 2 * w - b;
      return kind === LOW ? w : v * k;
    };
  };
  const slide = (from: number, to: number, long: number): Sound => {
    const n = long * rate;
    return (i) => from * (to / from) ** Math.min(1, i / n);
  };

  /** A sine that starts `bend` times too high and settles as it dies. */
  const ring = (
    to: Seat,
    at: number,
    f: number,
    gain: number,
    fall: number,
    bend = 1,
  ): void => {
    const env = swell(0.0015, fall);
    const still = (TAU * f) / rate;
    const pull = bend ** (-1 / (fall * 0.4 * rate));
    let w = still * bend;
    let p = 0;
    lay(to, at, fall * 1.3, (i) => {
      p += w;
      if (w > still) w *= pull;
      return Math.sin(p) * env(i) * gain;
    });
  };
  /** Noise through one filter. */
  const breeze = (
    to: Seat,
    at: number,
    [f0, f1, q]: Sweep,
    gain: number,
    rise: number,
    fall: number,
    kind = BAND,
  ): void => {
    const env = swell(rise, fall);
    const pass = filter(kind, q, slide(f0, f1, rise + fall * 0.6));
    lay(to, at, rise + fall * 1.3, (i) => pass(either(1), i) * env(i) * gain);
  };
  /**
   * A piece of a recording: from `from`, for `long` seconds of the show, let go
   * over the last `ease` of them. `bend` starts it that many cents away.
   */
  const clip = (
    d: Float32Array | undefined,
    to: Seat,
    at: number,
    gain: number,
    speed = 1,
    from = 0,
    long = 9,
    ease = 0.03,
    bend = 0,
  ): void => {
    if (!d) return;
    let j = Math.max(0, from) * rate;
    const n = Math.min(long * rate, (d.length - 2 - j) / speed);
    const soft = ease * rate;
    const settle = 0.07 * rate;
    const up = 0.002 * rate;
    lay(to, at, n / rate, (i) => {
      const k = j | 0;
      const v = d[k]! + (d[k + 1]! - d[k]!) * (j - k);
      j += speed;
      if (i < settle) j += (speed * bend * (1 - i / settle)) / 1731;
      return v * gain * Math.min(1, i / up, ((n - i) / soft) ** 2);
    });
  };

  /**
   * Do it. A few milliseconds at a time, because some other act is still on
   * the page while this happens and its frames matter more.
   */
  const run = async (): Promise<void> => {
    let then = performance.now();
    for (const { to, at, long, f } of jobs) {
      const { l, r, wet, at: open } = to.in;
      const from = Math.round((at - open) * rate);
      const n = Math.min(Math.ceil(long * rate), l.length - from);
      for (let i = 0; i < n; i++) {
        const v = f(i);
        l[from + i]! += v * to.l;
        r[from + i]! += v * to.r;
        wet[from + i]! += v * to.wet;
      }
      if (performance.now() - then < 5) continue;
      await rest();
      then = performance.now();
    }
    jobs.length = 0;
  };
  return { lay, swell, filter, slide, ring, breeze, clip, run };
}

const room = (rate: number, at: number, end: number): Room => {
  const n = Math.ceil((end - at) * rate);
  return {
    at,
    l: new Float32Array(n),
    r: new Float32Array(n),
    wet: new Float32Array(n),
  };
};
const seatIn =
  (to: Room) =>
  (pan: number, wet = 0.2, gain = 1): Seat => {
    const p = ((pan + 1) * Math.PI) / 4;
    return {
      in: to,
      l: Math.cos(p) * gain,
      r: Math.sin(p) * gain,
      wet: wet * gain,
    };
  };

/* ---- the recording ---- */

export async function record(): Promise<Tape> {
  const files = await Promise.all(FILES.map(load));
  const rate = context()?.sampleRate ?? 48000;
  const tracks = files.map((b) => b && track(b, rate));
  const file = (i: number): Float32Array | undefined => tracks[i] ?? undefined;
  seed = 20261224;
  const { lay, swell, filter, slide, ring, breeze, clip, run } = bench(rate);

  /* Two rooms, because the first one's echo has to die with the band. */
  const before = room(rate, 0, CUE.cut);
  const after = room(rate, CUE.cut - 0.1, CUE.end);
  const seat = seatIn(before);
  const late = seatIn(after);

  /* ---- the four voices ---- */

  /* Decoders disagree about the silence an mp3 opens with, so the first note
     says where it really is. */
  const heads = NAMES.map(
    (_, i) =>
      Math.max(0, file(i)?.findIndex((v) => Math.abs(v) > 0.02) ?? 0) / rate -
      0.052,
  );
  const pluck = (
    voice: number,
    midi: number,
    at: number,
    gain: number,
    long: number,
    to: Seat,
    bend = 0,
  ): void => {
    const v = VOICES[NAMES[voice]!];
    const took = nearest(v, midi);
    const speed = 2 ** ((midi - took) / 12);
    clip(
      file(voice),
      to,
      at,
      gain,
      speed,
      0.05 + v.samples.indexOf(took) * v.slot + heads[voice]!,
      Math.min(long + 0.18, (v.slot - 0.055) / speed),
      0.18,
      bend,
    );
  };
  /** The left foot: a string, and the weight under it. */
  const bass = (at: number, midi: number, force: number, held: number) => {
    const to = seat(0, 0.06, MIX.band);
    pluck(VOICE.piano, midi + 12, at, 0.2 * force, held, to);
    const w = (TAU * hz(midi)) / rate;
    const end = held * rate;
    lay(to, at, held + 0.32, (i) => {
      const g =
        Math.min(1, i / (0.008 * rate)) *
        (0.5 + 0.5 * Math.exp(-i / (0.12 * rate))) *
        (i < end ? 1 : Math.exp((end - i) / (0.04 * rate)));
      const p = w * i;
      const v = 0.2 * Math.sin(p) + 0.1 * Math.sin(2 * p);
      return g * force * (v + 0.04 * Math.sin(3 * p));
    });
  };

  await rest();
  const small = Array.from({ length: 6 }, (_, i) => key(rate, 1, i));
  const wide = [key(rate, 6, 0), key(rate, 6, 1)];
  await rest();
  let last = -1;
  NOTES.forEach((n, i) => {
    const low = n.key === SPACE;
    const roll = n.midi === undefined;
    const d = DESK[n.voice];
    if (n.midi !== undefined && low)
      bass(n.at, n.midi, n.force, n.at === 24 ? 1.1 : 0.32);
    else if (n.midi !== undefined)
      pluck(
        n.voice,
        n.midi,
        n.at,
        d.gain * (0.25 + 0.75 * n.force),
        Math.max(d.long, n.dur),
        seat(d.pan, d.wet, MIX.tune),
        /* The sitar leans into its notes. It is what a sitar is for. */
        n.voice === VOICE.sitar ? -90 : 0,
      );
    /* Four voices on one note is one press, as far as the ear goes. */
    if (n.at === last && !low) return;
    last = n.at;
    clip(
      low ? wide[i % 2] : small[(i * 5 + (i >> 3)) % 6],
      seat(((n.key % 14) / 14 - 0.5) * 0.7, 0.08, MIX.keys),
      n.at,
      (low ? 0.2 : roll ? 0.34 : 0.13) * (0.3 + 0.7 * n.force),
      (roll ? 0.72 : 1) + either(0.03),
    );
  });

  /* ---- the off beats, the brass, and what runs under the end ---- */

  const left = seat(-0.42, 0.18, MIX.band);
  const right = seat(0.42, 0.24, MIX.band);
  for (const [bar, force, chords] of PAH)
    chords.forEach((chord, i) => {
      const at = bar + OFF[i]! * STEP;
      for (const m of chord) {
        pluck(VOICE.piano, m, at, 0.075 * force, 0.1, left);
        pluck(VOICE.harp, m + 12, at, 0.075 * force, 0.2, right);
      }
    });
  ARPS.forEach((m, i) =>
    pluck(
      i % 2 ? VOICE.harp : VOICE.kalimba,
      m,
      22 + i * STEP,
      0.16,
      0.4,
      right,
    ),
  );

  /* The board's snake speaks in a quarter-width square wave. One is a game;
     eight of them a hair apart, each scooping up to its note, are a section. */
  const wave = new Float32Array(2048);
  for (let n = 1; n < 26; n++) {
    const k = (2 / (n * Math.PI)) * Math.sin((n * Math.PI) / 4);
    for (let i = 0; i < 2048; i++)
      wave[i]! += k * Math.sin((n * TAU * i) / 2048);
  }
  for (const [at, held, chord] of BRASS)
    chord.forEach((m, i) => {
      /* The last one is held on to, and grows, and is never let go of. */
      const grows = held > 1;
      const peak = i ? 0.06 : 0.2;
      const lip = filter(LOW, 0.9, (j) => {
        const t = j / rate;
        if (t < 0.05) return 500 * 7.2 ** (t / 0.05);
        return grows ? 3600 : 1900 + 1700 * Math.exp((0.05 - t) / 0.12);
      });
      const turn = (hz(m) * 2048) / rate;
      let p = 700 * i;
      let q = 1000 + 430 * i;
      lay(
        seat([0.05, -0.5, 0.5, -0.2][i % 4]!, 0.24, i ? MIX.band : MIX.tune),
        at,
        held + 0.2,
        (j) => {
          const t = j / rate;
          const lean = turn * (1 - 0.045 * Math.max(0, 1 - t / 0.05));
          p += lean * 1.0035;
          q += lean * 0.9965;
          let g =
            t < 0.022 ? t / 0.022 : 0.7 + 0.3 * Math.exp((0.022 - t) / 0.09);
          if (grows) g *= 1 + Math.max(0, t - 0.3) * (i ? 0.6 : 2);
          if (t > held - 0.03) g *= Math.exp((held - 0.03 - t) / 0.025);
          return lip(wave[p & 2047]! + wave[q & 2047]!, j) * g * peak;
        },
      );
    });

  /* ---- the drummer ---- */

  const kit = seat(0, 0.12, MIX.drums);
  const side = seat(0.18, 0.22, MIX.drums);
  const kick = (at: number, k = 1): void => {
    ring(kit, at, 47, 0.5 * k, 0.26, 3.2);
    clip(file(PAT), kit, at, 0.2 * k, 0.9);
  };
  const slap = (at: number, k = 1): void => {
    clip(file(SLAP), side, at, 0.5 * k, 0.92 + either(0.04));
    clip(file(SLAP + 4 + (dice() > 0.5 ? 1 : 0)), side, at, 0.45 * k, 0.8);
    breeze(side, at, [2100, 1500, 0.6], 0.24 * k, 0.001, 0.13);
  };
  const splash = (at: number, k = 1): void => {
    breeze(side, at, [7600, 5200, 0.5], 0.24 * k, 0.002, 1.5);
    breeze(left, at, [3900, 3100, 0.9], 0.1 * k, 0.002, 0.8);
  };
  /** The printer, a sixteenth at a time: a motor's worth of teeth. */
  const tray = seat(-0.55, 0.05, MIX.cast);
  const print = (at: number, long: number, k: number, midi: number): void => {
    const box = filter(BAND, 1.4, () => 1250);
    const lid = filter(BAND, 1, () => 2600);
    const w = hz(midi) / rate;
    lay(tray, at, long, (i) => {
      const saw = 1 - 2 * ((w * i) % 1);
      const v = box(saw + ((w * i) % 2 < 1 ? 1 : -1), i);
      const g = Math.min(1, i / 190, (long * rate - i) / 570);
      return (v + 1.8 * lid(v, i)) * g * 0.12 * k;
    });
    breeze(tray, at, [4200, 4200, 0.8], 0.14 * k, 0.003, long * 1.4);
  };

  for (const at of [8, 9, 10, 11]) kick(at, 0.4);
  for (const at of [10.5, 11.5]) slap(at, 0.22);
  for (const at of [14, 15, 15.75, 16, 17, 17.75]) kick(at);
  for (const at of [14.5, 15.5, 16.5, 17.5]) slap(at);
  for (const at of [18, 18.25]) slap(at, 0.8);
  for (const at of [18.5, 21.5, 22, 22.5, 23, 23.5, 24]) kick(at, 1.1);
  for (const at of [21.25, 21.375, 22.25, 22.75, 23.25, 23.625, 23.75, 23.875])
    slap(at, 0.55);
  for (const [at, k] of [
    [14, 1],
    [16, 0.6],
    [18.5, 1],
    [21.5, 1.1],
    [24, 0.9],
  ] as const)
    splash(at, k);
  /* Into the quilt, and into the sword: the same roll, on somebody. */
  for (const [from, n, top] of [
    [13.5, 8, 0.6],
    [24.125, 14, 0.75],
  ] as const)
    for (let i = 0; i < n; i++)
      slap(from + (i * STEP) / 2, top * (0.15 + 0.85 * (i / n) ** 1.6));

  /* ---- the cast ---- */

  /* The cat's one word falls from mi to do if it is played a semitone up. */
  clip(
    file(NYA),
    seat(-0.2, 0.2, MIX.cast),
    CUE.sit - 0.025,
    0.42,
    1.06,
    0,
    9,
    0.06,
  );

  GLASS.forEach((m, i) => {
    const at = CUE.names + i * STEP * 2;
    const to = seat([-0.6, 0.45, -0.2, 0.7, 0.1][i % 5]!, 0.34, MIX.cast);
    const f = hz(m);
    ring(to, at, f, 0.075, 0.5);
    ring(to, at, f * 2.32, 0.03, 0.22);
    ring(to, at, f * 4.25, 0.012, 0.09);
    breeze(to, at, [900, 900, 0.7], 0.09, 0.001, 0.035);
  });

  /* The printer has the bass line for a bar, then it is the hi-hat. */
  [38, 38, 0, 38, 38, 38, 0, 38, 43, 0, 43, 43, 36, 36, 0, 36].forEach(
    (m, i) =>
      m && print(CUE.paper + i * STEP, 0.09, i % 4 ? 0.55 : 0.9, m + 12),
  );
  for (let i = 0; i < 32; i++)
    print(CUE.quilt + i * STEP, 0.05, i % 4 === 2 ? 0.4 : 0.22, 62);

  /* The eye. It is there before you notice it: two seconds of something large
     breathing in, on the chord that has to become the way up. */
  const red = seat(0, 0.2, MIX.cast);
  const open = CUE.eye - 0.1;
  const shut = CUE.quilt - open;
  for (const [m, k] of [
    [34, 0.5],
    [46, 0.3],
    [53, 0.16],
    [62, 0.12],
  ] as const)
    for (const off of [0.996, 1.004]) {
      const lid = filter(LOW, 2, (i) => {
        const t = i / rate;
        return t < 1.3
          ? 90 * 4.7 ** (t / 1.3)
          : 420 * 3.6 ** ((t - 1.3) / (shut - 1.3));
      });
      const w = (hz(m) * off * 2) / rate;
      let p = 0;
      lay(red, open, shut, (i) => {
        const t = i / rate;
        /* All four slide down a semitone together, into the way out. */
        p += w * 2 ** (-Math.min(1, Math.max(0, (t - 1.5) * 10)) / 12);
        if (p > 1) p -= 2;
        const g = Math.min((0.15 * t) / 1.2, 0.15 + 0.06 * (t - 1.2));
        return lid(p, i) * k * g * Math.min(1, (shut - t) / 0.12);
      });
    }
  const lash = seat(0, 0.3, MIX.cast);
  breeze(lash, CUE.eye, [260, 720, 1.2], 0.16, 1.3, 0.6);
  clip(file(HEART), lash, CUE.eye + 0.25, 0.3, 0.8);
  clip(file(HEART), lash, CUE.eye + 1, 0.42, 0.85);

  COINS.forEach((n, i) => {
    const to = seat([-0.7, 0.3, 0.75, -0.3, 0.05][i % 5]!, 0.3, MIX.cast);
    const f = hz(LAST - 12 + PENT[n % 5]! + 12 * Math.floor(n / 5));
    const k = 0.6 + 0.4 * dice();
    for (const [ratio, gain, fall] of COIN)
      ring(to, CUE.coins + i * STEP, f * ratio, gain * k, fall);
  });

  /* ---- the stage ---- */

  const boards = seat(0, 0.16, MIX.stage);
  /* The page draws itself in and the lights go. */
  breeze(boards, 0, [1500, 420, 0.7], 0.07, 0.5, 1.8);
  /* Somebody in the pit is flat, and then is not. */
  for (const [at, voice, midi, gain] of [
    [0.55, VOICE.piano, 60, 0.1],
    [1.05, VOICE.sitar, 66.62, 0.1],
    [1.55, VOICE.sitar, 66.88, 0.085],
    [1.95, VOICE.sitar, 67, 0.075],
    [2.3, VOICE.harp, 72, 0.09],
  ] as const)
    pluck(voice, midi, at, gain, 0.7, seat(DESK[voice].pan, 0.5, MIX.stage));

  /* Rope over a pulley, and the weight of the cloth going up past you. */
  const weight = swell(0.5, 1.7);
  const cloth = filter(BAND, 0.8, slide(240, 1500, 1.6));
  lay(boards, CUE.rise, 2.4, (i) => {
    const t = i / rate;
    const flap = 1 + 0.35 * Math.sin(TAU * t * (5 + 2 * t));
    return cloth(either(1), i) * weight(i) * flap * 0.17;
  });
  const wood = seat(0.62, 0.2, MIX.stage);
  for (let at: number = CUE.rise, i = 0; at < CUE.up - 0.1; i++) {
    ring(wood, at, 430 + (i % 2) * 70, 0.045, 0.05, 1.3);
    breeze(wood, at, [1900, 1700, 2], 0.05, 0.001, 0.03);
    at += 0.075 + 0.05 * ((at - CUE.rise) / 1.7) ** 2;
  }

  /* The sword. One stroke of vergil's recording, laid so the edge arrives on
     the beat. */
  const steel = late(0, 0, MIX.stage);
  clip(file(BLADE), steel, CUE.cut - 0.045, 1.2, 1, 0.245, 0.17);
  /* Tsuba on scabbard, from the same act: it touches, a fortieth of a second
     later it seats, and it is the smallest sound in the piece. */
  for (const [wait, f, gain, fall] of [
    [0, 4180, 0.05, 0.014],
    [0, 6930, 0.03, 0.01],
    [0.024, 2217, 0.1, 0.1],
    [0.024, 3571, 0.08, 0.075],
    [0.024, 5342, 0.06, 0.055],
    [0.024, 7418, 0.035, 0.035],
    [0.024, 196, 0.24, 0.045],
    [0.024, 431, 0.13, 0.028],
  ] as const)
    ring(steel, CUE.sheath + wait, f, gain, fall);
  breeze(steel, CUE.sheath + 0.024, [3100, 3100, 0.8], 0.24, 0.001, 0.012);

  /* The rope lets go, the cloth comes down, and what lives in it gets out. */
  const down = late(0, 0.3, MIX.stage);
  breeze(down, CUE.drop, [500, 1700, 0.7], 0.16, 0.52, 0.12);
  for (let i = 0; i < 7; i++)
    ring(down, CUE.drop + 0.62 * (i / 7) ** 0.6, 520 - i * 24, 0.05, 0.04, 1.4);
  ring(down, CUE.thud, 39, 0.75, 0.6, 2.1);
  ring(down, CUE.thud, 81, 0.24, 0.3, 1.6);
  breeze(down, CUE.thud, [420, 130, 0.5], 0.7, 0.004, 0.34, LOW);
  breeze(down, CUE.thud + 0.02, [2600, 900, 0.4], 0.05, 0.09, 1.3);
  /* A breath. */
  breeze(down, CUE.find + 0.05, [820, 1500, 1.4], 0.045, 0.3, 0.16);

  /* The nib, with ink-scratch.ts's strokes and turns, slowed to the hand in
     the picture. */
  const slow = (CUE.signed - CUE.sign) / 0.625;
  const nib = late(0.05, 0.05, MIX.stage);
  for (const [from, to] of [
    [0, 0.128],
    [0.13, 0.273],
    [0.26, 0.405],
    [0.405, 0.55],
  ] as const) {
    const f = 2300 + dice() * 900;
    const t = CUE.sign + from * slow;
    const long = (to - from) * slow;
    breeze(nib, t, [f, f * 0.8, 1.6], 0.12, 0.014, long * 1.1);
    breeze(nib, t + long * 0.45, [f * 0.9, f, 1.6], 0.1, 0.05, long * 0.6);
    breeze(nib, t, [620, 560, 0.9], 0.05, 0.02, long);
  }
  for (const t of [0, 0.09, 0.13, 0.2, 0.26, 0.32, 0.37, 0.405, 0.465, 0.515])
    breeze(nib, CUE.sign + t * slow, [3800, 3600, 3], 0.09, 0.004, 0.04);
  /* And the dot. */
  breeze(nib, CUE.sign + 0.55 * slow, [1200, 1100, 1.1], 0.2, 0.014, 0.09);

  /* And there it is. */
  const pit = late(-0.05, 0.5, MIX.tune);
  pluck(VOICE.kalimba, LAST, CUE.house, 0.26, 0.7, pit);
  pluck(VOICE.harp, LAST - 12, CUE.house, 0.13, 1.3, pit);

  /* ---- the audience ---- */

  /*
   * Thirty people. Not a texture: each has a seat, a pair of hands of a
   * certain size and a speed they clap at, and the swell is more of them
   * joining in. The first to start is close by and all alone for a moment,
   * which is how you find out what they are clapping with. They have a strip
   * of their own because the reader can set them off again.
   */
  const stalls = room(rate, CUE.bow, CUE.cut);
  const row = seatIn(stalls);
  const people = 30;
  for (let who = 0; who < people; who++) {
    const near = who < 3 ? 1 - who * 0.2 : 0.2 + 0.35 * dice();
    const to = row(who ? either(0.9) : -0.25, 0.2, near);
    const hands = 0.8 + dice() * 0.75;
    const pace = 0.2 + dice() * 0.1;
    let t = who ? dice() * pace : 0.06;
    for (; t < CUE.cut - CUE.bow; t += pace * (1 + either(0.07)))
      if (keen(t) > (who + 0.5) / people)
        clip(
          file(SLAP + (who % SLAPS.length)),
          to,
          CUE.bow + t,
          0.3 * (0.75 + dice() * 0.5),
          hands * (1 + either(0.05)),
        );
  }

  await run();

  /* ---- the walls, and the last pair of hands on the faders ---- */

  const c = new OfflineAudioContext(2, Math.ceil(CUE.end * rate), rate);
  const strip = (...sides: Strip[]): AudioBuffer => {
    const b = c.createBuffer(sides.length, sides[0]!.length, rate);
    sides.forEach((s, i) => b.copyToChannel(s, i));
    return b;
  };
  /* The tutti is four voices, a section and a drummer, and one peak in it
     should not decide how loud the other thirty seconds are. */
  const glue = c.createDynamicsCompressor();
  glue.threshold.value = -12;
  glue.knee.value = 6;
  glue.ratio.value = 5;
  glue.attack.value = 0.003;
  glue.release.value = 0.16;
  const trim = c.createGain();
  trim.gain.value = 0.47;
  glue.connect(trim).connect(c.destination);

  const walls = theatre(c);
  await rest();
  const hang = (to: Room, gain = 1): GainNode => {
    const door = c.createGain();
    door.gain.value = gain;
    const verb = c.createConvolver();
    verb.buffer = walls;
    verb.connect(door).connect(glue);
    for (const [s, into] of [
      [strip(to.l, to.r), door],
      [strip(to.wet), verb],
    ] as const) {
      const play = c.createBufferSource();
      play.buffer = s;
      play.connect(into);
      play.start(to.at);
    }
    return door;
  };
  hang(after);
  for (const [to, gain] of [
    [before, 1],
    [stalls, 2.5 * MIX.house],
  ] as const) {
    /* The sword shuts the door on the band, echo and all. Four milliseconds:
       shorter clicks, longer is a fade. */
    const door = hang(to, gain).gain;
    door.setValueAtTime(gain, CUE.cut - 0.004);
    door.linearRampToValueAtTime(0, CUE.cut);
  }
  return { show: await c.startRendering(), house: strip(stalls.l, stalls.r) };
}

/** A recording at our rate. The bus decodes at 48 kHz until it is awake and at
 * the speakers' own rate after, so one visit can hold both. */
function track(b: AudioBuffer, rate: number): Float32Array {
  const d = b.getChannelData(0);
  const step = b.sampleRate / rate;
  if (step === 1) return d;
  return Float32Array.from(
    { length: Math.floor(d.length / step) - 1 },
    (_, i) => {
      const k = Math.floor(i * step);
      return d[k]! + (d[k + 1]! - d[k]!) * (i * step - k);
    },
  );
}

/** How many of the house are clapping, 0 to 1, by seconds after the first bow. */
const KEEN = [
  [0, 0.04],
  [0.35, 0.2],
  [1, 0.8],
  [1.5, 0.7],
  [2.3, 0.26],
  [2.9, 0.3],
  [3.5, 0.95],
  [4.6, 0.8],
  [6.5, 1],
] as const;
function keen(t: number): number {
  const i = KEEN.findIndex(([at]) => at > t);
  if (i < 1) return 0;
  const [a, from] = KEEN[i - 1]!;
  const [b, to] = KEEN[i]!;
  return from + ((to - from) * (t - a)) / (b - a);
}

/** A small house with cloth in it: near walls, then a tail that loses its top. */
function theatre(c: BaseAudioContext): AudioBuffer {
  const rate = c.sampleRate;
  const buf = c.createBuffer(2, rate * 1.5, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = Math.floor(rate * 0.018); i < d.length; i++) {
      const t = i / rate;
      low += (either(1) - low) * (0.12 + 0.6 * Math.exp(-t / 0.18));
      d[i] = low * Math.exp(-t / 0.24) * (1 - t / 1.5);
    }
    [11, 17, 23, 31, 41].forEach((ms, k) => {
      d[Math.floor((rate * (ms + ch * 1.7)) / 1000)]! += 0.6 * 0.75 ** k;
    });
  }
  return buf;
}

/** One key bottoming out: board/foley.ts's switch, a tap ringing the case. */
function key(rate: number, size: number, take: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 0.13));
  const n = out.length;
  const pitch = (1 + take * 0.012) / size ** 0.42;
  const modes = [
    [172, 0.95, 24],
    [391, 0.62, 17],
    [742, 0.34, 10],
    [1480, 0.26, 5.5],
    [2630, 0.2, 3.4],
    [4350, 0.1, 2.1],
  ].map(([f, a, d]) => ({
    w: (TAU * f! * pitch * (0.955 + dice() * 0.09)) / rate,
    a: a! * (0.8 + dice() * 0.4),
    d: (d! * size ** 0.35 * rate) / 1000,
  }));
  let low = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const m of modes) v += m.a * Math.sin(m.w * i) * Math.exp(-i / m.d);
    low += (either(1) - low) * 0.42;
    v += low * 1.5 * Math.exp(-i / (rate * 0.0034));
    v *= Math.min(1, i / 14, (n - i) / 300);
    out[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  return out.map((v) => v / peak);
}

/** The subway's coin, bell for bell: [times the note, how loud, how long]. */
const COIN = [
  [1, 0.085, 0.24],
  [2.01, 0.034, 0.14],
  [3.98, 0.008, 0.06],
] as const;

/* ---- the performance ---- */

/**
 * Take the bus and start the recording `from` seconds into the show. Undefined
 * when nothing may sound. If the recording is not ready, or the browser is
 * still waking the speakers, it joins in when it can, at the place it would
 * have been.
 */
export function strikeUp(from: number): Band | undefined {
  let c: AudioContext | undefined;
  let out: GainNode | undefined;
  /* It was recorded in its own room, and the bus's would still be ringing
     after the sword. */
  play({
    tier: "full",
    level: LEVEL,
    room: 0,
    synth: (ctx, g) => {
      c = ctx;
      out = g;
    },
  });
  if (!c || !out) return;
  const ctx = c;
  const all = ctx.createGain();
  const hand = ctx.createGain();
  hand.connect(all).connect(out);

  const born = performance.now();
  const s = ctx.createBufferSource();
  let live = true;
  let house: AudioBuffer | undefined;
  /** The show's clock, in the bus's: when second 0 was. */
  let zero = ctx.currentTime - from;
  void warm();
  void Promise.all([tape, ctx.resume()]).then(([t]) => {
    if (!live || !t) return;
    /* What leaves now is heard a moment from now, so start that far in, and
       six milliseconds more: a compressor looks ahead, so the tape runs late. */
    const late =
      0.006 + Math.min(0.2, ctx.outputLatency || ctx.baseLatency || 0);
    const at = from + (performance.now() - born) / 1000 + late;
    if (at >= t.show.duration) return;
    const now = ctx.currentTime + 0.005;
    zero = now - at;
    house = t.house;
    s.buffer = t.show;
    s.connect(all);
    s.onended = () => all.disconnect();
    s.start(now, at);
    /* The reader's noise stops at the sword too. */
    if (at < CUE.cut) {
      hand.gain.setValueAtTime(1, zero + CUE.cut - 0.004);
      hand.gain.linearRampToValueAtTime(0, zero + CUE.cut);
      hand.gain.setValueAtTime(1, zero + CUE.sheath);
    }
  });

  const quiet = (): boolean => {
    const t = ctx.currentTime - zero;
    return !live || (t > CUE.cut - 0.05 && t < CUE.sheath);
  };
  const drop = (pan: number, at: number, f: number, gain: number): void => {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    p.connect(hand);
    for (const [ratio, k, fall] of COIN) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(k * gain, at + 0.002);
      g.gain.setTargetAtTime(0, at + 0.002, fall / 6);
      o.connect(g).connect(p);
      o.start(at);
      o.stop(at + fall * 1.4);
    }
  };
  let next = 0;
  return {
    toss: (pan) => {
      if (quiet()) return;
      const t = ctx.currentTime;
      drop(pan, t, hz(homeAt(t - zero) + 31), HAND.coin * 0.5);
    },
    land: (pan, force, n) => {
      const now = ctx.currentTime;
      /* A handful lands at once and is heard as a handful, one after another,
         up to where it would be late. */
      const t = Math.max(now, next);
      if (quiet() || t > now + 0.12) return;
      next = t + 0.028;
      /* Up three octaves, then round the top one for as long as they throw. */
      const i = n < 14 ? n : 9 + ((n - 14) % 5);
      const f = hz(homeAt(t - zero) + PENT[i % 5]! + 12 * Math.floor(i / 5));
      drop(pan, t, f, HAND.coin * (0.5 + 1.1 * force));
    },
    cheer: (amount) => {
      if (quiet() || !house) return;
      const t = ctx.currentTime;
      const long = 0.8 + 1.1 * Math.min(1, amount);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(
        HAND.cheer * (0.4 + 0.6 * amount),
        t + 0.1,
      );
      g.gain.setTargetAtTime(0, t + long * 0.4, long * 0.14);
      const crowd = ctx.createBufferSource();
      crowd.buffer = house;
      crowd.connect(g).connect(hand);
      /* The full house, from any moment of its last three seconds. */
      crowd.start(t, 3.4 + Math.random() * (3 - long), long);
    },
    stop: () => {
      if (!live) return;
      live = false;
      const t = ctx.currentTime;
      all.gain.setTargetAtTime(0, t, 0.012);
      if (s.buffer) s.stop(t + 0.1);
      else all.disconnect();
    },
  };
}
