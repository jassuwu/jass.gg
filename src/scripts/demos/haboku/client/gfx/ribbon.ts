/** Turns a polyline into a smooth brush ribbon. No allocation: works in module scratch arrays. */
import { Kind, strip, vert, type Mesh } from "./mesh.ts";
import { pack, pack4 } from "./color.ts";

const MAX = 6000;
// input points, deduplicated
const ax = new Float32Array(MAX),
  ay = new Float32Array(MAX),
  aw = new Float32Array(MAX),
  aq = new Float32Array(MAX);
const tx = new Float32Array(MAX),
  ty = new Float32Array(MAX),
  corner = new Uint8Array(MAX);
// smoothed points
const bx = new Float32Array(MAX),
  by = new Float32Array(MAX),
  bw = new Float32Array(MAX),
  bq = new Float32Array(MAX);
const bs = new Float32Array(MAX),
  bc = new Uint8Array(MAX);

/** Per-vertex parameter word. `cap` is 1 on the outer edge of a round cap. */
export const param = (
  fray: number,
  boil: number,
  kind: number,
  cap: number,
  tail: number,
) => pack4(fray, boil, (kind * 2 + cap) / 255, tail);

/** Ribbons are drawn a little wider than the ink so rough edges have room. Matches GROW in brush.ts. */
export const GROW = 1.35;
const PAD = 1.5;
/** Below this cosine a joint is a corner: the ribbon is cut and both halves get round caps. */
const CORNER = 0.25;

export function seedf(seed: number): number {
  const h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
  return (((h ^ (h >>> 15)) >>> 0) % 9973) / 9973;
}

/** The inked face of a square stamp, `h` = half its side. */
export function slab(
  m: Mesh,
  x: number,
  y: number,
  h: number,
  rot: number,
  color: number,
  seed: number,
): void {
  const c = Math.cos(rot),
    s = Math.sin(rot),
    g = 1.12,
    col = pack(color, 1),
    par = param(0, 0, Kind.Slab, 0, 0),
    sf = seedf(seed) * 0.999;
  strip(m, false);
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? g : -g,
      ly = i & 2 ? g : -g;
    vert(
      m,
      x + (lx * c - ly * s) * h,
      y + (lx * s + ly * c) * h,
      ly,
      h,
      lx,
      1,
      1,
      sf,
      col,
      par,
    );
  }
}

/** One quad. `stretch` > 1 pulls a tail out behind the direction `ang`. */
export function blot(
  m: Mesh,
  x: number,
  y: number,
  r: number,
  ang: number,
  stretch: number,
  color: number,
  alpha: number,
  load: number,
  seed: number,
  rough: number,
  boil: number,
  opaque: boolean,
): void {
  const c = Math.cos(ang),
    s = Math.sin(ang);
  const g = 1.5 + PAD / Math.max(r, 0.5);
  const back = -(stretch * 1.15 + g - 1),
    front = g;
  const col = pack(color, alpha),
    par = param(rough, boil, Kind.Blot, 0, 0),
    sf = seedf(seed) * 0.999;
  strip(m, opaque);
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? front : back,
      ly = i & 2 ? g : -g;
    vert(
      m,
      x + (lx * c - ly * s) * r,
      y + (lx * s + ly * c) * r,
      ly,
      r,
      lx,
      stretch,
      load,
      sf,
      col,
      par,
    );
  }
}

/**
 * Stride 4: x,y,halfWidth,load. Curves are smoothed with Hermite spans, corners stay corners.
 */
