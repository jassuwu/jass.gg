/**
 * THE WEIGHT BEHIND THE SKILLS ROW. A small 2D rigid-body solver for
 * oriented boxes, written for one job: a page of text that has to lean, let
 * go, land in a heap and lie still, and then be picked up and thrown.
 *
 * Box against box is a separating-axis test with a clipped, two-point
 * manifold whose points keep their feature ids, so last step's impulses can
 * start this step's solve (warm starting). The solve is sequential impulses
 * over short substeps with soft contacts and a relax pass, because hard
 * position correction is what makes a tall stack buzz. Coulomb friction,
 * restitution, islands that go to sleep together. A `pin` is the page's own
 * layout: a soft bolt that holds a line where the stylesheet put it, sags
 * under a load, and can be let go. A `grab` is a hand.
 *
 * Fixed step, no randomness, no clock: the same page falls the same way
 * every time, so a beat tuned once stays tuned.
 *
 * The manifold follows Erin Catto's Box2D-Lite and the substep solver
 * follows his "Solver2D" / Box2D v3 (soft step), rewritten here in
 * TypeScript. Both carry his notice:
 *
 *   Copyright (c) 2006-2024 Erin Catto  http://www.box2d.org
 *   MIT License. Permission is hereby granted, free of charge, to any person
 *   obtaining a copy of this software and associated documentation files, to
 *   deal in the Software without restriction, including without limitation
 *   the rights to use, copy, modify, merge, publish, distribute, sublicense,
 *   and/or sell copies of the Software, subject to the condition that this
 *   notice is included in all copies or substantial portions of the Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 *
 * Units are CSS pixels, seconds, y down.
 */

export const DT = 1 / 120;
const SUB = 4;
const H = DT / SUB;
/** How far apart two boxes may be and still hold a (dormant) contact. */
const SPEC = 1.2;
const SLOP = 0.18;
/** Fastest a buried box is allowed to be pushed back out. */
const PUSH = 420;
const BOUNCE_MIN = 60;
const SLEEP_V = 5;
const SLEEP_W = 0.12;
const SLEEP_S = 0.45;

interface Soft {
  rate: number;
  mass: number;
  imp: number;
}
const soft = (hz: number, zeta: number): Soft => {
  const o = 2 * Math.PI * hz;
  const a1 = 2 * zeta + H * o;
  const a2 = H * o * a1;
  const a3 = 1 / (1 + a2);
  return { rate: o / a1, mass: a2 * a3, imp: a3 };
};
const CONTACT = soft(110, 8);
const CONTACT_FIXED = soft(160, 8);
const HAND = soft(7, 0.9);
const HINGE = soft(24, 1);

export interface Pin {
  x: number;
  y: number;
  a: number;
  s: Soft;
  ix: number;
  iy: number;
  ia: number;
}

export interface Grab {
  body: Body;
  /** Where on the body the hand holds it. */
  lx: number;
  ly: number;
  /** Where the hand is. */
  tx: number;
  ty: number;
  ix: number;
  iy: number;
  max: number;
  /** One bolt left: the body swings from this point. */
  hinge: boolean;
}

export interface Body {
  id: number;
  x: number;
  y: number;
  a: number;
  c: number;
  s: number;
  vx: number;
  vy: number;
  w: number;
  hw: number;
  hh: number;
  m: number;
  im: number;
  ii: number;
  mu: number;
  e: number;
  awake: boolean;
  rest: number;
  pin: Pin | null;
  /** Position moved since the step began (the substeps read it). */
  dx: number;
  dy: number;
  dr: number;
  /** Island link, rebuilt every step. */
  up: number;
  /** Bounds. */
  l: number;
  r: number;
  t: number;
  b: number;
}

interface Point {
  id: number;
  /** Anchors from each centre, at the start of the step. */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  adj: number;
  nm: number;
  tm: number;
  pn: number;
  pt: number;
  max: number;
  rel: number;
}

interface Pair {
  a: Body;
  b: Body;
  nx: number;
  ny: number;
  mu: number;
  e: number;
  n: number;
  p: [Point, Point];
  soft: Soft;
  seen: number;
  touching: boolean;
}

