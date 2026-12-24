/**
 * THE LIQUID HALF OF LIQUID GLASS. A body of glass with a fixed volume that
 * would like to be an arrow. Leave it alone and it is one: the cursor polygon
 * from liquid-glass-cursor's own source, tip on the pointer. Pull it and it
 * cannot keep the shape, so it melts into a drop and trails a tail; pull
 * harder and the tail necks, pinches off and is left lying on the page as a
 * bead, which waits a moment and then comes home.
 *
 * Nothing here draws. It keeps a dozen points honest and hands the renderer
 * their positions; the skin between them, and how thick the glass is under it,
 * is worked out on the GPU (liquid-glass-gl.ts).
 *
 * The tail is a chain of springs, each following the one ahead. The radius is
 * not animated: it falls out of the volume. Stretch the chain and the same
 * glass has further to go, so it gets thinner, which is also why the neck
 * breaks where it does.
 *
 * Document coordinates, css px, seconds.
 */

/** The macOS arrow, verbatim from liquid-glass-cursor/index.ts, tip at 0,0. */
export const ARROW: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 28],
  [6.4, 22],
  [11.2, 32],
  [16, 30],
  [11.2, 20],
  [19.2, 20],
];

export const NODES = 9;
export const MAX_BEADS = 14;

/** Arrow scale at rest. The package ships 2; this is the piece to hold up to
 *  the light. */
const SIZE = 4.7;
/** How far the outline is puffed beyond the polygon: no sharp corner survives
 *  surface tension. */
export const PUFF = 9;

const STEP = 1 / 240;
/** No link of the tail stretches past this; beyond it, it is dragged. */
const LINK = 40;
/** Tail longer than this many radii: something has to give. */
const SNAP = 2.5;
const NECK_S = 0.075;

export interface Bead {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  /** 0..1 while it is being drunk back in. */
  going: number;
  /** Area still to hand over as it goes. */
  owed: number;
  /** Seconds it lies still before it wants to come home. */
  nap: number;
}

/** What happened since anyone last asked, for the ear: a bead let go of, or a
 *  bead taken back, and how big it was. */
export interface Splash {
  kind: "off" | "in";
  r: number;
}

