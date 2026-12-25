/** The simulation and the bots, on their own: nothing in here draws. */
export {
  addPlayer,
  cloneWorld,
  copyWorld,
  createWorld,
  startMatch,
  step,
} from "./sim/index.ts";
export { makeBot } from "./bot/index.ts";
