/** One living puppet: turns a capsule's state into joints. */
import { BODY_H, BODY_R, MAX_HP } from "../../shared/constants.ts";
import {
  Act,
  Phase,
  W,
  type PlayerState,
  type World,
} from "../../shared/types.ts";
import { hash } from "../../shared/rng.ts";
import {
  J,
  JN,
  LEN,
  newDoll,
  seize,
  stepDoll,
  SUB,
  tether,
  twist,
  type Doll,
} from "./doll.ts";
import type { Ground } from "./ground.ts";
import {
  Gait,
  newLegs,
  resetLegs,
  updateLegs,
  type LegCtx,
  type Legs,
} from "./legs.ts";
import {
  clamp,
  joint,
  lerp,
  pull,
  pullAngle,
  sat,
  smooth,
  spring,
  TAU,
  turn,
  type Pt,
  type Spring,
} from "./math.ts";
import {
  airborne,
  beat,
  dazed,
  guard,
  hold,
  newPose,
  perform,
  SHAPES,
  stance,
  type PoseGoal,
} from "./pose.ts";
import { strike } from "./timing.ts";

export interface Rig {
  slot: number;
  /** Joints in world space, now and last frame. */
  j: Float32Array;
  was: Float32Array;
  hx: Spring;
  hy: Spring;
  lean: Spring;
  bend: Spring;
  len: Spring;
  head: Spring;
  ax: Spring;
  ay: Spring;
  bx: Spring;
  by: Spring;
  w: Spring;
  face: Spring;
  grip: Spring;
  open: Spring;
  legs: Legs;
  doll: Doll;
  /** 1 = pure ragdoll, 0 = pure rig. */
  limp: number;
  tumbling: boolean;
  carry: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Own clock, runs with world time and stops in hit-stop. */
  t: number;
  live: boolean;
  act: number;
  actT: number;
  actN: number;
  /** Counts every new act, so smears know when to start. */
  serial: number;
  /** beat() of the current act. */
  k: number;
  /** Seconds since last on the ground / since the last hit. */
  hurt: number;
  /** Seconds left to race into the pose that hit-stop will hold. */
  rush: number;
  frozen: boolean;
  /** The act may not look earlier than this, once a blow has landed. */
  kMin: number;
  /** Tremble offset, already applied to the joints. */
  shake: number;
  facing: number;
  weapon: number;
  /** Seconds since the weapon in hand changed. */
  held: number;
}

export const newRig = (slot: number): Rig => ({
  slot,
  j: new Float32Array(JN * 2),
  was: new Float32Array(JN * 2),
  hx: spring(),
  hy: spring(7),
  lean: spring(),
  bend: spring(),
  len: spring(1),
  head: spring(),
  ax: spring(15),
  ay: spring(),
  bx: spring(10),
  by: spring(4),
  w: spring(),
  face: spring(1),
  grip: spring(),
  open: spring(0.3),
  legs: newLegs(),
  doll: newDoll(),
  limp: 0,
  tumbling: false,
  carry: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  t: slot * 1.37,
  live: false,
  act: 0,
  actT: 0,
  actN: 0,
  serial: 0,
  k: 0,
  hurt: 9,
  rush: 0,
  frozen: false,
  kMin: 0,
  shake: 0,
  facing: 1,
  weapon: 0,
  held: 9,
});

const o: PoseGoal = newPose();
const tmp: Pt = { x: 0, y: 0 };
const mov: Pt = { x: 0, y: 0 };
const ctx: LegCtx = {
  p: null as unknown as PlayerState,
  g: null as unknown as Ground,
  o,
  F: 1,
  hipX: 0,
  hipY: 0,
  dvx: 0,
  dvy: 0,
  bx: 0,
  by: 0,
  mx: 0,
  my: 0,
  t: 0,
  lunge: false,
};

