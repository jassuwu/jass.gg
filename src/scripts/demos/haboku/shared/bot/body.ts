/**
 * A pocket version of the fighter's movement: position, velocity, ground, wall. Bots use it to look
 * a second into the future ("if I press this, where do I land?") many times cheaper than step().
 * Numbers come from phys.ts, which takes them from sim/tuning.ts.
 */
import { BODY_H, BODY_R, KILL } from "../constants.ts";
import type { PlayerState, World } from "../types.ts";
import { Btn, Mat } from "../types.ts";
import { cellAt, posed, type Geo } from "./geo.ts";
import { M } from "./phys.ts";

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: number;
  /** Segment stood on, -1 for painted ground, -2 for nothing. */
  seg: number;
  /** Ground normal. */
  nx: number;
  ny: number;
  wall: number;
  /** Side of a wall close enough to kick off, if not quite touching. */
  near: number;
  coyote: number;
  buf: number;
  prev: number;
  /** Rising from a jump that can still be cut short. */
  rising: number;
  dead: number;
}

export const newBody = (): Body => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  ground: 0,
  seg: -2,
  nx: 0,
  ny: -1,
  wall: 0,
  near: 0,
  coyote: 0,
  buf: 0,
  prev: 0,
  rising: 0,
  dead: 0,
});

export function copyBody(o: Body, b: Body): Body {
  o.x = b.x;
  o.y = b.y;
  o.vx = b.vx;
  o.vy = b.vy;
  o.ground = b.ground;
  o.seg = b.seg;
  o.nx = b.nx;
  o.ny = b.ny;
  o.wall = b.wall;
  o.near = b.near;
  o.coyote = b.coyote;
  o.buf = b.buf;
  o.prev = b.prev;
  o.rising = b.rising;
  o.dead = b.dead;
  return o;
}

export function placeBody(
  o: Body,
  x: number,
  y: number,
  vx: number,
  vy: number,
  ground: number,
): Body {
  o.x = x;
  o.y = y;
  o.vx = vx;
  o.vy = vy;
  o.ground = ground;
  o.seg = -2;
  o.nx = 0;
  o.ny = -1;
  o.wall = o.near = 0;
  o.coyote = ground ? M.coyote : 0;
  o.buf = 0;
  o.prev = 0;
  o.rising = 0;
  o.dead = 0;
  return o;
}

export function bodyFrom(o: Body, p: PlayerState, g: Geo): Body {
  o.x = p.x;
  o.y = p.y;
  o.vx = p.vx;
  o.vy = p.vy;
  o.ground = p.onGround ? 1 : 0;
  o.seg = p.onGround
    ? p.groundStroke >= 0
      ? g.level.strokes[p.groundStroke].chunk0
      : -1
    : -2;
  o.nx = 0;
  o.ny = -1;
  if (p.onGround) {
    // Velocity runs along the ground, so it tells the slope.
    const v = Math.hypot(p.vx, p.vy);
    if (v > 40) {
      const k = p.vx < 0 ? -1 : 1;
      o.nx = (p.vy / v) * k;
      o.ny = (-p.vx / v) * k;
    }
  }
  o.wall = o.near = p.wall;
  o.coyote = p.coyote;
  o.buf = p.jumpBuf;
  o.prev = p.buttons;
  o.rising = !p.onGround && p.vy < 0 && p.buttons & Btn.Jump ? 1 : 0;

  o.dead = 0;
  return o;
}

/** Everything a look-ahead needs to know about the stage. One per call site, refilled each tick. */
export interface Env {
  g: Geo;
  w: World;
  /** levelT of the tick being simulated. */
  t: number;
  grav: number;
  /** Surface that kills, or a huge number. */
  sea: number;
  /** How fast that surface rises, px per tick. */
  seaV: number;
  /** Sideways acceleration from wind. */
  wind: number;
  /** Top speed: depends on what the hands are busy with. */
  run: number;
}

