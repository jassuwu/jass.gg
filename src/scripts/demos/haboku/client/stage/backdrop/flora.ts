/** Growing things, one brush line at a time. */
import { TAU, lerp, noise1 } from "../ink.ts";
import type { Scene } from "./scene.ts";

export interface Shoot {
  x: number;
  y: number;
  ang: number;
  w: number;
  /** 0 at the root, 1 at the tip. */
  f: number;
}

/** A leaf or blade: enters thin, swells, leaves on a long point. */
export function leaf(
  s: Scene,
  x: number,
  y: number,
  ang: number,
  len: number,
  w: number,
  ink: number,
  bend = 0,
): void {
  const pts: number[] = [];
  for (let i = 0; i <= 5; i++) {
    const f = i / 5;
    const a = ang + bend * f;
    pts.push(
      x + Math.cos(a) * len * f,
      y + Math.sin(a) * len * f,
      Math.max(
        0.5,
        w * Math.sin(Math.PI * Math.min(1, f ** 0.62 * 0.97 + 0.03)),
      ),
      lerp(0.95, 0.5, f),
    );
  }
  s.line(pts, { ink, fray: 0.2 });
}

/** A gnarled limb through the given points; returns the smoothed path for hanging things on. */
export function limb(
  s: Scene,
  way: number[],
  w0: number,
  w1: number,
  ink: number,
  load = 0.72,
): number[] {
  const pts: number[] = [];
  const n = way.length / 2;
  const k = 6;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < (i === n - 2 ? k + 1 : k); j++) {
      const f = (i + j / k) / (n - 1);
      const t = j / k;
      const e = t * t * (3 - 2 * t) * 0.4 + t * 0.6;
      const x =
        lerp(way[i * 2]!, way[i * 2 + 2]!, e) +
        noise1(f * n * 2.2, s.seed + i) * w0 * 0.3;
      const y =
        lerp(way[i * 2 + 1]!, way[i * 2 + 3]!, e) +
        noise1(f * n * 2.2, s.seed + i + 40) * w0 * 0.3;
      const w =
        lerp(w0, w1, f ** 0.8) * (1 + noise1(f * n * 3, s.seed + 80) * 0.24);
      pts.push(
        x,
        y,
        Math.max(0.7, w),
        Math.max(
          0.15,
          load + noise1(f * n * 1.7, s.seed + 120) * 0.3 - f * 0.12,
        ),
      );
    }
  }
  s.line(pts, { ink, fray: 0.6 });
  return pts;
}

/** A single five-petalled blossom, seen from a random angle. */
export function blossom(
  s: Scene,
  x: number,
  y: number,
  size: number,
  ink: number,
): void {
  const a0 = s.rnd() * TAU;
  const tilt = s.in(0.55, 1);
  const roll = s.rnd() * TAU;
  const put = (a: number, d: number): [number, number] => {
    const px = Math.cos(a) * d;
    const py = Math.sin(a) * d * tilt;
    return [
      x + px * Math.cos(roll) - py * Math.sin(roll),
      y + px * Math.sin(roll) + py * Math.cos(roll),
    ];
  };
  for (let i = 0; i < 5; i++) {
    const a = a0 + (i * TAU) / 5 + s.in(-0.1, 0.1);
    const [x0, y0] = put(a, size * 0.32);
    const [x1, y1] = put(a, size * 0.92);
    s.line(
      [
        x0,
        y0,
        size * 0.2,
        0.7,
        (x0 + x1) / 2,
        (y0 + y1) / 2,
        size * 0.36,
        0.85,
        x1,
        y1,
        size * 0.24,
        0.95,
      ],
      { ink: ink * s.in(0.6, 1.2), fray: 0.05, wet: 0.5 },
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = s.rnd() * TAU;
    const [x1, y1] = put(a, size * s.in(0.3, 0.55));
    s.line([x + (x1 - x) * 0.35, y + (y1 - y) * 0.35, 0.4, 1, x1, y1, 0.9, 1], {
      ink: ink * 2.6,
      fray: 0,
      wet: 0,
    });
  }
}

/** Grow a crooked limb joint by joint; `at` is called at every joint so others can grow from it. */
export function grow(
  s: Scene,
  x: number,
  y: number,
  ang: number,
  o: {
    joints: number;
    seg: number;
    w: number;
    tip?: number;
    zig: number;
    drift?: number;
    ink: number;
    load?: number;
  },
  at?: (j: Shoot) => void,
): number[] {
  const way = [x, y];
  const joints: Shoot[] = [];
  let a = ang;
  let flip = s.rnd() < 0.5 ? 1 : -1;
  for (let i = 1; i <= o.joints; i++) {
    const f = i / o.joints;
    const turn = a + flip * o.zig * s.in(0.5, 1.25);
    const len = o.seg * s.in(0.65, 1.25) * (1 - f * 0.3);
    x += Math.cos(turn) * len;
    y += Math.sin(turn) * len;
    way.push(x, y);
    joints.push({ x, y, ang: turn, w: lerp(o.w, o.tip ?? 1, f ** 0.8), f });
    a += (o.drift ?? 0) / o.joints;
    flip = s.rnd() < 0.8 ? -flip : flip;
  }
  const path = limb(s, way, o.w, o.tip ?? 1, o.ink, o.load);
  if (at) for (const j of joints) at(j);
  return path;
}