/** One hard touch, for whoever wants to hear it, see it, or break on it. */
export interface Hit {
  a: Body;
  b: Body;
  x: number;
  y: number;
  nx: number;
  ny: number;
  /** Closing speed, px/s. */
  v: number;
  /** The impulse the solver really spent. */
  j: number;
}

const point = (): Point => ({
  id: 0,
  ax: 0,
  ay: 0,
  bx: 0,
  by: 0,
  adj: 0,
  nm: 0,
  tm: 0,
  pn: 0,
  pt: 0,
  max: 0,
  rel: 0,
});

/* Scratch for the clipper: x, y, id for two points. */
const inc = new Float64Array(6);
const tmp = new Float64Array(6);

/** Keep the part of the segment `src` where n·p <= c. Returns how many. */
function clip(
  dst: Float64Array,
  src: Float64Array,
  nx: number,
  ny: number,
  c: number,
  edge: number,
): number {
  let n = 0;
  const d0 = nx * src[0] + ny * src[1] - c;
  const d1 = nx * src[3] + ny * src[4] - c;
  if (d0 <= 0) {
    dst[n * 3] = src[0];
    dst[n * 3 + 1] = src[1];
    dst[n * 3 + 2] = src[2];
    n++;
  }
  if (d1 <= 0) {
    dst[n * 3] = src[3];
    dst[n * 3 + 1] = src[4];
    dst[n * 3 + 2] = src[5];
    n++;
  }
  if (d0 * d1 < 0) {
    const k = d0 / (d0 - d1);
    dst[n * 3] = src[0] + k * (src[3] - src[0]);
    dst[n * 3 + 1] = src[1] + k * (src[4] - src[1]);
    dst[n * 3 + 2] = (d0 > 0 ? src[2] : src[5]) + edge;
    n++;
  }
  return n;
}

export class World {
  bodies: Body[] = [];
  grabs: Grab[] = [];
  hits: Hit[] = [];
  g = 2300;
  /** Air: how fast a tumbling thing forgets, per second. */
  drag = 0.05;
  spin = 0.35;
  private pairs = new Map<number, Pair>();
  private tick = 0;
  private nextId = 1;
  private spare: Pair[] = [];
  private order: Body[] = [];

  add(o: {
    x: number;
    y: number;
    a?: number;
    hw: number;
    hh: number;
    density?: number;
    fixed?: boolean;
    mu?: number;
    e?: number;
  }): Body {
    const area = 4 * o.hw * o.hh;
    const m = o.fixed ? 0 : area * (o.density ?? 1) * 0.001;
    const a = o.a ?? 0;
    const i = (m * (o.hw * o.hw + o.hh * o.hh)) / 3;
    const b: Body = {
      id: this.nextId++,
      x: o.x,
      y: o.y,
      a,
      c: Math.cos(a),
      s: Math.sin(a),
      vx: 0,
      vy: 0,
      w: 0,
      hw: o.hw,
      hh: o.hh,
      m,
      im: m ? 1 / m : 0,
      ii: m ? 1 / i : 0,
      mu: o.mu ?? 0.6,
      e: o.e ?? 0.1,
      awake: !o.fixed,
      rest: 0,
      pin: null,
      dx: 0,
      dy: 0,
      dr: 0,
      up: 0,
      l: 0,
      r: 0,
      t: 0,
      b: 0,
    };
    this.bodies.push(b);
    this.order.push(b);
    return b;
  }

  /** Bolt a body to where it is now. */
  bolt(b: Body, hz: number, zeta: number): void {
    b.pin = { x: b.x, y: b.y, a: b.a, s: soft(hz, zeta), ix: 0, iy: 0, ia: 0 };
  }

  remove(b: Body): void {
    this.bodies = this.bodies.filter((o) => o !== b);
    this.order = this.order.filter((o) => o !== b);
    this.grabs = this.grabs.filter((g) => g.body !== b);
    for (const [k, p] of this.pairs)
      if (p.a === b || p.b === b) {
        this.wake(p.a);
        this.wake(p.b);
        this.pairs.delete(k);
      }
  }

