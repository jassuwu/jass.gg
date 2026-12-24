/**
 * THE CUT. One list, read by the edit (`edit.ts`) and by the soundtrack
 * (`score.ts`), so a shot that moves takes its sound with it.
 *
 * Time is beats. 150 to the minute at 60 frames a second is 24 frames a beat
 * exactly, so every cut can sit on one. Beat 8 is the first bar of the music.
 *
 * To change the film: move a `beats`, a `from` or a `cam`, and run
 * `run.md` again. To change a look, shoot that take again and nothing else.
 */
export const FPS = 60;
export const BEAT = 24;

/** A place to stand: where the middle of the frame is on the take (0..1 each
 * way), and how close. `t` is beats into the shot. */
export interface Stand {
  t: number;
  x?: number;
  y?: number;
  z?: number;
}

export type Join =
  | "cut"
  | "ring"
  | "blade"
  | "tear"
  | "cover"
  | "mosaic"
  | "through"
  | "whip"
  | "ink"
  | "flood"
  | "wash";

export interface Cut {
  id: string;
  /** First beat, and the beat after the last. */
  beats: [number, number];
  /** Seconds into the act where the shot starts. */
  from?: number;
  /** How fast the act runs. A number, or [beat into the shot, speed] keys.
   * The act itself is run at that speed, so slow is smooth. */
  speed?: number | [number, number][];
  /** Or: which second of the act is on at which beat of the shot, for an act
   * whose own moments have to land on the music. Instead of from and speed. */
  map?: [number, number][];
  cam?: Stand[];
  /** How this shot replaces the one before it, and over how many beats. */
  join?: { kind: Join; beats: number; x?: number; y?: number; a?: number };
  /** See-through where the act is not: the shot before it plays on beneath. */
  over?: boolean;
  /** Draw the hand; a number is the beat of the shot it goes away on. */
  cursor?: boolean | number;
  /** Level of the act's own sound under the music, 0 for none. */
  foley?: number;
  /** How much the frame kicks on each beat. */
  pump?: number;
  /** For the upright cut, where it needs to stand somewhere else. Without this
   * it moves a third as much: there is less room to move in. */
  tall?: { cam?: Stand[]; x?: number; y?: number };
  /** How much of its light is on, [beat, share]: what glitters or flaps in full
   * light flickers. */
  light?: [number, number][];
  /** Beats into the shot that it looks best: its frame on the contact sheet. */
  best?: number;
}

/** The film starts before the first bar: twelve beats of nothing and a slap on
 * the thirteenth, so that beat 8 is where the music starts counting. */
export const START = -4;
export const END = 120;
export const LENGTH = END - START;
/** Seconds into the film. */
export const at = (beat: number): number => ((beat - START) * BEAT) / FPS;

/** The blade: beats into the shot, and the second of the act that is on then.
 * Three strokes on three beats, eleven more in a roll of one and a quarter,
 * then nothing moves, then the sheath clicks on the eighth and it all falls.
 * The seconds are the act's own, `HIS` in `vergil-cut-shards.ts`. */
export const STROKES: [number, number][] = [
  [0, 0.05],
  [1, 0.25],
  [2, 0.41],
  [3, 0.6],
  [4, 0.95],
  [5.25, 1.18],
  [5.5, 1.24],
  [8, 2.26],
  [12, 3.9],
];