const SPINE = BODY_H / 2 - BODY_R;
const FEET = BODY_H / 2;

// Ink near the body this tick, copied side by side.
const MAXC = 96;
let cn = 0;
const cSeg = new Int16Array(MAXC);
const cMat = new Uint8Array(MAXC);
const cSkip = new Uint8Array(MAXC);
const cax = new Float64Array(MAXC);
const cay = new Float64Array(MAXC);
const car = new Float64Array(MAXC);
const cbx = new Float64Array(MAXC);
const cby = new Float64Array(MAXC);
const cbr = new Float64Array(MAXC);
/** How far this ink moves this tick, at the body. */
const cvx = new Float64Array(MAXC);
const cvy = new Float64Array(MAXC);
let oneWay = false;
/** Stroke of each segment of the stage being gathered. */
let gStroke: Int16Array = new Int16Array(0);
let nx = 0;
let ny = 0;

function add(
  seg: number,
  mat: number,
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): void {
  if (cn >= MAXC) return;
  cSeg[cn] = seg;
  cMat[cn] = mat;
  cSkip[cn] = 0;
  cax[cn] = ax;
  cay[cn] = ay;
  car[cn] = ar;
  cbx[cn] = bx;
  cby[cn] = by;
  cbr[cn] = br;
  cvx[cn] = cvy[cn] = 0;
  if (mat === Mat.OneWay) oneWay = true;
  cn++;
}

function gather(b: Body, e: Env, reach: number): void {
  cn = 0;
  oneWay = false;
  const g = e.g;
  gStroke = g.stroke;
  const chunks = e.w.chunks;
  const x0 = b.x - BODY_R - reach;
  const x1 = b.x + BODY_R + reach;
  const y0 = b.y - FEET - reach;
  const y1 = b.y + FEET + reach;
  const c = cellAt(b.x, b.y);
  if (c >= 0) {
    const { ax, ay, ar, bx, by, br } = g;
    for (let i = g.start[c], end = g.start[c + 1]; i < end; i++) {
      const k = g.items[i];
      if (!chunks[k]) continue;
      const r = ar[k] > br[k] ? ar[k] : br[k];
      const lx = ax[k] < bx[k] ? ax[k] : bx[k];
      const hx = ax[k] < bx[k] ? bx[k] : ax[k];
      if (lx - r > x1 || hx + r < x0) continue;
      const ly = ay[k] < by[k] ? ay[k] : by[k];
      const hy = ay[k] < by[k] ? by[k] : ay[k];
      if (ly - r > y1 || hy + r < y0) continue;
      add(k, g.mat[k], ax[k], ay[k], ar[k], bx[k], by[k], br[k]);
    }
  }
  const mv = g.movers;
  for (let i = 0; i < mv.length; i++) {
    const m = mv[i];
    const pose = posed(m, e.t + M.ts);
    const co = pose.c;
    const si = pose.s;
    let dx = m.cx - pose.cx;
    let dy = m.cy - pose.cy;
    const wx = pose.cx + dx * co - dy * si + pose.tx;
    const wy = pose.cy + dx * si + dy * co + pose.ty;
    const rr = m.rad + FEET + reach;
    if ((b.x - wx) * (b.x - wx) + (b.y - wy) * (b.y - wy) > rr * rr) continue;
    const pose2 = posed(m, e.t);
    const dr = pose.rot - pose2.rot;
    const vx = dr ? -dr * (b.y + FEET - pose.cy) : pose.tx - pose2.tx;
    const vy = dr ? dr * (b.x - pose.cx) : pose.ty - pose2.ty;
    for (let k = m.s0; k < m.s1; k++) {
      if (!chunks[k]) continue;
      dx = g.ax[k] - pose.cx;
      dy = g.ay[k] - pose.cy;
      const ax = pose.cx + dx * co - dy * si + pose.tx;
      const ay = pose.cy + dx * si + dy * co + pose.ty;
      dx = g.bx[k] - pose.cx;
      dy = g.by[k] - pose.cy;
      const bx = pose.cx + dx * co - dy * si + pose.tx;
      const by = pose.cy + dx * si + dy * co + pose.ty;
      const r = 30;
      if (
        Math.min(ax, bx) - r > x1 ||
        Math.max(ax, bx) + r < x0 ||
        Math.min(ay, by) - r > y1 ||
        Math.max(ay, by) + r < y0
      )
        continue;
      add(k, g.mat[k], ax, ay, g.ar[k], bx, by, g.br[k]);
      cvx[cn - 1] = vx;
      cvy[cn - 1] = vy;
    }
  }
  const paint = e.w.paint;
  for (let i = 0; i < paint.length; i++) {
    const s = paint[i];
    if (s.life < e.t - e.w.levelT) continue;
    if (
      Math.min(s.x1, s.x2) - s.r > x1 ||
      Math.max(s.x1, s.x2) + s.r < x0 ||
      Math.min(s.y1, s.y2) - s.r > y1 ||
      Math.max(s.y1, s.y2) + s.r < y0
    )
      continue;
    add(-1, Mat.Solid, s.x1, s.y1, s.r, s.x2, s.y2, s.r);
    if (sep(cn - 1, b.x, b.y) < -4) cSkip[cn - 1] = 1;
  }
}

