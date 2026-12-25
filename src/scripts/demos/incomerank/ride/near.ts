/**
 * Who is near enough to have a body, and how finely each of them is worth drawing. No GPU in here, so a test can ask
 * it what a picture would cost. Everything goes by how many pixels tall somebody comes out: a few flat shapes are
 * enough for someone twenty pixels tall, and nobody could tell.
 */
import { CHILD, named } from "./cast";
import { R, type Crowd } from "./seating";
import type { View } from "./render";

/** the eye: where it is from the middle of the planet, the three ways it is turned, how wide it sees, and pixels to a metre at one metre */
export interface Eye {
  p: number[];
  X: number[];
  Y: number[];
  Z: number[];
  tx: number;
  ty: number;
  px: number;
  h: number;
}
export function eyeOf(
  v: Pick<View, "x" | "z" | "h" | "yaw" | "pitch" | "roll" | "fov">,
  w: number,
  ht: number,
): Eye {
  const ty = Math.tan(v.fov / 2),
    p = [v.x, R + v.h, v.z];
  if (v.h < 1000) p[1] = Math.sqrt((R + v.h) ** 2 - v.x * v.x - v.z * v.z);
  const cy = Math.cos(v.yaw),
    sy = Math.sin(v.yaw),
    cp = Math.cos(v.pitch),
    sp = Math.sin(v.pitch),
    Z = [sy * cp, sp, cy * cp];
  let X = [-cy, 0, sy],
    Y = [
      X[1] * Z[2] - X[2] * Z[1],
      X[2] * Z[0] - X[0] * Z[2],
      X[0] * Z[1] - X[1] * Z[0],
    ];
  if (v.roll) {
    const c = Math.cos(v.roll),
      s = Math.sin(v.roll),
      a = X,
      b = Y;
    X = a.map((q, i) => q * c + b[i] * s);
    Y = b.map((q, i) => q * c - a[i] * s);
  }
  return { p, X, Y, Z, tx: (ty * w) / ht, ty, px: ht / 2 / ty, h: v.h };
}

/** everything a picture may cost, in triangles: by how many pixels there are to put them in, and never more than a laptop likes */
export const budgetFor = (w: number, ht: number) =>
  Math.min(1.2e6, 0.45 * w * ht);
/** a figure p pixels tall gets this many times p squared: about one triangle to five of the pixels that face you */
export const FINE = 0.12;
/** as many as there is room for */
export const MOST = 60000;
/** somebody sitting or standing, in metres, for how many pixels tall they are */
export const TALLNESS = 1.25;
/** Under so many pixels tall somebody is a picture (pictures.ts): a good likeness for two triangles, at any distance. On a screen of 900 lines; on a finer one it is a few more */
export const SMALL = 62;
/** Wheels are thinner than a pixel of a picture, and nobody should be left sitting on nothing. So whoever is in a wheelchair keeps their body until they are this much smaller than everybody else, when it is only a hint of a wheel either way. And it is a coarser body than anybody else's that size, because the finer ones have wheels as thin as they really are, and those come out as a row of dots */
const CHAIR = named("wheelchair"),
  LONGER = 0.42;
/** and whoever is bigger than that never gets fewer triangles than they sat for their picture with, or they would get worse by coming closer */
const LEAST = 900;
/** From so many pixels up nobody is ever a picture and nobody ever has a coarser body than their size asks for, however little there is to spend: this near you can see the spokes of a wheel. It comes in from SMALL upwards, and whoever is smaller pays for it */
export const CLOSE = 120;

/* Who, and how much of them is there, in one number for the GPU: twenty bits say who, six how much of their body is gone, six how much of their picture. A body only starts to go when the picture behind it is all there, so nobody is ever half gone */
export const WHO = 0xfffff,
  bodyLeft = (left: number) => (Math.round((1 - left) * 63) << 20) >>> 0,
  pictureLeft = (left: number) => (Math.round((1 - left) * 63) << 26) >>> 0;
