/**
 * THE LOOSE THINGS, part three: what the water would be if nothing were in it.
 *
 * Buoyancy wants the volume a body displaces, and the engine's grid has a hole
 * exactly there: no fluid gets inside a solid. So each frame the cells under
 * the solids are thrown away and the water on both sides is drawn across the
 * gap. Sampling the result inside a body gives its submerged area, waterline
 * slope and all, with no search for a surface.
 */
import type { Rigid } from "./bodies-solver";
import type { FluidView } from "./types";

export interface Water {
  /** Once a frame, before the substeps. */
  update(
    view: FluidView,
    solids: readonly Rigid[],
    gx: number,
    gy: number,
    dt: number,
  ): void;
  /** [fill, vx, vy] at a point. */
  at(x: number, y: number, out: [number, number, number]): void;
  /** Mean fill of the whole tank. */
  readonly mean: number;
}

export function createWater(): Water {
  let cols = 0;
  let rows = 0;
  let cell = 1;
  let raw = new Float32Array(0);
  let now = new Float32Array(0);
  let hole = new Uint8Array(0);
  let mean = 0;

  /** Marks the cells a body covers, or covered a moment ago: the view is up
   * to three frames old, and the hole in it is where the body was then. */
  const stamp = (b: Rigid, lag: number): void => {
    const x = b.sx - b.vx * lag;
    const y = b.sy - b.vy * lag;
    const a = b.sa - b.w * lag;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const pad = cell * 0.5;
    const hw = b.hw + pad;
    const hh = b.hh + pad;
    const ex = Math.abs(c) * hw + Math.abs(s) * hh;
    const ey = Math.abs(s) * hw + Math.abs(c) * hh;
    const i0 = Math.max(0, Math.floor((x - ex) / cell));
    const i1 = Math.min(cols - 1, Math.floor((x + ex) / cell));
    const j0 = Math.max(0, Math.floor((y - ey) / cell));
    const j1 = Math.min(rows - 1, Math.floor((y + ey) / cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * cell - x;
        const dy = (j + 0.5) * cell - y;
        if (Math.abs(c * dx + s * dy) < hw && Math.abs(c * dy - s * dx) < hh)
          hole[j * cols + i] = 1;
      }
  };

  /** Draws the known values across every run of holes along one line. */
  const bridge = (at: number, step: number, n: number): boolean => {
    let left = -1;
    let any = false;
    for (let i = 0; i <= n; i++) {
      if (i < n && hole[at + i * step]) continue;
      if (i < n) any = true;
      if (i - left > 1 && (left >= 0 || i < n)) {
        const l = left >= 0 ? (at + left * step) * 3 : -1;
        const r = i < n ? (at + i * step) * 3 : -1;
        for (let k = left + 1; k < i; k++) {
          const t = l < 0 ? 1 : r < 0 ? 0 : (k - left) / (i - left);
          const o = (at + k * step) * 3;
          for (let c = 0; c < 3; c++)
            raw[o + c] =
              (l < 0 ? 0 : raw[l + c] * (1 - t)) + (r < 0 ? 0 : raw[r + c] * t);
        }
      }
      left = i;
    }
    return any;
  };

  return {
    get mean() {
      return mean;
    },
    update(view, solids, gx, gy, dt) {
      const n = view.cols * view.rows;
      const fresh = view.cols !== cols || view.rows !== rows;
      if (fresh) {
        cols = view.cols;
        rows = view.rows;
        raw = new Float32Array(n * 3);
        now = new Float32Array(n * 3);
        hole = new Uint8Array(n);
      }
      cell = view.cell;
      hole.fill(0);
      for (const b of solids) {
        stamp(b, 0);
        stamp(b, 0.03);
      }
      const d = view.data;
      for (let i = 0; i < n; i++) {
        /* a packed cell reads a little under or over one */
        raw[i * 3] = Math.max(0, Math.min(1, d[i * 4] * 1.08));
        raw[i * 3 + 1] = d[i * 4 + 1];
        raw[i * 3 + 2] = d[i * 4 + 2];
      }
      /* the surface lies across gravity, so bridge along that axis */
      const flat = Math.abs(gy) >= Math.abs(gx);
      const lines = flat ? rows : cols;
      const long = flat ? cols : rows;
      const step = flat ? 1 : cols;
      const jump = flat ? cols : 1;
      let blind = false;
      for (let l = 0; l < lines; l++)
        if (!bridge(l * jump, step, long)) blind = true;
        else for (let k = 0; k < long; k++) hole[l * jump + k * step] = 0;
      /* a line with nothing known on it: read across the other way */
      if (blind) for (let k = 0; k < long; k++) bridge(k * step, jump, lines);

      const mix = fresh ? 1 : 1 - Math.exp(-dt / 0.022);
      let sum = 0;
      for (let i = 0; i < n * 3; i++) now[i] += (raw[i] - now[i]) * mix;
      for (let i = 0; i < n; i++) sum += now[i * 3];
      mean = sum / Math.max(1, n);
    },
    at(x, y, out) {
      if (y < -cell || !cols) {
        out[0] = out[1] = out[2] = 0;
        return;
      }
      const fx = Math.max(0, Math.min(cols - 1.001, x / cell - 0.5));
      const fy = Math.max(0, Math.min(rows - 1.001, y / cell - 0.5));
      const i = fx | 0;
      const j = fy | 0;
      const tx = fx - i;
      const ty = fy - j;
      const a = (j * cols + i) * 3;
      const b = a + cols * 3;
      const wa = (1 - tx) * (1 - ty);
      const wb = tx * (1 - ty);
      const wc = (1 - tx) * ty;
      const wd = tx * ty;
      for (let k = 0; k < 3; k++)
        out[k] =
          now[a + k] * wa +
          now[a + 3 + k] * wb +
          now[b + k] * wc +
          now[b + 3 + k] * wd;
    },
  };
}
