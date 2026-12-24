/**
 * THE TUNE. Written for this and nothing else, by hand, as numbers.
 *
 * It is four bars long and it is about a bow. The first bar climbs three small
 * stairs and reaches for something; the second drops its shoulders and shrugs.
 * The third climbs the same stairs and reaches higher, and the fourth comes
 * down again and gets home. All four have one rhythm, so it can be hummed after
 * one hearing: short short short LONG, short LONG.
 *
 *   4.0   the stairs, alone on the board         kalimba asks
 *   6.0   the shrug, as the cat walks on         sitar answers
 *   8.0   the higher reach, under the names      kalimba and piano ask
 *  10.0   home, with the printer                 harp answers
 *  12.0   the stairs in the minor, half speed    the eye; a new key is coming
 *  14.0   the higher reach, everybody            up a whole tone, at the quilt
 *  16.0   home, everybody, in money
 *  18.0   ta, ta, TA: the first bow
 *  20.0   the stairs again, small; their last note IS the second bow
 *  22.0   the way home at half speed, and it stops one note short
 *
 * The note it stops on wants the next one badly, and that is where the sword
 * comes down. The next one is played at 29.5, when the lights are back up.
 *
 * Pure data: no sound in here and no page. The band plays it and the picture
 * presses the same keys, so an eye and an ear cannot disagree.
 */
import { CUE } from "./cues";

/** A sixteenth, in seconds. */
export const STEP = 0.125;

/** Who is playing. The index is `Hit.voice`. */
export const VOICE = { kalimba: 0, piano: 1, sitar: 2, harp: 3 } as const;
type VoiceId = 0 | 1 | 2 | 3;

export interface Hit {
  /** Seconds into the show. */
  at: number;
  /** An index into `KEYS`, in demos/board/keys.ts. */
  key: number;
  /** Seconds the key is held. */
  dur: number;
  /** 0 to 1. */
  force: number;
  voice: VoiceId;
}
export interface Note extends Hit {
  /** Undefined for the drumming, which is only keys. */
  midi?: number;
}

/* ---- the board ---- */

/* Where each row of `KEYS` starts. One row to a voice, so the four of them
   travel the board as four lines, and the space bar is the left foot. */
const ROW = [28, 43, 57, 13] as const;
export const SPACE = 74;
/* The tune only ever uses these steps above its home note, so each can have a
   key of its own and a climb is a climb: one key to the right per stair. */
const LADDER = [0, 2, 3, 4, 5, 6, 7, 9, 11, 12, 14, 16];

const notes: Note[] = [];

/* ---- the phrases: [steps above home, sixteenths] ---- */

type Phrase = readonly (readonly [number, number])[];
const STAIRS: Phrase = [
  [4, 2],
  [5, 2],
  [6, 2],
  [7, 4],
  [12, 2],
  [9, 4],
];
const SHRUG: Phrase = [
  [7, 2],
  [4, 2],
  [0, 2],
  [2, 4],
  [4, 2],
  [2, 4],
];
const REACH: Phrase = [
  [4, 2],
  [5, 2],
  [6, 2],
  [7, 4],
  [12, 2],
  [16, 4],
];
const HOME: Phrase = [
  [14, 2],
  [12, 2],
  [9, 2],
  [7, 4],
  [11, 2],
  [12, 4],
];
const LURK: Phrase = [
  [3, 4],
  [5, 4],
  [6, 4],
  [7, 4],
];
const TADA: Phrase = [
  [7, 2],
  [7, 2],
  [12, 8],
];
const ALMOST: Phrase = [
  [14, 4],
  [12, 4],
  [9, 4],
  [7, 4],
  [11, 8],
];

/** `home` is the midi note of step 0; `force` runs from the first to the last. */
function say(
  voice: VoiceId,
  at: number,
  home: number,
  phrase: Phrase,
  force: readonly [number, number],
): void {
  let t = at;
  phrase.forEach(([step, len], i) => {
    const k = i / Math.max(1, phrase.length - 1);
    notes.push({
      at: t,
      key: ROW[voice] + 1 + LADDER.indexOf(step),
      dur: len * STEP - 0.03,
      force: force[0] + (force[1] - force[0]) * k,
      voice,
      midi: home + step,
    });
    t += len * STEP;
  });
}

