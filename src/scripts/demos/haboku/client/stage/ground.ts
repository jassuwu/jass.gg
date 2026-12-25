/** The strokes of the stage. Geometry is cached per stroke and rebuilt only when its chunks change. */
import type { BrushStroke, InkRenderer } from "../gfx/api.ts";
import { PAPER_COLOR, SUMI, VERMILION } from "../../shared/identity.ts";
import { strokePose } from "../../shared/levels/motion.ts";
import type { LevelDef, Pose, StrokeDef } from "../../shared/levels/types.ts";
import { hash } from "../../shared/rng.ts";
import { Mat } from "../../shared/types.ts";
import {
  STRAIGHT,
  TAU,
  catmull,
  clamp01,
  fbm1,
  lerp,
  noise1,
  pen,
  smooth,
} from "./ink.ts";
import type { Script } from "./script.ts";

/** Samples per chunk; the renderer smooths between them. */
const SUB = 2;

interface Mark extends BrushStroke {
  pts: Float32Array;
  n: number;
  alpha: number;
  boil: number;
  fray: number;
  frayTail: number;
  /** Points at levelT 0. `pts` is this same array while the stroke is at rest, else `live`. */
  rest: Float32Array;
  live: Float32Array | null;
  /** How close to falling off each point is, 0..1: it trembles that much. Null = not at all. */
  doom: Float32Array | null;
  /** Alpha before the intro fades it. */
  full: number;
}

interface Line {
  def: StrokeDef;
  index: number;
  segs: number;
  len: number;
  /** Arc length at each point. */
  s: Float32Array;
  /** Mean half-width. */
  r: number;
  /** Health step (see stepOf) of each chunk the geometry was built for. */
  seen: Uint8Array;
  /** Bodies first, then the details painted over them. */
  marks: Mark[];
  bodies: number;
  shaking: boolean;
  rich: boolean;
  /** Springs: how far the stroke is pushed in at (sagX, sagY), along (sagNX, sagNY), and how fast. */
  sag: number;
  sagV: number;
  sagX: number;
  sagY: number;
  sagNX: number;
  sagNY: number;
}

/** Hp in quarters, so a chunk that burns or crumbles tick by tick is not rebuilt every tick. */
const stepOf = (hp: number, full: number): number =>
  hp === 0
    ? 0
    : 1 + Math.min(3, Math.floor((hp / full) * 4)) + (hp >= full ? 1 : 0);

interface Look {
  color: number;
  alpha: number;
  /** Ink at the start of the stroke, how much of it is used up by the end of a long one, and the least an
   *  undamaged stroke may hold: people have to see where they can stand. */
  load: number;
  spend: number;
  floor: number;
  boil: number;
  /** Entry and exit: a loaded brush lands round and leaves ragged. */
  fray: number;
  tail: number;
}
const LOOK: Record<number, Look> = {
  [Mat.Solid]: {
    color: SUMI,
    alpha: 1,
    load: 1,
    spend: 0.22,
    floor: 0.7,
    boil: 0.1,
    fray: 0.04,
    tail: 0.3,
  },
  [Mat.OneWay]: {
    color: 0x201a15,
    alpha: 1,
    load: 0.84,
    spend: 0.2,
    floor: 0.62,
    boil: 0.14,
    fray: 0.15,
    tail: 0.55,
  },
  [Mat.Ice]: {
    color: 0x7b929d,
    alpha: 0.52,
    load: 0.88,
    spend: 0.1,
    floor: 0.7,
    boil: 0.06,
    fray: 0.04,
    tail: 0.1,
  },
  [Mat.Bounce]: {
    color: 0x2b2620,
    alpha: 1,
    load: 0.95,
    spend: 0.08,
    floor: 0.8,
    boil: 0.2,
    fray: 0.04,
    tail: 0.12,
  },
  [Mat.Deadly]: {
    color: VERMILION,
    alpha: 1,
    load: 1,
    spend: 0.12,
    floor: 0.8,
    boil: 0.5,
    fray: 0.04,
    tail: 0.35,
  },
  [Mat.Crumble]: {
    color: 0x2f2822,
    alpha: 0.96,
    load: 0.8,
    spend: 0.18,
    floor: 0.6,
    boil: 0.12,
    fray: 0.3,
    tail: 0.5,
  },
};
/** The title and the lobby are there to be looked at: every stroke freshly loaded. */
const RICH: Look = {
  color: SUMI,
  alpha: 1,
  load: 1,
  spend: 0.16,
  floor: 0.82,
  boil: 0.1,
  fray: 0.04,
  tail: 0.3,
};
const COLD = 0x33464f;
const FROST = 0xfaf8f2;