/** Distance from a point to ink i. Sets the normal. */
function sepAt(i: number, px: number, py: number): number {
  const ax = cax[i];
  const ay = cay[i];
  const ex = cbx[i] - ax;
  const ey = cby[i] - ay;
  const l2 = ex * ex + ey * ey;
  let t = l2 > 0 ? ((px - ax) * ex + (py - ay) * ey) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - ax - ex * t;
  const dy = py - ay - ey * t;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > 1e-9) {
    nx = dx / d;
    ny = dy / d;
  } else {
    nx = 0;
    ny = -1;
  }
  return d - car[i] - (cbr[i] - car[i]) * t;
}

/** Distance from the body to ink i. */
function sep(i: number, x: number, y: number): number {
  const ay = cay[i];
  const by = cby[i];
  const top = y - SPINE;
  const bot = y + SPINE;
  if (ay >= bot && by >= bot) return sepAt(i, x, bot) - BODY_R;
  if (ay <= top && by <= top) return sepAt(i, x, top) - BODY_R;
  const ax = cax[i];
  const bx = cbx[i];
  if ((ax - x) * (bx - x) < 0) {
    const cy = ay + ((x - ax) / (bx - ax)) * (by - ay);
    if (cy > top && cy < bot) {
      const l = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) || 1;
      let mx = -(by - ay) / l;
      let my = (bx - ax) / l;
      if ((x - ax) * mx + (y - ay) * my < 0) {
        mx = -mx;
        my = -my;
      }
      const d0 = (x - ax) * mx + (top - ay) * my;
      const d1 = (x - ax) * mx + (bot - ay) * my;
      nx = mx;
      ny = my;
      return (d0 < d1 ? d0 : d1) - (car[i] + cbr[i]) / 2 - BODY_R;
    }
  }
  let best = sepAt(i, x, bot);
  let mx = nx;
  let my = ny;
  const st = sepAt(i, x, top);
  if (st < best) {
    best = st;
    mx = nx;
    my = ny;
  }
  if (ay > top && ay < bot) {
    const d = ax - x;
    const s = (d < 0 ? -d : d) - car[i];
    if (s < best) {
      best = s;
      mx = d < 0 ? 1 : -1;
      my = 0;
    }
  }
  if (by > top && by < bot) {
    const d = bx - x;
    const s = (d < 0 ? -d : d) - cbr[i];
    if (s < best) {
      best = s;
      mx = d < 0 ? 1 : -1;
      my = 0;
    }
  }
  nx = mx;
  ny = my;
  return best - BODY_R;
}

const sepAny = (i: number, x: number, y: number): number =>
  cMat[i] === Mat.OneWay ? sepAt(i, x, y + SPINE) - BODY_R : sep(i, x, y);

