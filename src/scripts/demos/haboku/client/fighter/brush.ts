/** Builds brush strokes out of a handful of control points, without allocating per frame. */
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";

const MAX_CTL = 96;
const MAX_PTS = 400;
const ctl = new Float32Array(MAX_CTL * 4);
const out = new Float32Array(MAX_PTS * 4);
let n = 0;

const S: Required<
  Pick<
    BrushStroke,
    "pts" | "n" | "color" | "alpha" | "seed" | "boil" | "fray" | "opaque"
  >
> &
  BrushStroke = {
  pts: out,
  n: 0,
  color: 0,
  alpha: 1,
  seed: 0,
  boil: 0.35,
  fray: 0.3,
  opaque: false,
  layer: "mid",
};

export interface Ink {
  color: number;
  seed: number;
  alpha?: number;
  boil?: number;
  fray?: number;
  frayTail?: number;
  opaque?: boolean;
  layer?: BrushStroke["layer"];
}

/** Start a new stroke. */
export function dip(): void {
  n = 0;
}
/** Add a control point: position, half-width, ink load. */
export function to(x: number, y: number, w: number, load: number): void {
  if (n >= MAX_CTL) return;
  const i = n * 4;
  ctl[i] = x;
  ctl[i + 1] = y;
  ctl[i + 2] = w > 0.15 ? w : 0.15;
  ctl[i + 3] = load < 0 ? 0 : load > 1 ? 1 : load;
  n++;
}

function fill(o: Ink, count: number): void {
  S.n = count;
  S.color = o.color;
  S.seed = o.seed;
  S.alpha = o.alpha ?? 1;
  S.boil = o.boil ?? 0.35;
  S.fray = o.fray ?? 0.3;
  S.frayTail = o.frayTail;
  S.opaque = o.opaque ?? false;
  S.layer = o.layer ?? "mid";
}

/** Lay the stroke down as a smooth curve through the control points, `sub` samples per span. */
export function lay(r: InkRenderer, o: Ink, sub = 5): void {
  const m = curve(sub);
  if (m < 2 || (o.alpha ?? 1) <= 0.01) return;
  fill(o, m);
  r.draw(S);
}
/** Same, but soaked into the paper for good. */
export function soak(r: InkRenderer, o: Ink, wet: number, sub = 5): void {
  const m = curve(sub);
  if (m < 2) return;
  fill(o, m);
  r.bake(S, wet);
}

/** Catmull-Rom through the control points into `out`. */
function curve(sub: number): number {
  if (n < 2) return 0;
  if ((n - 1) * sub + 1 > MAX_PTS)
    sub = Math.max(1, Math.floor((MAX_PTS - 1) / (n - 1)));
  let m = 0;
  for (let i = 0; i < n - 1; i++) {
    const b = i * 4;
    const c = b + 4;
    const a = i > 0 ? b - 4 : b;
    const d = i < n - 2 ? c + 4 : c;
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      const q0 = -0.5 * t3 + t2 - 0.5 * t;
      const q1 = 1.5 * t3 - 2.5 * t2 + 1;
      const q2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
      const q3 = 0.5 * t3 - 0.5 * t2;
      const j = m * 4;
      out[j] = ctl[a]! * q0 + ctl[b]! * q1 + ctl[c]! * q2 + ctl[d]! * q3;
      out[j + 1] =
        ctl[a + 1]! * q0 +
        ctl[b + 1]! * q1 +
        ctl[c + 1]! * q2 +
        ctl[d + 1]! * q3;
      const w =
        ctl[a + 2]! * q0 +
        ctl[b + 2]! * q1 +
        ctl[c + 2]! * q2 +
        ctl[d + 2]! * q3;
      out[j + 2] = w > 0.15 ? w : 0.15;
      const l = ctl[b + 3]! + (ctl[c + 3]! - ctl[b + 3]!) * t;
      out[j + 3] = l;
      m++;
    }
  }
  const e = (n - 1) * 4;
  const j = m * 4;
  out[j] = ctl[e]!;
  out[j + 1] = ctl[e + 1]!;
  out[j + 2] = ctl[e + 2]!;
  out[j + 3] = ctl[e + 3]!;
  return m + 1;
}

/** One straight flick from a to b, pressure profile wa -> wm -> wb. */
export function flick(
  r: InkRenderer,
  o: Ink,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  wa: number,
  wm: number,
  wb: number,
  la: number,
  lb: number,
  bow = 0,
): void {
  const mx = (ax + bx) / 2 - (by - ay) * bow;
  const my = (ay + by) / 2 + (bx - ax) * bow;
  n = 0;
  to(ax, ay, wa, la);
  to(mx, my, wm, (la + lb) / 2);
  to(bx, by, wb, lb);
  lay(r, o, 5);
}