const pose: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };

const lookOf = (l: Line): Look =>
  l.rich ? RICH : (LOOK[l.def.mat] ?? LOOK[Mat.Solid]!);

function makeLine(def: StrokeDef, index: number, show: boolean): Line {
  const n = def.pts.length / 3;
  const s = new Float32Array(n);
  let r = def.pts[2]!;
  for (let i = 1; i < n; i++) {
    s[i] =
      s[i - 1]! +
      Math.hypot(
        def.pts[i * 3]! - def.pts[i * 3 - 3]!,
        def.pts[i * 3 + 1]! - def.pts[i * 3 - 2]!,
      );
    r += def.pts[i * 3 + 2]!;
  }
  const segs = Math.max(0, n - 1);
  const rich = show && (def.mat === Mat.Solid || def.mat === Mat.OneWay);
  return {
    def,
    index,
    rich,
    segs,
    len: s[n - 1]!,
    s,
    r: r / n,
    seen: new Uint8Array(segs),
    marks: [],
    bodies: 0,
    shaking: false,
    sag: 0,
    sagV: 0,
    sagX: 0,
    sagY: 0,
    sagNX: 0,
    sagNY: 1,
  };
}

function mark(
  pts: number[],
  color: number,
  seed: number,
  o: Partial<Mark>,
): Mark {
  const rest = Float32Array.from(pts);
  const full = o.alpha ?? 1;
  return {
    boil: 0.1,
    fray: 0.3,
    frayTail: o.fray ?? 0.3,
    opaque: false,
    layer: "mid",
    s0: 0,
    ...o,
    rest,
    live: null,
    doom: null,
    pts: rest,
    n: rest.length / 4,
    color,
    seed,
    alpha: full,
    full,
  };
}

/** Position, half-width, normal at arc length `at`, from the raw polyline. */
const spot = { x: 0, y: 0, r: 0, nx: 0, ny: 0 };
function locate(l: Line, at: number): typeof spot {
  const p = l.def.pts;
  let i = 1;
  while (i < l.segs && l.s[i]! < at) i++;
  const f = clamp01((at - l.s[i - 1]!) / (l.s[i]! - l.s[i - 1]! || 1));
  const o = i * 3;
  const dx = p[o]! - p[o - 3]!;
  const dy = p[o + 1]! - p[o - 2]!;
  const d = Math.hypot(dx, dy) || 1;
  spot.x = lerp(p[o - 3]!, p[o]!, f);
  spot.y = lerp(p[o - 2]!, p[o + 1]!, f);
  spot.r = lerp(p[o - 1]!, p[o + 2]!, f);
  spot.nx = -dy / d;
  spot.ny = dx / d;
  return spot;
}

