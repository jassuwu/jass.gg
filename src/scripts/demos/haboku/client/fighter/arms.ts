/**
 * Weapons as brushwork. Every one is drawn from its grip at (x, y) pointing along `ang`; `side` is
 * +1 or -1 and flips what is "down" (blade edge, magazine, trigger). Ink load = ammunition left.
 */
import { PAPER_COLOR, SUMI, VERMILION } from "../../shared/identity.ts";
import { W } from "../../shared/types.ts";
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import { lerp, sat, smooth, TAU, wob } from "./math.ts";

type Layer = BrushStroke["layer"];
const ink: Ink = { color: SUMI, seed: 0 };

let ox = 0;
let oy = 0;
let c = 1;
let s = 0;
let sd = 1;
/** Local (along, down) to world. */
const at = (x: number, y: number, w: number, load: number) =>
  to(ox + c * x - s * y * sd, oy + s * x + c * y * sd, w, load);
const X = (x: number, y: number) => ox + c * x - s * y * sd;
const Y = (x: number, y: number) => oy + s * x + c * y * sd;

function use(
  color: number,
  seed: number,
  fray: number,
  layer: Layer,
  opaque = false,
  alpha = 1,
  boil = 0.3,
): Ink {
  ink.color = color;
  ink.seed = seed;
  ink.fray = fray;
  ink.frayTail = undefined;
  ink.layer = layer;
  ink.opaque = opaque;
  ink.alpha = alpha;
  ink.boil = boil;
  return ink;
}

export interface Held {
  x: number;
  y: number;
  ang: number;
  side: number;
  /** Ammunition left, 0..1. */
  ink: number;
  /** Slot pigment for wraps and tassels. */
  accent: number;
  seed: number;
  t: number;
  /** Charge or draw 0..1. */
  charge: number;
  /** Fan or scroll 0..1. */
  open: number;
  /** Where the bowstring hand is. NaN when the string is free. */
  nx: number;
  ny: number;
  arrow: boolean;
  /** Angular speed, for things that flop. */
  spin: number;
  /** Rounds left, whole. */
  count: number;
  busy: boolean;
  /** Painting: how far away the hair of the brush must be. 0 = its natural length. */
  reach: number;
  layer: Layer;
}
export const newHeld = (): Held => ({
  x: 0,
  y: 0,
  ang: 0,
  side: 1,
  ink: 1,
  accent: 0,
  seed: 0,
  t: 0,
  charge: 0,
  open: 0.3,
  nx: NaN,
  ny: NaN,
  arrow: false,
  spin: 0,
  count: 0,
  busy: false,
  reach: 0,
  layer: "mid",
});

export function drawWeapon(r: InkRenderer, weapon: number, h: Held): void {
  ox = h.x;
  oy = h.y;
  c = Math.cos(h.ang);
  s = Math.sin(h.ang);
  sd = h.side >= 0 ? 1 : -1;
  const load = h.ink <= 0 ? 0.24 : lerp(0.42, 1, h.ink);
  const fray = h.ink <= 0 ? 0.95 : lerp(0.8, 0.25, h.ink);
  const q = 300 + h.seed * 11;
  switch (weapon) {
    case W.Katana:
      return katana(r, h, load, fray, q);
    case W.Yari:
      return yari(r, h, load, fray, q);
    case W.Yumi:
      return yumi(r, h, load, fray, q);
    case W.Teppo:
      return teppo(r, h, load, fray, q);
    case W.Dokyu:
      return dokyu(r, h, load, fray, q);
    case W.Shuriken:
      return fanOfStars(r, h, load, q);
    case W.Bakudan:
      return bomb(
        r,
        X(9, 0),
        Y(9, 0),
        11.5,
        h.t,
        load,
        q,
        h.ang + Math.PI * 0.12,
        h.layer,
      );
    case W.Kaze:
      return warFan(r, h, load, fray, q);
    case W.Hi:
      return torch(r, h, load, fray, q);
    case W.Kaminari:
      return drum(r, h, load, q);
    case W.Kusari:
      return hookHead(r, X(6, 0), Y(6, 0), h.ang, load, q, h.layer);
    case W.Fude:
      return fude(r, h, load, fray, q);
    case W.Ryu:
      return scroll(r, h, load, q);
  }
}