export function resetRig(r: Rig, p: PlayerState): void {
  const F = p.facing >= 0 ? 1 : -1;
  r.x = p.x;
  r.y = p.y;
  r.vx = p.vx;
  r.vy = p.vy;
  r.live = true;
  r.limp = 0;
  r.tumbling = false;
  r.act = 0;
  r.hurt = 9;
  r.facing = F;
  r.face.x = F;
  r.face.v = 0;
  for (const s of [
    r.hx,
    r.hy,
    r.lean,
    r.bend,
    r.len,
    r.head,
    r.ax,
    r.ay,
    r.bx,
    r.by,
    r.w,
    r.grip,
    r.open,
  ])
    s.v = 0;
  r.hx.x = 0;
  r.hy.x = 7;
  r.lean.x = 0.1 * F;
  r.bend.x = 2;
  r.len.x = 1;
  r.head.x = 0.1 * F;
  r.ax.x = F * 16;
  r.ay.x = 4;
  r.bx.x = F * 10;
  r.by.x = 6;
  r.w.x = p.aim;
  r.grip.x = 0;
  resetLegs(r.legs, p.x, p.y, F);
  solve(r, p);
  r.was.set(r.j);
}

export function updateRig(
  r: Rig,
  p: PlayerState,
  w: World,
  g: Ground,
  dt: number,
): void {
  if (!r.live || Math.abs(p.x - r.x) + Math.abs(p.y - r.y) > 420)
    resetRig(r, p);
  r.was.set(r.j);
  const frozen = p.freeze > 0;
  // Hit-stop holds the drawing; only a tremble is left. But it must hold the moment of impact, so the
  // first few frames are spent racing there: blade through the target, body bent around the fist.
  if (frozen && !r.frozen) r.rush = 0.05;
  r.frozen = frozen;
  const rdt =
    Math.min(dt, 0.05) *
    (!frozen ? clamp(w.ts, 0.02, 2) : r.rush > 0 ? 1 : 0.02);
  r.rush -= dt;
  r.t += rdt;
  r.hurt += rdt;
  r.held += rdt;
  const F = p.facing >= 0 ? 1 : -1;
  r.facing = F;
  if (p.weapon !== r.weapon) {
    r.weapon = p.weapon;
    r.held = 0;
  }

  // A new act starts when the id changes or its clock runs backwards by more than netcode jitter.
  if (p.act !== r.act || p.actN !== r.actN || p.actT < r.actT - 4)
    if (p.act !== Act.None) {
      r.serial++;
      r.kMin = 0;
    }
  r.act = p.act;
  r.actT = p.actT;
  r.actN = p.actN;
  const win = strike(p);
  if (
    frozen &&
    p.actT >= win.from &&
    (p.act === Act.Punch ||
      p.act === Act.Kick ||
      p.act === Act.Slash ||
      p.act === Act.Thrust)
  )
    r.kMin = 1.62;
  r.k = Math.max(r.kMin, beat(p.act, p.actT, p.actDur, win.from, win.to));

  const dvx = clamp(p.vx - r.vx, -1700, 1700);
  const dvy = clamp(p.vy - r.vy, -1700, 1700);
  const bx = p.x - r.x;
  const by = p.y - r.y;
  r.x = p.x;
  r.y = p.y;
  r.vx = p.vx;
  r.vy = p.vy;

  aimPose(r, p, w, F);
  kickBack(r, p, dvx, dvy, F);

  const n = Math.max(1, Math.ceil(rdt * 240));
  const h = rdt / n;
  const shape = SHAPES[p.weapon] ?? SHAPES[0]!;
  const goalW = F > 0 ? o.w : Math.PI - o.w;
  const wild = p.act !== Act.None || p.blockT > 0;
  const whz = wild ? Math.max(o.hz, shape.hz) : shape.hz;
  for (let i = 0; i < n; i++) {
    pull(r.face, F, 9, 0.8, h);
    pull(r.hx, o.hipX * F, o.hz * 0.8, 0.75, h);
    pull(r.hy, o.hipY, Math.min(o.hz, 12) * 0.72, 0.62, h);
    pull(r.lean, o.lean * F, o.hz * 0.8, 0.68, h);
    pull(r.bend, o.bend * F, o.hz * 0.8, 0.6, h);
    pull(r.len, o.len, 10, 0.55, h);
    pull(r.head, o.head * F, Math.min(o.hz, 14) * 0.7, 0.5, h);
    pull(r.ax, o.ax * F, o.hz, o.z, h);
    pull(r.ay, o.ay, o.hz, o.z, h);
    pull(r.bx, o.bx * F, o.hz, o.z, h);
    pull(r.by, o.by, o.hz, o.z, h);
    pull(r.grip, o.grip, 11, 1, h);
    pull(r.open, o.open, 9, 0.6, h);
    pullAngle(r.w, goalW, whz, wild ? 0.85 : 0.6, h);
  }

  mov.x = mov.y = 0;
  if (p.onGround && p.groundStroke >= 0)
    g.carry(p.groundStroke, p.x, p.y + BODY_H / 2, mov);
  ctx.p = p;
  ctx.g = g;
  ctx.F = F;
  ctx.hipX = p.x + r.hx.x;
  ctx.hipY = p.y + r.hy.x;
  ctx.dvx = dvx;
  ctx.dvy = dvy;
  ctx.bx = bx;
  ctx.by = by;
  ctx.mx = mov.x;
  ctx.my = mov.y;
  ctx.t = r.t;
  ctx.lunge =
    r.k < 2.5 &&
    (p.act === Act.Punch || p.act === Act.Slash || p.act === Act.Thrust);
  if (rdt > 0) updateLegs(r.legs, ctx, rdt);

  solve(r, p);
  goLimp(r, p, g, rdt, bx, by);
  tremble(r, p, dt);
}

