/** Movement numbers as the bots understand them, straight from the sim's tuning. */
import { DT } from "../constants.ts";
import { MOVE } from "../sim/tuning.ts";

export const M = {
  ...MOVE,
  dt: DT,
  /** levelT advanced per simulated tick. */
  ts: 1,
};
