/**
 * THE XYLOPHONE'S MECHANICS. Four rigid letters, one bar per line of text, and
 * nothing about drawing or sound: this file is stepped at a fixed 240Hz and
 * tells its owner what hit what, where, and how hard.
 *
 * Units are css px and seconds, y down, angles clockwise. A letter's hull lives
 * in ems about its own centre of mass, so growing it is one multiply.
 */

export const DT = 1 / 240;

/** Tuned by listening to the rhythm, not from a table. */
export const G = 2150;
/** The fastest a letter may go: 12px a step, a third of its own height, so
    the "was above, is below" test below can never miss a line. */
const VMAX = 2900;
/** A hit softer than this doesn't bounce. The letter slips through the line. */
const SLIP = 185;
const BOUNCE = 0.62;
const GRIP = 0.35;
const LEAN = 2400;

/** What a glyph weighs and where its corners are. Ems. */
export interface Shape {
  /** Centre of mass, from the glyph's origin on the baseline. */
  cx: number;
  cy: number;
  /** Convex hull about the centre of mass: x0, y0, x1, y1... */
  hull: Float32Array;
  area: number;
  /** Radius of gyration, squared. */
  k2: number;
  /** The circle used when two letters meet. */
  r: number;
}

/** A line of text, as an instrument. */
export interface Bar {
  x0: number;
  x1: number;
  /** The struck surface, and the bottom of the bar. */
  y: number;
  bottom: number;
  /** Scale degree, and seconds the note takes to die. */
  note: number;
  tail: number;
  /* The first three bending modes, each a decaying phasor: displacement in
     px and its quarter-turn. */
  q: Float64Array;
  p: Float64Array;
  /** How much of the last blow is left, 0..1. */
  heat: number;
  /** The coloured stretch, spreading from the blow. */
  lo: number;
  hi: number;
  /** Where and how long ago the last blow was. */
  hitX: number;
  age: number;
}

export type Mode = "home" | "held" | "air" | "back";

export interface Body {
  i: number;
  shape: Shape;
  mode: Mode;
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  w: number;
  /** 0 is type on the page, 1 is a toy. */
  grow: number;
  vg: number;
  /** Lean out of the page, about x and y, for the look only. */
  tx: number;
  ty: number;
  vtx: number;
  vty: number;
  /** px per em, full grown. */
  big: number;
  /** Seconds in the current mode. */
  t: number;
  /** Which bars this letter is standing clear above. */
  over: Uint8Array;
  bounces: Uint8Array;
  /** When it last touched each bar. Infinite while it is slipping through one
      it has already rung. */
  last: Float64Array;
  homeX: number;
  homeY: number;
  /** The hand: where it is, how fast, and which spot of the letter it has. */
  px: number;
  py: number;
  pvx: number;
  pvy: number;
  ax: number;
  ay: number;
}

export interface Events {
  /** A letter met a bar. `solid` is a blow; otherwise it brushed through. */
  strike(b: Bar, x: number, speed: number, solid: boolean, by: Body): void;
  /** Wood on wood, or wood on the edge of the window. */
  knock(x: number, y: number, speed: number, a: Body, b?: Body): void;
  /** Back in the heading. */
  landed(a: Body): void;
}

/* ---- the beam ---- */

/* The bending shapes of a bar that is free at both ends, which is what a
   xylophone bar on its two cords is. The first is still at 22.4% and 77.6% of
   the length. Scaled so the ends are 1. */
const BETA = [4.73004, 7.8532, 10.99561];
const SIGMA = [0.982502, 1.000777, 0.999966];
/** Each mode's frequency against the first: (beta / beta1) squared. */
const RATIO = [1, 2.7565, 5.4039];
const WEIGHT = [1, 0.5, 0.22];

export function phi(n: number, u: number): number {
  const z = BETA[n] * u;
  return (
    (Math.cosh(z) + Math.cos(z) - SIGMA[n] * (Math.sinh(z) + Math.sin(z))) / 2
  );
}

export function bend(b: Bar, x: number): number {
  if (b.heat < 0.004) return 0;
  const u = Math.min(1, Math.max(0, (x - b.x0) / (b.x1 - b.x0)));
  return b.q[0] * phi(0, u) + b.q[1] * phi(1, u) + b.q[2] * phi(2, u);
}

