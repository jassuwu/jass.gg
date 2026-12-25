/** What a bot knows about the others: the world as it was a reaction time ago. */
import { MAX_PLAYERS } from "../constants.ts";
import type { World } from "../types.ts";

const N = 48;
const F = 12;

export interface Seen {
  alive: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  act: number;
  actT: number;
  weapon: number;
  blockT: number;
  ground: number;
  /** stun or tumble */
  limp: number;
}

export interface Memory {
  buf: Float64Array;
  tick: Float64Array;
}

export const newMemory = (): Memory => ({
  buf: new Float64Array(N * MAX_PLAYERS * F),
  tick: new Float64Array(N).fill(-1),
});

export function remember(m: Memory, w: World): void {
  const r = w.tick % N;
  m.tick[r] = w.tick;
  let o = r * MAX_PLAYERS * F;
  const b = m.buf;
  for (let i = 0; i < MAX_PLAYERS; i++, o += F) {
    const p = w.players[i];
    b[o] = p.active && p.alive ? 1 : 0;
    b[o + 1] = p.x;
    b[o + 2] = p.y;
    b[o + 3] = p.vx;
    b[o + 4] = p.vy;
    b[o + 5] = p.aim;
    b[o + 6] = p.act;
    b[o + 7] = p.actT;
    b[o + 8] = p.weapon;
    b[o + 9] = p.blockT;
    b[o + 10] = p.onGround;
    b[o + 11] = p.stun > 0 || p.tumble > 0 ? 1 : 0;
  }
}

export const newSeen = (): Seen => ({
  alive: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  aim: 0,
  act: 0,
  actT: 0,
  weapon: 0,
  blockT: 0,
  ground: 0,
  limp: 0,
});

/** The fighter in `slot` as of `ago` ticks back, or as far back as is known. */
export function recall(
  m: Memory,
  w: World,
  slot: number,
  ago: number,
  out: Seen,
): Seen {
  let a = Math.min(N - 1, Math.max(0, Math.round(ago)));
  while (a > 0 && m.tick[(((w.tick - a) % N) + N) % N] !== w.tick - a) a--;
  const o = ((((w.tick - a) % N) + N) % N) * MAX_PLAYERS * F + slot * F;
  const b = m.buf;
  out.alive = b[o];
  out.x = b[o + 1];
  out.y = b[o + 2];
  out.vx = b[o + 3];
  out.vy = b[o + 4];
  out.aim = b[o + 5];
  out.act = b[o + 6];
  out.actT = b[o + 7];
  out.weapon = b[o + 8];
  out.blockT = b[o + 9];
  out.ground = b[o + 10];
  out.limp = b[o + 11];
  return out;
}
