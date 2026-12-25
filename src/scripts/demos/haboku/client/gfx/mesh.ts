/**
 * CPU side of everything the brush shader draws: one growable vertex buffer of triangle strips
 * joined by degenerate triangles, split into runs only where the blend mode changes.
 *
 * Vertex, 40 bytes:
 *   f32 x, y      world position
 *   f32 d, w      signed distance from the centreline, half-width there
 *   f32 s, len    arc length so far, arc length of the whole stroke
 *   f32 load, seed (fraction) + arc length at the first point (integer part)
 *   u8x4 rgb, alpha
 *   u8x4 fray, boil, kind*2+cap, fray at the tail
 */
export const STRIDE = 40;
const F = STRIDE / 4;

export const Kind = { Ribbon: 0, Blot: 1, Sea: 2, Slab: 3 } as const;

export interface Mesh {
  f: Float32Array;
  u: Uint32Array;
  /** Vertices written. */
  n: number;
  cap: number;
  /** Start vertex and opaque flag of every run. */
  runStart: number[];
  runOpaque: number[];
  runs: number;
  /** True when the next vertex starts a new strip and needs a degenerate bridge. */
  open: boolean;
}

export function mesh(cap = 4096): Mesh {
  const buf = new ArrayBuffer(cap * STRIDE);
  return {
    f: new Float32Array(buf),
    u: new Uint32Array(buf),
    n: 0,
    cap,
    runStart: [],
    runOpaque: [],
    runs: 0,
    open: true,
  };
}

export function resetMesh(m: Mesh): void {
  m.n = 0;
  m.runs = 0;
  m.open = true;
}

function grow(m: Mesh): void {
  m.cap *= 2;
  const buf = new ArrayBuffer(m.cap * STRIDE);
  const f = new Float32Array(buf);
  f.set(m.f);
  m.f = f;
  m.u = new Uint32Array(buf);
}

/** Start a strip. Opens a new run if the blend mode changes. */
export function strip(m: Mesh, opaque: boolean): void {
  const o = opaque ? 1 : 0;
  if (m.runs === 0 || m.runOpaque[m.runs - 1] !== o) {
    m.runStart[m.runs] = m.n;
    m.runOpaque[m.runs] = o;
    m.runs++;
  } else if (m.n > 0) {
    // bridge: repeat the last vertex, then the first vertex of the new strip twice
    if (m.n + 2 > m.cap) grow(m);
    m.f.copyWithin(m.n * F, (m.n - 1) * F, m.n * F);
    m.n++;
    m.open = true;
    return;
  }
  m.open = false;
}

export function vert(
  m: Mesh,
  x: number,
  y: number,
  d: number,
  w: number,
  s: number,
  len: number,
  load: number,
  seed: number,
  col: number,
  par: number,
): void {
  if (m.n + 2 > m.cap) grow(m);
  const f = m.f;
  let i = m.n * F;
  f[i] = x;
  f[i + 1] = y;
  f[i + 2] = d;
  f[i + 3] = w;
  f[i + 4] = s;
  f[i + 5] = len;
  f[i + 6] = load;
  f[i + 7] = seed;
  m.u[i + 8] = col;
  m.u[i + 9] = par;
  m.n++;
  if (m.open) {
    f.copyWithin(i + F, i, i + F);
    m.n++;
    m.open = false;
  }
}

export function runCount(m: Mesh, r: number): number {
  return (r + 1 < m.runs ? m.runStart[r + 1] : m.n) - m.runStart[r];
}

/** World-space bounds of the vertices from `from` on. */
export function boundsOf(m: Mesh, from: number, out: Float32Array): void {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = from * F, e = m.n * F; i < e; i += F) {
    const x = m.f[i],
      y = m.f[i + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  out[0] = x0;
  out[1] = y0;
  out[2] = x1;
  out[3] = y1;
}
