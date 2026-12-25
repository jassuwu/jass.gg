/** States of a body told in ink instead of bars: fire, stars, guard, charge, protection. */
import { PAPER_COLOR, SUMI } from "../../shared/identity.ts";
import { GUARD } from "../../shared/sim/tuning.ts";
import type { PlayerState } from "../../shared/types.ts";
import type { InkRenderer } from "../gfx/api.ts";
import { lick, smoke } from "./arms.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import { J } from "./doll.ts";
import { lerp, sat, smooth, TAU, wob } from "./math.ts";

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
  ink.layer = "mid";
  return ink;
}

/** Joint, length, girth. The big ones stand on head and shoulders so the fire has its own outline. */
const FUEL = [
  [J.Neck, 47, 7.6],
  [J.Head, 36, 6.6],
  [J.Waist, 38, 6.4],
  [J.ElbowB, 28, 4.8],
  [J.Hip, 26, 5],
  [J.KneeA, 22, 4.4],
  [J.HandB, 21, 3.8],
  [J.KneeB, 20, 4],
] as const;

/** Alight: deadly ink climbing off the limbs. `k` 0..1 how fierce. */
export function burning(
  r: InkRenderer,
  j: Float32Array,
  t: number,
  k: number,
  seed: number,
  vx: number,
): void {
  const step = Math.floor(t * 13);
  const lean = -Math.PI / 2 - Math.max(-0.8, Math.min(0.8, vx * 0.0014));
  for (let i = 0; i < FUEL.length; i++) {
    const [joint, tall, girth] = FUEL[i]!;
    const n = joint * 2;
    const f = (0.68 + 0.32 * (((step * 5 + i * 3) % 7) / 6)) * lerp(0.6, 1, k);
    const side = i % 2 ? 1 : -1;
    const x = j[n]! + wob(t * 5, i) * 2 - side * (i < 3 ? 5 : 1);
    const y = j[n + 1]! + (i === 1 ? -5 : 3);
    const a = lean + wob(t * 7, i + seed) * 0.35 - side * (i < 3 ? 0.16 : 0);
    const w = girth * lerp(0.7, 1, k);
    lick(r, x, y, a, tall * f, w, side * 7, 0.95, 3000 + seed * 24 + i, "mid");
    // Paper-white heart: without it, fire on the red fighter is only a redder fighter.
    if (i < 3)
      lick(
        r,
        x,
        y - 1,
        a,
        tall * f * 0.52,
        w * 0.42,
        side * 3,
        1,
        3012 + seed * 24 + i,
        "mid",
        1,
        PAPER_COLOR,
      );
  }
  smoke(
    r,
    j[J.Head * 2]!,
    j[J.Head * 2 + 1]! - 34,
    46,
    t,
    3020 + seed * 24,
    0.42 * k,
    "mid",
  );
}

/** Seeing stars: three comma strokes chasing each other around the head. */
export function dizzy(
  r: InkRenderer,
  x: number,
  y: number,
  t: number,
  k: number,
  color: number,
  seed: number,
): void {
  for (let i = 0; i < 3; i++) {
    const a = t * 6.2 + (i * TAU) / 3;
    dip();
    for (let n = 0; n <= 5; n++) {
      const b = a - n * 0.24;
      to(
        x + Math.cos(b) * 20,
        y - 17 + Math.sin(b) * 6.2,
        lerp(3.3, 0.4, n / 5) * k,
        lerp(1, 0.4, n / 5),
      );
    }
    lay(
      r,
      use(
        i === 0 ? color : SUMI,
        3100 + seed * 5 + i,
        0.2,
        i === 0,
        1,
        0.3,
        0.8,
      ),
      3,
    );
  }
}

