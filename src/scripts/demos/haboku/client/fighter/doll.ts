/** Verlet ragdoll. The same body drives tumbling fighters (tied to their collider) and corpses. */
import type { Ground, Hit } from "./ground.ts";
import { clamp } from "./math.ts";

/** Joint indices, shared by the rig, the ragdoll and the painter. Waist and Loin are the two
 *  sides of the same joint, so a blade can go between them. */
export const J = {
  Head: 0,
  Neck: 1,
  Waist: 2,
  Hip: 3,
  ElbowA: 4,
  HandA: 5,
  ElbowB: 6,
  HandB: 7,
  KneeA: 8,
  FootA: 9,
  KneeB: 10,
  FootB: 11,
  Loin: 12,
} as const;
export const JN = 13;

export const LEN = {
  head: 14,
  torso: 30,
  upper: 16.5,
  fore: 17.5,
  thigh: 23,
  shin: 22.5,
} as const;

/** Places a body can come apart. */
export const Cut = {
  Waist: 1,
  Head: 2,
  ArmA: 4,
  ArmB: 8,
  LegA: 16,
  LegB: 32,
} as const;

export interface Doll {
  /** x,y per joint: now and one substep ago. */
  p: Float32Array;
  q: Float32Array;
  cut: number;
  face: number;
  /** Seconds of near stillness. */
  still: number;
  seen: number;
  /** Anything in contact this frame, and how hard. */
  thud: number;
}
export const newDoll = (): Doll => ({
  p: new Float32Array(JN * 2),
  q: new Float32Array(JN * 2),
  cut: 0,
  face: 1,
  still: 0,
  seen: -1,
  thud: 0,
});

/** a, b, rest length, stiffness, cut bit that severs it. */
const BONES: readonly number[][] = [
  [J.Head, J.Neck, LEN.head, 1, Cut.Head],
  [J.Neck, J.Waist, LEN.torso / 2, 1, 0],
  [J.Waist, J.Loin, 0, 1, Cut.Waist],
  [J.Loin, J.Hip, LEN.torso / 2, 1, 0],
  [J.Neck, J.ElbowA, LEN.upper, 1, Cut.ArmA],
  [J.ElbowA, J.HandA, LEN.fore, 1, 0],
  [J.Neck, J.ElbowB, LEN.upper, 1, Cut.ArmB],
  [J.ElbowB, J.HandB, LEN.fore, 1, 0],
  [J.Hip, J.KneeA, LEN.thigh, 1, Cut.LegA],
  [J.KneeA, J.FootA, LEN.shin, 1, 0],
  [J.Hip, J.KneeB, LEN.thigh, 1, Cut.LegB],
  [J.KneeB, J.FootB, LEN.shin, 1, 0],
];
/** Minimum distances: keeps the spine from folding flat and limbs from collapsing. */
const APART: readonly number[][] = [
  [J.Neck, J.Hip, 25, 0.4, Cut.Waist],
  [J.Head, J.Waist, 23, 0.35, Cut.Head],
  [J.Head, J.Hip, 33, 0.15, Cut.Head | Cut.Waist],
  [J.Hip, J.FootA, 17, 0.3, Cut.LegA],
  [J.Hip, J.FootB, 17, 0.3, Cut.LegB],
  [J.Neck, J.HandA, 11, 0.3, Cut.ArmA],
  [J.Neck, J.HandB, 11, 0.3, Cut.ArmB],
  [J.Waist, J.KneeA, 17, 0.25, Cut.LegA | Cut.Waist],
  [J.Waist, J.KneeB, 17, 0.25, Cut.LegB | Cut.Waist],
  [J.FootA, J.FootB, 9, 0.1, Cut.LegA | Cut.LegB],
];
/** Hinges that only bend one way: root, middle, end, side (times facing), severed by. */
const HINGES: readonly number[][] = [
  [J.Hip, J.KneeA, J.FootA, -1, Cut.LegA],
  [J.Hip, J.KneeB, J.FootB, -1, Cut.LegB],
  [J.Neck, J.ElbowA, J.HandA, 1, Cut.ArmA],
  [J.Neck, J.ElbowB, J.HandB, 1, Cut.ArmB],
];
const RADIUS = new Float32Array(JN).fill(4.2);
RADIUS[J.Head] = 9.5;
const MASS = new Float32Array(JN).fill(1);
MASS[J.Hip] = MASS[J.Neck] = 2.2;
MASS[J.Waist] = MASS[J.Loin] = 1.6;
MASS[J.HandA] = MASS[J.HandB] = 0.7;

