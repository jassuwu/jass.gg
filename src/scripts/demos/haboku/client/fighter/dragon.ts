/**
 * The ink dragon. The sim knows a head that turns; the body is the road the head has travelled,
 * resampled by length, with a slow serpentine laid over it. About thirty strokes.
 */
import { PAPER_COLOR, SUMI, VERMILION } from "../../shared/identity.ts";
import { hash } from "../../shared/rng.ts";
import type { InkRenderer } from "../gfx/api.ts";
import { dip, lay, soak, to, type Ink } from "./brush.ts";
import { approach, lerp, sat, smooth, turn, wob } from "./math.ts";

const STEP = 7;
const NODES = 124;
/** Body length in world units. */
const LENGTH = 760;
const RIBS = 34;

export interface Dragon {
  id: number;
  accent: number;
  /** Ring of head positions, STEP apart. */
  px: Float32Array;
  py: Float32Array;
  head: number;
  count: number;
  x: number;
  y: number;
  a: number;
  /** Visible length so far: it pours out of the scroll. */
  len: number;
  /** Seconds since the sim let go of it. -1 while alive. */
  gone: number;
  jaw: number;
  /** -1 = fins on the left of the heading, +1 = on the right. Belly down, whichever way it flies. */
  roll: number;
  t: number;
  seen: boolean;
  soaked: boolean;
}

export function newDragon(
  id: number,
  x: number,
  y: number,
  a: number,
  accent: number,
): Dragon {
  const d: Dragon = {
    id,
    accent,
    px: new Float32Array(NODES),
    py: new Float32Array(NODES),
    head: 0,
    count: 1,
    x,
    y,
    a,
    len: 0,
    gone: -1,
    jaw: 1,
    roll: Math.cos(a) >= 0 ? -1 : 1,
    t: 0,
    seen: true,
    soaked: false,
  };
  d.px[0] = x;
  d.py[0] = y;
  return d;
}

export function moveDragon(
  d: Dragon,
  x: number,
  y: number,
  a: number,
  dt: number,
): void {
  d.t += dt;
  d.a += turn(d.a, a) * approach(14, dt);
  const c = Math.cos(d.a);
  const want = c > 0.2 ? -1 : c < -0.2 ? 1 : Math.sign(d.roll) || 1;
  d.roll += (want - d.roll) * approach(9, dt);
  let lx = d.px[d.head]!;
  let ly = d.py[d.head]!;
  let left = Math.hypot(x - lx, y - ly);
  if (left > 500) {
    d.count = 1;
    d.px[d.head] = x;
    d.py[d.head] = y;
    d.len = 0;
  } else {
    while (left >= STEP) {
      const k = STEP / left;
      lx += (x - lx) * k;
      ly += (y - ly) * k;
      d.head = (d.head + 1) % NODES;
      d.count = Math.min(NODES, d.count + 1);
      d.px[d.head] = lx;
      d.py[d.head] = ly;
      left = Math.hypot(x - lx, y - ly);
    }
  }
  d.x = x;
  d.y = y;
  d.len = Math.min(LENGTH, (d.count - 1) * STEP + left);
}

/** Point on the road `s` units behind the head. */
const at = { x: 0, y: 0 };
function road(d: Dragon, s: number): void {
  const lead = Math.hypot(d.x - d.px[d.head]!, d.y - d.py[d.head]!);
  if (s <= lead) {
    const k = lead > 0 ? s / lead : 0;
    at.x = lerp(d.x, d.px[d.head]!, k);
    at.y = lerp(d.y, d.py[d.head]!, k);
    return;
  }
  const f = (s - lead) / STEP;
  const i = Math.min(d.count - 1, Math.floor(f));
  const j = Math.min(d.count - 1, i + 1);
  const a = (d.head - i + NODES * 2) % NODES;
  const b = (d.head - j + NODES * 2) % NODES;
  at.x = lerp(d.px[a]!, d.px[b]!, f - i);
  at.y = lerp(d.py[a]!, d.py[b]!, f - i);
}

