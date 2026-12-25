/** Everything in the air that is not a fighter: arrows, bullets, stars, bombs, fire, hooks, thrown steel. */
import {
  PIGMENTS,
  PAPER_COLOR,
  SUMI,
  VERMILION,
} from "../../shared/identity.ts";
import { hash } from "../../shared/rng.ts";
import { P, W, type Projectile, type World } from "../../shared/types.ts";
import { WEAPONS } from "../../shared/weapons.ts";
import type { InkRenderer } from "../gfx/api.ts";
import {
  arrow,
  bomb,
  chain,
  drawWeapon,
  hookHead,
  jag,
  lick,
  newHeld,
  smoke,
  star,
} from "./arms.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import {
  drawDragon,
  moveDragon,
  newDragon,
  soakDragon,
  type Dragon,
} from "./dragon.ts";
import type { Ground } from "./ground.ts";
import { lerp, sat, smooth, type Pt } from "./math.ts";
import { SHAPES } from "./pose.ts";

const TRAIL = 9;
const STICKS = new Set<number>([P.Arrow, P.Bolt, P.Rain, P.Ember, P.Shuriken]);

interface Shot {
  id: number;
  kind: number;
  seen: boolean;
  owner: number;
  /** World position, heading and spin. */
  x: number;
  y: number;
  a: number;
  spin: number;
  stuck: number;
  /** Where it was first seen, for tracers. */
  ox: number;
  oy: number;
  /** Recent positions, newest first. */
  tx: Float32Array;
  ty: Float32Array;
  n: number;
  /** Seconds since the sim dropped it, -1 while it exists. */
  gone: number;
  shiver: number;
  dragon: Dragon | null;
}

interface Strike {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
  seed: number;
  color: number;
}

export interface Shots {
  update(
    w: World,
    g: Ground,
    dt: number,
    hand: (slot: number) => Pt | null,
  ): void;
  draw(r: InkRenderer, w: World): void;
  /** True while this fighter's hook is out. */
  hooked(slot: number): boolean;
  /** A bullet ended here: run its tracer all the way. */
  struck(owner: number, x: number, y: number): void;
  bolt(x0: number, y0: number, x1: number, y1: number, color: number): void;
  clear(): void;
}

const ink: Ink = { color: SUMI, seed: 0 };
function use(
  color: number,
  seed: number,
  fray: number,
  opaque = false,
  alpha = 1,
  boil = 0.3,
): Ink {
  ink.color = color;
  ink.seed = seed;
  ink.fray = fray;
  ink.frayTail = undefined;
  ink.opaque = opaque;
  ink.alpha = alpha;
  ink.boil = boil;
  ink.layer = "mid";
  return ink;
}

