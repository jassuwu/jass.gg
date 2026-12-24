/**
 * THE PEOPLE. Two things: one body, modelled here as a handful of tubes at
 * four levels of detail, and where each of the crowd stands on its ledge.
 *
 * The body is a mesh and not a picture of one because the ride looks at it
 * from every side: across from it, up at it, and at the end straight down on
 * the top of its head with its face turned up. The vertex shader poses it,
 * dresses it and turns the head; what is here is only the shape at rest,
 * one unit tall, facing +z.
 */
import { ATRIUM, type Storey } from "./building";

/* Which part of the body a vertex belongs to; the shader poses by it. */
export const PART = {
  torso: 0,
  head: 1,
  hair: 2,
  armL: 3,
  foreL: 4,
  armR: 5,
  foreR: 6,
  leg: 7,
  foot: 8,
  skirt: 9,
  neck: 10,
  handL: 11,
  handR: 12,
} as const;

export interface Mesh {
  /** x, y, z, nx, ny, nz, part */
  verts: Float32Array;
  index: Uint16Array;
}

type Ring = [x: number, y: number, z: number, rx: number, rz: number];

class Builder {
  v: number[] = [];
  i: number[] = [];

  /** A closed tube through a list of rings, capped at both ends. */
  tube(part: number, sides: number, rings: Ring[]): void {
    const base = this.v.length / 7;
    const n = rings.length;
    rings.forEach(([x, y, z, rx, rz], k) => {
      const a = rings[Math.max(0, k - 1)];
      const b = rings[Math.min(n - 1, k + 1)];
      /* The slope of the profile tips the normal up or down. */
      const dy = b[1] - a[1] || 1e-4;
      const slope = -((b[3] + b[4] - a[3] - a[4]) / 2) / dy;
      const s = dy < 0 ? -1 : 1;
      for (let j = 0; j < sides; j++) {
        const t = (j / sides) * Math.PI * 2;
        const c = Math.sin(t);
        const d = Math.cos(t);
        let nx = c * rz;
        let nz = d * rx;
        const l = Math.hypot(nx, nz) || 1;
        nx /= l;
        nz /= l;
        const ny = Math.max(-3, Math.min(3, slope)) * s * s;
        const m = Math.hypot(1, ny);
        this.v.push(x + c * rx, y, z + d * rz, nx / m, ny / m, nz / m, part);
      }
    });
    const up = rings[n - 1][1] > rings[0][1];
    for (let k = 0; k < n - 1; k++)
      for (let j = 0; j < sides; j++) {
        const p = base + k * sides + j;
        const q = base + k * sides + ((j + 1) % sides);
        if (up) this.i.push(p, q, q + sides, p, q + sides, p + sides);
        else this.i.push(p, q + sides, q, p, p + sides, q + sides);
      }
    for (const [k, sign] of [
      [0, up ? -1 : 1],
      [n - 1, up ? 1 : -1],
    ]) {
      const r = rings[k];
      const c = this.v.length / 7;
      this.v.push(r[0], r[1], r[2], 0, sign, 0, part);
      for (let j = 0; j < sides; j++) {
        const p = base + k * sides + j;
        const q = base + k * sides + ((j + 1) % sides);
        if (sign > 0) this.i.push(p, q, c);
        else this.i.push(q, p, c);
      }
    }
  }

  /** An ellipsoid, as a tube. */
  ball(
    part: number,
    sides: number,
    rows: number,
    [x, y, z]: number[],
    [rx, ry, rz]: number[],
  ): void {
    const rings: Ring[] = [];
    for (let k = 0; k <= rows; k++) {
      const t = -Math.PI / 2 + (Math.PI * (k + 0.35)) / (rows + 0.7);
      const c = Math.cos(t);
      rings.push([x, y + Math.sin(t) * ry, z, rx * c, rz * c]);
    }
    this.tube(part, sides, rings);
  }

  mesh(): Mesh {
    return {
      verts: new Float32Array(this.v),
      index: new Uint16Array(this.i),
    };
  }
}

