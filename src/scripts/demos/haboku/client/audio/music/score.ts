/**
 * The score, as data: every state is a Piece that writes one bar at a time.
 *
 * One tune holds it together. It is brushed slowly on the title screen by the shakuhachi, shouted by everybody
 * on match point, and comes home in a warmer scale when the match is over. All of it sits on D.
 *   miyako-bushi  D Eb G A Bb (C on the way up)   title, lobby, fight, final
 *   in-sen        D Eb G A C                      clutch
 *   hirajoshi     D E F A Bb                      title's koto asides
 *   yo            D E G A B                       results
 */
import type { MusicState } from "../api.ts";
import type { Drone, Drum, Strings } from "./band.ts";

export interface Note {
  /** Beat within the bar. */
  b: number;
  i: Drum | Strings | "shaku" | "sho";
  /** 0..1 */
  v: number;
  /** MIDI pitch. */
  p?: number;
  /** Beats. */
  d?: number;
  bend?: number;
  /** Starts this many semitones off and slides in. */
  slide?: number;
  /** shaku: one breath. */
  line?: { b: number; d: number; p: number; v?: number }[];
  breath?: number;
  fall?: number;
  /** sho */
  chord?: readonly number[];
}

export interface Piece {
  bpm: number;
  beats: number;
  /** Where the off-beat sixteenth sits: 0.5 straight, 0.66 triplet. */
  swing: number;
  /** One may leave on a multiple of this many beats. */
  leave: number;
  gain: number;
  /** Seconds the old piece takes to fade once the new one has begun. */
  tail: number;
  drone?: Drone;
  bar(n: number): Note[];
}

export type Rnd = () => number;
export type Playing = Exclude<MusicState, "silence">;

// ------------------------------------------------------------ notation

