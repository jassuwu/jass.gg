/**
 * WHICH WAY IS DOWN. The tank is in the phone: tilt it and gravity turns
 * against the screen, shake it and the water feels the shake (jass's idea, aug
 * 22). On a desk the tank is in the window instead, so dragging the window
 * around sloshes it.
 *
 * How a phone is read, and when an iPhone is asked, is in
 * `water-404-sensors.ts`. Denied means the pointer toy it already was.
 */
import { closePhone, openPhone, readPhone } from "../water-404-sensors";
import { surfaceAt, type FluidView, type Stir } from "./types";

/** The tank as it stands. */
export interface Tank {
  w: number;
  h: number;
  view: FluidView;
  /** Where a hard shake reaches into the water. */
  stirs: Stir[];
}

export interface Sway {
  /** Gravity as the water feels it, px/s². */
  readonly gx: number;
  readonly gy: number;
  step(dt: number, tank: Tank): void;
  destroy(): void;
}

/** px/s² of slosh per m/s² of shake. */
const SHAKE = 170;
/* A hand shakes four times a second, and a tank this size is too slow to
   follow. So a hard one also throws the water, once: all of it sideways, and
   the top of it up, in lumps, because the floor doesn't let go of the rest. */
/** How long that takes, s. */
const THROW = 0.1;
/** How fast it leaves, px/s: to the side, and up. */
const ASIDE = 800;
const UP = 1400;
/** How much of a throw to the side goes up the wall. */
const CROWN = 0.35;
const LUMPS = 3;

const cap = (v: number, m: number): number => Math.max(-m, Math.min(m, v));

export function createSway(g: number): Sway {
  const phone = readPhone();
  let gx = 0;
  let gy = g;

  let thrown = 0;
  let side = 0;
  let up = 0;
  let lumps: number[] = [];

  /* the window's place on the desktop, followed by a spring: its acceleration
     is what the water feels, and the spring hides the steps the OS reports */
  let wx = screenX;
  let wy = screenY;
  let wvx = 0;
  let wvy = 0;

  openPhone();

  return {
    get gx() {
      return gx;
    },
    get gy() {
      return gy;
    },
    step(dt, { w, h, view, stirs }) {
      if (dt <= 0) return;
      phone.step(dt);
      if (phone.jolt) {
        /* one towards the reader and back goes nowhere on the glass */
        const size = Math.hypot(phone.ax, phone.ay, 4);
        thrown = THROW;
        /* A phone on its side is a wide tank, and a wide tank sloshes by itself.
           Thrown as hard as an upright one it flashed three times a second. */
        side = (phone.ax / size) * phone.jolt * Math.min(1, h / w);
        up = Math.max(0, -phone.ay / size) * phone.jolt;
        lumps = Array.from(
          { length: LUMPS },
          (_, i) => ((i + 0.2 + Math.random() * 0.6) / LUMPS) * w,
        );
      }
      const throwing = thrown > 0;
      thrown -= dt;
      const r = 0.17 * w;
      for (const x of throwing ? lumps : []) {
        const y = surfaceAt(view, x, h);
        if (h - y < 40) continue;
        stirs.push({
          x0: x,
          y0: y + r * 0.3,
          x1: x,
          y1: y + r * 0.3,
          r,
          vx: side * ASIDE,
          vy: -up * UP - Math.abs(side) * ASIDE * CROWN,
          /* a slap as light as this moves nothing; it tells the engine that
             the light on the water has to calm down */
          push: 1,
        });
      }

      const W = 16;
      const ax = W * W * (screenX - wx) - 2 * W * wvx;
      const ay = W * W * (screenY - wy) - 2 * W * wvy;
      wvx += ax * dt;
      wvy += ay * dt;
      wx += wvx * dt;
      wy += wvy * dt;
      gx =
        g * Math.sin(phone.lean) +
        cap(phone.ax * SHAKE - ax * 0.7, g * 1.6) +
        (throwing ? (side * ASIDE) / THROW : 0);
      gy = g * Math.cos(phone.lean) + cap(phone.ay * SHAKE - ay * 0.7, g * 1.3);
    },
    destroy: closePhone,
  };
}