export function makeBar(
  x0: number,
  x1: number,
  y: number,
  bottom: number,
  note: number,
): Bar {
  return {
    x0,
    x1,
    y,
    bottom,
    note,
    tail: 1.15 - 0.045 * note,
    q: new Float64Array(3),
    p: new Float64Array(3),
    heat: 0,
    lo: x0,
    hi: x0,
    hitX: x0,
    age: 9,
  };
}

/** How fast the colour runs along a bar, px/s. */
const RUN = 2600;
/** The furthest a bar bends, px. */
const SWAY = 10;

export function strikeBar(b: Bar, x: number, speed: number): void {
  const u = Math.min(1, Math.max(0, (x - b.x0) / (b.x1 - b.x0)));
  const hard = Math.min(1, speed / 1100);
  /* A short bar is a stiff bar. */
  const amp = (4 + 9 * hard) * Math.min(1, Math.max(0.16, (b.x1 - b.x0) / 420));
  for (let n = 0; n < 3; n++) b.p[n] += amp * WEIGHT[n] * phi(n, u);
  /* Struck again while it still sways, a bar can only sway so far. A tall
     sway at this speed is a bright edge flickering over the line beside it. */
  const far = Math.hypot(b.q[0], b.p[0]);
  if (far > SWAY)
    for (let n = 0; n < 3; n++) {
      b.q[n] *= SWAY / far;
      b.p[n] *= SWAY / far;
    }
  if (b.heat < 0.25) b.lo = b.hi = x;
  b.heat = Math.min(1, Math.max(b.heat, 0.45 + 0.55 * hard));
  b.hitX = x;
  b.age = 0;
}

/** While the page is being played hard, a lit bar stays lit at this heat. */
const EMBER = 0.42;
/** And cools once nothing has been struck for this long, s. */
const REST = 0.45;

function ring(b: Bar, keep: boolean): void {
  b.age += DT;
  if (b.heat < 0.004) {
    if (b.heat) {
      b.heat = 0;
      b.q.fill(0);
      b.p.fill(0);
    }
    return;
  }
  b.lo = Math.max(b.x0 - 8, b.lo - RUN * DT);
  b.hi = Math.min(b.x1 + 8, b.hi + RUN * DT);
  const cool = b.heat * Math.exp((-DT * 2.8) / b.tail);
  b.heat = keep ? Math.max(cool, Math.min(b.heat, EMBER)) : cool;
  /* Slowed a hundredfold so an eye can follow it, but still in proportion:
     high bars shiver, low bars sway. */
  const f = 4.2 + 0.4 * b.note;
  for (let n = 0; n < 3; n++) {
    const th = 2 * Math.PI * f * RATIO[n] * DT;
    const k = Math.exp((-DT * (6 + 5 * n)) / b.tail);
    const c = Math.cos(th) * k;
    const s = Math.sin(th) * k;
    const q = b.q[n];
    b.q[n] = c * q + s * b.p[n];
    b.p[n] = c * b.p[n] - s * q;
  }
}

/* ---- the letters ---- */

export class World {
  bodies: Body[] = [];
  t = 0;
  private struck = -9;
  private left: number;
  private right: number;
  constructor(
    public bars: Bar[],
    public W: number,
    public H: number,
    /** px per em while a letter is still type. */
    private small: number,
    private on: Events,
  ) {
    this.left = Math.min(W, ...bars.map((b) => b.x0));
    this.right = Math.max(0, ...bars.map((b) => b.x1));
  }

  add(
    i: number,
    shape: Shape,
    homeX: number,
    homeY: number,
    big: number,
  ): Body {
    const n = this.bars.length;
    const b: Body = {
      i,
      shape,
      mode: "home",
      x: homeX,
      y: homeY,
      a: 0,
      vx: 0,
      vy: 0,
      w: 0,
      grow: 0,
      vg: 0,
      tx: 0,
      ty: 0,
      vtx: 0,
      vty: 0,
      big,
      t: 0,
      over: new Uint8Array(n),
      bounces: new Uint8Array(n),
      last: new Float64Array(n).fill(-9),
      homeX,
      homeY,
      px: 0,
      py: 0,
      pvx: 0,
      pvy: 0,
      ax: 0,
      ay: 0,
    };
    this.bodies.push(b);
    return b;
  }

  size(b: Body): number {
    return this.small + (b.big - this.small) * Math.max(0, b.grow);
  }