export const SUB = 1 / 240;

/** Take over a pose. Joint velocities come from its last two frames plus a shared push. */
export function seize(
  d: Doll,
  now: Float32Array,
  was: Float32Array,
  dt: number,
  face: number,
  vx: number,
  vy: number,
  spin: number,
  keep: number,
): void {
  const cx = (now[J.Neck * 2]! + now[J.Hip * 2]!) / 2;
  const cy = (now[J.Neck * 2 + 1]! + now[J.Hip * 2 + 1]!) / 2;
  const k = dt > 1e-4 ? keep / dt : 0;
  for (let i = 0; i < JN; i++) {
    const x = now[i * 2]!;
    const y = now[i * 2 + 1]!;
    const jx = clamp((x - was[i * 2]!) * k, -900, 900);
    const jy = clamp((y - was[i * 2 + 1]!) * k, -900, 900);
    const ux = vx + jx - (y - cy) * spin;
    const uy = vy + jy + (x - cx) * spin;
    d.p[i * 2] = x;
    d.p[i * 2 + 1] = y;
    d.q[i * 2] = x - ux * SUB;
    d.q[i * 2 + 1] = y - uy * SUB;
  }
  d.face = face >= 0 ? 1 : -1;
  d.cut = 0;
  d.still = 0;
  d.seen = -1;
}

const hit: Hit = { nx: 0, ny: 0, depth: 0, mx: 0, my: 0 };

/** One substep. `drag` 0..1 per second-ish air resistance. */
export function stepDoll(
  d: Doll,
  g: Ground,
  gravity: number,
  drag: number,
  frames: number,
): void {
  const { p, q } = d;
  const keep = 1 - drag * SUB;
  const fall = gravity * SUB * SUB;
  for (let i = 0; i < JN * 2; i += 2) {
    const x = p[i]!;
    const y = p[i + 1]!;
    p[i] = x + clamp((x - q[i]!) * keep, -11, 11);
    p[i + 1] = y + clamp((y - q[i + 1]!) * keep, -11, 11) + fall;
    q[i] = x;
    q[i + 1] = y;
  }
  for (let it = 0; it < 3; it++) {
    for (const b of BONES)
      if (!(d.cut & b[4]!)) link(p, b[0]!, b[1]!, b[2]!, b[3]!, false);
    for (const b of APART)
      if (!(d.cut & b[4]!)) link(p, b[0]!, b[1]!, b[2]!, b[3]!, true);
  }
  for (const h of HINGES)
    if (!(d.cut & h[4]!)) hinge(p, h[0]!, h[1]!, h[2]!, h[3]! * d.face);

  // Collide against the stage. Friction works on the surface's own motion so moving strokes carry.
  for (let i = 0; i < JN; i++) {
    const j = i * 2;
    if (!g.touch(p[j]!, p[j + 1]!, RADIUS[i]!, q[j + 1]!, hit)) continue;
    p[j] = p[j]! + hit.nx * hit.depth;
    p[j + 1] = p[j + 1]! + hit.ny * hit.depth;
    const mx = hit.mx / frames;
    const my = hit.my / frames;
    let vx = p[j]! - q[j]! - mx;
    let vy = p[j + 1]! - q[j + 1]! - my;
    const vn = vx * hit.nx + vy * hit.ny;
    if (vn < 0) d.thud = Math.max(d.thud, -vn / SUB);
    const tx = vx - vn * hit.nx;
    const ty = vy - vn * hit.ny;
    vx = tx * 0.9 - (vn < 0 ? vn * hit.nx * 0.18 : -vn * hit.nx * 0.4);
    vy = ty * 0.9 - (vn < 0 ? vn * hit.ny * 0.18 : -vn * hit.ny * 0.4);
    q[j] = p[j]! - vx - mx;
    q[j + 1] = p[j + 1]! - vy - my;
  }
}

