/** haboku's own camera, with a frame for a tall window. One camera: keeps the living in frame, never shows more desk than it must, leans into kills. */
import { ARENA_H, ARENA_W, PAPER } from "../../shared/constants.ts";
import { LEVELS } from "../../shared/levels/index.ts";
import { Phase, type World } from "../../shared/types.ts";
import type { Camera } from "../gfx/api.ts";

export interface CameraRig {
  readonly cam: Camera;
  update(w: World, vw: number, vh: number, dt: number): void;
  /** Step back to the wide shot and stay there. */
  home(on: boolean): void;
  /** The last blow. It's leaning toward this point from the very next picture, or it's where it was if `zoom` is 0.
   *  It stays exactly there for `hold` seconds, and takes `back` more to open up again. */
  settle(x: number, y: number, zoom: number, hold: number, back: number): void;
  cut(): void;
}

const MARGIN_X = 420;
const MARGIN_Y = 300;
/** The character you are fighting on must stay readable, so the camera barely leans in. */
const MAX_PUSH = 1.16;

/** World units a second, and it goes no faster while they fight. haboku's own keeps up with them. But every kill
 *  leaves the page fuller of spots, and each one that slides past is a flicker. */
const AMBLE = 45;
/** World units the corners of the shot may go on the way back from the last kill. Any more in that time is too fast. */
const REACH = 320;

/** What has to be in frame for a stage to read as its kanji. */
const frames = LEVELS.map((l) => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of l.strokes) {
    for (let i = 0; i < s.pts.length; i += 3) {
      const r = s.pts[i + 2]!;
      x0 = Math.min(x0, s.pts[i]! - r);
      x1 = Math.max(x1, s.pts[i]! + r);
      y0 = Math.min(y0, s.pts[i + 1]! - r);
      y1 = Math.max(y1, s.pts[i + 1]! + r);
    }
  }
  // Room for somebody standing on the highest stroke, and for a glimpse of the drop below.
  y0 = Math.max(-60, Math.min(y0 - 150, 110));
  y1 = Math.min(1140, Math.max(y1 + 70, 960));
  x0 = Math.max(-60, Math.min(x0 - 150, 260));
  x1 = Math.min(1980, Math.max(x1 + 150, 1660));
  return { x0, y0, x1, y1 };
});

/** The part of a stage that is always in the wide shot. */
export const frameOf = (level: number) =>
  frames[level] ?? { x0: 0, y0: 0, x1: ARENA_W, y1: ARENA_H };

/** Once a round is decided the shot opens up again, so everybody sees the painting get its seal. */
const STEP_BACK = 50;

const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/** The whole of it in a window this shape. A tall one gets the character from edge to edge, below the middle. */
export function wide(level: number, vw: number, vh: number): Camera {
  const f = frameOf(level);
  const tall = vh > vw * 1.1;
  const x0 = tall ? f.x0 + 116 : f.x0;
  const x1 = tall ? f.x1 - 100 : f.x1;
  const zoom = Math.min(vw / (x1 - x0), vh / (f.y1 - f.y0));
  return {
    x: (x0 + x1) / 2,
    y: (f.y0 + f.y1) / 2 - (tall ? (vh / zoom) * 0.1 : 0),
    zoom,
    rot: 0,
  };
}