function katana(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  // Grip, wrapped in the owner's colour.
  dip();
  at(-15, 1.6, 2.2, 1);
  at(-6, 0.4, 2.6, 1);
  at(4, 0, 2.4, 1);
  lay(r, use(SUMI, q, 0.1, L));
  // Blade: one stroke, edge down, curving up to the point.
  dip();
  at(5, 0, 3.1, load);
  at(24, 0.9, 3.4, load);
  at(46, -0.6, 3.1, load * 0.95);
  at(63, -4.4, 2.2, load * 0.85);
  at(75, -8.6, 0.4, load * 0.7);
  lay(r, use(SUMI, q + 1, fray, L), 6);
  // The polished flat catches the paper.
  if (h.ink > 0) {
    dip();
    at(9, -1.3, 0.6, 1);
    at(28, -0.5, 1.15, 1);
    at(48, -1.9, 1.0, 0.9);
    at(66, -6.2, 0.4, 0.7);
    lay(r, use(PAPER_COLOR, q + 2, 0.3, L, true), 5);
  }
  dip();
  at(4.6, -5.4, 1.5, 1);
  at(5, 0, 2.1, 1);
  at(4.6, 5.4, 1.5, 1);
  lay(r, use(SUMI, q + 3, 0, L), 3);
}

function yari(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  const flex = h.spin * -0.35;
  dip();
  at(-58, flex * 2, 1.5, load * 0.9);
  at(-20, flex * 0.3, 2.1, load);
  at(24, 0, 2.1, load);
  at(82, flex * 2, 1.7, load);
  lay(r, use(SUMI, q, fray, L), 7);
  // Leaf blade.
  dip();
  at(82, flex * 2, 1.6, 1);
  at(90, flex * 2.2, 4.4, load);
  at(100, flex * 2.5, 3.2, load);
  at(114, flex * 3, 0.3, load * 0.9);
  lay(r, use(SUMI, q + 1, fray * 0.6, L), 5);
  if (h.ink > 0) {
    dip();
    at(88, flex * 2.2 - 0.6, 0.5, 1);
    at(97, flex * 2.4 - 0.6, 1.4, 1);
    at(107, flex * 2.8 - 0.3, 0.3, 1);
    lay(r, use(PAPER_COLOR, q + 2, 0.2, L, true), 4);
  }
  // Tassel, hanging from the neck of the blade whatever the angle.
  const x = X(80, flex * 2);
  const y = Y(80, flex * 2);
  for (let i = 0; i < 2; i++) {
    const w = wob(h.t * 3, i + h.seed) * 3 - h.spin * 1.4 * c;
    dip();
    to(x, y, 2.2, 1);
    to(x + w * 0.5 + (i - 0.5) * 4, y + 7, 2.6, 0.9);
    to(x + w + (i - 0.5) * 7, y + 15, 0.8, 0.6);
    lay(r, use(h.accent, q + 4 + i, 0.8, L, true), 4);
  }
}

