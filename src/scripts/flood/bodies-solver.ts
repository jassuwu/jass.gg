/**
 * THE LOOSE THINGS, part two: rigid bodies. Convex polygons, clipped contact
 * manifolds, accumulated impulses with warm starting, soft contacts and a
 * relax pass: the shape of Box2D v3's solver (Erin Catto's "soft step"),
 * written small for two dozen bodies. Everything here is css px and seconds,
 * at one fixed substep.
 */
import type { Body } from "./types";

/** The only timestep there is. */
export const H = 1 / 240;

export interface Rigid extends Body {
  readonly id: number;
  /** Simulated pose. `x, y, a` are what is shown: this, between two steps. */
  sx: number;
  sy: number;
  sa: number;
  /** Pose one substep ago. */
  ox: number;
  oy: number;
  oa: number;
  /** Corners around the centre, clockwise on screen: x, y, x, y… */
  poly: readonly number[];
  /** World corners and outward edge normals, refreshed by `place`. */
  wx: Float64Array;
  wy: Float64Array;
  nx: Float64Array;
  ny: Float64Array;
  rad: number;
  mass: number;
  inertia: number;
  /** Inverses the solver uses: added water mass included, 0 when fixed. */
  im: number;
  ii: number;
  fixed: boolean;
  /** Passes through everything (on its way home). */
  ghost: boolean;
  /** Two bodies sharing a lane pass each other while one is still fixed. */
  lane: number;
  /** The one body this one goes past, not into. */
  past: Rigid | null;
  bounce: number;
  grip: number;
  /** Movement since contacts were last found. */
  dx: number;
  dy: number;
  da: number;
}

let ids = 1;

/** Area and second moment of a polygon about its own origin. */
function polyMass(poly: readonly number[]): [number, number] {
  let area = 0;
  let second = 0;
  for (let i = 0; i < poly.length; i += 2) {
    const j = (i + 2) % poly.length;
    const c = poly[i] * poly[j + 1] - poly[j] * poly[i + 1];
    area += c / 2;
    second +=
      (c *
        (poly[i] ** 2 +
          poly[i] * poly[j] +
          poly[j] ** 2 +
          poly[i + 1] ** 2 +
          poly[i + 1] * poly[j + 1] +
          poly[j + 1] ** 2)) /
      12;
  }
  return [area, second];
}

export function setShape(
  b: Rigid,
  poly: readonly number[],
  density: number,
): void {
  const n = poly.length / 2;
  b.poly = poly;
  if (b.wx.length !== n) {
    b.wx = new Float64Array(n);
    b.wy = new Float64Array(n);
    b.nx = new Float64Array(n);
    b.ny = new Float64Array(n);
  }
  const [area, second] = polyMass(poly);
  b.mass = area * density;
  b.inertia = second * density;
  b.rad = 0;
  b.hw = 0;
  b.hh = 0;
  for (let i = 0; i < poly.length; i += 2) {
    b.rad = Math.max(b.rad, Math.hypot(poly[i], poly[i + 1]));
    b.hw = Math.max(b.hw, Math.abs(poly[i]));
    b.hh = Math.max(b.hh, Math.abs(poly[i + 1]));
  }
}

export function makeRigid(): Rigid {
  return {
    id: ids++,
    x: 0,
    y: 0,
    a: 0,
    hw: 0,
    hh: 0,
    vx: 0,
    vy: 0,
    w: 0,
    solid: true,
    sx: 0,
    sy: 0,
    sa: 0,
    ox: 0,
    oy: 0,
    oa: 0,
    poly: [],
    wx: new Float64Array(0),
    wy: new Float64Array(0),
    nx: new Float64Array(0),
    ny: new Float64Array(0),
    rad: 0,
    mass: 1,
    inertia: 1,
    im: 0,
    ii: 0,
    fixed: true,
    ghost: false,
    lane: 0,
    past: null,
    bounce: 0.2,
    grip: 0.4,
    dx: 0,
    dy: 0,
    da: 0,
  };
}

