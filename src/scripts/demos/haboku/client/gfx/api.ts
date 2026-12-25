/**
 * The brush. Everything visible inside the arena goes through this interface.
 *
 * Mental model: there is one sheet of paper. Some ink is wet and permanent (`bake`, `splat`,
 * `wash`): it soaks in, bleeds along the fibres, dries with darker edges and stays until
 * `newPaper`. Everything else (`draw`) is redrawn every frame like an animation cel, still
 * looking like brushwork. World units everywhere, y down.
 */

export interface Camera {
  /** World point at the centre of the screen. */
  x: number;
  y: number;
  /** Screen CSS pixels per world unit. */
  zoom: number;
  rot: number;
}

/**
 * One brush stroke. `pts` is flat x,y,halfWidth,load (stride 4). `load` is how much ink the
 * brush holds at that point: 1 = soaked and solid, 0 = nearly dry, streaky, paper showing through.
 */
export interface BrushStroke {
  pts: ArrayLike<number>;
  /** Number of points to use (pts may be a longer scratch buffer). Defaults to pts.length / 4. */
  n?: number;
  /** 0xRRGGBB pigment. Pigments multiply with the paper, they are not opaque paint. */
  color: number;
  /** 0..1, default 1. */
  alpha?: number;
  /** Stable per object, so bristle texture sticks to it. */
  seed: number;
  /** 0..1 hand-drawn redraw wobble, stepped at ~10 fps. Default 0.35. */
  boil?: number;
  /** 0..1 how frayed the ends are. 0 = round, 1 = split dry-brush tail. Default 0.3. */
  fray?: number;
  /** Same for the last point only, when the two ends differ. Defaults to `fray`. */
  frayTail?: number;
  /** Arc length (world units) already travelled at the first point. Bristle texture runs along arc length,
   *  so this keeps it in place when a stroke is cut in two or loses its head. Default 0. */
  s0?: number;
  /** Opaque pigment that hides what is beneath instead of multiplying (white ink, scarves
   *  over bodies). Default false. */
  opaque?: boolean;
  /** Draw order. Default 'mid'. */
  layer?: "back" | "mid" | "front" | "top";
}

export interface Splat {
  x: number;
  y: number;
  /** Radius of the main blot. */
  r: number;
  color: number;
  /** 0..1 pigment density. Default 0.9. */
  ink?: number;
  /** Direction of travel. Throws satellites and streaks that way. */
  dx?: number;
  dy?: number;
  /** 0 = round blot, 1 = long directional streak. */
  spread?: number;
  /** 0..1, how far it bleeds before it dries. Default 0.5. */
  wet?: number;
  seed?: number;
}

/** Ink drops that fly through the air and stain the paper where they land. */
export interface Burst {
  x: number;
  y: number;
  color: number;
  count: number;
  /** Mean direction, need not be normalised. Zero = radial. */
  dx: number;
  dy: number;
  /** Mean speed, units/s, and cone half-angle in radians. */
  speed: number;
  cone: number;
  /** Drop radius range. */
  size: [number, number];
  gravity?: number;
  /** Seconds. */
  life?: number;
  /** Fraction of drops that leave a stain. Default 1. */
  stain?: number;
}

/** Soft grey ink wash, for mist, mountains, smoke. */
export interface Wash {
  /** Closed or open polyline x,y,halfWidth (stride 3); a single point is a cloud. */
  pts: ArrayLike<number>;
  color: number;
  ink: number;
  /** 0..1 softness of the edge. */
  soft: number;
  seed: number;
}

export interface Impact {
  /** invert = white ink on black paper. red = vermilion paper. flash = paper-white blowout. */
  kind: "invert" | "red" | "flash";
  /** Seconds. */
  dur: number;
  /** World position the radial speed lines converge on. */
  x?: number;
  y?: number;
  /** 0..1 radial focus-line strength (集中線). */
  lines?: number;
}

export interface GlyphOpts {
  /** Centre and size of the character's box, world units. */
  x: number;
  y: number;
  size: number;
  color: number;
  /** 0..1: how much of the character has been written, in true stroke order. Default 1. */
  progress?: number;
  /** Brush half-width as a fraction of size. Default 0.055. */
  weight?: number;
  alpha?: number;
  /** 0..1, default 0.25. */
  dry?: number;
  rot?: number;
  seed?: number;
  boil?: number;
  opaque?: boolean;
  layer?: BrushStroke["layer"];
}

/** The page the sheet is lying on, taking up ink where it touches. */
export interface Soak {
  /** Where the water landed, and how far it has got, in world units. */
  x: number;
  y: number;
  reach: number;
  /** How much of the page's own words is still to be seen once they've sunk, 0..1. */
  sunk: number;
  /** 0..1 brings them back up. */
  risen: number;
  /** Where the window was when the page was read, in world units. */
  window: { x: number; y: number; w: number; h: number };
}

export interface InkRenderer {
  readonly canvas: HTMLCanvasElement;
  /** CSS pixel size of the viewport. */
  readonly width: number;
  readonly height: number;
  /** Device pixels to a CSS pixel. */
  scale: number;
  resize(): void;

  /** Frame bracket. `time` in seconds. Call every draw between them. */
  begin(cam: Camera, time: number, dt: number): void;
  end(): void;

  // -- cels
  draw(s: BrushStroke): void;
  /** Filled soft disc (sun, heads, bombs). */
  dot(
    x: number,
    y: number,
    r: number,
    color: number,
    o?: {
      alpha?: number;
      load?: number;
      seed?: number;
      opaque?: boolean;
      layer?: BrushStroke["layer"];
    },
  ): void;
  /** Write a kanji with the brush. Unknown characters are skipped. */
  glyph(ch: string, o: GlyphOpts): void;
  /** Height field of ink from `y` down to the bottom of the paper: the ink sea. `surface(x)` is sampled. */
  sea(surface: (x: number) => number, color: number, alpha: number): void;

  // -- permanent ink. Callable any time, also outside begin/end.
  bake(s: BrushStroke, wet?: number): void;
  bakeGlyph(ch: string, o: GlyphOpts, wet?: number): void;
  /** Soak an image into the paper as ink: `source`'s alpha is the pigment density, `color` the pigment.
   *  (x, y) is the top-left corner, w and h the size, in world units. For text no glyph data covers.
   *  The source may be reused by the caller right after the call. */
  bakeImage?(
    source: CanvasImageSource,
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
  ): void;
  splat(s: Splat): void;
  wash(w: Wash): void;
  /** Red seal, stamped: square, slightly misaligned, uneven pressure. `kanji` 1-4 characters. */
  seal(
    kanji: string,
    x: number,
    y: number,
    size: number,
    o?: { rot?: number; color?: number },
  ): void;
  burst(b: Burst): void;

  // -- whole screen
  impact(i: Impact): void;
  /** Screen shake impulse in world units; decays by itself. */
  shake(amount: number): void;
  /** Whatever is left of the last one stops here. */
  steady(): void;
  /** Clear the sheet. */
  newPaper(): void;
  rehearse(): Promise<void>;
  /** The page's words as ink on nothing: only its alpha is read. */
  page(px: HTMLCanvasElement | null): void;
  soak(s: Soak | null): void;
  /** 0..1 paper darkness for mood (storms, final stage). */
  setTone(o: { dark?: number; warm?: number }): void;

  /** World <-> CSS pixels for the current camera. */
  toWorld(px: number, py: number): { x: number; y: number };
  toScreen(x: number, y: number): { x: number; y: number };
  destroy(): void;
}
