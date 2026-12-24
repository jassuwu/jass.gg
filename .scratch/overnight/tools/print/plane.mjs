/**
 * The dart, as arithmetic. One unit `u` is a 210th of the sheet's width, so A4
 * and US Letter are the same drawing and only differ in how far the tail runs.
 *
 * The sheet is seen from its printed side. The nose is the middle of the bottom
 * edge and is the origin; x runs right, t runs up towards the tail.
 *
 *   1  the middle           valley   print to print, open again
 *   2  45 degrees           mountain corners back to the crease
 *   3  22.5 degrees         mountain and back to it again
 *   4  the middle           valley   shut, print inside
 *   5  x = +-D              mountain wings down, print on top
 */
export const W = 105;
export const D = 22;
export const TAN = Math.tan(Math.PI / 8);
export const PAPER = { a4: 297, letter: (279.4 / 215.9) * 210 };

/** Reflect in a line through the nose, `deg` from straight up. */
export const mirror = (deg) => {
  const a = (2 * deg * Math.PI) / 180;
  /* direction (sin, cos) -> reflection matrix on (x, t) */
  return [-Math.cos(a), Math.sin(a), Math.sin(a), Math.cos(a)];
};
export const by = ([a, b, c, d], [x, t]) => [a * x + b * t, c * x + d * t];

/** Keep the part of a convex polygon where nx*x + nt*t >= k. */
export function clip(poly, nx, nt, k) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const a = nx * p[0] + nt * p[1] - k;
    const b = nx * q[0] + nt * q[1] - k;
    if (a >= 0) out.push(p);
    if (a * b < 0) {
      const s = a / (a - b);
      out.push([p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])]);
    }
  });
  return out;
}

/** Every panel of the right half on the sheet, and where folding takes it. */
export function panels(H) {
  const half = [[0, 0], [W, 0], [W, H], [0, H]];
  const wing = clip(half, -1, TAN, 0); /* above the 22.5 line */
  const flap = clip(clip(half, 1, -TAN, 0), -1, 1, 0);
  const corner = clip(half, 1, -1, 0);
  const over = mirror(22.5);
  const twice = mirror(45);
  /* fold 3 puts the flap on the outside; D cuts it again. On the sheet that
     cut is a line parallel to the 45, D above it. */
  const S = Math.SQRT1_2;
  return {
    keel: { on: clip(wing, -1, 0, -D), to: null, what: "inside the fuselage" },
    wing: { on: clip(wing, 1, 0, D), to: null, what: "top of the wing" },
    side: { on: clip(flap, S, -S, -D), to: over, what: "side of the fuselage" },
    under: { on: clip(flap, -S, S, D), to: over, what: "under the wing" },
    corner: { on: corner, to: (p) => by(over, by(twice, p)), what: "folded away" },
  };
}
export const move = (panel, p) =>
  !panel.to ? p : typeof panel.to === "function" ? panel.to(p) : by(panel.to, p);

export const area = (poly) => {
  let a = 0, x = 0, t = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const c = p[0] * q[1] - q[0] * p[1];
    a += c; x += (p[0] + q[0]) * c; t += (p[1] + q[1]) * c;
  });
  return { a: Math.abs(a / 2), x: x / (3 * a), t: t / (3 * a) };
};
