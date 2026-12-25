/**
 * Stage geometry: where the ink is right now, and how far away things are from it.
 *
 * A stroke segment is a tapered capsule (two circles and their hull). A fighter is a vertical
 * capsule. Distances between the two are exact, and because every surface is a rounded union there
 * are no edges between neighbouring segments to snag on.
 *
 * Everything in here is a cache derived from (level, levelT) or a scratch buffer. Nothing survives
 * from one step to the next that could change its result.
 */
import { BODY_H, BODY_R } from "../constants.ts";
import { LEVELS } from "../levels/index.ts";
import { applyPose, strokePose } from "../levels/motion.ts";
import type { LevelDef, Pose } from "../levels/types.ts";
import { hash } from "../rng.ts";
import { Mat, Phase, type World } from "../types.ts";

/** Half the length of the straight part of the body capsule. */
export const SPINE = BODY_H / 2 - BODY_R;
export const FEET = BODY_H / 2;

const CELL = 160;
const GX = -400;
const GY = -960;
const GW = 17;
const GH = 15;

export interface Geo {
  level: LevelDef;
  n: number;
  /** World-space ends, half-widths, unit direction, length, taper. Indexed by chunk. */
  ax: Float64Array;
  ay: Float64Array;
  ar: Float64Array;
  bx: Float64Array;
  by: Float64Array;
  br: Float64Array;
  ux: Float64Array;
  uy: Float64Array;
  len: Float64Array;
  /** Taper per unit length, and the shift of the closest point it causes. */
  k: Float64Array;
  kk: Float64Array;
  minX: Float64Array;
  minY: Float64Array;
  maxX: Float64Array;
  maxY: Float64Array;
  stroke: Int16Array;
  mat: Uint8Array;
  /** Per stroke. */
  moves: Uint8Array;
  pose0: Pose[];
  pose1: Pose[];
  movingSegs: Int16Array;
  hasMoving: boolean;
  crumble: Int16Array;
  cells: Int16Array[];
  /** Chunk indices in the order sudden death takes them. */
  order: Int16Array;
  t: number;
  dt: number;
}

// Results that come in pairs are written here. Objects, not module variables: engines box the latter
// on every write, and this runs thousands of times per frame. (Fractions keep the fields doubles.)
/** Surface normal found by the last sep*() call, pointing away from the ink. */
export const N = { x: 0.5, y: 0.5 };
/** Surface normal where the last successful castStage() ended, and how deep inside the ink that already was. */
export const CAST = { x: 0.5, y: 0.5, depth: 0.5 };
/** Displacement found by the last drag(). */
export const DRAG = { x: 0.5, y: 0.5 };

const cache = new WeakMap<LevelDef, Geo>();
const zeroPose = (): Pose => ({ cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 });
const pt = { x: 0, y: 0 };

