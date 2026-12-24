/**
 * THE EYE IN THE FILM, AND WHAT MAKES IT LOOK AT YOU.
 *
 * The film's eye never moves: 240 frames of the same lids and the same iris
 * with petals crossing. So the parts that do not move can be measured once,
 * off the film, and the part that should can be moved by looking somewhere
 * else in the picture. `eyeMask` is that measurement: the curve of each lid,
 * column by column. The shader lets the iris slide under those curves, keeps
 * the whites where they are, and closes the eye by lowering the upper curve
 * onto the lower one.
 *
 * `Gaze` is the behaviour, and it is where the thing lives or dies. Eyes do
 * not glide. They hold still, then jump: a saccade is over in thirty to sixty
 * milliseconds, a little past the mark, and then there is a slow drift until
 * the next one. A pupil that follows the cursor smoothly is a slider with an
 * iris painted on it. The same numbers for blinks: down fast, up slower, every
 * few seconds, at once if something comes at it.
 *
 * `Petals` are extra ones, for the parts of a screen the film does not reach.
 * On a phone held upright the film is a band across the middle and there is
 * tall dark above and below it. They are drawn by the shader in mojify's own
 * terms (its edge glyph where the outline turns, its ramp inside, the film's
 * reds), and unlike the film's they can be blown about.
 */
import { mayFlash } from "@/scripts/friend";

/** Film cells: the iris's centre, and what has to be in view around it. */
export const IRIS = { x: 133, y: 58 };
export const FOCUS: [x0: number, y0: number, x1: number, y1: number] = [
  86, 38, 190, 100,
];

/* The lids, as points measured off the film at 240×135. The lower one is
   there to be traced; most of the upper one is in the dark, so it is the
   gentlest curve that keeps the iris under it and the lashes over it. */
const UPPER = [
  [88, 88],
  [92, 83.5],
  [95, 78],
  [98, 66],
  [103, 57],
  [111, 50.5],
  [121, 45.5],
  [132, 42.6],
  [142, 42.4],
  [152, 44.6],
  [161, 48.6],
  [170, 53.6],
  [178, 56.6],
  [187, 58.4],
] as const;
const LOWER = [
  [88, 93],
  [94, 95.5],
  [116, 95],
  [121, 92.8],
  [134, 92],
  [143, 90.4],
  [150, 88],
  [156, 85.5],
  [162, 82.4],
  [166, 80],
  [170, 76.8],
  [174, 73.8],
  [178, 71.6],
  [182, 68],
  [185, 63.6],
  [187, 59.5],
] as const;

const along = (
  pts: readonly (readonly [number, number])[],
  x: number,
): number => {
  if (x <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x0, y0] = pts[i - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1]![1];
};

/**
 * One texel per film cell: r is how far down the opening it sits (0 outside,
 * 1 at the upper lid, 255 at the lower), g and b the slopes of the two lids
 * there, so a lid on its way down knows which way its edge leans.
 */
export function eyeMask(cols: number, rows: number): Uint8Array {
  const out = new Uint8Array(cols * rows * 4);
  const sx = 240 / cols;
  const sy = 135 / rows;
  const slope = (p: typeof UPPER | typeof LOWER, x: number): number =>
    Math.max(
      0,
      Math.min(255, 128 + ((along(p, x + 3) - along(p, x - 3)) / 6) * 64),
    );
  for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * sx;
    if (x < 88 || x > 187) continue;
    let top = 0;
    for (let k = -3; k <= 3; k++) top += along(UPPER, x + k) / 7;
    const bottom = along(LOWER, x);
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * sy;
      if (y < top || y > bottom) continue;
      const i = (r * cols + c) * 4;
      out[i] = 1 + Math.round((254 * (y - top)) / (bottom - top));
      out[i + 1] = slope(UPPER, x);
      out[i + 2] = slope(LOWER, x);
      out[i + 3] = 255;
    }
  }
  return out;
}

const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));
const between = (a: number, b: number): number => a + Math.random() * (b - a);

export class Gaze {
  /** Where the iris is, in film cells from where the film left it. */
  x = 0;
  y = 0;
  /** 0 open, 1 shut. */
  lid = 0;
  /** Pupil size against the film's own. */
  pupil = 1;

  private from = [0, 0];
  private to = [0, 0];
  private t = 1;
  private span = 0.05;
  private pause = 0.12;
  private rest = 0.4;
  private drift = [0, 0];
  private blink = -1;
  private nextBlink = 2.5;
  private since = 9;
  private squint = 0;
  private flinch = -1;
  private wary = true;
  private sore = 9;
  private breath = 0;
  private wide = 1;
  private idle = 9;
  private fresh = false;
  awake = false;

