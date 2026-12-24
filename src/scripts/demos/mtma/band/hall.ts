import { clamp, flush, pole } from "./util";

/**
 * A room, as a feedback delay network: sixteen echoes that keep feeding each
 * other, each drifting slightly so no pair ever settles into a metallic ring.
 * Bass and treble die at their own rates, which is what makes a space sound
 * made of wood rather than of maths.
 */
export interface HallShape {
  /** Seconds to fall 60 dB in the middle of the range. */
  readonly tail: number;
  /** Tail above ~4 kHz, as a fraction of `tail`. Low is soft furnishing. */
  readonly high: number;
  /** Tail below ~200 Hz, as a fraction of `tail`. Over 1 is a hall. */
  readonly low: number;
  /** 0.3 a closet, 1 a room, 2 a church. Scales the echo spacing. */
  readonly size: number;
  /** Seconds before the first echo. Distance from the back wall. */
  readonly gap: number;
  /** Low cut on what enters, Hz. Keeps bass notes from turning to fog. */
  readonly cut: number;
}

const LINES = 16;
// Mutually prime-ish, spread so echoes never bunch. Samples at 48 kHz, size 1.
const LENGTHS = [
  1153, 1277, 1423, 1583, 1747, 1933, 2129, 2351, 2593, 2857, 3163, 3491, 3851,
  4253, 4691, 5179,
];
const DIFFUSE = [142, 107, 379, 277, 151, 113, 397, 263];

class Ring {
  readonly data: Float32Array;
  readonly mask: number;
  at = 0;
  constructor(min: number) {
    let n = 1;
    while (n < min) n <<= 1;
    this.data = new Float32Array(n);
    this.mask = n - 1;
  }
}

export class Hall {
  private readonly pre: Ring;
  private readonly preLen: number;
  private readonly ap: Ring[] = [];
  private readonly apLen: number[] = [];
  private readonly len = new Float32Array(LINES);
  private readonly hi = new Float32Array(LINES);
  private readonly lo = new Float32Array(LINES);
  private readonly gMid = new Float32Array(LINES);
  private readonly gLow = new Float32Array(LINES);
  private readonly gHigh = new Float32Array(LINES);
  private readonly tap = new Float32Array(LINES);
  private readonly phase = new Float32Array(LINES);
  private readonly step = new Float32Array(LINES);
  private readonly back = new Float64Array(LINES);
  private readonly slide = new Float64Array(LINES);
  /** All sixteen delay lines, end to end, so one index walks them all. */
  private readonly tank: Float32Array;
  private readonly mask: number;
  private head = 0;
  private readonly depth: number;
  private readonly aHigh: number;
  private readonly aLow: number;
  private readonly aCut: number;
  private cutL = 0;
  private cutR = 0;
  private energy = 0;

  constructor(rate: number, shape: HallShape) {
    const k = (rate / 48000) * clamp(shape.size, 0.2, 3);
    this.preLen = Math.max(1, Math.floor(shape.gap * rate));
    this.pre = new Ring((this.preLen + 2) * 2);
    for (const d of DIFFUSE) {
      const n = Math.max(8, Math.floor(d * Math.min(1.6, k)));
      this.ap.push(new Ring(n + 2));
      this.apLen.push(n);
    }
    this.depth = 6 * (rate / 48000);
    let span = 1;
    while (span < LENGTHS[LINES - 1]! * k + this.depth * 2 + 8) span <<= 1;
    this.tank = new Float32Array(span * LINES);
    this.mask = span - 1;
    for (let i = 0; i < LINES; i++) {
      const n = LENGTHS[i]! * k;
      this.len[i] = n;
      const g = (t: number): number =>
        Math.pow(10, (-3 * n) / (Math.max(0.05, t) * rate));
      this.gMid[i] = g(shape.tail);
      this.gLow[i] = g(shape.tail * shape.low);
      this.gHigh[i] = g(shape.tail * shape.high);
      this.phase[i] = (i * 2.399963) % (2 * Math.PI);
      this.step[i] = (2 * Math.PI * (0.11 + 0.037 * i)) / rate;
    }
    this.aHigh = pole(4000, rate);
    this.aLow = pole(200, rate);
    this.aCut = pole(shape.cut, rate);
  }

