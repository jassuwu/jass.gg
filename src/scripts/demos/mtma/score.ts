/**
 * THE SCORE: which piece of the page lands when, and everything that is played
 * for it. The words are cut the way a chatbot sends them, read by the project's
 * own reader and handed to its own conductor (./band). Every piece is one note
 * of the tune, at the moment it lands. The whole piece is known before the first note, so the speakers and
 * the room can be given the same list. The same page always plays the same one.
 */
import { Conductor } from "./band/compose";
import { Reader } from "./band/reader";
import { rng } from "./band/rng";
import type { Gesture, Place } from "./band/types";

/** A heading, a paragraph or a row of a list. */
export interface Block {
  place: Extract<Place, "heading" | "prose" | "list">;
  level: number;
  ordinal: number;
  words: string[];
}

/** A few words that land together. */
export interface Piece {
  /** Seconds from the start. */
  at: number;
  /** Steps of the music until the next one. */
  steps: number;
  block: number;
  /** Which of the block's words, the last not included. */
  from: number;
  to: number;
  text: string;
}

/**
 * JASS'S KNOBS, in seconds. `gap` is about how long there is between pieces:
 * 0.208 is claude.ai's own, measured by the project, and a dwell goes a little
 * faster. `tell` is how long the words take, however many of them are on the
 * screen, and `ring` is how long the last chord is held. A dwell is seven and a
 * half seconds from the page going to the page being back, because an earlier
 * one ran for fifteen and that was the sin. A press asked for it, so it gets the
 * pace of a real reply.
 */
export interface Pace {
  gap: number;
  tell: number;
  ring: number;
}
export const DWELL: Pace = { gap: 0.178, tell: 5.2, ring: 1.35 };
export const PRESS: Pace = { gap: 0.215, tell: 11.6, ring: 2.4 };

/** Picks the key, the tune and where it hurries. */
const SEED = 11;
/** The least a piece can be. The real ones are about six letters. */
const LEAST = 6;
/** Steps before each of the last pieces. It slows down to land. */
const LANDING = [3, 4, 5];

/** Cut the page into pieces, and say when each one lands. */
export function cut(blocks: readonly Block[], pace: Pace): Piece[] {
  const long = (b: Block): number => b.words.join(" ").length;
  const all = blocks.reduce((n, b) => n + long(b), 0);
  const each = Math.max(LEAST, (all * pace.gap) / pace.tell);
  const out: Piece[] = [];
  blocks.forEach((b, block) => {
    const { words } = b;
    const n = Math.min(words.length, Math.max(1, Math.round(long(b) / each)));
    const size = long(b) / n;
    let from = 0;
    let said = 0;
    for (let k = 1; from < words.length; k++) {
      let to = from;
      do said += words[to++]!.length + 1;
      while (to < words.length && (k >= n || said < size * k - 3));
      const text = (from ? " " : "") + words.slice(from, to).join(" ");
      out.push({ at: 0, steps: 0, block, from, to, text });
      from = to;
    }
  });

  /* They come the way a reply does, in a rush and then a wait, with a breath
     after a sentence. But always on a step of the music, so that every one of
     them can be a note the moment it lands. */
  const r = rng(SEED);
  const last = out.length - 1;
  out.forEach((p, i) => {
    const left = last - i;
    const ends = p.block !== out[i + 1]?.block || /[.!?]$/.test(p.text);
    const k = r();
    p.steps =
      left < 1
        ? 0
        : left <= LANDING.length
          ? LANDING[LANDING.length - left]!
          : (k < 0.45 ? 1 : k < 0.92 ? 2 : 3) + (ends && r() < 0.3 ? 1 : 0);
  });
  const steps = out.reduce((n, p) => n + p.steps, 0);
  const step = Math.min(pace.gap * 0.7, pace.tell / Math.max(1, steps));
  let at = 0;
  for (const p of out) {
    p.at = at;
    at += p.steps * step;
  }
  return out;
}

export interface Score {
  pieces: Piece[];
  /** Everything that's played, in order. */
  gestures: Gesture[];
  /** When the last word is out, and when the last chord has been let go of. */
  said: number;
  over: number;
}

export function compose(blocks: readonly Block[], pace: Pace): Score {
  const pieces = cut(blocks, pace);
  const said = pieces.at(-1)?.at ?? 0;
  const steps = pieces.reduce((n, p) => n + p.steps, 0);
  const reader = new Reader("page", "site", SEED);
  const conductor = new Conductor(SEED, {
    pieces: pieces.length,
    step: said / Math.max(1, steps),
    last: said,
    ring: pace.ring,
  });
  const gestures: Gesture[] = [];
  for (const { at, text, block, steps } of pieces) {
    const { place, level, ordinal } = blocks[block]!;
    const heard = reader.read({ at, text, place, block, level, ordinal });
    if (heard) gestures.push(...conductor.hear(heard, steps));
  }
  gestures.sort((a, b) => a.at - b.at);
  return { pieces, gestures, said, over: said + pace.ring };
}