/** Full rebuild of one stroke's marks from its surviving chunks. */
function build(l: Line, chunks: Uint8Array): void {
  const { def } = l;
  const look = lookOf(l);
  const p = def.pts;
  const seed = 101 + l.index * 37;
  const last = l.segs;
  const bodies: Mark[] = [];
  const over: Mark[] = [];
  l.shaking = false;
  for (let i = 0; i < last; i++)
    l.seen[i] = stepOf(chunks[def.chunk0 + i]!, def.hp);
  const health = (seg: number): number =>
    seg < 0 || seg >= last ? 0 : l.seen[seg]! / 5;
  const doomOf = (seg: number): number => {
    const h = health(seg);
    if (def.mat === Mat.Crumble) return h < 1 ? 1 - h * 0.7 : 0;
    return h > 0 && h < 0.3 ? 0.55 : 0;
  };

  for (let a = 0; a < last;) {
    if (health(a) <= 0) {
      a++;
      continue;
    }
    let b = a;
    while (b < last && health(b) > 0) b++;
    // Points a..b survive.
    const tornA = a > 0;
    const tornB = b < last;
    const pts: number[] = [];
    const doom: number[] = [];
    let shaky = false;
    const sA = l.s[a]!;
    const sB = l.s[b]!;
    for (let i = a; i < b; i++) {
      const i0 = Math.max(0, i - 1) * 3;
      const i1 = i * 3;
      const i2 = (i + 1) * 3;
      const i3 = Math.min(last, i + 2) * 3;
      const steps = i === b - 1 ? SUB + 1 : SUB;
      for (let k = 0; k < steps; k++) {
        const t = k / SUB;
        const at = lerp(l.s[i]!, l.s[i + 1]!, t);
        const h =
          t < 0.5
            ? lerp(
                (health(i - 1) || health(i)) + health(i),
                2 * health(i),
                t * 2,
              ) / 2
            : lerp(
                2 * health(i),
                health(i) + (health(i + 1) || health(i)),
                t * 2 - 1,
              ) / 2;
        // The brush runs out over the length of the stroke, unevenly, and only on strokes long enough to notice.
        const spent =
          look.spend * smooth(140, 900, at) +
          look.spend *
            0.5 *
            smooth(0.35, 1, at / l.len) *
            smooth(150, 420, l.len);
        let load =
          look.load - spent + fbm1(at / 150, seed) * 0.13 * (0.3 + spent * 2.5);
        load = Math.max(look.floor, load) * lerp(0.34, 1, clamp01(h * 1.15));
        if (tornA) load *= lerp(0.42, 1, smooth(0, 52, at - sA));
        if (tornB) load *= lerp(0.42, 1, smooth(0, 52, sB - at));
        const w =
          lerp(p[i1 + 2]!, p[i2 + 2]!, t) *
          (1 + noise1(at / 34, seed + 5) * 0.025);
        pts.push(
          catmull(p[i0]!, p[i1]!, p[i2]!, p[i3]!, t),
          catmull(p[i0 + 1]!, p[i1 + 1]!, p[i2 + 1]!, p[i3 + 1]!, t),
          w,
          clamp01(load),
        );
        doom.push(doomOf(i));
        if (doomOf(i) > 0) shaky = true;
      }
    }
    const body = mark(pts, look.color, seed, {
      alpha: look.alpha,
      boil: look.boil,
      s0: sA,
      fray: tornA ? 0.95 : look.fray,
      frayTail: tornB ? 0.95 : look.tail,
    });
    if (shaky) {
      body.doom = Float32Array.from(doom);
      l.shaking = true;
    }
    bodies.push(body);
    if (tornA) splinters(l, sA, -1, look, seed + a, over);
    if (tornB) splinters(l, sB, 1, look, seed + b + 50, over);
    texture(l, sA, sB, seed, over);
    for (let i = a; i < b; i++) {
      const h = health(i);
      if (h >= 1) continue;
      const from = over.length;
      cracks(l, l.s[i]!, l.s[i + 1]!, h < 0.5 ? 2 : 1, seed + i * 3, over);
      const d = doomOf(i);
      if (d > 0)
        for (let k = from; k < over.length; k++)
          over[k]!.doom = new Float32Array(over[k]!.n).fill(d);
    }
    a = b;
  }
  l.bodies = bodies.length;
  l.marks = bodies.concat(over);
}

