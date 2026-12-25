// The hand on the device. A brain says where it wants to point; this says where the pointer
// really goes, which is what makes a trackpad look like a trackpad and nobody look like an aimbot.

import { H, W } from "./types";
import { TAU, clamp, len, type Dice } from "./util";

export interface Character {
  name: string;
  /** Ticks before it notices what somebody else did. */
  delay: number;
  /** Top speed of the pointer, px/s, and how fast it gets there, px/s². */
  vmax: number;
  amax: number;
  /** How hard it corrects towards where it wants to be, 1/s. High with low amax overshoots. */
  gain: number;
  /** Standard aim error, px. */
  err: number;
  /** Chance of reading a threat in time to parry it. */
  parry: number;
  /** Hand circles: turns per second and radius in px. */
  spin: number;
  radius: number;
  /** 0 keeps its distance, 1 walks straight in. */
  nerve: number;
  /** Seconds between moments of doubt. */
  doubt: number;
  style: "mouse" | "trackpad" | "trackball" | "nub" | "touch" | "pen" | "stick";
}

export const CHARACTERS: Character[] = [
  {
    name: "trackpad",
    style: "trackpad",
    delay: 12,
    vmax: 2200,
    amax: 32000,
    gain: 16,
    err: 8,
    parry: 0.5,
    spin: 2.6,
    radius: 26,
    nerve: 0.6,
    doubt: 3.5,
  },
  {
    name: "trackball",
    style: "trackball",
    delay: 12,
    vmax: 2600,
    amax: 20000,
    gain: 12,
    err: 7,
    parry: 0.45,
    spin: 2.8,
    radius: 28,
    nerve: 0.5,
    doubt: 4,
  },
  {
    name: "nub",
    style: "nub",
    delay: 11,
    vmax: 1700,
    amax: 13000,
    gain: 13,
    err: 9,
    parry: 0.55,
    spin: 2.6,
    radius: 25,
    nerve: 0.55,
    doubt: 4,
  },
  {
    name: "touchscreen",
    style: "touch",
    delay: 12,
    vmax: 2600,
    amax: 45000,
    gain: 18,
    err: 10,
    parry: 0.5,
    spin: 2.6,
    radius: 27,
    nerve: 0.75,
    doubt: 3,
  },
  {
    name: "tablet pen",
    style: "pen",
    delay: 12,
    vmax: 2000,
    amax: 26000,
    gain: 14,
    err: 5,
    parry: 0.5,
    spin: 2.5,
    radius: 28,
    nerve: 0.45,
    doubt: 4.5,
  },
  {
    name: "mouse",
    style: "mouse",
    delay: 12,
    vmax: 2400,
    amax: 30000,
    gain: 15,
    err: 7,
    parry: 0.5,
    spin: 2.7,
    radius: 27,
    nerve: 0.55,
    doubt: 4,
  },
  {
    name: "joystick",
    style: "stick",
    delay: 11,
    vmax: 1900,
    amax: 24000,
    gain: 14,
    err: 8,
    parry: 0.55,
    spin: 2.6,
    radius: 28,
    nerve: 0.65,
    doubt: 4,
  },
];

export class Hand {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  private ex = 0;
  private ey = 0; // slowly wandering aim error
  private sx = 0;
  private sy = 0; // the pen's smoothed goal
  private hold = 0; // ticks the pointer is stuck: lifted, in the air, or in doubt
  private flight = false;
  private ax = 0;
  private ay = 0; // where the trackpad stroke began
  constructor(
    public c: Character,
    private d: Dice,
  ) {}

  place(x: number, y: number) {
    this.x = this.sx = this.ax = x;
    this.y = this.sy = this.ay = y;
    this.vx = this.vy = this.ex = this.ey = 0;
    this.hold = 0;
    this.flight = false;
  }

  /**
   * One tick towards gx, gy, which is itself moving at gvx, gvy. `fine` is for when precision
   * matters more than flourish (aiming, carrying), and leaves out lifts and doubts.
   */
  move(gx: number, gy: number, gvx: number, gvy: number, fine = false) {
    const c = this.c,
      d = this.d,
      dt = 1 / 60;
    // The error drifts rather than jitters: a hand is wrong in one direction for a while.
    this.ex += -this.ex * 3 * dt + d.bell() * c.err * 0.32;
    this.ey += -this.ey * 3 * dt + d.bell() * c.err * 0.32;
    // Care steadies it.
    const loose = fine ? 0.35 : 1;
    let tx = gx + this.ex * loose,
      ty = gy + this.ey * loose;

    if (c.style === "pen") {
      const k = 0.5;
      this.sx += (tx - this.sx) * k;
      this.sy += (ty - this.sy) * k;
      tx = this.sx + gvx * 0.033;
      ty = this.sy + gvy * 0.033;
    }
    if (c.style === "nub") {
      tx += this.ex * 1.5 * loose;
      ty += this.ey * 1.5 * loose;
    }

    if (this.hold > 0) {
      this.hold--;
      this.vx *= 0.5;
      this.vy *= 0.5;
      if (this.hold === 0 && this.flight) {
        // The finger comes down: the pointer is simply somewhere else.
        this.flight = false;
        const far = len(tx - this.x, ty - this.y);
        this.x = tx + d.bell() * far * 0.04;
        this.y = ty + d.bell() * far * 0.04;
        this.vx = gvx;
        this.vy = gvy;
      }
      this.bound();
      return;
    }
    if (!fine && d.chance(dt / c.doubt)) {
      this.hold = d.int(5, 13);
      return;
    }
    if (c.style === "touch" && len(tx - this.x, ty - this.y) > 95) {
      this.hold = d.int(7, 11);
      this.flight = true;
      return;
    }

    let wx = gvx + (tx - this.x) * c.gain,
      wy = gvy + (ty - this.y) * c.gain;
    if (c.style === "stick") {
      // Eight ways and two speeds, and a dead zone in the middle.
      const want = len(wx, wy);
      if (want < 90) {
        wx = wy = 0;
      } else {
        const a = Math.round(Math.atan2(wy, wx) / (TAU / 8)) * (TAU / 8),
          v = want > 900 ? c.vmax : Math.min(want, 650);
        wx = Math.cos(a) * v;
        wy = Math.sin(a) * v;
      }
    }
    const v = len(wx, wy);
    if (v > c.vmax) {
      wx *= c.vmax / v;
      wy *= c.vmax / v;
    }
    let ux = wx - this.vx,
      uy = wy - this.vy;
    const u = len(ux, uy),
      most = c.amax * dt;
    if (u > most) {
      ux *= most / u;
      uy *= most / u;
    }
    this.vx += ux;
    this.vy += uy;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (c.style === "trackpad" && !fine) {
      // The finger reaches the edge of the pad: lift, come back, carry on.
      if (len(this.x - this.ax, this.y - this.ay) > 150) {
        this.hold = d.int(4, 7);
        this.ax = this.x;
        this.ay = this.y;
      } else if (len(this.vx, this.vy) < 40) {
        this.ax = this.x;
        this.ay = this.y;
      }
    }
    this.bound();
  }

  private bound() {
    if (this.x < 0 || this.x > W) {
      this.x = clamp(this.x, 0, W);
      this.vx = 0;
    }
    if (this.y < 0 || this.y > H) {
      this.y = clamp(this.y, 0, H);
      this.vy = 0;
    }
  }
}
