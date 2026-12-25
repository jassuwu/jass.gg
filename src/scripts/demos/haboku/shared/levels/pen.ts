/** Tools for drawing stages: brush paths in, evenly chunked strokes out. */
import { BODY_R, CHUNK_LEN } from "../constants.ts";
import { glyph } from "../kanji/index.ts";
import { Mat, type MatId } from "../types.ts";
import { applyPose, invertPose, strokePose } from "./motion.ts";
import type { HazardDef, LevelDef, Motion, Pose, StrokeDef } from "./types.ts";
import { TEXT, type LevelId } from "./text.ts";

/** Dense flat x,y,r. */
export type Path = number[];
type XY = readonly [number, number];

const clamp = (v: number, a: number, b: number): number =>
  v < a ? a : v > b ? b : v;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const bell = (d: number, r: number): number => Math.exp(-(d * d) / (r * r));

export interface PenOpts {
  /** Brush half-width at full pressure. Default 29. */
  R?: number;
  /** thin = slips onto the paper (捺, dots). Default press. */
  start?: "press" | "thin";
  /** stop = 止め, taper = 払い, hook = 跳ね (the last piece is the flick), foot = 捺. Default stop. */
  end?: "stop" | "taper" | "hook" | "foot";
  /** Lower bound on r, so a stroke that must carry people never gets too thin. Default 7. */
  min?: number;
}

/**
 * Pull a brush through `pieces`. Each piece is a smooth curve through its points; where one
 * piece ends and the next begins the brush stops and turns, so there is a hard corner.
 */
export function pen(pieces: readonly (readonly XY[])[], o: PenOpts = {}): Path {
  const R = o.R ?? 29;
  const p: XY[] = [];
  const corner: number[] = [];
  for (const piece of pieces) {
    if (p.length) corner.push(p.length - 1);
    const at = (i: number): XY => piece[clamp(i, 0, piece.length - 1)]!;
    for (let i = 0; i < piece.length - 1; i++) {
      const a = at(i - 1),
        b = at(i),
        c = at(i + 1),
        d = at(i + 2);
      const n = Math.max(
        2,
        Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 6),
      );
      for (let k = p.length && !(i === 0 && !p.length) ? 1 : 0; k <= n; k++) {
        const t = k / n;
        p.push([
          hermite(a[0], b[0], c[0], d[0], t),
          hermite(a[1], b[1], c[1], d[1], t),
        ]);
      }
    }
  }
  const s = lengths(p);
  const L = s[s.length - 1]!;
  const marks = [0, ...corner.map((i) => s[i]!), L];
  const last = marks[marks.length - 2]!;
  const out: Path = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 8)]!,
      b = p[Math.min(p.length - 1, i + 8)]!;
    const steep =
      Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    let w = lerp(0.6, 0.8, steep);
    const at = s[i]!,
      t = at / L;
    if (o.start === "thin")
      w = lerp(0.36, w * 1.12, clamp(at / Math.min(L, 420), 0, 1) ** 0.8);
    else w = Math.max(w, lerp(w, 0.93, bell(at, 90)));
    for (let c = 1; c < marks.length - 1; c++)
      w = Math.max(w, lerp(w, 0.96, bell(at - marks[c]!, 70)));
    const end = o.end ?? "stop";
    if (end === "stop") w = Math.max(w, lerp(w, 0.92, bell(L - at, 80)));
    else if (end === "taper") {
      const u = clamp((at - last) / (L - last), 0, 1);
      if (u > 0.45) w *= (1 - (u - 0.45) / 0.55) ** 0.75;
    } else if (end === "hook") {
      if (at > last) w = lerp(0.95, 0.1, ((at - last) / (L - last)) ** 0.8);
    } else {
      w =
        t < 0.76
          ? lerp(0.4, 1, (t / 0.76) ** 1.1)
          : lerp(1, 0.12, (t - 0.76) / 0.24);
    }
    out.push(p[i]![0], p[i]![1], Math.max(o.min ?? 7, w * R));
  }
  return out;
}

/** Uniform Catmull-Rom. */
function hermite(
  a: number,
  b: number,
  c: number,
  d: number,
  t: number,
): number {
  const m0 = (c - a) / 2,
    m1 = (d - b) / 2,
    t2 = t * t,
    t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * b +
    (t3 - 2 * t2 + t) * m0 +
    (-2 * t3 + 3 * t2) * c +
    (t3 - t2) * m1
  );
}

