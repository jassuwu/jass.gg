// What a bot knows about the others: what it saw a fifth of a second ago, not what is true now.

import { SLOTS, type State } from "./types";
import { len } from "./util";

export interface Sight {
  alive: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The business end of their weapon, and how it is moving. */
  wx: number;
  wy: number;
  wvx: number;
  wvy: number;
  armed: number;
  stun: number;
  team: number;
}

const DEPTH = 32;
const blank = (): Sight => ({
  alive: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  wx: 0,
  wy: 0,
  wvx: 0,
  wvy: 0,
  armed: 0,
  stun: 0,
  team: 0,
});

export class Memory {
  private ring: Sight[] = Array.from({ length: DEPTH * SLOTS }, blank);
  private n = 0;

  forget() {
    this.n = 0;
  }

  look(s: State) {
    const at = this.n++ % DEPTH;
    for (let i = 0; i < SLOTS; i++) {
      const p = s.players[i],
        v = this.ring[at * SLOTS + i];
      v.alive = p.on && p.alive ? 1 : 0;
      v.x = p.x;
      v.y = p.y;
      v.vx = p.vx;
      v.vy = p.vy;
      v.stun = p.stun;
      v.team = p.team;
      const c = p.chain,
        o = c.length - 4;
      v.armed = o >= 0 ? 1 : 0;
      if (o >= 0) {
        v.wx = c[o];
        v.wy = c[o + 1];
        v.wvx = c[o + 2];
        v.wvy = c[o + 3];
      }
    }
  }

  /** Player i as they were `delay` ticks ago. */
  see(i: number, delay: number): Sight {
    const back = Math.min(delay, this.n - 1, DEPTH - 1);
    return this.ring[((this.n - 1 - back) % DEPTH) * SLOTS + i];
  }
}

/**
 * Where a swung weapon will be `t` seconds after it was seen: it goes on circling its owner,
 * which is what anybody watching a flail expects of it.
 */
export function swingAhead(v: Sight, t: number, out: { x: number; y: number }) {
  const rx = v.wx - v.x,
    ry = v.wy - v.y,
    r2 = rx * rx + ry * ry || 1;
  const turn =
    Math.max(
      -22,
      Math.min(22, (rx * (v.wvy - v.vy) - ry * (v.wvx - v.vx)) / r2),
    ) * t;
  const c = Math.cos(turn),
    s = Math.sin(turn);
  out.x = v.x + v.vx * t * 0.5 + rx * c - ry * s;
  out.y = v.y + v.vy * t * 0.5 + rx * s + ry * c;
  return len(v.wvx - v.vx, v.wvy - v.vy);
}
