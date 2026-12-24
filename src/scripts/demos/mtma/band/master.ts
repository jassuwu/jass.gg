import { clamp, db, flush, pole } from "./util";

/**
 * The last thing before the speaker, the same for every direction: a low cut,
 * the volume, and a limiter that should never have anything to do. It remembers
 * what it was given, so anything that isn't a number stops here.
 */
export class Master {
  private gain = 0;
  private target = 1;
  private readonly glide: number;
  private readonly aCut: number;
  private lowL = 0;
  private lowR = 0;
  private readonly bufL: Float32Array;
  private readonly bufR: Float32Array;
  private at = 0;
  private duck = 1;
  private readonly recover: number;
  /** Most the limiter has ever pulled down, dB. Should stay 0. */
  worst = 0;

  constructor(
    rate: number,
    private readonly ceiling = db(-3),
  ) {
    this.glide = pole(4, rate);
    this.aCut = pole(28, rate);
    const look = Math.max(16, Math.floor(0.003 * rate));
    this.bufL = new Float32Array(look);
    this.bufR = new Float32Array(look);
    this.recover = pole(3, rate);
  }

  /** Linear. Glides over about a fifth of a second. */
  set volume(v: number) {
    this.target = Math.max(0, v);
  }
  jump(v: number): void {
    this.gain = this.target = Math.max(0, v);
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    const { bufL, bufR, ceiling } = this;
    const look = bufL.length;
    for (let s = 0; s < n; s++) {
      this.gain += (this.target - this.gain) * this.glide;
      const il = Number.isFinite(l[s]!) ? l[s]! : 0;
      const ir = Number.isFinite(r[s]!) ? r[s]! : 0;
      this.lowL += (il - this.lowL) * this.aCut;
      this.lowR += (ir - this.lowR) * this.aCut;
      const xl = (il - this.lowL) * this.gain;
      const xr = (ir - this.lowR) * this.gain;
      const peak = Math.max(Math.abs(xl), Math.abs(xr));
      const need = peak > ceiling ? ceiling / peak : 1;
      if (need < this.duck) this.duck += (need - this.duck) * 0.05;
      else this.duck += (need - this.duck) * this.recover;
      if (this.duck < 0.999)
        this.worst = Math.min(this.worst, 20 * Math.log10(this.duck));
      const yl = bufL[this.at]! * this.duck;
      const yr = bufR[this.at]! * this.duck;
      bufL[this.at] = flush(xl);
      bufR[this.at] = flush(xr);
      this.at = (this.at + 1) % look;
      l[s] = clamp(yl, -0.98, 0.98);
      r[s] = clamp(yr, -0.98, 0.98);
    }
    this.lowL = flush(this.lowL);
    this.lowR = flush(this.lowR);
  }
}
