/** The scarf: two verlet tails off the back of the neck. Light cloth in air that never quite rests. */
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import { J } from "./doll.ts";
import type { Ground, Hit } from "./ground.ts";
import { clamp, lerp, smooth, wob } from "./math.ts";

interface Tail {
  n: number;
  seg: number;
  p: Float32Array;
  q: Float32Array;
  seed: number;
}
export interface Scarf {
  tails: [Tail, Tail];
  seed: number;
  carry: number;
  ready: boolean;
  /** Smoothed airspeed, drives how hard it flutters. */
  air: number;
}
const tail = (n: number, seg: number, seed: number): Tail => ({
  n,
  seg,
  p: new Float32Array(n * 2),
  q: new Float32Array(n * 2),
  seed,
});
export const newScarf = (seed: number): Scarf => ({
  tails: [tail(14, 8.6, seed), tail(10, 8.2, seed + 1)],
  seed,
  carry: 0,
  ready: false,
  air: 0,
});

export function resetScarf(s: Scarf, x: number, y: number, F: number): void {
  for (const t of s.tails) {
    for (let i = 0; i < t.n; i++) {
      t.p[i * 2] = t.q[i * 2] = x - F * i * t.seg * 0.9;
      t.p[i * 2 + 1] = t.q[i * 2 + 1] = y + i * t.seg * 0.35;
    }
  }
  s.ready = true;
}

const H = 1 / 120;
const hit: Hit = { nx: 0, ny: 0, depth: 0, mx: 0, my: 0 };

export interface Air {
  /** Wind at the fighter, units/s. */
  x: number;
  y: number;
  /** 1 alive and heroic, 0 dead cloth. */
  life: number;
}

/** Follow the knot without gaining any speed from it. */
function tow(tl: Tail, x: number, y: number): void {
  const { p, q } = tl;
  p[0] = q[0] = x;
  p[1] = q[1] = y;
  for (let j = 2; j < tl.n * 2; j += 2) {
    const dx = p[j]! - p[j - 2]!;
    const dy = p[j + 1]! - p[j - 1]!;
    const d = Math.hypot(dx, dy);
    if (d <= tl.seg) return;
    const e = (d - tl.seg) / d;
    p[j] = p[j]! - dx * e;
    p[j + 1] = p[j + 1]! - dy * e;
    q[j] = q[j]! - dx * e;
    q[j + 1] = q[j + 1]! - dy * e;
  }
}

/** Keep the cloth from winding round its owner: head to hip is a capsule it may not enter. */
const CLEAR = 13;
function shoo(tl: Tail, j: Float32Array, F: number): void {
  const { p, q } = tl;
  const ax = j[J.Head * 2]!;
  const ay = j[J.Head * 2 + 1]!;
  const dx = j[J.Hip * 2]! - ax;
  const dy = j[J.Hip * 2 + 1]! - ay;
  const l2 = dx * dx + dy * dy || 1;
  for (let i = 3; i < tl.n; i++) {
    const k = i * 2;
    const u = clamp(((p[k]! - ax) * dx + (p[k + 1]! - ay) * dy) / l2, 0, 1);
    let ex = p[k]! - ax - dx * u;
    let ey = p[k + 1]! - ay - dy * u;
    let d = Math.hypot(ex, ey);
    if (d >= CLEAR) continue;
    if (d < 1) {
      ex = -F;
      ey = 0;
      d = 1;
    }
    // Most of the way out at once, and the speed goes with it, so it slides off instead of bouncing.
    const m = ((CLEAR - d) / d) * 0.6;
    p[k] = p[k]! + ex * m;
    p[k + 1] = p[k + 1]! + ey * m;
    q[k] = q[k]! + ex * m;
    q[k + 1] = q[k + 1]! + ey * m;
  }
}