/** World corners and normals at the simulated pose. */
export function place(b: Rigid): void {
  const c = Math.cos(b.sa);
  const s = Math.sin(b.sa);
  const n = b.wx.length;
  for (let i = 0; i < n; i++) {
    const x = b.poly[i * 2];
    const y = b.poly[i * 2 + 1];
    b.wx[i] = b.sx + c * x - s * y;
    b.wy[i] = b.sy + s * x + c * y;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = b.wx[j] - b.wx[i];
    const ey = b.wy[j] - b.wy[i];
    const l = Math.hypot(ex, ey) || 1;
    b.nx[i] = ey / l;
    b.ny[i] = -ex / l;
  }
}

/** A soft pin from a point on a body to a point in the world: the reader's
 * finger, or the one screw still holding a digit up. */
export interface Pull {
  b: Rigid;
  /** Where on the body, in its own frame. */
  lx: number;
  ly: number;
  /** Where to. */
  tx: number;
  ty: number;
  hz: number;
  damp: number;
  /** Largest force. What makes a heavy thing feel heavy. */
  max: number;
  jx: number;
  jy: number;
}

/** A half-plane the bodies stay in: n·p >= d. */
export interface Wall {
  nx: number;
  ny: number;
  d: number;
}

interface Point {
  id: number;
  rax: number;
  ray: number;
  rbx: number;
  rby: number;
  sep: number;
  jn: number;
  jt: number;
  top: number;
  rv: number;
  mn: number;
  mt: number;
}

interface Manifold {
  a: Rigid;
  /** null: a wall. */
  b: Rigid | null;
  /** From a to b. */
  nx: number;
  ny: number;
  pts: Point[];
  stamp: number;
  mu: number;
  e: number;
}

/** Contacts are made this early, so nothing has to overlap to be felt. */
const MARGIN = 1.5;
const SLOP = 0.15;
/** Overlap is pushed out no faster than this, px/s. */
const SHOVE = 260;
const ITER = 5;

const ZETA = 10;
const OMEGA = 2 * Math.PI * 36;
const A1 = 2 * ZETA + H * OMEGA;
const A2 = H * OMEGA * A1;
const A3 = 1 / (1 + A2);
const BIAS = OMEGA / A1;
const SOFT_M = A2 * A3;
const SOFT_I = A3;

export interface Solver {
  /** One substep. Velocities must already carry this step's forces. */
  step(
    bodies: readonly Rigid[],
    pulls: readonly Pull[],
    walls: readonly Wall[],
  ): void;
  /** Every touching pair of the last step with the impulse between them. */
  touches(cb: (a: Rigid, b: Rigid, impulse: number) => void): void;
  forget(b: Rigid): void;
}

