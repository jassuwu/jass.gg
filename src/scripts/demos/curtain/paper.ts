/**
 * THE RECEIPTS. better-splitwise's own print (`better-splitwise-bill.ts`), one
 * after another down two long rolls let go from the flies. The paper is a
 * line with a stiffness: every frame it is laid out again from the top, down
 * through whatever air there is, along the floor in the folds it lands in,
 * and out to an end that remembers being rolled up.
 */
import { LENGTH, WIDTH } from "../better-splitwise-bill";
import { CUE } from "./cues";
import { clamp, ramp } from "./maths";

const SEGS = 150;
export const PAPER_FLOATS = 8;

export class Roll {
  readonly data = new Float32Array((SEGS + 1) * 2 * PAPER_FLOATS);
  private readonly long: number;

  constructor(
    private readonly x: number,
    private readonly z: number,
    private readonly wide: number,
    private readonly high: number,
    private readonly late: number,
    private readonly yaw: number,
  ) {
    this.long = high + 2.6;
  }

  /** Reuse for every roll: two triangles a step, along the strip. */
  static index(): Uint16Array {
    const o: number[] = [];
    for (let i = 0; i < SEGS; i++) {
      const a = i * 2;
      o.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    return new Uint16Array(o);
  }

  step(t: number, wind: number): boolean {
    const s = t - CUE.paper - this.late;
    if (s < 0) return false;
    /* It falls until there is no more of it. */
    const out = Math.min(this.long, 1.2 + s * 2.2 + s * s * 5.5);
    const down = Math.min(out, this.high);
    const pile = out - down;
    const settle = 1 - ramp(0.6, 3.2, s);
    const ds = out / SEGS;
    const [c, n] = [Math.cos(this.yaw), Math.sin(this.yaw)];
    const print = (this.wide * LENGTH) / WIDTH;
    let y = this.high;
    let f = 0;
    let k = 0;
    for (let i = 0; i <= SEGS; i++) {
      const l = i * ds;
      let twist = 0;
      let nx = 0;
      let nz = 1;
      let ny = 0;
      if (l < down) {
        const hang = l / this.high;
        /* A wave runs down it, and dies away as it comes to rest. */
        const a = (0.1 + 0.3 * settle) * hang;
        const w = l * 2.1 - s * 5.2;
        y = this.high - l;
        f =
          Math.sin(w) * a * 0.6 +
          Math.sin(l * 0.9 + t * 0.7 + this.x) * 0.1 * hang +
          wind * hang * hang * 0.5;
        const slope =
          Math.cos(w) * a * 1.26 +
          Math.cos(l * 0.9 + t * 0.7 + this.x) * 0.09 * hang;
        ny = slope;
        twist =
          Math.sin(l * 0.8 + t * 0.5 + this.x * 2) * 0.32 * hang +
          settle * Math.sin(l * 1.7 - s * 4) * 0.5 * hang;
        /* The free end curls up while it is still in the air. */
        const tip = out - l;
        if (pile <= 0 && tip < 0.9) {
          const q = (0.9 - tip) / 0.9;
          const th = q * q * 5.2;
          y = this.high - (out - 0.9) - Math.sin(th) * 0.19;
          f += (1 - Math.cos(th)) * 0.19;
          nz = Math.cos(th);
          ny = Math.sin(th);
        }
        k = f;
      } else {
        /* What is left lands in folds, each a little shorter than the last. */
        const e = l - down;
        const fold = 0.62;
        const j = Math.floor(e / fold);
        const q = e / fold - j;
        const r = 0.36 - j * 0.03;
        const go = j % 2 ? 1 - q : q;
        const at = Math.sin((go - 0.5) * Math.PI) * 0.5 + 0.5;
        f = k * (1 - clamp(e * 2)) + r * at - 0.04 + j * 0.02;
        y =
          0.012 +
          e * 0.045 +
          Math.sin(q * Math.PI) * (0.1 - j * 0.012) * (1 - 0.5 * settle);
        const lean = Math.cos(q * Math.PI) * 0.7 * (j % 2 ? -1 : 1);
        nz = -lean;
        ny = Math.sqrt(1 - lean * lean);
        twist = j * 0.11;
      }
      const m = Math.hypot(ny, nz) || 1;
      ny /= m;
      nz /= m;
      const [tc, tn] = [Math.cos(twist), Math.sin(twist)];
      nx = nz * tn;
      nz *= tc;
      const v = (l + (this.x > 0 ? 0.6 : 0)) / print;
      for (let side = 0; side < 2; side++) {
        const w = (side - 0.5) * this.wide;
        const px = w * tc;
        const pz = f - w * tn;
        const o = (i * 2 + side) * PAPER_FLOATS;
        this.data[o] = this.x + px * c + pz * n;
        this.data[o + 1] = y;
        this.data[o + 2] = this.z - px * n + pz * c;
        this.data[o + 3] = nx * c + nz * n;
        this.data[o + 4] = ny;
        this.data[o + 5] = -nx * n + nz * c;
        this.data[o + 6] = side;
        this.data[o + 7] = v;
      }
    }
    return true;
  }
}
