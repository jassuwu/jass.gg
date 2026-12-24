/**
 * THE PAPER (better-splitwise's receipt, the physics).
 *
 * Each sheet is a grid of points that remembers how far apart they should be
 * and how much the roll has curled them. Position based: eight small steps a
 * frame, one pass each, which is what lets it be as stiff as paper instead of
 * draping like cloth. Air is most of the character. A sheet weighs nothing
 * and has a lot of area, so it is pushed along its normal and hardly at all
 * along its face, and that one line is where the flutter comes from.
 *
 * Tearing makes two sheets out of one and sews them together again along the
 * same line; the tear is the stitches letting go in order. Until its stitch
 * goes, a point is on both sheets, so nothing jumps.
 */
export interface Goal {
  x: number;
  y: number;
  z: number;
  angle: number;
  /** How far the two ends lift off the page once it lies there, 1/px. */
  cup: number;
  /** One corner that will not lie down: which way it is, and how high. */
  cx: number;
  cy: number;
  up: number;
  /** Seconds it takes to make up its mind. */
  slow: number;
  /** Seconds since it was asked to go. Negative while it waits. */
  t: number;
  landed: boolean;
}

/** Edge order everywhere: left, top, right, bottom. */
export type Four = [number, number, number, number];

export interface Sheet {
  readonly nu: number;
  readonly nv: number;
  /** u0, v0, u1, v1 in paper units. */
  readonly rect: Four;
  readonly p: Float32Array;
  readonly q: Float32Array;
  readonly n: Float32Array;
  readonly pinned: Uint8Array;
  /** 0 straight, 1 the printer's teeth, 2 torn. */
  readonly kind: Four;
  readonly seed: Four;
  readonly front: Four;
  readonly dir: Four;
  /** First and last block on this sheet, and the share once it is one. */
  readonly b0: number;
  readonly b1: number;
  share: number;
  curl: number;
  twist: number;
  weight: number;
  /** Extra air under it: a sheet waiting its turn hangs instead of falling. */
  float: number;
  held: boolean;
  goal?: Goal;
  /** Bookkeeping for the act. */
  age: number;
  meanZ: number;
}

interface Seam {
  a: Sheet;
  b: Sheet;
  across: boolean;
  front: number;
  speed: number;
  dir: number;
  end: number;
  wait: number;
}

export interface Grab {
  sheet: Sheet;
  u: number;
  v: number;
  x: number;
  y: number;
  z: number;
  /** How far the hand is from the paper it is holding: the pull. */
  pull: number;
}

export interface Hit {
  sheet: Sheet;
  u: number;
  v: number;
  z: number;
}

const SUB = 8;
const CELL = 17;
const STIFF = 0.22;
/* How far away the reader is. Close enough that a near edge is a bigger one. */
export const DEPTH = 1150;

const grid = (n: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, n));

/* Cubic B-spline over a control grid, with the edge continued straight. The
   vertex shader does exactly this, so the paper you can grab is the paper you
   can see. */
const wt = [0, 0, 0, 0];
const ws = [0, 0, 0, 0];
const basis = (f: number, o: number[]): void => {
  const g = 1 - f;
  o[0] = (g * g * g) / 6;
  o[1] = (3 * f * f * f - 6 * f * f + 4) / 6;
  o[2] = (-3 * f * f * f + 3 * f * f + 3 * f + 1) / 6;
  o[3] = (f * f * f) / 6;
};