function build(level: LevelDef): Geo {
  const n = level.chunkCount;
  const f = () => new Float64Array(n);
  const g: Geo = {
    level,
    n,
    ax: f(),
    ay: f(),
    ar: f(),
    bx: f(),
    by: f(),
    br: f(),
    ux: f(),
    uy: f(),
    len: f(),
    k: f(),
    kk: f(),
    minX: f(),
    minY: f(),
    maxX: f(),
    maxY: f(),
    stroke: new Int16Array(n).fill(-1),
    mat: new Uint8Array(n),
    moves: new Uint8Array(level.strokes.length),
    pose0: level.strokes.map(zeroPose),
    pose1: level.strokes.map(zeroPose),
    movingSegs: new Int16Array(0),
    hasMoving: false,
    crumble: new Int16Array(0),
    cells: [],
    order: new Int16Array(n),
    t: NaN,
    dt: NaN,
  };
  const moving: number[] = [];
  const crumble: number[] = [];
  const still: number[] = [];
  level.strokes.forEach((s, si) => {
    g.moves[si] = s.motion ? 1 : 0;
    const segs = s.pts.length / 3 - 1;
    for (let i = 0; i < segs; i++) {
      const c = s.chunk0 + i;
      const o = i * 3;
      g.stroke[c] = si;
      g.mat[c] = s.mat;
      g.ax[c] = s.pts[o]!;
      g.ay[c] = s.pts[o + 1]!;
      g.ar[c] = s.pts[o + 2]!;
      g.bx[c] = s.pts[o + 3]!;
      g.by[c] = s.pts[o + 4]!;
      g.br[c] = s.pts[o + 5]!;
      finish(g, c, true);
      (s.motion ? moving : still).push(c);
      if (s.mat === Mat.Crumble) crumble.push(c);
    }
  });
  g.movingSegs = Int16Array.from(moving);
  g.hasMoving = moving.length > 0;
  g.crumble = Int16Array.from(crumble);

  const cells: number[][] = Array.from({ length: GW * GH }, () => []);
  for (const c of still) {
    for (let y = cellY(g.minY[c]!); y <= cellY(g.maxY[c]!); y++)
      for (let x = cellX(g.minX[c]!); x <= cellX(g.maxX[c]!); x++)
        cells[y * GW + x]!.push(c);
  }
  g.cells = cells.map((a) => Int16Array.from(a));

  // Outside in, measured from the middle of the character, a little ragged.
  let mx = 0;
  let my = 0;
  for (let c = 0; c < n; c++) {
    mx += (g.ax[c]! + g.bx[c]!) / 2 / n;
    my += (g.ay[c]! + g.by[c]!) / 2 / n;
  }
  const rank = Array.from({ length: n }, (_, c) => {
    const dx = (g.ax[c]! + g.bx[c]!) / 2 - mx;
    const dy = ((g.ay[c]! + g.by[c]!) / 2 - my) * 0.8;
    return { c, d: Math.hypot(dx, dy) + hash(c, 7) * 90 };
  });
  rank.sort((a, b) => b.d - a.d || a.c - b.c);
  rank.forEach((r, i) => (g.order[i] = r.c));
  return g;
}

/** Fill in everything derived from the two end points. */
function finish(g: Geo, c: number, shape: boolean): void {
  const ax = g.ax[c]!;
  const ay = g.ay[c]!;
  const bx = g.bx[c]!;
  const by = g.by[c]!;
  if (shape) {
    const len = Math.hypot(bx - ax, by - ay);
    g.len[c] = len;
    let k = len > 1e-6 ? (g.br[c]! - g.ar[c]!) / len : 0;
    k = k < -0.9 ? -0.9 : k > 0.9 ? 0.9 : k;
    g.k[c] = k;
    g.kk[c] = k / Math.sqrt(1 - k * k);
  }
  const len = g.len[c]!;
  g.ux[c] = len > 1e-6 ? (bx - ax) / len : 1;
  g.uy[c] = len > 1e-6 ? (by - ay) / len : 0;
  const ra = g.ar[c]!;
  const rb = g.br[c]!;
  g.minX[c] = Math.min(ax - ra, bx - rb);
  g.maxX[c] = Math.max(ax + ra, bx + rb);
  g.minY[c] = Math.min(ay - ra, by - rb);
  g.maxY[c] = Math.max(ay + ra, by + rb);
}

const cellX = (x: number) => {
  const c = Math.floor((x - GX) / CELL);
  return c < 0 ? 0 : c >= GW ? GW - 1 : c;
};
const cellY = (y: number) => {
  const c = Math.floor((y - GY) / CELL);
  return c < 0 ? 0 : c >= GH ? GH - 1 : c;
};

/** Scaled ticks the stage advances this step. The ink holds still while it is being written. */
export const levelDt = (w: World): number =>
  w.phase === Phase.Intro ? 0 : w.ts;

/** Geometry of the world's stage, moving strokes posed where they will be at the end of this step. */
export function geoAt(w: World): Geo {
  const dt = levelDt(w);
  const level = LEVELS[w.level] ?? LEVELS[0]!;
  let g = cache.get(level);
  if (!g) cache.set(level, (g = build(level)));
  if (g.hasMoving && (g.t !== w.levelT || g.dt !== dt)) pose(g, w.levelT, dt);
  return g;
}

