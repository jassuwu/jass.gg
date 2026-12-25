// What each event sounds like. `power` is always 0..1, from the event's own units (see world.ts for what v means).

import { STORM } from "../sim/config";
import { W, type Ev, type EventType, type State } from "../sim/types";
import type { Desk } from "./desk";
import type { Kit, Place, Voice } from "./kit";
import { clamp01, hz, lerp, note, type Dice } from "./theory";
import type { Music } from "./music";

export interface Stagehand {
  kit: Kit;
  desk: Desk;
  music: Music;
  d: Dice;
  state(): State | null;
}

type Part = readonly [ratio: number, gain: number, t60: number];

// Bar-like partials for steel, sphere-like for iron, plate-like and quickly dead for a window's plastic case.
const STEEL: Part[] = [
  [1, 0.5, 0.5],
  [2.76, 0.6, 0.62],
  [5.4, 0.5, 0.4],
  [8.93, 0.34, 0.24],
  [3.93, 0.25, 0.7],
  [7.1, 0.2, 0.3],
];
const IRON: Part[] = [
  [1, 0.8, 0.5],
  [1.52, 0.5, 0.42],
  [2.31, 0.5, 0.55],
  [3.16, 0.3, 0.32],
  [4.62, 0.3, 0.22],
  [6.9, 0.16, 0.12],
];
const CASE: Part[] = [
  [1, 1, 0.13],
  [1.59, 0.6, 0.09],
  [2.14, 0.5, 0.07],
  [2.92, 0.35, 0.05],
  [4.1, 0.2, 0.035],
];

/** Knock every partial a little out of place, so no two blows ring alike. */
const bent = (parts: readonly Part[], d: Dice): Part[] =>
  parts.map(([r, g, t]) => [
    r * d.range(0.955, 1.05),
    g * d.range(0.45, 1.2),
    t * d.range(0.7, 1.25),
  ]);