/** Bristles left standing where the stroke was torn off. */
function splinters(
  l: Line,
  at: number,
  dir: number,
  look: Look,
  seed: number,
  out: Mark[],
): void {
  const c = locate(l, at + (dir < 0 ? 0.01 : -0.01));
  const { x, y, r, nx, ny } = c;
  const tx = ny * dir;
  const ty = -nx * dir;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const off = ((i + 0.5) / n) * 2 - 1 + (hash(seed, i) - 0.5) * 0.3;
    const reach = r * (0.35 + hash(seed, i + 9) * 0.85);
    const side = off * r * 0.86;
    const lean = (hash(seed, i + 20) - 0.5) * 0.5;
    const w = r * (0.045 + hash(seed, i + 30) * 0.075);
    const px = x + nx * side;
    const py = y + ny * side;
    out.push(
      mark(
        [
          px - tx * r * 2,
          py - ty * r * 2,
          w * 0.7,
          0.8,
          px - tx * r * 0.8,
          py - ty * r * 0.8,
          w,
          0.8,
          px + tx * reach * 0.35,
          py + ty * reach * 0.35,
          w * 0.9,
          0.62,
          px + tx * reach + nx * lean * reach,
          py + ty * reach + ny * lean * reach,
          w * 0.25,
          0.4,
        ],
        look.color,
        seed + i * 7,
        { alpha: look.alpha * 0.92, fray: 0.2, frayTail: 0.6, boil: look.boil },
      ),
    );
  }
}

/** Splits in the dried ink: jagged lines of bare paper running in from an edge, now and then forking. */
function cracks(
  l: Line,
  s0: number,
  s1: number,
  count: number,
  seed: number,
  out: Mark[],
): void {
  for (let i = 0; i < count; i++) {
    // Placed by index alone: more damage adds cracks, it does not shuffle the ones already there.
    const at = lerp(s0, s1, (0.5 + i * 0.382 + hash(seed, i) * 0.2) % 1);
    const c = locate(l, at);
    const from = hash(seed, i + 4) < 0.5 ? 1 : -1;
    const deep = 1 + hash(seed, i + 5) * 0.95;
    const wide = 1.5 + hash(seed, i + 6) * 1.3;
    const pts: number[] = [];
    const n = 3;
    let px = 0;
    let py = 0;
    let slip = 0;
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const side = from * (1.06 - f * deep) * c.r;
      if (k)
        slip += (k % 2 ? 1 : -1) * (hash(seed + k, i + 11) * 0.7 - 0.06) * c.r;
      const x = c.x + c.nx * side + c.ny * slip;
      const y = c.y + c.ny * side - c.nx * slip;
      const w = Math.max(0.4, lerp(wide, 0.35, f));
      if (k)
        for (const t of STRAIGHT)
          pts.push(lerp(px, x, t), lerp(py, y, t), w * lerp(1.15, 1, t), 0.95);
      if (k === 1 && hash(seed, i + 21) < 0.4) {
        const g = c.r * (0.35 + hash(seed, i + 22) * 0.4);
        const h = hash(seed, i + 23) < 0.5 ? 1 : -1;
        out.push(
          mark(
            [
              x,
              y,
              w * 0.8,
              0.9,
              x + c.ny * h * g * 0.6 - c.nx * from * g * 0.2,
              y - c.nx * h * g * 0.6 - c.ny * from * g * 0.2,
              w * 0.55,
              0.9,
              x + c.ny * h * g - c.nx * from * g * 0.7,
              y - c.nx * h * g - c.ny * from * g * 0.7,
              0.35,
              0.8,
            ],
            PAPER_COLOR,
            seed + i + 60,
            { opaque: true, alpha: 0.85, fray: 0, boil: 0.05 },
          ),
        );
      }
      px = x;
      py = y;
    }
    out.push(
      mark(pts, PAPER_COLOR, seed + i, {
        opaque: true,
        alpha: 0.88,
        fray: 0,
        boil: 0.05,
      }),
    );
  }
}

