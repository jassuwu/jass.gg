// Small things every bot brain needs: its own dice, geometry, and finding a way round walls.

import { wallAt, wallsOf } from "./world";
import { H, W, type State } from "./types";

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) =>
  v < lo ? lo : v > hi ? hi : v;
export const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

export class Dice {
  private a: number;
  constructor(seed: number) {
    this.a = (seed * 0x9e3779b1) | 0;
  }
  /** 0..1 */
  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number) {
    return lo + (hi - lo) * this.next();
  }
  int(lo: number, hi: number) {
    return Math.floor(this.range(lo, hi + 1));
  }
  chance(p: number) {
    return this.next() < p;
  }
  /** Roughly normal, unit variance. */
  bell() {
    return (this.next() + this.next() + this.next() - 1.5) * 2;
  }
}

export interface Rect {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

const rects: Rect[] = [];
let rectTick = -1,
  rectState: State | null = null;
/** Walls where they are now, as centre and half sizes. Shared scratch: read it, do not keep it. */
export function solids(s: State): Rect[] {
  if (rectState === s && rectTick === s.tick) return rects;
  rectState = s;
  rectTick = s.tick;
  const walls = wallsOf(s);
  rects.length = walls.length;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i],
      at = wallAt(w, s.tick);
    rects[i] = { x: at[0], y: at[1], hw: w.w / 2, hh: w.h / 2 };
  }
  return rects;
}

/** Does the segment a-b pass through the box centred on x, y with half sizes hw, hh? */
export function crosses(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x: number,
  y: number,
  hw: number,
  hh: number,
): boolean {
  let lo = 0,
    hi = 1;
  const dx = bx - ax,
    dy = by - ay;
  if (Math.abs(dx) < 1e-9) {
    if (Math.abs(ax - x) >= hw) return false;
  } else {
    let a = (x - hw - ax) / dx,
      b = (x + hw - ax) / dx;
    if (a > b) {
      const t = a;
      a = b;
      b = t;
    }
    if (a > lo) lo = a;
    if (b < hi) hi = b;
    if (lo > hi) return false;
  }
  if (Math.abs(dy) < 1e-9) return Math.abs(ay - y) < hh;
  let a = (y - hh - ay) / dy,
    b = (y + hh - ay) / dy;
  if (a > b) {
    const t = a;
    a = b;
    b = t;
  }
  if (a > lo) lo = a;
  if (b < hi) hi = b;
  return lo <= hi;
}

/** The next place to head for, on the way from a to b round the walls. Writes into `out`. */
export function route(
  s: State,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  out: { x: number; y: number },
) {
  out.x = bx;
  out.y = by;
  for (const w of solids(s)) {
    const hw = w.hw + r + 2,
      hh = w.hh + r + 2;
    if (!crosses(ax, ay, bx, by, w.x, w.y, hw, hh)) continue;
    let best = Infinity;
    for (let k = 0; k < 4; k++) {
      const cx = w.x + (k & 1 ? 1 : -1) * (hw + 8),
        cy = w.y + (k & 2 ? 1 : -1) * (hh + 8);
      if (cx < r || cx > W - r || cy < r || cy > H - r) continue;
      const near = len(cx - ax, cy - ay);
      if (near < 9) continue;
      // A corner we cannot reach in a straight line is a worse first step than one we can.
      const cost =
        near +
        len(bx - cx, by - cy) +
        (crosses(ax, ay, cx, cy, w.x, w.y, w.hw + r - 1, w.hh + r - 1)
          ? 500
          : 0);
      if (cost < best) {
        best = cost;
        out.x = cx;
        out.y = cy;
      }
    }
    return;
  }
}
