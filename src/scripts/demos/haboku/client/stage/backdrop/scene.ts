/** What a motif painter has in its hands. */
import type { InkRenderer } from "../../gfx/api.ts";
import { ARENA_H, ARENA_W } from "../../../shared/constants.ts";
import { SUMI } from "../../../shared/identity.ts";
import { makeRng } from "../../../shared/rng.ts";
import type { LevelDef } from "../../../shared/levels/types.ts";
import { lerp } from "../ink.ts";
import { getField } from "./field.ts";
import type { Field } from "./field.ts";

export interface LineOpts {
  /** Darkness 0..1. Backdrops live between 0.06 and 0.3. */
  ink?: number;
  color?: number;
  fray?: number;
  wet?: number;
  opaque?: boolean;
}

export interface Scene {
  r: InkRenderer;
  f: Field;
  rnd: () => number;
  /** Random in a..b. */
  in(a: number, b: number): number;
  seed: number;
  /** The heavy side of the composition: -1 left, 1 right. The other side stays empty. */
  side: -1 | 1;
  /** World x at `u`: 0 = just outside the arena on the heavy side, 1 = just outside the other. */
  at(u: number): number;
  /** One baked brush line. pts are x,y,halfWidth,load. */
  line(pts: number[], o?: LineOpts): void;
}

/** A painter returns its work as steps, run one per frame so that no frame stalls and the
 *  picture seems to soak in while the stage is being written. */
export type Motif = (s: Scene) => (() => void)[];

export const GROUND = ARENA_H + 60;
const EDGE = 70;
/** Width covered by at(0)..at(1). */
export const SPAN = ARENA_W + EDGE * 2;

export function makeScene(
  r: InkRenderer,
  level: LevelDef,
  seed: number,
): Scene {
  const rnd = makeRng(seed);
  // Lean away from where the character itself is heaviest.
  let mass = 0;
  let sum = 0;
  for (const s of level.strokes) {
    for (let i = 0; i < s.pts.length; i += 3) {
      mass += s.pts[i + 2]!;
      sum += s.pts[i]! * s.pts[i + 2]!;
    }
  }
  const lean = mass ? (sum / mass - 960) / 200 : 0;
  const side: -1 | 1 = rnd() + lean * 0.5 < 0.5 ? 1 : -1;
  let count = 0;
  return {
    r,
    f: getField(),
    rnd,
    seed,
    side,
    in: (a, b) => lerp(a, b, rnd()),
    at: (u) => (side < 0 ? -EDGE + u * SPAN : ARENA_W + EDGE - u * SPAN),
    line(pts, o = {}) {
      r.bake(
        {
          pts,
          color: o.color ?? SUMI,
          alpha: o.ink ?? 0.18,
          seed: (seed + count++ * 17) & 0xffff,
          fray: o.fray ?? 0.5,
          boil: 0,
          opaque: o.opaque ?? false,
        },
        o.wet ?? 0.15,
      );
    },
  };
}
