/** What limbs and corpses can stand on: the stage strokes that still exist, posed for this instant. */
import {
  applyPose,
  invertPose,
  strokePose,
} from "../../shared/levels/motion.ts";
import type { LevelDef, Pose, StrokeDef } from "../../shared/levels/types.ts";
import { Mat, type World } from "../../shared/types.ts";
import type { Pt } from "./math.ts";

interface Posed {
  def: StrokeDef;
  now: Pose;
  was: Pose;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Hit {
  /** Outward normal, penetration depth, and how far the surface itself moved since last frame. */
  nx: number;
  ny: number;
  depth: number;
  mx: number;
  my: number;
}

export interface Ground {
  sync(w: World): void;
  /** Height of the first surface under (x, y) no further than `drop` below, or NaN. */
  floor(x: number, y: number, drop: number): number;
  /** Deepest overlap of a circle with the stage. `fromY` = where it was, for one-way strokes. */
  touch(x: number, y: number, r: number, fromY: number, hit: Hit): boolean;
  /** How far stroke `i` moved this point since the last sync. */
  carry(i: number, x: number, y: number, out: Pt): void;
  /** Stroke-local to world. */
  toWorld(i: number, x: number, y: number, out: Pt): void;
  /** Rotation of a stroke right now. */
  rot(i: number): number;
  readonly gravity: number;
  /** Bumped whenever a chunk disappears or anything moves, so sleepers can wake. */
  readonly version: number;
}

const pose = (): Pose => ({ cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 });
const copy = (a: Pose, b: Pose) => {
  a.cx = b.cx;
  a.cy = b.cy;
  a.rot = b.rot;
  a.tx = b.tx;
  a.ty = b.ty;
};

export function createGround(levels: readonly LevelDef[]): Ground {
  let world: World | null = null;
  let level = -1;
  let strokes: Posed[] = [];
  let moving = false;
  let alive = -1;
  let version = 0;
  const q: Pt = { x: 0, y: 0 };
  const q2: Pt = { x: 0, y: 0 };

  function enter(def: LevelDef | undefined, t: number): void {
    strokes = (def?.strokes ?? []).map((s) => {
      const p: Posed = {
        def: s,
        now: strokePose(s.motion, t, pose()),
        was: pose(),
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
      };
      copy(p.was, p.now);
      return p;
    });
    moving = strokes.some((s) => s.def.motion);
    version++;
  }

  function bounds(s: Posed): void {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const p = s.def.pts;
    for (let i = 0; i < p.length; i += 3) {
      applyPose(s.now, p[i]!, p[i + 1]!, q);
      const r = p[i + 2]!;
      if (q.x - r < x0) x0 = q.x - r;
      if (q.x + r > x1) x1 = q.x + r;
      if (q.y - r < y0) y0 = q.y - r;
      if (q.y + r > y1) y1 = q.y + r;
    }
    s.x0 = x0;
    s.y0 = y0;
    s.x1 = x1;
    s.y1 = y1;
  }

  /** Signed distance to one tapered segment, with the gradient left in gx, gy. */
  let gx = 0;
  let gy = 0;
  function seg(
    px: number,
    py: number,
    ax: number,
    ay: number,
    ar: number,
    bx: number,
    by: number,
    br: number,
  ): number {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    gx = px - ax - dx * t;
    gy = py - ay - dy * t;
    const d = Math.hypot(gx, gy);
    if (d > 1e-4) {
      gx /= d;
      gy /= d;
    } else {
      gx = 0;
      gy = -1;
    }
    return d - ar - (br - ar) * t;
  }

  /** Distance from a world point to the nearest solid thing. */
  function dist(x: number, y: number): number {
    let best = 60;
    for (const s of strokes) {
      if (
        x < s.x0 - best ||
        x > s.x1 + best ||
        y < s.y0 - best ||
        y > s.y1 + best
      )
        continue;
      invertPose(s.now, x, y, q);
      const p = s.def.pts;
      const c = s.def.chunk0;
      for (let i = 0; i < p.length - 3; i += 3) {
        if (world!.chunks[c + i / 3] === 0) continue;
        const d = seg(
          q.x,
          q.y,
          p[i]!,
          p[i + 1]!,
          p[i + 2]!,
          p[i + 3]!,
          p[i + 4]!,
          p[i + 5]!,
        );
        if (d < best) best = d;
      }
    }
    for (const s of world!.paint) {
      const d = seg(x, y, s.x1, s.y1, s.r, s.x2, s.y2, s.r);
      if (d < best) best = d;
    }
    return best;
  }

  return {
    get gravity() {
      return levels[level]?.gravity ?? 1;
    },
    get version() {
      return version;
    },
    sync(w) {
      world = w;
      if (
        w.level !== level ||
        strokes.length !== (levels[w.level]?.strokes.length ?? 0)
      ) {
        level = w.level;
        enter(levels[level], w.levelT);
        for (const s of strokes) bounds(s);
      } else if (moving) {
        for (const s of strokes) {
          if (!s.def.motion) continue;
          copy(s.was, s.now);
          strokePose(s.def.motion, w.levelT, s.now);
          bounds(s);
        }
        version++;
      }
      let n = w.paint.length * 1000;
      for (let i = 0; i < w.chunks.length; i++) if (w.chunks[i]) n++;
      if (n !== alive) {
        alive = n;
        version++;
      }
    },
    floor(x, y, drop) {
      if (!world) return NaN;
      let at = y;
      const end = y + drop;
      for (let i = 0; i < 24; i++) {
        const d = dist(x, at);
        if (d < 0.4) return i === 0 ? NaN : at;
        at += d;
        if (at > end) return NaN;
      }
      return at;
    },
    touch(x, y, r, fromY, hit) {
      if (!world) return false;
      hit.depth = 0;
      for (const s of strokes) {
        if (x < s.x0 - r || x > s.x1 + r || y < s.y0 - r || y > s.y1 + r)
          continue;
        invertPose(s.now, x, y, q);
        const p = s.def.pts;
        const c = s.def.chunk0;
        for (let i = 0; i < p.length - 3; i += 3) {
          // Ragdolls ask this thousands of times a frame: most segments can be refused by their box.
          const fat = r + Math.max(p[i + 2]!, p[i + 5]!);
          const ax = p[i]!;
          const bx = p[i + 3]!;
          if (
            q.x < (ax < bx ? ax : bx) - fat ||
            q.x > (ax > bx ? ax : bx) + fat
          )
            continue;
          const ay = p[i + 1]!;
          const by = p[i + 4]!;
          if (
            q.y < (ay < by ? ay : by) - fat ||
            q.y > (ay > by ? ay : by) + fat
          )
            continue;
          if (world.chunks[c + i / 3] === 0) continue;
          const d =
            r -
            seg(
              q.x,
              q.y,
              p[i]!,
              p[i + 1]!,
              p[i + 2]!,
              p[i + 3]!,
              p[i + 4]!,
              p[i + 5]!,
            );
          if (d <= hit.depth) continue;
          const cs = Math.cos(s.now.rot);
          const sn = Math.sin(s.now.rot);
          const nx = gx * cs - gy * sn;
          const ny = gx * sn + gy * cs;
          // One-way strokes only catch what comes from above.
          if (
            s.def.mat === Mat.OneWay &&
            (ny > -0.35 || fromY > y - ny * d + 3)
          )
            continue;
          hit.depth = d;
          hit.nx = nx;
          hit.ny = ny;
          hit.mx = hit.my = 0;
          if (s.def.motion) {
            applyPose(s.was, q.x, q.y, q2);
            hit.mx = x - q2.x;
            hit.my = y - q2.y;
          }
        }
      }
      for (const s of world.paint) {
        const d = r - seg(x, y, s.x1, s.y1, s.r, s.x2, s.y2, s.r);
        if (d <= hit.depth) continue;
        hit.depth = d;
        hit.nx = gx;
        hit.ny = gy;
        hit.mx = hit.my = 0;
      }
      return hit.depth > 0;
    },
    carry(i, x, y, out) {
      const s = strokes[i];
      out.x = out.y = 0;
      if (!s?.def.motion) return;
      invertPose(s.was, x, y, q);
      applyPose(s.now, q.x, q.y, out);
      out.x -= x;
      out.y -= y;
    },
    toWorld(i, x, y, out) {
      const s = strokes[i];
      if (s) applyPose(s.now, x, y, out);
      else {
        out.x = x;
        out.y = y;
      }
    },
    rot: (i) => strokes[i]?.now.rot ?? 0,
  };
}
