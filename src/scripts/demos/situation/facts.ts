/**
 * EVERYTHING THE ROOM KNOWS. Where the pointer is and how fast, how far down
 * the page, how long it has been open, the time where the reader is, which rows
 * were rested on and for how long, and how many frames this is managing. All of
 * it is measured here, on this page, and forgotten when the act ends. Nothing
 * is asked of anybody and nothing is sent.
 */
import type { PagePicture } from "@/scripts/page-capture";

import { clamp, mix } from "./mesh";

export interface Row {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Milliseconds spent on it since the page opened. */
  rest: number;
}

interface Step {
  t: number;
  x: number;
  y: number;
}

const two = (n: number): string => String(Math.floor(n)).padStart(2, "0");
const four = (n: number): string => String(Math.round(n)).padStart(4, "0");
const clockOf = (d: Date): string =>
  `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

/** How far back counts as a change of mind and not a hand settling. */
const SHAKE = 12;

/**
 * THE HAND, AS THE CAMERAS SEE IT. Every camera in the room follows the pointer,
 * so a hand that goes back and forth would turn forty bright pictures over as
 * fast as a wrist can go, which is a strobe. One flick goes straight through.
 * From the second change of mind inside a second the cameras start to lag, and
 * a hand that keeps shaking ends up as a pointer that hardly moves.
 */
export class Steady {
  x: number;
  y: number;
  private readonly axes: Array<{
    mid: number;
    out: number;
    top: number;
    way: number;
  }>;
  private turns = 0;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.axes = [x, y].map((v) => ({ mid: v, out: v, top: v, way: 0 }));
  }

  /** True while the hand is being held back. */
  get shaken(): boolean {
    return this.turns > 1.2;
  }

  step(dt: number, x: number, y: number): void {
    this.turns *= Math.exp(-dt / 1.3);
    [x, y].forEach((v, i) => {
      const a = this.axes[i];
      const back = (v - a.top) * (a.way || 1);
      if (!a.way && Math.abs(back) > SHAKE) a.way = Math.sign(back);
      else if (back < -SHAKE) {
        a.way = -a.way;
        this.turns = Math.min(5, this.turns + 1);
      } else if (back < 0) return;
      a.top = v;
    });
    const lag = 0.75 * clamp((this.turns - 1.1) / 1.1);
    const k = lag > 0.002 ? 1 - Math.exp(-dt / lag) : 1;
    [x, y].forEach((v, i) => {
      const a = this.axes[i];
      a.mid = mix(a.mid, v, k);
      a.out = mix(a.out, a.mid, k);
    });
    this.x = this.axes[0].out;
    this.y = this.axes[1].out;
  }
}

export class Facts {
  x = 0;
  y = 0;
  /** Where the pointer really is, for the numbers. */
  private hand = [0, 0];
  speed = 0;
  /** Pixels travelled since the room opened. */
  gone = 0;
  fps = 60;
  /** Seconds since the pointer last went anywhere. */
  idle = 0;
  private readonly trail: Step[] = [];
  readonly heat: Uint8Array;
  readonly gw = 128;
  readonly gh: number;
  private readonly slow: Float32Array;
  private readonly fast: Float32Array;
  private readonly pen: CanvasRenderingContext2D;
  private readonly strip: CanvasRenderingContext2D;
  private readonly face: string;
  private turn = 0;
  private asked = 0;

  constructor(
    private readonly page: PagePicture,
    readonly rows: Row[],
    private readonly machine: string,
  ) {
    this.gh = clamp(Math.round((this.gw * page.height) / page.width), 32, 512);
    this.slow = new Float32Array(this.gw * this.gh);
    this.fast = new Float32Array(this.gw * this.gh);
    this.heat = new Uint8Array(this.gw * this.gh * 2);
    this.face = machine;
    const canvas = (w: number, h: number): CanvasRenderingContext2D => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c.getContext("2d", { alpha: false, willReadFrequently: true })!;
    };
    this.pen = canvas(1024, 768);
    this.strip = canvas(512, 128);
    /* Whatever the reader has already lingered on is still warm. */
    const k = this.gw / page.width;
    for (const r of rows) {
      const warm = clamp(r.rest / 3500) * 0.75;
      if (warm < 0.02) continue;
      for (let j = Math.floor(r.y * k); j <= (r.y + r.h) * k; j++)
        for (let i = Math.floor(r.x * k); i <= (r.x + r.w) * k; i++) {
          const at = j * this.gw + i;
          if (i >= 0 && i < this.gw && j >= 0 && j < this.gh)
            this.slow[at] = warm;
        }
    }
    for (let i = 0; i < 4; i++) this.sheet(i, new Date());
  }

  get sheets(): HTMLCanvasElement {
    return this.pen.canvas;
  }
  get clock(): HTMLCanvasElement {
    return this.strip.canvas;
  }

  start(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.hand = [x, y];
    this.trail.length = 0;
    this.trail.push({ t: 0, x, y });
  }

  /** One frame on. `x` and `y` are what the cameras follow, `hand` is where the
   * pointer is: the pictures are of the first and the numbers of the second. */
  step(
    t: number,
    dt: number,
    x: number,
    y: number,
    hand: [number, number],
  ): void {
    const moved = Math.hypot(hand[0] - this.hand[0], hand[1] - this.hand[1]);
    this.hand = hand;
    this.gone += moved;
    this.idle = moved > 0.4 ? 0 : this.idle + dt;
    this.speed = mix(
      this.speed,
      moved / Math.max(dt, 0.004),
      1 - Math.exp(-dt * 9),
    );
    const far = Math.hypot(x - this.x, y - this.y);
    this.fps = mix(this.fps, 1 / Math.max(dt, 0.004), 1 - Math.exp(-dt * 1.5));
    const k = this.gw / this.page.width;
    const cool = Math.exp(-dt / 26);
    const quick = Math.exp(-dt / 0.42);
    for (let i = 0; i < this.slow.length; i++) {
      this.slow[i] *= cool;
      this.fast[i] *= quick;
    }
    const n = Math.min(24, Math.ceil((far * k) / 0.8) + 1);
    for (let q = 1; q <= n; q++) {
      const cx = mix(this.x, x, q / n) * k;
      const cy = mix(this.y, y, q / n) * k;
      for (let j = Math.floor(cy) - 3; j <= cy + 4; j++)
        for (let i = Math.floor(cx) - 3; i <= cx + 4; i++) {
          if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) continue;
          const d = (i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2;
          const at = j * this.gw + i;
          this.slow[at] = Math.min(
            0.8,
            this.slow[at] + (Math.exp(-d / 3) * (dt * 0.4 + far * 0.0009)) / n,
          );
          if (far > 0.4)
            this.fast[at] = Math.max(this.fast[at], Math.exp(-d / 1.4));
        }
    }
    for (let i = 0; i < this.slow.length; i++) {
      this.heat[i * 2] = this.slow[i] * 255;
      this.heat[i * 2 + 1] = this.fast[i] * 255;
    }
    for (const r of this.rows)
      if (y >= r.y - 4 && y <= r.y + r.h + 4 && x >= r.x && x <= r.x + r.w)
        r.rest += dt * 1000;
    this.x = x;
    this.y = y;
    this.trail.push({ t, x, y });
    while (this.trail.length > 2 && this.trail[1].t < t - 5) this.trail.shift();
  }

  /** Where it was at `t`. */
  when(t: number): [number, number] {
    const s = this.trail;
    if (!s.length) return [this.x, this.y];
    let i = s.length - 1;
    while (i > 0 && s[i].t > t) i--;
    const a = s[i];
    const b = s[Math.min(i + 1, s.length - 1)];
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 0;
    return [mix(a.x, b.x, k), mix(a.y, b.y, k)];
  }

  /** Twenty-four places along the way from `a` to `b`, for a line. */
  path(out: Float32Array, a: number, b: number): void {
    for (let i = 0; i < 24; i++) {
      const [x, y] = this.when(mix(a, b, i / 23));
      out[i * 4] = x;
      out[i * 4 + 1] = y;
    }
  }

  /** The clocks, ten times a second, and one of the four sheets with them. */
  write(t: number): boolean {
    if (t - this.asked < 0.1) return false;
    this.asked = t;
    const now = new Date();
    const c = this.strip;
    c.fillStyle = "#000";
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = "#fff";
    c.textBaseline = "middle";
    c.font = `26px ${this.face}`;
    c.fillText(clockOf(now), 2, 17);
    c.fillText(clockOf(new Date(now.getTime() - 2000)), 2, 49);
    c.fillText(this.hand.map(four).join(" "), 2, 81);
    c.fillText(`${four(this.speed)} px/s`, 2, 113);
    this.sheet((this.turn = (this.turn + 1) % 4), now);
    return true;
  }

  private sheet(i: number, now: Date): void {
    const c = this.pen;
    c.save();
    c.translate((i & 1) * 512, (i >> 1) * 384);
    c.beginPath();
    c.rect(0, 0, 512, 384);
    c.clip();
    c.fillStyle = "#000";
    c.fillRect(0, 0, 512, 384);
    c.textBaseline = "alphabetic";
    const set = (
      s: string,
      x: number,
      y: number,
      px: number,
      ink: string,
    ): void => {
      c.font = `${px}px ${this.machine}`;
      c.fillStyle = ink;
      c.fillText(s, x, y);
    };
    if (i === 0) {
      set(clockOf(now), 24, 190, 98, "#ffae2b");
      const up = performance.now() / 1000;
      set(`${two(up / 60)}:${two(up % 60)}`, 24, 310, 76, "#a8620c");
      c.fillStyle = "#ffae2b";
      c.fillRect(24, 226, 464 * (now.getMilliseconds() / 1000), 5);
    } else if (i === 1) {
      set("x", 26, 160, 60, "#1d7a4a");
      set(four(this.hand[0]), 96, 168, 156, "#4dffa0");
      set("y", 26, 322, 60, "#1d7a4a");
      set(four(this.hand[1]), 96, 330, 156, "#4dffa0");
    } else if (i === 2) {
      const n = this.rows.length;
      const h = Math.min(30, 350 / n);
      this.rows.forEach((r, k) => {
        const hot = clamp(r.rest / 3000);
        const y = 28 + k * h;
        if (r.rest > 60) {
          c.fillStyle = `rgb(${90 + hot * 165} ${30 + hot * 40} 20)`;
          c.fillRect(20, y - h * 0.72, 6 + 330 * hot, h * 0.88);
        }
        set(r.name, 30, y, h * 0.76, r.rest > 60 ? "#fff" : "#7d8790");
        if (r.rest > 60)
          set(`${(r.rest / 1000).toFixed(1)}s`, 400, y, h * 0.76, "#ff9a6a");
      });
    } else {
      const ink = "#5fd0ff";
      const low = "#1f6a92";
      set(four(this.speed), 24, 112, 104, ink);
      set("px/s", 300, 112, 50, low);
      set(four(this.fps), 24, 224, 104, ink);
      set("fps", 300, 224, 50, low);
      set(four(this.gone), 24, 336, 104, ink);
      set(
        "px",
        300 + 62 * Math.max(0, four(this.gone).length - 4),
        336,
        50,
        low,
      );
    }
    c.restore();
  }
}
