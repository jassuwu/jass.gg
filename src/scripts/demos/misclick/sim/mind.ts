// What every mode's brain has to work with.

import { H, W, type Box, type Player, type State } from "./types";
import type { Character, Hand } from "./hand";
import type { Memory } from "./sense";
import { clamp, len, type Dice } from "./util";

export interface Mind {
  s: State;
  slot: number;
  me: Player;
  c: Character;
  d: Dice;
  mem: Memory;
  hand: Hand;
  /** Ticks since this round (or lobby) began for us. */
  t: number;
  // What the brain wants of the hand this tick.
  x: number;
  y: number;
  vx: number;
  vy: number;
  b: number;
  fine: boolean;
}

export interface Brain {
  think(m: Mind): void;
}

export function aim(m: Mind, x: number, y: number, vx = 0, vy = 0) {
  m.x = x;
  m.y = y;
  m.vx = vx;
  m.vy = vy;
}

/** The enemy worth minding: the nearest one, with some loyalty to the one we already had. */
export function foe(m: Mind, last: number): number {
  let best = -1,
    at = Infinity;
  for (let i = 0; i < 4; i++) {
    if (i === m.slot) continue;
    const v = m.mem.see(i, m.c.delay);
    if (!v.alive || !m.s.players[i].alive || m.s.players[i].away) continue;
    const d =
      len(v.x - m.me.x, v.y - m.me.y) * (i === last ? 0.7 : 1) +
      (v.stun > 0 ? -40 : 0);
    if (d < at) {
      at = d;
      best = i;
    }
  }
  return best;
}

/** A window we are resting against: pressing now would pick it up. */
export function onBox(m: Mind, slack = 10): Box | null {
  for (const b of m.s.boxes)
    if (
      Math.abs(m.me.x - b.x) < b.w / 2 + slack &&
      Math.abs(m.me.y - b.y) < b.h / 2 + slack
    )
      return b;
  return null;
}

/** If x, y is under a window that is about to land, somewhere nearby that is not. */
export function outOfPops(
  m: Mind,
  x: number,
  y: number,
  out: { x: number; y: number },
): boolean {
  let moved = false;
  for (const p of m.s.pops) {
    // The warning has to be noticed before it can be heeded.
    if (0.85 - p.t < m.c.delay / 60) continue;
    const hw = p.w / 2 + 16,
      hh = p.h / 2 + 16;
    const meIn = Math.abs(m.me.x - p.x) < hw && Math.abs(m.me.y - p.y) < hh;
    if (!meIn && !(Math.abs(x - p.x) < hw && Math.abs(y - p.y) < hh)) continue;
    const fx = meIn ? m.me.x : x,
      fy = meIn ? m.me.y : y;
    // Shortest way out that stays on the screen.
    const ways: [number, number, number][] = [
      [p.x - hw - 14, fy, fx - (p.x - hw)],
      [p.x + hw + 14, fy, p.x + hw - fx],
      [fx, p.y - hh - 14, fy - (p.y - hh)],
      [fx, p.y + hh + 14, p.y + hh - fy],
    ];
    let best = Infinity;
    for (const [wx, wy, cost] of ways)
      if (wx > 8 && wx < W - 8 && wy > 8 && wy < H - 8 && cost < best) {
        best = cost;
        x = wx;
        y = wy;
      }
    moved = true;
  }
  out.x = clamp(x, 6, W - 6);
  out.y = clamp(y, 6, H - 6);
  return moved;
}
