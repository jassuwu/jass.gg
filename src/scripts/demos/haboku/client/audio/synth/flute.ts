/** Shakuhachi: a pipe that is mostly breath. Built live, because every phrase bends differently. */
import { noiseBuffer } from "./kit.ts";
import { midiHz } from "./strings.ts";

export interface Blow {
  at: number;
  /** One breath: slurred notes. t and d in seconds from `at`. */
  notes: readonly { t: number; d: number; p: number; v?: number }[];
  g?: number;
  /** 0 pure tone .. 1 all wind (muraiki). */
  breath?: number;
  /** Semitones it starts below the note, and how far it sags at the end. */
  scoop?: number;
  fall?: number;
}

export function blow(ctx: BaseAudioContext, out: AudioNode, o: Blow) {
  const first = o.notes[0];
  const last = o.notes[o.notes.length - 1];
  const at = o.at;
  const end = at + last.t + last.d;
  const breath = o.breath ?? 0.35;
  const scoop = o.scoop ?? 1;
  const g = o.g ?? 1;

  // One pitch signal in Hz drives every oscillator and filter.
  const pitch = ctx.createConstantSource();
  pitch.offset.setValueAtTime(midiHz(first.p - scoop), at);
  pitch.offset.setTargetAtTime(midiHz(first.p), at + 0.02, 0.06);
  for (let i = 1; i < o.notes.length; i++)
    pitch.offset.setTargetAtTime(
      midiHz(o.notes[i].p),
      at + o.notes[i].t,
      0.022,
    );
  if (o.fall)
    pitch.offset.setTargetAtTime(
      midiHz(last.p - o.fall),
      end - Math.min(0.35, last.d * 0.3),
      0.14,
    );

  // Yuri: vibrato by moving the head. Arrives late, and widens.
  const lfo = ctx.createOscillator();
  lfo.frequency.setValueAtTime(4.2, at);
  lfo.frequency.linearRampToValueAtTime(5.4, end);
  const vib = ctx.createGain();
  vib.gain.setValueAtTime(0, at);
  for (const n of o.notes) {
    if (n.d < 0.5) continue;
    const f = midiHz(n.p);
    vib.gain.setValueAtTime(0, at + n.t + 0.25);
    vib.gain.linearRampToValueAtTime(f * 0.014, at + n.t + n.d * 0.9);
  }
  lfo.connect(vib);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  for (const n of o.notes) {
    const v = (n.v ?? 0.8) * g;
    env.gain.setTargetAtTime(v, at + n.t, n === first ? 0.045 : 0.03);
    env.gain.setTargetAtTime(
      v * 0.72,
      at + n.t + Math.min(0.35, n.d * 0.4),
      0.25,
    );
  }
  env.gain.setTargetAtTime(0, end - 0.05, 0.07);
  env.connect(out);
  const shake = ctx.createGain();
  shake.gain.value = 0;
  lfo.connect(shake);
  shake.gain.setTargetAtTime(0.1 * g, at + 0.5, 0.4);
  shake.connect(env.gain);

  const stop = end + 0.6;
  const partials = [1, 0.34, 0.2, 0.06, 0.03];
  partials.forEach((level, i) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = 0;
    const mul = ctx.createGain();
    mul.gain.value = i + 1;
    pitch.connect(mul);
    vib.connect(mul);
    mul.connect(osc.frequency);
    const a = ctx.createGain();
    a.gain.value = level * (1 - breath * 0.6) * 0.5;
    osc.connect(a).connect(env);
    osc.start(at);
    osc.stop(stop);
  });

  const wind = ctx.createBufferSource();
  wind.buffer = noiseBuffer("pink");
  wind.loop = true;
  const air = (ratio: number, q: number, level: number) => {
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 0;
    f.Q.value = q;
    const mul = ctx.createGain();
    mul.gain.value = ratio;
    pitch.connect(mul).connect(f.frequency);
    const a = ctx.createGain();
    a.gain.value = level;
    wind.connect(f).connect(a);
    return a;
  };
  air(1, 14, breath * 3.4).connect(env);
  air(2, 9, breath * 1.6).connect(env);
  air(4.3, 1.1, breath * 0.4).connect(env);
  // Chiff: the burst of air before the pipe speaks.
  const chiff = ctx.createGain();
  chiff.gain.setValueAtTime(0, at);
  chiff.gain.linearRampToValueAtTime(g * (0.25 + breath * 0.5), at + 0.012);
  chiff.gain.setTargetAtTime(0, at + 0.02, 0.035);
  chiff.connect(out);
  air(2.8, 0.9, 1.1).connect(chiff);

  wind.start(at, (at * 0.37) % 2);
  wind.stop(stop);
  lfo.start(at);
  lfo.stop(stop);
  pitch.start(at);
  pitch.stop(stop);
}
