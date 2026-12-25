/** Paints a set of joints as six brush strokes. */
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import { Cut, J } from "./doll.ts";
import { DRY, girth, inkAt, type Look } from "./look.ts";
import { clamp, lerp } from "./math.ts";

const ink: Ink = { color: 0, seed: 0 };
type Layer = BrushStroke["layer"];

function dipIn(l: Look, seed: number, layer: Layer, boil: number): Ink {
  ink.color = l.body;
  ink.seed = l.seed + seed;
  ink.alpha = l.alpha;
  ink.fray = l.fray;
  ink.frayTail = undefined;
  ink.boil = boil;
  ink.opaque = false;
  ink.layer = layer;
  return ink;
}

export interface Feet {
  /** 1 = sole flat on the ground, 0 = follows the shin. */
  a: number;
  b: number;
}

function limb(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  root: number,
  mid: number,
  end: number,
  seed: number,
  layer: Layer,
  w0: number,
  w1: number,
  w2: number,
  cut: boolean,
  boil: number,
): void {
  const mx = j[mid * 2]!;
  const my = j[mid * 2 + 1]!;
  dip();
  if (!cut)
    to(
      j[root * 2]!,
      j[root * 2 + 1]!,
      w0 * girth(l, DRY.chest),
      inkAt(l, DRY.chest),
    );
  to(
    mx,
    my,
    w1 * girth(l, DRY.elbow),
    inkAt(l, DRY.elbow) * (cut ? 0.8 : 0.94),
  );
  to(
    j[end * 2]!,
    j[end * 2 + 1]!,
    w2 * girth(l, DRY.hand),
    inkAt(l, DRY.hand) * 0.8,
  );
  lay(r, dipIn(l, seed, layer, boil), 7);
}

function leg(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  B: boolean,
  face: number,
  flat: number,
  cut: boolean,
  layer: Layer,
  boil: number,
): void {
  const hip = J.Hip * 2;
  const knee = (B ? J.KneeB : J.KneeA) * 2;
  const foot = (B ? J.FootB : J.FootA) * 2;
  const kx = j[knee]!;
  const ky = j[knee + 1]!;
  const fx = j[foot]!;
  const fy = j[foot + 1]!;
  // Toe: along the ground when planted, square to the shin when not.
  const dx = fx - kx;
  const dy = fy - ky;
  const d = Math.hypot(dx, dy) || 1;
  const s = face >= 0 ? 1 : -1;
  const m = clamp(Math.abs(face), 0.35, 1);
  let tx = lerp((dy / d) * s * 0.85 + (dx / d) * 0.5, s, flat);
  let ty = lerp((-dx / d) * s * 0.85 + (dy / d) * 0.5, 0.06, flat);
  const tl = (Math.hypot(tx, ty) || 1) / (8.5 * m);
  tx /= tl;
  ty /= tl;
  dip();
  if (!cut) {
    const lx = j[J.Loin * 2]!;
    const ly = j[J.Loin * 2 + 1]!;
    // Start inside the trunk so the thigh flows out of it.
    to(
      lerp(j[hip]!, lx, 0.35),
      lerp(j[hip + 1]!, ly, 0.35),
      4.6 * girth(l, DRY.hip),
      inkAt(l, DRY.hip),
    );
    to(j[hip]!, j[hip + 1]!, 5.5 * girth(l, DRY.hip), inkAt(l, DRY.hip));
    to(
      lerp(j[hip]!, kx, 0.5),
      lerp(j[hip + 1]!, ky, 0.5),
      5.3 * girth(l, DRY.thigh),
      inkAt(l, DRY.thigh),
    );
  }
  to(kx, ky, 4.5 * girth(l, DRY.knee), inkAt(l, DRY.knee) * 0.95);
  to(
    lerp(kx, fx, 0.55),
    lerp(ky, fy, 0.55),
    3.8 * girth(l, DRY.shin),
    inkAt(l, DRY.shin) * 0.9,
  );
  to(
    fx - tx * 0.1,
    fy - ty * 0.1,
    3.6 * girth(l, DRY.ankle),
    inkAt(l, DRY.ankle) * 0.95,
  );
  to(fx + tx, fy + ty, 2.5 * girth(l, DRY.toe), inkAt(l, DRY.toe) * 0.8);
  lay(r, dipIn(l, B ? 5 : 4, layer, boil), 5);
}

