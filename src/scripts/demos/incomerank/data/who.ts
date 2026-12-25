/** incomerank's src/data/who.json: who else is at each height, by country. */
import type { WhoData } from "../lib/crowd";
import who_ from "./who.json";

export const who = who_ as unknown as WhoData;
