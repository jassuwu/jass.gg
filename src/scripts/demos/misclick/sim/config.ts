import type { Mode } from "./types";

export interface ModeConfig {
  title: string;
  hint: string;
  /** How fast the body can chase the hand, px/s. */
  speed: number;
  /** Radius of the body. */
  r: number;
  /** Seconds until the pop-ups come. 0 means they never do. */
  storm: number;
  limit: number;
}

export const CONFIG: Record<Mode, ModeConfig> = {
  flail: {
    title: "FLAIL",
    hint: "swing it. speed is damage.",
    speed: 2400,
    r: 8,
    storm: 8,
    limit: 13,
  },
};

export const FLAIL = {
  nodes: 6,
  link: 9,
  r: 9,
  drag: 0.35,
  cap: 2100,
  min: 420,
  full: 1600,
};
export const PARRY = { time: 0.16, rest: 1.1, r: 30 };
export const STORM = { warn: 0.85, damage: 36 };
export const INTRO = 2.2,
  OUTRO = 2.9;
/** A round here has to be over in the time somebody spends on a row, so everything hurts this much more. */
export const HURRY = 1.35;

/** Advance widths of the display font in its own pixels, for spelling words out of solid letters. */
const ADVANCE: Record<string, number> = {
  m: 11,
  i: 3,
  s: 7,
  c: 8,
  l: 3,
  k: 7,
  F: 7,
  L: 6,
  A: 8,
  I: 3,
  S: 8,
  C: 8,
  E: 7,
  P: 8,
  "&": 11,
  D: 8,
  R: 8,
  O: 8,
  G: 8,
  B: 8,
  H: 8,
  M: 11,
  " ": 4,
};

/** Splits a word into letter boxes centred on x, y: [char, x, y, w, h]. */
export function spell(
  word: string,
  x: number,
  y: number,
  scale: number,
): [string, number, number, number, number][] {
  let total = -1;
  for (const ch of word) total += ADVANCE[ch] ?? 8;
  let at = x - (total * scale) / 2;
  const out: [string, number, number, number, number][] = [];
  for (const ch of word) {
    const adv = ADVANCE[ch] ?? 8;
    if (ch !== " ")
      out.push([
        ch,
        at + ((adv - 1) * scale) / 2,
        y,
        (adv - 1) * scale,
        10 * scale,
      ]);
    at += adv * scale;
  }
  return out;
}

/** The biggest whole scale at which a word fits. */
export function fit(word: string, width: number, max: number): number {
  let total = -1;
  for (const ch of word) total += ADVANCE[ch] ?? 8;
  return Math.max(1, Math.min(max, Math.floor(width / total)));
}