/** (ax, ay) is the knot; it moved from (bx, by) since the last call. */
export function updateScarf(
  s: Scarf,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  F: number,
  air: Air,
  g: Ground,
  t: number,
  dt: number,
  body: Float32Array | null = null,
): void {
  if (
    !s.ready ||
    Math.abs(s.tails[0].p[0]! - ax) + Math.abs(s.tails[0].p[1]! - ay) > 400
  )
    resetScarf(s, ax, ay, F);
  if (dt <= 0) return;
  s.carry += dt;
  const n = Math.min(6, Math.floor(s.carry / H));
  s.carry = n === 6 ? 0 : s.carry - n * H;
  if (n === 0) {
    // Hit-stop, or a display faster than the cloth: it still has to stay tied on.
    for (let ti = 0; ti < 2; ti++) tow(s.tails[ti]!, ax, ay + ti * 2);
    return;
  }
  const speed = Math.hypot((ax - bx) / dt - air.x, (ay - by) / dt - air.y);
  s.air += (Math.min(speed, 900) - s.air) * Math.min(1, dt * 9);
  const live = air.life;
  const flutter = 340 + s.air * 4.2;
  const rate = 7 + s.air * 0.016;
  const drag = lerp(5.5, 8.6, live) * H;
  // After a lunge the cloth overshoots; it may not settle across its owner's chest.
  const back =
    live * (1 - smooth(170, 420, (-F * (ax - bx)) / dt)) * -F * 2600 * H * H;
  for (let k = 1; k <= n; k++) {
    const u = k / n;
    const hx = bx + (ax - bx) * u;
    const hy = by + (ay - by) * u;
    for (let ti = 0; ti < 2; ti++) {
      const tl = s.tails[ti]!;
      const { p, q } = tl;
      const slack = ti * 0.55;
      const wx =
        air.x + live * (-F * (150 - slack * 45) + 45 * wob(t * 0.9, tl.seed));
      const wy =
        air.y + live * (-50 + slack * 24 + 26 * wob(t * 1.3, tl.seed + 3));
      p[0] = q[0] = hx;
      p[1] = q[1] = hy + ti * 2;
      for (let i = 1; i < tl.n; i++) {
        const j = i * 2;
        const x = p[j]!;
        const y = p[j + 1]!;
        let vx = x - q[j]!;
        let vy = y - q[j + 1]!;
        vx += (wx * H - vx) * drag;
        vy += (wy * H - vy) * drag;
        if ((x - hx) * F > -4) vx += back;
        // A wave runs down the cloth, across its own direction.
        const dx = x - p[j - 2]!;
        const dy = y - p[j - 1]!;
        const l = Math.hypot(dx, dy) || 1;
        const f =
          Math.sin(i * 0.78 - t * rate + tl.seed * 2.1) *
          flutter *
          (0.35 + (0.65 * i) / tl.n) *
          (0.25 + 0.75 * live) *
          H *
          H;
        q[j] = x;
        q[j + 1] = y;
        p[j] = x + clamp(vx, -14, 14) - (dy / l) * f;
        p[j + 1] =
          y + clamp(vy, -14, 14) + (dx / l) * f + lerp(1500, 520, live) * H * H;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < tl.n; i++) {
          const j = i * 2;
          const dx = p[j]! - p[j - 2]!;
          const dy = p[j + 1]! - p[j - 1]!;
          const d = Math.hypot(dx, dy) || 1e-3;
          const e = (d - tl.seg) / d;
          const w = i === 1 ? 1 : 0.56;
          p[j] = p[j]! - dx * e * w;
          p[j + 1] = p[j + 1]! - dy * e * w;
          if (i > 1) {
            p[j - 2] = p[j - 2]! + dx * e * (1 - w);
            p[j - 1] = p[j - 1]! + dy * e * (1 - w);
          }
        }
        // Cloth keeps going the way it was going: without this it knots itself up.
        if (it === 0) {
          for (let i = 2; i < tl.n; i++) {
            const j = i * 2;
            const dx = p[j - 2]! - p[j - 4]!;
            const dy = p[j - 1]! - p[j - 3]!;
            p[j] = p[j]! + (p[j - 2]! + dx - p[j]!) * 0.09;
            p[j + 1] = p[j + 1]! + (p[j - 1]! + dy - p[j + 1]!) * 0.09;
          }
        }
        // And it resists folding back on itself.
        for (let i = 2; i < tl.n; i++) {
          const j = i * 2;
          const dx = p[j]! - p[j - 4]!;
          const dy = p[j + 1]! - p[j - 3]!;
          const d = Math.hypot(dx, dy) || 1e-3;
          const min = tl.seg * 1.72;
          if (d < min) {
            const e = ((min - d) / d) * 0.4;
            p[j] = p[j]! + dx * e;
            p[j + 1] = p[j + 1]! + dy * e;
          }
        }
      }
    }
  }
  if (body) for (const tl of s.tails) shoo(tl, body, F);
  // Cloth lies on floors below its owner and slips past everything else: a tail that could catch on
  // the stroke overhead or the far side of a wall would hang there for the rest of the round.
  const above = live > 0.5 ? 8 : -20;
  for (const tl of s.tails) {
    for (let i = 2; i < tl.n; i++) {
      const j = i * 2;
      if (tl.p[j + 1]! < ay + above) continue;
      if (
        !g.touch(tl.p[j]!, tl.p[j + 1]!, 3.5, tl.q[j + 1]!, hit) ||
        hit.ny > -0.4
      )
        continue;
      tl.p[j] = tl.p[j]! + hit.nx * hit.depth;
      tl.p[j + 1] = tl.p[j + 1]! + hit.ny * hit.depth;
      tl.q[j] = lerp(tl.q[j]!, tl.p[j]!, 0.3);
      tl.q[j + 1] = lerp(tl.q[j + 1]!, tl.p[j + 1]!, 0.6);
    }
  }
}

