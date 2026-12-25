// Sounds that never stop: weapons through the air, engines, drags, the ball, the lamps, a heart. Every node is made
// once. frame() only moves parameters, and only when they have somewhere to go.

import { FLAIL } from "../sim/config";
import { SLOTS, W, type State } from "../sim/types";
import type { Desk } from "./desk";
import type { Tape } from "./tape";
import { clamp01, hz, lerp, type Dice } from "./theory";

/** An AudioParam that remembers where it was sent, so standing still costs nothing. */
interface Knob {
  p: AudioParam;
  to: number;
  near: number;
}
const knob = (p: AudioParam, near: number): Knob => ({ p, to: p.value, near });
function turn(k: Knob, v: number, now: number, tau: number) {
  if (!(v === v) || Math.abs(v - k.to) < k.near || v === k.to) return;
  k.to = v;
  k.p.setTargetAtTime(v, now, tau);
}

interface Strip {
  pan: Knob;
  air: Knob;
  airHz: Knob;
  airQ: Knob;
  airRate: Knob;
  chain: Knob;
  chainRate: Knob;
  step: Knob;
  stepRate: Knob;
  stepHz: Knob;
  lamp: Knob;
  lampHz: Knob;
  /** Last frame's speed and state, for how hard it is being thrown about. */
  speed: number;
  jolt: number;
  flicker: number;
}

export interface Held {
  frame(s: State, me: number, dt: number, root: number): void;
  /** Everything here goes on for ever, until this. */
  stop(): void;
}