function yumi(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  const drawn = !Number.isNaN(h.nx);
  // Limb tips come back as the string does.
  const pull = drawn ? h.charge : 0;
  const quiver = !drawn && h.busy ? Math.sin(h.t * 110) * 2.2 : 0;
  const tx = -11 - pull * 13;
  const up = -57 + pull * 7;
  const lo = 37 - pull * 4;
  dip();
  at(tx - 3, up - 3, 0.9, load * 0.8);
  at(tx + 3, up + 7, 1.8, load);
  at(2 + pull * 2, -28, 2.6, load);
  at(4, -4, 2.9, load);
  at(2 + pull * 2, 17, 2.5, load);
  at(tx + 3, lo - 6, 1.7, load);
  at(tx - 3, lo + 3, 0.9, load * 0.8);
  lay(r, use(SUMI, q, fray, L), 5);
  dip();
  at(4.2, -6, 3.5, 1);
  at(4.2, 5, 3.5, 1);
  lay(r, use(h.accent, q + 1, 0.1, L, true), 3);
  // String.
  dip();
  const mx = drawn ? h.nx : X(tx + quiver, -4);
  const my = drawn ? h.ny : Y(tx + quiver, -4);
  to(X(tx, up), Y(tx, up), 0.55, 1);
  to(lerp(X(tx, up), mx, 0.5), lerp(Y(tx, up), my, 0.5), 0.55, 1);
  to(mx, my, 0.6, 1);
  to(lerp(mx, X(tx, lo), 0.5), lerp(my, Y(tx, lo), 0.5), 0.55, 1);
  to(X(tx, lo), Y(tx, lo), 0.55, 1);
  // Straight halves: more points so the curve does not round the nock.
  lay(r, use(SUMI, q + 2, 0, L, false, 0.85, 0.1), 2);
  if (h.arrow && h.count > 0) {
    const a = Math.atan2(Y(4, -4) - my, X(4, -4) - mx);
    arrow(r, mx + Math.cos(a) * 58, my + Math.sin(a) * 58, a, 58, 1, q + 3, L);
  }
}

/** An arrow whose point is at (x, y). */
export function arrow(
  r: InkRenderer,
  x: number,
  y: number,
  a: number,
  len: number,
  load: number,
  seed: number,
  layer: Layer = "mid",
  alpha = 1,
): void {
  const cx = Math.cos(a);
  const sy = Math.sin(a);
  dip();
  to(x - cx * len, y - sy * len, 1.2, load);
  to(x - cx * len * 0.5, y - sy * len * 0.5, 1.45, load);
  to(x - cx * 7, y - sy * 7, 1.3, load);
  lay(r, use(SUMI, seed, 0.1, layer, false, alpha, 0.15), 3);
  dip();
  to(x - cx * 9, y - sy * 9, 0.8, load);
  to(x - cx * 6, y - sy * 6, 2.9, load);
  to(x, y, 0.3, load);
  lay(r, use(SUMI, seed + 1, 0, layer, false, alpha, 0.15), 3);
  for (let k = -1; k <= 1; k += 2) {
    dip();
    to(x - cx * (len - 13), y - sy * (len - 13), 0.6, load);
    to(
      x - cx * (len - 5) - sy * k * 3.2,
      y - sy * (len - 5) + cx * k * 3.2,
      1.7,
      load * 0.8,
    );
    to(
      x - cx * (len + 4) - sy * k * 4.6,
      y - sy * (len + 4) + cx * k * 4.6,
      0.5,
      load * 0.5,
    );
    lay(r, use(SUMI, seed + 2 + k, 0.8, layer, false, alpha, 0.15), 3);
  }
}

function teppo(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  // Stock: a fat curl that ends in a grip.
  dip();
  at(-17, 8, 3.2, load);
  at(-9, 4.4, 4.6, load);
  at(6, 1.6, 4.1, load);
  at(30, 1.4, 2.8, load * 0.9);
  at(42, 1.2, 1.6, load * 0.7);
  lay(r, use(SUMI, q, fray, L), 6);
  // Barrel.
  dip();
  at(-3, -2.6, 2.2, load);
  at(30, -2.2, 2.3, load);
  at(57, -2.2, 2.5, load);
  lay(r, use(SUMI, q + 1, fray * 0.4, L), 5);
  dip();
  at(8, -3, 0.5, 1);
  at(34, -2.8, 0.75, 1);
  at(52, -2.8, 0.5, 1);
  lay(r, use(PAPER_COLOR, q + 2, 0.3, L, true), 4);
  // Band in the owner's colour, and the match: a curl of smouldering cord.
  dip();
  at(20, -5.2, 1.9, 1);
  at(20, 4.6, 1.9, 1);
  lay(r, use(h.accent, q + 3, 0, L, true), 3);
  dip();
  at(3, -4, 1.1, 1);
  at(-2, -9, 1.2, 1);
  at(4, -12.5, 1.2, 1);
  lay(r, use(SUMI, q + 4, 0, L), 4);
  if (h.count > 0) {
    const x = X(4.5, -13);
    const y = Y(4.5, -13);
    dip();
    to(x - 1, y, 1.7, 1);
    to(x + 1, y, 1.7, 1);
    lay(r, use(VERMILION, q + 5, 0, L, true), 2);
    smoke(r, x, y - 2, 26, h.t, q + 6, 0.34, L);
  }
}