export function createSolver(): Solver {
  const found = new Map<number, Manifold>();
  let stamp = 0;

  const keep = (
    key: number,
    a: Rigid,
    b: Rigid | null,
    nx: number,
    ny: number,
  ): Manifold => {
    let m = found.get(key);
    if (!m) {
      m = { a, b, nx, ny, pts: [], stamp, mu: 0, e: 0 };
      found.set(key, m);
    }
    m.a = a;
    m.b = b;
    m.nx = nx;
    m.ny = ny;
    m.stamp = stamp;
    m.mu = Math.sqrt(a.grip * (b ? b.grip : 0.4));
    m.e = Math.max(a.bounce, b ? b.bounce : 0);
    return m;
  };

  /* fresh points for this step, matched to last step's by id */
  const next: Point[] = [];
  const pool: Point[] = [];
  const add = (
    m: Manifold,
    id: number,
    px: number,
    py: number,
    sep: number,
  ): void => {
    let p = m.pts.find((q) => q.id === id);
    if (p) m.pts.splice(m.pts.indexOf(p), 1);
    else {
      p = pool.pop() ?? {
        id: 0,
        rax: 0,
        ray: 0,
        rbx: 0,
        rby: 0,
        sep: 0,
        jn: 0,
        jt: 0,
        top: 0,
        rv: 0,
        mn: 0,
        mt: 0,
      };
      p.id = id;
      p.jn = 0;
      p.jt = 0;
    }
    p.rax = px - m.a.sx;
    p.ray = py - m.a.sy;
    p.rbx = m.b ? px - m.b.sx : 0;
    p.rby = m.b ? py - m.b.sy : 0;
    p.sep = sep;
    next.push(p);
  };
  const seal = (m: Manifold): void => {
    for (const p of m.pts) pool.push(p);
    m.pts.length = 0;
    for (const p of next) m.pts.push(p);
    next.length = 0;
  };

  let edge = 0;
  const split = (a: Rigid, b: Rigid): number => {
    let best = -Infinity;
    const n = a.wx.length;
    const k = b.wx.length;
    for (let i = 0; i < n; i++) {
      const nx = a.nx[i];
      const ny = a.ny[i];
      const o = nx * a.wx[i] + ny * a.wy[i];
      let low = Infinity;
      for (let j = 0; j < k; j++) {
        const s = nx * b.wx[j] + ny * b.wy[j] - o;
        if (s < low) low = s;
      }
      if (low > best) {
        best = low;
        edge = i;
      }
      if (best > MARGIN) return best;
    }
    return best;
  };

  const collide = (a: Rigid, b: Rigid): void => {
    const sa = split(a, b);
    const ea = edge;
    if (sa > MARGIN) return;
    const sb = split(b, a);
    const eb = edge;
    if (sb > MARGIN) return;
    const flip = sb > sa + 0.1;
    const r = flip ? b : a;
    const q = flip ? a : b;
    const i = flip ? eb : ea;
    const nx = r.nx[i];
    const ny = r.ny[i];
    /* the edge of q that faces it most */
    let j = 0;
    let low = Infinity;
    for (let k = 0; k < q.nx.length; k++) {
      const d = q.nx[k] * nx + q.ny[k] * ny;
      if (d < low) {
        low = d;
        j = k;
      }
    }
    const i2 = (i + 1) % r.wx.length;
    const j2 = (j + 1) % q.wx.length;
    const tx = -ny;
    const ty = nx;
    const lo = tx * r.wx[i] + ty * r.wy[i];
    const hi = tx * r.wx[i2] + ty * r.wy[i2];
    let ax = q.wx[j];
    let ay = q.wy[j];
    let bx = q.wx[j2];
    let by = q.wy[j2];
    const ta = tx * ax + ty * ay;
    const tb = tx * bx + ty * by;
    const span = tb - ta;
    if (Math.abs(span) > 1e-9) {
      const cut = (t: number): number =>
        Math.max(0, Math.min(1, (Math.max(lo, Math.min(hi, t)) - ta) / span));
      const u = cut(ta);
      const v = cut(tb);
      const ex = bx - ax;
      const ey = by - ay;
      bx = ax + ex * v;
      by = ay + ey * v;
      ax += ex * u;
      ay += ey * u;
    }
    const o = nx * r.wx[i] + ny * r.wy[i];
    const s1 = nx * ax + ny * ay - o;
    const s2 = nx * bx + ny * by - o;
    if (s1 > MARGIN && s2 > MARGIN) return;
    const sign = flip ? -1 : 1;
    const m = keep(a.id * 4096 + b.id, a, b, nx * sign, ny * sign);
    const base = (flip ? 1 : 0) + i * 2 + j * 64;
    if (s1 <= MARGIN) add(m, base, ax - (nx * s1) / 2, ay - (ny * s1) / 2, s1);
    if (s2 <= MARGIN && Math.hypot(ax - bx, ay - by) > 0.5)
      add(m, base + 4096, bx - (nx * s2) / 2, by - (ny * s2) / 2, s2);
    seal(m);
  };

  const push = (m: Manifold, p: Point, ix: number, iy: number): void => {
    const { a, b } = m;
    a.vx -= ix * a.im;
    a.vy -= iy * a.im;
    a.w -= (p.rax * iy - p.ray * ix) * a.ii;
    if (!b) return;
    b.vx += ix * b.im;
    b.vy += iy * b.im;
    b.w += (p.rbx * iy - p.rby * ix) * b.ii;
  };
  const along = (m: Manifold, p: Point, x: number, y: number): number => {
    const { a, b } = m;
    let vx = -(a.vx - a.w * p.ray);
    let vy = -(a.vy + a.w * p.rax);
    if (b) {
      vx += b.vx - b.w * p.rby;
      vy += b.vy + b.w * p.rbx;
    }
    return vx * x + vy * y;
  };

  const contacts = (soft: boolean): void => {
    for (const m of found.values()) {
      const { a, b, nx, ny } = m;
      const tx = -ny;
      const ty = nx;
      for (const p of m.pts) {
        const lim = m.mu * p.jn;
        const was = p.jt;
        p.jt = Math.max(-lim, Math.min(lim, was - p.mt * along(m, p, tx, ty)));
        push(m, p, tx * (p.jt - was), ty * (p.jt - was));
      }
      for (const p of m.pts) {
        let s =
          p.sep -
          nx * (a.dx - a.da * p.ray) -
          ny * (a.dy + a.da * p.rax) +
          SLOP;
        if (b) s += nx * (b.dx - b.da * p.rby) + ny * (b.dy + b.da * p.rbx);
        let bias = 0;
        let km = 1;
        let ki = 0;
        if (s > 0) bias = s / H;
        else if (soft) {
          bias = Math.max(BIAS * s, -SHOVE);
          km = SOFT_M;
          ki = SOFT_I;
        }
        const was = p.jn;
        p.jn = Math.max(
          0,
          was - p.mn * km * (along(m, p, nx, ny) + bias) - ki * was,
        );
        if (p.jn > p.top) p.top = p.jn;
        push(m, p, nx * (p.jn - was), ny * (p.jn - was));
      }
    }
  };

  const drag = (q: Pull): void => {
    const { b } = q;
    if (b.im === 0) return;
    const c = Math.cos(b.sa);
    const s = Math.sin(b.sa);
    const rx = c * q.lx - s * q.ly;
    const ry = s * q.lx + c * q.ly;
    const m = 1 / b.im;
    const om = 2 * Math.PI * q.hz;
    const k = m * om * om;
    const g = 1 / (H * (2 * m * q.damp * om + H * k));
    const beta = H * k * g;
    const k11 = b.im + b.ii * ry * ry + g;
    const k12 = -b.ii * rx * ry;
    const k22 = b.im + b.ii * rx * rx + g;
    const det = k11 * k22 - k12 * k12;
    const cx = b.vx - b.w * ry + (b.sx + rx - q.tx) * beta + g * q.jx;
    const cy = b.vy + b.w * rx + (b.sy + ry - q.ty) * beta + g * q.jy;
    let jx = q.jx - (k22 * cx - k12 * cy) / det;
    let jy = q.jy - (k11 * cy - k12 * cx) / det;
    const over = Math.hypot(jx, jy) / (q.max * H);
    if (over > 1) {
      jx /= over;
      jy /= over;
    }
    const ix = jx - q.jx;
    const iy = jy - q.jy;
    q.jx = jx;
    q.jy = jy;
    b.vx += ix * b.im;
    b.vy += iy * b.im;
    b.w += (rx * iy - ry * ix) * b.ii;
  };

  return {
    step(bodies, pulls, walls) {
      stamp++;
      const n = bodies.length;
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        place(b);
        b.dx = 0;
        b.dy = 0;
        b.da = 0;
      }
      for (let i = 0; i < n; i++) {
        const a = bodies[i];
        if (a.ghost) continue;
        for (let j = i + 1; j < n; j++) {
          const b = bodies[j];
          if (b.ghost || (a.fixed && b.fixed)) continue;
          if (a.past === b || b.past === a) continue;
          if (a.lane && a.lane === b.lane && (a.fixed || b.fixed)) continue;
          const r = a.rad + b.rad + MARGIN;
          const x = a.sx - b.sx;
          const y = a.sy - b.sy;
          if (x * x + y * y < r * r) collide(a, b);
        }
        if (a.fixed) continue;
        for (let k = 0; k < walls.length; k++) {
          const w = walls[k];
          if (w.nx * a.sx + w.ny * a.sy - w.d > a.rad + MARGIN) continue;
          let m: Manifold | null = null;
          for (let c = 0; c < a.wx.length; c++) {
            const s = w.nx * a.wx[c] + w.ny * a.wy[c] - w.d;
            if (s > MARGIN) continue;
            m ??= keep(a.id * 4096 + 4000 + k, a, null, -w.nx, -w.ny);
            add(m, c, a.wx[c] - w.nx * s, a.wy[c] - w.ny * s, s);
          }
          if (m) seal(m);
        }
      }
      for (const [key, m] of found) {
        if (m.stamp !== stamp) {
          for (const p of m.pts) pool.push(p);
          found.delete(key);
          continue;
        }
        const { a, b, nx, ny } = m;
        for (const p of m.pts) {
          const mass = (x: number, y: number): number => {
            const ra = p.rax * y - p.ray * x;
            const rb = b ? p.rbx * y - p.rby * x : 0;
            const k = a.im + a.ii * ra * ra + (b ? b.im + b.ii * rb * rb : 0);
            return k > 0 ? 1 / k : 0;
          };
          p.mn = mass(nx, ny);
          p.mt = mass(-ny, nx);
          p.rv = along(m, p, nx, ny);
          p.top = 0;
          push(m, p, nx * p.jn - ny * p.jt, ny * p.jn + nx * p.jt);
        }
      }
      for (const q of pulls) {
        q.jx *= 0.95;
        q.jy *= 0.95;
        const { b } = q;
        const c = Math.cos(b.sa);
        const s = Math.sin(b.sa);
        const rx = c * q.lx - s * q.ly;
        const ry = s * q.lx + c * q.ly;
        b.vx += q.jx * b.im;
        b.vy += q.jy * b.im;
        b.w += (rx * q.jy - ry * q.jx) * b.ii;
      }
      for (let i = 0; i < ITER; i++) {
        for (const q of pulls) drag(q);
        contacts(true);
      }
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (b.im === 0) continue;
        b.dx = b.vx * H;
        b.dy = b.vy * H;
        b.da = b.w * H;
        b.sx += b.dx;
        b.sy += b.dy;
        b.sa += b.da;
      }
      contacts(false);
      contacts(false);
      for (const m of found.values()) {
        if (m.e === 0) continue;
        for (const p of m.pts) {
          if (p.rv > -70 || p.top === 0) continue;
          const was = p.jn;
          p.jn = Math.max(
            0,
            was - p.mn * (along(m, p, m.nx, m.ny) + m.e * p.rv),
          );
          p.top = Math.max(p.top, p.jn);
          push(m, p, m.nx * (p.jn - was), m.ny * (p.jn - was));
        }
      }
    },
    touches(cb) {
      for (const m of found.values()) {
        if (!m.b) continue;
        let j = 0;
        for (const p of m.pts) j += p.top;
        if (j > 0) cb(m.a, m.b, j);
      }
    },
    forget(b) {
      for (const [key, m] of found)
        if (m.a === b || m.b === b) found.delete(key);
    },
  };
}