/** A run along one row, a key at a time. */
function run(
  voice: VoiceId,
  at: number,
  gap: number,
  midis: readonly number[],
  from: number,
  way: 1 | -1,
  force: readonly [number, number],
): void {
  midis.forEach((midi, i) => {
    const k = i / (midis.length - 1);
    notes.push({
      at: at + i * gap,
      key: ROW[voice] + from + way * i,
      dur: gap,
      force: force[0] + (force[1] - force[0]) * k,
      voice,
      midi,
    });
  });
}

/** The left foot. */
function foot(
  force: number,
  ...steps: readonly (readonly [number, number])[]
): void {
  for (const [at, midi] of steps)
    notes.push({ at, key: SPACE, dur: 0.2, force, voice: VOICE.piano, midi });
}

/** Two hands drumming, from the outside of the board in. */
function drum(
  from: number,
  to: number,
  force: readonly [number, number],
): void {
  const n = Math.round((to - from) / (STEP / 2));
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    const voice = ((i * 3 + (i >> 2)) % 4) as VoiceId;
    const reach = 1 + Math.floor(k * 3) + ((i * 5) % 3);
    const col = i % 2 ? 13 - reach : reach;
    notes.push({
      at: from + (i * STEP) / 2,
      /* The ninth key along is under the last long note, and stays down. */
      key: ROW[voice] + (col === 9 ? 10 : col),
      dur: 0.05,
      force: force[0] + (force[1] - force[0]) * k * k,
      voice,
    });
  }
}

const { kalimba, piano, sitar, harp } = VOICE;
const C = 72;
const D = 74;

drum(CUE.roll, CUE.rise, [0.16, 0.85]);

say(kalimba, 4, C, STAIRS, [0.7, 0.85]);
foot(0.6, [4, 48], [5, 52], [5.5, 53]);

say(sitar, 6, C, SHRUG, [0.7, 0.6]);
foot(0.6, [6, 45], [7, 50], [7.5, 43]);

say(kalimba, 8, C, REACH, [0.7, 0.95]);
say(piano, 8, C - 12, REACH, [0.45, 0.65]);
foot(0.65, [8, 48], [9, 46], [9.5, 45]);

say(harp, 10, C, HOME, [0.8, 0.8]);
say(kalimba, 10, C, HOME, [0.6, 0.7]);
say(piano, 10, C - 12, HOME, [0.55, 0.6]);
foot(0.7, [10, 50], [11, 43], [11.5, 48]);

say(sitar, 12, D - 12, LURK, [0.45, 0.8]);
say(piano, 12, D - 24, LURK, [0.4, 0.7]);
run(harp, 13.5, STEP / 2, [69, 71, 73, 76, 79, 81, 83, 85], 3, 1, [0.25, 0.75]);

for (const [at, phrase, force] of [
  [14, REACH, [0.9, 1]],
  [16, HOME, [0.95, 1]],
  [18, TADA, [0.8, 1]],
  [22, ALMOST, [0.85, 1]],
] as const) {
  say(harp, at, D, phrase, force);
  say(kalimba, at, D, phrase, force);
  say(piano, at, D - 12, phrase, force);
  say(sitar, at, D - 12, phrase, force);
}
foot(1, [14, 50], [15, 48], [15.5, 47], [16, 52], [17, 45], [17.5, 50]);
foot(1, [18, 45], [18.25, 45], [18.5, 38]);

/* The hat comes off, and goes back on. */
run(harp, 18.75, STEP, [86, 81, 78, 74, 69, 66], 9, -1, [0.6, 0.35]);
foot(0.5, [19.5, 45], [19.75, 45]);

say(kalimba, 20, D, STAIRS, [0.55, 1]);
say(harp, 20, D, STAIRS, [0.35, 1]);
say(piano, 21.5, D - 12, [[9, 4]], [1, 1]);
say(sitar, 21.5, D - 12, [[9, 4]], [1, 1]);
foot(0.55, [20, 50], [21, 54]);
foot(1, [21.5, 43], [22, 46], [22.5, 45], [23, 44], [23.5, 45], [24, 33]);
drum(24.125, CUE.cut, [0.3, 1]);