/** A thin rising curl. */
export function smoke(
  r: InkRenderer,
  x: number,
  y: number,
  len: number,
  t: number,
  seed: number,
  alpha: number,
  layer: Layer,
): void {
  dip();
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    to(
      x + Math.sin(u * 6 - t * 4 + seed) * 5 * u,
      y - len * u,
      lerp(0.8, 2.6, u),
      lerp(0.7, 0.15, u),
    );
  }
  lay(r, use(SUMI, seed, 0.9, layer, false, alpha, 0.6), 4);
}

function dokyu(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  dip();
  at(-15, 4.5, 3.6, 1);
  at(-4, 1.8, 3.6, 1);
  at(16, 1, 3.1, 1);
  at(34, 0.6, 2.4, 0.9);
  lay(r, use(SUMI, q, 0.2, L), 5);
  // Magazine: an ink well that empties.
  dip();
  at(-1, -5.8, 4.2, load);
  at(8, -6.4, 4.8, load);
  at(17, -6, 4.2, load);
  lay(r, use(SUMI, q + 1, fray, L), 4);
  // Prod and string, seen edge-on.
  const k = h.busy ? Math.abs(Math.sin(h.t * 60)) * 4 : 0;
  dip();
  at(22 - k, -16 + k, 0.8, 1);
  at(29, -9, 2.2, 1);
  at(31, 0, 2.6, 1);
  at(29, 9, 2.2, 1);
  at(22 - k, 16 - k, 0.8, 1);
  lay(r, use(SUMI, q + 2, 0.1, L), 5);
  dip();
  at(22 - k, -16 + k, 0.5, 1);
  at(16 - k, 0, 0.5, 1);
  at(22 - k, 16 - k, 0.5, 1);
  lay(r, use(SUMI, q + 3, 0, L, false, 0.8, 0.1), 2);
  dip();
  at(-9, -2, 1.7, 1);
  at(-9, 7, 1.7, 1);
  lay(r, use(h.accent, q + 4, 0, L, true), 3);
}

/** Four-pointed star: two leaf strokes and a bare centre. */
export function star(
  r: InkRenderer,
  x: number,
  y: number,
  R: number,
  a: number,
  load: number,
  seed: number,
  layer: Layer = "mid",
  alpha = 1,
): void {
  for (let k = 0; k < 2; k++) {
    const b = a + (k * Math.PI) / 2;
    const cx = Math.cos(b) * R;
    const sy = Math.sin(b) * R;
    dip();
    to(x - cx, y - sy, 0.3, load);
    to(x - cx * 0.35, y - sy * 0.35, R * 0.27, load);
    to(x + cx * 0.35, y + sy * 0.35, R * 0.27, load);
    to(x + cx, y + sy, 0.3, load);
    lay(r, use(SUMI, seed + k, 0.1, layer, false, alpha, 0.15), 4);
  }
  dip();
  to(x - 0.8, y, R * 0.13, 1);
  to(x + 0.8, y, R * 0.13, 1);
  lay(r, use(PAPER_COLOR, seed + 2, 0, layer, true, alpha, 0.1), 2);
}

function fanOfStars(r: InkRenderer, h: Held, load: number, q: number): void {
  const n = Math.min(3, Math.max(0, h.count));
  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * 1.02;
    star(
      r,
      X(Math.cos(a) * 14, Math.sin(a) * 16),
      Y(Math.cos(a) * 14, Math.sin(a) * 16),
      9,
      h.ang + a + i,
      load,
      q + i * 4,
      h.layer,
    );
  }
}