export function ribbon(
  m: Mesh,
  pts: ArrayLike<number>,
  count: number,
  color: number,
  alpha: number,
  seed: number,
  boil: number,
  fray: number,
  opaque: boolean,
  tailFray = -1,
  s0 = 0,
): void {
  let n = 0;
  for (let i = 0; i < count && n < 900; i++) {
    const j = i * 4,
      x = pts[j],
      y = pts[j + 1];
    if (n > 0) {
      const dx = x - ax[n - 1],
        dy = y - ay[n - 1];
      if (dx * dx + dy * dy < 0.01) {
        if (pts[j + 2] > aw[n - 1]) aw[n - 1] = pts[j + 2];
        continue;
      }
    }
    ax[n] = x;
    ay[n] = y;
    aw[n] = Math.max(0.05, pts[j + 2]);
    aq[n] = pts[j + 3];
    n++;
  }
  if (n === 0) return;
  if (n === 1) {
    blot(
      m,
      ax[0],
      ay[0],
      aw[0],
      0,
      1,
      color,
      alpha,
      aq[0],
      seed,
      0.35,
      boil,
      opaque,
    );
    return;
  }

  // tangents and corners
  for (let i = 0; i < n; i++) {
    const p = i > 0 ? i - 1 : 0,
      q = i < n - 1 ? i + 1 : n - 1;
    let x0 = ax[i] - ax[p],
      y0 = ay[i] - ay[p],
      x1 = ax[q] - ax[i],
      y1 = ay[q] - ay[i];
    const l0 = Math.hypot(x0, y0) || 1,
      l1 = Math.hypot(x1, y1) || 1;
    x0 /= l0;
    y0 /= l0;
    x1 /= l1;
    y1 /= l1;
    corner[i] = i > 0 && i < n - 1 && x0 * x1 + y0 * y1 < CORNER ? 1 : 0;
    // the shorter neighbour dominates, which keeps the curve from overshooting
    const a = i === 0 ? 0 : l1,
      b = i === n - 1 ? 0 : l0;
    const x = x0 * a + x1 * b,
      y = y0 * a + y1 * b,
      l = Math.hypot(x, y) || 1;
    tx[i] = x / l;
    ty[i] = y / l;
  }

  let k = 0,
    len = 0;
  bx[0] = ax[0];
  by[0] = ay[0];
  bw[0] = aw[0];
  bq[0] = aq[0];
  bs[0] = 0;
  bc[0] = 0;
  k = 1;
  for (let i = 0; i < n - 1; i++) {
    const dx = ax[i + 1] - ax[i],
      dy = ay[i + 1] - ay[i],
      l = Math.hypot(dx, dy);
    const ux = dx / l,
      uy = dy / l;
    const t0x = corner[i] ? ux : tx[i],
      t0y = corner[i] ? uy : ty[i];
    const t1x = corner[i + 1] ? ux : tx[i + 1],
      t1y = corner[i + 1] ? uy : ty[i + 1];
    const bend = 2 - (t0x * ux + t0y * uy) - (t1x * ux + t1y * uy);
    let sub = 1 + ((Math.sqrt(bend) * (7 + 0.6 * aw[i])) | 0);
    if (sub > 9) sub = 9;
    if (l < 3 && sub > 2) sub = 2;
    // smooth width too: a long limb between two joints should swell like a brush, not a cone
    const w0 = i > 0 ? aw[i - 1] : aw[i],
      w1 = aw[i],
      w2 = aw[i + 1],
      w3 = i + 2 < n ? aw[i + 2] : aw[i + 1];
    if (sub < 3 && l > 12 && Math.abs(w2 - w1) > 0.6) sub = 3;
    for (let q = 1; q <= sub && k < MAX - 2; q++) {
      const t = q / sub,
        t2 = t * t,
        t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1,
        h10 = t3 - 2 * t2 + t,
        h01 = 3 * t2 - 2 * t3,
        h11 = t3 - t2;
      const x =
        q === sub
          ? ax[i + 1]
          : h00 * ax[i] + h10 * l * t0x + h01 * ax[i + 1] + h11 * l * t1x;
      const y =
        q === sub
          ? ay[i + 1]
          : h00 * ay[i] + h10 * l * t0y + h01 * ay[i + 1] + h11 * l * t1y;
      len += Math.hypot(x - bx[k - 1], y - by[k - 1]);
      bx[k] = x;
      by[k] = y;
      bw[k] =
        q === sub
          ? w2
          : Math.max(
              0.05,
              h00 * w1 + h01 * w2 + 0.5 * (h10 * (w2 - w0) + h11 * (w3 - w1)),
            );
      bq[k] = aq[i] + (aq[i + 1] - aq[i]) * t;
      bs[k] = len;
      bc[k] = q === sub ? corner[i + 1] : 0;
      k++;
    }
  }

  // Where the path turns tighter than the brush is wide, the inner edge would fold over itself.
  // Cut there instead: two round caps overlap cleanly because ink takes the darker of the two.
  // The same goes for a tuft pressed down so fast that it widens faster than it travels.
  for (let i = 1; i < k - 1; i++) {
    if (bc[i]) continue;
    const ux = bx[i] - bx[i - 1],
      uy = by[i] - by[i - 1],
      vx = bx[i + 1] - bx[i],
      vy = by[i + 1] - by[i];
    const l0 = bs[i] - bs[i - 1] || 1,
      l1 = bs[i + 1] - bs[i] || 1,
      cr = Math.abs(ux * vy - uy * vx) / (l0 * l1),
      dt = (ux * vx + uy * vy) / (l0 * l1);
    if (
      (cr / (1 + dt + 1e-4)) * bw[i] * GROW > Math.min(l0, l1) * 1.6 ||
      Math.abs(bw[i + 1] - bw[i - 1]) > 0.5 * (l0 + l1)
    )
      bc[i] = 1;
  }

  // an explicit tail fray means the caller describes both ends; otherwise the first touch stays loaded
  const head = tailFray >= 0 ? fray : Math.max(0, fray - 0.6) * 0.8,
    tail = tailFray >= 0 ? tailFray : fray;
  const so = Math.max(0, Math.min(8000, Math.floor(s0)));
  if (len < Math.max(bw[0], bw[k >> 1], bw[k - 1]) * 0.8) {
    // shorter than it is wide: a dab, not a stroke
    let w = 0;
    for (let i = 0; i < k; i++) if (bw[i] > w) w = bw[i];
    blot(
      m,
      (bx[0] + bx[k - 1]) / 2,
      (by[0] + by[k - 1]) / 2,
      w + len * 0.3,
      Math.atan2(by[k - 1] - by[0], bx[k - 1] - bx[0]),
      1 + (len / w) * 0.6,
      color,
      alpha,
      bq[k >> 1],
      seed,
      0.45,
      boil,
      opaque,
    );
    return;
  }
  const sf = so + seedf(seed) * 0.999,
    col = pack(color, alpha);
  const body = param(head, boil, Kind.Ribbon, 0, tail),
    capp = param(head, boil, Kind.Ribbon, 1, tail);
  for (let i = 0; i < k; i++) bs[i] += so;
  len += so;
  let start = 0;
  strip(m, opaque);
  for (let i = 0; i < k; i++) {
    const last = i === k - 1;
    let nx = 0,
      ny = 0,
      mit = 1;
    if (i > start) {
      const l = bs[i] - bs[i - 1] || 1;
      nx += (bx[i] - bx[i - 1]) / l;
      ny += (by[i] - by[i - 1]) / l;
    }
    if (!last && !(bc[i] && i > start)) {
      const l = bs[i + 1] - bs[i] || 1;
      nx += (bx[i + 1] - bx[i]) / l;
      ny += (by[i + 1] - by[i]) / l;
    }
    const l = Math.hypot(nx, ny) || 1;
    if (i > start && !last && !bc[i]) mit = Math.min(1.3, 2 / l);
    nx /= l;
    ny /= l; // direction of travel; normal is (-ny, nx)
    const w = bw[i],
      g = w * GROW + PAD,
      gx = -ny * g * mit,
      gy = nx * g * mit;
    if (i === start) {
      const x = bx[i] - nx * g,
        y = by[i] - ny * g,
        s = start === 0 ? so - g : bs[i];
      vert(m, x + gx, y + gy, g, w, s, len, bq[i], sf, col, capp);
      vert(m, x - gx, y - gy, -g, w, s, len, bq[i], sf, col, capp);
    }
    vert(m, bx[i] + gx, by[i] + gy, g, w, bs[i], len, bq[i], sf, col, body);
    vert(m, bx[i] - gx, by[i] - gy, -g, w, bs[i], len, bq[i], sf, col, body);
    if (last || (bc[i] && i > start)) {
      const x = bx[i] + nx * g,
        y = by[i] + ny * g,
        s = last ? len + g : bs[i];
      vert(m, x + gx, y + gy, g, w, s, len, bq[i], sf, col, capp);
      vert(m, x - gx, y - gy, -g, w, s, len, bq[i], sf, col, capp);
      if (!last) {
        start = i;
        strip(m, opaque);
        i--;
      }
    }
  }
}
