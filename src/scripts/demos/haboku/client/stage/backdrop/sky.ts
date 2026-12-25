/** Plum on the wind: the one motif this stage uses. */
import { SUMI } from "../../../shared/identity.ts";
import { TAU, lerp } from "../ink.ts";
import { cloud } from "./field.ts";
import { blossom, grow } from "./flora.ts";
import type { Motif } from "./scene.ts";

export const blossoms: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side;
  const X = (v: number): number => s.at(0) + d * v;
  const paths: number[][] = [];
  // Rising from the side, or weeping from the top corner.
  const weep = s.rnd() < 0.4;
  const y0 = weep ? s.in(-90, 60) : s.in(330, 620);
  const aim = (a: number): number => (d > 0 ? a : Math.PI - a);
  const steps = [
    () => {
      const q = s.seed % 113;
      const my = weep ? 230 : y0 - 220;
      f.paint(-240, -135, 2160, 900, (x, y) => {
        const u = (x - s.at(0)) * d;
        const e =
          1 -
          Math.hypot((u - 420) / 900, (y - my) / 430) +
          (cloud(q + x / 20, q + y / 14) - 0.5) * 1.1;
        return e <= 0 ? 0 : 0.075 * Math.min(1, e) ** 1.6;
      });
      f.commit(r, SUMI);
      // Old wood coming in from outside the sheet, crooked at every joint; young shoots going straight up.
      paths.push(
        grow(
          s,
          X(-60),
          y0,
          aim(weep ? s.in(0.25, 0.5) : s.in(-0.5, -0.28)),
          {
            joints: 7,
            seg: 176,
            w: s.in(23, 31),
            tip: 2,
            zig: 0.36,
            drift: d * (weep ? 0.5 : 0.16),
            ink: 0.3,
            load: 0.6,
          },
          (j) => {
            if (j.f > 0.9) return;
            const up = s.rnd() < 0.5 ? -1 : 1;
            paths.push(
              grow(s, j.x, j.y, j.ang + d * up * s.in(0.6, 1.05), {
                joints: 4,
                seg: 108 * (1.25 - j.f * 0.5),
                w: Math.max(3, j.w * 0.48),
                tip: 1.1,
                zig: 0.36,
                drift: weep ? d * 0.5 : 0,
                ink: 0.29,
              }),
            );
            if (s.rnd() < 0.55)
              paths.push(
                grow(s, j.x, j.y, -Math.PI / 2 + s.in(-0.3, 0.3), {
                  joints: 3,
                  seg: 78,
                  w: Math.max(2.4, j.w * 0.3),
                  tip: 0.8,
                  zig: 0.12,
                  ink: 0.27,
                }),
              );
          },
        ),
      );
      // The bough was drawn last but bears the most.
      paths.unshift(paths.pop()!);
    },
  ];
  for (let part = 0; part < 6; part++) {
    steps.push(() => {
      for (let i = 0; i < 14; i++) {
        const p = paths[i % 4 === 0 ? 0 : (part * 14 + i) % paths.length]!;
        const k =
          Math.floor(lerp(0.25, 0.99, s.rnd()) * (p.length / 4 - 1)) * 4;
        const x = p[k]! + s.in(-26, 26);
        const y = p[k + 1]! + s.in(-28, 22);
        if (s.rnd() < 0.74) blossom(s, x, y, s.in(20, 34), 0.115);
        else
          s.line([x, y, 3.4, 0.9, x + s.in(-3, 3), y - 6, 2.4, 1], {
            ink: 0.26,
            fray: 0.1,
          });
      }
    });
  }
  steps.push(() => {
    // Petals on the wind, all the way across the empty side.
    for (let i = 0; i < 34; i++) {
      const t = s.rnd();
      const x = X(500 + t * 1800);
      const y = lerp(260, 1080, t) + s.in(-190, 190);
      const a = s.rnd() * TAU;
      const k = s.in(4, 8);
      s.line(
        [
          x,
          y,
          1,
          0.8,
          x + Math.cos(a) * k,
          y + Math.sin(a) * k,
          k * 0.42,
          0.9,
          x + Math.cos(a) * k * 2,
          y + Math.sin(a) * k * 2,
          0.8,
          0.8,
        ],
        { ink: s.in(0.12, 0.24), fray: 0 },
      );
    }
  });
  return steps;
};