export const CUTS: Cut[] = [
  /* The plain page, for three and a half beats. A hand comes in, touches one
     word, holds, and lets go on the fifth. The act has a close-up of its own,
     so the camera leans in and then gets out of its way. */
  {
    id: "slap",
    beats: [START, 11],
    best: 13,
    map: [
      [0, 0],
      [9, 3.6],
      [12, 4.8],
      [14, 5.7],
      [15.3, 6.27],
      [17, 6.95],
    ],
    cursor: 9,
    foley: 0.3,
    pump: 0,
    cam: [
      { t: 0, z: 1 },
      { t: 5.6, z: 1 },
      { t: 8.9, z: 1.5, x: 0.36, y: 0.66 },
      { t: 10.2, z: 1 },
    ],
    tall: {
      cam: [
        { t: 0, z: 1 },
        { t: 5.6, z: 1 },
        { t: 8.9, z: 1.5, x: 0.34, y: 0.66 },
        { t: 10.2, z: 1 },
      ],
    },
  },
  /* the slap's own wave carries it in, and the lights come on at 12 */
  {
    id: "board",
    beats: [11, 16],
    best: 2.2,
    join: { kind: "ring", beats: 2, x: 0.32, y: 0.8 },
    tall: { x: 0.13, y: 0.83 },
    light: [
      [0.9, 0.5],
      [1.1, 1],
    ],
    map: [
      [0, 1.05],
      [1, 1.45],
      [5, 3.2],
    ],
    foley: 0.4,
    cam: [
      { t: 0, z: 1.12, x: 0.44 },
      { t: 1.2, z: 1 },
      { t: 6, z: 1.1 },
    ],
  },
  /* Every line on the page is a string. They light from the foot up, and on
     the seventeenth a hand comes down across all of them. */
  {
    id: "strings",
    beats: [16, 20],
    best: 2.6,
    map: [
      [0, 4.3],
      [4, 5.9],
    ],
    join: { kind: "whip", beats: 0.75, a: 0 },
    cursor: true,
    foley: 0.9,
    pump: 0,
    cam: [
      { t: 0, z: 1.24, x: 0.48, y: 0.42 },
      { t: 1.4, z: 1.24, x: 0.48, y: 0.42 },
      { t: 4, z: 1.34, x: 0.46, y: 0.6 },
    ],
  },
  {
    id: "receipt",
    beats: [20, 28],
    best: 6,
    /* the first strip comes off on the second bar */
    map: [
      [0, 7.62],
      [2, 7.8],
      [8, 8.9],
    ],
    /* down, after the hand */
    join: { kind: "whip", beats: 0.75, a: 1.5708 },
    light: [
      [0.4, 0.35],
      [2, 0.65],
      [4, 1],
    ],
    foley: 0.6,
    cam: [
      { t: 0, z: 1 },
      { t: 8, z: 1.12 },
    ],
  },
  /* and what is behind it is a wall of televisions, all looking at you */
  {
    id: "situation",
    beats: [28, 37],
    best: 7,
    /* the page is one of forty screens; they are on by the third beat */
    map: [
      [0, 0.35],
      [3, 2.35],
      [9, 5.6],
      [16, 9.4],
    ],
    /* out by the time the quilt has it covered */
    light: [
      [10.4, 1],
      [13.8, 0.04],
    ],
    join: { kind: "tear", beats: 1.5 },
    foley: 0.3,
    tall: {
      cam: [
        { t: 1.6, z: 1 },
        { t: 7, z: 1.36, x: 0.5, y: 0.46 },
      ],
    },
  },
  /* It comes out of the dark, lies flat on the fortieth, and is lit. */
  {
    id: "quilt",
    beats: [37, 42],
    best: 4.6,
    map: [
      [0, 0.1],
      [3, 1.17],
      [7, 2.55],
    ],
    over: true,
    light: [
      [2.8, 0.4],
      [4.8, 0.84],
      [5, 0.84],
      /* against the daylight */
      [5.7, 0.14],
    ],
    join: { kind: "cover", beats: 1 },
    cam: [
      { t: 0, z: 1 },
      { t: 3, z: 1 },
      { t: 7, z: 1.05, x: 0.5, y: 0.48 },
    ],
  },
  /* The only white page in it. The quilt opens on daylight, and a hand goes
     to a row and presses, and the row brings its own evening: up once, slowly,
     words of molten glass, down once, and a spark that types what was heard. */
  {
    id: "lamp",
    beats: [42, 54],
    best: 4.1,
    map: [
      [0, 0],
      [1.7, 0.3],
      [3.2, 0.92],
      /* The record says the same two lines twice. The second time is skipped,
         in one frame, while the letters are down in the glass: hurried, it
         flickers, and this is the one thing in the film that must not hurry. */
      [7.75, 2.94],
      [7.75 + 1 / BEAT, 4.7],
      [12, 6.5],
    ],
    /* a hole in the quilt, and it is daylight behind it */
    join: { kind: "through", beats: 1.5, x: 0.46, y: 0.5 },
    /* once it has pressed, it is only in the way of the words */
    cursor: 2.6,
    pump: 0,
    cam: [
      { t: 0, z: 1 },
      { t: 2.4, z: 1 },
      { t: 9, z: 1.16, x: 0.46, y: 0.72 },
      { t: 12, z: 1.3, x: 0.4, y: 0.6 },
    ],
    tall: {
      cam: [
        { t: 0, z: 1 },
        { t: 2.4, z: 1 },
        { t: 9, z: 1.06, x: 0.5, y: 0.72 },
        { t: 12, z: 1.05, x: 0.5, y: 0.6 },
      ],
    },
  },
  /* The one long breath. He would like to see what you ship, so somebody brings
     him the moon. It knocks on the fifty-sixth, on nothing but a held chord,
     and every letter he has gets up and goes to be a part of it. */
  {
    id: "drop",
    beats: [54, 64],
    best: 8,
    map: [
      [0, 0.1],
      [2, 1.34],
      [5.6, 3.6],
      [10, 5.6],
    ],
    join: { kind: "whip", beats: 0.75, a: -1.5708 },
    cursor: true,
    foley: 0.5,
    pump: 0,
    cam: [
      { t: 0, z: 1 },
      { t: 4.5, z: 1 },
      { t: 10, z: 1.5, x: 0.55, y: 0.56 },
    ],
    tall: {
      cam: [
        { t: 0, z: 1 },
        { t: 4.5, z: 1 },
        { t: 10, z: 1.4, x: 0.54, y: 0.52 },
      ],
    },
  },
  /* Time stops at the end of the strokes, and so does the music. */
  {
    id: "blade",
    beats: [64, 76],
    best: 9.6,
    map: STROKES,
    pump: 0,
    /* leaning in while nothing moves */
    cam: [
      { t: 5.25, z: 1 },
      { t: 7.9, z: 1.14, x: 0.44, y: 0.47 },
      { t: 8.3, z: 1 },
    ],
  },
  /* into the barrier on the 81st, and everything stops */
  {
    id: "subway",
    beats: [76, 83],
    best: 5.5,
    map: [
      [0, 3.4],
      [5, 5.85],
      [7, 6.6],
    ],
    join: { kind: "through", beats: 1.25, x: 0.44, y: 0.6 },
    foley: 0.4,
  },
  /* One beat of a page that is still standing. "Reduce until removing one more
     thing would break it." Then one more thing is removed, on the 84th. */
  {
    id: "collapse",
    beats: [83, 91],
    best: 7,
    map: [
      [0, 5.35],
      [1, 5.95],
      [3, 6.65],
      [8, 8.6],
    ],
    foley: 0.8,
    pump: 0,
    cam: [
      { t: 0, z: 1.45, x: 0.4, y: 0.4 },
      { t: 1, z: 1.45, x: 0.4, y: 0.4 },
      { t: 3, z: 1.16, x: 0.44, y: 0.565 },
      { t: 8, z: 1.42, x: 0.37, y: 0.645 },
    ],
  },
  /* Everybody takes a bow. Their band plays at 120, so at five quarters of its
     speed they are on the beat: up on 92, the quilt lit on 96, money on 100. */
  {
    id: "curtain",
    beats: [91, 95],
    best: 2.6,
    from: 3.5,
    speed: 1.25,
    join: { kind: "whip", beats: 0.75, a: 1.5708 },
    pump: 0,
    cam: [
      { t: 0, z: 1.18, x: 0.45, y: 0.46 },
      { t: 1, z: 1.12, x: 0.45, y: 0.46 },
      { t: 4, z: 1 },
    ],
  },
  {
    id: "company",
    beats: [95, 103],
    best: 7,
    from: 13.5,
    speed: 1.25,
    cam: [
      { t: 0, z: 1.55, x: 0.5, y: 0.6 },
      { t: 0.9, z: 1.5, x: 0.5, y: 0.6 },
      { t: 2.2, z: 1 },
      { t: 10, z: 1.16, x: 0.5, y: 0.54 },
    ],
  },
  {
    id: "flood",
    beats: [103, 113],
    best: 4,
    from: 0.6,
    join: { kind: "flood", beats: 2.5 },
    light: [
      [7, 1],
      [10, 0.55],
      [13, 0.35],
    ],
    foley: 0.6,
    cam: [
      { t: 0, z: 1 },
      { t: 4, z: 1.04 },
      /* under */
      { t: 10.6, z: 1.62, x: 0.44, y: 0.67 },
    ],
  },
  {
    id: "still",
    beats: [113, 120],
    best: 6,
    /* y: where the water stands when it starts */
    join: { kind: "wash", beats: 4, y: 0.12 },
    pump: 0,
  },
];

