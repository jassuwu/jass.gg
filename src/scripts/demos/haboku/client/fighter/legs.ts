/**
 * Feet. On the ground they are planted in the world and only move by stepping; the run is a
 * distance-driven gait, so a foot never slides under a moving body. In the air they are loose
 * weights on springs. Switching between the two hides the seam by decaying the difference.
 */
import type { PlayerState } from "../../shared/types.ts";
import { BODY_H, BODY_R } from "../../shared/constants.ts";
import type { Ground } from "./ground.ts";
import { approach, clamp, lerp, sat, smooth, TAU } from "./math.ts";
import type { PoseGoal } from "./pose.ts";

/** Ankle height above the ground: the stroke's own thickness. */
export const SOLE = 3.6;
const FEET = BODY_H / 2;

export interface Leg {
  /** Drawn ankle, world. */
  x: number;
  y: number;
  /** Speed relative to the body, for the loose regime. */
  vx: number;
  vy: number;
  /** Seam left over from the last regime switch. */
  ex: number;
  ey: number;
  /** Where it is planted, and the step in progress. */
  gx: number;
  gy: number;
  sx: number;
  sy: number;
  step: number;
  dur: number;
  lift: number;
  /** 1 = sole flat on something, 0 = dangling. */
  flat: number;
  /** +1 front (A), -1 back (B). */
  side: number;
}
export const Gait = { Loose: 0, Idle: 1, Run: 2, Skid: 3 } as const;

export interface Legs {
  a: Leg;
  b: Leg;
  mode: number;
  phase: number;
  /** Smoothed speed along the ground, signed. */
  v: number;
  /** Vertical bounce of the hips, from the gait. */
  bob: number;
  /** 0..1 how much of a run this is. */
  run: number;
  skid: number;
}
const leg = (side: number): Leg => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  ex: 0,
  ey: 0,
  gx: 0,
  gy: 0,
  sx: 0,
  sy: 0,
  step: 1,
  dur: 0.13,
  lift: 7,
  flat: 1,
  side,
});
export const newLegs = (): Legs => ({
  a: leg(1),
  b: leg(-1),
  mode: Gait.Idle,
  phase: 0,
  v: 0,
  bob: 0,
  run: 0,
  skid: 0,
});

export function resetLegs(l: Legs, x: number, y: number, F: number): void {
  for (let i = 0; i < 2; i++) {
    const f = i ? l.b : l.a;
    f.x = f.gx = x + F * f.side * 15;
    f.y = f.gy = y + FEET - SOLE;
    f.vx = f.vy = f.ex = f.ey = 0;
    f.step = 1;
    f.flat = 1;
  }
  l.mode = Gait.Idle;
  l.v = 0;
  l.run = 0;
  l.skid = 0;
  l.bob = 0;
}

const swing = { x: 0, y: 0, flat: 0 };
/** Foot position over one gait cycle, relative to the hip line. x along travel, y up is negative. */
function gait(ph: number, S: number, duty: number, lift: number): void {
  ph -= Math.floor(ph);
  if (ph < duty) {
    const s = ph / duty;
    swing.x = S * (0.5 - s);
    swing.y = 0;
    swing.flat = 1;
    return;
  }
  const s = (ph - duty) / (1 - duty);
  // Hermite whose end speeds match the ground's, so touch-down and push-off have no kink.
  const m = (-S / duty) * (1 - duty);
  const s2 = s * s;
  const s3 = s2 * s;
  swing.x =
    (2 * s3 - 3 * s2 + 1) * (-S / 2) +
    (s3 - 2 * s2 + s) * m +
    (-2 * s3 + 3 * s2) * (S / 2) +
    (s3 - s2) * m;
  swing.y = -lift * (Math.sin(Math.PI * s) + 0.34 * Math.sin(TAU * s));
  swing.flat = 0;
}

/** Ankle height at world x, following the stroke's curve but never straying far from the collider. */
function level(g: Ground, p: PlayerState, x: number): number {
  const nominal = p.y + FEET;
  const y = g.floor(x, p.y + 12, 74);
  return (
    (Number.isNaN(y) ? nominal : clamp(y, nominal - 24, nominal + 20)) - SOLE
  );
}

export interface LegCtx {
  p: PlayerState;
  g: Ground;
  o: PoseGoal;
  F: number;
  hipX: number;
  hipY: number;
  /** Change of body velocity this frame, world. */
  dvx: number;
  dvy: number;
  /** How far the body travelled this frame. */
  bx: number;
  by: number;
  /** Motion of the ground stood on this frame. */
  mx: number;
  my: number;
  t: number;
  /** In the middle of a committed ground attack. */
  lunge: boolean;
}