function pose(g: Geo, t: number, dt: number): void {
  g.t = t;
  g.dt = dt;
  const { strokes } = g.level;
  for (let si = 0; si < strokes.length; si++) {
    if (!g.moves[si]) continue;
    const s = strokes[si]!;
    strokePose(s.motion, t, g.pose0[si]!);
    const p = strokePose(s.motion, t + dt, g.pose1[si]!);
    const segs = s.pts.length / 3 - 1;
    applyPose(p, s.pts[0]!, s.pts[1]!, pt);
    let x = pt.x;
    let y = pt.y;
    for (let i = 0; i < segs; i++) {
      const c = s.chunk0 + i;
      g.ax[c] = x;
      g.ay[c] = y;
      applyPose(p, s.pts[i * 3 + 3]!, s.pts[i * 3 + 4]!, pt);
      g.bx[c] = x = pt.x;
      g.by[c] = y = pt.y;
      finish(g, c, false);
    }
  }
}

/** How far the ink of a moving stroke at world point (x, y) travelled this tick. Result in DRAG. */
export function drag(g: Geo, stroke: number, x: number, y: number): void {
  DRAG.x = DRAG.y = 0;
  if (stroke < 0 || !g.moves[stroke]) return;
  const a = g.pose0[stroke]!;
  const b = g.pose1[stroke]!;
  const da = b.rot - a.rot;
  if (da !== 0) {
    // Rigid turn about (cx, cy); spins and swings never translate.
    const c = Math.cos(da);
    const s = Math.sin(da);
    const rx = x - a.cx;
    const ry = y - a.cy;
    DRAG.x = rx * c - ry * s - rx;
    DRAG.y = rx * s + ry * c - ry;
  } else {
    DRAG.x = b.tx - a.tx;
    DRAG.y = b.ty - a.ty;
  }
}

// ---------------------------------------------------------------- candidates

const MAXC = 1024;
/** Segments near the last query, copied side by side for speed. */
export let candN = 0;
/** Chunk index, or -1 - i for w.paint[i]. */
export const cSeg = new Int16Array(MAXC);
export const cMat = new Uint8Array(MAXC);
export const cStroke = new Int16Array(MAXC);
const cax = new Float64Array(MAXC);
const cay = new Float64Array(MAXC);
const car = new Float64Array(MAXC);
const cbx = new Float64Array(MAXC);
const cby = new Float64Array(MAXC);
const cbr = new Float64Array(MAXC);
const cux = new Float64Array(MAXC);
const cuy = new Float64Array(MAXC);
const cln = new Float64Array(MAXC);
const ck = new Float64Array(MAXC);
const ckk = new Float64Array(MAXC);
const stamp = new Int32Array(4096);
let stampN = 0;

function push(g: Geo, c: number): void {
  const i = candN++;
  cSeg[i] = c;
  cMat[i] = g.mat[c]!;
  cStroke[i] = g.stroke[c]!;
  cax[i] = g.ax[c]!;
  cay[i] = g.ay[c]!;
  car[i] = g.ar[c]!;
  cbx[i] = g.bx[c]!;
  cby[i] = g.by[c]!;
  cbr[i] = g.br[c]!;
  cux[i] = g.ux[c]!;
  cuy[i] = g.uy[c]!;
  cln[i] = g.len[c]!;
  ck[i] = g.k[c]!;
  ckk[i] = g.kk[c]!;
}