  /** Reads inL/inR, ADDS the room into outL/outR. */
  render(
    inL: Float32Array,
    inR: Float32Array,
    outL: Float32Array,
    outR: Float32Array,
    n: number,
  ): void {
    const {
      tap,
      len,
      phase,
      step,
      hi,
      lo,
      gMid,
      gLow,
      gHigh,
      depth,
      back,
      slide,
      tank,
      mask,
      aHigh,
      aLow,
    } = this;
    const pre = this.pre;
    const span = mask + 1;
    // The drift is far slower than a block, so it's a straight line within one.
    for (let i = 0; i < LINES; i++) {
      const from = len[i]! + depth * (1 + Math.sin(phase[i]!));
      phase[i] = (phase[i]! + step[i]! * n) % (2 * Math.PI);
      const to = len[i]! + depth * (1 + Math.sin(phase[i]!));
      back[i] = from;
      slide[i] = (to - from) / n;
    }
    let head = this.head;
    let energy = 0;
    for (let s = 0; s < n; s++) {
      this.cutL += (inL[s]! - this.cutL) * this.aCut;
      this.cutR += (inR[s]! - this.cutR) * this.aCut;
      // The pre-delay ring holds left and right interleaved.
      pre.data[pre.at] = inL[s]! - this.cutL;
      pre.data[(pre.at + 1) & pre.mask] = inR[s]! - this.cutR;
      const r = (pre.at - this.preLen * 2) & pre.mask;
      let xl = pre.data[r]!;
      let xr = pre.data[(r + 1) & pre.mask]!;
      pre.at = (pre.at + 2) & pre.mask;

      for (let i = 0; i < 4; i++) {
        xl = this.allpass(i, xl);
        xr = this.allpass(i + 4, xr);
      }

      let sum = 0;
      for (let i = 0; i < LINES; i++) {
        const d = back[i]! + slide[i]! * s;
        const whole = d | 0;
        const f = d - whole;
        const base = i * span;
        const x0 = tank[base + ((head - whole) & mask)]!;
        const x1 = tank[base + ((head - whole - 1) & mask)]!;
        const v = x0 + (x1 - x0) * f;
        // Three bands, three decay rates.
        const h = hi[i]! + (v - hi[i]!) * aHigh;
        const w = lo[i]! + (v - lo[i]!) * aLow;
        hi[i] = h;
        lo[i] = w;
        const y = w * gLow[i]! + (h - w) * gMid[i]! + (v - h) * gHigh[i]!;
        tap[i] = y;
        sum += y;
      }

      // Householder mix: every line hears every other, energy unchanged.
      const m = sum * (2 / LINES);
      xl *= 0.35;
      xr *= 0.35;
      let l = 0;
      let rr = 0;
      for (let i = 0; i < LINES; i += 4) {
        const a = tap[i]!;
        const b = tap[i + 1]!;
        const c = tap[i + 2]!;
        const d = tap[i + 3]!;
        const base = i * span + head;
        // The tiny constant keeps a dying tail out of denormal range.
        tank[base] = a - m + xl + 1e-18;
        tank[base + span] = b - m + xr + 1e-18;
        tank[base + span * 2] = c - m - xl + 1e-18;
        tank[base + span * 3] = d - m - xr + 1e-18;
        const sign = i & 4 ? -0.35 : 0.35;
        l += (a + c) * sign;
        rr += (b + d) * sign;
      }
      head = (head + 1) & mask;
      outL[s] = outL[s]! + l;
      outR[s] = outR[s]! + rr;
      energy += l * l + rr * rr;
    }
    this.head = head;
    this.energy = energy / n;
  }

  /** Mean square of the last block, to know when the tail is over. */
  get level(): number {
    return this.energy;
  }

  private allpass(i: number, x: number): number {
    const ring = this.ap[i]!;
    const d = ring.data[(ring.at - this.apLen[i]!) & ring.mask]!;
    const y = x - 0.62 * d;
    ring.data[ring.at] = flush(y);
    ring.at = (ring.at + 1) & ring.mask;
    return d + 0.62 * y;
  }
}