  wake(b: Body): void {
    if (!b.im) return;
    b.awake = true;
    b.rest = 0;
  }

  /** The topmost body under a point, with some forgiveness for thumbs. */
  at(x: number, y: number, slack: number): Body | null {
    let best: Body | null = null;
    let near = slack;
    for (const b of this.bodies) {
      if (!b.im) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      const px = Math.abs(dx * b.c + dy * b.s) - b.hw;
      const py = Math.abs(dy * b.c - dx * b.s) - b.hh;
      const d = Math.max(px, py);
      if (d < near) {
        near = d;
        best = b;
      }
    }
    return best;
  }

  grab(b: Body, x: number, y: number, hinge = false): Grab {
    const dx = x - b.x;
    const dy = y - b.y;
    const g: Grab = {
      body: b,
      lx: Math.max(-b.hw, Math.min(b.hw, dx * b.c + dy * b.s)),
      ly: Math.max(-b.hh, Math.min(b.hh, dy * b.c - dx * b.s)),
      tx: x,
      ty: y,
      ix: 0,
      iy: 0,
      max: b.m * this.g * (hinge ? 90 : 26),
      hinge,
    };
    this.wake(b);
    this.grabs.push(g);
    return g;
  }

  drop(g: Grab): void {
    this.grabs = this.grabs.filter((o) => o !== g);
  }

  asleep(): boolean {
    for (const b of this.bodies) if (b.im && b.awake) return false;
    return true;
  }

  step(): void {
    this.tick++;
    this.hits.length = 0;
    const { bodies, pairs } = this;

    for (const b of bodies) {
      const ex = Math.abs(b.c) * b.hw + Math.abs(b.s) * b.hh + SPEC;
      const ey = Math.abs(b.s) * b.hw + Math.abs(b.c) * b.hh + SPEC;
      const mx = b.vx * DT;
      const my = b.vy * DT;
      b.l = b.x - ex + Math.min(0, mx);
      b.r = b.x + ex + Math.max(0, mx);
      b.t = b.y - ey + Math.min(0, my);
      b.b = b.y + ey + Math.max(0, my);
      b.dx = 0;
      b.dy = 0;
      b.dr = 0;
    }

    /* Sweep along x. The order barely changes between steps, so an
       insertion sort is close to a single pass. */
    const o = this.order;
    for (let i = 1; i < o.length; i++) {
      const b = o[i];
      let k = i - 1;
      while (k >= 0 && o[k].l > b.l) {
        o[k + 1] = o[k];
        k--;
      }
      o[k + 1] = b;
    }
    for (let i = 0; i < o.length; i++) {
      const a = o[i];
      for (let k = i + 1; k < o.length; k++) {
        const b = o[k];
        if (b.l > a.r) break;
        if (b.t > a.b || a.t > b.b) continue;
        if (!(a.awake || b.awake)) continue;
        if (!(a.im || b.im)) continue;
        this.touch(a, b);
      }
    }
    for (const [k, p] of pairs) {
      if (p.seen === this.tick) continue;
      /* Two sleepers keep their contact exactly as it was. */
      if (!p.a.awake && !p.b.awake) continue;
      pairs.delete(k);
      if (this.spare.length < 256) this.spare.push(p);
    }

    /* Someone awake leaning on someone asleep wakes them. */
    for (const p of pairs.values()) {
      if (!p.touching) continue;
      if (p.a.awake && !p.b.awake && p.b.im && p.a.im) this.wake(p.b);
      else if (p.b.awake && !p.a.awake && p.a.im && p.b.im) this.wake(p.a);
    }

    for (const p of pairs.values()) if (p.a.awake || p.b.awake) prepare(p);

    for (let n = 0; n < SUB; n++) {
      for (const b of bodies) {
        if (!b.awake) continue;
        b.vy += this.g * H;
        const d = 1 / (1 + H * this.drag);
        b.vx *= d;
        b.vy *= d;
        b.w *= 1 / (1 + H * this.spin);
      }
      for (const p of pairs.values()) if (p.a.awake || p.b.awake) warm(p);
      this.solvePins(true);
      this.solveGrabs();
      for (const p of pairs.values())
        if (p.a.awake || p.b.awake) solve(p, true);
      for (const b of bodies) {
        if (!b.awake) continue;
        b.x += b.vx * H;
        b.y += b.vy * H;
        b.dx += b.vx * H;
        b.dy += b.vy * H;
        b.dr += b.w * H;
        b.a += b.w * H;
        b.c = Math.cos(b.a);
        b.s = Math.sin(b.a);
      }
      for (const p of pairs.values())
        if (p.a.awake || p.b.awake) solve(p, false);
    }

    for (const p of pairs.values()) {
      if (!(p.a.awake || p.b.awake)) continue;
      let hard = 0;
      let at = -1;
      let j = 0;
      for (let i = 0; i < p.n; i++) {
        const c = p.p[i];
        if (c.max <= 0) continue;
        j += c.pn;
        if (-c.rel > hard) {
          hard = -c.rel;
          at = i;
        }
        if (p.e > 0 && c.rel < -BOUNCE_MIN) bounce(p, c);
      }
      if (at >= 0 && hard > 40) {
        const c = p.p[at];
        this.hits.push({
          a: p.a,
          b: p.b,
          x: p.a.x + c.ax,
          y: p.a.y + c.ay,
          nx: p.nx,
          ny: p.ny,
          v: hard,
          j,
        });
      }
    }

    this.settle();
  }

