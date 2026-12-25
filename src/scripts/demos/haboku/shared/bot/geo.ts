/**
 * Flat, cache-friendly view of a level for the bots. Built once per LevelDef and shared by every
 * bot on that stage. Segment index === chunk index, so `w.chunks[i]` says whether segment i lives.
 */
import { BODY_H, BODY_R } from "../constants.ts";
import type { LevelDef, Motion, Pose } from "../levels/types.ts";
import { invertPose, strokePose } from "../levels/motion.ts";
import { Mat, type World } from "../types.ts";

export interface Mover {
  stroke: number;
  /** Segment range [s0, s1). */
  s0: number;
  s1: number;
  motion: Motion;
  /** Bounding circle at rest. */
  cx: number;
  cy: number;
  rad: number;
  memo: Posed[];
}

export interface Geo {
  /** Nothing to stand on below this. */
  floor: number;
  level: LevelDef;
  n: number;
  ax: Float64Array;
  ay: Float64Array;
  ar: Float64Array;
  bx: Float64Array;
  by: Float64Array;
  br: Float64Array;
  stroke: Int16Array;
  mat: Uint8Array;
  /** 1 if the segment belongs to a moving stroke. */
  moves: Uint8Array;
  movers: Mover[];
  /** stroke index -> mover index or -1 */
  moverOf: Int16Array;
  /** Uniform grid over still segments. A body centred in cell c can only touch cell[c]'s items. */
  start: Int32Array;
  items: Int16Array;
}

const CELL = 96;
const GX0 = -480;
const GY0 = -960;
const GW = Math.ceil((2880 + 480 - GX0 - 480) / CELL) + 1;
const GH = Math.ceil((1440 - GY0) / CELL) + 1;
const HALF = BODY_H / 2 - BODY_R;
/** Covers a tick of the fastest fall plus the settling reach. */
const SLACK = 44;

export function cellAt(x: number, y: number): number {
  const cx = ((x - GX0) / CELL) | 0;
  const cy = ((y - GY0) / CELL) | 0;
  if (x < GX0 || y < GY0 || cx >= GW || cy >= GH) return -1;
  return cy * GW + cx;
}

const cache = new WeakMap<LevelDef, Geo>();

export function geoOf(level: LevelDef): Geo {
  let g = cache.get(level);
  if (!g) cache.set(level, (g = build(level)));
  return g;
}