  /**
   * Shut and open again, now. The picture is red and as large as the window,
   * so every blink is a flash, and three in a second is the most anyone should
   * be shown: the friend keeps the count, and this asks for fewer than that.
   * A flinch is a blink too, so the one waits for the other.
   */
  shut(soon = false): void {
    if (this.blink >= 0 || this.flinch >= 0) return;
    if (this.since < (soon ? 0.3 : 0.7) || this.sore < 0.8 || !mayFlash())
      return;
    this.blink = 0;
    this.since = 0;
  }

  /** The first thing it does is blink. The second is look straight at you. */
  wake(): void {
    this.awake = true;
    this.shut();
    this.rest = 1.5;
    this.fresh = true;
  }

  private jump(x: number, y: number): void {
    const now = [this.x, this.y];
    const far = Math.hypot(x - now[0]!, y - now[1]!);
    if (far < 0.4) return;
    this.from = now;
    this.to = [x, y];
    this.t = 0;
    /* Longer jumps take longer, but only a little: about 21ms plus 2.2ms a
       degree in a person. Kept a touch slower so 60 frames a second can show
       that it moved rather than changed. */
    this.span = 0.034 + far * 0.0026;
    /* An eye can do three or four big ones a second. This one is red and fills
       a window, so it does two. */
    this.pause = Math.min(0.44, 0.1 + far * 0.045);
    this.drift = [between(-0.6, 0.6), between(-0.35, 0.35)];
  }

  /**
   * `look` is where the reader is, in film cells from the iris at rest, or
   * nothing when there is nobody to look at; `poke` is how hard the cursor is
   * pressing on the eye itself, 0 to 1.
   */
  step(
    dt: number,
    look: [number, number] | undefined,
    poke: number,
    stray: [number, number] | undefined,
  ): void {
    if (!this.awake) return;
    this.idle = look ? 0 : this.idle + dt;
    this.rest -= dt;

    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.span);
      const k = this.t;
      /* Minimum jerk, landing six percent long and settling back. */
      const e =
        k * k * k * (10 - 15 * k + 6 * k * k) * (1 + 0.06 * (k < 1 ? 1 : 0));
      this.x = this.from[0]! + (this.to[0]! - this.from[0]!) * e;
      this.y = this.from[1]! + (this.to[1]! - this.from[1]!) * e;
      if (this.t === 1) this.rest = Math.max(this.rest, this.pause);
    } else {
      this.x += this.drift[0]! * dt;
      this.y += this.drift[1]! * dt;
      if (look && this.fresh && this.blink < 0) {
        this.rest = 0;
        this.fresh = false;
      }
      if (look) {
        const d = Math.hypot(look[0], look[1]) || 1;
        /* Far away it looks hard over; near the iris it looks straight at
           you, which is the unnerving one. */
        const reach = d / (d + 26);
        const gx = clamp((look[0] / d) * reach * 14, -10.5, 10.5);
        const gy = clamp((look[1] / d) * reach * 11, -6, 5);
        const off = Math.hypot(gx - this.x, gy - this.y);
        if (this.rest <= 0 && off > 0.9) this.jump(gx, gy);
        else if (this.rest <= -between(0.9, 2.2)) {
          this.jump(gx + between(-0.7, 0.7), gy + between(-0.4, 0.4));
          this.rest = 0.12;
        }
      } else if (this.rest <= 0) {
        /* Nobody there. Follow a petal if one is passing, or glance. */
        if (stray && Math.random() < 0.6) {
          const d = Math.hypot(stray[0], stray[1]) || 1;
          const reach = d / (d + 30);
          this.jump(
            clamp((stray[0] / d) * reach * 13, -10, 10),
            clamp((stray[1] / d) * reach * 10, -5.5, 4.5),
          );
          this.rest = between(0.35, 0.8);
        } else {
          const home = Math.random() < 0.35;
          this.jump(
            home ? between(-1, 1) : between(-9, 9),
            home ? between(-0.6, 0.6) : between(-4, 3.5),
          );
          this.rest = between(0.5, 1.7);
        }
      }
    }

    /* The lid: a blink on its own clock, and a squint while it is poked. */
    this.nextBlink -= dt;
    this.since += dt;
    if (this.nextBlink <= 0) {
      this.shut(true);
      this.nextBlink = between(2.4, 5.5);
    }
    let lid = 0;
    if (this.blink >= 0) {
      this.blink += dt;
      const b = this.blink;
      if (b < 0.075) lid = b / 0.075;
      else if (b < 0.125) lid = 1;
      else if (b < 0.3) lid = 1 - (b - 0.125) / 0.175;
      else this.blink = -1;
      lid = lid * lid * (3 - 2 * lid);
    }
    /* A poke makes it flinch, once. After that it has got used to the hand and
       only narrows a little, because the eye is the best of the picture and
       the hand is there to play with it. It is ready to flinch again when the
       hand has gone away and come back. Under a blink it is the same closing,
       and has been asked for already. */
    const hurt = Math.min(1, poke * 1.4);
    this.sore += dt;
    if (hurt < 0.1 && this.sore > 1.5) this.wary = true;
    if (
      hurt > 0.35 &&
      this.wary &&
      (this.blink >= 0 || (this.since > 0.8 && mayFlash()))
    ) {
      this.wary = false;
      this.sore = 0;
      this.flinch = 0;
    }
    if (this.flinch >= 0) {
      this.flinch += dt;
      const f = this.flinch;
      const shut = f < 0.07 ? f / 0.07 : f < 0.15 ? 1 : 1 - (f - 0.15) / 0.26;
      if (shut <= 0) this.flinch = -1;
      else lid = Math.max(lid, 0.8 * shut * shut * (3 - 2 * shut));
    }
    const want = 0.13 * hurt;
    this.squint += (want - this.squint) * (1 - Math.exp(-dt * 7));
    /* Never quite wide open: the lid rests on the top of the eye and breathes,
       which is also what draws the top of the eye at all. The film leaves it
       in the dark. */
    const rest = 0.035 + 0.02 * Math.sin(this.breath);
    this.breath += dt * 1.1;
    this.lid = Math.max(lid, this.squint, rest);

    /* The pupil opens for company and tightens when it is startled. */
    const near = look ? Math.exp(-Math.hypot(look[0], look[1]) / 60) : 0;
    const size =
      1 + 0.3 * near - 0.32 * poke + 0.05 * Math.sin(this.idle * 1.3);
    this.wide += (size - this.wide) * (1 - Math.exp(-dt * 6));
    this.pupil = this.wide;
  }
}

