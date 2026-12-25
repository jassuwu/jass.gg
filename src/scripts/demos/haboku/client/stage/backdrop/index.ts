/** Prepares the sheet: landscape, poem, signature. */
import type { InkRenderer } from "../../gfx/api.ts";
import type { LevelDef } from "../../../shared/levels/types.ts";
import { bakeHaiku, fontReady } from "./haiku.ts";
import { makeScene } from "./scene.ts";
import { blossoms } from "./sky.ts";

/** Milliseconds a frame may spend on the sheet while people are watching the stage being written. */
const BUDGET = 4;

export interface Backdrop {
  /** A frame's worth of work. Returns false when the sheet is ready. */
  step(): boolean;
  finish(): void;
}

export function makeBackdrop(
  r: InkRenderer,
  level: LevelDef,
  seed: number,
): Backdrop {
  const scene = makeScene(r, level, seed);
  const steps = blossoms(scene);
  let i = 0;
  let poem = false;
  let ready = false;
  void fontReady(level.haiku?.jp.join("") ?? "").then(() => (ready = true));
  const write = (): void => {
    poem = true;
    bakeHaiku(r, level, seed, scene.side);
  };
  const { f } = scene;
  f.reset();
  return {
    step() {
      if (f.work(BUDGET)) return true;
      if (i < steps.length) steps[i++]!();
      else if (!poem && ready) write();
      return !poem;
    },
    finish() {
      do {
        while (f.work(1000));
        steps[i]?.();
      } while (i++ < steps.length);
      if (!poem) write();
    },
  };
}
