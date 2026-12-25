import type { InkRenderer } from "../gfx/api.ts";
import type {
  Pickup,
  PlayerState,
  Projectile,
  SimEvent,
  World,
} from "../../shared/types.ts";

/** Draws and animates everything that moves by itself: fighters, held weapons, corpses,
 *  projectiles, talismans, the dragon. Purely cosmetic; owns its own springs and ragdolls. */
export interface Actors {
  /** dt in seconds of real time, w is the interpolated view world. */
  update(w: World, dt: number, time: number): void;
  /** Feed every sim event, so limbs react (recoil, flinch, corpses launched). */
  onEvent(e: SimEvent, w: World): void;
  draw(r: InkRenderer, w: World): void;
  /** Forget corpses and history. Called on a new round. */
  reset(): void;
  /** World position of a fighter's head, hand and weapon tip, for effects and name tags. */
  anchor(
    slot: number,
    part: "head" | "hand" | "tip" | "chest",
  ): { x: number; y: number };
}
export type CreateActors = () => Actors;
export type { Pickup, PlayerState, Projectile };
