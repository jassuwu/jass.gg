/**
 * The project's own contracts (`src/core/types.ts`), as much of them as one
 * page needs. A stroke is a piece of the reply without its words, and a gesture
 * is a note. The sound and the picture are both made from the gestures.
 */

/** Where on the page a piece of text landed. The conductor knows them all. */
export type Place =
  | "thinking"
  | "prose"
  | "heading"
  | "list"
  | "quote"
  | "table"
  | "code"
  | "tool";

/** Text that just landed. */
export interface Arrival {
  /** Seconds from the start of the piece. */
  readonly at: number;
  readonly text: string;
  readonly place: Place;
  /** Changes whenever a new block starts. */
  readonly block: number;
  /** Heading level 1-6, list nesting 1+, otherwise 0. */
  readonly level: number;
  /** 1-based position among siblings. 0 when it has none. */
  readonly ordinal: number;
}

/** How a piece of text leaves off, weakest to strongest. */
export type Stop =
  | "none" // mid-word
  | "word" // on a space
  | "clause" // , ; : )
  | "line" // a newline inside code
  | "sentence" // . !
  | "question"; // ?

/** One piece of a reply, without the words. This is what the conductor hears. */
export interface Stroke {
  readonly type: "stroke";
  readonly stream: string;
  readonly at: number;
  readonly chars: number;
  readonly words: number;
  readonly lines: number;
  readonly place: Place;
  readonly level: number;
  readonly ordinal: number;
  /** The first text of a new block, and of a new sentence. */
  readonly opens: boolean;
  readonly begins: boolean;
  /** Strongest boundary in it, and the characters after that. */
  readonly stop: Stop;
  readonly past: number;
  readonly indent: number;
  readonly asking: boolean;
  readonly sentence: number;
  readonly block: number;
  readonly sofar: number;
  readonly total: number;
  /** 0-1, hashed from the text, for where nothing else differs. */
  readonly grain: number;
}

export interface Begin {
  readonly type: "begin";
  readonly stream: string;
  readonly at: number;
  readonly from: string;
  readonly seed: number;
}

export interface End {
  readonly type: "end";
  readonly stream: string;
  readonly at: number;
  readonly how: "done" | "stopped" | "lost";
  /** The last sentence was a question. */
  readonly asked: boolean;
}

export type ReplyEvent = Begin | Stroke | End;

/** How the listener is placed. */
export interface Scene {
  readonly near: number;
  readonly tired: number;
  readonly voices: number;
  readonly seat: number;
  readonly hour: number;
}

export const AT_HAND: Scene = {
  near: 1,
  tired: 0,
  voices: 1,
  seat: 0,
  hour: 10,
};

/** Who's in the orchestra. */
export type Player =
  | "violins"
  | "violas"
  | "celli"
  | "basses"
  | "flute"
  | "oboe"
  | "clarinet"
  | "bassoon"
  | "horn"
  | "trumpet"
  | "trombone"
  | "tuba"
  | "harp"
  | "timpani"
  | "cymbal"
  | "glock";

export type Role = "lead" | "inner" | "bass" | "color";

export interface Note {
  readonly type: "note";
  readonly stream: string;
  /** Seconds. Never earlier than the event that caused it. */
  readonly at: number;
  readonly midi: number;
  /** 0-1. Loudness and tone move together. */
  readonly vel: number;
  /** Seconds until it's let go. */
  readonly hold: number;
  readonly role: Role;
  readonly who?: Player;
  /** How it's played: sus, spic, pizz, stac, pluck, hit, roll, swell. */
  readonly art?: string;
  /** -1 left, 1 right. */
  readonly pan: number;
  readonly near: number;
  readonly cause: number;
  /** The desk it's on, and where its loudness is heading. */
  readonly hint?: Readonly<Record<string, number>>;
}

export interface Damp {
  readonly type: "damp";
  readonly stream: string;
  readonly at: number;
  readonly over: number;
  readonly cause: number;
}

export type Gesture = Note | Damp;

export interface Composer {
  hear(event: ReplyEvent, scene: Scene): Gesture[];
  tick(now: number): Gesture[];
}

export interface Instrument {
  play(gesture: Gesture): void;
  render(l: Float32Array, r: Float32Array, n: number): void;
  readonly silent: boolean;
}

/** The recordings, decoded. */
export interface Pack {
  readonly rate: number;
  readonly zones: readonly Zone[];
}

export interface Zone {
  readonly inst: string;
  readonly art: string;
  /** Fractional MIDI: the pitch actually measured in the recording. */
  readonly root: number;
  readonly vel: number;
  readonly take: number;
  readonly channels: readonly Float32Array[];
  /** dBFS RMS, so the players can level themselves. */
  readonly level: number;
  /** Seconds into the recording. A note held longer goes round this. */
  readonly loop?: readonly [number, number];
  /** Seconds until it speaks. */
  readonly ready?: number;
  /** Seconds until a swell gets to the top. */
  readonly peak?: number;
}