/** Everything behind the scarf: far limbs and trunk. */
export function drawBack(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  face: number,
  feet: Feet,
  cut: number,
  layer: Layer = "mid",
  boil = 0.3,
): void {
  const k = l.fat;
  leg(r, j, l, true, face, feet.b, (cut & Cut.LegB) !== 0, layer, boil);
  limb(
    r,
    j,
    l,
    J.Neck,
    J.ElbowB,
    J.HandB,
    3,
    layer,
    4.3,
    3.8,
    3.4,
    (cut & Cut.ArmB) !== 0,
    boil,
  );

  const nx = j[J.Neck * 2]!;
  const ny = j[J.Neck * 2 + 1]!;
  const hx = j[J.Hip * 2]!;
  const hy = j[J.Hip * 2 + 1]!;
  if (cut & Cut.Waist) {
    dip();
    to(nx, ny, 6 * k, l.load);
    to(j[J.Waist * 2]!, j[J.Waist * 2 + 1]!, 5.6 * k, l.load * 0.7);
    ink.frayTail = 1;
    lay(r, dipIn(l, 1, layer, boil), 7);
    dip();
    to(hx, hy, 6 * k, l.load);
    to(j[J.Loin * 2]!, j[J.Loin * 2 + 1]!, 5.4 * k, l.load * 0.7);
    lay(r, dipIn(l, 2, layer, boil), 7);
  } else {
    dip();
    to(nx, ny - 1, 5.2 * k, inkAt(l, DRY.chest));
    to(
      lerp(nx, j[J.Waist * 2]!, 0.5),
      lerp(ny, j[J.Waist * 2 + 1]!, 0.5),
      6.9 * k,
      inkAt(l, (DRY.chest + DRY.waist) / 2),
    );
    to(
      j[J.Waist * 2]!,
      j[J.Waist * 2 + 1]!,
      6.6 * girth(l, DRY.waist),
      inkAt(l, DRY.waist),
    );
    to(hx, hy, 5.9 * girth(l, DRY.hip), inkAt(l, DRY.hip));
    lay(r, dipIn(l, 1, layer, boil), 6);
  }
}

export function drawFrontLeg(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  face: number,
  feet: Feet,
  cut: number,
  layer: Layer = "mid",
  boil = 0.3,
): void {
  leg(r, j, l, false, face, feet.a, (cut & Cut.LegA) !== 0, layer, boil);
}

/** Head: one pressed dab, slightly longer than wide, tilted with the neck. `aim` turns the eye slit. */
export function drawHead(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  aim: number,
  eye: number,
  layer: Layer = "mid",
  boil = 0.3,
): void {
  const x = j[J.Head * 2]!;
  const y = j[J.Head * 2 + 1]!;
  const dx = x - j[J.Neck * 2]!;
  const dy = y - j[J.Neck * 2 + 1]!;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const R = 10.6 * lerp(0.93, 1, l.fat);
  // The face is the last thing to run dry, or there would be nobody left to look at.
  const load = Math.max(0.86, l.load);
  dip();
  to(x - ux * 3.4, y - uy * 3.4, R * 0.9, load);
  to(x, y, R, load);
  to(x + ux * 2.6, y + uy * 2.6, R * 0.94, load);
  const o = dipIn(l, 7, layer, boil);
  o.fray = l.fray * 0.5;
  lay(r, o, 4);
  if (eye <= 0.02) return;
  // A sliver of bare paper: where they are looking.
  const cx = x + Math.cos(aim) * 4.6;
  const cy = y + Math.sin(aim) * 4.2 - 0.5;
  const s = Math.cos(aim) >= 0 ? 1 : -1;
  const tilt = Math.sin(aim) * 0.35;
  dip();
  to(cx - s * 3.6, cy - s * tilt * 3.6 - 0.6, 1.0 * eye, 1);
  to(cx + s * 0.6, cy, 1.7 * eye, 1);
  to(cx + s * 4.2, cy + s * tilt * 4.2 + 0.2, 0.7 * eye, 1);
  o.color = 0xf0e6d2;
  o.seed = l.seed + 8;
  o.opaque = true;
  o.fray = 0;
  o.boil = 0.2;
  lay(r, o, 4);
}

export function drawFrontArm(
  r: InkRenderer,
  j: Float32Array,
  l: Look,
  cut: number,
  layer: Layer = "mid",
  boil = 0.3,
): void {
  limb(
    r,
    j,
    l,
    J.Neck,
    J.ElbowA,
    J.HandA,
    6,
    layer,
    4.5,
    4,
    3.8,
    (cut & Cut.ArmA) !== 0,
    boil,
  );
}