  private touch(a: Body, b: Body): void {
    /* The lower id is always `a`, so a pair's ids and normal are stable. */
    if (a.id > b.id) {
      const t = a;
      a = b;
      b = t;
    }
    const key = a.id * 8192 + b.id;
    const { pairs } = this;
    let p = pairs.get(key);
    const known = p !== undefined;
    if (!p) {
      p =
        this.spare.pop() ??
        ({
          a,
          b,
          nx: 0,
          ny: 0,
          mu: 0,
          e: 0,
          n: 0,
          p: [point(), point()],
          soft: CONTACT,
          seen: 0,
          touching: false,
        } satisfies Pair);
      p.a = a;
      p.b = b;
      p.n = 0;
    }
    const n = collide(p, a, b);
    if (!n) {
      if (known) {
        pairs.delete(key);
        if (this.spare.length < 256) this.spare.push(p);
      } else this.spare.push(p);
      return;
    }
    p.seen = this.tick;
    p.mu = Math.sqrt(a.mu * b.mu);
    p.e = Math.max(a.e, b.e);
    p.soft = a.im && b.im ? CONTACT : CONTACT_FIXED;
    if (!known) pairs.set(key, p);
  }

  private solvePins(first: boolean): void {
    for (const b of this.bodies) {
      const p = b.pin;
      if (!p || !b.awake || !first) continue;
      b.vx += p.ix * b.im;
      b.vy += p.iy * b.im;
      b.w += p.ia * b.ii;
      const { rate, mass, imp } = p.s;
      const jx = -b.m * mass * (b.vx + rate * (b.x - p.x)) - imp * p.ix;
      const jy = -b.m * mass * (b.vy + rate * (b.y - p.y)) - imp * p.iy;
      const ja = -(1 / b.ii) * mass * (b.w + rate * (b.a - p.a)) - imp * p.ia;
      p.ix += jx;
      p.iy += jy;
      p.ia += ja;
      b.vx += jx * b.im;
      b.vy += jy * b.im;
      b.w += ja * b.ii;
    }
  }