/** Collect every living segment and dab of paint whose box touches the given one. Returns the count. */
export function gather(
  w: World,
  g: Geo,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  candN = 0;
  const chunks = w.chunks;
  const { minX, minY, maxX, maxY } = g;
  const cx0 = cellX(x0);
  const cx1 = cellX(x1);
  const cy0 = cellY(y0);
  const cy1 = cellY(y1);
  const many = cx0 !== cx1 || cy0 !== cy1;
  if (many && ++stampN > 2e9) {
    stamp.fill(0);
    stampN = 1;
  }
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const cell = g.cells[cy * GW + cx]!;
      for (let i = 0; i < cell.length; i++) {
        const c = cell[i]!;
        if (
          chunks[c] === 0 ||
          minX[c]! > x1 ||
          maxX[c]! < x0 ||
          minY[c]! > y1 ||
          maxY[c]! < y0
        )
          continue;
        if (many) {
          if (stamp[c] === stampN) continue;
          stamp[c] = stampN;
        }
        if (candN < MAXC) push(g, c);
      }
    }
  }
  const mv = g.movingSegs;
  for (let i = 0; i < mv.length; i++) {
    const c = mv[i]!;
    if (
      chunks[c] === 0 ||
      minX[c]! > x1 ||
      maxX[c]! < x0 ||
      minY[c]! > y1 ||
      maxY[c]! < y0
    )
      continue;
    if (candN < MAXC) push(g, c);
  }
  const paint = w.paint;
  for (let i = 0; i < paint.length && candN < MAXC; i++) {
    const p = paint[i]!;
    const r = p.r;
    if (
      Math.min(p.x1, p.x2) - r > x1 ||
      Math.max(p.x1, p.x2) + r < x0 ||
      Math.min(p.y1, p.y2) - r > y1 ||
      Math.max(p.y1, p.y2) + r < y0
    )
      continue;
    const j = candN++;
    const len = Math.hypot(p.x2 - p.x1, p.y2 - p.y1);
    cSeg[j] = -1 - i;
    cMat[j] = Mat.Solid;
    cStroke[j] = -1;
    cax[j] = p.x1;
    cay[j] = p.y1;
    cbx[j] = p.x2;
    cby[j] = p.y2;
    car[j] = cbr[j] = r;
    cux[j] = len > 1e-6 ? (p.x2 - p.x1) / len : 1;
    cuy[j] = len > 1e-6 ? (p.y2 - p.y1) / len : 0;
    cln[j] = len;
    ck[j] = ckk[j] = 0;
  }
  return candN;
}

// ---------------------------------------------------------------- distances

/** Distance from a point to the surface of candidate i (negative inside). Sets N.x, N.y. */
export function sepPoint(i: number, px: number, py: number): number {
  const ux = cux[i]!;
  const uy = cuy[i]!;
  const dx = px - cax[i]!;
  const dy = py - cay[i]!;
  const side = dy * ux - dx * uy;
  let s = dx * ux + dy * uy + (side < 0 ? -side : side) * ckk[i]!;
  const len = cln[i]!;
  s = s < 0 ? 0 : s > len ? len : s;
  const ex = dx - ux * s;
  const ey = dy - uy * s;
  const d = Math.sqrt(ex * ex + ey * ey);
  if (d > 1e-9) {
    N.x = ex / d;
    N.y = ey / d;
  } else {
    // Dead centre: push out across the stroke, upwards if there is a choice.
    N.x = ux > 0 ? uy : -uy;
    N.y = ux > 0 ? -ux : ux;
  }
  return d - (car[i]! + ck[i]! * s);
}