const some = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class Near {
  /** for each level, finest first, and each kind of evening: how many, and who. And everybody within reach of a hand */
  lists: { n: number; a: Uint32Array }[][];
  shown: { id: number; d: number }[] = [];
  /** everybody who is a picture, whichever kind they are */
  far = { n: 0, a: new Uint32Array(1024) };
  /** triangles in all, how many bodies, how much the budget squeezed them (1: not at all), and under how many pixels somebody is a dot */
  tris = 0;
  bodies = 0;
  squeeze = 1;
  from = 9;
  private who = new Uint32Array(MOST);
  private size = new Float32Array(MOST);
  private dist = new Float32Array(MOST);
  private bins = new Uint32Array(96);
  private bin = new Uint8Array(MOST);
  private order = new Uint32Array(MOST);
  private ends = new Uint32Array(96);
  private kinds = new Set<number>();
  private ripe = 0;
  private small = 0;
  private close = CLOSE;
  private met: { id: number; warm: number } | null = null;

  /** `size`: around the middle of each kind of evening, y metres up, a ball that everything they do fits in */
  constructor(
    private crowd: Crowd,
    private round: { y: number; r: number }[],
    private depth: number,
  ) {
    for (let i = 0; i < crowd.count; i += 7)
      if (crowd.ch[i] < CHILD) this.kinds.add(crowd.ch[i]);
    this.lists = Array.from({ length: depth }, () =>
      round.map(() => ({ n: 0, a: new Uint32Array(32) })),
    );
  }

  /**
   * `tris[level][kind]` is what each costs, 0 if it isn't there yet; `room` is how many triangles there are for all of them.
   * `ripe`: 0 while there are no pictures, 1 when there are, and in between they come in from the far end. `met` is whoever
   * was touched: they turn their head to you, and a picture can't, so wherever they are they have a body
   */
  look(
    e: Eye,
    tris: number[][],
    room: number,
    ripe = 0,
    met: { id: number; warm: number } | null = null,
  ) {
    const { pos, ch, tall, theta, income } = this.crowd,
      { p: c, X, Y, Z, tx, ty, px, h } = e,
      { who, size, dist, bin, bins, order, ends, round } = this;
    bins.fill(0);
    this.shown.length = 0;
    this.ripe = ripe;
    this.met = met;
    const fine = Math.sqrt(px / 860),
      base = 9 * fine,
      reach = (px * TALLNESS) / (base * 0.72),
      r2 = reach * reach,
      sx = Math.hypot(1, tx),
      sy = Math.hypot(1, ty),
      end = (reach + 6) / R;
    let n = 0;
    this.small = SMALL * fine;
    const cc =
        c[0] * c[0] + c[1] * c[1] + c[2] * c[2] - (R - 0.05) * (R - 0.05),
      low = h < 60;
    const one = (i: number) => {
      const k = ch[i];
      if (k >= CHILD || n >= MOST) return;
      const g = round[k],
        x = pos[i * 3] - c[0],
        y = pos[i * 3 + 1] - c[1] + g.y,
        z = pos[i * 3 + 2] - c[2],
        zz = x * Z[0] + y * Z[1] + z * Z[2];
      if (zz < -g.r) return;
      const d2 = x * x + y * y + z * z;
      if (
        d2 > r2 ||
        Math.abs(x * X[0] + y * X[1] + z * X[2]) > zz * tx + g.r * sx ||
        Math.abs(x * Y[0] + y * Y[1] + z * Y[2]) > zz * ty + g.r * sy
      )
        return;
      const d = Math.sqrt(d2),
        p = (px * TALLNESS) / d;
      if (low && d > 12) {
        // over the edge of the ground, right up to the top of their head and the light they hold
        const l = Math.sqrt(
            pos[i * 3] ** 2 + pos[i * 3 + 1] ** 2 + pos[i * 3 + 2] ** 2,
          ),
          s = (l + 2) / l,
          a = pos[i * 3] * s - c[0],
          b = pos[i * 3 + 1] * s - c[1],
          f = pos[i * 3 + 2] * s - c[2],
          L = Math.sqrt(a * a + b * b + f * f),
          m = -(c[0] * a + c[1] * b + c[2] * f) / L,
          q = m * m - cc;
        if (m > 0 && q > 0 && m - Math.sqrt(q) < L) return;
      }
      const b = Math.min(95, Math.max(0, (Math.log2(p) * 8) | 0));
      who[n] = i;
      dist[n] = d;
      bin[n] = b;
      size[n++] = p;
      bins[b]++;
    };
    const after = (m: number) => {
      let lo = 0,
        hi = tall;
      while (lo < hi) {
        const k = (lo + hi) >> 1;
        if (income[k] < m) lo = k + 1;
        else hi = k;
      }
      return lo;
    }; // the high ones are in order of height, so only the ones level with you need asking
    for (let i = after(h - reach), to = after(h + reach); i < to; i++) one(i);
    if (h < reach + 60)
      for (let i = tall; i < theta.length && theta[i] < end; i++) one(i);
    // whoever is nearest first: then the GPU doesn't paint anybody who is behind them
    for (let b = 95, at = 0; b >= 0; b--) {
      ends[b] = at;
      at += bins[b];
    }
    for (let j = 0; j < n; j++) order[ends[bin[j]]++] = j;
    /* What would they cost? If it is too much, more of the ones further off are pictures. Until there are any, everybody gets a little coarser instead, and the smallest ones are dots sooner */
    const depth = this.depth,
      mean = tris.map((l) => {
        let s = 0,
          k = 0;
        for (const w of this.kinds)
          if (l[w]) {
            s += l[w];
            k++;
          }
        return k ? s / k : 0;
      }),
      top = mean.findIndex((t) => t > 0);
    const fits = (t: number[], want: number) => {
      for (let l = depth - 1; l > top; l--) if (t[l] >= want) return l;
      return top;
    };
    this.close = CLOSE * fine;
    const cost = (q: number) => {
      const least = Math.max(this.edge(base, q), this.upTo(base, q));
      let sum = 0;
      for (let b = 0; b < 96; b++)
        if (bins[b]) {
          const p = 2 ** ((b + 0.5) / 8);
          if (p > least) sum += bins[b] * mean[fits(mean, this.want(p, q))];
        }
      return sum;
    };
    let q = 1;
    if (top >= 0) while (q > 0.3 && cost(q) > room * 0.96) q *= 0.97;
    // a hair's breadth either way isn't worth anybody changing shape for
    if (this.squeeze < q * 0.95 || cost(this.squeeze) > room) this.squeeze = q;
    else q = this.squeeze;
    this.pick(base, q, n, tris, top);
    // that went by what somebody costs on the whole; these ones may cost more
    for (let k = 0; k < 6 && this.tris > room && this.squeeze > 0.3; k++) {
      this.squeeze *= Math.max(0.85, Math.min(0.98, (room / this.tris) ** 1.2));
      this.pick(base, this.squeeze, n, tris, top);
    }
  }
  /** a level for each of the n who can be seen, or a place among the pictures */
  private pick(
    base: number,
    q: number,
    n: number,
    tris: number[][],
    top: number,
  ) {
    const { ch } = this.crowd,
      { who, size, dist, order, depth, far, ripe, met } = this,
      small = this.upTo(base, q);
    this.from = this.edge(base, q);
    this.tris = this.bodies = this.shown.length = far.n = 0;
    for (const l of this.lists) for (const k of l) k.n = 0;
    if (top < 0) return;
    if (far.a.length < n) far.a = new Uint32Array(Math.min(MOST, n * 2));
    for (let o = 0; o < n; o++) {
      // everybody changes at a size of their own, so that it never goes through the crowd like a line
      const j = order[o],
        i = who[j],
        u = (Math.imul(i, 2654435769) >>> 24) / 255,
        p = size[j],
        own = 0.85 + 0.3 * u,
        dot = this.from * own;
      if (p <= dot * (ripe > 0 ? 0.87 : 1)) continue;
      if (dist[j] < 60) this.shown.push({ id: i, d: dist[j] });
      const at =
        small > 0
          ? Math.max(
              (p / (small * own * (ch[i] === CHAIR ? LONGER : 1)) - 0.88) /
                0.24,
              met?.id === i ? met.warm * 8 : 0,
            )
          : 2; // 0: all picture, 1: all body
      if (at < 1) {
        far.a[far.n++] =
          (i |
            pictureLeft(
              Math.min(some((p / dot - 0.87) / 0.13), some((1 - at) / 0.3)),
            )) >>>
          0;
        this.tris += 4;
        if (at <= 0) continue;
      } // two for the picture, and two in case another goes over it
      const k = ch[i],
        want = this.want(p * (0.9 + 0.2 * u), q, k === CHAIR ? 0 : LEAST);
      let l = depth - 1;
      while (l > top && tris[l][k] < want) l--;
      while (!tris[l][k] && l < depth - 1) l++;
      const b = this.lists[l][k];
      if (b.n === b.a.length) {
        const a = new Uint32Array(b.a.length * 2);
        a.set(b.a);
        b.a = a;
      }
      b.a[b.n++] = at < 1 ? (i | bodyLeft(some(at / 0.7))) >>> 0 : i;
      this.bodies++;
      this.tris += tris[l][k];
    }
  }
  /** under so many pixels somebody is a dot. With pictures there is no need to be one any sooner */
  private edge(base: number, q: number) {
    const e = base * Math.min(1.8, q ** -0.7);
    return e + (base - e) * this.ripe;
  }
  /** and under so many a picture: while they are new that goes up from the smallest, about as many of them a frame, so nobody sees them all change at once */
  private upTo(base: number, q: number) {
    const s = Math.min(this.small / q, this.close / 1.29);
    return this.ripe > 0
      ? base / Math.sqrt(1 - this.ripe * (1 - (base / s) ** 2))
      : 0;
  }
  private want(p: number, q: number, least = LEAST) {
    const near = some((p - this.small) / (this.close - this.small));
    q += (1 - q) * near * near * (3 - 2 * near);
    return Math.max(FINE * (p * q) ** 2, least * q * q * this.ripe);
  }
}

