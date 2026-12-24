/**
 * THE SHEET. ass's soft body (`src/physics/` in github.com/jassuwu/ass),
 * brought down from a volume to a sheet of paper with height. Units are css
 * px, x and y down the page, z towards the reader.
 *
 * What came across, and what it became:
 *
 *   edges       XPBD distance constraints, stiffer stretched than squashed
 *   volume      each cell keeps area x thickness, so a dent has to push paper
 *               outwards, and the paper it crowds has nowhere to go but up:
 *               that is where the bulge at the rim comes from
 *   viscosity   linked particles share their relative velocity, so fine
 *               shiver dies and the slow wobble survives a few swings
 *   anchors     the page holds the sheet: softly under the glyphs, hard at
 *               the border, where it has to be a page again
 *   crease      the two sides are decoupled at the ˠ
 *   clench      a held press moves home, and the sheet arrives late
 *   hand        a rigid ellipse with a mass: it arrives, drives, dwells and
 *               peels. Depth is an outcome, not an argument
 *   ripples     one damped, dispersive bulge per slap, deliberately not a
 *               water ripple. These cross the page; the lattice stays local
 *
 * His rates pull a fraction of the way home per substep, which makes slow
 * motion stiffer than real time. Here they are springs, so the kill cam slows
 * the same slap down instead of playing a different one.
 */

/** A glyph run's geometry: the two arcs, and the crease between them. */
export interface Glyphs {
  arcs: [Spot, Spot];
  crease: number;
  /** Centre of the whole run, and its half extents. */
  x: number;
  y: number;
  rx: number;
  ry: number;
}
export interface Spot {
  x: number;
  y: number;
  /** Half width of the ink. */
  r: number;
}

export interface Contact {
  x: number;
  y: number;
  /** 0..1 of the deepest this sheet goes. */
  depth: number;
  radius: number;
  /** 0 free paper, 1 held. */
  firmness: number;
  power: number;
  reach: number;
  side: number;
}

export interface Wave {
  x: number;
  y: number;
  side: number;
  front: number;
  amp: number;
  width: number;
  /** px over which the front loses 63% of itself. */
  reach: number;
  start: number;
  /** Seconds since it left, for the ink cooling behind it. */
  age: number;
  heat: number;
}

const SUBSTEP = 1 / 480;
export const MAX_WAVES = 6;

export const P = {
  spacing: 5,
  /** Half extents of the simulated patch. */
  halfW: 150,
  halfH: 105,

  /* edges. compliance is per unit mass; tensionRatio is his. */
  compliance: 6e-5,
  tensionRatio: 0.35,
  /** How hard neighbours drag each other up and down, 1/s². */
  shear: 5200,
  /** Paper thickness, and how nearly incompressible it is. */
  thick: 32,
  volumeCompliance: 2e-5,

  /* springs home, as angular rates, 1/s */
  home: 22,
  homeXY: 28,
  stiffUp: 2.4,
  ceiling: 24,
  held: 190,
  damping: 2.9,
  viscosity: 7,
  /** What crosses the crease. His CREASE_ATTEN. */
  crease: 0.12,

  /* the clench */
  contractRate: 14,
  relaxRate: 9,
  flexGrip: 120,

  /* the hand. His timings; speeds in px. */
  handMass: 200,
  arrivalBase: 150,
  arrivalSpeed: 700,
  armAccel: 16000,
  driveS: 0.04,
  dwellS: 0.02,
  peelSpeed: 900,
  elongation: 1.35,
  dome: 4,
  rim: 11,
  maxDepth: 34,
  maxShift: 46,

  /* the travelling bulge */
  waveSpeed: 620,
  waveWidth: 13,
  waveSpread: 0.13,
  waveAmp: 27,
  waveDecay: 0.75,

  /* heat in the paper */
  heatGain: 0.95,
  heatArrive: 9,
  heatFade: 1.15,
  heatSpread: 26,
};

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

interface Hand {
  x: number;
  y: number;
  cos: number;
  sin: number;
  ra: number;
  rb: number;
  depth: number;
  v: number;
  arrival: number;
  strength: number;
  phase: 0 | 1 | 2;
  t: number;
  peak: number;
  told: boolean;
  firmness: number;
  power: number;
  reach: number;
  radius: number;
  side: number;
}