/** Shove the cloth: gusts and blasts. */
export function blowScarf(s: Scarf, vx: number, vy: number): void {
  for (const tl of s.tails) {
    for (let i = 1; i < tl.n; i++) {
      const k = (0.4 + (0.6 * i) / tl.n) * H;
      tl.q[i * 2] = tl.q[i * 2]! - vx * k;
      tl.q[i * 2 + 1] = tl.q[i * 2 + 1]! - vy * k;
    }
  }
}

const ink: Ink = { color: 0, seed: 0, opaque: true, boil: 0.2 };
type Layer = BrushStroke["layer"];

export function drawTail(
  r: InkRenderer,
  s: Scarf,
  i: 0 | 1,
  color: number,
  shade: number,
  t: number,
  alpha: number,
  wet = 1,
  layer: Layer = "mid",
): void {
  const tl = s.tails[i];
  const { p, n } = tl;
  const W = i ? 5.2 : 6.6;
  const rate = 3.2 + s.air * 0.006;
  // A battered scarf is a shorter one: the second tail goes first. Never so short that its owner loses it.
  const long = (i ? lerp(0.24, 1, wet) : lerp(0.52, 1, wet)) * (n - 1);
  dip();
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1);
    const a = Math.min(n - 2, Math.floor(u * long));
    const f = u * long - a;
    const x = lerp(p[a * 2]!, p[a * 2 + 2]!, f);
    const y = lerp(p[a * 2 + 1]!, p[a * 2 + 3]!, f);
    // The ribbon turns as it flies: narrow where it is edge-on.
    const twist = 0.68 + 0.32 * Math.cos(k * 0.95 - t * rate + tl.seed);
    const body =
      lerp(0.62, 1, smooth(0, 0.35, u)) * lerp(1, 0.72, smooth(0.75, 1, u));
    to(
      x,
      y,
      W * body * lerp(1, twist, smooth(0.08, 0.4, u)),
      lerp(1, lerp(0.42, 0.78, wet), u * u),
    );
  }
  ink.color = color;
  ink.seed = 700 + tl.seed;
  ink.fray = 0.12;
  ink.frayTail = lerp(1, 0.85, wet);
  ink.alpha = alpha;
  ink.layer = layer;
  lay(r, ink, 3);
  // The underside, seen where it turns: a dry dark line along one edge.
  dip();
  for (let k = 1; k < n - 1 && k < long; k++) {
    const u = k / (n - 1);
    const dx = p[k * 2 + 2]! - p[k * 2 - 2]!;
    const dy = p[k * 2 + 3]! - p[k * 2 - 1]!;
    const l = Math.hypot(dx, dy) || 1;
    const c = Math.cos(k * 0.95 - t * rate + tl.seed);
    const off = W * 0.5 * c;
    to(
      p[k * 2]! - (dy / l) * off,
      p[k * 2 + 1]! + (dx / l) * off,
      0.5 + 1.3 * Math.max(0, -c) + 0.25,
      lerp(0.55, 0.3, u),
    );
  }
  ink.color = shade;
  ink.seed = 720 + tl.seed;
  ink.fray = ink.frayTail = 0.7;
  ink.alpha = alpha * 0.55;
  lay(r, ink, 3);
}

/** The wrap around the neck. (ux, uy) points from neck to head. */
export function drawKnot(
  r: InkRenderer,
  x: number,
  y: number,
  ux: number,
  uy: number,
  face: number,
  color: number,
  seed: number,
  alpha: number,
  layer: Layer = "mid",
): void {
  dip();
  const w = 6.9;
  to(x + uy * w + ux * 1.5, y - ux * w + uy * 1.5, 2.6, 1);
  to(x - ux * 1.1 + face * 0.8, y - uy * 1.1, 4.3, 1);
  to(x - uy * w + ux * 1.5, y + ux * w + uy * 1.5, 2.8, 1);
  ink.color = color;
  ink.seed = 740 + seed;
  ink.fray = 0.1;
  ink.frayTail = undefined;
  ink.alpha = alpha;
  ink.layer = layer;
  lay(r, ink, 5);
}
