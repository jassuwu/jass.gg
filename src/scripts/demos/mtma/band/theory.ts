import { pick, type Rng } from "./rng";

/** Keys, chords, and getting from one to the next without anybody jumping. */
export type Mode = "major" | "minor";

export interface Key {
  /** 0-11, C is 0. */
  readonly tonic: number;
  readonly mode: Mode;
}

/** What a chord is doing in the sentence: at home, on the way, or wanting to go home. */
export type Pull = "home" | "away" | "back";

export interface Chord {
  readonly name: string;
  /** Pitch classes, the root first. The first three are the triad. */
  readonly pcs: readonly number[];
  readonly bass: number;
  readonly pull: Pull;
}

export const pc = (midi: number): number => ((Math.round(midi) % 12) + 12) % 12;

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
export const scaleOf = (k: Key): readonly number[] =>
  (k.mode === "major" ? MAJOR : MINOR).map((x) => (x + k.tonic) % 12);

/** Semitones over the tonic: root, then the rest of the chord, then what's in the bass. */
const BOOK: Record<
  string,
  readonly [pcs: readonly number[], bass: number, pull: Pull]
> = {
  I: [[0, 4, 7], 0, "home"],
  I6: [[0, 4, 7], 4, "home"],
  I64: [[0, 4, 7], 7, "back"],
  Iadd9: [[0, 4, 7, 2], 0, "home"],
  ii: [[2, 5, 9], 2, "away"],
  ii7: [[2, 5, 9, 0], 2, "away"],
  ii6: [[2, 5, 9], 5, "away"],
  iii: [[4, 7, 11], 4, "home"],
  IV: [[5, 9, 0], 5, "away"],
  IVadd9: [[5, 9, 0, 7], 5, "away"],
  IV6: [[5, 9, 0], 9, "away"],
  iv: [[5, 8, 0], 5, "away"],
  V: [[7, 11, 2], 7, "back"],
  V7: [[7, 11, 2, 5], 7, "back"],
  V6: [[7, 11, 2], 11, "back"],
  V43: [[7, 11, 2, 5], 2, "back"],
  Vsus: [[7, 0, 2], 7, "back"],
  vi: [[9, 0, 4], 9, "home"],
  vi7: [[9, 0, 4, 7], 9, "home"],
  bVI: [[8, 0, 3], 8, "away"],
  bVII: [[10, 2, 5], 10, "back"],
  bIII: [[3, 7, 10], 3, "away"],
  // The minor ones, over the same tonic.
  i: [[0, 3, 7], 0, "home"],
  i6: [[0, 3, 7], 3, "home"],
  iadd9: [[0, 3, 7, 2], 0, "home"],
  mIV: [[5, 8, 0], 5, "away"],
  mVI: [[8, 0, 3], 8, "home"],
  mVII: [[10, 2, 5], 10, "back"],
  mIII: [[3, 7, 10], 3, "home"],
  mV: [[7, 10, 2], 7, "back"],
  open: [[0, 7], 0, "home"],
};

export function chord(name: string, key: Key): Chord {
  const [pcs, bass, pull] = BOOK[name]!;
  return {
    name,
    pcs: pcs.map((x) => (x + key.tonic) % 12),
    bass: (bass + key.tonic) % 12,
    pull,
  };
}