function surface(
  a: Float32Array,
  nu: number,
  nv: number,
  s: number,
  t: number,
  out: Float32Array | number[],
  o: number,
): void {
  const x = Math.max(0, Math.min(nu - 1, s));
  const y = Math.max(0, Math.min(nv - 1, t));
  const i0 = Math.min(nu - 2, Math.floor(x));
  const j0 = Math.min(nv - 2, Math.floor(y));
  basis(x - i0, ws);
  basis(y - j0, wt);
  let rx = 0;
  let ry = 0;
  let rz = 0;
  for (let j = -1; j < 3; j++) {
    for (let i = -1; i < 3; i++) {
      const w = (ws[i + 1] ?? 0) * (wt[j + 1] ?? 0);
      if (w === 0) continue;
      const ii = i0 + i;
      const jj = j0 + j;
      const ic = Math.max(0, Math.min(nu - 1, ii));
      const jc = Math.max(0, Math.min(nv - 1, jj));
      /* phantom row and column: 2 * edge - neighbour, per axis */
      const im = ii < 0 ? 1 : ii >= nu ? nu - 2 : ic;
      const jm = jj < 0 ? 1 : jj >= nv ? nv - 2 : jc;
      const at = (I: number, J: number, k: number): number =>
        a[(J * nu + I) * 3 + k] ?? 0;
      for (let k = 0; k < 3; k++) {
        let c: number;
        if (im === ic && jm === jc) c = at(ic, jc, k);
        else if (jm === jc) c = 2 * at(ic, jc, k) - at(im, jc, k);
        else if (im === ic) c = 2 * at(ic, jc, k) - at(ic, jm, k);
        else
          c =
            2 * (2 * at(ic, jc, k) - at(im, jc, k)) -
            (2 * at(ic, jm, k) - at(im, jm, k));
        if (k === 0) rx += w * c;
        else if (k === 1) ry += w * c;
        else rz += w * c;
      }
    }
  }
  out[o] = rx;
  out[o + 1] = ry;
  out[o + 2] = rz;
}

export class Paper {
  readonly sheets: Sheet[] = [];
  private seams: Seam[] = [];
  grab: Grab | undefined;
  /** The reader's hand moving the air: where, and how fast. */
  readonly hand = { x: -1e4, y: 0, vx: 0, vy: 0 };
  /** The breath at the end. */
  gust = 0;
  gravity: number;
  time = 0;
  /** Set each step by the act: puts the pinned rows where the world has them. */
  hold: (s: Sheet) => void = () => {};
  /** The line above which the main sheet is still inside the printer, and how
      far that line has turned towards the reader. */
  slot:
    | { v: number; x: number; y: number; z: number; cos: number; sin: number }
    | undefined;
  /** The end that came off the core: where it is, how tight, and how much
      tighter on one side than the other. It never quite lets go. */
  readonly roll = { end: 0, curl: 0, skew: 0 };
  /** The room turning the sheet, slowly, one side and then the other. */
  sway = 0;
  /** A slow buckle going down the hanging sheet, and the light with it. */
  wave = 0;
  /** For the ear: mean speed of the paper, and what tore this frame. */
  rustle = 0;
  onTear: (amount: number) => void = () => {};
  onLand: (s: Sheet) => void = () => {};

  constructor(
    readonly scale: number,
    readonly view: { cx: number; cy: number; zoom: number },
  ) {
    this.gravity = 4600 * scale;
  }

  make(rect: Four, b0: number, b1: number, nu?: number, nv?: number): Sheet {
    const [u0, v0, u1, v1] = rect;
    const cu = nu ?? grid(Math.round((u1 - u0) / 27) + 1, 4, 12);
    const cv = nv ?? grid(Math.round((v1 - v0) / CELL) + 1, 4, 46);
    const n = cu * cv;
    const s: Sheet = {
      nu: cu,
      nv: cv,
      rect,
      p: new Float32Array(n * 3),
      q: new Float32Array(n * 3),
      n: new Float32Array(n * 3),
      pinned: new Uint8Array(n),
      kind: [0, 0, 0, 0],
      seed: [0, 0, 0, 0],
      front: [1e5, 1e5, 1e5, 1e5],
      dir: [1, 1, 1, 1],
      b0,
      b1,
      share: -1,
      curl: 0,
      twist: 0,
      weight: 1,
      float: 0,
      held: false,
      age: 0,
      meanZ: 0,
    };
    this.sheets.push(s);
    return s;
  }

  drop(s: Sheet): void {
    const i = this.sheets.indexOf(s);
    if (i >= 0) this.sheets.splice(i, 1);
    this.seams = this.seams.filter((m) => m.a !== s && m.b !== s);
    if (this.grab?.sheet === s) this.grab = undefined;
  }

