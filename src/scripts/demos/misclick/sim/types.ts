// misclick's own rules (github.com/jassuwu/misclick, src/sim), with one round of one game in them.
// The arena is the reader's window, so W and H are asked for once a round instead of being 640 by 360.
//
// The whole game state is plain JSON data. The server and every browser run the same step() over
// it with the same inputs and get bit-identical results, which is what makes rollback possible.
// Rules that keep it so: only + - * / Math.sqrt/abs/min/max/floor, no trig, no pow, no Date, no
// Math.random, never iterate an object's keys for logic.

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SUBSTEPS = 4;
export let W = 640;
export let H = 360;
/** The size of the arena, in world pixels. Everybody who imports W and H sees the new ones. */
export function arena(w: number, h: number) {
  W = w;
  H = h;
}
export const SLOTS = 4;

export type Mode = "flail";

/** What a hand does in one tick: where it points and whether the button is down. */
export interface Input {
  x: number;
  y: number;
  b: number;
}

export interface Player {
  on: number; // 1 while somebody (or a bot) holds this slot
  away: number; // 1 until the hand has moved: nobody hits it, and it hits nobody
  ready: number;
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number; // where the hand is
  b: number;
  pb: number;
  hp: number;
  alive: number;
  stun: number; // seconds without control
  grip: number; // 0..1, control returning after a stun
  safe: number; // seconds of invulnerability
  hit: number[]; // per attacker, seconds until they can hurt us again
  chain: number[]; // x, y, vx, vy per node; the last node is the business end
  held: number; // id of the box in hand, or 0
  hx: number;
  hy: number; // where on it we hold
  parry: number; // seconds left of an active parry
  rest: number; // seconds until the next one
  kills: number;
  dealt: number;
  best: number; // hardest hit
}

export type BoxKind = "page" | "ad" | "letter";

/** A window: the furniture, the cover and the ammunition. It never rotates. */
export interface Box {
  id: number;
  kind: BoxKind;
  title: string;
  seed: number;
  x: number;
  y: number;
  w: number;
  h: number; // x, y is the centre
  vx: number;
  vy: number;
  hp: number;
  max: number;
  by: number; // who threw it, or -1
  live: number; // seconds it still counts as thrown
  ttl: number; // seconds until it closes itself, or 0
}

export interface Pop {
  x: number;
  y: number;
  w: number;
  h: number;
  t: number;
  seed: number;
}

/** x, y is the centre. Moving walls slide to and fro by mx, my over `period` seconds. */
export interface Wall {
  x: number;
  y: number;
  w: number;
  h: number;
  mx?: number;
  my?: number;
  period?: number;
}

export type Phase = "intro" | "fight" | "outro";

export interface State {
  tick: number;
  rng: number;
  nextId: number;
  phase: Phase;
  time: number; // seconds into the phase
  mode: Mode;
  map: number;
  round: number;
  goal: number; // rounds to win the match
  wins: number[];
  winners: number[]; // slots that took the last round
  players: Player[];
  boxes: Box[];
  pops: Pop[];
  popIn: number;
  freeze: number; // ticks of hit-stop left
  slow: number; // seconds of slow motion left
}

export type EventType =
  | "hit"
  | "kill"
  | "clang"
  | "parry"
  | "deflect"
  | "grab"
  | "throw"
  | "slam"
  | "shatter"
  | "crack"
  | "warn"
  | "pop"
  | "intro"
  | "go"
  | "round"
  | "join";

/** Something worth seeing or hearing. Not part of the state; step() hands them out as they happen. */
export interface Ev {
  type: EventType;
  tick: number;
  x: number;
  y: number;
  a: number; // who did it, or -1
  b: number; // who it happened to, or -1
  v: number; // how hard: damage, speed or a count, depending on the type
  vx: number;
  vy: number;
  box?: Box;
}
