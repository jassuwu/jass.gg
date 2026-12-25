/** The players. Drums and strings are samples rendered at load, breath and reeds are built note by note. */
import { loudness, peakOf, REFERENCE } from "../loudness.ts";
import { blow, type Blow } from "../synth/flute.ts";
import { koto, midiHz, shamisen } from "../synth/strings.ts";

export type Drum =
  "odaiko" | "nagado" | "ka" | "shime" | "kane" | "chiki" | "hyoshigi" | "moku";
export type Strings = "shamisen" | "biwa" | "koto";
export interface Hit {
  buffer: AudioBuffer;
  gain: number;
}
export type Instruments = Record<Drum, { soft: Hit[]; hard: Hit[] }>;

/** Seating plan: level, pan, how much hall. */
const SEATS: Record<
  Drum | Strings | "shaku" | "sho",
  readonly [level: number, pan: number, hall: number]
> = {
  odaiko: [1, 0, 0.3],
  nagado: [1.15, -0.25, 0.22],
  ka: [1.4, -0.4, 0.2],
  shime: [0.95, 0.4, 0.16],
  kane: [0.85, 0.55, 0.3],
  chiki: [0.75, 0.55, 0.2],
  hyoshigi: [1.2, 0.1, 0.5],
  moku: [1.5, -0.5, 0.2],
  shamisen: [1.25, 0.2, 0.16],
  biwa: [1.25, -0.12, 0.2],
  koto: [1.9, -0.35, 0.4],
  shaku: [0.34, 0.12, 0.6],
  sho: [0.12, 0, 0.7],
};

const strings = new Map<string, Hit>();
/** Level a sample so that seats alone decide the balance. */
export const level = (b: AudioBuffer): Hit => ({
  buffer: b,
  gain: Math.min(Math.pow(10, (REFERENCE - loudness(b)) / 20), 1.4 / peakOf(b)),
});
/** Karplus-Strong takes a couple of ms a note, so strings are made the first time they are asked for. */
function string(kind: Strings, midi: number): Hit {
  const key = kind + midi;
  let b = strings.get(key);
  if (!b)
    strings.set(
      key,
      (b = level(kind === "koto" ? koto(midi) : shamisen(midi))),
    );
  return b;
}

export interface Drone {
  notes: readonly number[];
  g: number;
  cutoff: number;
}

export interface Band {
  hit(i: Drum, at: number, v: number): void;
  pluck(
    i: Strings,
    at: number,
    midi: number,
    v: number,
    o?: { hold?: number; bend?: number; slide?: number },
  ): void;
  blow(o: Blow): void;
  sho(at: number, dur: number, notes: readonly number[], g: number): void;
  /** Returns the way to let go of it. */
  drone(at: number, o: Drone): (at: number, release: number) => void;
}

