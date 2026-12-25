/**
 * WHICH WAY IS DOWN. The tank is in the phone: tilt it and gravity turns
 * against the screen, all the way round, shake it and the water is thrown.
 * On a desk the tank is in the window instead, so dragging the window around
 * does the same.
 *
 * How a phone is read, and when an iPhone is asked, is in
 * `water-404-sensors.ts`. Denied, the pointer still plays with it.
 */
import {
  closePhone,
  createThrow,
  openPhone,
  readPhone,
  type V,
} from "../water-404-sensors";

/** The tank as it stands. */
export interface Tank {
  w: number;
  h: number;
  /** Which way up the page was when it was filled, degrees. */
  angle: number;
  /** Share of it that is water. */
  full: number;
  /** The plug is out. */
  open: boolean;
}

export interface Sway {
  /** Gravity as the water feels it, px/s²: y down, z to the reader. */
  readonly g: Readonly<V>;
  /** What a throw gives the water this frame, px/s, same axes. */
  readonly kick: Readonly<V>;
  /** The water may let go of what it lies on. */
  readonly loose: boolean;
  /** 0, or in the one frame a hard shake lands, how hard, up to 1. */
  readonly jolt: number;
  /** How hard it is being shaken right now, m/s². */
  readonly rough: number;
  step(dt: number, tank: Tank): void;
  destroy(): void;
}

/** 1 px is 1 mm and gravity 2000, so one m/s² of the real world is this. */
const SCALE = 204;
/** px/s² of slosh per m/s² of shake, and how late that comes, s: only the slow
 * part of a shake reaches the water, or it would flash four times a second. */
const SHAKE = 170;
const LATE = 0.12;
/* A hand shakes four times a second, and a tank this size is too slow to
   follow. So a hard one also throws the water, once, and while that is in the
   air the shake doesn't pull it back down. */
/** px/s that throw is worth per m/s of the hand, and what it is worth at most. */
const THROW = SCALE * 2.2;
const MOST = 800;
/** One right after another only carries on what is already flying about: it
 * gets a share, 0.7 of it a second later and all of it after 1.6. At full
 * strength each time the tank has no time to come down in between. */
const again = (since: number): number => Math.min(1, 0.2 + since * 0.5);
/** To the side it has a wall to climb, so it takes more of a push, and in a tank
 * that is wider than it is high it sloshes by itself. */
const ASIDE = 1.3;
const WIDE = 0.55;
/** Shaken this hard, m/s², on and on, it is less and less of a slosh. */
const WEAR = 40;
/** How much of a throw to the side goes up the wall. */
const CROWN = 0.5;
/** How long it flies, and how long it may let go of the floor, s. */
const FLIGHT = 0.45;
const LOOSE = 0.9;
/** Turned further than this in half a second, it may let go too, radians. */
const OVER = 0.87;
/** A window dragged about this hard throws the water, m/s². */
const YANK = 45;
/** With the plug out the ground is never further from the floor than this,
 * radians: water has to come to the hole. */
const RUNS = 1.13;