/**
 * The grade: how much light the finished picture keeps, [film beat, share].
 * Glitter, a wall of screens coming on and sun through water all turn over
 * faster than twice a second, and what turns only counts as a flash if it turns
 * by enough. So these are not to taste: they are the least that `flash.ts` lets
 * through at full size, and the two shapes trip over different things.
 */
export const GRADE: Record<"wide" | "tall", [number, number][]> = {
  wide: [
    [25, 1],
    [27, 0.67],
    [29, 0.67],
    [31, 0.95],
    [33, 0.98],
    [39, 0.98],
    [40, 0.81],
    [41, 0.72],
    [43, 0.72],
    [44, 0.92],
    [45, 0.86],
    [48, 0.86],
    [49, 0.88],
    [51, 0.84],
    [53, 0.8],
    [54, 0.76],
    [55, 0.78],
    [56, 0.84],
    [57, 1],
    [79, 1],
    [81, 0.87],
    [83, 0.87],
    [84, 1],
    [94, 1],
    [95, 0.87],
    [97, 0.87],
    [99, 1],
    [102, 1],
    [104, 0.79],
    [106, 0.79],
    [109, 1],
  ],
  tall: [
    [24, 1],
    [25, 0.88],
    [26, 0.77],
    [27, 0.55],
    [29, 0.55],
    [30, 0.72],
    [31, 0.92],
    [33, 0.97],
    [39, 0.97],
    [40, 0.83],
    [41, 0.76],
    [43, 0.76],
    [44, 0.9],
    [45, 0.85],
    [46, 0.8],
    [50, 0.8],
    [51, 0.85],
    [52, 0.86],
    [53, 0.82],
    [54, 0.65],
    [55, 0.65],
    [56, 0.7],
    [57, 0.84],
    [58, 1],
    [78, 1],
    [80, 0.79],
    [83, 0.79],
    [85, 0.87],
    [87, 0.79],
    [90, 0.79],
    [92, 1],
    [100, 1],
    [102, 0.87],
    [104, 0.87],
    [107, 0.92],
    [111, 0.92],
    [113, 1],
  ],
};