/** A 点: short, fat, starts on its tip. */
export function dot(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  R = 30,
): Path {
  const n = 8;
  const out: Path = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(
      lerp(x0, x1, t),
      lerp(y0, y1, t),
      R *
        (t < 0.65
          ? lerp(0.42, 1, Math.sin((t / 0.65) * Math.PI * 0.5))
          : lerp(1, 0.86, (t - 0.65) / 0.35)),
    );
  }
  return out;
}

/** Share `a` to `b` of a path's length, so one brush stroke can be two kinds of ink without lifting the brush. */
export function part(path: Path, a: number, b: number): Path {
  const p: XY[] = [];
  for (let i = 0; i < path.length; i += 3) p.push([path[i]!, path[i + 1]!]);
  const s = lengths(p);
  const L = s[s.length - 1]!;
  const out: Path = [];
  for (let i = 0; i < p.length; i++)
    if (s[i]! >= a * L - 1e-6 && s[i]! <= b * L + 1e-6)
      out.push(...path.slice(i * 3, i * 3 + 3));
  return out;
}

/**
 * Upright strokes stop people. Where one has to let them by, the brush runs dry: solid ink down to share
 * `at` of its length, and from there a one-way thread that anybody can see through and walk through.
 */
export function dry(
  path: Path,
  at: number,
  r = 9,
): [solid: Path, thread: Path] {
  const thread = part(path, at, 1);
  let run = 0;
  for (let i = 0; i < thread.length; i += 3) {
    if (i)
      run += Math.hypot(
        thread[i]! - thread[i - 3]!,
        thread[i + 1]! - thread[i - 2]!,
      );
    thread[i + 2] = Math.min(
      thread[i + 2]!,
      lerp(thread[i + 2]!, r, clamp(run / 90, 0, 1)),
    );
  }
  return [part(path, 0, at), thread];
}

/** Piecewise-linear map from glyph space (0..1) to world units: pairs of [glyph, world]. */
export type Warp = readonly XY[];
const warp = (m: Warp, v: number): number => {
  let i = 0;
  while (i < m.length - 2 && v > m[i + 1]![0]) i++;
  const [a, A] = m[i]!,
    [b, B] = m[i + 1]!;
  return A + ((v - a) / (b - a)) * (B - A);
};

/** Stroke `i` of a real character, stretched over the arena. */
export function trace(
  ch: string,
  i: number,
  mx: Warp,
  my: Warp,
  o: { R?: number; min?: number } = {},
): Path {
  const g = glyph(ch)!;
  let top = 0;
  for (const s of g.strokes)
    for (let k = 2; k < s.length; k += 3) top = Math.max(top, s[k]!);
  const src = g.strokes[i]!;
  const out: Path = [];
  for (let k = 0; k < src.length; k += 3) {
    out.push(
      warp(mx, src[k]!),
      warp(my, src[k + 1]!),
      Math.max(o.min ?? 7, (src[k + 2]! / top) * (o.R ?? 29)),
    );
  }
  return out;
}

function lengths(p: readonly XY[]): number[] {
  const s = [0];
  for (let i = 1; i < p.length; i++)
    s.push(
      s[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]),
    );
  return s;
}

/** Cut a path into segments of about `len`, keeping corners exactly where they were drawn. */
export function chunked(path: Path, len = CHUNK_LEN): number[] {
  const n = path.length / 3;
  const p: XY[] = Array.from({ length: n }, (_, i) => [
    path[i * 3]!,
    path[i * 3 + 1]!,
  ]);
  const s = lengths(p);
  const cuts = [0];
  const reach = 26;
  const turn = (i: number): number => {
    let a = i,
      b = i;
    while (a > 0 && s[i]! - s[a]! < reach) a--;
    while (b < n - 1 && s[b]! - s[i]! < reach) b++;
    if (a === i || b === i) return 0;
    const d = Math.abs(
      Math.atan2(p[b]![1] - p[i]![1], p[b]![0] - p[i]![0]) -
        Math.atan2(p[i]![1] - p[a]![1], p[i]![0] - p[a]![0]),
    );
    return d > Math.PI ? 2 * Math.PI - d : d;
  };
  for (let i = 1; i < n - 1; i++) {
    const t = turn(i);
    if (
      t < 0.7 ||
      s[i]! - s[cuts[cuts.length - 1]!]! < len * 0.7 ||
      s[n - 1]! - s[i]! < len * 0.7
    )
      continue;
    let peak = true;
    for (let k = i - 1; k >= 0 && s[i]! - s[k]! < reach; k--)
      if (turn(k) >= t) peak = false;
    for (let k = i + 1; k < n && s[k]! - s[i]! < reach; k++)
      if (turn(k) > t) peak = false;
    if (peak) cuts.push(i);
  }
  cuts.push(n - 1);
  const out: number[] = [];
  for (let c = 0; c < cuts.length - 1; c++) {
    const a = s[cuts[c]!]!,
      b = s[cuts[c + 1]!]!;
    const m = Math.max(1, Math.round((b - a) / len));
    let j = cuts[c]!;
    for (let k = c ? 1 : 0; k <= m; k++) {
      const at = a + ((b - a) * k) / m;
      while (j < n - 2 && s[j + 1]! < at) j++;
      const t = clamp((at - s[j]!) / (s[j + 1]! - s[j]! || 1), 0, 1);
      for (let q = 0; q < 3; q++)
        out.push(
          Math.round(lerp(path[j * 3 + q]!, path[j * 3 + 3 + q]!, t) * 10) / 10,
        );
    }
  }
  return out;
}