function build(level: LevelDef): Geo {
  const n = level.chunkCount;
  const f = () => new Float64Array(n);
  const g: Geo = {
    floor: 0,
    level,
    n,
    ax: f(),
    ay: f(),
    ar: f(),
    bx: f(),
    by: f(),
    br: f(),
    stroke: new Int16Array(n).fill(-1),
    mat: new Uint8Array(n),
    moves: new Uint8Array(n),
    movers: [],
    moverOf: new Int16Array(level.strokes.length).fill(-1),
    start: new Int32Array(GW * GH + 1),
    items: new Int16Array(0),
  };
  level.strokes.forEach((s, si) => {
    const segs = s.pts.length / 3 - 1;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i <= segs; i++) {
      const x = s.pts[i * 3];
      const y = s.pts[i * 3 + 1];
      const r = s.pts[i * 3 + 2];
      x0 = Math.min(x0, x - r);
      x1 = Math.max(x1, x + r);
      y0 = Math.min(y0, y - r);
      y1 = Math.max(y1, y + r);
      if (i === segs) break;
      const k = s.chunk0 + i;
      g.ax[k] = x;
      g.ay[k] = y;
      g.ar[k] = r;
      g.bx[k] = s.pts[i * 3 + 3];
      g.by[k] = s.pts[i * 3 + 4];
      g.br[k] = s.pts[i * 3 + 5];
      g.stroke[k] = si;
      g.mat[k] = s.mat;
      g.moves[k] = s.motion ? 1 : 0;
    }
    if (s.motion) {
      g.moverOf[si] = g.movers.length;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      g.movers.push({
        stroke: si,
        s0: s.chunk0,
        s1: s.chunk0 + segs,
        motion: s.motion,
        cx,
        cy,
        rad: Math.hypot(x1 - cx, y1 - cy),
        memo: Array.from({ length: 128 }, () => ({
          t: NaN,
          cx: 0,
          cy: 0,
          rot: 0,
          c: 1,
          s: 0,
          tx: 0,
          ty: 0,
        })),
      });
    }
  });

  for (let k = 0; k < n; k++) g.floor = Math.max(g.floor, g.ay[k], g.by[k]);
  for (const m of g.movers) {
    if (m.motion.type === "slide")
      g.floor = Math.max(g.floor, m.cy + m.rad + Math.max(0, m.motion.dy));
    else
      g.floor = Math.max(
        g.floor,
        m.motion.cy +
          Math.hypot(m.cx - m.motion.cx, m.cy - m.motion.cy) +
          m.rad,
      );
  }

  const cells: number[][] = Array.from({ length: GW * GH }, () => []);
  const px = BODY_R + SLACK;
  const py = BODY_R + HALF + SLACK;
  for (let k = 0; k < n; k++) {
    if (g.moves[k] || g.stroke[k] < 0) continue;
    const r = Math.max(g.ar[k], g.br[k]);
    const cx0 = clampCell(
      (Math.min(g.ax[k], g.bx[k]) - r - px - GX0) / CELL,
      GW,
    );
    const cx1 = clampCell(
      (Math.max(g.ax[k], g.bx[k]) + r + px - GX0) / CELL,
      GW,
    );
    const cy0 = clampCell(
      (Math.min(g.ay[k], g.by[k]) - r - py - GY0) / CELL,
      GH,
    );
    const cy1 = clampCell(
      (Math.max(g.ay[k], g.by[k]) + r + py - GY0) / CELL,
      GH,
    );
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) cells[cy * GW + cx].push(k);
  }
  let total = 0;
  for (let c = 0; c < cells.length; c++) {
    g.start[c] = total;
    total += cells[c].length;
  }
  g.start[cells.length] = total;
  g.items = new Int16Array(total);
  let o = 0;
  for (const c of cells) for (const k of c) g.items[o++] = k;
  return g;
}

const clampCell = (v: number, n: number): number =>
  Math.max(0, Math.min(n - 1, Math.floor(v)));

const pose: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };

export interface Posed {
  t: number;
  cx: number;
  cy: number;
  rot: number;
  c: number;
  s: number;
  tx: number;
  ty: number;
}
/**
 * Pose of a moving stroke at time t. Every look-ahead of every bot asks for the same few dozen
 * moments, so they are kept in a small direct-mapped cache. A pure function of its arguments.
 */
export function posed(m: Mover, t: number): Posed {
  const o = m.memo[(t & 127) >>> 0];
  if (o.t === t) return o;
  strokePose(m.motion, t, pose);
  o.t = t;
  o.cx = pose.cx;
  o.cy = pose.cy;
  o.rot = pose.rot;
  o.c = Math.cos(pose.rot);
  o.s = Math.sin(pose.rot);
  o.tx = pose.tx;
  o.ty = pose.ty;
  return o;
}

/** World position of a point drawn at rest at (x,y) on `stroke`, at levelT. */
export function strokePoint(
  g: Geo,
  stroke: number,
  x: number,
  y: number,
  levelT: number,
  out: { x: number; y: number },
): void {
  const m = g.moverOf[stroke];
  if (m < 0) {
    out.x = x;
    out.y = y;
    return;
  }
  const p = posed(g.movers[m], levelT);
  const dx = x - p.cx;
  const dy = y - p.cy;
  out.x = p.cx + dx * p.c - dy * p.s + p.tx;
  out.y = p.cy + dx * p.s + dy * p.c + p.ty;
}

/** The opposite: where on the stroke as drawn a world point at levelT lies. */
export function unmove(
  g: Geo,
  stroke: number,
  x: number,
  y: number,
  levelT: number,
  out: { x: number; y: number },
): void {
  const m = g.moverOf[stroke];
  if (m < 0) {
    out.x = x;
    out.y = y;
    return;
  }
  invertPose(strokePose(g.movers[m].motion, levelT, pose), x, y, out);
}