  tearing(s: Sheet): boolean {
    return this.seams.some((m) => m.a === s || m.b === s);
  }

  /** A child cut from `from`, lying exactly where that part of it lay. */
  private cut(
    from: Sheet,
    rect: Four,
    b0: number,
    b1: number,
    nu?: number,
    nv?: number,
  ): Sheet {
    const s = this.make(rect, b0, b1, nu, nv);
    const [u0, v0, u1, v1] = from.rect;
    for (let j = 0; j < s.nv; j++) {
      const v = rect[1] + ((rect[3] - rect[1]) * j) / (s.nv - 1);
      const t = ((v - v0) / (v1 - v0)) * (from.nv - 1);
      for (let i = 0; i < s.nu; i++) {
        const u = rect[0] + ((rect[2] - rect[0]) * i) / (s.nu - 1);
        const x = ((u - u0) / (u1 - u0)) * (from.nu - 1);
        const o = (j * s.nu + i) * 3;
        surface(from.p, from.nu, from.nv, x, t, s.p, o);
        surface(from.q, from.nu, from.nv, x, t, s.q, o);
      }
    }
    s.curl = from.curl;
    s.weight = from.weight;
    s.float = from.float;
    s.age = from.age;
    s.held = from.held;
    for (let e = 0; e < 4; e++) {
      const same = Math.abs((rect[e] ?? 0) - (from.rect[e] ?? 0)) < 1e-3;
      if (!same) continue;
      s.kind[e] = from.kind[e] ?? 0;
      s.seed[e] = from.seed[e] ?? 0;
      s.front[e] = from.front[e] ?? 0;
      s.dir[e] = from.dir[e] ?? 0;
    }
    return s;
  }

  private sew(
    a: Sheet,
    b: Sheet,
    across: boolean,
    secs: number,
    dir: number,
    wait: number,
  ): void {
    const seed = Math.random() * 90 + 3;
    const ea = across ? 3 : 2;
    const eb = across ? 1 : 0;
    const lo = across ? a.rect[0] : a.rect[1];
    const hi = across ? a.rect[2] : a.rect[3];
    const start = dir > 0 ? lo - 1 : hi + 1;
    a.kind[ea] = b.kind[eb] = 2;
    a.seed[ea] = b.seed[eb] = seed;
    a.dir[ea] = b.dir[eb] = dir;
    a.front[ea] = b.front[eb] = start;
    this.seams.push({
      a,
      b,
      across,
      front: start,
      speed: (hi - lo + 2) / secs,
      dir,
      end: dir > 0 ? hi + 1 : lo - 1,
      wait,
    });
  }

  /** Tear a sheet between two blocks. Returns [upper, lower]. */
  tearAcross(
    s: Sheet,
    block: number,
    v: number,
    secs: number,
    dir: number,
  ): [Sheet, Sheet] {
    const [u0, v0, u1, v1] = s.rect;
    const a = this.cut(s, [u0, v0, u1, v], s.b0, block, s.nu);
    const b = this.cut(s, [u0, v, u1, v1], block + 1, s.b1, s.nu);
    b.held = false;
    if (s.held) for (let i = 0; i < a.nu; i++) a.pinned[i] = 1;
    this.moveSeams(s, a, b, v);
    const g = this.grab;
    if (g?.sheet === s) g.sheet = g.v > v ? b : a;
    this.drop(s);
    this.sew(a, b, true, secs, dir, 0);
    return [a, b];
  }

  private moveSeams(s: Sheet, a: Sheet, b: Sheet, v: number): void {
    /* A seam still letting go below this one belongs to the lower half now.
       Both halves keep the column count, so the stitches still line up. */
    for (const m of this.seams) {
      if (m.a === s) m.a = m.across && m.a.rect[3] > v ? b : a;
      if (m.b === s) m.b = m.across && m.b.rect[1] < v ? a : b;
    }
  }