export function updateLegs(l: Legs, c: LegCtx, dt: number): void {
  const { p, o, F } = c;
  const grounded = p.onGround > 0 && o.kick === 0;
  const speed = Math.abs(p.vx);
  const braking =
    grounded &&
    speed > 150 &&
    p.vx * c.dvx < 0 &&
    Math.abs(c.dvx) / Math.max(dt, 1e-3) > 2600;
  l.skid += (Number(braking) - l.skid) * approach(braking ? 26 : 12, dt);
  l.v += (p.vx - l.v) * approach(30, dt);

  let mode: number = Gait.Loose;
  // A committed blow is struck from planted feet, however fast the lunge carries them.
  const lunge = grounded && c.lunge;
  if (lunge) mode = Gait.Idle;
  else if (grounded)
    mode =
      l.skid > 0.45 && speed > 90
        ? Gait.Skid
        : speed > (l.mode === Gait.Run ? 45 : 75)
          ? Gait.Run
          : Gait.Idle;
  const was = l.mode;
  if (mode !== was) {
    l.mode = mode;
    if (mode === Gait.Run && was !== Gait.Skid) {
      // Start the cycle with whichever foot trails about to swing.
      const d = Math.sign(p.vx) || F;
      l.phase = (l.a.x - l.b.x) * d < 0 ? 0.36 : 0.86;
    }
    begin(l, l.a, c, mode);
    begin(l, l.b, c, mode);
  }

  const k = smooth(60, 560, speed);
  l.run +=
    ((mode === Gait.Run ? 0.25 + 0.75 * k : 0) - l.run) * approach(14, dt);
  const S = lerp(28, 56, k);
  const duty = lerp(0.62, 0.36, k);
  if (mode === Gait.Run) {
    l.phase += (speed * dt * duty) / S;
    // Lowest over the standing leg, highest in flight.
    l.bob +=
      (Math.cos((l.phase - duty / 2) * 2 * TAU) * lerp(1.2, 4.2, k) - l.bob) *
      approach(30, dt);
  } else l.bob += (0 - l.bob) * approach(16, dt);

  const fade = Math.exp(-(mode === Gait.Skid ? 30 : 16) * dt);
  for (let i = 0; i < 2; i++) {
    const f = i ? l.b : l.a;
    f.ex *= fade;
    f.ey *= fade;
    if (mode === Gait.Loose) loose(f, c, dt);
    else {
      goal(l, f, c, mode, dt);
      f.x = at.x + f.ex;
      f.y = Math.min(at.y + f.ey, at.floor);
      f.flat += (at.flat - f.flat) * approach(30, dt);
    }
  }
}

/** Remember the seam between where the foot is and where the new regime wants it. */
function begin(l: Legs, f: Leg, c: LegCtx, mode: number): void {
  if (mode === Gait.Loose) {
    f.vx = clamp(-c.p.vx * 0.25, -260, 260);
    f.vy = clamp(-c.p.vy * 0.12, -160, 160);
    return;
  }
  if (mode === Gait.Idle) {
    f.sx = f.x;
    f.sy = f.y;
    f.gx = f.x;
    f.gy = level(c.g, c.p, f.x);
    f.ex = f.ey = 0;
    f.ey = f.y - f.gy;
    f.step = 1;
    return;
  }
  goal(l, f, c, mode, 0);
  f.ex = f.x - at.x;
  f.ey = f.y - at.y;
}

const at = { x: 0, y: 0, flat: 0, floor: 0 };
function goal(l: Legs, f: Leg, c: LegCtx, mode: number, dt: number): void {
  const { p, g, o, F } = c;
  if (mode === Gait.Run) {
    const d = Math.sign(p.vx) || F;
    const k = smooth(60, 560, Math.abs(p.vx));
    const back = d === F ? 1 : 0.6;
    gait(
      l.phase + (f.side > 0 ? 0 : 0.5),
      lerp(28, 56, k),
      lerp(0.62, 0.36, k),
      lerp(8, 23, k) * back,
    );
    at.x = p.x + d * (swing.x + 3 * k);
    at.floor = level(g, p, at.x);
    at.y = at.floor + swing.y;
    at.flat = swing.flat;
    f.gx = at.x;
    f.gy = at.floor;
    return;
  }
  if (mode === Gait.Skid) {
    const d = Math.sign(p.vx) || F;
    // Leading heel dug in, the other leg folded under and dragging.
    const front = f.side * F * d > 0;
    at.x = p.x + d * (front ? 29 : -13);
    at.floor = at.y = level(g, p, at.x);
    at.flat = front ? 1 : 0.45;
    f.gx = at.x;
    f.gy = at.y;
    f.step = 1;
    return;
  }
  // Idle: planted until the body has wandered off, then one quick step.
  f.gx += c.mx;
  f.gy += c.my;
  f.sx += c.mx;
  f.sy += c.my;
  const lunge = f.side > 0 ? o.step : -o.step * 0.6;
  const want = p.x + F * (f.side * 15 + lunge) + clamp(p.vx * 0.06, -8, 8);
  const other = f.side > 0 ? l.b : l.a;
  // In a lunge the back foot stays behind and is dragged on its toes.
  if (c.lunge && f.side < 0) {
    const far = p.x - F * 39;
    if ((far - f.gx) * F > 0) f.gx = far;
    f.step = 1;
    f.gy = level(g, p, f.gx);
    at.x = f.gx;
    at.y = at.floor = f.gy;
    at.flat = 0.55;
    return;
  }
  const off = Math.abs(want - f.gx);
  if (
    f.step >= 1 &&
    dt > 0 &&
    off > 9 &&
    (other.step >= 0.55 || off > 34) &&
    (off >=
      Math.abs(
        p.x + F * (other.side * 15 + (other.side > 0 ? o.step : 0)) - other.gx,
      ) *
        0.6 ||
      other.step < 1)
  ) {
    f.step = 0;
    f.sx = f.gx;
    f.sy = f.gy;
    f.dur = c.lunge ? 0.05 : lerp(0.15, 0.07, smooth(12, 34, off));
    f.lift = clamp(off * 0.45, 4, 11);
  }
  if (f.step < 1) {
    f.step = sat(f.step + dt / f.dur);
    f.gx = want;
    f.gy = level(g, p, want);
    const s = smooth(0, 1, f.step);
    at.x = lerp(f.sx, f.gx, s);
    at.y = lerp(f.sy, f.gy, s) - Math.sin(Math.PI * f.step) * f.lift;
    at.floor = Math.max(f.sy, f.gy);
    at.flat = f.step > 0.8 ? 1 : 0.4;
  } else {
    if (dt > 0) f.gy = level(g, p, f.gx);
    at.x = f.gx;
    at.y = at.floor = f.gy;
    at.flat = 1;
  }
}

