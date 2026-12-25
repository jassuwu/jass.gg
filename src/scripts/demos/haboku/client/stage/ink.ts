/** Small shared tools for everything the stage paints. */
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";
import { hash } from "../../shared/rng.ts";

export const TAU = Math.PI * 2;
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Smooth value noise in -1..1. */
export function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(i, seed), hash(i + 1, seed), u) * 2 - 1;
}
/** Three octaves of it. */
export const fbm1 = (x: number, seed: number): number =>
  (noise1(x, seed) +
    noise1(x * 2.1, seed + 7) * 0.5 +
    noise1(x * 4.3, seed + 13) * 0.25) /
  1.75;

/** Scratch points for strokes rebuilt every frame. draw() copies, so one buffer serves everybody. */
const scratch = new Float32Array(4 * 512);
let scratchN = 0;
const cel: BrushStroke & { n: number } = {
  pts: scratch,
  n: 0,
  color: 0,
  seed: 0,
};

export const pen = {
  start(): void {
    scratchN = 0;
  },
  to(x: number, y: number, w: number, load: number): void {
    if (scratchN >= 512) return;
    const k = scratchN++ * 4;
    scratch[k] = x;
    scratch[k + 1] = y;
    scratch[k + 2] = w;
    scratch[k + 3] = load;
  },
  /** Send the points collected so far to the renderer as one cel stroke. */
  draw(
    r: InkRenderer,
    color: number,
    seed: number,
    alpha: number,
    layer: BrushStroke["layer"],
    boil: number,
    fray: number,
    opaque = false,
    frayTail = fray,
    s0 = 0,
  ): void {
    if (scratchN < 2 || alpha <= 0.004) return;
    cel.n = scratchN;
    cel.color = color;
    cel.seed = seed;
    cel.alpha = alpha;
    cel.layer = layer;
    cel.boil = boil;
    cel.fray = fray;
    cel.frayTail = frayTail;
    cel.opaque = opaque;
    cel.s0 = s0;
    r.draw(cel);
  },
  /** The same stroke, soaked into the paper for good. */
  bake(
    r: InkRenderer,
    color: number,
    seed: number,
    alpha: number,
    fray: number,
  ): void {
    if (scratchN > 1)
      r.bake(
        { pts: scratch, n: scratchN, color, seed, alpha, fray, boil: 0 },
        0.3,
      );
  },
};

/** Catmull-Rom through p0..p3 at t in the p1-p2 span. */
export function catmull(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const t2 = t * t;
  return (
    0.5 *
    (2 * p1 +
      (p2 - p0) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (3 * p1 - p0 - 3 * p2 + p3) * t2 * t)
  );
}

/** Where to put points along a segment so that it stays dead straight between hard corners: the renderer
 *  smooths through every point, and two close together at each end leave it nothing to round. */
export const STRAIGHT = [0.02, 0.09, 0.91, 0.98] as const;