  /** Take hold of a letter at a point of the window. */
  hold(b: Body, x: number, y: number): void {
    const s = this.size(b);
    const c = Math.cos(b.a);
    const n = Math.sin(b.a);
    const dx = (x - b.x) / s;
    const dy = (y - b.y) / s;
    /* A finger lands beside an 11px letter as often as on it. Hold the
       letter by its nearest edge then, not by thin air. */
    const far = Math.max(1, Math.hypot(dx, dy) / 0.34);
    b.ax = (c * dx + n * dy) / far;
    b.ay = (-n * dx + c * dy) / far;
    /* Nobody can choose a spot on type this small. Pulled off the page, a
       letter hangs from its shoulders, so it dangles the right way up. */
    if (b.grow < 0.3) {
      b.ax *= 0.4;
      b.ay = -0.22;
    }
    b.px = x;
    b.py = y;
    b.pvx = b.vx;
    b.pvy = b.vy;
    b.mode = "held";
    b.t = 0;
    b.over.fill(0);
  }

  /** The hand has moved. */
  reach(b: Body, x: number, y: number): void {
    b.vx = (x - b.px) / DT;
    b.vy = (y - b.py) / DT;
    b.px = x;
    b.py = y;
  }

  /** Let go with the hand moving at (vx, vy). */
  toss(b: Body, vx: number, vy: number): void {
    const v = Math.hypot(vx, vy);
    const k = v > VMAX ? VMAX / v : 1;
    const c = Math.cos(b.a);
    const n = Math.sin(b.a);
    const s = this.size(b);
    /* The hand holds one spot, so the middle of a swinging letter leaves
       with the hand's speed plus its own swing. */
    const rx = -(c * b.ax - n * b.ay) * s;
    const ry = -(n * b.ax + c * b.ay) * s;
    b.w = Math.max(-24, Math.min(24, b.w));
    b.vx = vx * k - b.w * ry;
    b.vy = vy * k + b.w * rx;
    b.mode = "air";
    b.t = 0;
    b.bounces.fill(0);
  }

  sendHome(b: Body): void {
    b.mode = "back";
    b.t = 0;
    b.vx = Math.max(-900, Math.min(900, b.vx));
    b.vy = Math.max(-900, Math.min(900, b.vy));
  }

  step(): void {
    this.t += DT;
    /* Two letters and up can light one bar while another goes out, over and
       over, and that is a flashing page (friend.ts has the numbers). So while
       they are at it nothing goes out, and then everything does, together. */
    const busy =
      this.t - this.struck < REST &&
      (this.bodies.some((b) => b.mode === "held") ||
        this.bodies.filter((b) => b.mode === "air").length > 1);
    for (const bar of this.bars) ring(bar, busy);
    for (const b of this.bodies) {
      if (b.mode === "home") continue;
      b.t += DT;
      const py = b.y;
      if (b.mode === "held") this.swing(b);
      else if (b.mode === "air") this.fly(b);
      else this.settle(b);
      this.lean(b);
      if (b.mode === "held" || b.mode === "air") this.meet(b, py);
    }
    this.jostle();
  }

  private swell(b: Body, to: number, k: number): void {
    b.vg += ((to - b.grow) * k * k - 1.5 * k * b.vg) * DT;
    b.grow += b.vg * DT;
  }

  private lean(b: Body): void {
    const rest = b.mode === "back" ? 0 : 1;
    /* Off the page, a letter leans with its own speed, a little. */
    const ax = rest * Math.max(-0.5, Math.min(0.5, -b.vy * 0.00022));
    const ay = rest * Math.max(-0.5, Math.min(0.5, b.vx * 0.00032));
    b.vtx += ((ax - b.tx) * 150 - 7 * b.vtx) * DT;
    b.vty += ((ay - b.ty) * 150 - 7 * b.vty) * DT;
    b.tx += b.vtx * DT;
    b.ty += b.vty * DT;
  }

