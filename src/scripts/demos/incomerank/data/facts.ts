/** incomerank's src/data/world.json, without the PPP curve: the world by what it
 * makes in dollars, out of the World Bank's PIP (CC0) and WID.world. */
import type { WorldData } from "../lib/types";
import world_ from "./world.json";

export const world = world_ as unknown as WorldData;