/** Pick the pose for this moment. */
function aimPose(r: Rig, p: PlayerState, w: World, F: number): void {
  const a = Math.atan2(Math.sin(p.aim), F * Math.cos(p.aim));
  const t = r.t;
  stance(o, a, t);
  hold(o, p.weapon, a, t, p.ammo);
  const runV = p.vx * F;
  const run = r.legs.run;
  const busy = p.act !== Act.None || p.blockT > 0;

  if (p.onGround) {
    // Lean into speed and, more, into the change of speed.
    o.lean += clamp(runV * 0.00052, -0.16, 0.34) * run;
    o.hipY += r.legs.bob + run * 1.5 + 5 * r.legs.skid;
    o.lean -= 0.5 * r.legs.skid * Math.sign(runV || 1);
    if (run > 0.05) {
      const s = Math.sin(r.legs.phase * TAU);
      const c = Math.cos(r.legs.phase * TAU);
      const free = p.weapon === W.None;
      // Arms pump against the legs; a held weapon only bounces.
      const amp = 19 * run;
      if (free) {
        o.ax = lerp(o.ax, 3 - s * amp, run);
        o.ay = lerp(o.ay, 14 - Math.abs(s) * 7 + s * 5, run);
      } else {
        o.ay += c * 2 * run;
        o.w += c * 0.06 * run;
      }
      if (o.grip < 0.5) {
        o.bx = lerp(o.bx, 1 + s * amp, run * (free ? 1 : 0.75));
        o.by = lerp(
          o.by,
          14 - Math.abs(s) * 7 - s * 5,
          run * (free ? 1 : 0.75),
        );
      }
      o.head += 0.06 * run;
      o.bend += s * 1.4 * run;
      o.hz = lerp(o.hz, 13, run);
    }
  } else if (p.wall !== 0 && p.vy > -80) {
    const side = p.wall * F; // +1 facing the wall
    o.hipX = side * -1;
    o.hipY = 6;
    o.lean = -side * 0.3;
    o.bend = side * -3;
    o.head = -side * 0.1 + a * 0.2 + 0.1;
    // One hand drags down the wall.
    const reach = p.wall * (BODY_R - 1) * F;
    o.bx = reach - (o.hipX + Math.sin(o.lean) * LEN.torso);
    o.by = -17 + Math.sin(t * 38) * 1.2;
    o.grip = 0;
    o.hz = 14;
  } else
    airborne(
      o,
      p.vy,
      runV,
      p.airT,
      t,
      busy || o.grip > 0.5,
      p.weapon === W.None,
    );

  // Losing: the body folds over its wound. Only between blows, a blow is always struck in full.
  if (p.onGround && !busy) {
    const e = (1 - smooth(0.08, 0.66, p.hp / MAX_HP)) * (1 - 0.55 * run);
    const pant = Math.sin(t * 6.5) * e;
    o.lean += e * 0.3 + pant * 0.03;
    o.bend += e * 3;
    o.hipY += e * 5 + pant;
    o.head += e * 0.32;
    o.ay += e * 8;
    if (o.grip < 0.5) {
      o.bx = lerp(o.bx, 6, e);
      o.by = lerp(o.by, 19, e);
    }
  }

  if (p.stun > 0 && p.act === Act.None) dazed(o, t + r.slot);
  else if (p.blockT > 0) guard(o, p.weapon, a, p.blockT, p.guard, t);
  else if (p.act !== Act.None) {
    const lift = p.onGround ? 1 : 0.35;
    const y0 = o.hipY;
    const len = o.len;
    perform(o, p.act, r.k, p.actN, a, p.weapon, p.charge, t);
    if (!p.onGround && p.act !== Act.Kick) {
      o.hipY = lerp(y0, o.hipY, lift);
      o.hipX *= 0.6;
      o.len = len;
      o.step = 0;
    }
  } else if (p.guard < 0.3 && p.onGround) {
    // Guard spent: winded, hands on the way down.
    const e = 1 - smooth(0.05, 0.3, p.guard);
    const pant = Math.sin(t * 9);
    o.lean += e * (0.3 + pant * 0.05);
    o.hipY += e * (5 + pant * 1.2);
    o.head += e * 0.25;
    o.ay += e * 9;
    o.by += e * 10;
    o.w += e * 0.5;
  } else if (
    w.phase >= Phase.RoundEnd &&
    w.winner === p.slot &&
    p.onGround &&
    r.legs.run < 0.1
  ) {
    // Won it: weapon to the sky.
    const b = Math.abs(Math.sin(t * 5));
    o.ax = 9;
    o.ay = -31 + b * 3;
    o.w = -1.35 + Math.sin(t * 5) * 0.12;
    o.grip = 0;
    o.bx = 7;
    o.by = 17;
    o.lean = -0.12;
    o.bend = -4;
    o.head = -0.25;
    o.hipY = 5 - b * 3;
    o.open = 1;
  }

  // A long weapon stays out of the floor.
  if (p.onGround && p.weapon && p.act !== Act.Paint) {
    const tip = SHAPES[p.weapon]!.tip;
    const room = p.y + BODY_H / 2 - 3 - r.j[J.HandA * 2 + 1]!;
    if (tip > 30 && Math.sin(o.w) * tip > room) {
      const m = Math.asin(clamp(room / tip, -0.2, 1));
      o.w = Math.cos(o.w) >= 0 ? m : Math.PI - m;
    }
  }

  // Two hands on one shaft: the off hand goes where the grip is.
  if (o.grip > 0.01) {
    const g2 = SHAPES[p.weapon]!.grip2;
    o.bx = lerp(o.bx, o.ax + Math.cos(o.w) * g2, o.grip);
    o.by = lerp(o.by, o.ay + Math.sin(o.w) * g2, o.grip);
  }
}