function gate(b: Body): void {
  let through = false;
  for (let i = 0; i < cn; i++) {
    if (cMat[i] !== Mat.OneWay) continue;
    const deep =
      sepAt(i, b.x, b.y + SPINE) - BODY_R <
      -M.oneWaySlack - Math.abs(cvx[i]) - Math.abs(cvy[i]);
    if (deep) through = true;
    cSkip[i] = deep ? 2 : ny > -0.5 ? 1 : 0;
  }
  if (!through) return;
  // On the way through a stroke the segments next door let go as well, as they do in the sim.
  for (let i = 0; i < cn; i++) {
    if (cSkip[i] !== 2) continue;
    for (let j = 0; j < cn; j++) {
      const d = cSeg[j] - cSeg[i];
      if (
        cSkip[j] === 0 &&
        cMat[j] === Mat.OneWay &&
        d <= 2 &&
        d >= -2 &&
        gStroke[cSeg[j]] === gStroke[cSeg[i]]
      )
        cSkip[j] = 1;
    }
  }
}

function free(x: number, y: number): boolean {
  for (let i = 0; i < cn; i++)
    if (!cSkip[i] && cMat[i] !== Mat.OneWay && sep(i, x, y) < -0.5)
      return false;
  return true;
}
function stepOver(b: Body, dir: number, up: number): boolean {
  if (!free(b.x + dir * up * 0.83, b.y - up)) return false;
  for (let l = 3; l <= up; l += 3) {
    if (free(b.x, b.y - l)) {
      b.y -= l;
      return true;
    }
  }
  return false;
}
/** Turn the velocity along the ground, keeping its speed. */
function along(b: Body): void {
  const s = Math.sqrt(b.vx * b.vx + b.vy * b.vy) * (b.vx < 0 ? -1 : 1);
  b.vx = -b.ny * s;
  b.vy = b.nx * s;
}

function solve(b: Body): void {
  for (let it = 0; it < 6; it++) {
    let best = -0.005;
    let bi = -1;
    let bx = 0;
    let by = 0;
    for (let i = 0; i < cn; i++) {
      if (cSkip[i]) continue;
      const s = sepAny(i, b.x, b.y);
      if (s < best) {
        best = s;
        bi = i;
        bx = nx;
        by = ny;
      }
    }
    if (bi < 0) return;
    const pen = -best;
    const mat = cMat[bi];
    if (mat === Mat.Deadly) {
      b.dead = 1;
      return;
    }
    const vn = (b.vx - cvx[bi] * 60) * bx + (b.vy - cvy[bi] * 60) * by;
    const walk = by < M.walkN;
    if (mat === Mat.Bounce && (b.ground ? walk : vn < (walk ? 60 : -260))) {
      const v = Math.max(
        walk ? M.bounceMin : M.bounceMin * 0.7,
        -vn * M.bounceKeep,
      );
      b.vx += bx * (v - vn);
      b.vy += by * (v - vn);
      b.x += bx * pen;
      b.y += by * pen;
      b.ground = 0;
      bounced = true;
      continue;
    }
    if (walk && (b.ground || vn < 40)) {
      if (!b.ground) {
        b.ground = 1;
        b.vx -= cvx[bi] * 60;
        b.vy = 0;
      }
      b.nx = bx;
      b.ny = by;
      b.seg = cSeg[bi];
      b.y -= pen / -by;
      along(b);
      continue;
    }
    if (!walk && (bx > 0.25 || bx < -0.25)) {
      const into = b.vx * bx < 0;
      if (b.ground) {
        if (into && by < 0.3 && stepOver(b, bx < 0 ? 1 : -1, M.stepUp))
          continue;
        // Back off along the ground, so that leaving one stroke never means entering the other.
        const s = -b.ny * bx + b.nx * by;
        const m = Math.min(16, pen / Math.abs(s)) * (s < 0 ? -1 : 1);
        if (s > 0.1 || s < -0.1) {
          b.x -= b.ny * m;
          b.y += b.nx * m;
          if (into) b.vx = b.vy = 0;
          continue;
        }
      }
      if (
        into &&
        by < 0.3 &&
        b.vy > -260 &&
        Math.abs(b.vx) > 60 &&
        stepOver(b, bx < 0 ? 1 : -1, M.stepUpAir)
      )
        continue;
    }
    b.x += bx * pen;
    b.y += by * pen;
    if (vn < 0) {
      b.vx -= bx * vn;
      b.vy -= by * vn;
    }
  }
}
let bounced = false;

