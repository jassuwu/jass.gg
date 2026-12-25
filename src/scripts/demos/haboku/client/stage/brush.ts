/** The enormous 筆 that writes the stage. */
import type { InkRenderer } from "../gfx/api.ts";
import type { World } from "../../shared/types.ts";
import { SUMI } from "../../shared/identity.ts";
import { clamp01, lerp, pen, smooth } from "./ink.ts";
import type { Tip } from "./script.ts";

const BAMBOO = 0xd8c39a;
/** Length of the handle. */
const LONG = 640;

export interface BigBrush {
  /** Follow the tip; null once the writing is over (the brush then leaves by itself). */
  follow(tip: Tip | null, dt: number, players: World["players"]): void;
  draw(r: InkRenderer): void;
  reset(): void;
}

export function makeBigBrush(): BigBrush {
  let x = 0;
  let y = 0;
  let r = 40;
  let down = 0;
  let up = 0;
  /** How far the handle leans and how far the tuft is dragged, both smoothed. */
  let lean = 0.35;
  let dragX = 0;
  let dragY = 0;
  let gone = 1;
  /** Someone is behind the handle: it turns glassy and leans off them. */
  let shy = 0;
  /** It's sweeping: at full strength something this size goes over half the sheet as a bar of shadow, again and
   *  again, and that's a flicker. So it's glassy then too, at once, and solid again once it has slowed down. */
  let fast = 0;

  return {
    reset() {
      gone = 1;
      shy = fast = 0;
    },
    follow(tip, dt, players) {
      const k = 1 - Math.exp(-dt * 14);
      if (!tip) {
        if (gone < 1) gone = Math.min(1, gone + dt * 2.4);
        return;
      }
      // Always a big brush: a thin stroke is its point, not a smaller brush.
      const belly = Math.max(34, tip.r);
      if (gone > 0) {
        r = belly;
        gone = 0;
        x = tip.x;
        y = tip.y;
      }
      const speed = Math.hypot(tip.x - x, tip.y - y) / Math.max(dt, 1e-3);
      const sweep = smooth(200, 700, speed);
      fast = lerp(fast, sweep, 1 - Math.exp(-dt * (sweep > fast ? 30 : 4)));
      x = tip.x;
      y = tip.y;
      up = tip.up;
      r = lerp(r, belly, k * 0.5);
      down = lerp(down, tip.down, 1 - Math.exp(-dt * 22));
      const pull = tip.down > 0 ? 1 : 0.25;
      dragX = lerp(dragX, tip.dx * pull, k);
      dragY = lerp(dragY, tip.dy * pull, k);
      const ux = Math.sin(lean);
      const uy = -Math.cos(lean);
      let near = 0;
      let push = 0;
      for (const p of players) {
        if (!p.active || !p.alive) continue;
        const px = p.x - x;
        const py = p.y - y;
        const along = Math.max(0, Math.min(LONG + r * 3, px * ux + py * uy));
        const off = px * uy - py * ux;
        const c = smooth(105, 50, Math.hypot(px - ux * along, py - uy * along));
        if (c <= near) continue;
        near = c;
        push = off > 0 ? c : -c;
      }
      shy = lerp(shy, near, clamp01(k * 0.9));
      lean = lerp(lean, 0.42 + tip.dx * 0.22 + push * 0.2, k * 0.6);
    },
    draw(ink) {
      if (gone >= 1) return;
      const away = gone * gone;
      const alpha = 1 - away;
      const glass = Math.max(shy, fast);
      const clear = alpha * (1 - glass * 0.72);
      const tuft = r * 3.1 + 34;
      const lift = up * r * 1.5 + away * 620;
      const bx = x + away * 260;
      const by = y - lift;
      const sin = Math.sin(lean);
      const cos = Math.cos(lean);
      // Up the axis of the handle.
      const ux = sin;
      const uy = -cos;
      const squash = 1 - down * 0.3;
      const fx = bx + ux * tuft * squash - dragX * r * 0.2;
      const fy = by + uy * tuft * squash - dragY * r * 0.2;
      const len = LONG;
      const hw = r * 0.36 + 7;

      // Handle: paper-coloured bamboo with an ink outline, nodes, and a cap.
      pen.start();
      pen.to(fx, fy, hw + 2.5, 1);
      pen.to(fx + ux * len * 0.5, fy + uy * len * 0.5, hw + 2, 1);
      pen.to(fx + ux * len, fy + uy * len, hw + 1, 1);
      // The outline lies under the whole width, so it has to go first or the bamboo turns to mud.
      pen.draw(ink, SUMI, 11, clear * (1 - glass) ** 2, "top", 0.1, 0, true);
      pen.start();
      pen.to(fx, fy, hw - 1, 1);
      pen.to(fx + ux * len * 0.5, fy + uy * len * 0.5, hw - 1.5, 1);
      pen.to(fx + ux * (len - 3), fy + uy * (len - 3), hw - 2.5, 1);
      pen.draw(ink, BAMBOO, 12, clear, "top", 0.1, 0, true);
      for (let i = 1; i < 4; i++) {
        const q = len * (i * 0.27 - 0.02);
        const cx = fx + ux * q;
        const cy = fy + uy * q;
        pen.start();
        pen.to(cx - cos * hw, cy - sin * hw, 1.5, 0.9);
        pen.to(cx, cy + 3, 2.4, 0.9);
        pen.to(cx + cos * hw, cy + sin * hw, 1.5, 0.9);
        pen.draw(ink, SUMI, 20 + i, clear, "top", 0.1, 0.2, true);
      }
      // Shade down one side.
      pen.start();
      pen.to(fx + cos * hw * 0.45, fy + sin * hw * 0.45, 3, 0.5);
      pen.to(
        fx + cos * hw * 0.5 + ux * len,
        fy + sin * hw * 0.5 + uy * len,
        2,
        0.3,
      );
      pen.draw(ink, SUMI, 25, clear * 0.5, "top", 0.1, 0.6);

      // Tuft: a wet belly, bent back by the paper, coming to a point at the tip.
      const bendX = -dragX * r * 0.95 * down;
      const bendY = -dragY * r * 0.95 * down;
      pen.start();
      for (let i = 0; i <= 8; i++) {
        const f = i / 8;
        const belly = Math.sin(Math.PI * Math.min(1, f * 0.62 + 0.04)) ** 0.8;
        const bend = Math.sin(Math.PI * f) * 0.8;
        pen.to(
          lerp(bx, fx, f) + bendX * bend,
          lerp(by, fy, f) + bendY * bend,
          Math.max(1, belly * r * (0.92 + down * 0.16) * lerp(1, 0.62, f * f)),
          1,
        );
      }
      pen.draw(ink, SUMI, 30, alpha, "top", 0.2, 0.1, true);
      // Ferrule.
      pen.start();
      pen.to(fx - ux * 8, fy - uy * 8, hw + 5, 1);
      pen.to(fx + ux * 20, fy + uy * 20, hw + 4, 1);
      pen.draw(ink, SUMI, 31, alpha, "top", 0.1, 0, true);
      pen.start();
      pen.to(
        fx + ux * 4 - cos * hw * 0.8,
        fy + uy * 4 - sin * hw * 0.8,
        1.4,
        0.8,
      );
      pen.to(
        fx + ux * 4 + cos * hw * 0.8,
        fy + uy * 4 + sin * hw * 0.8,
        1.4,
        0.8,
      );
      pen.draw(ink, BAMBOO, 32, clear * 0.8, "top", 0.1, 0.2, true);
    },
  };
}