/** What tends to follow what. A sentence walks along these until it ends. */
const NEXT: Record<Mode, Record<string, readonly [string, number][]>> = {
  major: {
    I: [
      ["vi", 3],
      ["IVadd9", 3],
      ["iii", 1.5],
      ["ii7", 1.5],
      ["V6", 2],
      ["I6", 1],
    ],
    Iadd9: [
      ["vi", 3],
      ["IVadd9", 3],
      ["iii", 1.5],
      ["V6", 2],
    ],
    I6: [
      ["IV", 3],
      ["ii7", 2],
      ["IVadd9", 2],
    ],
    iii: [
      ["vi", 3],
      ["IV", 3],
    ],
    vi: [
      ["IV", 3],
      ["ii7", 2],
      ["I6", 1.5],
      ["iii", 1],
    ],
    vi7: [
      ["IV", 3],
      ["ii7", 2],
    ],
    IV: [
      ["Vsus", 2],
      ["V", 2],
      ["I6", 1.5],
      ["ii7", 1],
    ],
    IVadd9: [
      ["Vsus", 2],
      ["V", 2],
      ["I6", 1.5],
      ["ii7", 1],
      ["iv", 0.4],
    ],
    IV6: [
      ["V", 2],
      ["ii7", 1],
    ],
    iv: [
      ["I6", 1],
      ["Vsus", 1],
    ],
    ii: [
      ["V", 3],
      ["Vsus", 2],
    ],
    ii6: [
      ["V", 3],
      ["Vsus", 2],
    ],
    ii7: [
      ["V", 2],
      ["Vsus", 3],
    ],
    Vsus: [
      ["V", 4],
      ["vi", 0.6],
    ],
    V: [
      ["vi", 2.4],
      ["I6", 1.6],
      ["IV6", 1],
    ],
    V7: [
      ["vi", 2],
      ["I6", 1],
    ],
    V6: [
      ["vi", 2],
      ["I", 1.5],
    ],
    V43: [
      ["I6", 2],
      ["vi", 1],
    ],
    I64: [["V", 1]],
  },
  minor: {
    i: [
      ["mVI", 3],
      ["mIV", 2],
      ["mVII", 2],
      ["mIII", 1],
    ],
    iadd9: [
      ["mVI", 3],
      ["mIV", 2],
      ["mVII", 2],
    ],
    i6: [
      ["mIV", 2],
      ["mVI", 1],
    ],
    open: [
      ["mVI", 2],
      ["mIV", 1],
      ["mVII", 1],
    ],
    mIII: [
      ["mVI", 2],
      ["mVII", 2],
    ],
    mVI: [
      ["mVII", 2],
      ["mIII", 2],
      ["mIV", 2],
    ],
    mIV: [
      ["mV", 2],
      ["i6", 1],
      ["mVII", 1],
    ],
    mVII: [
      ["i", 2],
      ["mIII", 2],
      ["mVI", 1],
    ],
    mV: [
      ["mVI", 2],
      ["i", 1],
    ],
  },
};

const HOME: Record<Mode, readonly [string, number][]> = {
  major: [
    ["I", 3],
    ["Iadd9", 2],
    ["vi", 1],
  ],
  minor: [
    ["i", 3],
    ["iadd9", 1],
  ],
};

const roll = (r: Rng, from: readonly (readonly [string, number])[]): string =>
  pick(
    r,
    from.map((x) => x[0]),
    from.map((x) => x[1]),
  );

export const start = (key: Key, r: Rng): Chord =>
  chord(roll(r, HOME[key.mode]), key);

/** The next chord of a sentence `n` chords old. It leans on the dominant once there's been enough of it to end. */
export function next(now: Chord, key: Key, n: number, r: Rng): Chord {
  const from = NEXT[key.mode][now.name] ?? HOME[key.mode];
  const lean = from.map(
    ([name, w]) =>
      [name, w * (n >= 2 && BOOK[name]![2] === "back" ? 2 : 1)] as const,
  );
  return chord(roll(r, lean), key);
}

/** Where a sentence lands. `full`: the end of a paragraph, so all the way home. */
export function land(
  now: Chord,
  key: Key,
  full: boolean,
  asked: boolean,
  r: Rng,
): Chord {
  if (key.mode === "minor")
    return chord(
      asked
        ? "mV"
        : full
          ? "i"
          : roll(r, [
              ["i", 2],
              ["mVI", 2],
              ["mIII", 1],
            ]),
      key,
    );
  if (asked) return chord(now.name === "Vsus" ? "V" : "Vsus", key);
  if (full) return chord("I", key);
  if (now.pull === "back")
    return chord(
      roll(r, [
        ["I", 3],
        ["vi", 2.2],
        ["I6", 1],
        ["IVadd9", 1],
      ]),
      key,
    );
  return chord(
    roll(r, [
      ["I", 2],
      ["I6", 1.5],
      ["Vsus", 1.2],
    ]),
    key,
  );
}

