/**
 * THE CAST. Every act on the page registers here and nowhere else: one module
 * per detail, one agent per module, so no two bits ever edit the same file. A
 * module owns everything about its act: finding its element, its styles, its
 * assets, its degradation.
 *
 * To add an act, import its `register` and put it in the list. The order does
 * not matter. Do NOT import an act from a page: this file is one lazy chunk
 * (see `call-sheet.ts`), and an import anywhere else drags the act back in
 * front of the reader's first paint. `checks/budget.mjs` fails the build if
 * that happens, or if this chunk stops being thin.
 *
 * Thin means `register()` finds its row and wires its doors, and whatever the
 * act is made of sits behind an `import()` of its own.
 */
import { register as agentsGag } from "@/scripts/demos/agents-gag";
import { register as dictateSong } from "@/scripts/demos/andrew-dictate-song";
import { register as assSlap } from "@/scripts/demos/ass-slap";
import { register as aulaF75Max } from "@/scripts/demos/aula-f75-max-playground";
import { register as betterSplitwiseReceipt } from "@/scripts/demos/better-splitwise-receipt";
import { register as closerSweep } from "@/scripts/demos/closer-sweep";
import { register as corners } from "@/scripts/demos/corners";
import { register as curtainCall } from "@/scripts/demos/curtain-call";
import { register as drop } from "@/scripts/demos/drop";
import { register as haboku } from "@/scripts/demos/haboku";
import { register as incomerank } from "@/scripts/demos/incomerank";
import { register as liquidGlass } from "@/scripts/demos/liquid-glass";
import { register as misclick } from "@/scripts/demos/misclick";
import { register as mojifyTextVideo } from "@/scripts/demos/mojify-text-video";
import { register as musicToMyAi } from "@/scripts/demos/music-to-my-ai";
import { register as onandemoCat } from "@/scripts/demos/onandemo-cat";
import { register as quilt } from "@/scripts/demos/quilt";
import { register as rewind } from "@/scripts/demos/rewind";
import { register as situation } from "@/scripts/demos/situation";
import { register as skillsRestraint } from "@/scripts/demos/skills-restraint";
import { register as toysWobble } from "@/scripts/demos/toys-wobble";
import { register as vergilCut } from "@/scripts/demos/vergil-cut";

const CAST = [
  agentsGag,
  dictateSong,
  assSlap,
  aulaF75Max,
  betterSplitwiseReceipt,
  closerSweep,
  corners,
  curtainCall,
  drop,
  haboku,
  incomerank,
  liquidGlass,
  misclick,
  mojifyTextVideo,
  musicToMyAi,
  onandemoCat,
  quilt,
  rewind,
  situation,
  skillsRestraint,
  toysWobble,
  vergilCut,
];

type Yielding = { yield?: () => Promise<void> };

/**
 * Bring them on one at a time, giving the main thread back between each. A slow
 * phone can then answer a touch in the middle of the list instead of after it.
 * An act that throws on its way in loses its own place and nobody else's.
 */
export async function enter(): Promise<void> {
  const { scheduler } = globalThis as { scheduler?: Yielding };
  for (const register of CAST) {
    try {
      register();
    } catch (error) {
      console.error(error);
    }
    await (scheduler?.yield?.() ??
      new Promise<void>((next) => setTimeout(next)));
  }
}
