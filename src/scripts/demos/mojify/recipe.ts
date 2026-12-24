/**
 * MOJIFY'S DEFAULT RECIPE, the parts more than one module needs. From
 * `packages/core/internal/render/renderer.go` in github.com/jassuwu/mojify
 * (MIT): the density ramp, darkest first, then the four edge glyphs that
 * override it wherever the picture has an edge.
 *
 * A CELL IS FOUR BYTES everywhere on this side of the wire: r, g, b, and the
 * glyph's index into GLYPHS where alpha would be. A frame is `cols × rows` of
 * them, row-major from the top left, which is exactly an RGBA8 texture. The
 * film decoder writes that and the stage draws whatever is in it.
 *
 * CELLS ARE SQUARE. mojify's exporter draws every glyph in an 8×8 box
 * (`ExportCellWidth`, `ExportCellHeight` in exporter/layout.go) and derives
 * the rows from the picture's own aspect on that basis, so a player that sets
 * them on a mono advance and a 1.0 line height stretches the film to nearly
 * twice its height.
 */
export const RAMP = " .;coPO?#@";
export const EDGES = "|/-\\";
export const GLYPHS = RAMP + EDGES;

/** What a decoded film knows about itself before its first frame. */
export interface FilmHead {
  cols: number;
  rows: number;
  fps: number;
  frames: number;
}

/**
 * A film being played. `frame(i)` hands back the cells of frame i, or nothing
 * while it is still on its way; asking for a frame also tells the decoder
 * where the playhead is, so it can stay ahead and let go of what is behind.
 */
export interface Film {
  head: Promise<FilmHead>;
  frame(i: number): Uint8Array<ArrayBuffer> | undefined;
  close(): void;
}
