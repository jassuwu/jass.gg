/** The hand: when the brush is where while it writes the stage, as a function of `written` 0..1. */
import { applyPose, strokePose } from "../../shared/levels/motion.ts";
import type { LevelDef, Pose } from "../../shared/levels/types.ts";
import { clamp01, lerp, smooth } from "./ink.ts";

interface Line {
  /** Arc length at each point of the stroke. */
  s: Float32Array;
  /** Time at which the tip passes each point. */
  t: Float32Array;
  /** Brush touches down at t0 and leaves the paper at t1. */
  t0: number;
  t1: number;
}

export interface Tip {
  x: number;
  y: number;
  /** 0 = in the air, 1 = pressed flat. */
  down: number;
  /** Height above the paper, 0 = touching, 1 = carried. */
  up: number;
  /** Direction of travel. */
  dx: number;
  dy: number;
  /** Brush half-width under it. */
  r: number;
}

export interface Script {
  /** Arc length written of stroke k; Infinity when finished, -1 when not begun. */
  reach(k: number, written: number): number;
  /** How far the brush has been pressed down at the head of stroke k, 0..1. */
  press(k: number, written: number): number;
  /** How long ago stroke k was finished, in units of `written` (negative before that). */
  since(k: number, written: number): number;
  /** Strokes on the move are written where they are at `levelT`, not where they were designed. */
  tip(written: number, levelT: number, out: Tip): boolean;
}