/** What a list of [when, how much] says at some moment, in a straight line. */
export function along(list: [number, number][], t: number): number {
  const i = list.findIndex(([when]) => when > t);
  if (i === 0) return list[0][1];
  if (i < 0) return list.at(-1)![1];
  const [[t0, v0], [t1, v1]] = [list[i - 1], list[i]];
  return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
}

/** Film frames in a shot, with what it still plays under the next one. */
export function framesOf(cut: Cut): number {
  const next = CUTS[CUTS.indexOf(cut) + 1];
  const tail = !next
    ? 0
    : next.over
      ? next.beats[1] - next.beats[0]
      : (next.join?.beats ?? 0);
  return Math.ceil((cut.beats[1] - cut.beats[0] + tail) * BEAT) + 2;
}

/** The act's speed, `t` film seconds into the shot. */
export function speedOf(cut: Cut, t: number): number {
  const s = cut.speed ?? 1;
  const b = (t * FPS) / BEAT;
  if (cut.map) {
    const { map } = cut;
    const i = Math.min(
      map.length - 1,
      Math.max(
        1,
        map.findIndex(([at]) => at > b + 1e-6),
      ),
    );
    const k = b >= map[map.length - 1][0] ? map.length - 1 : i;
    const [[b0, a0], [b1, a1]] = [map[k - 1], map[k]];
    return ((a1 - a0) / (b1 - b0)) * (FPS / BEAT);
  }
  if (typeof s === "number") return s;
  const k = s.findIndex(([at]) => at > b);
  if (k === 0) return s[0][1];
  if (k < 0) return s[s.length - 1][1];
  const [[t0, v0], [t1, v1]] = [s[k - 1], s[k]];
  return v0 + ((v1 - v0) * (b - t0)) / (t1 - t0);
}