const STEP: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};
export function midi(name: string): number {
  const m = /^([A-G])(b?)(\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + STEP[m[1]] - (m[2] ? 1 : 0);
}

/** Sixteenths. X accent, x stroke, o ghost, 2 a pair of thirty-seconds, . rest. */
export function drum(i: Drum, pattern: string, v = 1, from = 0): Note[] {
  const out: Note[] = [];
  const p = pattern.replaceAll(" ", "");
  for (let s = 0; s < p.length; s++) {
    const c = p[s];
    const b = from + s / 4;
    if (c === "X") out.push({ b, i, v });
    else if (c === "x") out.push({ b, i, v: v * 0.76 });
    else if (c === "o") out.push({ b, i, v: v * 0.5 });
    else if (c === "2")
      out.push({ b, i, v: v * 0.6 }, { b: b + 0.125, i, v: v * 0.74 });
  }
  return out;
}

/** Sixteenths: a note name, with ! accent, ' ghost, ~ leans on the string, / slides in. "-" holds, "." rests. */
export function line(
  i: Strings,
  text: string,
  v = 0.8,
  up = 0,
  from = 0,
): Note[] {
  const out: Note[] = [];
  text
    .trim()
    .split(/\s+/)
    .forEach((tok, s) => {
      if (tok === "-") {
        if (out.length)
          out[out.length - 1].d = (out[out.length - 1].d ?? 0.25) + 0.25;
        return;
      }
      if (tok === ".") return;
      const m = /^([A-G]b?\d)([!'~/]*)$/.exec(tok);
      if (!m) throw new Error(`bad token ${tok}`);
      const f = m[2];
      const n: Note = {
        b: from + s / 4,
        i,
        p: midi(m[1]) + up,
        v: v * (f.includes("!") ? 1.18 : f.includes("'") ? 0.6 : 1),
      };
      if (f.includes("~")) n.bend = 1;
      if (f.includes("/")) n.slide = -2;
      out.push(n);
    });
  return out;
}

const pick = <T>(r: Rnd, a: readonly T[]): T =>
  a[Math.floor(r() * a.length) % a.length];
/** Bar `n` of a multi-bar pattern written as one string per bar. */
const at = <T>(a: readonly T[], n: number): T =>
  a[((n % a.length) + a.length) % a.length];

/** The empty strings of a shamisen never quite stop: fill some rests with quiet open D and A. */
function sympathetic(notes: Note[], r: Rnd, chance: number): Note[] {
  const busy = new Set(notes.map((n) => Math.round(n.b * 4)));
  const out = [...notes];
  for (let s = 1; s < 16; s++) {
    if (!busy.has(s) && busy.has(s - 1) && r() < chance)
      out.push({ b: s / 4, i: "shamisen", p: s % 4 === 2 ? 57 : 50, v: 0.42 });
  }
  return out;
}

// ------------------------------------------------------------ fight: drums, and somebody angry with three strings

const GROOVES = [
  {
    odaiko: ["X... ..X. ..X. ....", "X... ..X. ..X. X.x."],
    nagado: ["..x. x... x..x ..xx", "..x. x... x..x .xXX"],
    shime: ["Xoox ooXo oXoo XoXo", "Xoox ooXo oXoo XxXx"],
    ka: [".... X... .... X...", ".... X... .... X..x"],
  },
  {
    odaiko: ["X..X ..X. X... X...", "X..X ..X. X.X. X.XX"],
    nagado: [".xx. xx.x .xx. .xx.", ".xx. xx.x .x.x .x.."],
    shime: ["XooX ooXo XoXo XooX", "XooX ooXo XoXo 2o2o"],
    ka: [".... .... x... ..x.", ".... .... x..x ..x."],
  },
  {
    odaiko: ["X.X. .... X.X. ....", "X.X. ..X. X.X. .X.X"],
    nagado: [".... X.xx .... X.xx", ".... X.x. .x.x X.xx"],
    shime: ["oXoX oXoX oXoX oXoX", "oXoX oXoX oXoX XXXX"],
    ka: ["x... x... x... x...", "x... x... x..x x.x."],
  },
] as const;

const RIFFS_LOW = [
  [
    "D3! . D3 A3 . D3 Bb3 A3 D3! . D3 A3 G3 . Eb3 .",
    "D3! . D3 A3 . D3 C4 D4 Bb3! A3 G3 Eb3 D3 . D3 .",
  ],
  [
    "D3! D3 . D3 A3! . G3 A3 . D3 Bb3! . A3 G3 Eb3 .",
    "D3! D3 . D3 A3! . C4 . D4! . Bb3 A3 . G3 Eb3 D3",
  ],
  [
    "D4! . D3 D3 C4 . D3 A3 . D3 Bb3! . A3 . D3 D3",
    "G3! . D3 D3 A3 . D3 G3 . Eb3! . D3 Eb3 G3 A3 .",
  ],
] as const;
const RIFFS_HIGH = [
  [
    "A4! . A4 Bb4 A4 . G4 Eb4 D4! . Eb4 G4 A4 . . .",
    "D5!/ . D5 Eb5 D5 C5 A4 . Bb4! A4 G4 Eb4 D4 . D4 D4",
  ],
  [
    "D5! D5 . A4 . A4 Bb4 A4 G4! G4 . Eb4 . Eb4 G4 .",
    "A4! A4 . G4 . Eb4 G4 A4 Bb4! . A4 G4 Eb4 . D4 .",
  ],
  [
    "G4! . A4 . Bb4! . A4 G4 A4! . D4 D4 A4 . D4 D4",
    "C5! . D5 . Eb5! . D5 Bb4 A4!/ . . G4 Eb4 G4 D4 .",
  ],
] as const;

function fight(r: Rnd): Piece {
  let groove = pick(r, GROOVES);
  let low = pick(r, RIFFS_LOW);
  let high = pick(r, RIFFS_HIGH);
  const first = r() < 0.5 ? 0 : 2;
  return {
    bpm: 148,
    beats: 4,
    swing: 0.5,
    leave: 4,
    gain: 0.72,
    tail: 0.6,
    drone: { notes: [38, 45], g: 0.1, cutoff: 240 },
    bar(n) {
      const f = (n + first) % 16;
      if (f === 0 && n) {
        groove = pick(r, GROOVES);
        low = pick(r, RIFFS_LOW);
        high = pick(r, RIFFS_HIGH);
      }
      const drums = (v = 1) => [
        ...drum("odaiko", at(groove.odaiko, n), 0.95 * v),
        ...drum("nagado", at(groove.nagado, n), 0.78 * v),
        ...drum("shime", at(groove.shime, n), 0.74 * v),
        ...drum("ka", at(groove.ka, n), 0.74 * v),
      ];
      const root: Note[] = [{ b: 0, i: "biwa", p: 38, v: 0.85 }];
      if (f < 2) return [...drums(0.84), ...root];
      if (f < 6)
        return [
          ...drums(0.9),
          ...root,
          ...sympathetic(line("shamisen", at(low, f), 0.8), r, 0.3),
        ];
      if (f < 8) {
        // The strings step back: odaiko asks, the small drums answer.
        return f === 6
          ? [
              ...drum("odaiko", "X..X..X. .... ....", 1),
              ...drum("nagado", ".... .... X.xX xXxX", 0.85),
              ...drum("shime", ".... .... XxXx XxXx", 0.76),
            ]
          : [
              ...drum("odaiko", "X..X..X. X... ....", 1),
              ...drum("nagado", ".... .... ..XX XXXX", 0.9),
              ...drum("shime", ".... .... ..Xx 2222", 0.78),
              { b: 2, i: "kane", v: 0.8 },
            ];
      }
      if (f < 12) {
        const up: Note[] = [
          ...drums(),
          ...root,
          ...sympathetic(line("shamisen", at(high, f), 0.84), r, 0.35),
          ...drum("kane", "X... X... X... X.o.", 0.62),
        ];
        if (f === 10)
          up.push({
            b: 0,
            i: "shaku",
            v: 0.95,
            breath: 0.8,
            fall: 3,
            line: [
              { b: 0, d: 0.5, p: midi("A5") },
              { b: 0.5, d: 2.2, p: midi("Bb5") },
            ],
          });
        return up;
      }
      if (f < 14)
        return [
          ...drums(),
          ...root,
          { b: 2, i: "biwa", p: f === 13 ? 39 : 45, v: 0.8 },
          ...line("shamisen", at(low, f), 0.84),
          ...line("shamisen", at(low, f), 0.4, 12),
        ];
      return f === 14
        ? [
            ...drum("odaiko", "X... X... X... X...", 0.95),
            ...drum("shime", "XoXo XoXo XxXx XxXx", 0.74),
            ...line(
              "shamisen",
              "D4! . D4 . Eb4! . Eb4 . G4! . G4 . A4! . A4 .",
              0.82,
            ),
            ...root,
          ]
        : [
            ...drum("odaiko", "X.X. X.X. XXXX X...", 0.95),
            ...drum("nagado", "x.x. x.x. xxxx X.XX", 0.9),
            ...drum("shime", "XxXx XxXx 2222 X...", 0.76),
            ...line(
              "shamisen",
              "Bb4! Bb4 Bb4 Bb4 A4! A4 A4 A4 G4! Eb4 G4 Eb4 D4! . . .",
              0.84,
            ),
          ];
    },
  };
}

// ------------------------------------------------------------ clutch: two people, one heartbeat

function clutch(r: Rnd): Piece {
  const ticks = ["x.o. x.o. x.o. x.oo", "x.o. x.oo x.o. xoxo"];
  const stabs = [
    "Eb5! . . . . . . . . . . . D5 . . .",
    ". . . . . . A4! . . Eb5! . . . . . .",
    "D5! . . Eb5! . . . . . . . . . . C5 A4",
  ];
  return {
    bpm: 168,
    beats: 4,
    swing: 0.5,
    leave: 2,
    gain: 0.85,
    tail: 0.5,
    drone: { notes: [38, 39, 50], g: 0.13, cutoff: 210 },
    bar(n) {
      const f = n % 8;
      const heat = Math.min(1, n / 20);
      const out: Note[] = [
        // Lub-dub.
        { b: 0, i: "odaiko", v: 0.72 + 0.2 * heat },
        { b: 0.5, i: "odaiko", v: 0.95 },
        ...drum("ka", at(ticks, n), 0.66 + 0.2 * heat),
      ];
      if (n >= 8 || f >= 4)
        out.push(
          ...drum(
            "shime",
            f % 2 ? "oooo oooo ooxo xxXX" : "oooo oooo oooo ooxo",
            0.6 + 0.2 * heat,
          ),
        );
      if (n >= 8)
        out.push(
          { b: 2, i: "odaiko", v: 0.7 },
          { b: 2.5, i: "odaiko", v: 0.86 },
        );
      if (f === 1 || f === 5) out.push(...line("koto", pick(r, stabs), 0.8));
      if (f === 2 || f === 3) {
        // One string, bowed by sheer nerves: tremolo a half step above home, then home.
        const p = f === 2 ? "Eb4" : "D4";
        for (let s = 0; s < 16; s++)
          out.push({
            b: s / 4,
            i: "shamisen",
            p: midi(p),
            v: 0.38 + (f === 2 ? s : 15 - s) * 0.02 + 0.1 * heat,
          });
      }
      if (f === 6)
        out.push({
          b: 0,
          i: "shaku",
          v: 0.85,
          breath: 0.92,
          fall: 4,
          line: [{ b: 0, d: 3.5, p: midi("Eb5") }],
        });
      if (f === 7)
        out.push(...drum("nagado", ".... .... x.xx XXXX", 0.7 + 0.15 * heat), {
          b: 2,
          i: "biwa",
          p: 39,
          v: 0.85,
        });
      if (f === 0)
        out.push(
          { b: 0, i: "biwa", p: 38, v: 0.9 },
          { b: 0, i: "chiki", v: 0.7 },
        );
      return out;
    },
  };
}

export const PIECES: Record<Playing, (r: Rnd) => Piece> = { fight, clutch };

// ------------------------------------------------------------ getting from one to the next

const HOT: Partial<Record<MusicState, number>> = { fight: 2, clutch: 2 };

/** A drum fill for the last `beats` beats before the change. Beats count from the start of the fill. */
export function fill(beats: number, to: MusicState): Note[] {
  const heat = HOT[to] ?? 0;
  const whole = Math.floor(beats + 1e-6);
  const lead = beats - whole;
  const out: Note[] = [];
  if (!heat) {
    // Winding down: the drum slows to a stop by itself.
    [0, 0.5, 1.25, 2.25, 3.5]
      .filter((b) => b < beats - 0.3)
      .forEach((b, i) => out.push({ b, i: "nagado", v: 0.72 - i * 0.11 }));
    if (to === "silence")
      out.push({ b: Math.max(0, beats - 0.01), i: "odaiko", v: 0.7 });
    return out;
  }
  const cells: Record<
    number,
    readonly [nagado: string, shime: string, odaiko: string]
  > = {
    1: ["XxXX", "xxXX", "X..."],
    2: ["x.xx", "xoxx", "X.X."],
    3: ["x.x.", "xoxo", "X..."],
    4: ["..x.", "xo.o", "X..."],
  };
  for (let i = whole; i > 0; i--) {
    const [n, s, o] = cells[Math.min(i, 4)];
    const b = lead + whole - i;
    const v = 0.95 - 0.09 * (i - 1);
    out.push(
      ...drum("nagado", heat > 1 && i === 1 ? "XX22" : n, 0.9 * v, b),
      ...drum("shime", s, 0.76 * v, b),
    );
    if (heat > 1) out.push(...drum("odaiko", o, 0.95 * v, b));
  }
  if (!whole) out.push(...drum("nagado", "x", 0.7, Math.max(0, beats - 0.25)));
  else if (heat === 1)
    out.push(...drum("hyoshigi", "x.x.", 0.6, lead + whole - 1));
  return out;
}

/** What lands on the first beat of the new piece. */
export function arrival(to: MusicState): Note[] {
  const heat = HOT[to] ?? 0;
  if (!heat) return [];
  const out: Note[] = [
    { b: 0, i: "odaiko", v: 1 },
    { b: 0, i: "kane", v: heat > 1 ? 0.95 : 0.7 },
  ];
  if (heat > 2) out.push({ b: 0, i: "nagado", v: 1 });
  return out;
}
