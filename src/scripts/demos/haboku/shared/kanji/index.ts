import type { Glyph } from "./types.ts";
import { decode } from "./codec.ts";
import { DATA } from "./data.ts";

export type { Glyph } from "./types.ts";
export { KANJIVG } from "./data.ts";

const cache = new Map<string, Glyph>();

/** Stroke data for one character, or undefined if we do not carry it. Cached; do not mutate. */
export function glyph(ch: string): Glyph | undefined {
  let g = cache.get(ch);
  if (!g) {
    const packed = DATA[ch];
    if (!packed) return undefined;
    g = { strokes: packed.split(" ").map(decode) };
    cache.set(ch, g);
  }
  return g;
}

/** Every character `glyph` knows. */
export const GLYPHS: readonly string[] = Object.keys(DATA);