const bx = new Float32Array(RIBS + 1);
const by = new Float32Array(RIBS + 1);
const nx = new Float32Array(RIBS + 1);
const ny = new Float32Array(RIBS + 1);
const bw = new Float32Array(RIBS + 1);
const ink: Ink = { color: SUMI, seed: 0 };

function use(
  color: number,
  seed: number,
  fray: number,
  opaque = false,
  alpha = 1,
  boil = 0.35,
  tail?: number,
): Ink {
  ink.color = color;
  ink.seed = seed;
  ink.fray = fray;
  ink.frayTail = tail;
  ink.opaque = opaque;
  ink.alpha = alpha;
  ink.boil = boil;
  ink.layer = "front";
  return ink;
}

/** Spine, normals and girth for this instant. */
function pose(d: Dragon): void {
  const t = d.t;
  const step = d.len / RIBS;
  for (let i = 0; i <= RIBS; i++) {
    road(d, i * step);
    bx[i] = at.x;
    by[i] = at.y;
  }
  for (let i = 0; i <= RIBS; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(RIBS, i + 1);
    const dx = bx[a]! - bx[b]!;
    const dy = by[a]! - by[b]!;
    const l = Math.hypot(dx, dy) || 1;
    nx[i] = -dy / l;
    ny[i] = dx / l;
  }
  for (let i = 0; i <= RIBS; i++) {
    const u = i / RIBS;
    // Serpentine: still at the neck so the head goes where the sim says, wide in the tail.
    const w =
      Math.sin(u * 12 - t * 9.5) * 19 * smooth(0.02, 0.5, u) * sat(d.len / 300);
    bx[i] = bx[i]! + nx[i]! * w;
    by[i] = by[i]! + ny[i]! * w;
    bw[i] =
      (27 * smooth(-0.12, 0.2, u) * (1 - smooth(0.42, 1.04, u)) + 2.4) *
      sat(d.len / 160 + 0.3);
  }
  for (let i = 0; i <= RIBS; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(RIBS, i + 1);
    const dx = bx[a]! - bx[b]!;
    const dy = by[a]! - by[b]!;
    const l = Math.hypot(dx, dy) || 1;
    nx[i] = -dy / l;
    ny[i] = dx / l;
  }
}

function trunk(dry: number): void {
  dip();
  for (let i = RIBS; i >= 0; i--) {
    const u = i / RIBS;
    // Ink runs out toward the tail, with one dry patch where the wrist turned.
    const patch = 0.42 * Math.exp(-Math.pow((u - 0.55) * 7, 2));
    to(
      bx[i]!,
      by[i]!,
      bw[i]!,
      (lerp(1, 0.34, smooth(0.25, 1, u)) - patch) * dry,
    );
  }
}