  private swing(b: Body): void {
    this.swell(b, 1, 26);
    /* Weighed at full size from the start. At eleven px it would have the
       inertia of a crumb, and whip right round in the hand. */
    const s = b.big;
    const c = Math.cos(b.a);
    const n = Math.sin(b.a);
    const rx = -(c * b.ax - n * b.ay) * s;
    const ry = -(n * b.ax + c * b.ay) * s;
    /* The hand's speed, smoothed: the letter's place is the hand's place
       exactly, only its swing is allowed to be late. */
    const k = 1 - Math.exp(-DT * 40);
    const ux = b.pvx;
    const uy = b.pvy;
    b.pvx += (b.vx - b.pvx) * k;
    b.pvy += (b.vy - b.pvy) * k;
    const fx = -(b.pvx - ux) / DT;
    const fy = G - (b.pvy - uy) / DT;
    const I = b.shape.k2 * s * s + rx * rx + ry * ry;
    const torque = rx * fy - ry * fx;
    b.w += (torque / I - 5 * b.w) * DT;
    b.w = Math.max(-26, Math.min(26, b.w));
    b.a += b.w * DT;
    const c2 = Math.cos(b.a);
    const n2 = Math.sin(b.a);
    const now = this.size(b);
    b.x = b.px - (c2 * b.ax - n2 * b.ay) * now;
    b.y = b.py - (n2 * b.ax + c2 * b.ay) * now;
  }

  private fly(b: Body): void {
    this.swell(b, 1, 26);
    b.vy = Math.min(VMAX, b.vy + G * DT);
    /* The margins lean in a little. A throw that sails past the words would
       otherwise fall through half a screen of nothing. */
    if (b.x > this.right) b.vx -= LEAN * DT;
    else if (b.x < this.left) b.vx += LEAN * DT;
    b.vx *= 1 - 0.5 * DT;
    b.w *= 1 - 0.25 * DT;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.a += b.w * DT;
    const r = b.shape.r * this.size(b);
    if (b.x < r && b.vx < 0) this.edge(b, "x", r, 1);
    if (b.x > this.W - r && b.vx > 0) this.edge(b, "x", this.W - r, -1);
    if (b.y < r && b.vy < 0) this.edge(b, "y", r, 1);
    if (b.y > this.H + 2 * r) this.sendHome(b);
  }

  private edge(b: Body, axis: "x" | "y", at: number, dir: number): void {
    const v = axis === "x" ? "vx" : "vy";
    const speed = Math.abs(b[v]);
    b[axis] = at;
    b[v] = dir * speed * 0.6;
    /* Scraping the edge turns some of the slide into spin. */
    b.w += (axis === "x" ? b.vy : -b.vx) * dir * -0.004;
    b.vtx += (Math.random() - 0.5) * speed * 0.02;
    b.vty += (Math.random() - 0.5) * speed * 0.02;
    if (speed > 60) this.on.knock(b.x, b.y, speed, b);
  }

  /** The spring back to the heading. */
  private settle(b: Body): void {
    this.swell(b, 0, 13);
    const k = 14;
    b.vx += ((b.homeX - b.x) * k * k - 1.6 * k * b.vx) * DT;
    b.vy += ((b.homeY - b.y) * k * k - 1.6 * k * b.vy) * DT;
    const turn = Math.round(b.a / (2 * Math.PI)) * 2 * Math.PI;
    b.w += ((turn - b.a) * k * k - 1.6 * k * b.w) * DT;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.a += b.w * DT;
    const off = Math.hypot(b.homeX - b.x, b.homeY - b.y);
    if (
      b.t > 0.8 ||
      (b.t > 0.25 && off < 1.5 && Math.hypot(b.vx, b.vy) < 90 && b.grow < 0.08)
    ) {
      b.mode = "home";
      b.x = b.homeX;
      b.y = b.homeY;
      b.a = b.w = b.vx = b.vy = b.grow = b.vg = 0;
      b.tx = b.ty = b.vtx = b.vty = 0;
      this.on.landed(b);
    }
  }

