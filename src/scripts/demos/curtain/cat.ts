/**
 * ONANDEMO'S CAT, IN BLOCKS. The package ships one sheet of thirty-two
 * drawings, thirty-two pixels square. This reads that sheet, and gives every
 * pixel a block: deep in the middle of the cat, shallow at its edges, so the
 * drawing is a plush toy from the front and still the drawing. What it does
 * is the package's too. It walks on, it sits, and then it goes wherever the
 * reader's light goes, because that is the only thing it has ever done.
 */
import { CUE } from "./cues";
import { chase, clamp, hash, pose, ramp, type Mat } from "./maths";
/* The package keeps its sheet to itself, so this is a copy of the file it is
   built from: `src/presets/neko.gif` in onandemo 0.0.2 (MIT). The drawings are
   the oneko bitmaps, public domain; the receipts are in its NOTICE.md. */
import sheet from "./neko.gif";

/** The drawings it needs, by where they are on the sheet. */
const POSES = {
  sit: [3, 3],
  up: [7, 3],
  yawn: [3, 2],
  east: [3, 0],
  east2: [3, 1],
  west: [4, 2],
  west2: [4, 3],
  lick: [5, 0],
  lick2: [6, 0],
  lick3: [7, 0],
} as const;
type Pose = keyof typeof POSES;

export interface Litter {
  /** Four floats a block: middle x and y from the feet, half depth, ink. */
  blocks: Float32Array;
  range: Record<Pose, readonly [from: number, count: number]>;
}

export async function litter(): Promise<Litter> {
  const img = new Image();
  img.src = typeof sheet === "string" ? sheet : sheet.src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const blocks: number[] = [];
  const range = {} as Record<Pose, readonly [number, number]>;
  for (const [name, [cx, cy]] of Object.entries(POSES) as [
    Pose,
    readonly [number, number],
  ][]) {
    const { data } = g.getImageData(cx * 32, cy * 32, 32, 32);
    const solid = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < 32 && y < 32 && data[(y * 32 + x) * 4 + 3]! > 127;
    const from = blocks.length / 4;
    let foot = 31;
    while (
      foot > 0 &&
      !Array.from({ length: 32 }, (_, x) => solid(x, foot)).includes(true)
    )
      foot--;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        if (!solid(x, y)) continue;
        /* How far to the nearest edge, which is how fat the cat is here. */
        let d = 9;
        for (let j = -6; j <= 6; j++)
          for (let i = -6; i <= 6; i++)
            if (!solid(x + i, y + j)) d = Math.min(d, Math.hypot(i, j));
        const ink = data[(y * 32 + x) * 4]! < 128 ? 1 : 0;
        const deep = 1.2 + 5.2 * Math.sqrt(clamp((d - 1) / 5));
        blocks.push(x - 15.5, foot - y + 0.5, deep - ink * 0.55, ink);
      }
    range[name] = [from, blocks.length / 4 - from];
  }
  return { blocks: new Float32Array(blocks), range };
}

const HOME = { x: 0, z: -1.15 };

export class Cat {
  x = -9;
  z = HOME.z;
  private dir: 1 | -1 = 1;
  private pitch = 0;
  private far = 0;
  private hop = 0;
  private pose: Pose = "east";
  /** Somebody threw something at it. */
  private startle = 0;

  constructor(
    private readonly size: number,
    private readonly wing: number,
  ) {
    this.x = -wing;
  }

  see(): void {
    this.startle = 0.7;
  }

  /** `light` is where the reader has put the spot, if they have. */
  step(t: number, dt: number, light: number | undefined): void {
    this.startle = Math.max(0, this.startle - dt);
    const bowing =
      (t > CUE.bow - 0.7 && t < CUE.bow + 1.9) || t > CUE.bow2 - 0.7;
    const free = t > CUE.sit + 0.6 && !bowing && light !== undefined;
    const to = free ? clamp(light, -this.wing * 0.5, this.wing * 0.5) : HOME.x;
    const gap = to - this.x;
    /* It rests inside a radius and runs outside it: the package's own rule. */
    this.far = Math.abs(gap) > (this.far ? 0.1 : free ? 0.9 : 0.12) ? 1 : 0;
    if (t < CUE.cat) this.far = 0;
    if (this.far) {
      this.dir = gap > 0 ? 1 : -1;
      const pace = t < CUE.sit ? this.wing / 1.55 : 5.2;
      this.x += this.dir * Math.min(Math.abs(gap), pace * dt);
      const beat = Math.floor(t * 6) % 2;
      this.pose =
        this.dir > 0 ? (beat ? "east" : "east2") : beat ? "west" : "west2";
      this.hop = Math.abs(Math.sin(t * 6 * Math.PI)) * 0.05;
    } else {
      this.hop = chase(this.hop, 0, 20, dt);
      const lick = t > 12.9 && t < 13.9;
      const jump = t > CUE.sit - 0.1 && t < CUE.sit + 0.5;
      this.pose =
        this.startle > 0 || jump
          ? "up"
          : lick
            ? (["lick", "lick2", "lick3", "lick2"] as const)[
                Math.floor(t * 8) % 4
              ]!
            : t > CUE.names + 1.2 && t < CUE.names + 1.75
              ? "yawn"
              : "sit";
      if (jump)
        this.hop = Math.sin(clamp((t - CUE.sit + 0.1) / 0.32) * Math.PI) * 0.34;
    }
    const down =
      ramp(CUE.bow, CUE.bow + 0.35, t) *
        (1 - ramp(CUE.bow + 0.95, CUE.bow + 1.4, t)) *
        0.62 +
      ramp(CUE.bow2, CUE.bow2 + 0.4, t) *
        (1 - ramp(CUE.bow2 + 1.5, CUE.bow2 + 2.1, t)) *
        0.86;
    this.pitch = down;
    if (t > CUE.bow2 + 2.1 && t < CUE.cut) {
      this.pose = "up";
      this.hop =
        /* Once a second. It is a white cat on a dark stage, and any faster
         than that it is a lamp. */
        Math.abs(Math.sin((t - CUE.bow2 - 2.1) * Math.PI)) * 0.2;
    }
  }

  get at(): { pose: Pose; model: Mat } {
    const squash = 1 + this.hop * 0.25 - this.pitch * 0.05;
    return {
      pose: this.pose,
      model: pose(
        [this.x, this.hop, this.z],
        [this.size, this.size * squash, this.size],
        this.pitch,
        0,
        (hash(1) - 0.5) * 0.01,
      ),
    };
  }
}
