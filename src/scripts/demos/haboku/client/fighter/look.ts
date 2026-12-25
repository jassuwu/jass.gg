/** How wet the brush is: everything about a fighter's ink that depends on hp. */
import { MAX_HP } from "../../shared/constants.ts";
import { PIGMENTS, SUMI } from "../../shared/identity.ts";
import { clamp, lerp, smooth } from "./math.ts";

export interface Look {
  body: number;
  scarf: number;
  /** Ink load of the body strokes, their fray, and a width multiplier. */
  load: number;
  fray: number;
  fat: number;
  seed: number;
  alpha: number;
  /** 0 fresh .. 1 nearly gone. */
  hurt: number;
  /** How far up the body the ink has run out, on the scale of `wet`. Below every joint = fully inked. */
  tide: number;
}
export const newLook = (): Look => ({
  body: SUMI,
  scarf: 0,
  load: 1,
  fray: 0.2,
  fat: 1,
  seed: 1,
  alpha: 1,
  hurt: 0,
  tide: -1,
});

/** Order in which parts of the body run dry: the ends of the limbs first, the heart last. */
export const DRY = {
  toe: 0.02,
  hand: 0.1,
  ankle: 0.1,
  shin: 0.22,
  elbow: 0.34,
  knee: 0.36,
  thigh: 0.5,
  hip: 0.62,
  waist: 0.76,
  chest: 0.92,
} as const;
/** 1 where the brush is still loaded, 0 where the tide has left only bristle marks. */
export const wet = (l: Look, order: number): number =>
  smooth(l.tide - 0.08, l.tide + 0.08, order);
export const inkAt = (l: Look, order: number): number =>
  l.load * lerp(0.47, 1, wet(l, order));
export const girth = (l: Look, order: number): number =>
  l.fat * lerp(0.8, 1, wet(l, order));

export function lookOf(out: Look, slot: number, hp: number): Look {
  const pig = PIGMENTS[slot % PIGMENTS.length]!;
  const h = clamp(hp / MAX_HP, 0, 1);
  out.body = pig.deep;
  out.scarf = pig.hex;
  out.hurt = 1 - h;
  // Players read this at 50 pixels tall, so health is a level in the body, not a texture: about one more
  // joint's worth of every limb goes pale with each fifth lost.
  out.tide = -0.12 + 1.14 * Math.pow(1 - h, 0.62);
  out.load = lerp(0.88, 1, h);
  out.fray = lerp(0.7, 0.16, h * h);
  out.fat = lerp(0.92, 1, h);
  out.seed = 100 + slot * 37;
  out.alpha = 1;
  return out;
}