export function bomb(
  r: InkRenderer,
  x: number,
  y: number,
  R: number,
  t: number,
  fuse: number,
  seed: number,
  rot: number,
  layer: Layer = "mid",
  alpha = 1,
): void {
  const cx = Math.cos(rot);
  const sy = Math.sin(rot);
  r.dot(x, y, R, SUMI, { alpha, load: 1, seed, layer });
  // Where the light sits on the iron: bare paper.
  dip();
  to(x - R * 0.52, y - R * 0.1, 0.5, 1);
  to(x - R * 0.36, y - R * 0.46, 1.5, 0.9);
  to(x + R * 0.02, y - R * 0.6, 0.5, 0.7);
  lay(r, use(PAPER_COLOR, seed + 1, 0.5, layer, true, alpha), 4);
  // Fuse, shorter as it burns.
  const L = 5 + 13 * sat(fuse);
  const fx = x + cx * R;
  const fy = y + sy * R;
  const ex = fx + cx * L * 0.7 + sy * L * 0.5;
  const ey = fy + sy * L * 0.7 - cx * L * 0.5;
  dip();
  to(fx - cx * 2, fy - sy * 2, 2, 1);
  to(fx + cx * L * 0.5, fy + sy * L * 0.5, 1.4, 1);
  to(ex, ey, 1.2, 1);
  lay(r, use(SUMI, seed + 2, 0, layer, false, alpha), 4);
  const step = Math.floor(t * 24);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + step * 2.4;
    const l = 5 + ((step * 7 + i * 5) % 6);
    dip();
    to(ex + Math.cos(a) * 1.5, ey + Math.sin(a) * 1.5, 1.2, 1);
    to(ex + Math.cos(a) * l, ey + Math.sin(a) * l, 0.4, 0.7);
    lay(r, use(VERMILION, seed + 3 + i, 0.4, layer, true, alpha), 3);
  }
}

function warFan(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  const spread = lerp(0.3, 2.5, sat(h.open));
  const N = 8;
  const arc = (R: number, over: number, w0: number, w1: number, ld: number) => {
    dip();
    for (let i = 0; i <= N; i++) {
      const a = (i / N - 0.5) * (spread + over);
      at(Math.cos(a) * R, Math.sin(a) * R, lerp(w0, w1, i / N), ld);
    }
  };
  // Paper leaf in two passes, so its corners stay sharp.
  arc(23, -0.12, 5.2, 5.2, 1);
  lay(r, use(PAPER_COLOR, q, 0, L, true), 3);
  arc(32, -0.08, 5.4, 5.4, 1);
  lay(r, use(PAPER_COLOR, q + 1, 0, L, true), 3);
  if (h.open > 0.4) {
    // The sun on it is the owner's.
    r.dot(X(28, 0), Y(28, 0), 7.4 * sat(h.open), h.accent, {
      opaque: true,
      load: 0.5 + load * 0.5,
      seed: q + 2,
      layer: L,
    });
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6 - 0.5) * spread;
    const edge = i === 0 || i === 6;
    dip();
    at(-4 * Math.cos(a), -4 * Math.sin(a), 1.8, 1);
    at(Math.cos(a) * 17, Math.sin(a) * 17, edge ? 2 : 1.2, 1);
    at(
      Math.cos(a) * (edge ? 41 : 37),
      Math.sin(a) * (edge ? 41 : 37),
      edge ? 1.5 : 0.7,
      load,
    );
    lay(r, use(SUMI, q + 3 + i, 0.2, L, false, edge ? 1 : 0.85), 3);
  }
  // Rim: one loaded sweep that dries on the way round.
  arc(38, 0.06, 2.9, 1.3, load);
  lay(r, use(SUMI, q + 12, fray, L), 3);
  arc(17.5, 0, 1.1, 0.7, load);
  lay(r, use(SUMI, q + 13, fray, L), 3);
}