  /** Tear one strip into shares at `at` (paper units, both ends included). */
  tearDown(s: Sheet, at: readonly number[], secs: number): Sheet[] {
    if (at.length <= 2) {
      s.share = 0;
      return [s];
    }
    const out: Sheet[] = [];
    for (let k = 0; k + 1 < at.length; k++) {
      const c = this.cut(
        s,
        [at[k] ?? 0, s.rect[1], at[k + 1] ?? 0, s.rect[3]],
        s.b0,
        s.b1,
        undefined,
        s.nv,
      );
      c.share = k;
      out.push(c);
    }
    const g = this.grab;
    if (g?.sheet === s) {
      const to = out.find((c) => g.u >= c.rect[0] && g.u <= c.rect[2]);
      if (to) g.sheet = to;
    }
    this.drop(s);
    out.forEach((c, k) => {
      const next = out[k + 1];
      if (next) this.sew(c, next, false, secs, k % 2 ? -1 : 1, k * 0.018);
    });
    return out;
  }

  at(s: Sheet, u: number, v: number, out: number[]): void {
    const [u0, v0, u1, v1] = s.rect;
    surface(
      s.p,
      s.nu,
      s.nv,
      ((u - u0) / (u1 - u0)) * (s.nu - 1),
      ((v - v0) / (v1 - v0)) * (s.nv - 1),
      out,
      0,
    );
  }

  /* ---- one frame ---- */

  step(dt: number): void {
    const h = dt / SUB;
    for (let i = 0; i < SUB; i++) this.sub(h);
    this.hand.vx *= Math.exp(-dt * 9);
    this.hand.vy *= Math.exp(-dt * 9);
    let sum = 0;
    let count = 0;
    for (const s of this.sheets) {
      s.age += dt;
      let z = 0;
      for (let i = 0; i < s.p.length; i += 3) {
        z += s.p[i + 2] ?? 0;
        sum +=
          Math.abs((s.p[i] ?? 0) - (s.q[i] ?? 0)) +
          Math.abs((s.p[i + 1] ?? 0) - (s.q[i + 1] ?? 0)) +
          Math.abs((s.p[i + 2] ?? 0) - (s.q[i + 2] ?? 0));
        count++;
      }
      s.meanZ = z / (s.nu * s.nv);
      const g = s.goal;
      if (g) {
        g.t += dt;
        if (!g.landed && g.t > 0.12) {
          const m = ((s.nv >> 1) * s.nu + (s.nu >> 1)) * 3;
          const d = Math.hypot((s.p[m] ?? 0) - g.x, (s.p[m + 1] ?? 0) - g.y);
          if (d < 14 * this.scale + (s.rect[2] - s.rect[0]) * 0.04) {
            g.landed = true;
            this.onLand(s);
          }
        }
      }
    }
    this.rustle = count ? sum / count / h : 0;
  }

  private sub(h: number): void {
    this.time += h;
    for (const s of this.sheets) this.move(s, h);
    this.stitch(h);
    const g = this.grab;
    if (g) this.pull(g);
    for (const s of this.sheets) this.solve(s);
    this.stitch(0);
    for (const s of this.sheets) this.floor(s);
  }

  private normals(s: Sheet): void {
    const { nu, nv, p, n } = s;
    for (let j = 0; j < nv; j++) {
      const ja = Math.max(0, j - 1) * nu;
      const jb = Math.min(nv - 1, j + 1) * nu;
      for (let i = 0; i < nu; i++) {
        const l = (j * nu + Math.max(0, i - 1)) * 3;
        const r = (j * nu + Math.min(nu - 1, i + 1)) * 3;
        const t = (ja + i) * 3;
        const b = (jb + i) * 3;
        const ax = p[r]! - p[l]!;
        const ay = p[r + 1]! - p[l + 1]!;
        const az = p[r + 2]! - p[l + 2]!;
        const bx = p[b]! - p[t]!;
        const by = p[b + 1]! - p[t + 1]!;
        const bz = p[b + 2]! - p[t + 2]!;
        const x = ay * bz - az * by;
        const y = az * bx - ax * bz;
        const z = ax * by - ay * bx;
        const m = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
        const o = (j * nu + i) * 3;
        n[o] = x * m;
        n[o + 1] = y * m;
        n[o + 2] = z * m;
      }
    }
  }