/**
 * Keep walking feet on the ground: over crests, down slopes. Lowers the body onto each piece of ink
 * in turn, the same way the sim does: near bends, anything rougher sees take-offs that never happen.
 * Returns true if something steep got in the way.
 */
function settle(b: Body, reach: number): boolean {
  let low = reach;
  let left = reach;
  let right = reach;
  let best = -1;
  let gx = 0;
  let gy = -1;
  for (let i = 0; i < cn; i++) {
    if (cSkip[i]) continue;
    let d = 0;
    for (let it = 0; it < 7; it++) {
      const s = sepAny(i, b.x, b.y + d);
      if (ny > -0.05) {
        d = reach;
        break;
      }
      if (s < 0.01) break;
      d += s / -ny;
      if (d >= reach) break;
    }
    if (d >= reach) continue;
    if (ny < M.walkN) {
      if (d < low) {
        low = d;
        best = i;
        gx = nx;
        gy = ny;
      }
    } else if (nx > 0) left = d < left ? d : left;
    else right = d < right ? d : right;
  }
  const steep = left < right ? left : right;
  if (best >= 0 && low <= steep + 1) {
    b.nx = gx;
    b.ny = gy;
    b.seg = cSeg[best];
    b.y += low;
    along(b);
    return low > steep;
  }
  if (left < 2 && right < 2) {
    b.nx = 0;
    b.ny = -1;
    return false;
  }
  b.ground = 0;
  b.seg = -2;
  return false;
}

/** Look-ahead ticks simulated, for profiling. */
export const counters = { steps: 0 };