export function createEvents(s: Stagehand): (e: Ev, me: number) => void {
  const { kit, desk, music, d } = s,
    { tape } = kit;
  const front = (p: Place): Place => ({ into: desk.front, bends: false, ...p });
  const hzOf = (degree: number, octave: number) =>
    hz(note(music.key, degree, octave));
  /** The octave that puts a degree-0 note near middle C or above, whatever the key's root. */
  const mid = () => (music.key.root < 40 ? 2 : 1);
  /** How present a thing is: mine, or somebody else's business. */
  const near = (e: Ev, me: number, other = 0.62) =>
    e.a === me || e.b === me || me < 0 ? 1 : other;
  const mine = (e: Ev, me: number, team: boolean): boolean => {
    if (e.a === me) return true;
    const st = s.state(),
      a = st?.players[e.a],
      b = st?.players[me];
    return !!(team && a && b && a.team === b.team);
  };

  /** Two-operator brass, the voice in which the machine makes announcements. */
  const brass = (
    v: Voice,
    midi: number,
    t: number,
    len: number,
    g: number,
    index = 2.4,
  ) => {
    const f = hz(midi);
    kit.fm(v, {
      t,
      f: f * 1.002,
      ratio: 1,
      index,
      a: 0.007,
      hold: len * 0.6,
      d: 0.16 + len * 0.6,
      fall: 0.2 + len * 0.3,
      end: 0.22,
      g,
    });
    kit.fm(v, {
      t,
      f: f * 0.997,
      ratio: 2,
      index: index * 0.3,
      a: 0.01,
      hold: len * 0.5,
      d: 0.16 + len * 0.6,
      fall: 0.2,
      end: 0.2,
      g: g * 0.45,
    });
  };
  const bell = (v: Voice, midi: number, t: number, d60: number, g: number) => {
    kit.fm(v, {
      t,
      f: hz(midi),
      ratio: 3.5,
      index: 0.7,
      d: d60,
      fall: d60 * 0.3,
      g,
    });
    kit.fm(v, {
      t,
      f: hz(midi) * 1.004,
      ratio: 1,
      index: 0.5,
      d: d60 * 0.7,
      fall: 0.1,
      g: g * 0.6,
    });
  };

  const on: Record<EventType, (e: Ev, me: number) => void> = {
    hit(e, me) {
      const p = clamp01((e.v - 6) / 44),
        took = e.b === me,
        gave = e.a === me && !took,
        storm = e.a < 0;
      const mode = s.state()?.mode,
        body = lerp(0.36, 0.92, p ** 0.8) * (took ? 1.1 : gave ? 1 : 0.6);
      const at: Place = {
        gain: body,
        rank: took ? 6 : gave ? 5 : 3,
        room: 0.1 + 0.22 * p,
        most: 5,
        gap: took || gave ? 0 : 0.01,
      };
      // A blow I take is in my head: close to the middle, and not muffled with the rest of the world.
      const v = kit.open(
        "hit",
        took ? front({ ...at, x: lerp(W / 2, e.x, 0.45) }) : { ...at, x: e.x },
      );
      if (!v) return;
      const dirt = kit.drive(v, took ? 6 : 4, 0.6),
        deep = took ? 0.82 : 1;
      kit.play(v, d.pick(tape.relay), {
        g: 0.36 + 0.2 * p,
        rate: d.range(0.72, 0.86) * deep,
      });
      kit.hiss(v, { kind: "highpass", f: 2600, d: 0.012 + 0.02 * p, g: 0.5 });
      kit.tone(v, {
        f: (215 + 40 * d()) * deep,
        to: 54 * deep,
        glide: 0.07 + 0.05 * p,
        d: 0.15 + 0.3 * p,
        g: 0.8,
        into: dirt,
      });
      // The knock. Small speakers have no floor, so this is where most people will feel it.
      kit.tone(v, {
        type: "triangle",
        f: (560 + 120 * d()) * deep,
        to: 165 * deep,
        glide: 0.045 + 0.03 * p,
        d: 0.08 + 0.1 * p,
        g: 0.62,
        into: dirt,
      });
      kit.hiss(v, {
        kind: "lowpass",
        f: 1900 + 4600 * p,
        to: 260,
        glide: 0.08 + 0.13 * p,
        d: 0.08 + 0.22 * p,
        g: 0.85,
        into: dirt,
      });
      if (mode === "flail" && !storm)
        kit.ring(
          v,
          d.range(290, 350) * deep,
          bent(IRON, d).slice(0, 4),
          0.13 + 0.05 * p,
        );
      if (storm) kit.ring(v, 170 * deep, bent(CASE, d), 0.3);
      if (gave) {
        // It landed: a bright, tuned bite on top.
        kit.fm(v, {
          t: 0.002,
          f: hzOf(d.pick([0, 4]), mid() + 1),
          ratio: 1.41,
          index: 2.4,
          fall: 0.04,
          d: 0.09 + 0.1 * p,
          g: 0.17 + 0.1 * p,
        });
        kit.play(v, d.pick(tape.key), { t: 0.028, g: 0.3, rate: 1.3 });
      }
      if (took) {
        // My lamp browning out.
        const sag = kit.filter(v, "lowpass", 900, 1.5, 260, 0.35);
        kit.tone(v, {
          type: "sawtooth",
          f: 118,
          to: 58,
          glide: 0.24 + 0.16 * p,
          a: 0.006,
          d: 0.28 + 0.36 * p,
          g: 0.42,
          into: sag,
        });
        kit.tone(v, {
          type: "sawtooth",
          f: 125,
          to: 59,
          glide: 0.24 + 0.16 * p,
          a: 0.006,
          d: 0.26 + 0.34 * p,
          g: 0.34,
          into: sag,
        });
        kit.play(v, d.pick(tape.crackle), { g: 0.2 + 0.24 * p, rate: 0.8 });
        if (p > 0.45)
          kit.tone(v, { t: 0.03, f: 3136, a: 0.05, d: 0.9, g: 0.022 * p });
        desk.daze(v.at, 0.25 + 0.75 * p);
      }
      desk.duck(
        v.at,
        took ? 0.6 : 1,
        lerp(0.7, took ? 0.25 : 0.42, p),
        0.04 + 0.08 * p,
        0.3,
      );
    },

    kill(e, me) {
      const took = e.b === me,
        gave = e.a === me && !took,
        v = kit.open(
          "kill",
          front({
            x: lerp(W / 2, e.x, 0.6),
            gain: took || gave ? 0.95 : 0.84,
            rank: 9,
            room: 0.5,
            most: 3,
          }),
        );
      if (!v) return;
      const dirt = kit.drive(v, 5, 0.85),
        t = 0;
      // The breaker goes, and takes the floor with it.
      kit.play(v, d.pick(tape.relay), { g: 0.9, rate: 0.6 });
      kit.play(v, d.pick(tape.relay), { t: 0.021, g: 0.6, rate: 0.82 });
      kit.tone(v, {
        t,
        f: 230,
        to: 38,
        glide: 0.2,
        d: 0.95,
        g: 0.9,
        into: dirt,
      });
      kit.hiss(v, {
        t,
        kind: "lowpass",
        f: 7500,
        to: 120,
        glide: 0.4,
        d: 0.55,
        g: 1.1,
        into: dirt,
      });
      kit.tone(v, {
        t,
        type: "triangle",
        f: 640,
        to: 120,
        glide: 0.12,
        d: 0.24,
        g: 0.8,
        into: dirt,
      });
      // The picture falls in on itself: every line of it, down to a dot.
      kit.tone(v, {
        t: 0.03,
        type: "sawtooth",
        f: 7600,
        to: 62,
        glide: 0.4,
        a: 0.01,
        hold: 0.16,
        d: 0.46,
        g: 0.17,
      });
      kit.fm(v, {
        t: 0.03,
        f: 3900,
        to: 46,
        glide: 0.44,
        ratio: 0.503,
        index: 1.6,
        fall: 0.5,
        a: 0.008,
        hold: 0.12,
        d: 0.5,
        g: 0.3,
      });
      kit.hiss(v, {
        t: 0.04,
        buf: tape.fizz,
        f: 8200,
        to: 700,
        glide: 0.5,
        q: 1.1,
        a: 0.01,
        hold: 0.2,
        d: 0.5,
        g: 0.9,
      });
      // Then the disk runs down in the dark, and the tube creaks.
      const motor = kit.filter(v, "lowpass", 1900, 2.5, 150, 1.6);
      kit.tone(v, {
        t: 0.22,
        type: "sawtooth",
        f: 236,
        to: 27,
        glide: 1.45,
        a: 0.12,
        hold: 0.5,
        d: 1.3,
        g: 0.25,
        into: motor,
      });
      kit.tone(v, {
        t: 0.22,
        type: "square",
        f: 354,
        to: 41,
        glide: 1.45,
        a: 0.12,
        hold: 0.4,
        d: 1.2,
        g: 0.1,
        into: motor,
      });
      kit.play(v, d.pick(tape.crackle), { t: 0.5, g: 0.16, rate: 0.7 });
      if (gave) {
        const o = mid();
        for (const [i, m] of [0, 4, 7].entries())
          brass(
            v,
            note(music.key, m, o - 1),
            0.012 + i * 0.004,
            0.2,
            0.19,
            3.4,
          );
        bell(v, note(music.key, 7, o + 1), 0.05, 0.9, 0.1);
      } else if (took) {
        // A second falling where a fifth should have been.
        kit.tone(v, {
          t: 0.3,
          f: hzOf(1, mid()),
          to: hzOf(0, mid()) * 0.97,
          glide: 0.5,
          a: 0.03,
          hold: 0.2,
          d: 0.9,
          g: 0.13,
        });
        kit.tone(v, { t: 0.05, f: 3322, a: 0.1, hold: 0.3, d: 1.5, g: 0.03 });
        desk.daze(v.at, 1);
      }
      desk.duck(v.at, 0.1, 0.02, 0.42, 1.1);
      music.hole(v.at, 1.4);
    },

    clang(e, me) {
      const p = clamp01((e.v - 200) / 2400),
        v = kit.open("clang", {
          x: e.x,
          gain: lerp(0.4, 1.05, p ** 0.7) * near(e, me, 0.7),
          rank: 4,
          room: 0.32,
          most: 3,
          gap: 0.03,
        });
      if (!v) return;
      const f = d.range(300, 440);
      kit.play(v, d.pick(tape.relay), { g: 0.5, rate: 0.7 });
      kit.ring(v, f, bent(IRON, d), 0.24 + 0.05 * p);
      // The other ball is never quite the same size, so the pair beats.
      kit.ring(
        v,
        f * d.range(1.04, 1.19),
        bent(IRON, d).slice(0, 4),
        0.17,
        0.002,
      );
      kit.tone(v, { f: 170, to: 52, glide: 0.05, d: 0.18 + 0.14 * p, g: 0.8 });
    },

    parry(e, me) {
      const v = kit.open("parry", {
        x: e.x,
        gain: 0.3 * near(e, me, 0.55),
        rank: 2,
        room: 0.1,
        most: 4,
      });
      if (!v) return;
      kit.play(v, d.pick(tape.relay), { g: 0.6, rate: 1.25 });
      kit.hiss(v, {
        f: 420,
        to: 2600,
        glide: 0.11,
        q: 1.6,
        a: 0.03,
        d: 0.13,
        g: 0.9,
      });
      kit.tone(v, {
        type: "triangle",
        f: 150,
        to: 370,
        glide: 0.1,
        a: 0.012,
        d: 0.16,
        g: 0.62,
      });
    },

    deflect(e, me) {
      const p = clamp01((e.v - 300) / 1500),
        v = kit.open("deflect", {
          x: e.x,
          gain: lerp(0.55, 0.95, p) * near(e, me, 0.75),
          rank: 5,
          room: 0.4,
          most: 3,
          gap: 0.02,
        });
      if (!v) return;
      const o = mid() + 1;
      kit.play(v, d.pick(tape.relay), { g: 0.8 });
      kit.tone(v, { f: 300, to: 62, glide: 0.05, d: 0.2, g: 0.85 });
      kit.fm(v, {
        f: hzOf(0, o),
        ratio: 2.76,
        index: 1.7,
        d: 0.75,
        fall: 0.2,
        g: 0.3,
      });
      kit.fm(v, {
        t: 0.024,
        f: hzOf(4, o),
        ratio: 2.76,
        index: 1.3,
        d: 0.9,
        fall: 0.2,
        g: 0.26,
      });
      // The blow, going back where it came from.
      kit.hiss(v, {
        t: 0.02,
        f: 900,
        to: 5200,
        glide: 0.2,
        q: 2,
        a: 0.09,
        d: 0.16,
        g: 0.5,
      });
      desk.duck(v.at, 1, 0.6, 0.05, 0.25);
    },

    grab(e, me) {
      const v = kit.open("grab", {
        x: e.x,
        gain: 0.44 * near(e, me, 0.5),
        rank: 2,
        most: 3,
      });
      if (!v) return;
      kit.play(v, d.pick(tape.key), { g: 0.6, rate: 0.85 });
      kit.play(v, tape.relay[1], { t: 0.034, g: 0.5, rate: 0.74 });
      kit.tone(v, {
        t: 0.034,
        type: "triangle",
        f: 235,
        to: 140,
        d: 0.08,
        g: 0.5,
      });
    },

    throw(e, me) {
      const p = clamp01((e.v - 150) / 1200),
        v = kit.open("throw", {
          x: e.x,
          gain: lerp(0.26, 0.6, p) * near(e, me, 0.65),
          rank: 3,
          most: 3,
        });
      if (!v) return;
      kit.play(v, d.pick(tape.key), { g: 0.6, rate: 1.15 });
      kit.hiss(v, {
        buf: tape.pink,
        f: 420 + 300 * p,
        to: 1500 + 1700 * p,
        glide: 0.12,
        q: 1.3,
        a: 0.05,
        d: 0.28,
        g: 2.2,
      });
      kit.tone(v, {
        type: "triangle",
        f: 130,
        to: 250 + 90 * p,
        glide: 0.1,
        a: 0.02,
        d: 0.15,
        g: 0.32,
      });
    },

    slam(e, me) {
      const p = clamp01((e.v - 220) / 1300),
        v = kit.open("slam", {
          x: e.x,
          gain: lerp(0.19, 0.62, p) * near(e, me, 0.8),
          rank: 1 + p * 2,
          room: 0.08 + 0.14 * p,
          most: 4,
          gap: 0.035,
        });
      if (!v) return;
      const f = d.range(205, 290) * (1.15 - 0.35 * p);
      kit.ring(v, f, bent(CASE, d), 0.5);
      kit.hiss(v, {
        kind: "lowpass",
        f: 1500 + 3600 * p,
        to: 300,
        d: 0.05 + 0.09 * p,
        g: 0.85,
      });
      kit.tone(v, {
        f: 210,
        to: 62,
        glide: 0.055,
        d: 0.09 + 0.14 * p,
        g: 0.62,
      });
      if (e.a >= 0)
        kit.ring(v, d.range(560, 740), bent(IRON, d).slice(0, 3), 0.07);
    },

    crack(e, me) {
      const p = clamp01((e.v - 6) / 50),
        v = kit.open("crack", {
          x: e.x,
          gain: lerp(0.22, 0.5, p) * near(e, me, 0.8),
          rank: 2,
          room: 0.1,
          most: 3,
          gap: 0.04,
        });
      if (!v) return;
      kit.play(v, d.pick(tape.crackle), { g: 0.8, rate: d.range(0.85, 1.25) });
      kit.fm(v, {
        f: d.range(2100, 3400),
        ratio: 1.73,
        index: 1.2,
        d: 0.12,
        g: 0.14,
      });
    },

    shatter(e, me) {
      const letter = e.box?.kind === "letter",
        big = clamp01(((e.box?.w ?? 80) * (e.box?.h ?? 50)) / 7000),
        quiet = e.a < 0 && e.v < 1;
      const v = kit.open("shatter", {
        x: e.x,
        gain: (quiet ? 0.26 : 0.66) * lerp(0.85, 1.05, big) * near(e, me, 0.85),
        rank: 4,
        room: 0.26,
        most: 3,
        gap: 0.03,
      });
      if (!v) return;
      kit.play(v, d.pick(tape.debris), {
        g: 0.95,
        rate: d.range(0.88, 1.14) * lerp(1.12, 0.9, big),
      });
      kit.hiss(v, { kind: "highpass", f: 1800, to: 5200, d: 0.16, g: 0.5 });
      kit.tone(v, { f: 210, to: 50, glide: 0.07, d: 0.24, g: 0.75 });
      kit.ring(v, 150, bent(CASE, d), 0.3);
      // Each letter of the title has a note, so knocking it down plays something.
      if (letter)
        bell(
          v,
          note(music.key, Math.floor(clamp01(e.x / W) * 9), mid() + 1),
          0.004,
          0.9,
          0.24,
        );
    },

    warn(e) {
      const len = Math.max(0.3, e.v || STORM.warn),
        v = kit.open("warn", {
          x: e.x,
          gain: 0.32,
          rank: 4,
          room: 0.06,
          most: 4,
          gap: 0.02,
          bends: false,
        });
      if (!v) return;
      // Charging up to it: clicks that close in on the moment of impact, over a tube warming.
      let gap = 0.17;
      for (let t = 0; t < len - 0.02 && gap > 0.012; t += gap, gap *= 0.81)
        kit.play(v, tape.key[5], {
          t,
          g: 0.34 + 0.5 * (t / len),
          rate: 1.2 + t / len,
          d: 0.04,
        });
      const q = kit.filter(v, "bandpass", 500, 2.2, 2300, len);
      kit.tone(v, {
        type: "square",
        f: 58,
        to: 233,
        glide: len,
        a: len * 0.75,
        hold: len * 0.2,
        d: 0.03,
        g: 0.6,
        into: q,
      });
      kit.hiss(v, {
        buf: tape.fizz,
        f: 1500,
        to: 6000,
        glide: len,
        q: 1,
        a: len * 0.8,
        hold: len * 0.15,
        d: 0.03,
        g: 0.7,
      });
    },

    pop(e) {
      const v = kit.open("pop", {
        x: e.x,
        gain: 0.74,
        rank: 5,
        room: 0.26,
        most: 3,
        gap: 0.02,
        bends: false,
      });
      if (!v) return;
      const size = clamp01((e.v - 58) / 34),
        o = mid() + 1;
      // A drawer slammed, with an error beep caught in it.
      kit.play(v, d.pick(tape.relay), { g: 0.7, rate: 0.66 });
      kit.ring(v, lerp(250, 185, size), bent(CASE, d), 0.6);
      kit.tone(v, { f: 260, to: 52, glide: 0.075, d: 0.28, g: 0.85 });
      kit.hiss(v, { kind: "lowpass", f: 5200, to: 380, d: 0.14, g: 1 });
      const box = kit.filter(v, "lowpass", 2600, 0.8);
      kit.tone(v, {
        t: 0.012,
        type: "square",
        f: hzOf(0, o),
        hold: 0.055,
        d: 0.02,
        g: 0.16,
        into: box,
      });
      kit.tone(v, {
        t: 0.09,
        type: "square",
        f: hzOf(1, o),
        hold: 0.075,
        d: 0.05,
        g: 0.14,
        into: box,
      });
    },

    // intro and round wait until the state says which mode and who won; the engine calls them. See statement() below.
    intro() {},
    round() {},

    go(e) {
      const v = kit.open(
        "go",
        front({ gain: 0.7, rank: 7, room: 0.4, most: 1 }),
      );
      if (!v) return;
      const o = mid();
      kit.play(v, tape.relay[2], { g: 0.9, rate: 0.75 });
      kit.tone(v, { f: 220, to: 46, glide: 0.09, d: 0.45, g: 0.75 });
      kit.hiss(v, { kind: "highpass", f: 3500, d: 0.4, g: 0.3 });
      for (const n of [0, 4, 7, 11])
        brass(v, note(music.key, n, o), 0, 0.14, 0.24, 3);
    },

    join(e) {
      const v = kit.open("join", {
        x: e.x,
        gain: 0.5,
        rank: 4,
        room: 0.3,
        most: 3,
      });
      if (!v) return;
      const o = mid() + 1,
        base = e.a * 2;
      // A disk goes in, and is recognised.
      kit.play(v, d.pick(tape.seek), { g: 0.5, rate: 1.05 });
      bell(v, note(music.key, base, o), 0.1, 0.5, 0.26);
      bell(v, note(music.key, base + 4, o), 0.21, 0.9, 0.3);
    },
  };

  return (e, me) => on[e.type]?.(e, me);
}