  private solveGrabs(): void {
    for (const g of this.grabs) {
      const b = g.body;
      const rx = b.c * g.lx - b.s * g.ly;
      const ry = b.s * g.lx + b.c * g.ly;
      b.vx += g.ix * b.im;
      b.vy += g.iy * b.im;
      b.w += (rx * g.iy - ry * g.ix) * b.ii;
      const k11 = b.im + b.ii * ry * ry;
      const k12 = -b.ii * rx * ry;
      const k22 = b.im + b.ii * rx * rx;
      const det = 1 / (k11 * k22 - k12 * k12);
      const { rate, mass, imp } = g.hinge ? HINGE : HAND;
      const cx = b.vx - b.w * ry + rate * (b.x + rx - g.tx);
      const cy = b.vy + b.w * rx + rate * (b.y + ry - g.ty);
      let jx = -mass * det * (k22 * cx - k12 * cy) - imp * g.ix;
      let jy = -mass * det * (k11 * cy - k12 * cx) - imp * g.iy;
      const ox = g.ix;
      const oy = g.iy;
      g.ix += jx;
      g.iy += jy;
      const len = Math.hypot(g.ix, g.iy);
      const cap = g.max * H;
      if (len > cap) {
        g.ix *= cap / len;
        g.iy *= cap / len;
      }
      jx = g.ix - ox;
      jy = g.iy - oy;
      b.vx += jx * b.im;
      b.vy += jy * b.im;
      b.w += (rx * jy - ry * jx) * b.ii;
      if (!g.hinge) b.w *= 1 / (1 + H * 7);
      b.rest = 0;
    }
  }

  /** Islands: everything leaning on everything goes to sleep together. */
  private settle(): void {
    const { bodies } = this;
    for (let i = 0; i < bodies.length; i++) bodies[i].up = i;
    const root = (i: number): number => {
      while (bodies[i].up !== i) {
        bodies[i].up = bodies[bodies[i].up].up;
        i = bodies[i].up;
      }
      return i;
    };
    for (let i = 0; i < bodies.length; i++) index.set(bodies[i], i);
    for (const p of this.pairs.values()) {
      if (!p.touching || !p.a.im || !p.b.im) continue;
      if (!p.a.awake || !p.b.awake) continue;
      const i = root(index.get(p.a) ?? 0);
      const k = root(index.get(p.b) ?? 0);
      if (i !== k) bodies[i].up = k;
    }
    least.length = 0;
    for (let i = 0; i < bodies.length; i++) least.push(Infinity);
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.im || !b.awake) continue;
      const slow =
        b.vx * b.vx + b.vy * b.vy < SLEEP_V * SLEEP_V &&
        Math.abs(b.w) < SLEEP_W;
      b.rest = slow ? b.rest + DT : 0;
      const r = root(i);
      least[r] = Math.min(least[r], b.rest);
    }
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.im || !b.awake) continue;
      if (least[root(i)] > SLEEP_S) {
        b.awake = false;
        b.vx = 0;
        b.vy = 0;
        b.w = 0;
      }
    }
  }
}

const index = new WeakMap<Body, number>();
const least: number[] = [];

/* ---- box against box ---- */

