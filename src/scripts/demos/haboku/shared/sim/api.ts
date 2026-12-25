/**
 * Public face of the simulation. Implemented by src/shared/sim/index.ts, which re-exports
 * these exact functions. Nothing outside src/shared/sim imports anything but index.ts,
 * tuning.ts and this file.
 */
import type { Input, SimEvent, World } from "../types.ts";

export interface WorldOpts {
  seed: number;
  /** Index into LEVELS. Defaults to the lobby level. */
  level?: number;
  target?: number;
}

export interface Sim {
  createWorld(o: WorldOpts): World;
  /** Advance one tick in place. `inputs` is indexed by slot; missing entries mean "nothing held".
   *  Events are pushed to `out` when given. Deterministic for a given (world, inputs). */
  step(
    w: World,
    inputs: readonly (Input | undefined)[],
    out?: SimEvent[],
  ): void;
  cloneWorld(w: World): World;
  /** Copy src into dst reusing dst's memory where possible. The hot path of client rewind. */
  copyWorld(dst: World, src: World): World;

  /** Slot management. Callable in any phase; joiners mid-round wait dead until the next round. */
  addPlayer(w: World, slot: number): void;
  removePlayer(w: World, slot: number): void;
  /** Leave the lobby: reset scores, pick the first stage, go to Phase.Intro. */
  startMatch(w: World): void;
  /** Back to the lobby after MatchEnd. */
  toLobby(w: World): void;
}
