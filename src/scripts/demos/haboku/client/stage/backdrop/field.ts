/**
 * Ink wash painted by the pixel. A Field is a sheet of pigment density covering the whole paper; washes are
 * added to it (crisp ridge, soft fall-off, grain, tide marks) and then soaked into the paper as one image.
 *
 * It is a lot of arithmetic, so nothing happens when a wash is asked for: it is queued in bands of columns,
 * and work() does as many bands as fit in the time it is given.
 */
import type { InkRenderer } from "../../gfx/api.ts";
import { SHEET as PAPER } from "../../../shared/constants.ts";
import { makeRng } from "../../../shared/rng.ts";
import { clamp01, smooth } from "../ink.ts";

/** World units per pixel. */
export const U = 2;
export const FW = PAPER.w / U;
export const FH = PAPER.h / U;

// Tileable fractal noise, 0..1, mean ~0.5.
const TILE = 256;
let tile: Float32Array | null = null;
function makeTile(): Float32Array {
  const out = new Float32Array(TILE * TILE);
  const rnd = makeRng(9176);
  let total = 0;
  for (let cells = 4, amp = 1; cells <= 128; cells *= 2, amp *= 0.55) {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    total += amp;
    const k = cells / TILE;
    for (let y = 0; y < TILE; y++) {
      const fy = y * k;
      const y0 = fy | 0;
      const v = fy - y0;
      const sv = v * v * (3 - 2 * v);
      const r0 = y0 * cells;
      const r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < TILE; x++) {
        const fx = x * k;
        const x0 = fx | 0;
        const u = fx - x0;
        const su = u * u * (3 - 2 * u);
        const x1 = (x0 + 1) % cells;
        const a = g[r0 + x0]! + (g[r0 + x1]! - g[r0 + x0]!) * su;
        const b = g[r1 + x0]! + (g[r1 + x1]! - g[r1 + x0]!) * su;
        out[y * TILE + x]! += (a + (b - a) * sv) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++)
    out[i] = clamp01((out[i]! / total - 0.5) * 1.9 + 0.5);
  return out;
}

/** Fractal noise at tile coordinates (any float), 0..1. */
export function cloud(x: number, y: number): number {
  const t = (tile ??= makeTile());
  const xf = Math.floor(x);
  const yf = Math.floor(y);
  const u = x - xf;
  const v = y - yf;
  const x0 = xf & 255;
  const x1 = (xf + 1) & 255;
  const y0 = (yf & 255) << 8;
  const y1 = ((yf + 1) & 255) << 8;
  const a = t[y0 + x0]! + (t[y0 + x1]! - t[y0 + x0]!) * u;
  const b = t[y1 + x0]! + (t[y1 + x1]! - t[y1 + x0]!) * u;
  return a + (b - a) * v;
}

export interface Ridge {
  /** Darkness at the crest. */
  ink: number;
  /** How far down the slope it takes to dissolve into mist. */
  fade: number;
  /** Horizontal extent; the wash thins out towards both. */
  x0: number;
  x1: number;
  /** 0..1 how much rock texture runs down the slope. */
  rough?: number;
  /** Softness of the crest in units. */
  edge?: number;
}

export interface Field {
  readonly d: Float32Array;
  /** Everything below the line y = crest(x), fading downwards. */
  ridge(crest: (x: number) => number, o: Ridge, seed: number): void;
  /** Arbitrary wash inside a world rect. `f` returns density. */
  paint(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    f: (x: number, y: number) => number,
  ): void;
  /** Everything within `depth` below (or, negative, above) a crest line. t = distance from it, slope = smoothed dy/dx. */
  along(
    crest: (x: number) => number,
    depth: number,
    f: (x: number, y: number, t: number, slope: number) => number,
  ): void;
  /** Multiply what is already there: mist (k < 1) eats into a wash. */
  mist(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    amount: number,
    seed: number,
  ): void;
  /** Something to do to `d` once everything asked for so far is on it. */
  then(f: () => void): void;
  /** Soak it in and start again with a clean field. */
  commit(r: InkRenderer, color: number): void;
  /** Do queued work for about `ms`. Returns true while there is more. */
  work(ms: number): boolean;
  /** Forget everything queued or painted. */
  reset(): void;
}

/** Columns per slice of work: well under a millisecond each. */
const BAND = 40;

/** One shared field: 0.8 M floats, only ever used while a sheet is being prepared. */
let shared: Field | null = null;
export function getField(): Field {
  return (shared ??= makeField());
}

function makeField(): Field {
  const d = new Float32Array(FW * FH);
  let bx0 = FW;
  let by0 = FH;
  let bx1 = 0;
  let by1 = 0;
  let canvas: HTMLCanvasElement | null = null;
  let queue: (() => void)[] = [];
  let next = 0;
  const bands = (
    x0: number,
    x1: number,
    f: (a: number, b: number) => void,
  ): void => {
    const a = Math.max(0, Math.floor((x0 - PAPER.x) / U));
    const b = Math.min(FW, Math.ceil((x1 - PAPER.x) / U));
    for (let i = a; i < b; i += BAND) {
      const e = Math.min(b, i + BAND);
      queue.push(() => {
        if (i < bx0) bx0 = i;
        if (e > bx1) bx1 = e;
        f(i, e);
      });
    }
  };

  const rows = (y0: number, y1: number): [number, number] => {
    const a = Math.max(0, Math.floor((y0 - PAPER.y) / U));
    const b = Math.min(FH, Math.ceil((y1 - PAPER.y) / U));
    if (a < by0) by0 = a;
    if (b > by1) by1 = b;
    return [a, b];
  };
  // Two washes over each other darken like two layers of glass, never past black.
  const add = (i: number, v: number): void => {
    if (v > 0) d[i] = d[i]! + v - d[i]! * v;
  };

  return {
    d,
    ridge(crest, o, seed) {
      const edge = o.edge ?? 5;
      const rough = o.rough ?? 0.5;
      const ox = (seed * 37.7) % 256;
      const oy = (seed * 91.3) % 256;
      const reach = (o.x1 - o.x0) * 0.28;
      let prev = NaN;
      let slope = 0;
      bands(o.x0, o.x1, (a, b) => {
        if (Number.isNaN(prev)) prev = crest(PAPER.x + a * U - U);
        for (let i = a; i < b; i++) {
          const x = PAPER.x + i * U;
          const y0 = crest(x);
          slope = slope * 0.9 + ((y0 - prev) / U) * 0.1;
          prev = y0;
          const env =
            smooth(o.x0, o.x0 + reach, x) * smooth(o.x1, o.x1 - reach, x);
          if (env <= 0) continue;
          const fade = o.fade * (0.75 + cloud(ox + x / 9, oy) * 0.6);
          const [r0, r1] = rows(y0 - edge, y0 + fade);
          for (let j = r0; j < r1; j++) {
            const y = PAPER.y + j * U;
            const t = (y - y0) / fade;
            const down =
              t < 0 ? 1 : (1 - t) * (1 - t) * 0.62 + Math.exp(-t * 11) * 0.38;
            // Folds of the rock: noise stretched along the direction water would run.
            const run = y - y0;
            const fold = cloud(
              ox + (x - run * slope * 0.55) / 7,
              oy + run / 60,
            );
            const grain = cloud(ox + x / 2.6, oy + y / 2.6);
            const tex = 1 + (fold - 0.5) * 1.7 * rough + (grain - 0.5) * 0.35;
            const lip = smooth(
              -edge,
              edge * 0.4,
              y - y0 + (grain - 0.5) * edge,
            );
            add(
              j * FW + i,
              o.ink * env * down * lip * (tex > 0.12 ? tex : 0.12),
            );
          }
        }
      });
    },
    paint(x0, y0, x1, y1, f) {
      bands(x0, x1, (a, b) => {
        const [r0, r1] = rows(y0, y1);
        for (let j = r0; j < r1; j++) {
          const y = PAPER.y + j * U;
          for (let i = a; i < b; i++) add(j * FW + i, f(PAPER.x + i * U, y));
        }
      });
    },
    along(crest, depth, f) {
      let slope = 0;
      bands(PAPER.x, PAPER.x + PAPER.w, (a, b) => {
        let y0 = crest(PAPER.x + a * U);
        for (let i = a; i < b; i++) {
          const x = PAPER.x + i * U;
          const y1 = crest(x + U);
          slope = slope * 0.9 + ((y1 - y0) / U) * 0.1;
          const [r0, r1] =
            depth > 0 ? rows(y0, y0 + depth) : rows(y0 + depth, y0);
          for (let j = r0; j < r1; j++) {
            const y = PAPER.y + j * U;
            add(j * FW + i, f(x, y, Math.abs(y - y0), slope));
          }
          y0 = y1;
        }
      });
    },
    mist(cx, cy, rx, ry, amount, seed) {
      bands(cx - rx, cx + rx, (a, b) => {
        const r0 = Math.max(0, Math.floor((cy - ry - PAPER.y) / U));
        const r1 = Math.min(FH, Math.ceil((cy + ry - PAPER.y) / U));
        for (let j = r0; j < r1; j++) {
          const y = PAPER.y + j * U;
          const vy = (y - cy) / ry;
          for (let i = a; i < b; i++) {
            const k = j * FW + i;
            if (d[k] === 0) continue;
            const x = PAPER.x + i * U;
            const vx = (x - cx) / rx;
            const q = 1 - vx * vx - vy * vy;
            if (q <= 0) continue;
            const n = cloud(x / 11 + seed * 17.3, y / 4 + seed * 7.9);
            d[k]! *=
              1 - amount * clamp01(q * 1.5) * smooth(0.12, 0.6, n + q * 0.35);
          }
        }
      });
    },
    then(f) {
      queue.push(f);
    },
    work(ms) {
      const until = performance.now() + ms;
      while (next < queue.length && performance.now() < until) queue[next++]!();
      if (next < queue.length) return true;
      queue = [];
      next = 0;
      return false;
    },
    reset() {
      queue = [];
      next = 0;
      d.fill(0);
      bx0 = FW;
      by0 = FH;
      bx1 = by1 = 0;
    },
    commit(r, color) {
      queue.push(() => {
        const w = bx1 - bx0;
        const h = by1 - by0;
        if (w > 0 && h > 0 && r.bakeImage) {
          canvas ??= document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          const img = ctx.createImageData(w, h);
          const px = img.data;
          // Ordered jitter hides the 8-bit steps of a very pale, very wide gradient.
          for (let j = 0, k = 3; j < h; j++) {
            let q = (j + by0) * FW + bx0;
            for (let i = 0; i < w; i++, k += 4, q++) {
              const v = d[q]!;
              if (v > 0.0008)
                px[k] = v * 255 + ((i * 7 + j * 13) % 16) / 16 - 0.5;
            }
          }
          ctx.putImageData(img, 0, 0);
          r.bakeImage(
            canvas,
            PAPER.x + bx0 * U,
            PAPER.y + by0 * U,
            w * U,
            h * U,
            color,
          );
        }
        for (let j = by0; j < by1; j++) d.fill(0, j * FW + bx0, j * FW + bx1);
        bx0 = FW;
        by0 = FH;
        bx1 = by1 = 0;
      });
    },
  };
}
