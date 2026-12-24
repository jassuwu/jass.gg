/**
 * The recordings, out of their one file. Runs wherever the samples are.
 * (`scripts/mtma-pack.ts` cuts the file and writes `pack.json`.)
 */
import list from "./pack.json";
import type { Pack, Zone } from "./types";

interface Cut extends Omit<Zone, "channels" | "take" | "loop"> {
  take?: number;
  loop?: number[];
  /** Where in the file it is, seconds. */
  from: number;
  long: number;
}

export function unpack(tape: Float32Array, rate: number): Pack {
  /* The tick in front says where the file really starts. */
  let tick = 0;
  while (tick < rate && Math.abs(tape[tick]!) < 0.3) tick++;
  const shift = tick < rate ? tick / rate - list.tick : 0;
  const zones = (list.zones as Cut[]).map(({ from, long, ...z }): Zone => {
    const a = Math.max(0, Math.round((from + shift) * rate));
    /* Copied, because the end of a loop is mended in place. */
    const channels = [tape.slice(a, a + Math.round(long * rate))];
    return { ...z, take: z.take ?? 0, loop: z.loop as Zone["loop"], channels };
  });
  return { rate, zones };
}