export function createShots(): Shots {
  const live = new Map<number, Shot>();
  const free: Shot[] = [];
  const strikes: Strike[] = [];
  const held = newHeld();
  const hands: Pt[] = Array.from({ length: 6 }, () => ({ x: NaN, y: NaN }));
  const hookOut = new Uint8Array(6);
  const at: Pt = { x: 0, y: 0 };
  let clock = 0;

  function born(p: Projectile): Shot {
    const s = free.pop() ?? {
      id: 0,
      kind: 0,
      seen: true,
      owner: 0,
      x: 0,
      y: 0,
      a: 0,
      spin: 0,
      stuck: -1,
      ox: 0,
      oy: 0,
      tx: new Float32Array(TRAIL),
      ty: new Float32Array(TRAIL),
      n: 0,
      gone: -1,
      shiver: 0,
      dragon: null,
    };
    s.id = p.id;
    s.kind = p.kind;
    s.owner = p.owner;
    s.x = s.ox = p.x;
    s.y = s.oy = p.y;
    s.a = p.kind === P.Dragon ? p.a : Math.atan2(p.vy, p.vx);
    s.spin = hash(p.id) * 6;
    s.stuck = -1;
    s.n = 0;
    s.gone = -1;
    s.shiver = 0;
    s.dragon =
      p.kind === P.Dragon
        ? newDragon(p.id, p.x, p.y, p.a, pigment(p.owner))
        : null;
    live.set(p.id, s);
    return s;
  }

  const pigment = (slot: number) =>
    slot >= 0 ? PIGMENTS[slot % PIGMENTS.length]!.hex : VERMILION;

  function follow(s: Shot, p: Projectile, g: Ground, dt: number): void {
    s.owner = p.owner;
    if (p.kind === P.Hook && p.a === 2) {
      g.toWorld(p.stuck, p.x, p.y, at);
      s.x = at.x;
      s.y = at.y;
      return;
    }
    if (p.a === 1 && STICKS.has(p.kind)) {
      // Buried: position and heading are both kept in the stroke's own space.
      g.toWorld(p.stuck, p.x, p.y, at);
      if (s.stuck < 0) s.shiver = 1;
      s.stuck = Math.max(0, p.stuck);
      s.x = at.x;
      s.y = at.y;
      s.shiver *= Math.exp(-7 * dt);
      s.a = Math.atan2(p.vy, p.vx) + g.rot(p.stuck);
      s.n = Math.max(0, s.n - 1);
      return;
    }
    s.stuck = -1;
    const v = Math.hypot(p.vx, p.vy);
    if (v > 30) s.a = Math.atan2(p.vy, p.vx);
    if (p.kind === P.Shuriken) s.spin += dt * 34 * Math.sign(p.vx || 1);
    else if (p.kind === P.Bomb) s.spin += (p.vx / 14) * dt;
    else if (p.kind === P.Thrown) s.spin += dt * 21 * Math.sign(p.vx || 1);
    if (s.n === 0 || Math.hypot(p.x - s.tx[0]!, p.y - s.ty[0]!) > 5) {
      for (let i = TRAIL - 1; i > 0; i--) {
        s.tx[i] = s.tx[i - 1]!;
        s.ty[i] = s.ty[i - 1]!;
      }
      s.tx[0] = p.x;
      s.ty[0] = p.y;
      s.n = Math.min(TRAIL, s.n + 1);
    }
    s.x = p.x;
    s.y = p.y;
    if (s.dragon) moveDragon(s.dragon, p.x, p.y, s.a, dt);
  }

  /** The path behind it, thinning and drying. */
  function trail(
    r: InkRenderer,
    s: Shot,
    w: number,
    load: number,
    color: number,
    alpha: number,
    seed: number,
  ): void {
    if (s.n < 2) return;
    dip();
    for (let i = s.n - 1; i >= 0; i--) {
      const u = 1 - i / (s.n - 1 || 1);
      to(s.tx[i]!, s.ty[i]!, Math.max(0.3, w * u), load * (0.25 + 0.75 * u));
    }
    lay(r, use(color, seed, 0.9, false, alpha), 3);
  }
  /** Straight streak behind a fast thing. */
  function streak(
    r: InkRenderer,
    x: number,
    y: number,
    a: number,
    len: number,
    w: number,
    load: number,
    color: number,
    seed: number,
    alpha = 1,
  ): void {
    const c = Math.cos(a);
    const n = Math.sin(a);
    dip();
    to(x - c * len, y - n * len, w * 0.2, load * 0.2);
    to(x - c * len * 0.5, y - n * len * 0.5, w * 0.7, load * 0.5);
    to(x - c * len * 0.12, y - n * len * 0.12, w, load);
    to(x, y, w * 0.4, load);
    lay(r, use(color, seed, 0.9, false, alpha), 5);
  }

  function drawShot(r: InkRenderer, s: Shot, p: Projectile): void {
    const q = 2000 + (s.id % 400) * 7;
    const flown = Math.hypot(s.x - s.ox, s.y - s.oy);
    const v = Math.hypot(p.vx, p.vy);
    switch (s.kind) {
      case P.Arrow:
      case P.Rain: {
        const rain = s.kind === P.Rain;
        const len = rain ? 62 : 58;
        if (s.stuck < 0)
          streak(
            r,
            s.x - Math.cos(s.a) * len * 0.7,
            s.y - Math.sin(s.a) * len * 0.7,
            s.a,
            Math.min(rain ? 90 : 170, flown),
            3.4,
            0.5,
            rain ? SUMI : pigment(p.owner),
            q + 5,
            0.8,
          );
        const a = s.a + Math.sin(clock * 90) * 0.13 * s.shiver;
        // The head is buried when stuck.
        const deep = s.stuck >= 0 ? 7 : 0;
        const old = smooth(0, 50, p.life);
        arrow(
          r,
          s.x + Math.cos(s.a) * deep,
          s.y + Math.sin(s.a) * deep,
          a,
          len,
          lerp(0.15, 1, old),
          q,
          "mid",
          old,
        );
        return;
      }
      case P.Bolt: {
        if (s.stuck < 0)
          streak(
            r,
            s.x,
            s.y,
            s.a,
            Math.min(110, flown),
            2.6,
            0.55,
            SUMI,
            q + 5,
            0.7,
          );
        const c = Math.cos(s.a + Math.sin(clock * 90) * 0.15 * s.shiver);
        const n = Math.sin(s.a + Math.sin(clock * 90) * 0.15 * s.shiver);
        const old = smooth(0, 40, p.life);
        dip();
        to(s.x - c * 26, s.y - n * 26, 2.4, 0.7 * old);
        to(s.x - c * 18, s.y - n * 18, 1.3, 1);
        to(s.x - c * 4, s.y - n * 4, 1.6, 1);
        to(s.x + c * 5, s.y + n * 5, 0.3, 1);
        lay(r, use(SUMI, q, 0.3, false, old, 0.15), 4);
        return;
      }
      case P.Bullet:
        tracer(r, s, 1, q);
        dip();
        to(s.x - Math.cos(s.a) * 7, s.y - Math.sin(s.a) * 7, 4, 1);
        to(s.x, s.y, 4.6, 1);
        lay(r, use(SUMI, q + 1, 0), 3);
        return;
      case P.Shuriken: {
        trail(r, s, 3.6, 0.5, pigment(p.owner), 0.85, q + 5);
        star(r, s.x, s.y, 12.5, s.stuck >= 0 ? s.a : s.spin, 1, q);
        return;
      }
      case P.Bomb: {
        trail(r, s, 5.5, 0.4, SUMI, 0.6, q + 5);
        const f = sat(p.a / 85);
        // Swells and shudders as the fuse runs out.
        const hot = smooth(30, 0, p.a);
        const R =
          12.5 * (1 + hot * 0.16 * Math.abs(Math.sin(clock * (18 + hot * 40))));
        bomb(
          r,
          s.x + hot * Math.sin(clock * 97) * 1.4,
          s.y,
          R,
          clock,
          f,
          q,
          s.spin - 1.1,
        );
        return;
      }
      case P.Thrown: {
        const id = p.a;
        const pierce = id === W.Yari;
        trail(r, s, pierce ? 7 : 9, 0.36, SUMI, 0.7, q + 5);
        const ang = pierce ? s.a : s.spin;
        const sh = SHAPES[id] ?? SHAPES[0]!;
        const mid = (sh.tip - sh.butt) * 0.45;
        held.x = s.x - Math.cos(ang) * (pierce ? sh.tip * 0.82 : mid);
        held.y = s.y - Math.sin(ang) * (pierce ? sh.tip * 0.82 : mid);
        held.ang = ang;
        held.side = p.vx >= 0 ? 1 : -1;
        held.ink = sat(p.b / (WEAPONS[id]?.ammo || 1));
        held.count = p.b;
        held.accent = pigment(p.owner);
        held.seed = p.owner + 20;
        held.t = clock;
        held.charge = 0;
        held.open = 0.25;
        held.nx = NaN;
        held.arrow = false;
        held.spin = 0;
        held.busy = false;
        held.layer = "mid";
        drawWeapon(r, id, held);
        return;
      }
      case P.Ember: {
        trail(r, s, 3.5, 0.5, SUMI, 0.5, q + 5);
        const up = -Math.PI / 2 + Math.max(-0.9, Math.min(0.9, -p.vx * 0.003));
        lick(
          r,
          s.x,
          s.y + 4,
          v > 60 ? s.a + Math.PI : up,
          20,
          5.2,
          4 * Math.sin(clock * 11 + s.id),
          0.95,
          q,
          "mid",
        );
        return;
      }
      case P.Dragon:
        if (s.dragon) drawDragon(r, s.dragon);
        return;
    }
  }

  function tracer(r: InkRenderer, s: Shot, k: number, q: number): void {
    const len = Math.min(900, Math.hypot(s.x - s.ox, s.y - s.oy));
    if (len < 8) return;
    const c = Math.cos(s.a);
    const n = Math.sin(s.a);
    const W0 = 10 * k;
    dip();
    to(s.x - c * len, s.y - n * len, W0 * 1.2, 0.75 * k);
    to(s.x - c * len * 0.7, s.y - n * len * 0.7, W0 * 0.75, 0.34 * k);
    to(s.x - c * len * 0.35, s.y - n * len * 0.35, W0 * 0.7, 0.45 * k);
    to(s.x, s.y, W0 * 0.45, 0.85 * k);
    lay(r, use(SUMI, q + 2, 0.7, false, Math.min(1, k * 1.4)), 8);
  }

  /** One owner's fire is one stroke of deadly ink, thickening as it leaves the torch. */
  function flames(r: InkRenderer, w: World): void {
    for (let o = -1; o < 6; o++) {
      let n = 0;
      let px = 0;
      let py = 0;
      const q = 1500 + o * 40;
      dip();
      for (let i = w.projectiles.length - 1; i >= 0; i--) {
        const p = w.projectiles[i]!;
        if (p.kind !== P.Flame || p.owner !== o) continue;
        const k = sat(p.age / (p.age + p.life || 1));
        if (n === 0) {
          const h = hands[o];
          if (h && !Number.isNaN(h.x) && Math.hypot(h.x - p.x, h.y - p.y) < 90)
            to(h.x, h.y, 2.5, 1);
        } else if (Math.hypot(p.x - px, p.y - py) > 110) {
          lay(r, use(VERMILION, q + 1, 0.4, true, 0.95, 0.7), 4);
          dip();
        }
        to(
          p.x,
          p.y,
          lerp(4, 15, Math.sqrt(k)) * (1 - 0.35 * smooth(0.75, 1, k)),
          lerp(0.9, 0.2, k * k),
        );
        px = p.x;
        py = p.y;
        n++;
      }
      if (n === 0) continue;
      const f = use(VERMILION, q, 0.3, true, 0.95, 0.8);
      f.frayTail = 1;
      lay(r, f, 4);
      for (let i = 0; i < w.projectiles.length; i++) {
        const p = w.projectiles[i]!;
        if (p.kind !== P.Flame || p.owner !== o) continue;
        const k = sat(p.age / (p.age + p.life || 1));
        const a =
          Math.atan2(p.vy, p.vx) + (hash(p.id, 2) - 0.5) * 1.5 - 0.35 * k;
        const step = Math.floor(clock * 16);
        lick(
          r,
          p.x,
          p.y,
          a,
          lerp(16, 34, k) * (0.7 + 0.5 * hash(p.id, step)),
          lerp(3.5, 7, k),
          (hash(p.id, 5) - 0.5) * 16,
          lerp(0.9, 0.35, k),
          q + 5 + (p.id % 30),
          "mid",
          1 - smooth(0.8, 1, k) * 0.7,
        );
        if (k > 0.72 && p.id % 2 === 0)
          smoke(
            r,
            p.x,
            p.y - 8,
            34,
            clock + p.id,
            q + (p.id % 30),
            0.3 * (1 - k) * 4,
            "mid",
          );
      }
    }
  }

  function drawStrike(r: InkRenderer, s: Strike): void {
    const LIFE = 0.3;
    const f = s.age / LIFE;
    if (f >= 1) return;
    const redo = Math.floor(s.age * 20);
    const dx = s.x1 - s.x0;
    const dy = s.y1 - s.y0;
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d;
    const ny = dx / d;
    const N = Math.max(5, Math.min(22, Math.round(d / 42)));
    const jagAt = (i: number) =>
      i <= 0 || i >= N
        ? 0
        : (i % 2 ? 1 : -1) *
            (0.35 + 0.65 * hash(i + redo * 31, s.seed)) *
            Math.min(46, d * 0.1) +
          (hash(i >> 2, s.seed + redo) - 0.5) * 40;
    const spot = (i: number) =>
      i <= 0
        ? 0
        : i >= N
          ? 1
          : (i + (hash(i, s.seed + 11 + redo) - 0.5) * 0.7) / N;
    const W0 = 14 * Math.pow(1 - f, 1.2);
    const bx = (i: number) => s.x0 + dx * spot(i) + nx * jagAt(i);
    const by = (i: number) => s.y0 + dy * spot(i) + ny * jagAt(i);
    // One slash of the brush per leg, heavy where it lands and thin where it leaves: corners stay corners.
    const leg = (i: number, w: number, load: number) => {
      const ax = bx(i);
      const ay = by(i);
      const ex = bx(i + 1);
      const ey = by(i + 1);
      const l = Math.hypot(ex - ax, ey - ay) || 1;
      const ux = (ex - ax) / l;
      const uy = (ey - ay) / l;
      const wi = w * (0.6 + 0.6 * hash(i, s.seed + 5)) * lerp(1.1, 0.75, i / N);
      dip();
      to(ax - ux * w * 0.5, ay - uy * w * 0.5, wi * 0.5, load);
      to(ax + ux * l * 0.16, ay + uy * l * 0.16, wi, load);
      to(ax + ux * l * 0.6, ay + uy * l * 0.6, wi * 0.62, load);
      to(ex + ux * w * 0.4, ey + uy * w * 0.4, wi * 0.3, load);
    };
    for (let i = 1; i < N; i += 3) {
      const u = spot(i);
      const x = s.x0 + dx * u + nx * jagAt(i);
      const y = s.y0 + dy * u + ny * jagAt(i);
      const l = 45 + hash(i, s.seed + 3) * 100;
      const a =
        Math.atan2(dy, dx) +
        (hash(i, s.seed + redo) < 0.5 ? -1 : 1) * (0.5 + 0.5 * hash(i, 9));
      jag(
        r,
        x,
        y,
        x + Math.cos(a) * l,
        y + Math.sin(a) * l,
        W0 * 0.5,
        4,
        1800 + i,
        "front",
        1 - f * 0.6,
      );
    }
    for (let i = 0; i < N; i++) {
      leg(i, W0, lerp(1, 0.45, f));
      const o = use(SUMI, 1780 + i, 0.35, false, 1 - f * f, 0.4);
      o.layer = "front";
      lay(r, o, 2);
    }
    // Heart of the bolt: bare paper, then the caster's colour as it cools.
    if (f < 0.75) {
      for (let i = 0; i < N; i++) {
        leg(i, W0 * 0.36, 1);
        const o = use(
          f < 0.35 ? PAPER_COLOR : s.color,
          1840 + i,
          0.1,
          true,
          1,
          0.3,
        );
        o.layer = "front";
        lay(r, o, 2);
      }
    }
  }

  return {
    update(w, g, dt, hand) {
      clock += dt;
      hookOut.fill(0);
      for (let i = 0; i < 6; i++) {
        const h = hand(i);
        hands[i]!.x = h ? h.x : NaN;
        hands[i]!.y = h ? h.y : NaN;
      }
      for (const s of live.values()) s.seen = false;
      for (const p of w.projectiles) {
        if (p.kind === P.Flame) continue;
        const s = live.get(p.id) ?? born(p);
        s.seen = true;
        if (s.gone >= 0) s.gone = -1;
        follow(s, p, g, dt);
        if (p.kind === P.Hook && p.owner >= 0) hookOut[p.owner] = 1;
      }
      for (const s of live.values()) {
        if (s.seen) continue;
        s.gone = s.gone < 0 ? 0 : s.gone + dt;
        const keep = s.kind === P.Bullet ? 0.3 : s.kind === P.Dragon ? 0.7 : 0;
        if (s.dragon) {
          // It keeps flowing out of its own head while it dissolves.
          s.dragon.gone = s.gone;
          s.dragon.t += dt;
        }
        if (s.gone >= keep) {
          live.delete(s.id);
          s.dragon = null;
          if (free.length < 64) free.push(s);
        }
      }
      for (let i = strikes.length - 1; i >= 0; i--)
        if ((strikes[i]!.age += dt) > 0.3) strikes.splice(i, 1);
    },
    draw(r, w) {
      flames(r, w);
      for (const p of w.projectiles) {
        const s = live.get(p.id);
        if (!s || p.kind === P.Dragon) continue;
        if (p.kind === P.Hook) {
          const h = hands[p.owner];
          const a =
            h && !Number.isNaN(h.x) ? Math.atan2(s.y - h.y, s.x - h.x) : s.a;
          if (h && !Number.isNaN(h.x)) {
            const taut = p.a !== 0;
            chain(
              r,
              h.x,
              h.y,
              s.x - Math.cos(a) * 5,
              s.y - Math.sin(a) * 5,
              taut ? 0 : 5,
              taut ? 1.2 : 11,
              clock,
              1,
              2900 + p.owner,
            );
          }
          hookHead(r, s.x, s.y, a, 1, 2950 + p.owner);
          continue;
        }
        drawShot(r, s, p);
      }
      for (const s of live.values()) {
        if (s.kind === P.Bullet && s.gone >= 0)
          tracer(r, s, 1 - sat(s.gone / 0.3), 2000 + (s.id % 400) * 7);
        if (s.dragon) {
          if (s.gone >= 0) soakDragon(r, s.dragon);
          drawDragon(r, s.dragon);
        }
      }
      for (const s of strikes) drawStrike(r, s);
    },
    hooked: (slot) => hookOut[slot] === 1,
    struck(owner, x, y) {
      for (const s of live.values()) {
        if (s.kind !== P.Bullet || s.owner !== owner || s.gone > 0.05) continue;
        s.x = x;
        s.y = y;
      }
    },
    bolt(x0, y0, x1, y1, color) {
      if (strikes.length > 12) strikes.shift();
      strikes.push({
        x0,
        y0,
        x1,
        y1,
        age: 0,
        seed: (x0 * 7 + y1 * 13) | 0,
        color,
      });
    },
    clear() {
      for (const s of live.values()) if (free.length < 64) free.push(s);
      live.clear();
      strikes.length = 0;
    },
  };
}