function collide(p: Pair, a: Body, b: Body): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dax = a.c * dx + a.s * dy;
  const day = a.c * dy - a.s * dx;
  const dbx = b.c * dx + b.s * dy;
  const dby = b.c * dy - b.s * dx;
  /* |RaT Rb|: how much of one box's axes lies along the other's. */
  const c = Math.abs(a.c * b.c + a.s * b.s);
  const s = Math.abs(a.s * b.c - a.c * b.s);

  /* Boxes closing fast are allowed a contact before they touch; the solver
     only spends what it needs to stop them at the surface. */
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const far = SPEC + Math.min(26, Math.sqrt(rvx * rvx + rvy * rvy) * DT * 1.05);

  const sax = Math.abs(dax) - a.hw - (c * b.hw + s * b.hh);
  if (sax > far) return miss(p);
  const say = Math.abs(day) - a.hh - (s * b.hw + c * b.hh);
  if (say > far) return miss(p);
  const sbx = Math.abs(dbx) - b.hw - (c * a.hw + s * a.hh);
  if (sbx > far) return miss(p);
  const sby = Math.abs(dby) - b.hh - (s * a.hw + c * a.hh);
  if (sby > far) return miss(p);

  /* Prefer the axis we already have: a flickering reference face is a
     flickering manifold, and a flickering manifold never sleeps. */
  let axis = 0;
  let sep = sax;
  let nx = dax > 0 ? a.c : -a.c;
  let ny = dax > 0 ? a.s : -a.s;
  if (say > sep + 0.05 * a.hh) {
    axis = 1;
    sep = say;
    nx = day > 0 ? -a.s : a.s;
    ny = day > 0 ? a.c : -a.c;
  }
  if (sbx > sep + 0.05 * b.hw + 0.02) {
    axis = 2;
    sep = sbx;
    nx = dbx > 0 ? b.c : -b.c;
    ny = dbx > 0 ? b.s : -b.s;
  }
  if (sby > sep + 0.05 * b.hh + 0.02) {
    axis = 3;
    sep = sby;
    nx = dby > 0 ? -b.s : b.s;
    ny = dby > 0 ? b.c : -b.c;
  }

  /* Reference box, its face normal (pointing out of it), and the side
     planes that clip the other box's facing edge. */
  const onA = axis < 2;
  const r = onA ? a : b;
  const q = onA ? b : a;
  const fx = onA ? nx : -nx;
  const fy = onA ? ny : -ny;
  const alongX = axis === 0 || axis === 2;
  const face = r.x * fx + r.y * fy + (alongX ? r.hw : r.hh);
  const sx = alongX ? -r.s : r.c;
  const sy = alongX ? r.c : r.s;
  const side = r.x * sx + r.y * sy;
  const reach = alongX ? r.hh : r.hw;

  /* The incident edge: the face of the other box that looks back. */
  const ix = -(q.c * fx + q.s * fy);
  const iy = -(q.c * fy - q.s * fx);
  let e0: number;
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  if (Math.abs(ix) > Math.abs(iy)) {
    if (ix > 0) {
      e0 = 0;
      x0 = q.hw;
      y0 = -q.hh;
      x1 = q.hw;
      y1 = q.hh;
    } else {
      e0 = 2;
      x0 = -q.hw;
      y0 = q.hh;
      x1 = -q.hw;
      y1 = -q.hh;
    }
  } else if (iy > 0) {
    e0 = 1;
    x0 = q.hw;
    y0 = q.hh;
    x1 = -q.hw;
    y1 = q.hh;
  } else {
    e0 = 3;
    x0 = -q.hw;
    y0 = -q.hh;
    x1 = q.hw;
    y1 = -q.hh;
  }
  inc[0] = q.x + q.c * x0 - q.s * y0;
  inc[1] = q.y + q.s * x0 + q.c * y0;
  inc[2] = 1 + e0;
  inc[3] = q.x + q.c * x1 - q.s * y1;
  inc[4] = q.y + q.s * x1 + q.c * y1;
  inc[5] = 1 + ((e0 + 1) & 3);

  if (clip(tmp, inc, -sx, -sy, -side + reach, 8) < 2) return miss(p);
  if (clip(inc, tmp, sx, sy, side + reach, 16) < 2) return miss(p);

  /* Old impulses, by feature. */
  const [p0, p1] = p.p;
  const had = p.n;
  const o0 = p0.id;
  const n0 = p0.pn;
  const t0 = p0.pt;
  const o1 = p1.id;
  const n1 = p1.pn;
  const t1 = p1.pt;
  const tag = 64 * (axis + 1);

  let n = 0;
  let touching = false;
  for (let i = 0; i < 2; i++) {
    const gx = inc[i * 3];
    const gy = inc[i * 3 + 1];
    const d = fx * gx + fy * gy - face;
    if (d > far) continue;
    const pt = n ? p1 : p0;
    /* The point sits midway between the two surfaces. */
    const px = gx - fx * d * 0.5;
    const py = gy - fy * d * 0.5;
    pt.id = tag + inc[i * 3 + 2];
    pt.ax = px - a.x;
    pt.ay = py - a.y;
    pt.bx = px - b.x;
    pt.by = py - b.y;
    pt.adj = d;
    pt.pn = 0;
    pt.pt = 0;
    if (had > 0 && pt.id === o0) {
      pt.pn = n0;
      pt.pt = t0;
    } else if (had > 1 && pt.id === o1) {
      pt.pn = n1;
      pt.pt = t1;
    }
    if (d < SPEC) touching = true;
    n++;
  }
  p.n = n;
  p.nx = nx;
  p.ny = ny;
  p.touching = touching;
  return n;
}

