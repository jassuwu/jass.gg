// The mixing desk. Everything reaches the speakers through here.
//
//   world ─┬─ slow filter ─ duck ─┐
//   held ──┘                      │
//   music ─ level ─ on ─ duck ────┼─ sum ─ limiter ─ ceiling ─ mute ─ out
//   front (kills, statements, ui) ┤
//   room send ─ convolver ────────┘

import type { Tape } from "./tape";

export interface Desk {
  ctx: BaseAudioContext;
  world: GainNode;
  held: GainNode;
  music: GainNode;
  front: GainNode;
  room: GainNode;
  /** Cents, wired into the pitch of everything that bends in slow motion. */
  bend: ConstantSourceNode;
  tone: BiquadFilterNode;
  mute: GainNode;
  /** Push the world and the music down for a moment. `depth` is what is left of them. */
  duck(
    at: number,
    world: number,
    music: number,
    hold: number,
    release: number,
  ): void;
  /** Everything dull for a moment, as after a blow to the head. */
  daze(at: number, amount: number): void;
  slow(at: number, on: boolean): void;
  musicOn(at: number, on: boolean, tau: number): void;
}

const OPEN = 18000,
  SLOW = 620;
/** The spec gives DynamicsCompressor automatic make-up gain; this takes it back out. Measured by audio-check. */
const MAKEUP = 0.7016;
/** Then up, so that the loudest things in the game end near full scale. */
const OUT = 1.6;
/** Where the music sits under everything else. */
const MUSIC = 0.54;

export function createDesk(
  ctx: BaseAudioContext,
  tape: Tape,
  out: AudioNode,
): Desk {
  const gain = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const world = gain(1),
    held = gain(1),
    music = gain(1),
    front = gain(1),
    room = gain(1);
  const worldDuck = gain(1),
    musicDuck = gain(1),
    on = gain(0),
    level = gain(MUSIC),
    sum = gain(0.62),
    mute = gain(1);

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = OPEN;
  lp.Q.value = 0.5;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 9000;
  tone.Q.value = 0.4;
  world.connect(lp);
  held.connect(lp);
  lp.connect(worldDuck).connect(sum);
  music
    .connect(tone)
    .connect(level)
    .connect(on)
    .connect(musicDuck)
    .connect(sum);
  front.connect(sum);

  const hall = ctx.createConvolver(),
    wet = gain(0.5);
  hall.buffer = tape.room;
  room.connect(hall).connect(wet).connect(sum);

  const rumble = ctx.createBiquadFilter();
  rumble.type = "highpass";
  rumble.frequency.value = 27;
  rumble.Q.value = 0.6;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -8;
  comp.knee.value = 6;
  comp.ratio.value = 9;
  comp.attack.value = 0.002;
  comp.release.value = 0.14;
  // The compressor lets the first couple of milliseconds through. This bends whatever is left instead of clipping it.
  const ceiling = ctx.createWaveShaper(),
    n = 4097,
    curve = new Float32Array(n),
    trim = gain((MAKEUP * OUT) / 4);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4,
      a = Math.abs(x),
      k = 0.6;
    curve[i] =
      Math.sign(x) *
      (a < k ? a : k + (0.95 - k) * Math.tanh((a - k) / (0.95 - k)));
  }
  ceiling.curve = curve;
  sum
    .connect(rumble)
    .connect(comp)
    .connect(trim)
    .connect(ceiling)
    .connect(mute)
    .connect(out);

  const bend = ctx.createConstantSource();
  bend.offset.value = 0;
  bend.start();

  let isSlow = false,
    worldLeft = 1,
    musicLeft = 1,
    until = 0;
  // Only setTargetAtTime: each one starts from wherever the last had got to, so overlapping moves never jump.
  const dip = (
    p: AudioParam,
    at: number,
    v: number,
    hold: number,
    release: number,
  ) => {
    p.cancelScheduledValues(at);
    p.setTargetAtTime(v, at, 0.006);
    p.setTargetAtTime(1, at + hold, release / 3);
  };
  return {
    ctx,
    world,
    held,
    music,
    front,
    room,
    bend,
    tone,
    mute,
    duck(at, w, m, hold, release) {
      if (at < until) {
        w = Math.min(w, worldLeft);
        m = Math.min(m, musicLeft);
        hold = Math.max(hold, until - at);
      }
      worldLeft = w;
      musicLeft = m;
      until = at + hold;
      dip(worldDuck.gain, at, w, hold, release);
      dip(musicDuck.gain, at, m, hold, release);
    },
    daze(at, amount) {
      if (isSlow) return;
      const f = lp.frequency;
      f.cancelScheduledValues(at);
      f.setTargetAtTime(5200 - 4500 * amount, at, 0.004);
      f.setTargetAtTime(OPEN, at + 0.06 + 0.16 * amount, 0.12 + 0.12 * amount);
    },
    slow(at, v) {
      if (v === isSlow) return;
      isSlow = v;
      lp.frequency.cancelScheduledValues(at);
      lp.frequency.setTargetAtTime(v ? SLOW : OPEN, at, v ? 0.05 : 0.14);
      bend.offset.cancelScheduledValues(at);
      bend.offset.setTargetAtTime(v ? -1500 : 0, at, v ? 0.11 : 0.09);
    },
    musicOn(at, v, tau) {
      on.gain.cancelScheduledValues(at);
      on.gain.setTargetAtTime(v ? 1 : 0, at, tau);
    },
  };
}