/** A lick of fire: a fat root and a hooked tip. */
export function lick(
  r: InkRenderer,
  x: number,
  y: number,
  a: number,
  len: number,
  w: number,
  bend: number,
  load: number,
  seed: number,
  layer: Layer,
  alpha = 1,
  color = VERMILION,
): void {
  const cx = Math.cos(a);
  const sy = Math.sin(a);
  dip();
  to(x, y, w * 0.55, load);
  to(
    x + cx * len * 0.3 - sy * bend * 0.35,
    y + sy * len * 0.3 + cx * bend * 0.35,
    w,
    load,
  );
  to(
    x + cx * len * 0.66 + sy * bend * 0.4,
    y + sy * len * 0.66 - cx * bend * 0.4,
    w * 0.6,
    load * 0.85,
  );
  to(
    x + cx * len - sy * bend * 0.5,
    y + sy * len + cx * bend * 0.5,
    0.4,
    load * 0.6,
  );
  lay(r, use(color, seed, 0.5, layer, true, alpha, 0.7), 4);
}

function torch(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  dip();
  at(-18, 1, 1.9, 1);
  at(2, 0, 2.6, 1);
  at(20, -0.4, 3, 1);
  lay(r, use(SUMI, q, 0.15, L), 5);
  dip();
  at(17, 0, 3.6, 1);
  at(24, 0, 5.6, load);
  at(31, 0, 4.4, load);
  lay(r, use(SUMI, q + 1, fray, L), 4);
  dip();
  at(15, -4.6, 1.7, 1);
  at(15, 4.6, 1.7, 1);
  lay(r, use(h.accent, q + 2, 0, L, true), 3);
  if (h.ink <= 0) {
    smoke(r, X(32, 0), Y(32, 0), 34, h.t, q + 3, 0.4, L);
    return;
  }
  // Fire leans up, away from motion; it does not care where the torch points.
  const x = X(27, 0);
  const y = Y(27, 0);
  const step = Math.floor(h.t * 14);
  const big = lerp(0.65, 1, h.ink) * (h.busy ? 1.25 : 1);
  for (let i = 0; i < 4; i++) {
    const a =
      -Math.PI / 2 +
      (i - 1.5) * 0.36 +
      wob(h.t * 6, i + h.seed) * 0.28 +
      (h.busy ? 0.6 * c : 0) -
      h.spin * 0.05;
    lick(
      r,
      x + (i - 1.5) * 3.4,
      y + 2,
      a,
      (17 + ((step * 5 + i * 7) % 9)) * big,
      4.4 * big,
      (i % 2 ? 1 : -1) * 5,
      0.95,
      q + 4 + i,
      L,
    );
  }
}

/** Raijin's drum: a ring, three commas chasing each other, and too much charge. */
export function drum(r: InkRenderer, h: Held, load: number, q: number): void {
  const L = h.layer;
  const lift =
    h.busy && h.charge === 0 ? 0 : 9 + h.charge * 9 + Math.sin(h.t * 3.1) * 1.6;
  const x = X(12, 0) - 0;
  const y = Y(12, 0) - lift;
  const R =
    14.5 + h.charge * 2.5 + (h.charge >= 1 ? Math.sin(h.t * 44) * 0.8 : 0);
  dip();
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * TAU * 0.965 - 1.2 + h.t * 0.6;
    to(
      x + Math.cos(a) * R,
      y + Math.sin(a) * R,
      lerp(3.4, 1.8, i / 12),
      lerp(1, 0.55, i / 12) * load,
    );
  }
  lay(r, use(SUMI, q, 0.6, L), 3);
  const w = h.t * (2.2 + h.charge * 16);
  for (let i = 0; i < 3; i++) {
    const b = w + (i * TAU) / 3;
    dip();
    to(x + Math.cos(b) * R * 0.46, y + Math.sin(b) * R * 0.46, 3.5, load);
    to(
      x + Math.cos(b + 0.7) * R * 0.6,
      y + Math.sin(b + 0.7) * R * 0.6,
      2.4,
      load,
    );
    to(
      x + Math.cos(b + 1.5) * R * 0.66,
      y + Math.sin(b + 1.5) * R * 0.66,
      0.6,
      load,
    );
    lay(r, use(h.count > 0 ? h.accent : SUMI, q + 1 + i, 0.2, L, true), 4);
  }
  if (h.count <= 0) return;
  // Sparks: a few at rest, a cage of them when full.
  const n = 2 + Math.floor(h.charge * 6);
  const step = Math.floor(h.t * 18);
  for (let i = 0; i < n; i++) {
    const a = (step * 1.93 + i * 2.399) % TAU;
    const l = 7 + h.charge * 22 * (0.5 + ((step * 3 + i * 5) % 7) / 7);
    jag(
      r,
      x + Math.cos(a) * (R + 2),
      y + Math.sin(a) * (R + 2),
      x + Math.cos(a + 0.2) * (R + l),
      y + Math.sin(a + 0.2) * (R + l),
      1.5 + h.charge,
      3,
      q + 9 + i + step,
      L,
    );
  }
}