  private move(s: Sheet, h: number): void {
    this.normals(s);
    if (s.held) this.hold(s);
    const { p, q, n, pinned, nu, nv } = s;
    const [u0, v0, u1, v1] = s.rect;
    const S = this.scale;
    const g = s.goal;
    const T = this.time;
    const hx = this.hand;
    const R2 = (120 * S) ** 2;
    let k = 0;
    let c = 0;
    let ca = 1;
    let sa = 0;
    let lift = 0;
    if (g && g.t > 0) {
      const e = Math.min(1, g.t / g.slow);
      k = 30 + 230 * e * e;
      c = 1.75 * Math.sqrt(k);
      ca = Math.cos(g.angle);
      sa = Math.sin(g.angle);
      lift = (1 - e) * (1 - e) * 150 * S;
    }
    const grav = this.gravity * s.weight * (g ? (g.t > 0 ? 0 : 0.25) : 1);
    const uc = (u0 + u1) / 2;
    const vc = (v0 + v1) / 2;
    const gust = this.gust;
    for (let j = 0; j < nv; j++) {
      const lv = (v0 + ((v1 - v0) * j) / (nv - 1) - vc) * S;
      for (let i = 0; i < nu; i++) {
        const a = j * nu + i;
        const o = a * 3;
        if (pinned[a]) continue;
        const px = p[o]!;
        const py = p[o + 1]!;
        const pz = p[o + 2]!;
        let vx = (px - q[o]!) / h;
        let vy = (py - q[o + 1]!) / h;
        let vz = (pz - q[o + 2]!) / h;
        vy += grav * h;
        if (k > 0 && g) {
          const lu = (u0 + ((u1 - u0) * i) / (nu - 1) - uc) * S;
          const far = Math.max(0, lu * g.cx + lv * g.cy - 0.25);
          const bend =
            0.5 * (s.curl * lv * lv + g.cup * lu * lu) +
            s.twist * lu * lv +
            g.up * far * far;
          vx += (k * (g.x + lu * ca - lv * sa - px) - c * vx) * h;
          vy += (k * (g.y + lu * sa + lv * ca - py) - c * vy) * h;
          vz += (k * (g.z + lift + bend - pz) - c * vz) * h;
        }
        /* The air: a slow room, the reader's hand, and the last breath. */
        let wx = 22 * Math.sin(T * 0.9 + py * 0.006);
        let wy = 0;
        let wz =
          46 * Math.sin(T * 1.25 + py * 0.011) +
          30 * Math.sin(T * 2.3 - py * 0.017 + px * 0.01);
        if (s.held) wz += this.sway * ((2 * i) / (nu - 1) - 1);
        const dx = px - hx.x;
        const dy = py - hx.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2 * 4) {
          const f = Math.exp(-d2 / R2);
          wx += hx.vx * f * 0.9;
          wy += hx.vy * f * 0.9;
          wz -= Math.sqrt(hx.vx * hx.vx + hx.vy * hx.vy) * f * 0.62;
        }
        let kn = 9;
        let kt = 0.5 + s.float;
        if (gust > 0) {
          const f = gust * S;
          /* One breath, not a storm. Every piece rides it at its own angle, and
             none of them gets to spin: see calm(). */
          const own = Math.sin(s.seed[1] * 7 + s.seed[2] * 3 + s.b0 * 2.4);
          wx += f * (1350 + 420 * own);
          wy += f * (-820 + 460 * Math.sin(own * 5 + px * 0.004));
          wz += f * (240 + 150 * Math.sin(T * 2.6 + py * 0.009 + own * 6));
          kn = 12;
          kt = 1.6;
        }
        const rx = wx - vx;
        const ry = wy - vy;
        const rz = wz - vz;
        const nx = n[o]!;
        const ny = n[o + 1]!;
        const nz = n[o + 2]!;
        const rn = (rx * nx + ry * ny + rz * nz) * kn * h;
        vx += nx * rn + rx * kt * h;
        vy += ny * rn + ry * kt * h;
        vz += nz * rn + rz * kt * h;
        q[o] = px;
        q[o + 1] = py;
        q[o + 2] = pz;
        p[o] = px + vx * h;
        p[o + 1] = py + vy * h;
        p[o + 2] = pz + vz * h;
      }
    }
    this.calm(s);
  }

  /** The friction inside the stuff. Paper swings but it does not shiver, and
      this is not only looks: a big bright sheet that shivers is a strobe. */
  private calm(s: Sheet): void {
    const { p, q, pinned, nu, nv } = s;
    const row = nu * 3;
    for (let a = nu; a < nu * (nv - 1); a++) {
      if (pinned[a]) continue;
      for (let o = a * 3; o < a * 3 + 3; o++) {
        const v = p[o]! - q[o]!;
        const by = (p[o - row]! - q[o - row]! + p[o + row]! - q[o + row]!) / 2;
        q[o] = q[o]! - (by - v) * STIFF;
      }
    }
  }

  private link(s: Sheet, a: number, b: number, rest: number, k: number): void {
    const { p, pinned } = s;
    const wa = pinned[a] ? 0 : 1;
    const wb = pinned[b] ? 0 : 1;
    if (wa + wb === 0) return;
    const A = a * 3;
    const B = b * 3;
    const x = p[B]! - p[A]!;
    const y = p[B + 1]! - p[A + 1]!;
    const z = p[B + 2]! - p[A + 2]!;
    const d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
    const f = (k * (d - rest)) / d / (wa + wb);
    if (wa) {
      p[A] = p[A]! + x * f;
      p[A + 1] = p[A + 1]! + y * f;
      p[A + 2] = p[A + 2]! + z * f;
    }
    if (wb) {
      p[B] = p[B]! - x * f;
      p[B + 1] = p[B + 1]! - y * f;
      p[B + 2] = p[B + 2]! - z * f;
    }
  }

  private bend(
    s: Sheet,
    a: number,
    m: number,
    b: number,
    off: number,
    k: number,
  ): void {
    const { p, n, pinned } = s;
    const A = a * 3;
    const M = m * 3;
    const B = b * 3;
    const x = (p[A]! + p[B]!) / 2 - p[M]! - n[M]! * off;
    const y = (p[A + 1]! + p[B + 1]!) / 2 - p[M + 1]! - n[M + 1]! * off;
    const z = (p[A + 2]! + p[B + 2]!) / 2 - p[M + 2]! - n[M + 2]! * off;
    const f = k * 0.5;
    if (!pinned[m]) {
      p[M] = p[M]! + x * f;
      p[M + 1] = p[M + 1]! + y * f;
      p[M + 2] = p[M + 2]! + z * f;
    }
    if (!pinned[a]) {
      p[A] = p[A]! - x * f * 0.5;
      p[A + 1] = p[A + 1]! - y * f * 0.5;
      p[A + 2] = p[A + 2]! - z * f * 0.5;
    }
    if (!pinned[b]) {
      p[B] = p[B]! - x * f * 0.5;
      p[B + 1] = p[B + 1]! - y * f * 0.5;
      p[B + 2] = p[B + 2]! - z * f * 0.5;
    }
  }

  private solve(s: Sheet): void {
    const { nu, nv } = s;
    const S = this.scale;
    const du = ((s.rect[2] - s.rect[0]) / (nu - 1)) * S;
    const dv = ((s.rect[3] - s.rect[1]) / (nv - 1)) * S;
    const dd = Math.hypot(du, dv);
    const kv = Math.min(0.6, 0.34 * (15 / dv));
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * nu + i;
        if (j + 1 < nv) this.link(s, a, a + nu, dv, 1);
        if (i + 1 < nu) this.link(s, a, a + 1, du, 1);
        if (i + 1 < nu && j + 1 < nv) {
          this.link(s, a, a + nu + 1, dd, 0.7);
          this.link(s, a + 1, a + nu, dd, 0.7);
        }
      }
    const half = 0.5 * dv * dv;
    const { end, curl, skew } = this.roll;
    for (let j = 1; j + 1 < nv; j++) {
      const v = s.rect[1] + ((s.rect[3] - s.rect[1]) * j) / (nv - 1);
      const w = Math.max(0, Math.min(1, (98 - (end - v)) / 42));
      const ride = s.held ? this.wave * (1 - w) : 0;
      const core = s.goal ? 0 : curl * w * w * (3 - 2 * w);
      for (let i = 0; i < nu; i++) {
        const a = j * nu + i;
        const side = i / (nu - 1) - 0.5;
        const off =
          half *
          ((s.held ? s.curl * (0.8 + 0.5 * skew * side) : s.curl) +
            ride * Math.sin(v * 0.0152 - this.time * 1.25 + side * 1.5) +
            core * (1 + skew * side));
        this.bend(s, a - nu, a, a + nu, off, kv);
        /* And once more two rows out, or it folds like a tea towel. */
        if (j > 1 && j + 2 < nv)
          this.bend(s, a - 2 * nu, a, a + 2 * nu, 4 * off, kv * 0.7);
      }
    }
    for (let j = 0; j < nv; j++)
      for (let i = 1; i + 1 < nu; i++) {
        const a = j * nu + i;
        this.bend(s, a - 1, a, a + 1, 0, 0.42);
      }
    /* Paper does not stretch: nothing may hang further from the slot than
       there is paper between them. */
    const at = this.slot;
    if (at && s.held)
      for (let j = 0; j < nv; j++) {
        const far =
          (s.rect[1] + ((s.rect[3] - s.rect[1]) * j) / (nv - 1) - at.v) * S;
        if (far <= 0) continue;
        for (let i = 0; i < nu; i++) {
          const o = (j * nu + i) * 3;
          if (s.pinned[j * nu + i]) continue;
          const wide = ((s.rect[2] - s.rect[0]) / 2) * S;
          const f0 = ((2 * i) / (nu - 1) - 1) * wide;
          const ax = at.x + wide + f0 * at.cos;
          const az = at.z + f0 * at.sin;
          const x = s.p[o]! - ax;
          const y = s.p[o + 1]! - at.y;
          const z = s.p[o + 2]! - az;
          const d = Math.sqrt(x * x + y * y + z * z);
          if (d <= far) continue;
          const f = far / d;
          s.p[o] = ax + x * f;
          s.p[o + 1] = at.y + y * f;
          s.p[o + 2] = az + z * f;
        }
      }
  }

  private floor(s: Sheet): void {
    const { p, q, pinned } = s;
    const z0 = 1.6;
    for (let a = 0, o = 2; o < p.length; a++, o += 3) {
      if (pinned[a] || p[o]! >= z0) continue;
      p[o] = z0;
      q[o - 2] = q[o - 2]! + (p[o - 2]! - q[o - 2]!) * 0.12;
      q[o - 1] = q[o - 1]! + (p[o - 1]! - q[o - 1]!) * 0.12;
    }
  }

  private stitch(h: number): void {
    for (let m = this.seams.length - 1; m >= 0; m--) {
      const s = this.seams[m]!;
      if (h > 0) {
        if (s.wait > 0) s.wait -= h;
        else {
          const step =
            s.speed * h * (0.6 + 0.8 * Math.abs(Math.sin(this.time * 61 + m)));
          s.front += s.dir * step;
          this.onTear(step);
        }
      }
      const ea = s.across ? 3 : 2;
      const eb = s.across ? 1 : 0;
      s.a.front[ea] = s.b.front[eb] = s.front;
      const n = s.across ? s.a.nu : s.a.nv;
      const lo = s.across ? s.a.rect[0] : s.a.rect[1];
      const hi = s.across ? s.a.rect[2] : s.a.rect[3];
      for (let i = 0; i < n; i++) {
        const at = lo + ((hi - lo) * i) / (n - 1);
        if ((at - s.front) * s.dir < 0) continue;
        const A =
          (s.across ? (s.a.nv - 1) * s.a.nu + i : i * s.a.nu + s.a.nu - 1) * 3;
        const B = (s.across ? i : i * s.b.nu) * 3;
        const fixed = s.a.pinned[A / 3];
        for (let k = 0; k < 3; k++) {
          const c = fixed ? s.a.p[A + k]! : (s.a.p[A + k]! + s.b.p[B + k]!) / 2;
          s.a.p[A + k] = c;
          s.b.p[B + k] = c;
        }
      }
      if ((s.front - s.end) * s.dir >= 0) {
        s.a.front[ea] = s.b.front[eb] = s.dir * 1e5;
        this.seams.splice(m, 1);
      }
    }
  }

  private readonly tmp = [0, 0, 0];
  private pull(g: Grab): void {
    const s = g.sheet;
    this.at(s, g.u, g.v, this.tmp);
    const dx = g.x - (this.tmp[0] ?? 0);
    const dy = g.y - (this.tmp[1] ?? 0);
    const dz = g.z - (this.tmp[2] ?? 0);
    g.pull = Math.hypot(dx, dy);
    const cap = Math.min(1, (26 * this.scale) / (g.pull || 1));
    const [u0, v0, u1, v1] = s.rect;
    for (let j = 0; j < s.nv; j++) {
      const v = v0 + ((v1 - v0) * j) / (s.nv - 1) - g.v;
      for (let i = 0; i < s.nu; i++) {
        const a = j * s.nu + i;
        if (s.pinned[a]) continue;
        const u = u0 + ((u1 - u0) * i) / (s.nu - 1) - g.u;
        const f = Math.exp(-(u * u + v * v) / 900) * 0.42 * cap;
        if (f < 0.004) continue;
        const o = a * 3;
        s.p[o] = s.p[o]! + dx * f;
        s.p[o + 1] = s.p[o + 1]! + dy * f;
        s.p[o + 2] = s.p[o + 2]! + dz * f;
      }
    }
  }

  /* ---- where a pointer lands ---- */

  hit(x: number, y: number): Hit | undefined {
    let best: Hit | undefined;
    const { cx, cy, zoom } = this.view;
    const D = DEPTH * zoom;
    for (const s of this.sheets) {
      const { nu, nv, p } = s;
      const X = (a: number): number =>
        cx + ((p[a * 3]! - cx) * D) / (DEPTH - p[a * 3 + 2]!);
      const Y = (a: number): number =>
        cy + ((p[a * 3 + 1]! - cy) * D) / (DEPTH - p[a * 3 + 2]!);
      const v0 = this.slot && s.held ? this.slot.v : -1;
      for (let j = 0; j + 1 < nv; j++) {
        if (s.rect[1] + ((s.rect[3] - s.rect[1]) * (j + 1)) / (nv - 1) < v0)
          continue;
        for (let i = 0; i + 1 < nu; i++) {
          const a = j * nu + i;
          for (let half = 0; half < 2; half++) {
            const A = half ? a + nu + 1 : a;
            const B = half ? a + nu : a + 1;
            const C = half ? a + 1 : a + nu;
            const ax = X(A);
            const ay = Y(A);
            const e1x = X(B) - ax;
            const e1y = Y(B) - ay;
            const e2x = X(C) - ax;
            const e2y = Y(C) - ay;
            const det = e1x * e2y - e1y * e2x;
            if (Math.abs(det) < 1e-4) continue;
            const f = ((x - ax) * e2y - (y - ay) * e2x) / det;
            const g = (e1x * (y - ay) - e1y * (x - ax)) / det;
            if (f < 0 || g < 0 || f + g > 1) continue;
            const z =
              p[A * 3 + 2]! * (1 - f - g) +
              p[B * 3 + 2]! * f +
              p[C * 3 + 2]! * g;
            if (best && best.z >= z) continue;
            const s1 = half ? i + 1 - f : i + f;
            const t1 = half ? j + 1 - g : j + g;
            const v = s.rect[1] + ((s.rect[3] - s.rect[1]) * t1) / (nv - 1);
            /* Still in the printer: that is the row's line, not the paper. */
            if (v < v0) continue;
            const u = s.rect[0] + ((s.rect[2] - s.rect[0]) * s1) / (nu - 1);
            best = { sheet: s, u, v, z };
          }
        }
      }
    }
    return best;
  }
}
