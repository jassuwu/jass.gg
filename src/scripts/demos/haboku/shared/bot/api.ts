import type { Input, World } from "../types.ts";

/** One bot brain. Runs on the server for online rooms and in the browser for practice / attract mode. */
export interface Bot {
  readonly slot: number;
  /** Called once per tick before step(). Must not mutate the world. Returned object may be reused. */
  think(w: World): Input;
}
/** skill: 0 easy, 1 normal, 2 hard. */
export type MakeBot = (slot: number, skill: number, seed: number) => Bot;
