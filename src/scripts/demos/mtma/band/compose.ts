import type { Gesture, Player, Role, Stroke } from "./types";
import { clamp } from "./util";
import { pick, rng, type Rng } from "./rng";
import {
  along,
  chord,
  near,
  next,
  pc,
  rung,
  scaleOf,
  start,
  turn,
  voice,
  type Chord,
  type Key,
  type Part,
} from "./theory";

/**
 * The project's conductor, told what's coming.
 *
 * In the project nobody knows when the next piece of a reply will be there, so
 * a piece waits for the next beat. Here the whole page is known, so it has been
 * cut to land on the beat (../score.ts), and every piece is one note of the
 * tune at the moment its words are there. Never two, never none, and nothing
 * else starts by itself.
 *
 * The rest is the project's: what the text is decides who plays it, how far
 * it's got decides how many of them, a heading changes the key, and the last
 * three pieces are its own ending.
 */

/** What there is to know before the first word. */
export interface Told {
  pieces: number;
  /** One step of the music, and when the last piece lands, in seconds. */
  step: number;
  last: number;
  /** How long the last chord is held. */
  ring: number;
}
type From = Pick<Stroke, "stream" | "at">;

/** A desk that plays one note at a time. A new note on it ends the last. */
const LINES = [
  "basses",
  "celli",
  "violas",
  "seconds",
  "seconds2",
  "lead",
  "lead2",
  "lead3",
  "horn1",
  "horn2",
  "trumpet1",
  "trumpet2",
  "trombone1",
  "trombone2",
  "tuba",
  "bassoon",
  "clarinet",
  "oboe",
  "flute",
] as const;
type Line = (typeof LINES)[number];
export const lineOf = (i: number): Line => LINES[i]!;

const RANGE: Record<Player, Part> = {
  violins: { low: 55, high: 93 },
  violas: { low: 48, high: 76 },
  celli: { low: 36, high: 69 },
  basses: { low: 28, high: 48 },
  flute: { low: 60, high: 93 },
  oboe: { low: 58, high: 86 },
  clarinet: { low: 50, high: 86 },
  bassoon: { low: 36, high: 67 },
  horn: { low: 41, high: 70 },
  trumpet: { low: 55, high: 82 },
  trombone: { low: 40, high: 65 },
  tuba: { low: 29, high: 50 },
  harp: { low: 28, high: 98 },
  timpani: { low: 38, high: 55 },
  cymbal: { low: 0, high: 127 },
  glock: { low: 77, high: 103 },
};

/** Where everyone sits, as the audience sees them. */
const SEAT: Record<Player, number> = {
  violins: -0.42,
  violas: 0.16,
  celli: 0.4,
  basses: 0.56,
  flute: -0.14,
  oboe: 0.08,
  clarinet: -0.2,
  bassoon: 0.18,
  horn: -0.38,
  trumpet: 0.22,
  trombone: 0.42,
  tuba: 0.52,
  harp: -0.58,
  timpani: -0.08,
  cymbal: 0.3,
  glock: -0.3,
};

/** The figure under it: which rung of the chord each step takes. */
const FIGURES: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 4, 3, 1],
  [0, 1, 2, 3, 4, 3, 2, 1],
  [0, 2, 4, 2, 1, 3, 5, 3],
  [0, 3, 1, 4, 2, 4, 1, 3],
  [0, 1, 3, 1, 2, 1, 3, 1],
];
/** Who has the tune, from the first line to the last. */
const TURNS: readonly Player[] = [
  "harp",
  "clarinet",
  "flute",
  "celli",
  "oboe",
  "horn",
  "violins",
];
/** Where each of them is happiest. */
const HEART: Partial<Record<Player, number>> = {
  harp: 74,
  clarinet: 70,
  flute: 79,
  celli: 58,
  oboe: 74,
  horn: 61,
  trumpet: 70,
  violins: 79,
};
/** Short ones, for whoever has a way of playing them. */
const SHORT: Partial<Record<Player, string>> = {
  clarinet: "stac",
  flute: "stac",
  oboe: "stac",
  celli: "spic",
  violins: "spic",
};
/** How far through it is before anybody joins the first one, 0 to 1. */
const ALONE = 0.13;
/** Pieces that belong to the ending. */
const CLOSE = 3;