export function drawDragon(r: InkRenderer, d: Dragon): void {
  if (d.len < 12) return;
  pose(d);
  const out = d.gone < 0 ? 0 : sat(d.gone / 0.7);
  const dry = 1 - out * 0.85;
  const alpha = 1 - out * out;
  const q = 4000 + (d.id % 50) * 80;
  // `up` is the side of the spine that wears the fins; it rolls over rather than flips.
  const up = d.roll;

  legs(r, d, up, q + 60, alpha, dry, true);
  trunk(dry);
  lay(r, use(SUMI, q, 0.9, false, alpha, 0.35, 0.2), 3);

  // Bare-paper belly line, then scales: small crescents down the flank.
  dip();
  for (let i = 2; i <= RIBS - 5; i++) {
    const o = -up * bw[i]! * 0.56;
    to(bx[i]! + nx[i]! * o, by[i]! + ny[i]! * o, bw[i]! * 0.17, 0.75);
  }
  lay(r, use(PAPER_COLOR, q + 1, 0.8, true, alpha * 0.9, 0.3), 2);
  for (let k = 0; k < 9; k++) {
    const i = 3 + k * 2;
    if (i >= RIBS - 6) break;
    const w = bw[i]!;
    const tx = -ny[i]!;
    const ty = nx[i]!;
    // Tangent toward the tail.
    const sgn =
      (bx[i + 1]! - bx[i]!) * tx + (by[i + 1]! - by[i]!) * ty > 0 ? 1 : -1;
    dip();
    to(bx[i]! + nx[i]! * w * 0.62, by[i]! + ny[i]! * w * 0.62, 0.7, 0.8);
    to(bx[i]! + tx * sgn * w * 0.55, by[i]! + ty * sgn * w * 0.55, 1.9, 0.9);
    to(bx[i]! - nx[i]! * w * 0.5, by[i]! - ny[i]! * w * 0.5, 0.6, 0.7);
    lay(r, use(PAPER_COLOR, q + 2 + k, 0.4, true, alpha * 0.8, 0.3), 4);
  }

  // Fins: flicked off the back, leaning with the wind.
  for (let k = 0; k < 11; k++) {
    const i = 2 + k * 2;
    if (i > RIBS - 3) break;
    const w = bw[i]!;
    const h = (w * 0.95 + 5) * (0.8 + 0.35 * hash(k, d.id));
    const j = Math.min(RIBS, i + 2);
    const bxk = bx[i]! + nx[i]! * up * w * 0.75;
    const byk = by[i]! + ny[i]! * up * w * 0.75;
    dip();
    to(bxk, byk, 3.6, 0.95 * dry);
    to(
      lerp(bx[i]!, bx[j]!, 0.35) + nx[i]! * up * (w + h * 0.55),
      lerp(by[i]!, by[j]!, 0.35) + ny[i]! * up * (w + h * 0.55),
      2.6,
      0.7 * dry,
    );
    to(
      bx[j]! + nx[j]! * up * (w + h),
      by[j]! + ny[j]! * up * (w + h),
      0.4,
      0.4 * dry,
    );
    lay(r, use(SUMI, q + 14 + k, 0.5, false, alpha, 0.4, 0.9), 4);
  }
  // Tail tuft.
  for (let k = -1; k <= 1; k++) {
    const i = RIBS;
    const tx = bx[i]! - bx[i - 1]!;
    const ty = by[i]! - by[i - 1]!;
    const l = Math.hypot(tx, ty) || 1;
    const s = 48 * sat(d.len / 300);
    dip();
    to(bx[i]!, by[i]!, 2.6, 0.7 * dry);
    to(
      bx[i]! + (tx / l) * s * 0.5 + nx[i]! * k * 9,
      by[i]! + (ty / l) * s * 0.5 + ny[i]! * k * 9,
      4.4,
      0.5 * dry,
    );
    to(
      bx[i]! + (tx / l) * s + nx[i]! * k * 20,
      by[i]! + (ty / l) * s + ny[i]! * k * 20,
      0.4,
      0.2,
    );
    lay(r, use(SUMI, q + 26 + k, 0.4, false, alpha, 0.5, 1), 4);
  }

  legs(r, d, up, q + 64, alpha, dry, false);
  head(r, d, up, q + 30, alpha, dry);
}