/** Everything the board plays, in order. */
export const NOTES: readonly Note[] = notes.sort((a, b) => a.at - b.at);
export const HITS: Hit[] = NOTES.map(({ at, key, dur, force, voice }) => ({
  at,
  key,
  dur,
  force,
  voice,
}));

/* ---- what is played round it, and not by the board ---- */

/** The right hand, on the off beats: [bar, how hard, the bar's three chords]. */
export const PAH: readonly (readonly [
  number,
  number,
  readonly (readonly number[])[],
])[] = [
  [
    4,
    0.25,
    [
      [64, 67, 72],
      [64, 67, 70],
      [65, 69, 72],
    ],
  ],
  [
    6,
    0.4,
    [
      [64, 67, 72],
      [66, 69, 72],
      [65, 67, 71],
    ],
  ],
  [
    8,
    0.45,
    [
      [64, 67, 72],
      [64, 67, 70],
      [64, 67, 73],
    ],
  ],
  [
    10,
    0.5,
    [
      [66, 69, 72],
      [65, 67, 71],
      [64, 67, 72],
    ],
  ],
  [
    14,
    0.8,
    [
      [66, 69, 74],
      [66, 69, 72],
      [66, 69, 75],
    ],
  ],
  [
    16,
    0.8,
    [
      [68, 71, 74],
      [67, 69, 73],
      [66, 69, 74],
    ],
  ],
  [
    20,
    0.35,
    [
      [66, 69, 74],
      [66, 69, 72],
    ],
  ],
];
/** Where in the bar those three fall, in sixteenths. */
export const OFF = [4, 10, 14];

/**
 * The brass: [when, how long, the chord, top note first]. The top line is the
 * tune, so it is a section of players and not a cushion.
 */
export const BRASS: readonly (readonly [number, number, readonly number[]])[] =
  [
    [14, 0.2, [66, 62, 57]],
    [14.25, 0.2, [67, 62, 58]],
    [14.5, 0.2, [68, 62, 59]],
    [14.75, 0.42, [69, 66, 60]],
    [15.25, 0.2, [74, 69, 66, 60]],
    [15.5, 0.46, [78, 75, 69, 63]],
    [16, 0.2, [76, 71, 68, 62]],
    [16.25, 0.2, [74, 71, 68, 64]],
    [16.5, 0.2, [71, 68, 64, 62]],
    [16.75, 0.42, [69, 67, 61, 57]],
    [17.25, 0.2, [73, 69, 67, 64]],
    [17.5, 0.42, [74, 69, 66, 62]],
    [18, 0.15, [69, 67, 64, 61]],
    [18.25, 0.15, [69, 67, 64, 61]],
    [18.5, 0.8, [74, 69, 66, 62]],
    [21.5, 0.46, [71, 67, 62, 59]],
    [22, 0.46, [76, 70, 67, 62]],
    [22.5, 0.46, [74, 69, 66, 62]],
    [23, 0.46, [71, 68, 64, 62]],
    [23.5, 0.46, [69, 67, 64, 62]],
    [24, 1.1, [73, 69, 67, 64]],
  ];

/** Under the last walk home, something has to be running. From 22.0. */
export const ARPS = [
  79, 82, 86, 82, 78, 81, 86, 81, 80, 83, 86, 83, 81, 86, 88, 86,
];

/** What each name rings as it lands, from `CUE.names`, on the eighths. The last
 * lands with the eye, in the eye's key. */
export const GLASS = [94, 91, 97, 93, 90, 93, 96, 98, 95, 91, 96, 91, 86];

/** The money, on the sixteenths from `CUE.coins`: how far up the scale. */
export const COINS = [
  0, 2, 4, 3, 5, 7, 6, 8, 10, 9, 7, 8, 10, 9, 11, 10, 8, 10, 11, 12,
];
/** Bright, and never wrong: the subway's own ladder. */
export const PENT = [0, 2, 4, 7, 9];
/** Home, by the clock. A coin the reader throws is in the key of the moment. */
export const homeAt = (at: number): number => (at < CUE.quilt - 0.5 ? C : D);

/** The note it all stopped short of. */
export const LAST = D + 12;
