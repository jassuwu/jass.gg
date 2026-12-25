import type { InkRenderer } from "../gfx/api.ts";
import type { SimEvent, World } from "../../shared/types.ts";

/** Draws the kanji you fight on, its hazards, the painted-on ground from 筆, and the ink-wash
 *  backdrop baked into the paper behind it. */
export interface Stage {
  /** The backdrop is still being painted. */
  busy(): boolean;
  /** Called when a round starts on fresh paper: bakes the backdrop, the haiku, the margin notes. */
  enter(r: InkRenderer, w: World): void;
  update(w: World, dt: number, time: number): void;
  onEvent(e: SimEvent, w: World, r: InkRenderer): void;
  /** `written` 0..1 = how much of the stage the brush has laid down (Phase.Intro), else 1. */
  draw(r: InkRenderer, w: World, written: number): void;
  /** Where the writing brush tip is right now during the intro, or null. `down` 0..1 is how hard it presses
   *  the paper (0 while it is carried through the air to the next stroke). The object is reused. */
  brushTip(
    w: World,
    written: number,
  ): { x: number; y: number; down?: number } | null;
}
export type CreateStage = () => Stage;