export class Sheet {
  readonly nx: number;
  readonly ny: number;
  readonly n: number;
  readonly s = P.spacing;
  /** Rest position of node 0. */
  readonly ox: number;
  readonly oy: number;
  /** Displacement and heat, four per node: what the GPU is handed. */
  readonly field: Float32Array<ArrayBuffer>;

  private readonly rest: Float32Array;
  private readonly pos: Float32Array;
  private readonly prev: Float32Array;
  private readonly vel: Float32Array;
  private readonly hold: Float32Array;
  private readonly clench: Float32Array;
  private readonly a: Uint32Array;
  private readonly b: Uint32Array;
  private readonly len: Float32Array;
  private readonly tie: Float32Array;
  private readonly heat: Float32Array;
  private readonly warming: Float32Array;
  private readonly scratch: Float32Array;

  readonly flexGoal: [number, number] = [0, 0];
  readonly flex: [number, number] = [0, 0];
  private hands: Hand[] = [];
  waves: Wave[] = [];
  /** Largest displacement, and largest heat, after the last step. */
  motion = 0;
  warmth = 0;
  /** Above 0, everything settles this much faster: the show is over. */
  hurry = 0;

  /** Whether one more ring may cross the page now. Rings count as flashes, and
      the budget for those is the whole page's (friend.ts). */
  mayRing: () => boolean = () => true;
  /** A ring that had to wait, and how long until it asks again. */
  private pent?: Wave;
  private ask = 0;

  onContact?: (c: Contact) => void;
  onRelease?: (c: Contact) => void;

  constructor(readonly glyphs: Glyphs) {
    const s = P.spacing;
    this.nx = Math.round((P.halfW * 2) / s) + 1;
    this.ny = Math.round((P.halfH * 2) / s) + 1;
    /* A node sits exactly on the crease, so the two sides really are two. */
    this.ox = glyphs.crease - Math.round(P.halfW / s) * s;
    this.oy = glyphs.y - ((this.ny - 1) / 2) * s;
    const n = (this.n = this.nx * this.ny);
    this.rest = new Float32Array(n * 3);
    this.hold = new Float32Array(n);
    this.clench = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.heat = new Float32Array(n);
    this.warming = new Float32Array(n);
    this.scratch = new Float32Array(n);
    this.field = new Float32Array(n * 4);

    for (let j = 0; j < this.ny; j++)
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i;
        const x = this.ox + i * s;
        const y = this.oy + j * s;
        this.rest[k * 3] = x;
        this.rest[k * 3 + 1] = y;
        const u = Math.abs(i / (this.nx - 1) - 0.5) * 2;
        const v = Math.abs(j / (this.ny - 1) - 0.5) * 2;
        this.hold[k] = Math.min(1, smooth(0.45, 1, Math.hypot(u, v)));
        this.brace(k, x, y);
      }
    this.pos = this.rest.slice();
    this.prev = this.rest.slice();