function link(
  p: Float32Array,
  a: number,
  b: number,
  len: number,
  k: number,
  onlyPush: boolean,
): void {
  const i = a * 2;
  const j = b * 2;
  const dx = p[j]! - p[i]!;
  const dy = p[j + 1]! - p[i + 1]!;
  const d = Math.hypot(dx, dy) || 1e-3;
  if (onlyPush && d >= len) return;
  const ma = MASS[a]!;
  const mb = MASS[b]!;
  const s = ((d - len) / d) * k;
  const ka = (mb / (ma + mb)) * s;
  const kb = (ma / (ma + mb)) * s;
  p[i] = p[i]! + dx * ka;
  p[i + 1] = p[i + 1]! + dy * ka;
  p[j] = p[j]! - dx * kb;
  p[j + 1] = p[j + 1]! - dy * kb;
}

function hinge(
  p: Float32Array,
  a: number,
  m: number,
  e: number,
  side: number,
): void {
  const ax = p[a * 2]!;
  const ay = p[a * 2 + 1]!;
  const dx = p[e * 2]! - ax;
  const dy = p[e * 2 + 1]! - ay;
  const l = Math.hypot(dx, dy) || 1e-3;
  const nx = -dy / l;
  const ny = dx / l;
  const off = ((p[m * 2]! - ax) * nx + (p[m * 2 + 1]! - ay) * ny) * side;
  if (off >= 0) return;
  // Bent the wrong way: straighten the limb by moving the joint and its end, not the body.
  const k = -off * side * 0.5;
  p[m * 2] = p[m * 2]! + nx * k;
  p[m * 2 + 1] = p[m * 2 + 1]! + ny * k;
  p[e * 2] = p[e * 2]! - nx * k * 0.5;
  p[e * 2 + 1] = p[e * 2 + 1]! - ny * k * 0.5;
}

/** Drag the trunk toward a point, keeping its rotation free. `k` = fraction per substep. */
export function tether(d: Doll, x: number, y: number, k: number): void {
  const { p, q } = d;
  const cx = (p[J.Neck * 2]! + p[J.Hip * 2]!) / 2;
  const cy = (p[J.Neck * 2 + 1]! + p[J.Hip * 2 + 1]!) / 2;
  const dx = (x - cx) * k;
  const dy = (y - cy) * k;
  for (let i = 0; i < JN; i++) {
    // Limbs feel a little of it, so they trail instead of being yanked by their roots.
    const f =
      i === J.Neck || i === J.Hip || i === J.Waist || i === J.Loin
        ? 1
        : i === J.Head
          ? 0.8
          : 0.45;
    p[i * 2] = p[i * 2]! + dx * f;
    p[i * 2 + 1] = p[i * 2 + 1]! + dy * f;
    q[i * 2] = q[i * 2]! + dx * f * 0.6;
    q[i * 2 + 1] = q[i * 2 + 1]! + dy * f * 0.6;
  }
}

/** Turn the trunk: angular push in rad/s², applied head against hip. */
export function twist(d: Doll, a: number): void {
  const { p } = d;
  const n = J.Neck * 2;
  const h = J.Hip * 2;
  const dx = p[n]! - p[h]!;
  const dy = p[n + 1]! - p[h + 1]!;
  const k = a * SUB * SUB * 0.5;
  p[n] = p[n]! - dy * k;
  p[n + 1] = p[n + 1]! + dx * k;
  p[h] = p[h]! + dy * k;
  p[h + 1] = p[h + 1]! - dx * k;
}