/** A short crooked line. */
export function jag(
  r: InkRenderer,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w: number,
  kinks: number,
  seed: number,
  layer: Layer,
  alpha = 1,
  color = SUMI,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  dip();
  to(ax, ay, w, 1);
  for (let i = 1; i < kinks; i++) {
    const u = i / kinks;
    const k = (i % 2 ? 1 : -1) * 0.2 * (0.6 + ((seed * 7 + i * 3) % 5) / 5);
    to(ax + dx * u - dy * k, ay + dy * u + dx * k, lerp(w, w * 0.5, u), 1);
  }
  to(bx, by, 0.3, 0.8);
  lay(r, use(color, seed, 0.1, layer, false, alpha, 0.2), 1);
}

export function hookHead(
  r: InkRenderer,
  x: number,
  y: number,
  a: number,
  load: number,
  seed: number,
  layer: Layer = "mid",
): void {
  ox = x;
  oy = y;
  c = Math.cos(a);
  s = Math.sin(a);
  for (let k = -1; k <= 1; k += 2) {
    sd = k;
    dip();
    at(-4, 0, 2, 1);
    at(9, 1.5, 2.6, 1);
    at(16, 7, 2.2, load);
    at(10, 13, 1.3, load);
    at(3, 12, 0.3, load);
    lay(r, use(SUMI, seed + k, 0.1, layer), 5);
  }
}

/** Chain: one stroke whose pressure beats link by link. (cx, cy) bows it. */
export function chain(
  r: InkRenderer,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  sag: number,
  wave: number,
  t: number,
  load: number,
  seed: number,
  layer: Layer = "mid",
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy) || 1;
  const links = Math.min(46, Math.max(2, Math.round(d / 7.5)));
  dip();
  for (let i = 0; i <= links * 2; i++) {
    const u = i / (links * 2);
    const b = Math.sin(Math.PI * u);
    const w = Math.sin(u * 15 - t * 30) * wave * b;
    to(
      ax + dx * u - (dy / d) * w,
      ay + dy * u + (dx / d) * w + sag * b,
      i % 2 ? 2.7 : 0.75,
      load,
    );
  }
  lay(r, use(SUMI, seed, 0, layer, false, 1, 0.15), 3);
}