/** The body's own inertia: whatever the collider does, the loose parts do later. */
function kickBack(
  r: Rig,
  p: PlayerState,
  dvx: number,
  dvy: number,
  F: number,
): void {
  const loose = p.act !== Act.None ? 0.35 : 1;
  r.hx.v -= dvx * 0.12 * loose;
  if (dvy < 0 && p.onGround)
    r.hy.v += Math.min(-dvy, 1500) * 0.72; // landing: knees take it
  else r.hy.v -= clamp(dvy, -1200, 1200) * 0.06;
  if (dvy < -500 && !p.onGround) r.len.v += 2.4;
  r.lean.v -= dvx * 0.0065 * loose;
  r.head.v -= dvx * 0.012 * loose;
  if (p.onGround && dvy < -200) r.head.v += F * -dvy * 0.009;
  const k = 0.42 * loose;
  r.ax.v -= dvx * k;
  r.ay.v -= dvy * k * 0.8;
  r.bx.v -= dvx * k;
  r.by.v -= dvy * k * 0.8;
  // Weapon tip lags the hand.
  r.w.v -=
    ((-Math.sin(r.w.x) * dvx + Math.cos(r.w.x) * dvy) * 0.011 * loose * 60) /
    (SHAPES[p.weapon]?.tip ?? 40);
}

const set = (j: Float32Array, i: number, x: number, y: number) => {
  j[i * 2] = x;
  j[i * 2 + 1] = y;
};