/** Advance one tick with these buttons held. */
export function stepBody(b: Body, buttons: number, e: Env): void {
  counters.steps++;
  const pressed = buttons & ~b.prev;
  b.prev = buttons;
  const dir = (buttons & Btn.Right ? 1 : 0) - (buttons & Btn.Left ? 1 : 0);
  const dt = M.dt;

  if (b.ground) b.coyote = M.coyote;
  else if (b.coyote > 0) b.coyote--;
  if (pressed & Btn.Jump) b.buf = M.jumpBuffer;
  else if (b.buf > 0) b.buf--;

  // Run.
  const ice = b.ground && b.seg >= 0 && e.g.mat[b.seg] === Mat.Ice;
  const top = ice ? (e.run * M.iceRun) / M.run : e.run;
  // On a slope, speed is measured along it.
  let v = b.ground
    ? Math.sqrt(b.vx * b.vx + b.vy * b.vy) * (b.vx < 0 ? -1 : 1)
    : b.vx;
  const fwd = v * dir;
  const spd = v < 0 ? -v : v;
  const over = spd > top;
  let a: number;
  if (b.ground) {
    if (!dir) a = ice ? M.iceFriction : over ? M.overGround * 1.6 : M.friction;
    else if (fwd < 0) a = ice ? M.iceAccel * 1.4 : M.turn;
    else if (over) a = ice ? M.iceFriction : M.overGround;
    else a = ice ? M.iceAccel : M.accel;
  } else if (!dir) a = over ? M.overAir : M.airFriction;
  else if (fwd < 0) a = M.airTurn;
  else a = over ? M.overAir : M.airAccel;
  const dv = dir * top - v;
  const m = a * dt;
  v += dv > m ? m : dv < -m ? -m : dv;
  if (b.ground) {
    b.vx = -b.ny * v;
    b.vy = b.nx * v;
  } else b.vx = v;
  b.vx += e.wind * dt;

  // Jump.
  if (
    pressed & Btn.Down &&
    b.ground &&
    b.seg >= 0 &&
    e.g.mat[b.seg] === Mat.OneWay
  ) {
    b.ground = 0;
    b.coyote = 0;
    b.y += M.oneWaySlack + 3;
    b.vy = 180;
  }
  if (b.buf > 0 && b.coyote > 0) {
    b.vy = -M.jump;
    b.buf = b.coyote = 0;
    b.ground = 0;
    b.rising = 1;
  } else if (b.buf > 0 && b.near && !b.ground) {
    b.vx = -b.near * M.wallX;
    b.vy = -M.wallY;
    b.buf = 0;
    b.rising = 1;
    b.wall = b.near = 0;
  }
  if (b.rising && !(buttons & Btn.Jump) && b.vy < 0) {
    b.vy *= M.jumpCut;
    b.rising = 0;
  }
  if (b.vy >= 0) b.rising = 0;

  // Fall.
  if (!b.ground) {
    let g = M.gravity * e.grav;
    const fast = buttons & Btn.Down && !b.wall;
    if (fast) g *= M.fastGravity;
    else if (buttons & Btn.Jump && b.vy > -M.apexSpeed && b.vy < M.apexSpeed)
      g *= M.apexGravity;
    b.vy += g * dt;
    if (fast) {
      if (b.vy > M.fastFall) b.vy = M.fastFall;
    } else if (b.wall && b.wall === dir && b.vy > M.wallSlide) {
      b.vy = Math.max(M.wallSlide, b.vy - M.wallGrip * dt);
    } else if (b.vy > M.maxFall) b.vy = M.maxFall;
  }

  const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy) * dt;
  gather(b, e, speed + 26);
  b.wall = b.near = 0;
  if (cn === 0) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.ground) {
      b.ground = 0;
      b.seg = -2;
    }
  } else {
    const was = b.ground;
    bounced = false;
    let x0 = b.x;
    if (was && b.seg >= 0 && e.g.moves[b.seg]) {
      const own = e.g.stroke[b.seg];
      for (let i = 0; i < cn; i++) {
        if (cSeg[i] < 0 || e.g.stroke[cSeg[i]] !== own) continue;
        b.x += cvx[i];
        b.y += cvy[i];
        x0 = b.x;
        break;
      }
    }
    const steps = speed > 12 ? Math.ceil(speed / 12) : 1;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (oneWay) gate(b);
      b.x += b.vx * h;
      b.y += b.vy * h;
      solve(b);
      if (b.dead) return;
    }
    if (b.ground && !bounced) {
      if (oneWay) gate(b);
      if (settle(b, 3 + Math.min(15, Math.abs(b.x - x0) * 1.3))) solve(b);
      if (b.dead) return;
    }
    if (!b.ground) {
      b.seg = -2;
      let best: number = M.wallReach;
      for (let i = 0; i < cn; i++) {
        if (cSkip[i] || cMat[i] === Mat.OneWay || cMat[i] === Mat.Deadly)
          continue;
        const s = sep(i, b.x, b.y);
        if (s < best && ny > M.walkN && ny < 0.5) {
          best = s;
          b.near = nx > 0 ? -1 : 1;
        }
      }
      if (best < 2) b.wall = b.near;
    }
  }
  e.t += M.ts;
  // Below the lowest ink with nothing to grab: the rest of the fall is a foregone conclusion.
  if (b.y - FEET > e.g.floor + 40 && b.vy > 0 && !e.w.paint.length) b.dead = 1;
  if (
    b.y > KILL.bottom ||
    b.x < KILL.left ||
    b.x > KILL.right ||
    b.y < KILL.top
  )
    b.dead = 1;
  if (b.y + 10 > e.sea + e.seaV * (e.t - e.w.levelT)) b.dead = 1;
}