/** One body. `detail` 3 is for the people beside you, 0 for the far wall. */
export function body(detail: 0 | 1 | 2 | 3): Mesh {
  const b = new Builder();
  const big = [4, 6, 9, 14][detail];
  const thin = [3, 3, 5, 8][detail];
  const pick = (all: Ring[], some: number[], few: number[]): Ring[] =>
    detail > 1 ? all : (detail ? some : few).map((k) => all[k]);

  /* The shirt hangs past the hips, so nobody is wearing a leotard. */
  b.tube(
    PART.torso,
    big,
    pick(
      [
        [0, 0.445, 0, 0.1, 0.074],
        [0, 0.5, -0.002, 0.098, 0.074],
        [0, 0.585, 0, 0.088, 0.064],
        [0, 0.67, 0.004, 0.096, 0.068],
        [0, 0.745, 0.002, 0.107, 0.069],
        [0, 0.79, -0.002, 0.11, 0.06],
        [0, 0.818, -0.004, 0.082, 0.05],
        [0, 0.838, -0.004, 0.043, 0.038],
      ],
      [0, 2, 5, 7],
      [0, 5, 7],
    ),
  );
  if (detail > 1)
    b.tube(PART.neck, thin, [
      [0, 0.82, -0.004, 0.032, 0.032],
      [0, 0.885, 0.002, 0.029, 0.03],
    ]);
  b.ball(
    PART.head,
    big,
    [2, 3, 5, 9][detail],
    [0, 0.93, 0.008],
    [0.056, 0.075, 0.065],
  );
  if (detail > 0)
    b.ball(
      PART.hair,
      big,
      [0, 3, 5, 9][detail],
      [0, 0.944, -0.006],
      [0.066, 0.082, 0.074],
    );
  const legs: Ring[] = [
    [0.047, 0.52, -0.002, 0.05, 0.058],
    [0.052, 0.4, 0, 0.047, 0.052],
    [0.055, 0.27, 0.002, 0.037, 0.04],
    [0.058, 0.04, -0.006, 0.03, 0.032],
  ];
  if (detail === 0) {
    b.tube(PART.leg, big, [
      [0, 0.5, 0, 0.09, 0.06],
      [0, 0.02, 0, 0.08, 0.05],
    ]);
    return b.mesh();
  }
  for (const s of [-1, 1]) {
    const L = s < 0;
    const upper: Ring[] = [
      [s * 0.112, 0.806, -0.002, 0.024, 0.026],
      [s * 0.122, 0.78, -0.002, 0.032, 0.034],
      [s * 0.136, 0.63, -0.002, 0.026, 0.027],
    ];
    b.tube(
      L ? PART.armL : PART.armR,
      thin,
      detail > 1 ? upper : [upper[0], upper[2]],
    );
    b.tube(L ? PART.foreL : PART.foreR, thin, [
      [s * 0.136, 0.645, -0.002, 0.026, 0.027],
      [s * 0.142, 0.5, 0.002, 0.018, 0.02],
    ]);
    if (detail > 1)
      b.ball(
        L ? PART.handL : PART.handR,
        thin,
        3,
        [s * 0.144, 0.478, 0.004],
        [0.014, 0.034, 0.021],
      );
    b.tube(
      PART.leg,
      thin,
      pick(
        legs.map(([x, ...r]) => [s * x, ...r] as Ring),
        [0, 3],
        [0, 3],
      ),
    );
    if (detail > 1)
      b.ball(
        PART.foot,
        thin,
        3,
        [s * 0.062, 0.02, 0.026],
        [0.03, 0.021, 0.066],
      );
  }
  b.tube(
    PART.skirt,
    big,
    pick(
      [
        [0, 0.6, 0, 0.083, 0.06],
        [0, 0.52, 0, 0.106, 0.082],
        [0, 0.3, 0, 0.122, 0.104],
        [0, 0.07, 0, 0.142, 0.126],
      ],
      [0, 1, 3],
      [0, 3],
    ),
  );
  return b.mesh();
}

/* ---- where they stand ---- */

/* The same deterministic hash the product jitters its dots with. */
export const hash = (i: number): number => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

/** storey, angle round the ledge, metres back from the rail, height, seed, kind */
export const FIGURE_FLOATS = 6;
/* kind: 0 the crowd, 1 between the guess and YOU, 2 one of the famous, 3 the
   one figure in the crowd that is pointed at to say what a figure is. */
export const KIND = { crowd: 0, gap: 1, famous: 2, one: 3 } as const;

/** Shoulder to shoulder, in metres. */
const SHOULDER = 0.56;
const ROW = 0.62;
const FRONT = 0.42;

/**
 * Put every figure somewhere on its own ledge: the rail first, and rows
 * behind it once the rail is full. Where there is room people stand in
 * clumps, the way people do, rather than at even spacing.
 */
export function crowd(all: Storey[]): Float32Array {
  const guess = all.findIndex((s) => s.guess);
  const you = all.findIndex((s) => s.floor?.kind === "you");
  const total = all[all.length - 1].to;
  const out = new Float32Array(total * FIGURE_FLOATS);
  all.forEach((s, k) => {
    const n = s.to - s.from;
    const r = ATRIUM.radius(k);
    let left = n;
    let i = s.from;
    for (let row = 0; left > 0; row++) {
      const off = FRONT + row * ROW;
      const last = off + ROW > ATRIUM.depth - 0.3;
      const fits = Math.floor(((r + off) * Math.PI * 2) / SHOULDER);
      const here = last ? left : Math.min(left, fits);
      const full = here / fits;
      const lump = Math.max(0, 1 - full) * 0.9;
      const phase = hash(k * 7.7 + row) * Math.PI * 2;
      for (let j = 0; j < here; j++, i++) {
        const u = (j + 0.5 + (hash(i + 1) - 0.5) * 0.7) / here;
        const a = u * Math.PI * 2;
        /* Squeeze and stretch the ring so gaps and clumps appear. */
        const t =
          a +
          (lump * Math.sin(a * 5 + phase)) / 6 +
          (lump * Math.sin(a * 11 - phase * 1.7)) / 14 +
          phase;
        const h = hash(i * 1.37 + 11);
        /* A quarter of the world is a child. The product counts everyone. */
        const child = hash(i * 2.11 + 5) < 0.24;
        const p = i * FIGURE_FLOATS;
        out[p] = k;
        out[p + 1] = t;
        out[p + 2] = off + (hash(i * 3.3) - 0.5) * 0.22;
        out[p + 3] = child ? 1 + h * 0.42 : 1.52 + h * 0.36;
        out[p + 4] = hash(i * 0.731 + 0.37);
        out[p + 5] = k >= guess && k < you ? KIND.gap : KIND.crowd;
      }
      left -= here;
    }
  });
  return out;
}