export interface Statements {
  /** Count-in. `left` is how long until the bell. */
  intro(left: number): void;
  round(result: "won" | "lost" | "drawn", at: number): void;
}

/** The longer musical events, in the machine's own voice. */
export function createStatements(s: Stagehand): Statements {
  const { kit, desk, music, d } = s,
    { tape } = kit;
  const open = (name: string, gain: number, at?: number) =>
    kit.open(name, {
      into: desk.front,
      bends: false,
      gain,
      at,
      rank: 8,
      room: 0.4,
      most: 1,
      gap: 0,
    });
  const horn = (
    v: Voice,
    midi: number,
    t: number,
    len: number,
    g: number,
    index = 2.4,
  ) => {
    const f = hz(midi);
    kit.fm(v, {
      t,
      f: f * 1.003,
      ratio: 1,
      index,
      a: 0.009,
      hold: len * 0.65,
      d: 0.2 + len * 0.7,
      fall: 0.2 + len * 0.4,
      end: 0.25,
      g,
    });
    kit.fm(v, {
      t,
      f: f * 0.997,
      ratio: 2,
      index: index * 0.3,
      a: 0.012,
      hold: len * 0.55,
      d: 0.2 + len * 0.7,
      fall: 0.25,
      end: 0.2,
      g: g * 0.45,
    });
  };
  const low = () => (music.key.root < 40 ? 12 : 0);

  return {
    intro(left) {
      if (left < 0.15) return;
      const v = open("intro", 0.4),
        k = music.key,
        sleep = k.level < 0.7;
      if (!v) return;
      const beat =
          (60 / k.bpm) * (k.bpm > 130 ? 2 : 1) * (k.bpm < 70 ? 0.5 : 1),
        g = sleep ? 0.4 : 1;
      // Counting in at the tempo that is about to start, so the first beat lands on the bell.
      for (let n = 1; left - n * beat > 0.02; n++) {
        const t = left - n * beat,
          near = 1 / (1 + (n - 1) * 0.5);
        kit.play(v, tape.relay[n % 4], { t, g: 0.8 * near * g, rate: 0.9 });
        kit.tone(v, {
          t,
          f: 150,
          to: 52,
          glide: 0.05,
          d: 0.22,
          g: 0.75 * near * g,
        });
        kit.play(v, tape.key[n % 7], {
          t: t + beat / 2,
          g: 0.4 * near * g,
          rate: 1.2,
        });
      }
      // The disk comes up to speed.
      const q = kit.filter(v, "lowpass", 180, 3, sleep ? 500 : 2600, left);
      const f = hz(k.root),
        rise = { a: left * 0.85, hold: left * 0.13, d: 0.03, glide: left };
      kit.tone(v, {
        ...rise,
        type: "sawtooth",
        f: f / 2,
        to: f * 2,
        g: 0.34 * g,
        into: q,
      });
      kit.tone(v, {
        ...rise,
        type: "sawtooth",
        f: f * 0.505,
        to: f * 2.02,
        g: 0.3 * g,
        into: q,
      });
      kit.hiss(v, { ...rise, f: 400, to: 5200, q: 1.2, g: 0.5 * g });
      if (!sleep) {
        kit.play(v, tape.seek[0], { t: 0.02, g: 0.4 });
        // The last beat is a run of head steps, closing up.
        let t = Math.max(0, left - beat),
          gap = beat / 4;
        for (; t < left - 0.02; t += gap, gap = Math.max(0.016, gap * 0.8))
          kit.play(v, d.pick(tape.key), { t, g: 0.5, rate: 0.9, d: 0.05 });
        horn(v, k.root + low(), 0.02, 0.18, 0.26);
        horn(v, k.root + low() + 7, 0.02 + beat / 2, 0.14, 0.2);
      }
    },

    round(result, at) {
      const v = open("round", 0.5, at),
        k = music.key;
      if (!v) return;
      const r = k.root + low() + 12,
        u = 0.14;
      if (result === "won") {
        // Up through the chord and home, major whatever the round was in.
        for (const [i, m] of [0, 7, 12].entries())
          horn(v, r + m, i * u, 0.07, 0.3);
        const t = 3 * u;
        kit.tone(v, { t, f: 140, to: hz(k.root), glide: 0.07, d: 0.8, g: 0.7 });
        for (const m of [-12, 0, 7, 12, 16]) horn(v, r + m, t, 0.5, 0.2);
        kit.fm(v, {
          t: t + 0.02,
          f: hz(r + 28),
          ratio: 3.5,
          index: 0.6,
          d: 1.3,
          fall: 0.4,
          g: 0.12,
        });
        kit.play(v, tape.print[1], { t: t + 0.05, g: 0.16, rate: 1.1 });
      } else if (result === "lost") {
        for (const [i, m] of [7, 3].entries())
          horn(v, r + m, i * u * 1.5, 0.12, 0.28, 1.6);
        const t = 3 * u;
        for (const m of [-12, -5, 0]) horn(v, r + m, t, 0.5, 0.24, 1.3);
        kit.tone(v, { t, f: 90, to: hz(k.root), glide: 0.1, d: 0.7, g: 0.6 });
        kit.play(v, tape.relay[3], { t: t + 0.6, g: 0.4, rate: 0.7 });
      } else {
        // Nobody. The question is left open.
        const box = kit.filter(v, "lowpass", 2200);
        for (const t of [0, 0.2]) {
          kit.tone(v, {
            t,
            type: "square",
            f: hz(r + 6),
            hold: 0.1,
            d: 0.03,
            g: 0.24,
            into: box,
          });
          kit.tone(v, {
            t,
            type: "square",
            f: hz(r),
            hold: 0.1,
            d: 0.03,
            g: 0.24,
            into: box,
          });
        }
        kit.play(v, tape.chatter[2], { t: 0.45, g: 0.4 });
      }
    },
  };
}