  /** Every line this letter could be touching. */
  private meet(b: Body, was: number): void {
    const s = this.size(b);
    const c = Math.cos(b.a) * s;
    const n = Math.sin(b.a) * s;
    const h = b.shape.hull;
    let top = Infinity;
    let low = -Infinity;
    for (let i = 0; i < h.length; i += 2) {
      const y = b.y + n * h[i] + c * h[i + 1];
      if (y < top) top = y;
      if (y > low) low = y;
    }
    for (let k = 0; k < this.bars.length; k++) {
      const bar = this.bars[k];
      /* In the hand a letter is a mallet: no bouncing, but whatever it is
         dragged across rings, as hard as it was dragged. */
      const crossed = was < bar.y !== b.y < bar.y;
      if (crossed && !(b.mode === "air" && b.over[k])) {
        if (b.x > bar.x0 - 6 && b.x < bar.x1 + 6 && this.t - b.last[k] > 0.09) {
          b.last[k] = this.t;
          const v = Math.abs(b.y - was) / DT;
          if (v > 40) {
            this.struck = this.t;
            this.on.strike(bar, b.x, v, false, b);
          }
        }
      }
      const above = low < bar.y - 0.5;
      const below = top > bar.y;
      if ((above || below) && b.last[k] > this.t) b.last[k] = this.t;
      if (above) {
        b.over[k] = 1;
        continue;
      }
      if (!b.over[k]) continue;
      if (below || b.mode === "held") {
        b.over[k] = 0;
        continue;
      }
      /* The deepest corner over the bar. */
      let deep = 0;
      let rx = 0;
      let ry = 0;
      for (let i = 0; i < h.length; i += 2) {
        const x = c * h[i] - n * h[i + 1];
        const y = n * h[i] + c * h[i + 1];
        if (b.x + x < bar.x0 - 1 || b.x + x > bar.x1 + 1) continue;
        const d = b.y + y - bar.y - bend(bar, b.x + x);
        if (d > deep) {
          deep = d;
          rx = x;
          ry = y;
        }
      }
      if (deep <= 0) continue;
      const v = b.vy + b.w * rx;
      if (v <= 0) continue;
      const u = (b.x + rx - bar.x0) / (bar.x1 - bar.x0);
      const fresh = this.t - b.last[k] > 0.03;
      b.last[k] = this.t;
      if (fresh && v > 60) {
        this.struck = this.t;
        this.on.strike(bar, b.x + rx, v, true, b);
      }
      if (v < SLIP || ++b.bounces[k] > 3) {
        b.over[k] = 0;
        b.bounces[k] = 0;
        b.last[k] = Infinity;
        continue;
      }
      /* Struck at a still point a bar throws the letter back. Struck where
         it bends, it keeps some of the blow for itself, and rings. */
      const give = phi(0, Math.min(1, Math.max(0, u)));
      const e = BOUNCE * (1 - 0.35 * give * give);
      const I = b.shape.k2 * s * s;
      const jn = ((1 + e) * v) / (1 + (rx * rx) / I);
      b.vy -= jn;
      b.w -= (rx * jn) / I;
      const slide = b.vx - b.w * ry;
      const most = GRIP * jn;
      const jt = Math.max(-most, Math.min(most, slide / (1 + (ry * ry) / I)));
      b.vx -= jt;
      b.w += (ry * jt) / I;
      b.w = Math.max(-22, Math.min(22, b.w));
      b.y -= deep;
      b.vtx += (Math.random() - 0.3) * v * 0.012;
      b.vty += (rx / s) * v * 0.03;
    }
  }

  /** Letters are round to each other. At this size nobody can tell. */
  private jostle(): void {
    for (let i = 0; i < this.bodies.length; i++) {
      const a = this.bodies[i];
      if (a.mode !== "air" && a.mode !== "held") continue;
      for (let j = i + 1; j < this.bodies.length; j++) {
        const b = this.bodies[j];
        if (b.mode !== "air" && b.mode !== "held") continue;
        if (a.mode === "held" && b.mode === "held") continue;
        const sa = this.size(a);
        const sb = this.size(b);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const gap = d - a.shape.r * sa - b.shape.r * sb;
        if (gap >= 0) continue;
        const nx = dx / d;
        const ny = dy / d;
        const ma = a.mode === "held" ? 0 : 1 / (a.shape.area * sa * sa);
        const mb = b.mode === "held" ? 0 : 1 / (b.shape.area * sb * sb);
        const sum = ma + mb;
        a.x += (nx * gap * ma) / sum;
        a.y += (ny * gap * ma) / sum;
        b.x -= (nx * gap * mb) / sum;
        b.y -= (ny * gap * mb) / sum;
        const v = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (v <= 0) continue;
        const jn = (1.6 * v) / sum;
        a.vx -= jn * ma * nx;
        a.vy -= jn * ma * ny;
        b.vx += jn * mb * nx;
        b.vy += jn * mb * ny;
        const spin = (a.vx - b.vx) * -ny + (a.vy - b.vy) * nx;
        if (a.mode === "air") a.w -= spin * 0.012;
        if (b.mode === "air") b.w -= spin * 0.012;
        a.vtx += v * 0.006;
        b.vty -= v * 0.006;
        if (v > 50) this.on.knock((a.x + b.x) / 2, (a.y + b.y) / 2, v, a, b);
      }
    }
  }
}
