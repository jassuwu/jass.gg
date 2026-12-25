/** Ground painted with 筆: consecutive dabs become one wet stroke that dries as its life runs out. */
import type { InkRenderer } from "../gfx/api.ts";
import { PIGMENTS, SUMI } from "../../shared/identity.ts";
import type { PaintSeg, World } from "../../shared/types.ts";
import { clamp01, lerp, noise1, pen, smooth } from "./ink.ts";

/** Total life of a dab in ticks: 筆 ground lasts 8 s. */
const LIFE = 480;

const joined = (a: PaintSeg, b: PaintSeg): boolean =>
  a.owner === b.owner &&
  b.id > a.id &&
  Math.abs(a.x2 - b.x1) < 1.5 &&
  Math.abs(a.y2 - b.y1) < 1.5;

const loadOf = (life: number): number => {
  const f = clamp01(life / LIFE);
  // Solid to the last tick, so it never dries out of sight.
  return lerp(0.36, 1, smooth(0, 0.8, f));
};

export function drawFude(r: InkRenderer, w: World): void {
  const list = w.paint;
  for (let i = 0; i < list.length;) {
    const head = list[i]!;
    const seed = 500 + head.owner * 13;
    let s = (head.id % 512) * 40;
    const s0 = s;
    pen.start();
    let j = i;
    const put = (x: number, y: number, seg: PaintSeg): void => {
      // A dab swells to full width in its first moments, and thins only at the very end.
      const fresh = smooth(-4, 8, LIFE - seg.life);
      const dying = smooth(0, 45, seg.life);
      pen.to(
        x,
        y,
        seg.r *
          lerp(0.75, 1, fresh) *
          lerp(0.7, 1, dying) *
          (1 + noise1(s / 30, seed) * 0.04),
        loadOf(seg.life) * (0.9 + noise1(s / 60, seed) * 0.12),
      );
    };
    put(head.x1, head.y1, head);
    for (;;) {
      const seg = list[j]!;
      s += Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
      put(seg.x2, seg.y2, seg);
      const next = list[j + 1];
      if (!next || !joined(seg, next)) break;
      j++;
    }
    pen.draw(
      r,
      PIGMENTS[head.owner]?.deep ?? SUMI,
      seed,
      1,
      "mid",
      0.22,
      0.45,
      false,
      0.3,
      s0,
    );
    i = j + 1;
  }
}
