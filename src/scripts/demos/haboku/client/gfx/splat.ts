/** Flung ink: main blot, fingers, satellites, comet streaks. Emits brush geometry. */
import { makeRng } from "../../shared/rng.ts";
import type { Splat } from "./api.ts";
import type { Mesh } from "./mesh.ts";
import { blot, ribbon } from "./ribbon.ts";

const p = new Float32Array(4 * 8);

function put(i: number, x: number, y: number, w: number, q: number): void {
  p[i * 4] = x;
  p[i * 4 + 1] = y;
  p[i * 4 + 2] = w;
  p[i * 4 + 3] = q;
}

export function splatSeed(s: Splat): number {
  return (
    s.seed ??
    (Math.round(s.x * 13.7) * 73856093) ^
      (Math.round(s.y * 11.3) * 19349663) ^
      (Math.round(s.r * 97) * 83492791)
  );
}

export function splatMesh(m: Mesh, s: Splat): void {
  const seed = splatSeed(s),
    rnd = makeRng(seed),
    r = s.r,
    ink = s.ink ?? 0.9,
    col = s.color;
  const dl = Math.hypot(s.dx ?? 0, s.dy ?? 0),
    dirA = dl > 0 ? Math.atan2(s.dy!, s.dx!) : rnd() * 6.283;
  const spread = Math.min(1, Math.max(0, s.spread ?? (dl > 0 ? 0.45 : 0)));
  /** Angle biased towards the direction of travel. */
  const ang = () => {
    const g = rnd() + rnd() + rnd() - 1.5;
    return spread < 0.02
      ? rnd() * 6.283
      : dirA + g * 2.09 * (1.04 - spread * 0.9) * (rnd() < 0.12 ? 2.4 : 1);
  };
  const dab = (
    x: number,
    y: number,
    q: number,
    a: number,
    st: number,
    id: number,
    rough: number,
  ) =>
    // on impact the tail points the way the drop was going
    blot(m, x, y, q, a + Math.PI, st, col, ink, 1, seed + id, rough, 0, false);

  if (r < 7) {
    dab(s.x, s.y, r, dirA, 1 + spread * 1.6, 0, 0.55);
    const k = (rnd() * 4) | 0;
    for (let i = 0; i < k; i++) {
      const a = ang(),
        d = r * (1.5 + rnd() * 3.5);
      dab(
        s.x + Math.cos(a) * d,
        s.y + Math.sin(a) * d,
        r * (0.1 + 0.25 * rnd()),
        a,
        1 + spread * 1.5 * rnd(),
        i + 1,
        0.4,
      );
    }
    return;
  }

  // body: a few lobes thrown forward, never one round blob
  const ca = Math.cos(dirA),
    sa = Math.sin(dirA);
  dab(s.x, s.y, r * 0.8, dirA, 1 + spread * 0.7, 0, 1);
  const lobes = 3 + ((rnd() * 4) | 0);
  for (let i = 0; i < lobes; i++) {
    const a = ang(),
      d = r * (0.42 + 0.42 * rnd());
    dab(
      s.x + Math.cos(a) * d,
      s.y + Math.sin(a) * d,
      r * (0.22 + 0.34 * rnd()),
      a,
      1 + spread * rnd(),
      7 + i,
      1,
    );
  }

  // fingers: drawn out by surface tension. Some end in a bead, some pinch off, some just taper
  const fingers = 7 + ((rnd() * 8 + Math.min(9, r * 0.07)) | 0);
  for (let i = 0; i < fingers; i++) {
    const a = ang(),
      k = rnd(),
      l = r * (0.16 + 1.5 * k * k * k * (1 + spread * 1.6)),
      w = r * (0.035 + 0.1 * rnd() * (1.1 - 0.6 * k));
    const c = Math.cos(a),
      sn = Math.sin(a),
      b = (rnd() - 0.5) * 0.3,
      e = r * 0.42 + l,
      kind = rnd();
    const px = (t: number, q: number) =>
        s.x + c * r * 0.52 + (c - sn * b * q) * e * t,
      py = (t: number, q: number) =>
        s.y + sn * r * 0.52 + (sn + c * b * q) * e * t;
    put(0, px(0, 0), py(0, 0), w * 3.4 + r * 0.05, 1);
    put(1, px(0.32, 0.5), py(0.32, 0.5), w * 1.7, 1);
    put(2, px(0.6, 0.9), py(0.6, 0.9), w * 0.72, 1);
    put(3, px(0.86, 1.2), py(0.86, 1.2), w * 0.34, 1);
    put(
      4,
      px(1, 1.3),
      py(1, 1.3),
      kind < 0.45 ? w * (0.55 + 0.5 * rnd()) : w * 0.14,
      1,
    );
    ribbon(m, p, 5, col, ink * 0.95, seed + 40 + i, 0, 0.02, false);
    if (kind > 0.6) {
      const f = 1.1 + 0.35 * rnd();
      dab(
        px(f, 1.4),
        py(f, 1.4),
        w * (0.5 + 0.8 * rnd()),
        a,
        1.2 + rnd() * (0.8 + spread * 2),
        70 + i,
        0.4,
      );
    }
  }

  // satellites: size falls off with distance
  const sats = 12 + ((rnd() * 12 + Math.min(20, r * 0.16)) | 0);
  for (let i = 0; i < sats; i++) {
    const a = ang(),
      k = rnd(),
      d = r * (1.15 + 3.4 * k * k * (1 + spread * 1.2)),
      z = rnd();
    const q = Math.max(0.5, r * (0.012 + 0.13 * z * z * z) * (1.25 - 0.7 * k));
    dab(
      s.x + Math.cos(a) * d,
      s.y + Math.sin(a) * d,
      q,
      a,
      1 + rnd() * (0.5 + spread * 2.6),
      90 + i,
      0.5,
    );
  }

  // comet streaks
  const streaks = spread > 0.2 ? 3 + ((spread * 9 * rnd()) | 0) : 0;
  for (let i = 0; i < streaks; i++) {
    const off = (rnd() - 0.5) * 1.25 * r,
      k = rnd(),
      l = r * (1.1 + 4.2 * spread * k * k),
      w = r * (0.02 + 0.09 * rnd()),
      b = (rnd() - 0.5) * 0.14;
    const x0 = s.x - sa * off + ca * r * 0.2,
      y0 = s.y + ca * off + sa * r * 0.2;
    put(0, x0, y0, w * 1.8, 1);
    put(1, x0 + (ca - sa * b) * l * 0.5, y0 + (sa + ca * b) * l * 0.5, w, 0.85);
    put(
      2,
      x0 + (ca - sa * b * 2) * l,
      y0 + (sa + ca * b * 2) * l,
      w * 0.4,
      0.3,
    );
    ribbon(m, p, 3, col, ink, seed + 140 + i, 0, 0.8, false);
  }

  const mist = Math.min(60, 10 + r * 0.4);
  for (let i = 0; i < mist; i++) {
    const a = ang(),
      k = rnd(),
      d = r * (1.05 + 5 * k * Math.sqrt(k));
    dab(
      s.x + Math.cos(a) * d,
      s.y + Math.sin(a) * d,
      0.35 + 1.5 * rnd() * rnd() * rnd(),
      a,
      1 + spread * 2 * rnd(),
      200 + i,
      0.3,
    );
  }
}