/* ── grass ── */
/** blades stand in slices round the middle, so the slices behind you can be left out. The near ones bend, the rest are one triangle each */
export const GRASS = {
  slices: 48,
  near: { per: 340, from: 0.12, to: 6.4 },
  far: { per: 1536, from: 6.4, to: 21 },
};
/** which slices can be seen: runs of [first, how many] */
export function slices(e: Eye, from: number, to: number): [number, number][] {
  const S = GRASS.slices,
    { p, X, Y, Z, tx, ty } = e,
    runs: [number, number][] = [];
  /** which sides of the picture a point is off, a bit each */
  const off = (x: number, z: number, up: number) => {
    const a = x - p[0],
      b = Math.sqrt(Math.max(1, R * R - x * x - z * z)) + up - p[1],
      c = z - p[2],
      w = a * Z[0] + b * Z[1] + c * Z[2],
      u = a * X[0] + b * X[1] + c * X[2],
      v = a * Y[0] + b * Y[1] + c * Y[2];
    return (
      (w < 0.05 ? 16 : 0) |
      (u > w * tx ? 1 : 0) |
      (u < -w * tx ? 2 : 0) |
      (v > w * ty ? 4 : 0) |
      (v < -w * ty ? 8 : 0)
    );
  };
  for (let s = 0; s < S; s++) {
    let all = 31;
    for (let i = 0; i <= 6 && all; i++) {
      const r = from + ((to - from) * i) / 6;
      for (let k = 0; k < 2; k++) {
        const a = ((s + k) / S) * 2 * Math.PI,
          x = Math.cos(a) * r,
          z = Math.sin(a) * r;
        all &= off(x, z, 0) & off(x, z, 0.26);
      }
    }
    if (all) continue;
    const l = runs.at(-1);
    if (l && l[0] + l[1] === s) l[1]++;
    else runs.push([s, 1]);
  }
  return runs;
}
