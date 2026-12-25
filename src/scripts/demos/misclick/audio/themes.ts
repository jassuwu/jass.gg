// One theme per mode. Patterns are strings, one character per step: '.' is a rest, 1-9 is how hard.
// Bass lines are scale degrees above the chord, with '-' for "still ringing". Pitches are never written down
// as notes, so any line works in any key.

import type { Mode } from "../sim/types";
import type { Key } from "./theory";

export type Tune = Mode;

export interface Theme extends Key {
  bpm: number;
  /** Steps in a bar and in a beat. */
  steps: number;
  beat: number;
  /** How late every second step falls, 0..0.34 of a step. */
  swing: number;
  /** Chord roots as degrees, one per bar. */
  chords: readonly (readonly number[])[];
  kick: readonly string[];
  snare: readonly string[];
  hat: readonly string[];
  bass: readonly string[];
  stab: readonly string[];
  /** Where the lead may speak. */
  lead: readonly string[];
  bassTone: "round" | "growl" | "twang" | "reese";
  stabTone: "glass" | "tine" | "brass";
  leadTone: "stepper" | "pluck" | "whistle" | "glass";
  /** Notes in a stab, as degrees above the chord. */
  voicing: readonly number[];
  level: number;
}

const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10],
  SPANISH = [0, 1, 4, 5, 7, 8, 10];

export const THEMES: Record<Tune, Theme> = {
  // Heavy, low, half-time. Something large going round on a chain.
  flail: {
    root: 38,
    scale: PHRYGIAN,
    bpm: 116,
    steps: 16,
    beat: 4,
    swing: 0.12,
    level: 1,
    chords: [
      [0, 0, 0, 1],
      [0, 0, 5, 1],
      [0, 1, 0, 6],
    ],
    kick: ["9..5..8...7.....", "9..5..8..57...5.", "9.....8...7..5.."],
    snare: ["........9.......", "........9.....3."],
    hat: ["5.3.5.3.5.3.5.33", "5.335.3.5.335.3."],
    bass: [
      "0 - . 0 - . 0 . . . 0 - 1 - 0 .",
      "0 - . 0 . . 7 - 0 . . 0 - . 1 .",
      "0 . 0 . . 0 . . 4 - 3 - 1 - 0 .",
    ],
    stab: ["...7..6.........", "......7......5.."],
    lead: ["x.x..x..x..x..x.", "x..x..x..x..x.x."],
    bassTone: "growl",
    stabTone: "brass",
    leadTone: "stepper",
    voicing: [0, 4, 7],
  },
};
