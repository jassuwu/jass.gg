/** Small numeric toolbox for the puppets: springs, easing, inertialisation, two-bone limbs. */

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
export const sat = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeOut = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);
export const easeIn = (t: number): number => t * t * t;
/** Shortest signed turn from a to b. */
export const turn = (a: number, b: number): number => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
};
/** Frame-rate independent exponential approach factor. */
export const approach = (rate: number, dt: number): number =>
  1 - Math.exp(-rate * dt);

/** Value with momentum. */
export interface Spring {
  x: number;
  v: number;
}
export const spring = (x = 0): Spring => ({ x, v: 0 });

/** hz = how fast it answers, z = damping ratio (1 = no overshoot). Call with small dt. */
export function pull(
  s: Spring,
  target: number,
  hz: number,
  z: number,
  dt: number,
): void {
  const w = hz * TAU;
  // Semi-implicit with implicit damping: stable for any stiffness we use at 1/240 s.
  s.v = (s.v + (target - s.x) * w * w * dt) / (1 + 2 * z * w * dt);
  s.x += s.v * dt;
}
/** Same, along the shortest arc. */
export function pullAngle(
  s: Spring,
  target: number,
  hz: number,
  z: number,
  dt: number,
): void {
  pull(s, s.x + turn(s.x, target), hz, z, dt);
}

export interface Pt {
  x: number;
  y: number;
}

/**
 * Middle joint of a two-bone limb from (ax,ay) to (bx,by). `bend` in -1..1 picks the side and
 * flattens the bend as it passes through zero, which reads as the limb turning toward us.
 * Writes the joint to `out` and returns how far the end overshoots the reach (0 if reachable).
 */
export function joint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  l1: number,
  l2: number,
  bend: number,
  out: Pt,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy) || 1e-4;
  const reach = l1 + l2;
  if (d >= reach) {
    const k = l1 / reach;
    out.x = ax + dx * k;
    out.y = ay + dy * k;
    return d - reach;
  }
  const m = clamp((d * d + l1 * l1 - l2 * l2) / (2 * d), -l1, l1);
  const h = Math.sqrt(Math.max(0, l1 * l1 - m * m)) * bend;
  out.x = ax + (dx / d) * m + (-dy / d) * h;
  out.y = ay + (dy / d) * m + (dx / d) * h;
  return 0;
}

/** Keyframes [t0,v0, t1,v1, ...] sampled with smooth ease between keys. */
export function track(keys: readonly number[], t: number): number {
  if (t <= keys[0]!) return keys[1]!;
  for (let i = 2; i < keys.length; i += 2) {
    const t1 = keys[i]!;
    if (t <= t1) {
      const t0 = keys[i - 2]!;
      const u = (t - t0) / (t1 - t0 || 1);
      return lerp(keys[i - 1]!, keys[i + 1]!, u * u * (3 - 2 * u));
    }
  }
  return keys[keys.length - 1]!;
}

/** Cheap smooth noise, -1..1. */
export function wob(t: number, seed: number): number {
  return (
    Math.sin(t * 1.7 + seed * 5.1) * 0.5 +
    Math.sin(t * 2.9 + seed * 2.3) * 0.3 +
    Math.sin(t * 5.3 + seed * 9.7) * 0.2
  );
}