    /* Axial and diagonal neighbours, as in his lattice. */
    const a: number[] = [];
    const b: number[] = [];
    const len: number[] = [];
    const tie: number[] = [];
    for (const [di, dj] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [-1, 1],
    ])
      for (let j = 0; j + dj < this.ny; j++)
        for (let i = Math.max(0, -di); i + Math.max(0, di) < this.nx; i++) {
          const k = j * this.nx + i;
          a.push(k);
          b.push(k + dj * this.nx + di);
          len.push(Math.hypot(di, dj) * s);
          const x = this.ox + (i + di / 2) * s;
          const y = this.oy + (j + dj / 2) * s;
          /* Weak across the ˠ, whole again a line away. */
          const near = Math.exp(
            -(((x - glyphs.crease) / 4.5) ** 2) -
              ((y - glyphs.y) / (glyphs.ry * 1.25)) ** 4,
          );
          tie.push(1 - (1 - P.crease) * near);
        }
    this.a = Uint32Array.from(a);
    this.b = Uint32Array.from(b);
    this.len = Float32Array.from(len);
    this.tie = Float32Array.from(tie);
  }

  /** Where a node goes at full contraction: in, up, and tight to the desk. */
  private brace(k: number, x: number, y: number): void {
    const g = this.glyphs;
    const side = x < g.crease ? 0 : 1;
    const arc = g.arcs[side];
    const dx = x - arc.x;
    const dy = y - arc.y;
    const w = arc.r;
    const mass = Math.exp(-((dx / (w * 1.25)) ** 2) - (dy / (w * 1.3)) ** 2);
    const hollow = Math.exp(
      -(((Math.abs(x - g.crease) - g.rx) / (w * 0.9)) ** 2) -
        ((y - g.y) / (w * 1.6)) ** 2,
    );
    const free = Math.min(1, Math.abs(x - g.crease) / 5);
    const out = side ? 1 : -1;
    this.clench[k * 3] = -out * free * (6.5 * mass + 9 * hollow);
    this.clench[k * 3 + 1] = -6 * mass;
    /* The whole run is drawn down taut, as one dish. */
    this.clench[k * 3 + 2] =
      -15 *
      Math.exp(-(((x - g.x) / (g.rx * 1.05)) ** 2) - ((y - g.y) / g.ry) ** 2);
  }

  /** A slap, in his terms: strength is the swing, radius the palm. */
  slap(o: {
    x: number;
    y: number;
    strength: number;
    radius: number;
    power: number;
    reach: number;
    roll: number;
  }): void {
    let firm = 0;
    let count = 0;
    const r2 = o.radius * o.radius;
    for (let k = 0; k < this.n; k++) {
      const dx = this.rest[k * 3] - o.x;
      const dy = this.rest[k * 3 + 1] - o.y;
      if (dx * dx + dy * dy > r2) continue;
      firm += this.hold[k];
      count++;
    }
    const e = Math.sqrt(P.elongation);
    this.hands.push({
      x: o.x,
      y: o.y,
      cos: Math.cos(o.roll),
      sin: Math.sin(o.roll),
      ra: o.radius / e,
      rb: o.radius * e,
      depth: -2,
      v: P.arrivalBase + P.arrivalSpeed * o.strength,
      arrival: P.arrivalBase + P.arrivalSpeed * o.strength,
      strength: o.strength,
      phase: 0,
      t: 0,
      peak: 0,
      told: false,
      firmness: count ? firm / count : 0,
      power: o.power,
      reach: o.reach,
      radius: o.radius,
      side: o.x < this.glyphs.crease ? -1 : 1,
    });
  }

  get busy(): boolean {
    return (
      this.hands.length > 0 ||
      this.waves.length > 0 ||
      !!this.pent ||
      this.flexGoal[0] + this.flexGoal[1] + this.flex[0] + this.flex[1] > 0
    );
  }

  /** Advance by `dt` seconds of the sheet's own time. */
  step(dt: number): void {
    if (!(dt > 0)) return;
    for (let c = 0; c < 2; c++) {
      const rate =
        this.flexGoal[c] > this.flex[c] ? P.contractRate : P.relaxRate;
      this.flex[c] +=
        (this.flexGoal[c] - this.flex[c]) * (1 - Math.exp(-rate * dt));
      if (this.flexGoal[c] === 0 && this.flex[c] < 2e-3) this.flex[c] = 0;
    }
    /* Never fewer than two, so slow motion stays smooth. */
    const steps = Math.max(2, Math.round(dt / SUBSTEP));
    for (let i = 0; i < steps; i++) this.substep(dt / steps);
    this.travel(dt);
    this.warm(dt);
    this.write();
  }

  private substep(h: number): void {
    const { pos, prev, vel, rest, hold, clench, a, b, len, tie, n, flex } =
      this;
    const decay = Math.exp(-(P.damping + this.hurry * 14) * h);
    const h2 = h * h;
    const kz = P.home * P.home * h2;
    const kxy = P.homeXY * P.homeXY * h2;
    const kh = P.held * P.held * h2;
    const kf = P.flexGrip * P.flexGrip * h2;
    const flexed = flex[0] > 0 || flex[1] > 0;
    const crease = this.glyphs.crease;
    /* The arcs draw in one at a time. The dish under them is one dish. */
    const dish = Math.max(flex[0], flex[1]);

    for (let i = 0; i < n * 3; i++) {
      prev[i] = pos[i];
      vel[i] *= decay;
      pos[i] += vel[i] * h;
    }

    for (let k = 0; k < n; k++) {
      const i = k * 3;
      let hx = rest[i];
      let hy = rest[i + 1];
      let hz = 0;
      let grip = kh * hold[k];
      if (flexed) {
        const f = flex[rest[i] < crease ? 0 : 1];
        hx += clench[i] * f;
        hy += clench[i + 1] * f;
        hz += clench[i + 2] * dish;
        grip += kf * dish * Math.min(1, Math.abs(clench[i + 2]) * 0.2);
      }
      /* Paper gives when it is pushed in and resists being thrown up, so the
         rebound is a low swell and not a peak. */
      const pz = (pos[i + 2] > hz ? kz * P.stiffUp : kz) + grip;
      const pw = kxy + grip;
      pos[i] += ((hx - pos[i]) * pw) / (1 + pw);
      pos[i + 1] += ((hy - pos[i + 1]) * pw) / (1 + pw);
      pos[i + 2] += ((hz - pos[i + 2]) * pz) / (1 + pz);
    }

    const alpha = P.compliance / h2;
    const alphaT = alpha * P.tensionRatio;
    const alphaZ = 1 / (P.shear * h2);
    for (let c = 0; c < a.length; c++) {
      const i = a[c] * 3;
      const j = b[c] * 3;
      const dx = pos[j] - pos[i];
      const dy = pos[j + 1] - pos[i + 1];
      const dz = pos[j + 2] - pos[i + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const w = tie[c];
      const q = ((l - len[c]) * w) / ((2 + (l > len[c] ? alphaT : alpha)) * l);
      /* A squashed edge pushes sideways only. Let it push up as well and the
         rebound buckles into a spike. */
      const z = (dz * w) / (2 + alphaZ) + (q > 0 ? dz * q : 0);
      pos[i] += dx * q;
      pos[i + 1] += dy * q;
      pos[i + 2] += z;
      pos[j] -= dx * q;
      pos[j + 1] -= dy * q;
      pos[j + 2] -= z;
    }

    for (const hand of this.hands) this.press(hand, h);
    this.volume(P.volumeCompliance / h2);

    const max = P.maxShift;
    for (let i = 0; i < n * 3; i += 3) {
      const dx = pos[i] - rest[i];
      const dy = pos[i + 1] - rest[i + 1];
      const dz = pos[i + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d > max * max) {
        const f = max / Math.sqrt(d);
        pos[i] = rest[i] + dx * f;
        pos[i + 1] = rest[i + 1] + dy * f;
        pos[i + 2] = dz * f;
      }
    }

    const inv = 1 / h;
    for (let i = 0; i < n * 3; i++) vel[i] = (pos[i] - prev[i]) * inv;
    /* The rebound is throttled by how high it already is, so it comes up as
       a low swell and never as a point. */
    for (let i = 2; i < n * 3; i += 3)
      if (pos[i] > 0 && vel[i] > 0) vel[i] /= 1 + h * P.ceiling * pos[i];
    const visc = 0.5 * (1 - Math.exp(-P.viscosity * h));
    for (let c = 0; c < a.length; c++) {
      const i = a[c] * 3;
      const j = b[c] * 3;
      const v = visc * tie[c];
      const x = (vel[j] - vel[i]) * v;
      const y = (vel[j + 1] - vel[i + 1]) * v;
      const z = (vel[j + 2] - vel[i + 2]) * v;
      vel[i] += x;
      vel[i + 1] += y;
      vel[i + 2] += z;
      vel[j] -= x;
      vel[j + 1] -= y;
      vel[j + 2] -= z;
    }
  }

  /** Every cell keeps its area times its thickness. */
  private volume(alpha: number): void {
    const { pos, nx, ny, s } = this;
    const T = P.thick;
    const V = s * s * T;
    for (let odd = 0; odd < 2; odd++)
      for (let j = 0; j < ny - 1; j++)
        for (let i = (j + odd) & 1; i < nx - 1; i += 2) {
          const p0 = (j * nx + i) * 3;
          const p1 = p0 + 3;
          const p3 = p0 + nx * 3;
          const p2 = p3 + 3;
          const ex = pos[p2] - pos[p0];
          const ey = pos[p2 + 1] - pos[p0 + 1];
          const fx = pos[p3] - pos[p1];
          const fy = pos[p3 + 1] - pos[p1 + 1];
          const area = 0.5 * (ex * fy - fx * ey);
          const mean =
            (pos[p0 + 2] + pos[p1 + 2] + pos[p2 + 2] + pos[p3 + 2]) / 4;
          const t = Math.max(T + mean, T * 0.3);
          const c = area * t - V;
          const ht = 0.5 * t;
          const gz = area / 4;
          const g =
            2 * ht * ht * (ex * ex + ey * ey + fx * fx + fy * fy) + 4 * gz * gz;
          const l = -c / (g + alpha * V);
          const ax = l * ht * fy;
          const ay = -l * ht * fx;
          const bx = -l * ht * ey;
          const by = l * ht * ex;
          pos[p0] -= ax;
          pos[p0 + 1] -= ay;
          pos[p2] += ax;
          pos[p2 + 1] += ay;
          pos[p1] -= bx;
          pos[p1 + 1] -= by;
          pos[p3] += bx;
          pos[p3 + 1] += by;
          const z = l * gz;
          pos[p0 + 2] += z;
          pos[p1 + 2] += z;
          pos[p2 + 2] += z;
          pos[p3 + 2] += z;
        }
  }

  /** One substep of a hand: move it, keep the paper out, feel it push back. */
  private press(m: Hand, h: number): void {
    const { pos, prev, rest } = this;
    m.t += h;
    if (m.phase === 0) {
      m.v += P.armAccel * m.strength * Math.max(0, 1 - m.t / P.driveS) * h;
      m.depth += m.v * h;
      if (m.depth > P.maxDepth) {
        m.depth = P.maxDepth;
        m.v = 0;
      }
      if (m.t >= P.driveS || (m.v <= 0 && m.t > 0.008)) {
        m.phase = 1;
        m.t = 0;
        m.v = 0;
      }
    } else if (m.phase === 1) {
      if (m.t >= P.dwellS) {
        m.phase = 2;
        m.t = 0;
        this.onRelease?.(this.report(m));
        this.depart(m);
      }
    } else {
      m.depth -= Math.max(P.peelSpeed, m.arrival * 2.5) * h;
    }

    let count = 0;
    let push = 0;
    const reach = m.rb + P.rim;
    const x0 = Math.max(0, Math.floor((m.x - reach - this.ox) / this.s) - 2);
    const x1 = Math.min(
      this.nx - 1,
      Math.ceil((m.x + reach - this.ox) / this.s) + 2,
    );
    const y0 = Math.max(0, Math.floor((m.y - reach - this.oy) / this.s) - 2);
    const y1 = Math.min(
      this.ny - 1,
      Math.ceil((m.y + reach - this.oy) / this.s) + 2,
    );
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const q = (j * this.nx + i) * 3;
        const dx = pos[q] - m.x;
        const dy = pos[q + 1] - m.y;
        const u = (dx * m.cos + dy * m.sin) / m.ra;
        const w = (dy * m.cos - dx * m.sin) / m.rb;
        const e = Math.sqrt(u * u + w * w);
        const over = (e - 1) * m.radius;
        if (over > P.rim) continue;
        /* A shallow dome, then a rounded rim. */
        let face = -m.depth + P.dome * Math.min(e * e, 1);
        if (over > 0)
          face += P.rim - Math.sqrt(P.rim * P.rim - over * over) + over * 0.35;
        if (pos[q + 2] > face - 0.4) {
          count++;
          push += (prev[q + 2] - pos[q + 2]) / h;
        }
        if (pos[q + 2] > face) {
          pos[q + 2] = face;
          /* Sticky: what the palm is on does not slide out from under it. */
          const stick = 0.5 * (1 - smooth(0.4, 1, e));
          pos[q] += (rest[q] - pos[q]) * stick * 0.2;
          pos[q + 1] += (rest[q + 1] - pos[q + 1]) * stick * 0.2;
        }
      }

    if (m.phase === 0) {
      /* An inelastic merge with the paper under the palm. */
      if (count > 0)
        m.v = Math.max(
          0,
          (P.handMass * m.v + push * 0.12) / (P.handMass + count * 0.12),
        );
      m.peak = Math.max(m.peak, m.depth);
    } else if (!m.told) {
      m.told = true;
      this.print(m);
      this.onContact?.(this.report(m));
    }
    if (m.phase === 2 && m.depth < -P.maxDepth)
      this.hands.splice(this.hands.indexOf(m), 1);
  }

  private report(m: Hand): Contact {
    return {
      x: m.x,
      y: m.y,
      depth: Math.min(1, m.peak / P.maxDepth),
      radius: m.radius,
      firmness: m.firmness,
      power: m.power,
      reach: m.reach,
      side: m.side,
    };
  }

  /** The bulge leaves from the rim of the print as the palm peels away. Slaps
      that come faster than rings may are kept in the sheet, and go out
      together in the next one: a good rhythm builds. */
  private depart(m: Hand): void {
    const depth = Math.min(1, m.peak / P.maxDepth);
    this.send({
      x: m.x,
      y: m.y,
      side: m.side,
      front: m.radius * 0.8,
      start: m.radius * 0.8,
      amp: P.waveAmp * (0.12 + 0.88 * depth),
      width: P.waveWidth,
      reach: m.reach,
      age: 0,
      heat: Math.min(1, 0.02 + 2.1 * m.power),
    });
  }

  private send(w: Wave): void {
    const { pent } = this;
    if (pent) {
      w.amp = Math.min(P.waveAmp, Math.hypot(w.amp, pent.amp));
      w.heat = Math.min(1, w.heat + pent.heat * 0.6);
      w.reach = Math.max(w.reach, pent.reach) * 1.12;
      this.pent = undefined;
    }
    if (!this.mayRing()) {
      this.pent = w;
      this.ask = 0.04;
      return;
    }
    this.waves.push(w);
    if (this.waves.length > MAX_WAVES) this.waves.shift();
  }

  private travel(dt: number): void {
    if (this.pent && (this.ask -= dt) <= 0) {
      this.ask = 0.04;
      if (this.mayRing()) {
        this.waves.push(this.pent);
        this.pent = undefined;
      }
    }
    for (const w of this.waves) {
      w.age += dt;
      w.amp *= Math.exp(-this.hurry * 13 * dt);
      w.heat *= Math.exp(-this.hurry * 9 * dt);
      w.front = w.start + P.waveSpeed * w.age;
      w.width = P.waveWidth + P.waveSpread * w.front;
    }
    this.waves = this.waves.filter(
      (w) =>
        w.amp * Math.exp(-(w.front - w.start) / w.reach - w.age * P.waveDecay) >
        0.15,
    );
  }

  /** The palm leaves its shape in heat. Repeats add up. */
  private print(m: Hand): void {
    const gain = P.heatGain * (0.12 + 0.88 * m.power);
    for (let k = 0; k < this.n; k++) {
      const dx = this.rest[k * 3] - m.x;
      const dy = this.rest[k * 3 + 1] - m.y;
      const u = (dx * m.cos + dy * m.sin) / m.ra;
      const w = (dy * m.cos - dx * m.sin) / m.rb;
      const e = u * u + w * w;
      if (e > 9) continue;
      const add = gain * Math.exp(-e * 0.9) * (1 - this.hold[k]);
      this.warming[k] = Math.min(1.6 - this.heat[k], this.warming[k] + add);
    }
  }

  private warm(dt: number): void {
    const { heat, warming, scratch, nx, ny } = this;
    const come = 1 - Math.exp(-P.heatArrive * dt);
    const fade = Math.exp(-(P.heatFade + this.hurry * 8) * dt);
    const lose = 0.05 * dt;
    const mix = Math.min(0.2, (P.heatSpread * dt) / (P.spacing * P.spacing));
    let top = 0;
    scratch.set(heat);
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        const move = warming[k] * come;
        warming[k] -= move;
        const near =
          scratch[k - 1] + scratch[k + 1] + scratch[k - nx] + scratch[k + nx];
        const t =
          (scratch[k] + (near - 4 * scratch[k]) * mix) * fade + move - lose;
        heat[k] = t > 0 ? t : 0;
        if (heat[k] > top) top = heat[k];
        if (warming[k] > top) top = warming[k];
      }
    this.warmth = top;
  }

  private write(): void {
    const { field, pos, rest, heat, n } = this;
    let top = 0;
    for (let k = 0; k < n; k++) {
      const i = k * 3;
      const o = k * 4;
      const x = pos[i] - rest[i];
      const y = pos[i + 1] - rest[i + 1];
      const z = pos[i + 2];
      field[o] = x;
      field[o + 1] = y;
      field[o + 2] = z;
      field[o + 3] = heat[k];
      const d = x * x + y * y + z * z;
      if (d > top) top = d;
    }
    this.motion = Math.sqrt(top);
  }
}