/** Springs to joints. */
function solve(r: Rig, p: PlayerState): void {
  const { j, legs } = r;
  const f = r.face.x;
  let hx = p.x + clamp(r.hx.x, -20, 20);
  let hy = p.y + clamp(r.hy.x, -10, 30);
  // The hip may not rise further than the planted legs allow.
  if (legs.mode !== Gait.Loose) {
    const reach = (LEN.thigh + LEN.shin) * 1.015;
    for (let i = 0; i < 2; i++) {
      const l = i ? legs.b : legs.a;
      if (l.flat < 0.6 || l.step < 1) continue;
      const dx = Math.min(Math.abs(l.x - hx), reach * 0.86);
      hy = Math.max(hy, l.y - Math.sqrt(reach * reach - dx * dx));
    }
    hy = Math.min(hy, Math.min(legs.a.y, legs.b.y) - 11);
  }
  const L = LEN.torso * clamp(r.len.x, 0.8, 1.25);
  const s = Math.sin(r.lean.x);
  const c = Math.cos(r.lean.x);
  const nx = hx + s * L;
  const ny = hy - c * L;
  set(j, J.Hip, hx, hy);
  set(j, J.Neck, nx, ny);
  const b = clamp(r.bend.x, -10, 10);
  const wx = (hx + nx) / 2 - c * b;
  const wy = (hy + ny) / 2 - s * b;
  set(j, J.Waist, wx, wy);
  set(j, J.Loin, wx, wy);
  const ha = r.lean.x * 0.6 + r.head.x;
  set(j, J.Head, nx + Math.sin(ha) * LEN.head, ny - Math.cos(ha) * LEN.head);

  // Hands hang off the shoulder and cannot leave their reach.
  const reach = LEN.upper + LEN.fore;
  arm(r.ax, r.ay, reach);
  let ax = nx + r.ax.x;
  let ay = ny + 3 + r.ay.x;
  arm(r.bx, r.by, reach);
  let bx = nx + r.bx.x;
  let by = ny + 3 + r.by.x;
  const g = sat(r.grip.x);
  if (g > 0.01) {
    const g2 = SHAPES[p.weapon]?.grip2 ?? 0;
    bx = lerp(bx, ax + Math.cos(r.w.x) * g2, g);
    by = lerp(by, ay + Math.sin(r.w.x) * g2, g);
  }
  set(j, J.HandA, ax, ay);
  set(j, J.HandB, bx, by);
  joint(nx, ny + 3, ax, ay, LEN.upper, LEN.fore, f, tmp);
  set(j, J.ElbowA, tmp.x, tmp.y);
  joint(nx, ny + 3, bx, by, LEN.upper, LEN.fore, f, tmp);
  set(j, J.ElbowB, tmp.x, tmp.y);

  for (let i = 0; i < 2; i++) {
    const l = i ? legs.b : legs.a;
    let fx = l.x;
    let fy = l.y;
    const d = Math.hypot(fx - hx, fy - hy);
    const max = (LEN.thigh + LEN.shin) * 1.06;
    if (d > max) {
      fx = hx + ((fx - hx) / d) * max;
      fy = hy + ((fy - hy) / d) * max;
    }
    joint(hx, hy, fx, fy, LEN.thigh, LEN.shin, -f, tmp);
    set(j, i ? J.KneeB : J.KneeA, tmp.x, tmp.y);
    set(j, i ? J.FootB : J.FootA, fx, fy);
  }
}

function arm(x: Spring, y: Spring, reach: number): void {
  const d = Math.hypot(x.x, y.x);
  if (d <= reach) return;
  const ux = x.x / d;
  const uy = y.x / d;
  x.x = ux * reach;
  y.x = uy * reach;
  const v = x.v * ux + y.v * uy;
  if (v > 0) {
    x.v -= ux * v;
    y.v -= uy * v;
  }
}