/** What tells one material from another. */
function texture(
  l: Line,
  sA: number,
  sB: number,
  seed: number,
  out: Mark[],
): void {
  const mat = l.def.mat;
  const len = sB - sA;
  if (mat === Mat.Crumble) {
    const n = Math.max(1, Math.round(len / 46));
    for (let i = 0; i < n; i++)
      cracks(
        l,
        sA + (len * i) / n,
        sA + (len * (i + 1)) / n,
        1,
        seed + i * 11,
        out,
      );
  } else if (mat === Mat.OneWay && !l.rich) {
    // 片ぼかし, the side-loaded brush: wet along the side you land on, dry underneath.
    let pts: number[] = [];
    const n = Math.max(3, Math.round(len / 30));
    const flush = (): void => {
      if (pts.length >= 12)
        out.push(
          mark(pts, 0x1f1a16, seed + 9 + out.length, {
            alpha: 0.9,
            fray: 0.5,
            boil: 0.14,
          }),
        );
      pts = [];
    };
    for (let i = 0; i <= n; i++) {
      const at = lerp(sA, sB, i / n);
      const c = locate(l, at);
      const up = c.ny > 0 ? -1 : 1;
      if (Math.abs(c.ny) < 0.55) {
        flush();
        continue;
      }
      const w =
        c.r *
        (0.2 + noise1(at / 70, seed) * 0.06) *
        Math.min(1, 0.35 + Math.min(at - sA, sB - at) / 40);
      pts.push(
        c.x + c.nx * up * (c.r - w),
        c.y + c.ny * up * (c.r - w),
        w,
        0.8 + noise1(at / 90, seed + 2) * 0.15,
      );
    }
    flush();
  } else if (mat === Mat.Ice) {
    // Meltwater dries to a dark line where it stops: heavier below, broken above.
    for (const side of [-1, 1]) {
      const c0 = locate(l, (sA + sB) / 2);
      const below = c0.ny * side > 0;
      const pts: number[] = [];
      const n = Math.max(3, Math.round(len / 28));
      for (let i = 0; i <= n; i++) {
        const c = locate(l, lerp(sA, sB, i / n));
        const w =
          (below ? 2.3 : 1.3) +
          noise1(i * 0.6, seed + side) * (below ? 1.1 : 0.7);
        const o = side * (c.r - w - 0.4);
        pts.push(
          c.x + c.nx * o,
          c.y + c.ny * o,
          Math.max(0.6, w),
          (below ? 0.66 : 0.46) + noise1(i * 0.5, seed) * 0.3,
        );
      }
      out.push(
        mark(pts, COLD, seed + side, {
          alpha: below ? 0.8 : 0.7,
          fray: 0.6,
          boil: 0.12,
        }),
      );
    }
    // Light glancing off it, slanted, in uneven groups.
    let at = sA + 22;
    for (let i = 0; at < sB - 16; i++) {
      const c = locate(l, at);
      const lean = c.r * 0.8;
      const reach = 0.35 + hash(seed, i) * 0.4;
      const w = 1.3 + hash(seed, i + 7) * 2.4;
      out.push(
        mark(
          [
            c.x - c.nx * c.r * reach - c.ny * lean * 0.5,
            c.y - c.ny * c.r * reach + c.nx * lean * 0.5,
            w * 0.4,
            0.8,
            c.x,
            c.y,
            w,
            0.85,
            c.x + c.nx * c.r * reach + c.ny * lean * 0.5,
            c.y + c.ny * c.r * reach - c.nx * lean * 0.5,
            w * 0.25,
            0.4,
          ],
          FROST,
          seed + i,
          { opaque: true, alpha: 0.72, fray: 0.4, boil: 0.1 },
        ),
      );
      at += hash(seed, i + 30) < 0.4 ? 13 : 50 + hash(seed, i + 31) * 60;
    }
  } else if (mat === Mat.Bounce) {
    // Springs: bursts of loops flung along the stroke by a loose wrist, each run swelling and dying away.
    let at = sA + l.r * 0.5;
    for (let g = 0; at < sB - l.r * 1.6; g++) {
      const turns = Math.min(
        3 + Math.floor(hash(seed, g) * 3),
        Math.floor((sB - l.r * 0.4 - at) / (l.r * 0.95)),
      );
      if (turns < 1) break;
      const pts: number[] = [];
      const per = 10;
      const total = turns * per + 3;
      let s = at;
      for (let i = 0; i <= total; i++) {
        const q = i / total;
        const th = (i / per) * TAU + Math.PI * 0.35;
        const size = 0.42 + 0.4 * Math.sin(Math.PI * (0.18 + q * 0.7));
        const pitch = l.r * (0.85 + 0.35 * q);
        s += pitch / per;
        const c = locate(
          l,
          Math.min(
            sB,
            Math.max(sA, s - Math.sin(th) * pitch * 0.5 * size * 1.5),
          ),
        );
        const o = Math.cos(th) * c.r * size * (c.ny > 0 ? 1 : -1);
        pts.push(
          c.x + c.nx * o,
          c.y + c.ny * o,
          (1.7 + 1.1 * Math.cos(th)) *
            Math.min(1, 0.4 + q * 4, (1 - q) * 5 + 0.25),
          0.85 - q * 0.3,
        );
      }
      out.push(
        mark(pts, PAPER_COLOR, seed + 3 + g, {
          opaque: true,
          alpha: 0.86,
          fray: 0.5,
          boil: 0.18,
        }),
      );
      at = s + l.r * (0.5 + hash(seed, g + 40) * 0.5);
    }
  } else if (mat === Mat.Deadly) {
    // It hangs in drips from whatever side is down.
    const n = Math.round(len / 90);
    for (let i = 0; i < n; i++) {
      const at = sA + (len * (i + 0.2 + hash(seed, i) * 0.6)) / n;
      const c = locate(l, at);
      const side = c.ny > 0 ? 1 : -1;
      if (Math.abs(c.ny) < 0.35) continue;
      const w = 2.4 + hash(seed, i + 3) * 3;
      const drop = 10 + hash(seed, i + 6) * 26;
      const x = c.x + c.nx * side * c.r * 0.8;
      const y = c.y + c.ny * side * c.r * 0.8;
      out.push(
        mark(
          [x, y, w * 1.5, 1, x, y + drop * 0.5, w * 0.7, 1, x, y + drop, w, 1],
          VERMILION,
          seed + i,
          { fray: 0, boil: 0.3 },
        ),
      );
    }
  }
}

