/** The facts, and the evening made out of them. How everybody is seated is in seating.ts, which knows no data of its own. */
import { world } from "../data/facts";
import { who } from "../data/who";
import { figureCount, countryOf } from "../lib/crowd";
import { PEOPLE } from "./cast";
import { seat, type Crowd, type Facts, type Seats } from "./seating";
export {
  R,
  TEX_W,
  SUN,
  FACE,
  BEYOND,
  ASIDE,
  LAST_AT,
  SHAFT_BACK,
  HERE,
  TALL,
  hash32,
  looksOf,
  type Crowd,
  type Facts,
  type Seats,
} from "./seating";

export { world, who };
export const N = figureCount(world);
/** everything the seating wants to know */
export const FACTS: Facts = { world, who, cast: PEOPLE };
/** the same seats, and somebody to ask where each of them lives */
export const peopled = (s: Seats): Crowd => ({
  ...s,
  country: (o) => countryOf(who, s.rank[o], s.income[o]),
});
export const build = (seed?: number) => peopled(seat(FACTS, seed));