function miss(p: Pair): number {
  p.n = 0;
  p.touching = false;
  return 0;
}

/* ---- the solve ---- */

function prepare(p: Pair): void {
  const { a, b, nx, ny } = p;
  const am = a.awake ? a.im : 0;
  const ai = a.awake ? a.ii : 0;
  const bm = b.awake ? b.im : 0;
  const bi = b.awake ? b.ii : 0;
  for (let i = 0; i < p.n; i++) {
    const c = p.p[i];
    const ra = c.ax * ny - c.ay * nx;
    const rb = c.bx * ny - c.by * nx;
    const k = am + bm + ai * ra * ra + bi * rb * rb;
    c.nm = k > 0 ? 1 / k : 0;
    const ta = c.ax * nx + c.ay * ny;
    const tb = c.bx * nx + c.by * ny;
    const kt = am + bm + ai * ta * ta + bi * tb * tb;
    c.tm = kt > 0 ? 1 / kt : 0;
    c.max = 0;
    c.rel =
      (b.vx - b.w * c.by - a.vx + a.w * c.ay) * nx +
      (b.vy + b.w * c.bx - a.vy - a.w * c.ax) * ny;
  }
}

function push(p: Pair, c: Point, jx: number, jy: number): void {
  const { a, b } = p;
  if (a.awake) {
    a.vx -= jx * a.im;
    a.vy -= jy * a.im;
    a.w -= (c.ax * jy - c.ay * jx) * a.ii;
  }
  if (b.awake) {
    b.vx += jx * b.im;
    b.vy += jy * b.im;
    b.w += (c.bx * jy - c.by * jx) * b.ii;
  }
}

function warm(p: Pair): void {
  for (let i = 0; i < p.n; i++) {
    const c = p.p[i];
    push(p, c, p.nx * c.pn - p.ny * c.pt, p.ny * c.pn + p.nx * c.pt);
  }
}

function solve(p: Pair, bias: boolean): void {
  const { a, b, nx, ny } = p;
  for (let i = 0; i < p.n; i++) {
    const c = p.p[i];
    /* How far the two anchors have come apart since the manifold was made:
       each centre's travel plus the small turn it has taken. */
    const s =
      c.adj +
      (b.dx - b.dr * c.by - a.dx + a.dr * c.ay) * nx +
      (b.dy + b.dr * c.bx - a.dy - a.dr * c.ax) * ny;
    let extra = 0;
    let mass = 1;
    let imp = 0;
    if (s > 0) extra = s / H;
    else if (bias) {
      extra = Math.max(p.soft.rate * Math.min(0, s + SLOP), -PUSH);
      mass = p.soft.mass;
      imp = p.soft.imp;
    }
    const vn =
      (b.vx - b.w * c.by - a.vx + a.w * c.ay) * nx +
      (b.vy + b.w * c.bx - a.vy - a.w * c.ax) * ny;
    let j = -c.nm * mass * (vn + extra) - imp * c.pn;
    const n = Math.max(0, c.pn + j);
    j = n - c.pn;
    c.pn = n;
    if (n > c.max) c.max = n;
    push(p, c, nx * j, ny * j);
  }
  for (let i = 0; i < p.n; i++) {
    const c = p.p[i];
    const vt =
      (b.vx - b.w * c.by - a.vx + a.w * c.ay) * -ny +
      (b.vy + b.w * c.bx - a.vy - a.w * c.ax) * nx;
    const cap = p.mu * c.pn;
    const t = Math.max(-cap, Math.min(cap, c.pt - c.tm * vt));
    const j = t - c.pt;
    c.pt = t;
    push(p, c, -ny * j, nx * j);
  }
}

function bounce(p: Pair, c: Point): void {
  const { a, b, nx, ny, e } = p;
  const vn =
    (b.vx - b.w * c.by - a.vx + a.w * c.ay) * nx +
    (b.vy + b.w * c.bx - a.vy - a.w * c.ax) * ny;
  let j = -c.nm * (vn + e * c.rel);
  const n = Math.max(0, c.pn + j);
  j = n - c.pn;
  c.pn = n;
  push(p, c, nx * j, ny * j);
}