/** Pose, tremble and spring, applied to every point of a mark. */
function deform(l: Line, m: Mark, time: number): void {
  const { rest, n, doom } = m;
  const pts = (m.live ??= new Float32Array(rest));
  m.pts = pts;
  const c = Math.cos(pose.rot);
  const s = Math.sin(pose.rot);
  const ox = pose.cx + pose.tx;
  const oy = pose.cy + pose.ty;
  const springy = l.sag !== 0;
  for (let i = 0, k = 0; i < n; i++, k += 4) {
    const dx = rest[k]! - pose.cx;
    const dy = rest[k + 1]! - pose.cy;
    let x = ox + dx * c - dy * s;
    let y = oy + dx * s + dy * c;
    if (doom !== null && doom[i]! > 0) {
      const a = doom[i]! * 3.4;
      x += Math.sin(time * 71 + rest[k]! * 0.05) * a * 0.6;
      y += Math.sin(time * 97 + rest[k]! * 0.09 + rest[k + 1]! * 0.05) * a;
    }
    if (springy) {
      const ex = x - l.sagX;
      const ey = y - l.sagY;
      const g = l.sag * Math.exp(-(ex * ex + ey * ey) / 16000);
      x += l.sagNX * g;
      y += l.sagNY * g;
    }
    pts[k] = x;
    pts[k + 1] = y;
  }
}

export interface Ground {
  update(dt: number): void;
  draw(
    r: InkRenderer,
    chunks: Uint8Array,
    levelT: number,
    time: number,
    written: number,
    script: Script,
  ): void;

  /** Somebody bounced off a spring at (x, y), thrown along (nx, ny) at speed v. */
  spring(x: number, y: number, nx: number, ny: number, v: number): void;
  /** Colour of the ink stroke k is made of. */
  colorOf(k: number): number;
  meanR: number;
}

