// The instruments: drums made of switches and disk heads, two-operator FM for everything with a pitch.

import type { Desk } from "./desk";
import type { Kit, Voice } from "./kit";
import { hz, type Dice } from "./theory";
import type { Theme } from "./themes";

export interface Band {
  kick(at: number, v: number): void;
  snare(at: number, v: number): void;
  hat(at: number, v: number, open: boolean): void;
  tick(at: number, v: number): void;
  seek(at: number, v: number): void;
  bass(
    at: number,
    midi: number,
    len: number,
    v: number,
    tone: Theme["bassTone"],
  ): void;
  stab(
    at: number,
    midis: readonly number[],
    len: number,
    v: number,
    tone: Theme["stabTone"],
  ): void;
  lead(
    at: number,
    midi: number,
    len: number,
    v: number,
    tone: Theme["leadTone"],
  ): void;
  drone(at: number, midi: number, len: number, v: number): void;
  /** Echo time in seconds. */
  echo(at: number, seconds: number): void;
}

export function createBand(desk: Desk, kit: Kit, d: Dice): Band {
  const { ctx } = desk,
    { tape } = kit;
  const channel = (level: number, pan: number, send: number): GainNode => {
    const g = ctx.createGain(),
      p = ctx.createStereoPanner();
    g.gain.value = level;
    p.pan.value = pan;
    g.connect(p).connect(desk.music);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s).connect(echoIn);
    }
    return g;
  };
  // One dark tape echo, shared.
  const echoIn = ctx.createGain(),
    delay = ctx.createDelay(1.5),
    back = ctx.createGain(),
    dull = ctx.createBiquadFilter(),
    thin = ctx.createBiquadFilter(),
    out = ctx.createGain();
  dull.type = "lowpass";
  dull.frequency.value = 2300;
  thin.type = "highpass";
  thin.frequency.value = 280;
  back.gain.value = 0.42;
  delay.delayTime.value = 0.3;
  out.gain.value = 0.7;
  echoIn
    .connect(delay)
    .connect(dull)
    .connect(thin)
    .connect(back)
    .connect(delay);
  thin.connect(out).connect(desk.music);

  const drums = channel(1, 0, 0),
    snares = channel(1, 0.06, 0.05),
    hats = channel(1, 0.26, 0.04),
    low = channel(1, 0, 0),
    stabs = channel(1, -0.2, 0.3),
    leads = channel(1, 0.22, 0.42);
  const open = (
    name: string,
    at: number,
    gain: number,
    into: AudioNode,
    rank = 1,
    most = 6,
  ): Voice | null =>
    kit.open(name, { at, gain, into, pool: "music", rank, most, gap: 0 });

  return {
    kick(at, v) {
      const o = open("kick", at, v, drums, 3, 3);
      if (!o) return;
      kit.tone(o, { f: 165, to: 47, glide: 0.055, d: 0.3, g: 0.95, a: 0.001 });
      kit.play(o, d.pick(tape.relay), { g: 0.16 * v, rate: 0.8, d: 0.05 });
    },
    snare(at, v) {
      const o = open("snare", at, v, snares, 2, 3);
      if (!o) return;
      kit.play(o, d.pick(tape.relay), { g: 0.5, rate: d.range(0.96, 1.05) });
      kit.hiss(o, { f: 1900, to: 900, q: 0.5, d: 0.17, g: 0.62 });
      kit.tone(o, { f: 245, to: 172, glide: 0.04, d: 0.12, g: 0.36 });
    },
    hat(at, v, long) {
      const o = open("hat", at, v, hats, 0, 5);
      if (!o) return;
      if (long) kit.hiss(o, { kind: "highpass", f: 6800, d: 0.16, g: 0.3 });
      else {
        kit.play(o, d.pick(tape.key), {
          g: 0.5,
          rate: d.range(1.7, 2.1),
          d: 0.035,
        });
        kit.hiss(o, { kind: "highpass", f: 7200, d: 0.028, g: 0.3 });
      }
    },
    tick(at, v) {
      const o = open("tick", at, v, hats, 0, 3);
      if (o) kit.play(o, tape.key[0], { g: 0.5, rate: 1.25 });
    },
    seek(at, v) {
      const o = open("seek", at, v, stabs, 0, 2);
      if (o)
        kit.play(o, d.pick(d.chance(0.5) ? tape.seek : tape.chatter), {
          g: 0.4,
          rate: d.pick([0.9, 1, 1.2]),
        });
    },
    bass(at, midi, len, v, tone) {
      const o = open("bass", at, v, low, 3, 2);
      if (!o) return;
      const f = hz(midi),
        s = { f, a: 0.004, hold: Math.max(0, len - 0.05) * 0.8, d: 0.16 };
      switch (tone) {
        case "round":
          kit.fm(o, {
            ...s,
            ratio: 1,
            index: 1.3,
            fall: 0.22,
            end: 0.25,
            g: 0.62,
          });
          break;
        case "growl": {
          kit.fm(o, {
            ...s,
            ratio: 1,
            index: 3.2,
            fall: 0.2,
            end: 0.3,
            g: 0.5,
          });
          kit.fm(o, {
            ...s,
            f: f * 2.006,
            ratio: 0.5,
            index: 1.6,
            fall: 0.12,
            end: 0.2,
            g: 0.13,
          });
          break;
        }
        case "twang":
          kit.fm(o, {
            ...s,
            f: f * 1.02,
            to: f,
            glide: 0.05,
            ratio: 3,
            index: 1.5,
            fall: 0.1,
            hold: 0.02,
            d: 0.42,
            g: 0.6,
          });
          break;
        case "reese": {
          const q = kit.filter(
            o,
            "lowpass",
            950,
            1.2,
            330,
            Math.max(0.12, len),
          );
          kit.tone(o, {
            ...s,
            type: "sawtooth",
            f: f * 1.006,
            g: 0.26,
            into: q,
          });
          kit.tone(o, {
            ...s,
            type: "sawtooth",
            f: f * 0.994,
            g: 0.26,
            into: q,
          });
          kit.tone(o, { ...s, g: 0.2 });
        }
      }
    },
    stab(at, midis, len, v, tone) {
      const o = open("stab", at, v, stabs, 1, 3);
      if (!o) return;
      const g = 0.44 / Math.sqrt(midis.length);
      midis.forEach((m, i) => {
        const f = hz(m),
          t = i * 0.004;
        if (tone === "brass")
          kit.fm(o, {
            t,
            f: f * (i % 2 ? 1.003 : 0.998),
            ratio: 1,
            index: 2.6,
            a: 0.008,
            hold: len * 0.4,
            d: 0.2,
            fall: 0.16,
            end: 0.2,
            g,
          });
        else if (tone === "tine") {
          kit.fm(o, {
            t,
            f,
            ratio: 1,
            index: 0.9,
            d: 0.35 + len,
            fall: 0.25,
            g,
          });
          kit.fm(o, { t, f, ratio: 14, index: 0.045, d: 0.09, g: g * 0.55 });
        } else
          kit.fm(o, {
            t,
            f,
            ratio: 3.51,
            index: 0.6,
            d: 0.3 + len,
            fall: 0.2,
            g: g * 0.85,
          });
      });
    },
    lead(at, midi, len, v, tone) {
      const o = open("lead", at, v, leads, 1, 5);
      if (!o) return;
      const f = hz(midi);
      if (tone === "stepper") {
        // A floppy drive playing a tune: the motor's pulse, boxed in by its case.
        const q = kit.filter(o, "bandpass", Math.min(2400, f * 3), 0.7);
        kit.tone(o, {
          type: "square",
          f,
          a: 0.003,
          hold: len * 0.5,
          d: 0.07,
          g: 0.5,
          into: q,
        });
        kit.play(o, tape.key[3], { g: 0.1, rate: 1.5, d: 0.03 });
      } else if (tone === "pluck")
        kit.fm(o, {
          f,
          ratio: 2,
          index: 1.7,
          a: 0.001,
          d: 0.24,
          fall: 0.07,
          g: 0.36,
        });
      else if (tone === "whistle") {
        kit.tone(o, {
          f: f * 0.94,
          to: f,
          glide: 0.05,
          a: 0.03,
          hold: len * 0.7,
          d: 0.2,
          vib: 26,
          g: 0.26,
        });
        kit.hiss(o, { f, q: 14, a: 0.03, hold: len * 0.6, d: 0.15, g: 0.12 });
      } else
        kit.fm(o, {
          f,
          ratio: 3.5,
          index: 0.42,
          a: 0.002,
          d: 1.1,
          fall: 0.3,
          g: 0.27,
        });
    },
    drone(at, midi, len, v) {
      const o = open("drone", at, v, low, 2, 2);
      if (!o) return;
      const f = hz(midi);
      kit.fm(o, {
        f,
        ratio: 1.003,
        index: 0.9,
        a: len * 0.35,
        hold: len * 0.2,
        d: len * 0.8,
        fall: len,
        end: 0.2,
        g: 0.5,
      });
      kit.fm(o, {
        f: f * 3,
        ratio: 1.5,
        index: 0.5,
        a: len * 0.45,
        hold: 0.1,
        d: len * 0.6,
        g: 0.16,
      });
    },
    echo(at, seconds) {
      delay.delayTime.setTargetAtTime(Math.min(1.4, seconds), at, 0.02);
    },
  };
}
