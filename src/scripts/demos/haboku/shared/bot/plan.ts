/**
 * A plan is a tiny motor programme: "run right, hold jump 30 ticks, steer onto that spot, kick off
 * walls on the way". The same function turns it into buttons in the look-ahead and in the real fight,
 * so what a bot predicts is what it does.
 */
import { Btn, Mat } from "../types.ts";
import { stepBody, type Body, type Env } from "./body.ts";
import { M } from "./phys.ts";

export const Air = {
  /** Keep pushing the take-off direction. */
  Hold: 0,
  /** Let go after `n` ticks. */
  Release: 1,
  /** Turn round after `n` ticks: up and over a ledge from outside. */
  Reverse: 2,
  /** Steer onto (tx). */
  Home: 3,
  /** Hug the wall on `dir`'s side until above ty, then steer onto tx. */
  Climb: 4,
} as const;

export interface Plan {
  /** 1 to jump at t = 0. */
  jump: number;
  dir: number;
  /** Ticks to hold jump. */
  hold: number;
  air: number;
  n: number;
  /** Kick off walls when touching one. */
  climb: number;
  /** Press down at the start to fall through a one-way stroke. */
  drop: number;
  /** Where to land (body centre). */
  tx: number;
  ty: number;
  /** Tick of the last wall kick, for holding jump long enough. */
  kick: number;
}

export const newPlan = (): Plan => ({
  jump: 0,
  dir: 0,
  hold: 0,
  air: 0,
  n: 0,
  climb: 0,
  drop: 0,
  tx: 0,
  ty: 0,
  kick: -99,
});
export function copyPlan(o: Plan, p: Plan): Plan {
  o.jump = p.jump;
  o.dir = p.dir;
  o.hold = p.hold;
  o.air = p.air;
  o.n = p.n;
  o.climb = p.climb;
  o.drop = p.drop;
  o.tx = p.tx;
  o.ty = p.ty;
  o.kick = p.kick;
  return o;
}
export function setPlan(
  o: Plan,
  jump: number,
  dir: number,
  hold: number,
  air: number,
  n: number,
  climb: number,
  tx: number,
  ty: number,
  drop = 0,
): Plan {
  o.jump = jump;
  o.dir = dir;
  o.hold = hold;
  o.air = air;
  o.n = n;
  o.climb = climb;
  o.tx = tx;
  o.ty = ty;
  o.drop = drop;
  o.kick = -99;
  return o;
}

/** Steer so the body comes to rest over tx. */
export function homeDir(
  x: number,
  vx: number,
  tx: number,
  ground: number,
): number {
  const a = ground ? M.friction : M.airAccel;
  const stop = (vx * (vx < 0 ? -vx : vx)) / (2 * a);
  const d = tx - x - stop;
  return d > 9 ? 1 : d < -9 ? -1 : 0;
}

export function planButtons(p: Plan, b: Body, t: number): number {
  let btn = 0;
  if (p.jump && t < p.hold) btn |= Btn.Jump;
  else if (p.climb && !b.ground && t > 4) {
    if (t - p.kick < 14) btn |= Btn.Jump;
    else if (b.near && b.vy > -260 && b.y > p.ty - 30 && !(b.prev & Btn.Jump)) {
      btn |= Btn.Jump;
      p.kick = t;
    }
  }
  if (p.drop && t < 3) btn |= Btn.Down;
  let d = p.dir;
  if (p.air === Air.Home) {
    if (!b.ground || !p.dir) d = homeDir(b.x, b.vx, p.tx, b.ground);
  } else if (p.air === Air.Climb) {
    if (b.y < p.ty - 24) d = homeDir(b.x, b.vx, p.tx, b.ground);
  } else if (t >= p.n) {
    if (p.air === Air.Release) d = 0;
    else if (p.air === Air.Reverse) d = -p.dir;
  }
  if (d > 0) btn |= Btn.Right;
  else if (d < 0) btn |= Btn.Left;
  return btn;
}

/** Outcome of a look-ahead. */
export interface Fate {
  dead: number;
  /** Landed on the ground. 0 with dead = 0 means still flying at the time limit. */
  land: number;
  x: number;
  y: number;
  seg: number;
  t: number;
  /** Ran against a wall on the way. */
  walls: number;
}
export const newFate = (): Fate => ({
  dead: 0,
  land: 0,
  x: 0,
  y: 0,
  seg: -2,
  t: 0,
  walls: 0,
});

const tmp = newPlan();

/** Run a plan forward from `b` (which is consumed) until it lands, dies or `max` ticks pass. */
export function fly(
  p: Plan,
  t0: number,
  b: Body,
  e: Env,
  max: number,
  out: Fate,
  settle = 0,
): Fate {
  copyPlan(tmp, p);
  const start = e.t;
  let left = b.ground ? 0 : 1;
  out.walls = 0;
  let t = 0;
  for (; t < max; t++) {
    stepBody(b, planButtons(tmp, b, t0 + t), e);
    if (b.dead) break;
    if (b.wall) out.walls = 1;
    if (!b.ground) left = 1;
    else if (left || t > 24) break;
  }
  out.dead = b.dead;
  out.land = !b.dead && b.ground ? 1 : 0;
  // A stroke that kills or a bounce pad is not a landing.
  if (out.land && b.seg >= 0 && e.g.mat[b.seg] === Mat.Deadly) out.dead = 1;
  out.x = b.x;
  out.y = b.y;
  out.seg = b.seg;
  out.t = t;
  // Coming down alive is not enough next to ink that kills: there is still all that speed to lose.
  if (out.land && !out.dead) {
    for (let i = 0; i < settle && !b.dead; i++)
      stepBody(
        b,
        Math.abs(b.vx) > 60 ? (b.vx > 0 ? Btn.Left : Btn.Right) : 0,
        e,
      );
    out.dead = b.dead;
  }
  e.t = start;
  return out;
}

/** Ticks a plan (and then standing still) survives, up to `max`. Consumes `b`. */
export function outlive(p: Plan, b: Body, e: Env, max: number): number {
  copyPlan(tmp, p);
  const start = e.t;
  let left = 0;
  let done = 0;
  let t = 0;
  for (; t < max; t++) {
    stepBody(b, done ? 0 : planButtons(tmp, b, t), e);
    if (b.dead) break;
    if (!b.ground) left = 1;
    else if (left || (!p.jump && t > 14)) done = 1;
  }
  e.t = start;
  return t;
}