/* ---- petals ---- */

export const PETALS = 12;

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  flip: number;
  vf: number;
  size: number;
}

export class Petals {
  /** x, y, angle, flip | size, for the shader; in stage cells. */
  readonly a = new Float32Array(PETALS * 4);
  readonly b = new Float32Array(PETALS * 4);
  private p: Petal[] = [];

  constructor(
    private cols: number,
    private rows: number,
    readonly count: number,
  ) {
    for (let i = 0; i < count; i++) {
      const p = this.fresh();
      p.y = between(-12, rows);
      p.x = between(0, cols);
      this.p.push(p);
    }
  }

  private fresh(): Petal {
    return {
      x: between(-this.cols * 0.1, this.cols * 1.25),
      y: -10,
      vx: between(-7, -2),
      vy: between(7, 13),
      a: between(0, 6.28),
      va: between(-1, 1),
      flip: between(0, 6.28),
      vf: between(0.8, 2),
      size: between(3.4, 6.2),
    };
  }

  /** The nearest one still falling, for an eye with nobody to look at. */
  nearest(x: number, y: number): [number, number] | undefined {
    let best: [number, number] | undefined;
    let d = 90;
    for (const p of this.p) {
      const q = Math.hypot(p.x - x, p.y - y);
      if (q < d && q > 14) {
        d = q;
        best = [p.x - x, p.y - y];
      }
    }
    return best;
  }

  step(
    dt: number,
    t: number,
    px: number,
    py: number,
    vx: number,
    vy: number,
  ): void {
    this.p.forEach((p, i) => {
      const dx = p.x - px;
      const dy = p.y - py;
      const gust = Math.exp(-(dx * dx + dy * dy) / 220);
      p.vx += (vx * 0.55 - p.vx) * gust * Math.min(1, dt * 14);
      p.vy += (vy * 0.55 - p.vy) * gust * Math.min(1, dt * 14);
      p.va += gust * (Math.abs(vx) + Math.abs(vy)) * dt * 0.8;
      p.vf += gust * (Math.abs(vx) + Math.abs(vy)) * dt * 0.5;
      /* A petal falls by slipping sideways off its own face. */
      const slip = Math.sin(p.flip) * 9;
      p.vx += (-4.5 + slip - p.vx) * dt * 0.9;
      p.vy += (9 + 3 * Math.cos(p.flip) - p.vy) * dt * 0.9;
      p.va += (Math.sin(t * 0.7 + i) * 0.8 - p.va) * dt;
      p.vf += (1.4 - p.vf) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a += p.va * dt;
      p.flip += p.vf * dt;
      if (
        p.y > this.rows + 10 ||
        p.x < -16 ||
        p.x > this.cols * 1.3 ||
        p.y < -30
      )
        Object.assign(p, this.fresh());
      const o = i * 4;
      this.a[o] = p.x;
      this.a[o + 1] = p.y;
      this.a[o + 2] = p.a;
      this.a[o + 3] = 0.42 + 0.5 * Math.abs(Math.cos(p.flip));
      this.b[o] = p.size;
      this.b[o + 1] = Math.cos(p.flip) > 0 ? 1 : 0.78;
    });
  }
}