export class Conductor {
  private readonly r: Rng;
  private out: Gesture[] = [];
  private key: Key;
  private home: Key;
  private now: Chord;
  /** Steps since the start, since the chord changed, and chords so far. */
  private pos = 0;
  private age = 0;
  private walked = 0;
  /** Pieces so far, and since the tune last changed hands. */
  private total = 0;
  private seated = 0;
  /** A heading was the last thing said. */
  private raised = false;
  private headings = 0;

  private readonly figure: readonly number[];
  private bed: (number | null)[] = [null, null, null, null, null];
  private brass: (number | null)[] = [null, null, null, null, null];
  private readonly held = new Map<
    Line,
    { midi: number; stream: string; vel: number; who: Player }
  >();
  private readonly moves: readonly number[];
  private tune: number;
  private who: Player = TURNS[0]!;

  constructor(
    seed: number,
    private readonly told: Told,
  ) {
    const r = (this.r = rng(seed * 2654435761));
    this.key = this.home = {
      tonic: pick(r, [2, 7, 0, 5, 10, 3, 9]),
      mode: "major",
    };
    this.now = start(this.key, r);
    this.figure = pick(r, FIGURES);
    this.moves = this.invent();
    this.tune = 72 + Math.floor(r() * 5);
  }

  /** A piece of it, and how many steps there are until the next. */
  hear(e: Stroke, steps: number): Gesture[] {
    this.out = [];
    const { pieces } = this.told;
    const through = this.total / Math.max(1, pieces - 1);
    const x = this.size(through);
    const nth = this.total - (pieces - CLOSE);
    if (nth >= 0) this.close(e, nth);
    else {
      const changed = e.opens ? this.enter(e, through) : false;
      if (changed) this.harmony(e, x);
      else if (this.age >= 8) {
        this.walked++;
        this.change(next(this.now, this.key, this.walked, this.r));
        this.harmony(e, x);
      }
      if (this.raised && e.place !== "heading") this.arrive(e, x);
      this.sing(e, steps, x);
      this.accompany(e, x);
    }
    this.total++;
    this.seated++;
    this.age += steps;
    this.pos += steps;
    return this.out.sort((a, b) => a.at - b.at);
  }

  /** How much of the orchestra is playing, 0 to 1. One of them, for a bit, and then more and more. */
  private size(through: number): number {
    if (through < ALONE) return 0;
    return 0.16 + 0.84 * Math.pow((through - ALONE) / (1 - ALONE), 1.1);
  }

  private change(c: Chord): void {
    this.now = c;
    this.age = 0;
  }

  /** A new block. Who has the tune now, and where it goes. */
  private enter(e: Stroke, through: number): boolean {
    if (e.place === "heading") {
      /* Nobody's in yet to raise the roof. */
      if (through < ALONE) return false;
      /* Up into another key, and a horn or a trumpet to say so. */
      this.home = this.key = turn(this.home, this.r);
      this.who = this.headings++ ? "trumpet" : "horn";
      this.raised = true;
      this.seated = 0;
      this.change(chord("Vsus", this.key));
      return true;
    }
    const at = Math.min(1, through / 0.7) * (TURNS.length - 1);
    const whom = TURNS[Math.floor(at)]!;
    const whose = whom !== this.who && (this.raised || this.seated >= 3);
    if (whose) {
      this.who = whom;
      this.seated = 0;
    }
    if (this.raised) {
      this.change(chord("I", this.key));
      return true;
    }
    if (this.age < 5) return false;
    this.change(
      e.place === "list"
        ? rung(e.ordinal, this.key)
        : next(this.now, this.key, ++this.walked, this.r),
    );
    return true;
  }

  // ------------------------------------------------------------------ parts

  private note(
    cue: From,
    at: number,
    who: Player,
    art: string,
    midi: number,
    vel: number,
    hold: number,
    role: Role,
    hint: Record<string, number> = {},
  ): void {
    const { low, high } = RANGE[who];
    let m = midi;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    /* The tune is what the words sound like, so it's there when they are. The
       others are a dozen people. */
    const loose = role === "lead" ? 0 : role === "bass" ? 0.006 : 0.014;
    const late = this.r() * loose;
    this.out.push({
      type: "note",
      stream: cue.stream,
      at: at + late,
      midi: m,
      vel: clamp(vel * (0.95 + 0.1 * this.r()), 0.02, 1),
      hold,
      role,
      who,
      art,
      pan: SEAT[who],
      near: 1,
      cause: cue.at,
      hint,
    });
  }