/** Knocked off their feet: hand the joints to the ragdoll, and take them back afterwards. */
function goLimp(
  r: Rig,
  p: PlayerState,
  g: Ground,
  rdt: number,
  bx: number,
  by: number,
): void {
  const down = p.tumble > 0;
  if (down && !r.tumbling) {
    r.tumbling = true;
    const spin = clamp(p.vx * 0.012, -9, 9) || 3;
    seize(
      r.doll,
      r.limp > 0 ? r.was : r.j,
      r.was,
      1,
      r.face.x,
      p.vx,
      p.vy,
      spin,
      0,
    );
    r.limp = 1;
    r.carry = 0;
  }
  if (!down && r.tumbling) {
    r.tumbling = false;
    wake(r, p);
    solve(r, p);
  }
  if (r.limp <= 0) return;

  r.carry += rdt;
  const d = r.doll;
  const n = Math.min(12, Math.floor(r.carry / SUB));
  r.carry = n === 12 ? 0 : r.carry - n * SUB;
  const spin = down && !p.onGround ? clamp(p.vx * 0.055, -26, 26) : 0;
  for (let i = 0; i < n; i++) {
    const u = (i + 1) / n - 1;
    stepDoll(d, g, 2700 * g.gravity, 0.6, n);
    if (spin) twist(d, spin * 9);
    // Sink toward the ground when sprawled; the collider's centre is well above it.
    tether(
      d,
      p.x + bx * u,
      p.y + by * u + (p.onGround ? 19 : 2),
      down ? 0.16 : 0.3,
    );
  }
  if (!down) {
    r.limp = Math.max(0, r.limp - rdt / 0.16);
    const k = smooth(0, 1, r.limp);
    for (let i = 0; i < JN * 2; i++) r.j[i] = lerp(r.j[i]!, d.p[i]!, k);
  } else r.j.set(d.p);
}

/** Read spring positions back out of the ragdoll, so getting up starts from where it lies. */
function wake(r: Rig, p: PlayerState): void {
  const q = r.doll.p;
  const hx = q[J.Hip * 2]!;
  const hy = q[J.Hip * 2 + 1]!;
  const nx = q[J.Neck * 2]!;
  const ny = q[J.Neck * 2 + 1]!;
  r.hx.x = clamp(hx - p.x, -18, 18);
  r.hy.x = clamp(hy - p.y, -8, 28);
  r.lean.x = Math.atan2(nx - hx, hy - ny);
  r.lean.v = 0;
  r.head.x = clamp(
    turn(r.lean.x * 0.6, Math.atan2(q[0]! - nx, ny - q[1]!)),
    -1.2,
    1.2,
  );
  r.ax.x = q[J.HandA * 2]! - nx;
  r.ay.x = q[J.HandA * 2 + 1]! - ny - 3;
  r.bx.x = q[J.HandB * 2]! - nx;
  r.by.x = q[J.HandB * 2 + 1]! - ny - 3;
  for (const s of [r.hx, r.hy, r.ax, r.ay, r.bx, r.by]) s.v = 0;
  r.legs.a.x = q[J.FootA * 2]!;
  r.legs.a.y = q[J.FootA * 2 + 1]!;
  r.legs.b.x = q[J.FootB * 2]!;
  r.legs.b.y = q[J.FootB * 2 + 1]!;
  r.legs.mode = Gait.Loose;
}

/** Hit-stop: the pose is held, but the line shakes with the force still in it. */
function tremble(r: Rig, p: PlayerState, dt: number): void {
  const want =
    p.freeze > 0
      ? Math.min(3.4, 0.7 + p.freeze * 0.28) *
        (p.tumble > 0 || p.stun > 0 || r.hurt < 0.1 ? 1 : 0.4)
      : 0;
  r.shake = want > r.shake ? want : r.shake * Math.exp(-30 * dt);
  if (r.shake < 0.05) return;
  shakeStep++;
  const s = r.shake;
  const ox = (hash(shakeStep, r.slot) - 0.5) * 2 * s;
  const oy = (hash(shakeStep, r.slot + 40) - 0.5) * s;
  for (let i = 0; i < JN; i++) {
    r.j[i * 2] = r.j[i * 2]! + ox + (hash(shakeStep, i + 90) - 0.5) * s * 0.7;
    r.j[i * 2 + 1] =
      r.j[i * 2 + 1]! + oy + (hash(shakeStep, i + 190) - 0.5) * s * 0.7;
  }
}
let shakeStep = 0;

/** A blow lands: limbs jolt before the body has moved. */
export function flinch(r: Rig, dx: number, dy: number, damage: number): void {
  r.hurt = 0;
  const k = Math.min(1, 0.35 + damage / 60) / (Math.hypot(dx, dy) || 1);
  const ux = dx * k;
  const uy = dy * k;
  r.lean.v += ux * 15;
  r.head.v += ux * 30;
  r.bend.v -= ux * 260;
  r.ax.v -= ux * 480;
  r.bx.v -= ux * 620;
  r.ay.v -= uy * 260 + 150;
  r.by.v -= uy * 260 + 210;
  r.hx.v += ux * 210;
}