/** Two pairs of clawed legs, trailing and paddling. */
function legs(
  r: InkRenderer,
  d: Dragon,
  up: number,
  q: number,
  alpha: number,
  dry: number,
  far: boolean,
): void {
  if (d.len < 260) return;
  for (let k = 0; k < 2; k++) {
    const i = (k ? 17 : 7) + (far ? 1 : 0);
    const w = bw[i]!;
    const tx = bx[i + 1]! - bx[i]!;
    const ty = by[i + 1]! - by[i]!;
    const l = Math.hypot(tx, ty) || 1;
    const ux = tx / l;
    const uy = ty / l;
    const dx = -nx[i]! * up;
    const dy = -ny[i]! * up;
    const p = Math.sin(d.t * 8 + k * 2.2 + (far ? 1.4 : 0));
    const ax = bx[i]! + dx * w * 0.6;
    const ay = by[i]! + dy * w * 0.6;
    const kx = ax + dx * 25 + ux * (22 + p * 11);
    const ky = ay + dy * 25 + uy * (22 + p * 11);
    const fx = kx + dx * 18 - ux * (21 - p * 12);
    const fy = ky + dy * 18 - uy * (21 - p * 12);
    dip();
    to(ax, ay, 9, 0.95 * dry);
    to(kx, ky, 6, 0.85 * dry);
    to(fx, fy, 4.4, 0.8 * dry);
    lay(r, use(SUMI, q + k, 0.2, false, alpha * (far ? 0.75 : 1)), 5);
    if (far) continue;
    // Claws, one stroke each side of the foot.
    for (let m = -1; m <= 1; m += 2) {
      dip();
      to(fx, fy, 3.6, 0.9 * dry);
      to(fx - ux * 11 + dx * 7 * m, fy - uy * 11 + dy * 7 * m, 2.7, 0.9 * dry);
      to(
        fx - ux * 20 + dx * (7 * m + 7),
        fy - uy * 20 + dy * (7 * m + 7),
        0.3,
        0.8 * dry,
      );
      lay(r, use(SUMI, q + 10 + k * 2 + m, 0.1, false, alpha), 4);
    }
  }
}

