/**
 * THE FLOOD, the contract every part of it shares.
 *
 * Units everywhere: css px in viewport space, y down, seconds. Angles are
 * radians, clockwise on screen (what CSS `rotate()` means). The tank IS the
 * viewport: left, right and bottom are walls, the top is open air.
 *
 * Who does what:
 *   index.ts   the director. The clock, the rise, the pointer, the phone.
 *   stage.ts   the page redrawn as a texture, so a shader can bend it.
 *   cry.ts     the 😔. Emits the tears that ARE the water.
 *   bodies.ts  everything that comes loose and floats. CPU rigid bodies whose
 *              pose is written onto the real DOM.
 *   engine     the fluid: simulates and draws, knows nothing about the page
 *              beyond a texture and a list of boxes.
 */

/** One rigid box. The fluid may not enter it when `solid`. */
export interface Body {
  /** Centre. */
  x: number;
  y: number;
  /** Half extents. */
  hw: number;
  hh: number;
  /** Angle. */
  a: number;
  vx: number;
  vy: number;
  /** Angular velocity. */
  w: number;
  solid: boolean;
}

/** New fluid this step: everything inside a capsule of radius `r` around the
 * segment, moving at (vx, vy). A round tear is a segment of length 0. Volume
 * is real: the engine spawns capsule-area worth of particles, carrying
 * fractional remainders over so thin streams conserve too. */
export interface Emit {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
  vx: number;
  vy: number;
}

/** Liquid that is drawn but not simulated: a tear still clinging to the eye.
 * A few overlapping blobs of falling radius read as a stretched drop, because
 * the engine renders them through the same surface as its own particles. */
export interface Blob {
  x: number;
  y: number;
  r: number;
}

/** A hand in the water. Fluid within `r` of the segment is pulled toward
 * (vx, vy); `push` adds an outward speed from the segment (a slap). */
export interface Stir {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
  vx: number;
  vy: number;
  push: number;
}

/** The fluid as the CPU sees it: a coarse grid, one to three frames late.
 * `data` holds 4 floats per cell, row-major from the top left:
 * fill (0 dry … 1 full), vx, vy (px/s), spare. */
export interface FluidView {
  cols: number;
  rows: number;
  /** Cell size, css px. The last row/column may hang past the viewport. */
  cell: number;
  data: Float32Array;
}

/** The pulled plug: an open hole in the floor. Fluid within `r` of (x, y)
 * leaves the tank, and the floor there holds no pressure, so the rest of the
 * water comes down to it by itself. */
export interface Drain {
  x: number;
  y: number;
  r: number;
}

export interface FrameInput {
  /** Seconds to advance, 0 … 1/30, typically the display's own frame time
   * (1/120, 1/60). The engine substeps however it needs to. 0 = redraw only. */
  dt: number;
  /** Gravity, px/s². (0, 2000) on a desk; rotates with a tilted phone. */
  gx: number;
  gy: number;
  /** The rest of it, px/s², positive towards the reader: 0 upright, -2000 for a
   * phone on a table. */
  gz: number;
  /** A throw: px/s all of the water gains this frame. y down like everything
   * here, z towards the reader. */
  kick: Readonly<{ x: number; y: number; z: number }>;
  /** The water may let go of the floor and the walls. */
  loose: boolean;
  bodies: readonly Body[];
  emits: readonly Emit[];
  blobs: readonly Blob[];
  stirs: readonly Stir[];
  drain: Drain | null;
  /** The page, freshly drawn, or null when nothing on it changed. Covers the
   * viewport exactly; its resolution may differ from the engine canvas. */
  page: HTMLCanvasElement | null;
  dark: boolean;
  /** The page's background colour, linear 0..1 sRGB-encoded rgb. */
  paper: readonly [number, number, number];
  /** 0 full quality … 3 cheapest. Shed looks before frames. */
  tier: number;
}

/** Quarters the page has turned on the phone, the way
 * `screen.orientation.angle` counts them. */
export type Quarter = 0 | 1 | 2 | 3;

export interface Engine {
  readonly canvas: HTMLCanvasElement;
  readonly view: FluidView;
  /** px² of water currently in the tank (cross-section). */
  readonly wet: number;
  frame(input: FrameInput): void;
  /** Resolves when everything submitted so far has landed in `view`. Only the
   * test clock uses it; the live loop never waits. */
  settle(): Promise<void>;
  /** Test hook: replace the water with a calm pool this many px deep. */
  fill(depth: number): void;
  /** Viewport changed. A height-only change keeps the water where it is, as
   * long as it fits. Otherwise the tank is as full as it was, not as wet. With
   * a `quarter` it was the page that turned, and the water stays where it was
   * in the world. */
  resize(w: number, h: number, dpr: number, quarter?: Quarter): void;
  destroy(): void;
}

/** null when this machine can't carry it. `onLost` is called when it stops
 * working later: `broken` when the browser turned down something it was asked
 * to do, and not when the card itself went away. */
export type CreateEngine = (
  w: number,
  h: number,
  dpr: number,
  onLost: (broken: boolean) => void,
) => Promise<Engine | null>;

/* ---- reading the view ---- */

/** Bilinear sample of the view into `out` = [fill, vx, vy]. */
export function sampleView(
  v: FluidView,
  x: number,
  y: number,
  out: [number, number, number],
): void {
  const fx = Math.max(0, Math.min(v.cols - 1.001, x / v.cell - 0.5));
  const fy = Math.max(0, Math.min(v.rows - 1.001, y / v.cell - 0.5));
  const i = fx | 0;
  const j = fy | 0;
  const tx = fx - i;
  const ty = fy - j;
  const a = (j * v.cols + i) * 4;
  const b = a + v.cols * 4;
  const wa = (1 - tx) * (1 - ty);
  const wb = tx * (1 - ty);
  const wc = (1 - tx) * ty;
  const wd = tx * ty;
  const d = v.data;
  for (let k = 0; k < 3; k++)
    out[k] =
      d[a + k] * wa + d[a + 4 + k] * wb + d[b + k] * wc + d[b + 4 + k] * wd;
}

/** y of the main water surface at x: climbs from the floor through full
 * cells and stops at the first gap, so spray overhead is not "the surface".
 * Returns the floor when the column is dry. */
export function surfaceAt(v: FluidView, x: number, floor: number): number {
  const i = Math.max(0, Math.min(v.cols - 1, (x / v.cell) | 0));
  let y = floor;
  for (
    let j = Math.min(v.rows - 1, Math.floor((floor - 0.01) / v.cell));
    j >= 0;
    j--
  ) {
    const f = v.data[(j * v.cols + i) * 4];
    if (f < 0.12) break;
    if (f < 0.6) {
      y = (j + 1 - Math.min(1, f)) * v.cell;
      break;
    }
    y = j * v.cell;
  }
  return y;
}
