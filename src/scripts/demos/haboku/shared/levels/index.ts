/** haboku has 27 stages. This page plays one of them. */
import type { LevelDef } from "./types.ts";
import { kokoro } from "./stages/living.ts";

export type * from "./types.ts";

export const LEVELS: LevelDef[] = [kokoro];