/** Dangling, kicking, or braced against a wall. */
function loose(f: Leg, c: LegCtx, dt: number): void {
  const { p, o, F, g } = c;
  const lead = f.side > 0;
  let tx: number;
  let ty: number;
  let hz = 6.5;
  let z = 0.5;
  let flat = 0;
  if (o.kick > 0) {
    tx = lead ? F * o.kx : F * -9;
    ty = lead ? o.ky : 25;
    hz = lead ? 34 : 14;
    z = 0.75;
  } else if (p.stun > 0) {
    // Knocked silly in mid-air: legs are just something attached to the hips.
    const drag = clamp(p.vx * 0.024, -20, 20);
    tx = F * (lead ? 8 : -7) - drag;
    ty = lead ? 38 : 41;
    hz = 4.2;
    z = 0.32;
  } else if (p.wall !== 0 && p.onGround === 0 && p.vy > -80) {
    // Both soles against the wall, one leg gathered to spring.
    const wx = p.x + p.wall * (BODY_R - SOLE);
    tx = wx - c.hipX;
    ty = (lead ? 21 : 38) + Math.sin(c.t * 38 + f.side) * 0.9;
    hz = 13;
    z = 0.8;
    flat = 1;
  } else {
    const up = smooth(150, 800, -p.vy);
    const down = smooth(60, 560, p.vy);
    hz = 6.5 + up * 4;
    const long = smooth(34, 80, p.airT) * down;
    const run = clamp(p.vx * F * 0.012, -8, 8);
    tx =
      F *
      (lead
        ? lerp(lerp(10, 11, up), 12, down)
        : lerp(lerp(-5, -13 - run, up), -14, down));
    ty = lead
      ? lerp(lerp(21, 20, up), 32, down)
      : lerp(lerp(29, 42, up), 37, down);
    // Falling for long: pedal at nothing.
    const w = c.t * 15 + (lead ? 0 : Math.PI);
    tx += Math.cos(w) * 10 * long;
    ty += Math.sin(w) * 8 * long - 2 * long;
    // About to land: reach for the ground.
    if (p.vy > 120) {
      const y = g.floor(p.x + F * f.side * 11, p.y + 14, 44 + p.vy * 0.09);
      if (!Number.isNaN(y)) {
        tx = lerp(tx, F * f.side * 13, 0.8);
        ty = lerp(ty, 43, 0.8);
        hz = 10;
      }
    }
  }
  let rx = f.x + c.bx - c.hipX;
  let ry = f.y + c.by - c.hipY;
  f.vx -= clamp(c.dvx, -900, 900) * 0.3;
  f.vy -= clamp(c.dvy, -900, 900) * 0.12;
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  const w = hz * TAU;
  for (let i = 0; i < n; i++) {
    f.vx = (f.vx + (tx - rx) * w * w * h) / (1 + 2 * z * w * h);
    f.vy = (f.vy + (ty - ry) * w * w * h) / (1 + 2 * z * w * h);
    rx += f.vx * h;
    ry += f.vy * h;
  }
  f.x = c.hipX + rx;
  f.y = c.hipY + ry;
  if (o.kick <= 0 && !flat) {
    const y = g.floor(f.x, p.y + 4, 60);
    if (!Number.isNaN(y) && f.y > y - SOLE) {
      f.y = y - SOLE;
      f.vy = Math.min(f.vy, 0);
      ry = f.y - c.hipY;
    }
  }
  f.gx = f.x;
  f.gy = f.y;
  f.flat += (flat - f.flat) * approach(20, dt);
}
