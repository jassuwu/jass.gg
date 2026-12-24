/**
 * THE MONEY. subway-cursors pays in ampersands, off the page's best glyph, and
 * so does the house: what the reader throws is what the runner picks up. Real
 * throws, real bounces, and then the slow last spin of a coin lying down,
 * which is a formula because a solver never quite gets there.
 */
import { CUE } from "./cues";
import { about, both, clamp, hash, spin, type Quat, type V3 } from "./maths";

const G = 9.8 * 1.35;
const MOST = 180;
export const COIN_FLOATS = 8;

interface Coin {
  p: V3;
  v: V3;
  q: Quat;
  w: V3;
  /** Set once it is on its edge and going round: seconds since. */
  down: number;
  tilt: number;
  turn: number;
  hits: number;
  mine: boolean;
}

export class Till {
  readonly data = new Float32Array(MOST * COIN_FLOATS);
  count = 0;
  private coins: Coin[] = [];
  private rained = 0;
  private r: number;
  /** A coin met the boards: pan, how hard, which bounce. Or the board: a key. */
  onLand: (at: V3, force: number, hits: number, mine: boolean) => void =
    () => {};
  /** Where the pit's keys are, and what to do about one that is hit. */
  pit?: { z: number; top: number; half: number; hit: (at: V3) => void };

  constructor(
    size: number,
    private readonly wing: number,
    private readonly high: number,
  ) {
    this.r = size;
  }

  private add(p: V3, v: V3, w: V3, mine: boolean): void {
    if (this.coins.length >= MOST) this.coins.shift();
    const q = about([1, 0, 0], hash(this.coins.length + p[0]) * 6);
    this.coins.push({ p, v, q, w, down: -1, tilt: 0, turn: 0, hits: 0, mine });
  }

  /** From the house to a place on the stage, with some wrist. */
  toss(from: V3, to: V3, flight: number): void {
    const v: V3 = [
      (to[0] - from[0]) / flight,
      (to[1] - from[1] + 0.5 * G * flight * flight) / flight,
      (to[2] - from[2]) / flight,
    ];
    const s = Math.random() * 2 - 1;
    this.add([...from], v, [-14 - Math.random() * 8, s * 5, s * 6], true);
  }

  step(t: number, dt: number): void {
    /* The shower: more than anybody could count, for a bar and a half. */
    while (this.rained < 84 && t > CUE.coins - 0.75 + this.rained * 0.036) {
      const i = this.rained++;
      if (t - CUE.coins > 4) continue;
      const x = (hash(i * 3 + 1) - 0.5) * 2 * this.wing;
      this.add(
        [x, this.high + hash(i * 3 + 2), -0.4 - hash(i * 3 + 3) * 4.2],
        [(hash(i + 50) - 0.5) * 1.6, -1.5, (hash(i + 70) - 0.5) * 1.2],
        [
          (hash(i + 90) - 0.5) * 26,
          (hash(i + 91) - 0.5) * 12,
          (hash(i + 92) - 0.5) * 26,
        ],
        false,
      );
    }
    const h = Math.min(dt, 0.05) / 2;
    for (let k = 0; k < 2; k++) for (const c of this.coins) this.move(c, h);
    this.coins = this.coins.filter((c) => c.p[1] > -3);
    this.count = this.coins.length;
    this.coins.forEach((c, i) => {
      const o = i * COIN_FLOATS;
      this.data.set(c.p, o);
      this.data[o + 3] = this.r;
      this.data.set(c.q, o + 4);
    });
  }

  private move(c: Coin, h: number): void {
    const { r, pit } = this;
    if (c.down >= 0) {
      /* Going round and lying down, faster as it gets lower. */
      c.down += h;
      const k = clamp(1 - c.down / 0.95);
      const tilt = c.tilt * k ** 1.5;
      c.turn += h * (5 + 16 / Math.sqrt(tilt + 0.05)) * (k > 0 ? 1 : 0);
      const slide = Math.exp(-h * 3.2);
      c.v[0] *= slide;
      c.v[2] *= slide;
      c.p[0] += c.v[0] * h;
      c.p[2] += c.v[2] * h;
      c.p[1] = r * Math.sin(tilt) + r * 0.11;
      const lean: V3 = [Math.cos(c.turn), 0, Math.sin(c.turn)];
      c.q = both(
        about(lean, tilt),
        both(about([0, 1, 0], c.turn * 0.12), about([1, 0, 0], -Math.PI / 2)),
      );
      return;
    }
    c.v[1] -= G * h;
    for (let i = 0; i < 3; i++) c.p[i]! += c.v[i]! * h;
    c.q = spin(c.q, c.w, h);
    if (
      pit &&
      c.p[2] > 0.35 &&
      c.v[1] < 0 &&
      Math.abs(c.p[0]) < pit.half &&
      Math.abs(c.p[2] - pit.z) < 1.1
    ) {
      const top = pit.top - (c.p[2] - pit.z) * 0.42 + r * 0.5;
      if (c.p[1] < top) {
        c.p[1] = top;
        c.v = [c.v[0] * 0.7, -c.v[1] * 0.42, c.v[2] * 0.6 + 0.7];
        pit.hit(c.p);
      }
      return;
    }
    /* Past the lip there is no floor. */
    if (c.p[2] > 0.1 || c.p[1] > r * 0.75 || c.v[1] > 0) return;
    const hard = -c.v[1];
    this.onLand(c.p, clamp(hard / 7), c.hits, c.mine);
    c.hits++;
    c.p[1] = r * 0.75;
    c.v = [c.v[0] * 0.72, hard * (0.44 - 0.05 * c.hits), c.v[2] * 0.72];
    c.w = [
      c.w[2] * 0.4 + (Math.random() - 0.5) * 12,
      c.w[1] * 0.7,
      (Math.random() - 0.5) * 14,
    ];
    if (c.v[1] < 0.85) {
      c.down = 0;
      c.tilt = 0.75;
      c.turn = Math.random() * 6;
    }
  }
}