/** Distance from the body capsule centred on (x, y) to the surface of candidate i. Sets N.x, N.y. */
export function sepBody(i: number, x: number, y: number): number {
  const ay = cay[i]!;
  const by = cby[i]!;
  const top = y - SPINE;
  const bot = y + SPINE;
  // Entirely below or above the straight part: only that end of the capsule can be closest.
  if (ay >= bot && by >= bot) return sepPoint(i, x, bot) - BODY_R;
  if (ay <= top && by <= top) return sepPoint(i, x, top) - BODY_R;

  const ax = cax[i]!;
  const bx = cbx[i]!;
  const side = (ax - x) * (bx - x);
  if (side < 0) {
    // The stroke's axis may cut the spine: treat it as an infinite line and leave on the centre's side.
    const cy = ay + ((x - ax) / (bx - ax)) * (by - ay);
    if (cy > top && cy < bot) {
      let mx = -cuy[i]!;
      let my = cux[i]!;
      if ((x - ax) * mx + (y - ay) * my < 0) {
        mx = -mx;
        my = -my;
      }
      const d0 = (x - ax) * mx + (top - ay) * my;
      const d1 = (x - ax) * mx + (bot - ay) * my;
      N.x = mx;
      N.y = my;
      return (d0 < d1 ? d0 : d1) - (car[i]! + cbr[i]!) / 2 - BODY_R;
    }
  }
  let best = sepPoint(i, x, bot);
  let mx = N.x;
  let my = N.y;
  const st = sepPoint(i, x, top);
  if (st < best) {
    best = st;
    mx = N.x;
    my = N.y;
  }
  if (ay > top && ay < bot) {
    const d = ax - x;
    const s = (d < 0 ? -d : d) - car[i]!;
    if (s < best) {
      best = s;
      mx = d < 0 ? 1 : -1;
      my = 0;
    }
  }
  if (by > top && by < bot) {
    const d = bx - x;
    const s = (d < 0 ? -d : d) - cbr[i]!;
    if (s < best) {
      best = s;
      mx = d < 0 ? 1 : -1;
      my = 0;
    }
  }
  N.x = mx;
  N.y = my;
  return best - BODY_R;
}

/** Distance from the round of the feet to candidate i. One-way strokes only ever meet the feet. */
export function sepFeet(i: number, x: number, y: number): number {
  return sepPoint(i, x, y + SPINE) - BODY_R;
}

/** Distance between the segment a-b and the spine of a body at (x, y). Sets nothing. */
export function segToSpine(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x: number,
  y: number,
): number {
  const top = y - SPINE;
  const bot = y + SPINE;
  if ((ax - x) * (bx - x) < 0) {
    const cy = ay + ((x - ax) / (bx - ax)) * (by - ay);
    if (cy > top && cy < bot) return 0;
  }
  const a = pointToSpine(ax, ay, x, y);
  const b = pointToSpine(bx, by, x, y);
  const c = pointToSeg(x, top, ax, ay, bx, by);
  const d = pointToSeg(x, bot, ax, ay, bx, by);
  return Math.min(a, b, c, d);
}
export function pointToSpine(
  px: number,
  py: number,
  x: number,
  y: number,
): number {
  const dx = px - x;
  const dy =
    py < y - SPINE ? y - SPINE - py : py > y + SPINE ? py - y - SPINE : 0;
  return Math.sqrt(dx * dx + dy * dy);
}
function pointToSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - dx * t;
  const ey = py - ay - dy * t;
  return Math.sqrt(ex * ex + ey * ey);
}

// ---------------------------------------------------------------- rays

/** Candidate index hit by the last successful cast. Its normal is in CAST. */
export let castI = -1;

/**
 * Sweep a circle from (x0, y0) to (x1, y1). Returns the fraction travelled before touching ink, or 2
 * for a clean miss. Ink it starts inside of is only hit when moving deeper, so things can always leave.
 */
export function castStage(
  w: World,
  g: Geo,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
): number {
  castI = -1;
  const n = gather(
    w,
    g,
    Math.min(x0, x1) - r,
    Math.min(y0, y1) - r,
    Math.max(x0, x1) + r,
    Math.max(y0, y1) + r,
  );
  if (n === 0) return 2;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  let best = 2;
  if (len < 1e-9) return 2;
  const ex = dx / len;
  const ey = dy / len;
  for (let i = 0; i < n; i++) {
    let s = 0;
    const end = best < 1 ? best * len : len;
    // Sphere tracing against a convex shape: each hop is as long as the free distance.
    for (let it = 0; it < 40; it++) {
      const d = sepPoint(i, x0 + ex * s, y0 + ey * s) - r;
      const into = ex * N.x + ey * N.y;
      if (d < 0.05) {
        if (into < 0) {
          best = s / len;
          castI = i;
          CAST.depth = d < 0 ? -d : 0;
          CAST.x = N.x;
          CAST.y = N.y;
        }
        break;
      }
      if (into >= 0) break;
      s += d;
      if (s > end) break;
    }
  }
  return best;
}
