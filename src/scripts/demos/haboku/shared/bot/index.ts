import type { MakeBot } from "./api.ts";
import { makeBrain } from "./mind.ts";

export type { Bot, MakeBot } from "./api.ts";
export type { Brain } from "./mind.ts";

/** One fighter's mind. Same slot, skill, seed and world history: same inputs. */
export const makeBot: MakeBot = (slot, skill, seed) =>
  makeBrain(slot, skill, seed);
