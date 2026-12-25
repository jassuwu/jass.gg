/** Stroke-order data for one character, normalised to a 0..1 box (x right, y down). */
export interface Glyph {
  /** In writing order. Each stroke is flat x,y,w triples: centreline plus relative brush
   *  half-width (0..1, where 1 is the full brush), already shaped by the stroke type
   *  (tome = blunt stop, hane = flick, harai = long taper, ten = dot). Dense enough to
   *  draw directly, about 12-40 points per stroke. */
  strokes: number[][];
}