const spot = { x: 0, y: 0 };

/** Is there ink that kills within `r` of here? */
export function deadlyNear(
  g: Geo,
  w: World,
  x: number,
  y: number,
  r: number,
): boolean {
  const strokes = g.level.strokes;
  for (let s = 0; s < strokes.length; s++) {
    if (strokes[s].mat !== Mat.Deadly) continue;
    unmove(g, s, x, y, w.levelT, spot);
    const k0 = strokes[s].chunk0;
    const k1 = k0 + strokes[s].pts.length / 3 - 1;
    for (let k = k0; k < k1; k++) {
      const dx = g.ax[k] - spot.x;
      const dy = g.ay[k] - spot.y;
      if (dx * dx + dy * dy < r * r && w.chunks[k]) return true;
    }
  }
  return false;
}

const EVERY = 14;
const MAXS = 4096;
const swX = new Float64Array(MAXS);
const swY = new Float64Array(MAXS);
const swR = new Float64Array(MAXS);
const swT = new Float64Array(MAXS);
let swN = 0;

/** Where moving ink that kills is going to be over the next `ticks`. Ask sweptIn() afterwards. */
export function lookAhead(g: Geo, w: World, ticks: number): number {
  swN = 0;
  for (const m of g.movers) {
    if (g.mat[m.s0] !== Mat.Deadly) continue;
    for (let t = 8; t < ticks; t += EVERY) {
      for (let k = m.s0; k < m.s1 && swN < MAXS; k += 3) {
        if (!w.chunks[k]) continue;
        strokePoint(g, m.stroke, g.ax[k], g.ay[k], w.levelT + t, spot);
        swX[swN] = spot.x;
        swY[swN] = spot.y;
        swR[swN] = g.ar[k];
        swT[swN++] = t;
      }
    }
  }
  return swN;
}

/** Ticks until somebody standing with their centre at (x, y) is swept away, Infinity if not in sight. */
export function sweptIn(x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < swN; i++) {
    if (swT[i] >= best) continue;
    const dx = swX[i] - x;
    const r = swR[i] + BODY_R + 16;
    if (dx > r || dx < -r) continue;
    const dy = swY[i] - y;
    const v = dy > HALF ? dy - HALF : dy < -HALF ? dy + HALF : 0;
    if (dx * dx + v * v < r * r) best = swT[i];
  }
  return best;
}

/** Alive segments a ray from (x0,y0) to (x1,y1) hits first: returns the fraction 0..1, or 1 if clear. */
export function rayClear(
  g: Geo,
  w: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  let best = 1;
  const chunks = w.chunks;
  for (let k = 0; k < g.n; k++) {
    if (!chunks[k]) continue;
    let ax = g.ax[k];
    let ay = g.ay[k];
    let bx = g.bx[k];
    let by = g.by[k];
    if (g.moves[k]) {
      const p = posed(g.movers[g.moverOf[g.stroke[k]]], w.levelT);
      const c = p.c;
      const s = p.s;
      let qx = ax - p.cx;
      let qy = ay - p.cy;
      ax = p.cx + qx * c - qy * s + p.tx;
      ay = p.cy + qx * s + qy * c + p.ty;
      qx = bx - p.cx;
      qy = by - p.cy;
      bx = p.cx + qx * c - qy * s + p.tx;
      by = p.cy + qx * s + qy * c + p.ty;
    }
    // Cheap reject: distance of the segment's midpoint to the ray's line.
    const r = (g.ar[k] + g.br[k]) * 0.5;
    const ex = bx - ax;
    const ey = by - ay;
    const den = dx * ey - dy * ex;
    if (den > -1e-6 && den < 1e-6) continue;
    const t = ((ax - x0) * ey - (ay - y0) * ex) / den;
    if (t <= 0 || t >= best) continue;
    const u = ((ax - x0) * dy - (ay - y0) * dx) / den;
    const pad = r / (Math.sqrt(ex * ex + ey * ey) || 1);
    if (u < -pad || u > 1 + pad) continue;
    best = Math.max(0, t - r / Math.sqrt(len2));
  }
  return best;
}