const area = (() => {
  let a = 0;
  for (let i = 0; i < ARROW.length; i++) {
    const [x0, y0] = ARROW[i];
    const [x1, y1] = ARROW[(i + 1) % ARROW.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
})();
/** Where the arrow's weight sits, from its tip. */
const MIDDLE: readonly [number, number] = [6.6, 17];

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class GlassBody {
  /** The chain, head first, as the hand feels it: the head is where the
   *  pointer is. `at` is where the glass really hangs. */
  x = new Float64Array(NODES);
  y = new Float64Array(NODES);
  vx = new Float64Array(NODES);
  vy = new Float64Array(NODES);
  radius = new Float64Array(NODES);
  beads: Bead[] = [];
  splashes: Splash[] = [];

  /** 0 an arrow, 1 a drop. Overshoots both, on purpose. */
  melt = 0;
  private meltV = 0;
  /** How grown it is. The entrance runs it up from a real cursor's size, and
   *  a glass that has been left alone long enough goes back to one. */
  grown = 0.2;
  size = 1;
  private grownV = 0;
  /** The slosh: stretch along `sloshAngle`, squeeze across it. */
  slosh = 0;
  private sloshV = 0;
  sloshAngle = 0;
  /** The same wave seen from the side: the dome rising and falling. */
  heave = 0;
  private heaveV = 0;
  lean = 0;

  private volume: number;
  private readonly whole: number;
  private neck = 0;
  private rest = 0;
  private wait = 0;
  private lastVx = 0;
  private lastVy = 0;
  private random: () => number;

  constructor(x: number, y: number, seed = 7) {
    const s = SIZE;
    /* The puffed polygon: its own area, a border, and the corners. */
    this.whole = area * s * s + 100 * s * PUFF * 0.86;
    this.volume = this.whole;
    let n = seed;
    this.random = () => {
      n = (n * 1664525 + 1013904223) % 4294967296;
      return n / 4294967296;
    };
    for (let i = 0; i < NODES; i++) {
      this.x[i] = x;
      this.y[i] = y;
    }
  }

  get scale(): number {
    return SIZE * this.grown * Math.sqrt(this.volume / this.whole);
  }

  /** As an arrow it hangs from its tip; as a drop it is centred on the hand.
   *  This is how far off centre that puts it. Kept out of the springs: melting
   *  must not be able to push the thing that causes melting. */
  get hang(): [number, number] {
    const k = this.scale * (1 - clamp(this.melt, 0, 1));
    return [MIDDLE[0] * k, MIDDLE[1] * k];
  }

  /** The middle of the glass itself, document coordinates. */
  get middle(): [number, number] {
    const [hx, hy] = this.hang;
    return [this.x[0] + hx, this.y[0] + hy];
  }

  /** The drop it would be if it stopped pretending. */
  get ball(): number {
    return Math.sqrt(this.volume / Math.PI) * this.grown;
  }

  get speed(): number {
    return Math.hypot(this.vx[0], this.vy[0]);
  }

  /** Nothing is moving that anyone could see. */
  get still(): boolean {
    return this.rest > 0.4;
  }

  /** More glass, from somewhere on the page. It has to travel. */
  gain(x: number, y: number, r: number, nap = 0.15): void {
    if (this.beads.length >= MAX_BEADS) return;
    this.beads.push({
      x,
      y,
      vx: 0,
      vy: 0,
      r,
      age: 0,
      going: 0,
      owed: Math.PI * r * r,
      nap,
    });
    this.rest = 0;
  }

  /** Something happened to it. */
  knock(strength: number, angle: number): void {
    this.sloshAngle = angle;
    this.sloshV += strength * 9;
    this.heaveV += strength * 11;
    this.rest = 0;
  }

  step(dt: number, px: number, py: number): void {
    /* All of the frame's time, in equal steps no longer than STEP. Saving a
       remainder for next time would be tidier, and would make the glass go
       four pixels, then eight, then four on a 144Hz screen. */
    const whole = Math.min(dt, 0.05);
    const n = Math.ceil(whole / STEP - 1e-6);
    for (let i = 0; i < n; i++) this.tick(px, py, whole / n);
    this.measure();
  }

  private tick(px: number, py: number, h: number): void {
    const { x, y, vx, vy } = this;

    this.grownV += (190 * (this.size - this.grown) - 15 * this.grownV) * h;
    this.grown += this.grownV * h;

    /* The head. Stiff enough to feel like a cursor, soft enough to be wet. */
    vx[0] += (1250 * (px - x[0]) - 52 * vx[0]) * h;
    vy[0] += (1250 * (py - y[0]) - 52 * vy[0]) * h;
    x[0] += vx[0] * h;
    y[0] += vy[0] * h;

    let length = 0;
    for (let i = 1; i < NODES; i++) {
      const pull = 760 - 48 * i;
      vx[i] += (pull * (x[i - 1] - x[i]) - 21 * (vx[i] - vx[i - 1] * 0.45)) * h;
      vy[i] += (pull * (y[i - 1] - y[i]) - 21 * (vy[i] - vy[i - 1] * 0.45)) * h;
      x[i] += vx[i] * h;
      y[i] += vy[i] * h;
      const dx = x[i] - x[i - 1];
      const dy = y[i] - y[i - 1];
      const d = Math.hypot(dx, dy);
      if (d > LINK) {
        const f = LINK / d;
        x[i] = x[i - 1] + dx * f;
        y[i] = y[i - 1] + dy * f;
        vx[i] = mix(vx[i], vx[i - 1], 0.3);
        vy[i] = mix(vy[i], vy[i - 1], 0.3);
      }
      length += Math.min(d, LINK);
    }

    const ball = this.ball;
    const speed = Math.hypot(vx[0], vy[0]);
    const [hx, hy] = this.hang;

    /* Melting is quick and setting is slow, and setting overshoots: the arrow
       snaps into being slightly too much of an arrow. */
    const want = ease(0.12, 0.8, speed / 1300 + (length / ball) * 0.34);
    const eager = want > this.melt ? 420 : 95;
    this.meltV += (eager * (want - this.melt) - 13 * this.meltV) * h;
    this.melt = clamp(this.melt + this.meltV * h, -0.12, 1.06);

    this.lean +=
      (clamp(vx[0] * 0.00016, -0.22, 0.22) - this.lean) *
      (1 - Math.exp(-9 * h));

    /* A change of velocity is a shove, and a shove is a wave. */
    const ax = vx[0] - this.lastVx;
    const ay = vy[0] - this.lastVy;
    this.lastVx = vx[0];
    this.lastVy = vy[0];
    const jolt = Math.hypot(ax, ay);
    /* How hard, whatever the length of the step it happened in. */
    const force = (jolt * STEP) / h;
    if (force > 6) {
      const a = Math.atan2(ay, ax);
      this.sloshAngle += Math.sin(a - this.sloshAngle) * 0.05;
      this.sloshV += jolt * 0.0085;
      this.heaveV -= jolt * 0.006;
    }
    this.sloshV += (-1150 * this.slosh - 5.2 * this.sloshV) * h;
    this.slosh = clamp(this.slosh + this.sloshV * h, -0.26, 0.26);
    this.heaveV += (-820 * this.heave - 4.6 * this.heaveV) * h;
    this.heave = clamp(this.heave + this.heaveV * h, -0.3, 0.3);

    /* Stopping dead throws what was not holding on. */
    this.wait -= h;
    if (this.wait < 0 && force > 34 && ax * vx[0] + ay * vy[0] < 0) {
      this.wait = 0.09;
      const n = 1 + Math.floor(this.random() * 2.6);
      const a = Math.atan2(vy[0], vx[0]);
      for (let i = 0; i < n; i++)
        this.shed(
          x[0] + hx + Math.cos(a) * ball * 0.75,
          y[0] + hy + Math.sin(a) * ball * 0.75,
          mix(3.5, 9, this.random() ** 2),
          a + (this.random() - 0.5) * 1.1,
          speed * mix(0.35, 0.8, this.random()),
        );
    }

    /* The tail. Past a certain length the neck thins, then it is not a tail
       any more, it is a bead that happens to be nearby. */
    const taut = length > ball * SNAP && this.beads.length < MAX_BEADS - 3;
    if (this.neck > 0 || (taut && this.wait < 0)) {
      this.neck += h / NECK_S;
      if (this.neck >= 1) {
        this.neck = 0;
        this.wait = 0.045;
        const e = NODES - 1;
        const r = Math.max(5, ball * mix(0.2, 0.44, this.random()));
        this.shed(x[e] + hx, y[e] + hy, r, Math.atan2(vy[e], vx[e]), 60);
        for (let i = NODES - 3; i < NODES; i++) {
          const t = (i - NODES + 4) * 0.12;
          x[i] = mix(x[NODES - 4], x[NODES - 5], t);
          y[i] = mix(y[NODES - 4], y[NODES - 5], t);
          vx[i] = vx[NODES - 4];
          vy[i] = vy[NODES - 4];
        }
      }
    }

    this.tendBeads(h, ball);

    const busy =
      speed > 1.5 ||
      Math.abs(this.slosh) > 0.0015 ||
      Math.abs(this.heave) > 0.0015 ||
      Math.abs(this.melt - want) > 0.003 ||
      Math.abs(this.grown - this.size) > 0.002 ||
      this.beads.length > 0;
    this.rest = busy ? 0 : this.rest + h;
  }

  private shed(
    x: number,
    y: number,
    r: number,
    angle: number,
    speed: number,
  ): void {
    const a = Math.PI * r * r;
    if (this.volume - a < this.whole * 0.42) return;
    if (this.beads.length >= MAX_BEADS) return;
    this.volume -= a;
    this.splashes.push({ kind: "off", r });
    this.beads.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r,
      age: 0,
      going: 0,
      owed: a,
      nap: mix(0.35, 1.3, this.random()),
    });
  }

  private tendBeads(h: number, ball: number): void {
    const { beads } = this;
    const [ox, oy] = this.hang;
    const hx = this.x[2] + ox;
    const hy = this.y[2] + oy;
    for (const b of beads) {
      b.age += h;
      const dx = hx - b.x;
      const dy = hy - b.y;
      const d = Math.hypot(dx, dy) || 1;
      if (b.going > 0) {
        /* Going: it slides to the middle while its area changes hands, so
           nothing pops. */
        b.going += h / 0.2;
        const share = Math.min(b.owed, (Math.PI * b.r * b.r * h) / 0.09);
        b.owed -= share;
        this.volume += share;
        b.r = Math.sqrt(Math.max(0, b.owed) / Math.PI);
        b.x += dx * (1 - Math.exp(-14 * h));
        b.y += dy * (1 - Math.exp(-14 * h));
        continue;
      }
      let drag = 5.5;
      if (b.age > b.nap) {
        const home = 1500 + d * 9;
        b.vx += (dx / d) * home * h;
        b.vy += (dy / d) * home * h;
        drag = 4.6;
        if (d < ball * 0.8 + b.r * 0.35) {
          b.going = 0.001;
          this.splashes.push({ kind: "in", r: b.r });
          this.knock(
            clamp((b.r / ball) * 0.75, 0.03, 0.4),
            Math.atan2(b.vy, b.vx),
          );
        }
      }
      const f = Math.exp(-drag * h);
      b.vx *= f;
      b.vy *= f;
      b.x += b.vx * h;
      b.y += b.vy * h;
    }
    /* Beads that touch are one bead. */
    for (let i = 0; i < beads.length; i++)
      for (let j = beads.length - 1; j > i; j--) {
        const a = beads[i];
        const b = beads[j];
        if (a.going > 0 || b.going > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.72) continue;
        const m = a.owed + b.owed;
        const t = b.owed / m;
        a.x = mix(a.x, b.x, t);
        a.y = mix(a.y, b.y, t);
        a.vx = mix(a.vx, b.vx, t);
        a.vy = mix(a.vy, b.vy, t);
        a.owed = m;
        a.r = Math.sqrt(m / Math.PI);
        beads.splice(j, 1);
      }
    for (let i = beads.length - 1; i >= 0; i--)
      if (beads[i].going >= 1 || beads[i].r < 0.4) {
        this.volume += beads[i].owed;
        beads.splice(i, 1);
      }
  }

  /** Radii from volume: a capsule as long as the chain, holding what is left. */
  private measure(): void {
    let length = 0;
    for (let i = 1; i < NODES; i++)
      length += Math.hypot(
        this.x[i] - this.x[i - 1],
        this.y[i] - this.y[i - 1],
      );
    const v = this.volume * this.grown * this.grown;
    /* Tapered, so the length counts for a bit over half. */
    const l = length * 0.62;
    const r = (-2 * l + Math.sqrt(4 * l * l + 4 * Math.PI * v)) / (2 * Math.PI);
    const long = ease(0.2, 2.4, length / (r || 1));
    for (let i = 0; i < NODES; i++) {
      const t = i / (NODES - 1);
      const taper = mix(1, mix(1.12, 0.2, t ** 0.8), long);
      this.radius[i] = Math.max(1.2, r * taper);
    }
    if (this.neck > 0) {
      const n = this.neck;
      this.radius[NODES - 3] *= 1 - n * 0.75;
      this.radius[NODES - 2] *= 1 - n * 0.35;
      this.radius[NODES - 1] *= 1 + n * 0.7;
    }
  }
}