// ------------------------------------------------------------------ stages

export interface Ink {
  path: Path;
  mat?: MatId;
  /** Hp per chunk. Defaults by material. */
  hp?: number;
  motion?: Motion;
  chunk?: number;
}

/** Bombs do up to 90. */
export const HP: Record<MatId, number> = {
  [Mat.Solid]: 110,
  [Mat.OneWay]: 60,
  [Mat.Ice]: 70,
  [Mat.Bounce]: 160,
  [Mat.Deadly]: 255,
  [Mat.Crumble]: 40,
};

export interface StageSpec {
  pool?: LevelDef["pool"];
  backdrop: LevelDef["backdrop"];
  gravity?: number;
  hazards?: HazardDef[];
  strokes: Ink[];
  /** [x, y]: each is dropped straight down onto the first stroke below y. */
  spawns: [number, number][];
  drops: [number, number][];
}

const pose: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
const q = { x: 0, y: 0 };

export function stage(id: LevelId, spec: StageSpec): LevelDef {
  const text = TEXT[id];
  let chunk0 = 0;
  const strokes: StrokeDef[] = spec.strokes.map((k) => {
    const mat = k.mat ?? Mat.Solid;
    const pts = chunked(k.path, k.chunk);
    if (k.motion) {
      // Paths are drawn where the stroke is when the round starts, whatever its phase.
      strokePose(k.motion, 0, pose);
      for (let i = 0; i < pts.length; i += 3) {
        invertPose(pose, pts[i]!, pts[i + 1]!, q);
        pts[i] = q.x;
        pts[i + 1] = q.y;
      }
    }
    const s: StrokeDef = { pts, mat, chunk0, hp: k.hp ?? HP[mat] };
    if (k.motion) s.motion = k.motion;
    chunk0 += pts.length / 3 - 1;
    return s;
  });
  return {
    id,
    kanji: text.kanji,
    romaji: text.romaji,
    meaning: text.meaning,
    haiku: { jp: text.jp, en: text.en },
    strokes,
    chunkCount: chunk0,
    spawns: spec.spawns.map(([x, y]) => [x, settle(strokes, x, y)]),
    drops: spec.drops,
    hazards: spec.hazards ?? [],
    gravity: spec.gravity ?? 1,
    backdrop: spec.backdrop,
    pool: spec.pool ?? "normal",
  };
}

/** First surface at or below y0 for a foot at x, at levelT 0. */
export function settle(
  strokes: readonly StrokeDef[],
  x: number,
  y0: number,
): number {
  let best = Infinity;
  for (const s of strokes) {
    if (s.mat === Mat.Deadly) continue;
    strokePose(s.motion, 0, pose);
    let px = 0,
      py = 0;
    for (let i = 0; i < s.pts.length; i += 3) {
      applyPose(pose, s.pts[i]!, s.pts[i + 1]!, q);
      const r = s.pts[i + 2]!;
      if (i) {
        for (let k = 0; k <= 16; k++) {
          const t = k / 16;
          const cx = lerp(px, q.x, t),
            cy = lerp(py, q.y, t),
            cr = lerp(s.pts[i - 1]!, r, t);
          // Where the round of the feet comes to rest, which on a slope is above the ink at x.
          const d = cx - x,
            reach = cr + BODY_R;
          if (Math.abs(d) >= reach * 0.8) continue;
          const top = cy - Math.sqrt(reach * reach - d * d) + BODY_R;
          if (top >= y0 && top < best) best = top;
        }
      }
      px = q.x;
      py = q.y;
    }
  }
  // No ground: leave it in the air. tests/levels.test.ts fails on that.
  return best === Infinity ? y0 : Math.round(best * 10) / 10;
}