/** One step up the scale in the bass for every item, so you can hear how far down it is. */
export function rung(ordinal: number, key: Key): Chord {
  const major = ["I", "V43", "I6", "IV", "I64", "vi", "V6"];
  const minor = ["i", "mVII", "mIII", "mIV", "mV", "mVI", "mVII"];
  const list = key.mode === "major" ? major : minor;
  return chord(list[(Math.max(1, ordinal) - 1) % 7]!, key);
}

/** Where to go when a new section starts: up a tone, across a third, or stay. */
export const turn = (key: Key, r: Rng): Key => ({
  tonic: (key.tonic + pick(r, [0, 2, 9, 4, 7], [1, 2.4, 2, 1, 1.4])) % 12,
  mode: "major",
});

export interface Part {
  readonly low: number;
  readonly high: number;
}

/**
 * Give every part a note of the chord, moving each as little as it can. Tries
 * all of them: there are a few hundred at most.
 */
export function voice(
  c: Chord,
  parts: readonly Part[],
  was: readonly (number | null)[],
  under: number,
): number[] {
  const tones = parts.map((p) => {
    const out: number[] = [];
    for (let m = p.low; m <= p.high; m++)
      if (c.pcs.includes(pc(m))) out.push(m);
    return out;
  });
  let best: number[] = [];
  let least = Infinity;
  const now: number[] = [];
  const third = c.pcs[1]!;
  const go = (i: number, cost: number): void => {
    if (cost >= least) return;
    if (i === parts.length) {
      const all = new Set(now.map(pc));
      all.add(pc(under));
      let more = cost;
      for (let k = 0; k < c.pcs.length; k++)
        if (!all.has(c.pcs[k]!))
          more += k === 1 ? 14 : k === 0 ? 5 : k === 2 ? 3 : 6;
      const thirds =
        now.filter((m) => pc(m) === third).length +
        (pc(under) === third ? 1 : 0);
      if (thirds > 1) more += 5 * (thirds - 1);
      if (more < least) {
        least = more;
        best = [...now];
      }
      return;
    }
    const mid = (parts[i]!.low + parts[i]!.high) / 2;
    for (const m of tones[i]!) {
      const below = i === 0 ? under : now[i - 1]!;
      if (m <= below) continue;
      let k = cost;
      const before = was[i];
      if (before != null) {
        const d = Math.abs(m - before);
        k += d + (d > 5 ? d : 0);
        // Hand in hand with the bass, in fifths or octaves, is one part and not two.
        const gap = (m - below + 120) % 12;
        const lower = i === 0 ? null : was[i - 1];
        if (
          lower != null &&
          d > 0 &&
          (gap === 0 || gap === 7) &&
          (before - lower + 120) % 12 === gap
        )
          k += 6;
      } else k += Math.abs(m - mid) * 0.35;
      const space = m - below;
      if (space < 3) k += 9;
      if (space > 12 && i > 0) k += (space - 12) * 0.8;
      // Low thirds are mud.
      if (below < 48 && space < 5) k += 6;
      now.push(m);
      go(i + 1, k);
      now.pop();
    }
  };
  go(0, 0);
  return best.length
    ? best
    : parts.map((p) => Math.round((p.low + p.high) / 2));
}

/** The nearest one of these pitch classes to `midi`, looking `way` first if it's a tie. */
export function near(
  midi: number,
  pcs: readonly number[],
  way = 0,
  low = 0,
  high = 127,
): number {
  for (let d = 0; d < 12; d++) {
    const a = way >= 0 ? midi + d : midi - d;
    const b = way >= 0 ? midi - d : midi + d;
    if (a >= low && a <= high && pcs.includes(pc(a))) return a;
    if (b >= low && b <= high && pcs.includes(pc(b))) return b;
  }
  return midi;
}

/** `n` notes along the scale from here. */
export function along(
  midi: number,
  n: number,
  scale: readonly number[],
): number {
  let m = midi;
  const way = Math.sign(n);
  for (let left = Math.abs(n); left > 0;) {
    m += way;
    if (scale.includes(pc(m))) left--;
  }
  return m;
}
