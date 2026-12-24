/**
 * THE NOISE (better-splitwise's receipt, the sound).
 *
 * All of it is made here, none of it is a file, and none of it is on a
 * timeline: the printer chatters because the feed moved, the paper rustles
 * because the paper moved, the tear is as long as the tear. The act tells
 * this what happened each frame and this makes that much noise. It speaks
 * through the site's one mouth, so before the reader's first gesture there
 * is nothing to hear, and a limiter sits on the end so a seven-way tear is
 * still a small sound in a quiet room.
 */
import { play } from "@/scripts/sound";

export interface Voice {
  /** Feed speed this frame, 0..1. */
  feed(rate: number): void;
  rustle(level: number): void;
  tear(amount: number): void;
  chop(): void;
  scan(on: number, at: number): void;
  land(weight: number): void;
  added(): void;
}

const SILENT: Voice = {
  feed: () => {},
  rustle: () => {},
  tear: () => {},
  chop: () => {},
  scan: () => {},
  land: () => {},
  added: () => {},
};

export function speak(tier: "whisper" | "full"): Voice {
  let v: Voice = SILENT;
  play({
    tier,
    level: tier === "full" ? 0.5 : 1,
    synth: (ctx, out) => {
      v = build(ctx, out);
    },
  });
  return v;
}

function build(ctx: AudioContext, out: GainNode): Voice {
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -14;
  lim.knee.value = 6;
  lim.ratio.value = 14;
  lim.attack.value = 0.002;
  lim.release.value = 0.09;
  lim.connect(out);

  const len = ctx.sampleRate * 2;
  const noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

  const hiss = (
    type: BiquadFilterType,
    f: number,
    q: number,
  ): { g: GainNode; f: BiquadFilterNode } => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.loopStart = Math.random();
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(b).connect(g).connect(lim);
    s.start();
    return { g, f: b };
  };

  /* The stepper: a buzzy pulse through a small plastic box, gated by feed. */
  const step = ctx.createOscillator();
  step.type = "sawtooth";
  step.frequency.value = 180;
  const teeth = ctx.createOscillator();
  teeth.type = "square";
  teeth.frequency.value = 90;
  const box = ctx.createBiquadFilter();
  box.type = "bandpass";
  box.frequency.value = 1250;
  box.Q.value = 1.4;
  const lid = ctx.createBiquadFilter();
  lid.type = "peaking";
  lid.frequency.value = 2600;
  lid.gain.value = 9;
  const motor = ctx.createGain();
  motor.gain.value = 0;
  step.connect(box);
  teeth.connect(box);
  box.connect(lid).connect(motor).connect(lim);
  step.start();
  teeth.start();
  const paperOut = hiss("bandpass", 4200, 0.8);

  const air = hiss("bandpass", 2400, 0.5);
  const rip = hiss("highpass", 1900, 0.4);
  const body = hiss("bandpass", 900, 0.8);

  const beam = ctx.createOscillator();
  beam.type = "sine";
  beam.frequency.value = 620;
  const beam2 = ctx.createOscillator();
  beam2.type = "triangle";
  beam2.frequency.value = 1246;
  const beamG = ctx.createGain();
  beamG.gain.value = 0;
  const half = ctx.createGain();
  half.gain.value = 0.25;
  beam.connect(beamG);
  beam2.connect(half).connect(beamG);
  beamG.connect(lim);
  beam.start();
  beam2.start();

  const to = (p: AudioParam, x: number, t = 0.012): void => {
    p.setTargetAtTime(x, ctx.currentTime, t);
  };
  const knock = (
    f: number,
    drop: number,
    secs: number,
    level: number,
    type: OscillatorType = "sine",
  ): void => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * drop, t + secs);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0008, t + secs);
    o.connect(g).connect(lim);
    o.start(t);
    o.stop(t + secs + 0.02);
  };
  const tick = (f: number, secs: number, level: number): void => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const b = ctx.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.value = f;
    b.Q.value = 0.9;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + secs);
    s.connect(b).connect(g).connect(lim);
    s.start(t, Math.random() * 1.5, secs + 0.03);
  };

  let ripping = 0;
  return {
    feed: (r) => {
      to(motor.gain, r > 0.02 ? 0.05 + 0.05 * r : 0, 0.006);
      to(step.frequency, 120 + 190 * r, 0.004);
      to(teeth.frequency, 60 + 95 * r, 0.004);
      to(paperOut.g.gain, 0.03 * r, 0.01);
    },
    rustle: (l) => {
      to(air.g.gain, Math.min(0.06, l * l * 0.06), 0.03);
      to(air.f.frequency, 1700 + 2200 * Math.min(1, l), 0.05);
    },
    tear: (a) => {
      ripping = Math.min(1, ripping * 0.6 + a);
      const j = 0.55 + 0.45 * Math.random();
      to(rip.g.gain, 0.17 * ripping * j, 0.005);
      to(body.g.gain, 0.09 * ripping * j, 0.008);
      if (a === 0) ripping *= 0.5;
    },
    chop: () => {
      tick(2600, 0.05, 0.4);
      knock(210, 0.4, 0.09, 0.3, "triangle");
    },
    scan: (on, at) => {
      to(beamG.gain, on * 0.028, 0.04);
      to(beam.frequency, 560 + at * 260, 0.03);
      to(beam2.frequency, 1126 + at * 520, 0.03);
    },
    land: (w) => {
      tick(1500 - 700 * w, 0.05 + 0.05 * w, 0.1 + 0.16 * w);
      knock(150 - 50 * w, 0.6, 0.06 + 0.06 * w, 0.05 + 0.18 * w);
    },
    added: () => {
      knock(784, 0.999, 0.22, 0.045);
      window.setTimeout(() => knock(1175, 0.999, 0.5, 0.05), 85);
      /* The light going up the table, as air. */
      const { g, f } = hiss("bandpass", 420, 1.1);
      const t = ctx.currentTime + 0.1;
      f.frequency.setValueAtTime(420, t);
      f.frequency.exponentialRampToValueAtTime(3600, t + 1.15);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.5);
      g.gain.linearRampToValueAtTime(0, t + 1.3);
    },
  };
}