/** The guard is one curved stroke between you and the blow. Stamina is how much ink is in it. */
export function guardArc(
  r: InkRenderer,
  p: PlayerState,
  x: number,
  y: number,
  color: number,
  seed: number,
  t: number,
): void {
  const fresh = 1 - smooth(0, GUARD.parryTicks, p.blockT);
  const pop = 1 - Math.pow(1 - sat(p.blockT / 4), 3);
  const g = sat(p.guard);
  const R = lerp(36, 47, pop) + fresh * 3;
  const half = lerp(0.35, 1.08, pop);
  const shake = (1 - g) * Math.sin(t * 50) * 1.6;
  const arc = (rad: number, h: number, w: number, load: number) => {
    dip();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const a = p.aim + (u * 2 - 1) * h * p.facing;
      const b = Math.sin(Math.PI * lerp(0.12, 0.94, u));
      to(
        x + Math.cos(a) * rad + shake,
        y + Math.sin(a) * rad,
        w * b,
        load * lerp(1, 0.6, u),
      );
    }
  };
  arc(R, half, lerp(2.6, 6.4, g) + fresh * 2.6, lerp(0.12, 0.92, g));
  lay(r, use(SUMI, 3200 + seed, lerp(1, 0.4, g), false, 1, 0.4), 4);
  // Perfect-parry window: the stroke is still wet, bright at its heart and ringing.
  if (fresh > 0.01) {
    arc(R, half * 0.86, 4 * fresh, 1);
    lay(r, use(PAPER_COLOR, 3210 + seed, 0.2, true), 4);
    for (let i = -1; i <= 1; i++) {
      const a = p.aim + i * 0.62;
      const r0 = R + 9 + 10 * (1 - fresh);
      dip();
      to(x + Math.cos(a) * r0, y + Math.sin(a) * r0, 2.4 * fresh, 1);
      to(
        x + Math.cos(a) * (r0 + 15 * fresh),
        y + Math.sin(a) * (r0 + 15 * fresh),
        0.4,
        0.8,
      );
      lay(r, use(color, 3214 + seed + i, 0.3, true), 3);
    }
  }
}

/** Sweat: the guard is spent. */
export function sweat(
  r: InkRenderer,
  x: number,
  y: number,
  t: number,
  k: number,
  face: number,
  seed: number,
): void {
  for (let i = 0; i < 3; i++) {
    const u = (t * 1.7 + i / 3) % 1;
    const a = -Math.PI / 2 - face * (0.35 + i * 0.42);
    const d = 13 + u * 17;
    const px = x + Math.cos(a) * d;
    const py = y + Math.sin(a) * d + u * u * 16;
    dip();
    to(px, py, 0.4, 1);
    to(px - Math.cos(a) * 1 * 2, py + 4.5, 2.1 * k * (1 - u * 0.6), 1);
    lay(r, use(SUMI, 3300 + seed * 3 + i, 0, false, 0.85 * k, 0.2), 3);
  }
}

/** Untouchable: an ensō around you, drying up as the protection runs out. */
export function enso(
  r: InkRenderer,
  x: number,
  y: number,
  t: number,
  left: number,
  color: number,
  seed: number,
): void {
  const k = sat(left / 70);
  const open = 0.93 - (1 - k) * 0.42;
  dip();
  const n = 18;
  const start = -1.9 + t * 0.55;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const a = start + u * TAU * open;
    const R = 63 + Math.sin(a * 2 + seed) * 2.2 + u * 3;
    to(
      x + Math.cos(a) * R,
      y + Math.sin(a) * R,
      lerp(5.4, 2.4, u) * lerp(0.5, 1, k),
      lerp(1, 0.6, u) * lerp(0.7, 1, k),
    );
  }
  lay(r, use(color, 3400 + seed, 0.4, false, 0.9, 0.4, 0.85), 3);
}

/** Ink running toward the hand that is gathering it; one hard glint when it is full. */
export function gathering(
  r: InkRenderer,
  x: number,
  y: number,
  t: number,
  charge: number,
  color: number,
  seed: number,
): void {
  const k = smooth(0.1, 1, charge);
  if (k <= 0) return;
  if (charge < 1) {
    for (let i = 0; i < 4; i++) {
      const u = (t * 2.6 + i / 4) % 1;
      const a = i * 1.7 + seed + Math.floor(t * 2.6 + i / 4) * 2.4;
      const d = lerp(48, 13, u);
      dip();
      to(
        x + Math.cos(a) * (d + 15 * k),
        y + Math.sin(a) * (d + 15 * k),
        0.4,
        0.3,
      );
      to(
        x + Math.cos(a) * d,
        y + Math.sin(a) * d,
        2 * k * Math.sin(Math.PI * u),
        0.8,
      );
      lay(r, use(SUMI, 3500 + seed * 4 + i, 0.5, false, 0.8), 3);
    }
    return;
  }
  const b = 0.75 + 0.25 * Math.sin(t * 40);
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 + 0.2;
    const l = (i % 2 ? 11 : 19) * b;
    dip();
    to(x, y, 2.5, 1);
    to(x + Math.cos(a) * l * 0.4, y + Math.sin(a) * l * 0.4, 1.5, 1);
    to(x + Math.cos(a) * l, y + Math.sin(a) * l, 0.3, 1);
    lay(r, use(color, 3520 + seed * 4 + i, 0, true, 1, 0.2), 3);
  }
}