  /** A held note on a desk. Whatever that desk was holding stops, unless it's the same note. */
  private hold(
    cue: From,
    at: number,
    line: Line,
    who: Player,
    midi: number,
    vel: number,
    role: Role,
    more: Record<string, number> = {},
  ): void {
    const { low, high } = RANGE[who];
    let m = midi;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    if (role === "inner" && this.rubs(line, m)) {
      const { pcs } = this.now;
      const clear = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7]
        .map((d) => m + d)
        .find(
          (k) =>
            k >= low && k <= high && pcs.includes(pc(k)) && !this.rubs(line, k),
        );
      if (clear !== undefined) m = clear;
    }
    this.held.set(line, { midi: m, stream: cue.stream, vel, who });
    this.note(cue, at, who, "sus", m, vel, more["hold"] ?? 9, role, {
      ...more,
      line: LINES.indexOf(line),
    });
  }

  /** Would this sit a semitone from somebody who's staying? Either side of the octave counts. */
  private rubs(line: Line, m: number): boolean {
    const { pcs } = this.now;
    for (const [other, h] of this.held) {
      if (
        other === line ||
        !pcs.includes(pc(h.midi)) ||
        (line === "lead" && (other === "lead2" || other === "lead3"))
      )
        continue;
      const d = Math.abs(h.midi - m);
      if (d === 1 || d === 11 || d === 13) return true;
    }
    return false;
  }

  private drop(at: number, cue: From, ...lines: Line[]): void {
    for (const line of lines) {
      if (!this.held.delete(line)) continue;
      this.out.push({
        type: "note",
        stream: cue.stream,
        at,
        midi: 0,
        vel: 0,
        hold: 0,
        role: "inner",
        art: "off",
        pan: 0,
        near: 1,
        cause: cue.at,
        hint: { line: LINES.indexOf(line) },
      });
    }
  }

  /** The chord changed. Strings under everything, and the brass behind them when there's enough going on. */
  private harmony(e: Stroke, x: number): void {
    if (x < 0.16) return;
    const { now: c } = this;
    const t = e.at;
    const vel = 0.14 + 0.44 * x;
    const under = near(38, [c.bass], -1, 31, 44);
    const parts: Part[] = [
      { low: 45, high: 58 },
      { low: 52, high: 66 },
      { low: 57, high: 73 },
      { low: 62, high: 78 },
    ];
    const count = x < 0.24 ? 1 : x < 0.34 ? 2 : x < 0.6 ? 3 : 4;
    const notes = voice(c, parts.slice(0, Math.max(2, count)), this.bed, under);
    this.bed = [0, 1, 2, 3, 4].map((i) => notes[i] ?? null);
    const swell = { to: clamp(vel * 1.18, 0, 1), over: this.told.step * 7 };

    /* The bass: plucked while it's small, bowed when it isn't. */
    if (x > 0.34)
      this.hold(e, t, "basses", "basses", under, vel * 0.95, "bass", swell);
    else this.note(e, t, "basses", "pizz", under, 0.35 + 0.5 * x, 1, "bass");

    const desks: [Line, Player][] = [
      ["celli", "celli"],
      ["violas", "violas"],
      ["seconds", "violins"],
      ["seconds2", "violins"],
    ];
    desks.forEach(([line, who], i) => {
      const m = notes[i];
      if (m === undefined || i >= count || who === this.who)
        this.drop(t, e, line);
      else
        this.hold(
          e,
          t,
          line,
          who,
          m,
          vel * (line === "seconds2" ? 0.9 : 1),
          "inner",
          swell,
        );
    });

    /* Horns sit in the middle of the chord and nobody notices until they stop. */
    if (x > 0.48 && this.who !== "horn") {
      const h = voice(
        c,
        [
          { low: 48, high: 58 },
          { low: 53, high: 65 },
        ],
        this.brass,
        under,
      );
      this.brass = [h[0]!, h[1]!, null, null, null];
      const v = 0.14 + 0.5 * (x - 0.4);
      this.hold(e, t, "horn1", "horn", h[0]!, v, "inner", swell);
      this.hold(e, t, "horn2", "horn", h[1]!, v, "inner", swell);
    } else this.drop(t, e, "horn1", "horn2");
    /* Low brass, once it's big: they play the change and let go. */
    if (x > 0.68) {
      const b = voice(
        c,
        [
          { low: 43, high: 53 },
          { low: 48, high: 58 },
        ],
        [null, null],
        under,
      );
      const v = 0.25 + 0.3 * (x - 0.7);
      const over = this.told.step * 6;
      const go = { hold: over, to: 0.2, over };
      this.hold(e, t, "trombone1", "trombone", b[0]!, v, "inner", go);
      this.hold(e, t, "trombone2", "trombone", b[1]!, v, "inner", go);
      this.hold(e, t, "tuba", "tuba", under, v, "bass", go);
    }
    if (x > 0.28) {
      const m = near(50, c.pcs, 0, 43, 58);
      this.hold(e, t, "bassoon", "bassoon", m, 0.3 + 0.2 * x, "inner", swell);
    }
    this.settle(e, t);
    if (x > 0.55) this.drum(e, t, 0.2 + 0.34 * (x - 0.5));
  }

  /** Whoever is still holding a note of the last chord moves to the nearest one of this. */
  private settle(cue: From, t: number): void {
    const { pcs } = this.now;
    for (const [line, h] of [...this.held]) {
      if (pcs.includes(pc(h.midi))) continue;
      /* Whoever has the tune is about to play the next note of it. */
      if (line === "lead") continue;
      if (line === "lead2" || line === "lead3") this.drop(t, cue, line);
      else
        this.hold(cue, t, line, h.who, near(h.midi, pcs, -1), h.vel, "inner");
    }
  }

  /** One short note for each piece of text, under the tune, by whoever hasn't got it. */
  private accompany(e: Stroke, x: number): void {
    if (x < 0.22) return;
    const { pos } = this;
    const t = e.at;
    const vel = clamp(0.2 + 0.28 * x + (pos % 4 === 0 ? 0.08 : 0), 0.1, 0.7);
    const k = this.figure[pos % this.figure.length]!;
    if (x < 0.4 || this.who === "harp") {
      const low = this.who !== "celli" && k < 2;
      const m = this.ladder(48, 72)[k]!;
      const who = low ? "celli" : "violas";
      this.note(e, t, who, "pizz", m, vel, 0.6, "inner");
      return;
    }
    const m = this.ladder(55, 84)[k + 1]!;
    this.note(e, t, "harp", "pluck", m, vel, 1.6, "inner");
    if (x < 0.6) {
      const w = this.who === "clarinet" ? "flute" : "clarinet";
      const on = this.ladder(w === "flute" ? 74 : 62, 88)[pos % 3]!;
      this.note(e, t, w, "stac", on, vel * 0.72, 0.18, "inner");
      return;
    }
    this.note(
      e,
      t,
      "violas",
      "spic",
      this.ladder(52, 72)[k % 4]!,
      vel * 0.86,
      0.2,
      "inner",
    );
    if (x > 0.72)
      this.note(
        e,
        t,
        "celli",
        "spic",
        this.ladder(40, 55)[0]!,
        vel * 0.8,
        0.2,
        "inner",
      );
  }

  /** The chord from here to there, a note at a time. */
  private ladder(low: number, high: number): number[] {
    const out: number[] = [];
    for (let m = low; out.length < 9; m++)
      if (this.now.pcs.slice(0, 3).includes(pc(m)))
        out.push(m > high ? m - 12 : m);
    return out;
  }

  /** What the heading was for: the harp runs up to the first word after it. */
  private arrive(e: Stroke, x: number): void {
    this.raised = false;
    if (x < 0.16) return;
    const { now: c } = this;
    const vel = 0.24 + 0.24 * x;
    const up = this.ladder(near(48, [c.bass], 0, 43, 55), 90).slice(0, 5);
    up.forEach((m, i) =>
      this.note(
        e,
        e.at + 0.03 + i * 0.04,
        "harp",
        "pluck",
        m,
        vel * (0.8 + 0.05 * i),
        2,
        "color",
      ),
    );
    if (x < 0.3) return;
    const high = near(88, c.pcs, 0, 79, 98);
    this.note(e, e.at + 0.2, "glock", "hit", high, vel * 0.8, 1.5, "color");
    this.drum(e, e.at, 0.24 + 0.3 * x);
  }

  // ------------------------------------------------------------------ the tune

  /** Something short enough to come back: which way it goes, note by note. */
  private invent(): number[] {
    const { r } = this;
    const long = 7 + Math.floor(r() * 3);
    const moves: number[] = [];
    let sum = 0;
    let leapt = 0;
    for (let i = 0; i < long; i++) {
      /* Up for the first half, down for the second. A leap is made up for by step. */
      const up = i < long * 0.55 ? 0.68 : 0.3;
      let m: number;
      if (Math.abs(leapt) > 1) m = -Math.sign(leapt);
      else
        m =
          (r() < up ? 1 : -1) *
          pick(r, [1, 2, 3, 4], [6, 2, 1, i < 3 ? 1 : 0.2]);
      if (Math.abs(sum + m) > 6) m = -Math.sign(sum);
      sum += m;
      leapt = m;
      moves.push(m);
    }
    return moves;
  }

  private scale(): number[] {
    // A borrowed chord bends the scale to fit it.
    const mine = this.now.pcs;
    return scaleOf(this.key).map((p) =>
      mine.includes(p)
        ? p
        : mine.includes((p + 11) % 12) &&
            !mine.includes((p + 10) % 12) &&
            !scaleOf(this.key).includes((p + 11) % 12)
          ? (p + 11) % 12
          : p,
    );
  }

  /** These words' note. As heavy as there are letters in them. */
  private sing(e: Stroke, steps: number, x: number): void {
    const { now: c, who } = this;
    const t = e.at;
    const centre = HEART[who]! + (who === "violins" ? 5 * x - 4 : 0);
    const long = steps >= 2;
    let m: number;
    if (this.seated === 0) {
      /* A new voice takes it from about where it was, if it can reach. */
      const from = Math.abs(this.tune - centre) > 6 ? centre : this.tune;
      m = near(Math.round(from), c.pcs, 1);
    } else {
      const move = this.moves[this.total % this.moves.length]!;
      const want = along(this.tune, move, this.scale());
      /* Long notes belong to the chord. Short ones are on their way. */
      m = long || this.age === 0 ? near(want, c.pcs, Math.sign(move)) : want;
      if (m === this.tune) m = along(this.tune, Math.sign(move), this.scale());
      if (m - centre > 9) m = near(m - 7, c.pcs, -1);
      if (centre - m > 8) m = near(m + 7, c.pcs, 1);
    }
    if (long && this.rubs("lead", m))
      m =
        [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5]
          .map((d) => m + d)
          .find((k) => c.pcs.includes(pc(k)) && !this.rubs("lead", k)) ?? m;
    this.tune = m;

    const heavy = clamp((Math.log2(Math.max(1, e.chars)) - 3) / 2.6, 0, 1);
    const vel = 0.46 + 0.36 * heavy + 0.14 * x;
    const lasts = steps * this.told.step;
    const short = SHORT[who];
    if (who === "harp") this.note(e, t, who, "pluck", m, vel, 2.4, "lead");
    else if (!long && short) {
      this.drop(t, e, "lead", "lead2");
      this.note(e, t, who, short, m, vel, 0.2, "lead");
    } else {
      const shape = {
        to: clamp(vel * 1.1, 0, 1),
        over: Math.max(0.2, lasts * 0.6),
        hold: lasts + 0.05,
      };
      this.hold(e, t, "lead", who, m, vel, "lead", shape);
      /* The more there are, the more of them play it. */
      if (x > 0.62 && who === "violins")
        this.hold(
          e,
          t,
          "lead2",
          "flute",
          m < 74 ? m + 12 : m,
          vel * 0.6,
          "color",
          shape,
        );
    }
  }

  // ------------------------------------------------------------------ the end

  /** One of the last three: the project's big ending, a chord for each of them, and the last one home. */
  private close(e: Stroke, nth: number): void {
    const { step, last: meet, ring } = this.told;
    const t = e.at;
    const last = nth === CLOSE - 1;
    this.key = this.home;
    const c = chord(["bVI", "bVII", "I"][nth]!, this.key);
    this.now = c;
    const v = 0.76 + 0.1 * nth;
    const long = last ? ring : step * 8;
    const shape = {
      hold: long,
      to: clamp(v * (last ? 0.8 : 1.15), 0, 1),
      over: last ? ring : step * 4,
    };
    const under = near(last ? 36 : 38, [c.bass], -1, 31, 44);
    const notes = voice(
      c,
      [
        { low: 45, high: 58 },
        { low: 52, high: 66 },
        { low: 57, high: 73 },
        { low: 62, high: 79 },
      ],
      this.bed,
      under,
    );
    this.bed = [0, 1, 2, 3, 4].map((k) => notes[k] ?? null);
    /* Up, up, and down to where it lives. */
    const top = last
      ? near(this.tune, [c.pcs[0]!, c.pcs[1]!], -1)
      : near(this.tune + 1, c.pcs.slice(0, 3), 1, 0, 86);
    this.tune = top;
    this.who = "violins";
    const play = (
      line: Line,
      who: Player,
      midi: number,
      much: number,
      role: Role = "inner",
    ): void => this.hold(e, t, line, who, midi, v * much, role, shape);
    play("lead", "violins", top, 1.12, "lead");
    play("lead2", "flute", top < 72 ? top + 12 : top, 0.7, "color");
    play("lead3", "violins", top > 78 ? top - 12 : top + 12, 0.8, "color");
    play("basses", "basses", under, 0.95, "bass");
    play("celli", "celli", notes[0]!, 0.9);
    play("violas", "violas", notes[1]!, 0.9);
    play("seconds", "violins", notes[2]!, 0.85);
    play("oboe", "oboe", near(top - 4, c.pcs, 0, 62, 82), 0.6);
    play("clarinet", "clarinet", near(top - 9, c.pcs, 0, 57, 74), 0.6);
    play("bassoon", "bassoon", near(48, c.pcs, 0, 41, 55), 0.7);
    const h = voice(
      c,
      [
        { low: 48, high: 58 },
        { low: 53, high: 66 },
      ],
      this.brass,
      under,
    );
    this.brass = [h[0]!, h[1]!, null, null, null];
    play("horn1", "horn", h[0]!, 0.72);
    play("horn2", "horn", h[1]!, 0.72);
    const b = voice(
      c,
      [
        { low: 43, high: 54 },
        { low: 49, high: 60 },
      ],
      [null, null],
      under,
    );
    play("trombone1", "trombone", b[0]!, 0.8);
    play("trombone2", "trombone", b[1]!, 0.8);
    play("tuba", "tuba", under, 0.8, "bass");
    play("trumpet1", "trumpet", near(top - 5, c.pcs, 0, 64, 79), 0.78);
    play("trumpet2", "trumpet", near(top - 10, c.pcs, 0, 60, 74), 0.74);
    const drum = near(45, [c.pcs[0]!], 0, 39, 54);
    this.note(e, t, "timpani", "hit", drum, v * (last ? 0.8 : 0.5), 2, "bass");
    if (nth === 0) {
      /* They meet at the top. */
      const long = meet - t;
      const m = near(45, [this.key.tonic], 0, 39, 54);
      this.note(e, t, "timpani", "roll", m, v * 0.24, long, "bass", {
        to: v * 0.7,
        over: long,
      });
      this.note(e, t, "cymbal", "swell", 60, v * 0.6, long + 1.5, "color", {
        meet: meet,
      });
    }
    if (!last) return;
    this.note(e, t, "cymbal", "hit", 60, v * 0.66, 4, "color");
    const high = near(91, [c.pcs[0]!, c.pcs[2]!], 0, 79, 98);
    this.note(e, t + 0.02, "glock", "hit", high, v * 0.42, 2, "color");
    const run = this.ladder(near(48, [c.pcs[0]!], 0, 43, 54), 98);
    run.forEach((m, k) =>
      this.note(e, t + k * 0.035, "harp", "pluck", m, v * 0.62, 2.6, "color"),
    );
  }

  private drum(e: From, t: number, vel: number): void {
    const { now: c } = this;
    /* Root or fifth. A drum on the third sounds like a wrong note. */
    const m = near(45, [c.pcs[0]!, c.pcs[2] ?? c.pcs[0]!], 0, 39, 54);
    this.note(e, t, "timpani", "hit", m, vel, 2, "bass");
  }
}
