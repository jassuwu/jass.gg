/**
 * THE FLOOD, volume engine: what its two halves share. engine-volume.ts moves
 * the water and volume-paint.ts draws it. All either knows of the other is the
 * two interfaces at the end of this file.
 */

/* The flags the spec fixes. TypeScript's own DOM types know the WebGPU
   interfaces but not these globals. */
export const BUF = {
  MAP_READ: 1,
  COPY_SRC: 4,
  COPY_DST: 8,
  INDEX: 16,
  UNIFORM: 64,
  STORAGE: 128,
  INDIRECT: 256,
  QUERY_RESOLVE: 512,
} as const;
export const TEX = {
  COPY_DST: 2,
  TEXTURE_BINDING: 4,
  STORAGE_BINDING: 8,
  RENDER_ATTACHMENT: 16,
} as const;

export const HALF: GPUTextureFormat = "rgba16float";

export async function compile(
  device: GPUDevice,
  code: string,
): Promise<GPUShaderModule | null> {
  const m = device.createShaderModule({ code });
  const info = await m.getCompilationInfo();
  const bad = info.messages.filter((x) => x.type === "error");
  for (const x of bad)
    console.warn(
      `flood/volume wgsl ${x.lineNum}: ${x.message}\n${code.split("\n")[x.lineNum - 1]}`,
    );
  return bad.length ? null : m;
}

/** What the solver hands the picture. The buffers are replaced on a resize and
 * swapped while the tank drains, so never keep one past the next `wire`. */
export interface Water {
  /** `U` in volume-sim.ts. */
  uni: GPUBuffer;
  /** How many drops at byte 16 and how much foam at byte 32, for
   * `drawIndirect`. */
  args: GPUBuffer;
  /** Water too thin for the field, and the tears still hanging on: `Drop`. */
  drops: GPUBuffer;
  blobs: GPUBuffer;
  /** Slots of `Foam`, `POOL` of them. */
  foam: GPUBuffer;
  /** The body of water in half cells, y up: density, then velocity in px/s. */
  vol: GPUTexture;
  /** The least and the most of it behind each half cell of screen. */
  occ: GPUBuffer;
  /** The waterline, whichever way the tank is held: one texel a half cell, y
   * up like `vol`. x: px of water over this point against gravity, or
   * less than 0 for how far above the water it is, down to -12 half cells. yz:
   * how that grows, px a px, to the right and down the screen: (0, 1) in calm
   * water that stands upright. It only knows the sheet against the glass: with
   * the tank flat (`tilt.w`) the water lies on the page, and this says dry. */
  depth: GPUTexture;
  /** The ripples the light is bent through: slope, height, speed. */
  rip: GPUTexture;
  /** The small waves, `sheet` for `ripple` in volume-skin.ts. */
  skin: GPUTexture;
  /** Anything else the solver draws into the drops layer by itself: HALF, one
   * sample, added up. */
  streams: ((pass: GPURenderPassEncoder) => void) | null;
}

/** Times a pass, if the bench is watching. */
export type Clock = (pass: string) => {
  timestampWrites?: GPURenderPassTimestampWrites;
};

/** The picture. */
export interface Paint {
  /** The passes it has a time for, in order. */
  readonly passes: readonly string[];
  /** Pixels of light per css px, `cam.z` in the shaders. */
  readonly scale: number;
  /** Its textures are new, and the light has to be there at once. */
  readonly unlit: boolean;
  /** It has the page, so there is something to draw. */
  readonly ready: boolean;
  /** New textures, a new canvas. Call `wire` after it. */
  size(w: number, h: number, dpr: number, tier: number): void;
  wire(water: Water): void;
  page(from: HTMLCanvasElement): void;
  /** Every pass, and the canvas. `blobs`: how many tears are hanging on. */
  draw(enc: GPUCommandEncoder, blobs: number, clocked: Clock): void;
}

/** null when this machine can't draw it. */
export type CreatePaint = (
  device: GPUDevice,
  canvas: HTMLCanvasElement,
) => Promise<Paint | null>;