function head(
  r: InkRenderer,
  d: Dragon,
  up: number,
  q: number,
  alpha: number,
  dry: number,
): void {
  const c = Math.cos(d.a);
  const s = Math.sin(d.a);
  const S = (0.25 + 0.75 * sat(d.len / 150)) * 1.55;
  const t = d.t;
  // Local frame: x along the heading, y toward the horns.
  const X = (x: number, y: number) => d.x + (c * x - s * up * y) * S;
  const Y = (x: number, y: number) => d.y + (s * x + c * up * y) * S;
  const p = (x: number, y: number, w: number, l: number) =>
    to(X(x, y), Y(x, y), w * S, l * dry);
  const jaw = d.jaw * (8 + Math.sin(t * 13) * 2.5);

  // Mane: loaded flicks streaming back off the skull.
  for (let k = 0; k < 6; k++) {
    const y0 = lerp(14, -10, k / 5);
    const sway = wob(t * 5, k) * 8;
    dip();
    p(-4, y0 * 0.7, 5, 0.95);
    p(-24, y0 * 1.5 + sway * 0.4, 5.2, 0.7);
    p(-52 - hash(k, 3) * 16, y0 * 2.1 + sway, 0.5, 0.25);
    const o = use(
      k === 2 ? d.accent : SUMI,
      q + k,
      0.3,
      k === 2,
      alpha,
      0.5,
      1,
    );
    lay(r, o, 5);
  }
  // Breath: ink rolling out between the teeth, curling away and thinning into the air.
  for (let k = 0; k < 4; k++) {
    const u = (t * 1.9 + k * 0.25) % 1;
    const side = k & 1 ? 1 : -1;
    const n = Math.floor(t * 1.9 + k * 0.25);
    const L = (30 + 62 * u) * (0.8 + 0.4 * hash(n, k));
    const curl = side * (10 + 34 * u) * (0.6 + 0.6 * hash(n, k + 9));
    dip();
    p(26, -6, 1.6, 0.9);
    p(34 + L * 0.45, -7 + curl * 0.15, lerp(3, 6, u), lerp(0.8, 0.45, u));
    p(36 + L * 0.95, -7 + curl * 0.6, lerp(4, 10, u), lerp(0.7, 0.3, u));
    p(30 + L * 0.98, -7 + curl * 1.35, lerp(3, 8, u), lerp(0.6, 0.22, u));
    p(16 + L * 0.72, -7 + curl * 1.7, 0.6, 0.15);
    lay(
      r,
      use(
        SUMI,
        q + 40 + k,
        0.7,
        false,
        alpha * smooth(0, 0.15, u) * (1 - u * u) * 0.8,
        0.6,
        1,
      ),
      4,
    );
  }
  // Lower jaw, then the skull and snout over it.
  dip();
  p(-2, -8, 6, 0.95);
  p(14, -11 - jaw * 0.6, 4.8, 0.95);
  p(33, -8 - jaw, 3.4, 0.9);
  p(41, -3 - jaw, 0.8, 0.8);
  lay(r, use(SUMI, q + 7, 0.1, false, alpha), 5);
  dip();
  p(-12, 1, 12, 1);
  p(4, 4, 13.5, 1);
  p(20, 3.5, 9.4, 1);
  p(36, 3.6, 7.2, 1);
  p(46, 5.5, 5.4, 0.95);
  lay(r, use(SUMI, q + 8, 0.1, false, alpha), 5);
  // Teeth: slivers of paper. Tongue: deadly.
  for (let k = 0; k < 3; k++) {
    dip();
    p(26 + k * 8, -2.6, 1.5, 1);
    p(25 + k * 8, -9, 0.3, 1);
    lay(r, use(PAPER_COLOR, q + 9 + k, 0, true, alpha, 0.2), 3);
  }
  dip();
  p(12, -7 - jaw * 0.3, 1.8, 1);
  p(30, -5 - jaw * 0.55, 2.4, 1);
  p(48, -10 - jaw * 0.5 + Math.sin(t * 17) * 4, 0.4, 0.9);
  lay(r, use(VERMILION, q + 13, 0.2, true, alpha), 5);
  // Eye.
  dip();
  p(11, 9.5, 1.2, 1);
  p(17, 8.4, 3.4, 1);
  p(24, 6.4, 0.6, 1);
  lay(r, use(PAPER_COLOR, q + 14, 0, true, alpha, 0.15), 4);
  dip();
  p(17.4, 8.6, 1.7, 1);
  p(18.6, 8.2, 1.7, 1);
  lay(r, use(d.accent, q + 15, 0, true, alpha, 0.1), 2);
  dip();
  p(7, 14.5, 2.4, 1);
  p(18, 14, 3, 1);
  p(29, 9.5, 0.6, 0.9);
  lay(r, use(SUMI, q + 16, 0.2, false, alpha), 4);
  // Horns, antlered.
  for (let k = 0; k < 2; k++) {
    const o = k * 9;
    dip();
    p(-3 - o, 12, 3.6, 1);
    p(-17 - o, 26 + k * 3, 3, 0.95);
    p(-37 - o, 33 + k * 5, 0.5, 0.75);
    lay(r, use(SUMI, q + 17 + k, 0.1, false, alpha), 5);
    dip();
    p(-16 - o, 25 + k * 3, 2, 1);
    p(-19 - o, 38 + k * 3, 0.4, 0.8);
    lay(r, use(SUMI, q + 19 + k, 0.1, false, alpha), 3);
  }
  // Nostril curl, and the whiskers: the two longest, calmest lines on the sheet.
  dip();
  p(45, 8, 2.6, 1);
  p(51, 13, 2, 1);
  p(46, 16, 0.5, 0.8);
  lay(r, use(SUMI, q + 21, 0, false, alpha), 5);
  for (let k = -1; k <= 1; k += 2) {
    dip();
    for (let i = 0; i <= 9; i++) {
      const u = i / 9;
      const w = Math.sin(u * 5.2 - t * 6.5 + k) * 20 * u;
      p(
        43 - u * 104 + 22 * Math.sin(u * Math.PI),
        4 + k * (6 + 34 * Math.sin(u * 2.1)) + w,
        lerp(1.9, 0.4, u),
        lerp(1, 0.6, u),
      );
    }
    lay(r, use(SUMI, q + 23 + k, 0, false, alpha, 0.2, 0.4), 4);
  }
}

/** It dies the way ink does: what is left of the body soaks into the sheet. */
export function soakDragon(r: InkRenderer, d: Dragon): void {
  if (d.soaked || d.len < 80) return;
  d.soaked = true;
  pose(d);
  trunk(0.55);
  soak(r, use(SUMI, 4000 + (d.id % 50) * 80, 0.95, false, 0.5, 0, 0.8), 0.3, 3);
}