export function createBand(
  ctx: BaseAudioContext,
  inst: Instruments,
  out: AudioNode,
  hall: AudioNode,
): Band {
  const seats = new Map<string, GainNode>();
  const seat = (name: keyof typeof SEATS) => {
    let s = seats.get(name);
    if (!s) {
      const [level, pan, wet] = SEATS[name];
      s = ctx.createGain();
      s.gain.value = level;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      s.connect(p).connect(out);
      const send = ctx.createGain();
      send.gain.value = wet;
      p.connect(send).connect(hall);
      seats.set(name, s);
    }
    return s;
  };
  let turn = 0;
  // A string struck again stops what it was singing.
  const ringing = new Map<string, { g: GainNode; end: number }>();

  return {
    hit(i, at, v) {
      const set = v > 0.62 ? inst[i].hard : inst[i].soft;
      const h = set[turn++ % set.length];
      const s = ctx.createBufferSource();
      s.buffer = h.buffer;
      s.playbackRate.value = 1 + ((turn * 0.618) % 1) * 0.016 - 0.008;
      const g = ctx.createGain();
      g.gain.value = h.gain * v * v;
      s.connect(g).connect(seat(i));
      s.start(at);
    },
    pluck(i, at, midi, v, o = {}) {
      const s = ctx.createBufferSource();
      const { buffer, gain } = string(i, midi);
      s.buffer = buffer;
      const r = s.playbackRate;
      r.setValueAtTime(o.slide ? Math.pow(2, o.slide / 12) : 1, at);
      if (o.slide) r.setTargetAtTime(1, at + 0.03, 0.025);
      if (o.bend) {
        // Oshi: lean on the string behind the bridge, then ease off.
        r.setTargetAtTime(Math.pow(2, o.bend / 12), at + 0.14, 0.05);
        r.setTargetAtTime(1, at + 0.42, 0.09);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(v * v * gain, at);
      const key = i === "koto" ? i + midi : i;
      const prev = ringing.get(key);
      if (prev && prev.end > at) prev.g.gain.setTargetAtTime(0, at, 0.008);
      if (o.hold) g.gain.setTargetAtTime(0, at + o.hold, 0.03);
      ringing.set(key, { g, end: at + buffer.duration });
      s.connect(g).connect(seat(i));
      s.start(at);
      if (o.hold) s.stop(at + o.hold + 0.3);
    },
    blow: (o) => blow(ctx, seat("shaku"), o),
    sho(at, dur, notes, g) {
      // Seventeen reeds breathing in, and out.
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(g, at + dur * 0.45);
      env.gain.linearRampToValueAtTime(g * 0.8, at + dur * 0.7);
      env.gain.linearRampToValueAtTime(0, at + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1400, at);
      lp.frequency.linearRampToValueAtTime(3800, at + dur * 0.5);
      lp.frequency.linearRampToValueAtTime(1600, at + dur);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 500;
      lp.connect(hp).connect(env).connect(seat("sho"));
      notes.forEach((n, i) => {
        for (const c of [-3, 3]) {
          const osc = ctx.createOscillator();
          osc.type = "sawtooth";
          osc.frequency.value = midiHz(n);
          osc.detune.value = c + (i % 3);
          const a = ctx.createGain();
          a.gain.value = 0.5 / notes.length;
          osc.connect(a).connect(lp);
          osc.start(at + i * 0.05);
          osc.stop(at + dur + 0.05);
        }
      });
    },
    drone(at, o) {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.setTargetAtTime(o.g, at, 0.7);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = o.cutoff;
      lp.Q.value = 1.2;
      // Monks in the next building: a low open vowel.
      const vowel = ctx.createBiquadFilter();
      vowel.type = "peaking";
      vowel.frequency.value = 430;
      vowel.Q.value = 2.2;
      vowel.gain.value = 9;
      lp.connect(vowel).connect(env).connect(out);
      const send = ctx.createGain();
      send.gain.value = 0.35;
      env.connect(send).connect(hall);
      const all: OscillatorNode[] = [];
      const start = (
        type: OscillatorType,
        f: number,
        to: AudioNode | AudioParam,
        g: number,
      ) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = f;
        const a = ctx.createGain();
        a.gain.value = g;
        osc.connect(a);
        if (to instanceof AudioParam) a.connect(to);
        else a.connect(to);
        osc.start(at);
        all.push(osc);
      };
      for (const n of o.notes) {
        start("sawtooth", midiHz(n) * 0.9985, lp, 0.3 / o.notes.length);
        start("sawtooth", midiHz(n) * 1.0015, lp, 0.3 / o.notes.length);
        start("sine", midiHz(n), env, 0.35 / o.notes.length);
      }
      start("sine", 0.13, lp.frequency, o.cutoff * 0.3);
      start("sine", 0.31, env.gain, o.g * 0.12);
      return (t, release) => {
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0, t, release / 4);
        for (const osc of all) osc.stop(t + release * 2);
      };
    },
  };
}