function fude(
  r: InkRenderer,
  h: Held,
  load: number,
  fray: number,
  q: number,
): void {
  const L = h.layer;
  // While painting, the shaft grows like the Monkey King's staff until the hair is on the spot.
  const e = Math.max(0, h.reach - 66);
  const fat = 1 + Math.min(0.5, e / 420);
  dip();
  at(-47, 0, 2.7, 1);
  at(-10, 0, 3.4, 1);
  at(38 + e, 0, 3.6 * fat, 1);
  lay(r, use(SUMI, q, 0.05, L), 6);
  dip();
  at(-43, -0.9, 1, 1);
  at(-8, -1, 1.5, 1);
  at(32 + e, -1, 1.4 * fat, 1);
  lay(r, use(PAPER_COLOR, q + 1, 0.2, L, true), 6);
  // Knots in the bamboo.
  for (let x = 8; x < 30 + e; x += 46) {
    dip();
    at(x, -3.6 * fat, 1, 1);
    at(x, 3.6 * fat, 1, 1);
    lay(r, use(SUMI, q + 9 + x, 0, L), 2);
  }
  dip();
  at(37 + e, -4.6 * fat, 2.7, 1);
  at(37 + e, 4.6 * fat, 2.7, 1);
  lay(r, use(h.accent, q + 2, 0, L, true), 3);
  // Hair: loaded belly, a point that trails behind the movement.
  const flop =
    Math.max(-11, Math.min(11, -h.spin * 1.6)) +
    (h.busy ? Math.sin(h.t * 8.5) * 5 : 0);
  dip();
  at(39 + e, 0, 5.6 * fat, 1);
  at(48 + e, flop * 0.12, 8.4 * fat, load);
  at(58 + e, flop * 0.45, 6.2 * fat, load);
  at(70 + e, flop * 1.1, 0.7, load * 0.9);
  const o = use(SUMI, q + 3, 0.1, L);
  o.frayTail = fray;
  lay(r, o, 6);
}

/** Local frame for the scroll: along the weapon axis, rods square to it. */
function scroll(r: InkRenderer, h: Held, load: number, q: number): void {
  const L = h.layer;
  const o = sat(h.open);
  const wide = o > 0.35 ? smooth(0.35, 1, o) : 0;
  const len = 64 * wide;
  if (len > 6) {
    const wave = (u: number) => Math.sin(u * 5 - h.t * 21) * 3.4 * wide;
    // Sheet, in three passes, then its two inked edges.
    for (let k = -1; k <= 1; k++) {
      dip();
      for (let i = 0; i <= 6; i++)
        at(3 + (i / 6) * len, k * 6.4 + wave(i / 6), 3.9, 1);
      lay(r, use(PAPER_COLOR, q + k, 0, L, true), 3);
    }
    for (let k = -1; k <= 1; k += 2) {
      dip();
      for (let i = 0; i <= 6; i++)
        at(3 + (i / 6) * len, k * 10.4 + wave(i / 6), k > 0 ? 1.3 : 0.9, 0.95);
      lay(r, use(SUMI, q + 3 + k, 0.2, L), 3);
    }
    r.glyph("龍", {
      x: X(3 + len * 0.5, wave(0.5)),
      y: Y(3 + len * 0.5, wave(0.5)),
      size: 19 * wide,
      color: SUMI,
      weight: 0.085,
      rot: h.ang + (sd < 0 ? Math.PI : 0),
      seed: q,
      layer: L,
      alpha: wide * sat(load * 1.5),
    });
    roll(r, 3 + len, 3.8, h.accent, q + 20, L);
  }
  roll(r, 0, lerp(8, 4.4, wide), h.accent, q + 10, L);
}

/** One rolled end: brocade cover in the owner's colour, paper label, two dark knobs. */
function roll(
  r: InkRenderer,
  x: number,
  w: number,
  accent: number,
  q: number,
  L: Layer,
): void {
  const bar = (y0: number, y1: number, hw: number) => {
    dip();
    at(x, y0, hw, 1);
    at(x, (y0 + y1) / 2, hw, 1);
    at(x, y1, hw, 1);
  };
  bar(-22, 22, 2.6);
  lay(r, use(SUMI, q, 0, L), 2);
  bar(-15.5 + w * 0.6, 15.5 - w * 0.6, w + 1.7);
  lay(r, use(SUMI, q + 1, 0, L), 2);
  bar(-14.6 + w * 0.6, 14.6 - w * 0.6, w);
  lay(r, use(accent, q + 2, 0.1, L, true), 2);
  if (w < 5) return;
  dip();
  at(x + w * 0.1, -7, 2.3, 1);
  at(x + w * 0.1, 6, 2.3, 1);
  lay(r, use(PAPER_COLOR, q + 3, 0, L, true), 2);
}