const cap = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
const dot = (a: Readonly<V>, b: Readonly<V>): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ease = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createSway(gravity: number): Sway {
  const phone = readPhone();
  const yanked = createThrow(YANK);
  const g: V = [0, gravity, 0];
  const kick: V = [0, 0, 0];

  /** The ground in the glass, as an angle from the bottom of the screen. Flat
   * on a table there is none, and it stays where it was. */
  let turn = 0;
  let side = 1;
  let open = 0;
  /** Where the ground was a moment ago. */
  let was: V = [0, 1, 0];
  /** px/s this throw has still to give. */
  let left = 0;
  let since = 9;
  /** How long it has been shaken about as hard as it gets, 0 to 1. */
  let worn = 0;
  let slow: V = [0, 0, 0];

  /* the window's place on the desktop, followed by a spring: its acceleration
     is what the water feels, and the spring hides the steps the OS reports */
  let wx = screenX;
  let wy = screenY;
  let wvx = 0;
  let wvy = 0;

  /** The ground as the tank has it, length 1. */
  const ground = (dt: number, tank: Tank): V => {
    const [x, y, z] = phone.down;
    if (Math.hypot(x, y) > 0.1) turn = Math.atan2(x, y);
    /* Everybody reads with the phone leaning back, and that has to look like a
       tank that stands up. Only nearly flat does it become a pool. */
    let into = z * (0.45 + 0.55 * ease(0.8, 0.97, Math.abs(z)));
    /* held over the face, water would lie on the glass and hide the page */
    into = Math.min(0.35, into);
    /* and the first of the tears have to run down it, not lie about on it */
    into = Math.max(-0.5 - 0.5 * ease(0.15, 0.3, tank.full), into);

    open = tank.open ? Math.min(1, open + dt * 2) : 0;
    let a = turn;
    if (open) {
      /* upside down both ways are as near, so it stays with the one it took */
      if (Math.abs(a) < 2.6) side = a < 0 ? -1 : 1;
      else a = side * Math.abs(a);
      a = cap(a, RUNS + (Math.PI - RUNS) * (1 - open));
      into = cap(into, 1 - 0.5 * open);
    }
    const flat = Math.sqrt(1 - into * into);
    return [Math.sin(a) * flat, Math.cos(a) * flat, into];
  };

  openPhone();

  const sway = {
    g,
    kick,
    loose: false,
    jolt: 0,
    rough: 0,
    step(dt: number, tank: Tank): void {
      if (dt <= 0) return;
      phone.step(dt, tank.angle);
      const down = ground(dt, tank);

      const W = 16;
      const ax = W * W * (screenX - wx) - 2 * W * wvx;
      const ay = W * W * (screenY - wy) - 2 * W * wvy;
      wvx += ax * dt;
      wvy += ay * dt;
      wx += wvx * dt;
      wy += wvy * dt;
      const desk: V = [-ax / SCALE, -ay / SCALE, 0];

      const yank = yanked(desk, down, dt);
      sway.jolt = Math.max(phone.jolt, yank.jolt);
      if (sway.jolt) {
        left = MOST * again(since);
        since = 0;
      }
      since += dt;
      const push = phone.push.map((v, i) => v + desk[i]) as V;
      sway.rough = Math.hypot(...push);

      const across = Math.abs(down[0]) * tank.h + Math.abs(down[1]) * tank.w;
      const high = Math.abs(down[0]) * tank.w + Math.abs(down[1]) * tank.h;
      const wide = across > high;

      kick.fill(0);
      const hand = phone.thrown.map((v, i) => v + yank.push[i]) as V;
      if (hand.some((v) => v !== 0)) {
        const onto = Math.max(0, dot(hand, down));
        const by = hand.map((v, i) => (v - onto * down[i]) * THROW * dt) as V;
        const size = Math.hypot(...by);
        const rise = -dot(by, down);
        /* the further to the side it goes, the more of it goes up the wall */
        const aside = 1 - Math.max(0, rise) / (size || 1);
        const crown = CROWN * size * aside * (1 - worn);
        for (let i = 0; i < 3; i++) kick[i] = by[i] - down[i] * crown;
        const all = Math.hypot(...kick);
        const k = Math.min(1, left / (all || 1));
        left -= all * k;
        for (let i = 0; i < 3; i++)
          kick[i] *= k * (1 - aside * (1 - (wide ? WIDE : ASIDE)));
      }

      const same = dot(was, down);
      sway.loose = since < LOOSE || same < Math.cos(OVER);
      const k = 1 - Math.exp(-dt * 2);
      was = was.map((v, i) => v + (down[i] - v) * k) as V;

      const soon = 1 - Math.exp(-dt / LATE);
      slow = slow.map((v, i) => v + (push[i] - v) * soon) as V;
      worn += (Math.min(1, sway.rough / WEAR) - worn) * Math.min(1, dt * 2);
      const air =
        (since < FLIGHT ? 0.25 : 1) * (wide ? WIDE : 1) * (1 - 0.85 * worn);
      const most = [1.6, 1.3, 1];
      for (let i = 0; i < 3; i++)
        g[i] =
          gravity * down[i] + cap(slow[i] * SHAKE, gravity * most[i]) * air;
    },
    destroy: closePhone,
  };
  return sway;
}