export function createHeld(desk: Desk, tape: Tape, d: Dice): Held {
  const { ctx } = desk,
    going: AudioScheduledSourceNode[] = [];
  const gain = (v = 0) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const biquad = (type: BiquadFilterType, f: number, q: number) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const loop = (buf: AudioBuffer, from: number) => {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    if (s.detune) desk.bend.connect(s.detune);
    s.start(0, from * buf.duration);
    going.push(s);
    return s;
  };
  const osc = (type: OscillatorType, f: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    desk.bend.connect(o.detune);
    o.start();
    going.push(o);
    return o;
  };

  // Hit-stop holds its breath through this.
  const gate = gain(1),
    gateK = knob(gate.gain, 0.001);
  gate.connect(desk.held);

  // Mains hum with the odd harmonics of a tired transformer.
  const mains = ctx.createPeriodicWave(
    new Float32Array(8),
    new Float32Array([0, 1, 0.42, 0.3, 0.1, 0.16, 0.04, 0.07]),
  );

  const strips: Strip[] = [];
  for (let i = 0; i < SLOTS; i++) {
    const pan = ctx.createStereoPanner();
    pan.connect(gate);
    const air = gain(),
      airF = biquad("bandpass", 300, 1.2),
      airS = loop(tape.pink, i * 0.23);
    airS.connect(airF).connect(air).connect(pan);
    const chain = gain(),
      chainS = loop(tape.chain, i * 0.21);
    chainS.connect(chain).connect(pan);
    const step = gain(),
      stepF = biquad("bandpass", 900, 0.8),
      stepS = loop(tape.steps, 0);
    stepS.connect(stepF).connect(step).connect(pan);
    const lamp = gain(),
      l = osc("sine", 55);
    l.setPeriodicWave(mains);
    l.connect(lamp).connect(pan);
    strips.push({
      pan: knob(pan.pan, 0.01),
      air: knob(air.gain, 0.002),
      airHz: knob(airF.frequency, 6),
      airQ: knob(airF.Q, 0.05),
      airRate: knob(airS.playbackRate, 0.01),
      chain: knob(chain.gain, 0.002),
      chainRate: knob(chainS.playbackRate, 0.02),
      step: knob(step.gain, 0.002),
      stepRate: knob(stepS.playbackRate, 0.02),
      stepHz: knob(stepF.frequency, 10),
      lamp: knob(lamp.gain, 0.0002),
      lampHz: knob(l.frequency, 0.05),
      speed: 0,
      jolt: 0,
      flicker: 1,
    });
  }

  // One heart, always there, mostly at nothing.
  const heart = gain(),
    pulse = ctx.createOscillator(),
    thud = biquad("lowpass", 420, 0.7);
  pulse.type = "triangle";
  pulse.frequency.value = 50;
  pulse.connect(thud).connect(heart).connect(desk.front);
  pulse.start();
  going.push(pulse);
  const beat = (at: number, g: number) => {
    heart.gain.setTargetAtTime(g, at, 0.007);
    heart.gain.setTargetAtTime(0, at + 0.045, 0.05);
    pulse.frequency.setTargetAtTime(78, at, 0.004);
    pulse.frequency.setTargetAtTime(43, at + 0.02, 0.035);
  };
  let heartIn = 0;

  // Somebody else's swing is worth hearing coming, but mine is the one I am playing.
  const share = (i: number, me: number) => (i === me || me < 0 ? 1 : 0.55);
  /** Which note of the chord each lamp holds. When one goes out, the chord is missing it. */
  const LAMP = [0, 7, 12, 15];

  return {
    frame(s, me, dt, root) {
      const now = ctx.currentTime;
      turn(gateK, s.freeze > 0 ? 0.08 : 1, now, s.freeze > 0 ? 0.004 : 0.025);

      for (let i = 0; i < SLOTS; i++) {
        const p = s.players[i],
          k = strips[i],
          up = !!(p && p.on && p.alive),
          mix = share(i, me);
        let air = 0,
          airHz = 200,
          airQ = 1.2,
          chain = 0,
          step = 0,
          stepRate = 1,
          stepHz = 900,
          x = p ? p.x : W / 2;
        let speed = 0;

        if (up && p.chain.length >= 4) {
          const o = p.chain.length - 4,
            vx = p.chain[o + 2],
            vy = p.chain[o + 3];
          speed = Math.sqrt(vx * vx + vy * vy);
          x = p.chain[o];
          // Coming and going: a turn of the weapon is heard as one, not as a steady wind.
          const sweep = speed > 1 ? vy / speed : 0;
          const u = clamp01((speed - 90) / (FLAIL.full * 1.2)),
            h = u * u * (3 - 2 * u);
          air = h * 1.05 * (1 + 0.55 * sweep);
          airHz = (130 + 700 * u) * (1 + 0.24 * sweep);
          airQ = 1.7 + 1.3 * u;
          k.jolt = Math.max(
            k.jolt * Math.exp(-dt * 9),
            clamp01(Math.abs(speed - k.speed) / 420),
          );
          chain = k.jolt * 0.075 + u * 0.018;
        }

        // A window being hauled about scrapes, and pushes air in front of it.
        if (up && p.held)
          for (let n = 0; n < s.boxes.length; n++) {
            const b = s.boxes[n];
            if (b.id !== p.held) continue;
            const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy),
              u = clamp01(v / 1100);
            step = 0.05 * clamp01(v / 60) + 0.16 * u;
            stepRate = 0.35 + 1.1 * u;
            stepHz = 260 + 700 * u;
            air = Math.max(air, u * 0.75);
            airHz = 150 + 420 * u;
            airQ = 0.9;
            x = b.x;
            break;
          }

        turn(
          k.pan,
          Math.max(-1, Math.min(1, (x - W / 2) / (W / 2))) * 0.72,
          now,
          0.03,
        );
        turn(k.air, air * mix, now, 0.022);
        if (air > 0) {
          turn(k.airHz, airHz, now, 0.022);
          turn(k.airQ, airQ, now, 0.05);
        }
        turn(k.chain, chain * mix, now, 0.02);
        if (chain > 0)
          turn(k.chainRate, 0.8 + 0.5 * clamp01(speed / 1800), now, 0.05);
        turn(k.step, step * mix, now, 0.03);
        if (step > 0) {
          turn(k.stepRate, stepRate, now, 0.05);
          turn(k.stepHz, stepHz, now, 0.05);
        }

        // The lamp. Below a third it cannot hold its current.
        const life = up ? clamp01(p.hp / 100) : 0;
        if (life > 0 && life < 0.35) {
          if (d() < dt * 14) k.flicker = d() < 0.4 ? 0.15 : 1.5;
        } else k.flicker = 1;
        turn(
          k.lamp,
          life > 0 ? (0.003 + 0.009 * life) * k.flicker : 0,
          now,
          up ? 0.03 : 0.05,
        );
        turn(
          k.lampHz,
          hz(root + 12 + LAMP[i] - (root > 40 ? 12 : 0)) + i * 0.23,
          now,
          0.08,
        );
        k.speed = speed;
      }

      const self = me >= 0 ? s.players[me] : undefined;
      if (
        self &&
        self.on &&
        self.alive &&
        s.phase === "fight" &&
        self.hp > 0 &&
        self.hp <= 36 &&
        !s.freeze
      ) {
        heartIn -= dt;
        if (heartIn <= 0) {
          const near = 1 - self.hp / 36;
          heartIn = lerp(0.92, 0.5, near);
          beat(now, 0.11 + 0.08 * near);
          beat(now + lerp(0.21, 0.14, near), 0.07 + 0.05 * near);
        }
      } else heartIn = 0.12;
    },
    stop() {
      for (const s of going) s.stop();
    },
  };
}