export function makeGround(level: LevelDef): Ground {
  const lines = level.strokes.map((d, i) =>
    makeLine(d, i, level.pool === "title" || level.pool === "lobby"),
  );
  const springs = lines.filter((l) => l.def.mat === Mat.Bounce);

  const refresh = (l: Line, chunks: Uint8Array): void => {
    const c0 = l.def.chunk0;
    let same = l.marks.length > 0 || l.segs === 0;
    let alive = false;
    for (let i = 0; i < l.segs; i++) {
      const h = stepOf(chunks[c0 + i]!, l.def.hp);
      if (h) alive = true;
      if (h !== l.seen[i]) same = false;
    }
    if (!same && (alive || l.marks.length)) build(l, chunks);
  };

  const place = (l: Line, levelT: number, time: number): void => {
    if (!l.def.motion && !l.shaking && l.sag === 0) {
      for (const m of l.marks) m.pts = m.rest;
      return;
    }
    strokePose(l.def.motion, levelT, pose);
    for (const m of l.marks) deform(l, m, time);
  };

  /** The stroke being written right now: everything up to the tip, still swollen with ink. */
  const partial = (
    r: InkRenderer,
    l: Line,
    reach: number,
    press: number,
  ): void => {
    const body = l.marks[0];
    if (!body) return;
    const p = body.pts;
    const n = body.n;
    const step = l.len / Math.max(1, n - 1);
    const at = Math.max(1, reach);
    pen.start();
    let s = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      if (i) s += Math.hypot(p[k]! - p[k - 4]!, p[k + 1]! - p[k - 3]!);
      const end = s >= at;
      const f = end && i ? clamp01(1 - (s - at) / step) : 1;
      const x = end && i ? lerp(p[k - 4]!, p[k]!, f) : p[k]!;
      const y = end && i ? lerp(p[k - 3]!, p[k + 1]!, f) : p[k + 1]!;
      const w = p[k + 2]! * lerp(0.3, 1, press);
      // Rounded by hand: the wet belly of the brush, not a cut-off ribbon.
      const back = Math.max(0, at - Math.min(s, at));
      const belly = Math.sqrt(clamp01((back + w * 0.35) / (w * 1.1)));
      pen.to(
        x,
        y,
        w * lerp(belly, 1, 0.25),
        lerp(1, p[k + 3]!, smooth(0, 260, back)),
      );
      if (end && i) break;
    }
    if (n)
      pen.draw(
        r,
        body.color,
        body.seed,
        body.full,
        "mid",
        body.boil,
        body.fray,
        false,
        0.1,
      );
  };

  return {
    meanR: lines.reduce((a, l) => a + l.r, 0) / (lines.length || 1),
    colorOf: (k) => (lines[k] ? lookOf(lines[k]).color : SUMI),
    spring(x, y, nx, ny, v) {
      let hit: Line | null = null;
      let best = 130 * 130;
      for (const l of springs) {
        for (const m of l.marks) {
          for (let k = 0; k < m.n * 4; k += 4) {
            const d = (m.pts[k]! - x) ** 2 + (m.pts[k + 1]! - y) ** 2;
            if (d < best) {
              best = d;
              hit = l;
            }
          }
        }
      }
      if (!hit) return;
      const d = Math.hypot(nx, ny) || 1;
      hit.sagX = x;
      hit.sagY = y;
      hit.sagNX = nx / d;
      hit.sagNY = ny / d;
      hit.sagV = -Math.min(1100, 300 + v * 0.6);
    },
    update(dt) {
      const h = Math.min(dt, 1 / 30) / 2;
      for (const l of springs) {
        if (l.sag === 0 && l.sagV === 0) continue;
        for (let i = 0; i < 2; i++) {
          l.sagV += (-l.sag * 1500 - l.sagV * 9) * h;
          l.sag += l.sagV * h;
        }
        if (Math.abs(l.sag) < 0.05 && Math.abs(l.sagV) < 1) l.sag = l.sagV = 0;
      }
    },
    draw(r, chunks, levelT, time, written, script) {
      for (let k = 0; k < lines.length; k++) {
        const l = lines[k]!;
        const reach = written >= 1 ? Infinity : script.reach(k, written);
        if (reach < 0) continue;
        refresh(l, chunks);
        place(l, levelT, time);
        if (reach !== Infinity) {
          partial(r, l, reach, script.press(k, written));
          continue;
        }
        const dry = written >= 1 ? 1 : clamp01(script.since(k, written) / 0.05);
        for (let i = 0; i < l.marks.length; i++) {
          const m = l.marks[i]!;
          m.alpha = i < l.bodies ? m.full : m.full * dry;
          r.draw(m);
        }
      }
    },
  };
}