export function createCamera(): CameraRig {
  const cam: Camera = { x: ARENA_W / 2, y: ARENA_H / 2, zoom: 0.6, rot: 0 };
  let snap = true;
  let fx = 0;
  let fy = 0;
  let fz = 1;
  let fHold = 0;
  let fBack = 1;
  /** Seconds since the last blow, or before it: -1. */
  let fT = -1;
  let from: Camera | undefined;
  let back = false;

  return {
    cam,
    cut() {
      snap = true;
    },
    home(on) {
      back = on;
      fT = -1;
      from = undefined;
    },
    settle(x, y, zoom, hold, over) {
      fx = x;
      fy = y;
      fz = zoom;
      fHold = hold;
      fBack = over;
      fT = 0;
      from = undefined;
    },
    update(w, vw, vh, dt) {
      const { x: cx, y: cy, zoom: fit } = wide(w.level, vw, vh);
      if (from) {
        fT += dt;
        // One speed nearly all the way: easing it out of the middle would only be faster there.
        const k = clamp((fT - fHold) / fBack, 0, 1);
        const e =
          k < 0.2
            ? 3.125 * k * k
            : k > 0.8
              ? 1 - 3.125 * (1 - k) ** 2
              : 1.25 * k - 0.125;
        cam.x = from.x + (cx - from.x) * e;
        cam.y = from.y + (cy - from.y) * e;
        cam.zoom = from.zoom * Math.pow(fit / from.zoom, e);
        return;
      }
      const aw = vw;
      const ah = vh;
      let tx = cx;
      let ty = cy;
      let tz = fit;

      if (
        !back &&
        w.phase !== Phase.Intro &&
        !(w.phase === Phase.RoundEnd && w.phaseT > STEP_BACK)
      ) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const p of w.players) {
          if (!p.active || !p.alive) continue;
          // Look a little ahead of where people are going.
          const px = p.x + p.vx * 0.12;
          const py = clamp(p.y + p.vy * 0.06, -40, ARENA_H + 40);
          x0 = Math.min(x0, px);
          x1 = Math.max(x1, px);
          y0 = Math.min(y0, py);
          y1 = Math.max(y1, py);
        }
        if (x0 < Infinity) {
          const need = Math.min(
            aw / (x1 - x0 + MARGIN_X * 2),
            ah / (y1 - y0 + MARGIN_Y * 2),
          );
          tz = clamp(need, fit, fit * MAX_PUSH);
          // Blend toward the box centre as we push in, so the wide shot stays composed.
          const k = clamp((tz / fit - 1) / (MAX_PUSH - 1), 0, 1);
          tx += ((x0 + x1) / 2 - tx) * (0.08 + 0.3 * k);
          ty += ((y0 + y1) / 2 - ty) * (0.08 + 0.3 * k);
        }
      }

      const rate = back ? 7 : 2.6;
      if (fT >= 0 && !fz) {
        from = { ...cam };
        return;
      }
      if (fT >= 0) {
        tx += (fx - tx) * 0.45;
        ty += (fy - ty) * 0.45;
        tz *= fz;
        const far = Math.hypot(aw, ah) / 2 / fit;
        const go =
          Math.hypot(tx - cx, ty - cy) + Math.abs(Math.log(tz / fit)) * far;
        const k = Math.min(1, REACH / go);
        tx = cx + (tx - cx) * k;
        ty = cy + (ty - cy) * k;
        tz = fit * Math.pow(tz / fit, k);
        snap = true;
      }

      // Stay on the paper, judged by the visible part only.
      const hw = aw / 2 / tz;
      const hh = ah / 2 / tz;
      tx = clamp(tx, PAPER.x + hw, PAPER.x + PAPER.w - hw);
      ty = clamp(ty, PAPER.y + hh, PAPER.y + PAPER.h - hh);

      let a = snap ? 1 : 1 - Math.exp(-rate * dt);
      if (!snap && !back) {
        // How far the corners of the shot would go.
        const far = Math.hypot(hw, hh);
        const go =
          (Math.hypot(tx - cam.x, ty - cam.y) +
            Math.abs(Math.log(tz / cam.zoom)) * far) *
          a;
        if (go > AMBLE * dt) a *= (AMBLE * dt) / go;
      }
      snap = false;
      cam.x += (tx - cam.x) * a;
      cam.y += (ty - cam.y) * a;
      cam.zoom *= Math.pow(tz / cam.zoom, a);
      if (fT >= 0) from = { ...cam };
    },
  };
}