export function makeScript(level: LevelDef): Script {
  const lines: Line[] = [];
  const START = 0.03;
  let clock = 0;
  let px = NaN;
  let py = NaN;
  for (const d of level.strokes) {
    const p = d.pts;
    const n = p.length / 3;
    const s = new Float32Array(n);
    const t = new Float32Array(n);
    let rMax = 0;
    for (let i = 0; i < n; i++) {
      rMax = Math.max(rMax, p[i * 3 + 2]!);
      if (i)
        s[i] =
          s[i - 1]! +
          Math.hypot(p[i * 3]! - p[i * 3 - 3]!, p[i * 3 + 1]! - p[i * 3 - 2]!);
    }
    const len = s[n - 1]! || 1;
    // Lift and carry the brush to the next stroke.
    if (!Number.isNaN(px))
      clock += 5 + Math.sqrt(Math.hypot(p[0]! - px, p[1]! - py)) * 0.42;
    const t0 = clock;
    clock += 5; // press
    t[0] = clock;
    // Long strokes are written with the whole arm: faster, but not proportionally.
    const speed = 7 * (len / 300) ** 0.42;
    const flick = p[n * 3 - 1]! < rMax * 0.5;
    for (let i = 1; i < n; i++) {
      const mid = (s[i]! + s[i - 1]!) / 2;
      let v = 0.35 + 0.65 * smooth(0, 70, mid);
      const rest = len - mid;
      v *= flick
        ? 1 + 0.7 * smooth(160, 0, rest)
        : 0.4 + 0.6 * smooth(0, 90, rest);
      if (i + 1 < n) {
        const ax = p[i * 3]! - p[i * 3 - 3]!;
        const ay = p[i * 3 + 1]! - p[i * 3 - 2]!;
        const bx = p[i * 3 + 3]! - p[i * 3]!;
        const by = p[i * 3 + 4]! - p[i * 3 + 1]!;
        const cos =
          (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
        v *= lerp(0.3, 1, clamp01((cos - 0.2) / 0.75));
      }
      clock += (s[i]! - s[i - 1]!) / (speed * v);
      t[i] = clock;
    }
    clock += flick ? 0.5 : 4; // stop, settle
    lines.push({ s, t, t0, t1: clock });
    px = p[n * 3 - 3]!;
    py = p[n * 3 - 2]!;
  }
  const scale = (1 - START - 0.03) / (clock || 1);
  for (const l of lines) {
    l.t0 = START + l.t0 * scale;
    l.t1 = START + l.t1 * scale;
    for (let i = 0; i < l.t.length; i++) l.t[i] = START + l.t[i]! * scale;
  }

  const reachOf = (l: Line, w: number): number => {
    const { s, t } = l;
    if (w <= t[0]!) return 0;
    let i = 1;
    while (i < t.length && t[i]! < w) i++;
    if (i >= t.length) return s[s.length - 1]!;
    return lerp(s[i - 1]!, s[i]!, (w - t[i - 1]!) / (t[i]! - t[i - 1]! || 1));
  };

  const pose: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 0 };
  const posed = (
    k: number,
    x: number,
    y: number,
    levelT: number,
    out: { x: number; y: number },
  ): void => {
    strokePose(level.strokes[k]!.motion, levelT, pose);
    applyPose(pose, x, y, out);
  };

  return {
    reach(k, w) {
      const l = lines[k]!;
      if (w >= l.t1) return Infinity;
      return w < l.t0 ? -1 : reachOf(l, w);
    },
    press: (k, w) => smooth(lines[k]!.t0, lines[k]!.t[0]!, w),
    since: (k, w) => w - lines[k]!.t1,
    tip(w, levelT, out) {
      if (!lines.length || w <= 0 || w >= 1) return false;
      let k = 0;
      while (k < lines.length && w >= lines[k]!.t1) k++;
      if (k < lines.length && w >= lines[k]!.t0) {
        const l = lines[k]!;
        const p = level.strokes[k]!.pts;
        const s = reachOf(l, w);
        let i = 1;
        while (i < l.s.length - 1 && l.s[i]! < s) i++;
        const f = clamp01((s - l.s[i - 1]!) / (l.s[i]! - l.s[i - 1]! || 1));
        const o = i * 3;
        out.x = lerp(p[o - 3]!, p[o]!, f);
        out.y = lerp(p[o - 2]!, p[o + 1]!, f);
        out.r = lerp(p[o - 1]!, p[o + 2]!, f);
        const dx = p[o]! - p[o - 3]!;
        const dy = p[o + 1]! - p[o - 2]!;
        const d = Math.hypot(dx, dy) || 1;
        posed(k, out.x, out.y, levelT, out);
        const cos = Math.cos(pose.rot);
        const sin = Math.sin(pose.rot);
        out.dx = (dx * cos - dy * sin) / d;
        out.dy = (dx * sin + dy * cos) / d;
        const press = smooth(l.t0, l.t[0]!, w);
        const lift = 1 - 0.5 * smooth(l.t[l.t.length - 1]!, l.t1, w);
        out.down = 0.25 + 0.75 * press * lift;
        out.up = 0;
        return true;
      }
      // In the air: from the end of stroke k-1 to the start of stroke k.
      const first = k === 0;
      const last = k === lines.length;
      const from = level.strokes[first ? 0 : k - 1]!.pts;
      const to = level.strokes[last ? k - 1 : k]!.pts;
      const e = from.length - 3;
      // It comes in from above the sheet, and leaves the same way.
      posed(first ? 0 : k - 1, from[e]!, from[e + 1]!, levelT, a);
      posed(last ? k - 1 : k, to[0]!, to[1]!, levelT, b);
      const ax = first ? b.x + 260 : a.x;
      const ay = first ? b.y - 900 : a.y;
      const bx = last ? ax + 160 : b.x;
      const by = last ? ay - 260 : b.y;
      const f = smooth(
        first ? 0 : lines[k - 1]!.t1,
        last ? 1 : lines[k]!.t0,
        w,
      );
      const d = Math.hypot(bx - ax, by - ay) || 1;
      out.x = lerp(ax, bx, f);
      out.y = lerp(ay, by, f) - Math.sin(Math.PI * f) * d * 0.1;
      out.r = lerp(
        first ? to[2]! : from[e + 2]!,
        last ? from[e + 2]! : to[2]!,
        f,
      );
      out.dx = (bx - ax) / d;
      out.dy = (by - ay) / d;
      out.down = 0;
      // It is back on the paper exactly when the next stroke starts to bleed.
      out.up =
        (first ? 1 : smooth(0, 0.35, f)) * (last ? 1 : smooth(1, 0.65, f));
      return true;
    },
  };
}
