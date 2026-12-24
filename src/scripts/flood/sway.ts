/**
 * WHICH WAY IS DOWN. The tank is in the phone: tilt it and gravity turns
 * against the screen, shake it and the water feels the shake (jass's idea, aug
 * 22). On a desk the tank is in the window instead, so dragging the window
 * around sloshes it.
 *
 * iOS hands out its sensors only from a tap, so the first tap on the water
 * asks once. Denied means the pointer toy it already was.
 */
import { onSensors } from "../water-404-sensors";

export interface Sway {
  /** Gravity as the water feels it, px/s². */
  readonly gx: number;
  readonly gy: number;
  step(dt: number): void;
  destroy(): void;
}

/** Gravity never leans further than this, so a phone held flat or upside down
 * sloshes hard and still keeps its water. */
const LEAN = 1.05;
/** px/s² of slosh per m/s² of shake. */
const SHAKE = 170;

/** `wet` says whether a tap at (x, y) landed on the water. */
export function createSway(
  g: number,
  wet: (x: number, y: number) => boolean,
): Sway {
  let lean = 0;
  let want = 0;
  let sx = 0;
  let sy = 0;
  let gx = 0;
  let gy = g;

  /* the window's place on the desktop, followed by a spring: its acceleration
     is what the water feels, and the spring hides the steps the OS reports */
  let wx = screenX;
  let wy = screenY;
  let wvx = 0;
  let wvy = 0;

  const onMotion = (e: DeviceMotionEvent): void => {
    const a = e.acceleration;
    if (!a || a.x == null || a.y == null) return;
    const turn = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const dead = (v: number): number =>
      Math.abs(v) < 1.2 ? 0 : v - Math.sign(v) * 1.2;
    const ax = dead(a.x);
    const ay = dead(a.y);
    sx = -(ax * c + ay * s) * SHAKE;
    sy = (ay * c - ax * s) * SHAKE;
  };
  const onTurn = (e: DeviceOrientationEvent): void => {
    if (e.gamma == null || e.beta == null) return;
    const b = (e.beta * Math.PI) / 180;
    const c = (e.gamma * Math.PI) / 180;
    /* gravity in the plane of the glass, device axes, y down */
    const dx = Math.sin(c) * Math.cos(b);
    const dy = Math.sin(b);
    const turn = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const rx = dx * Math.cos(turn) + dy * Math.sin(turn);
    const ry = dy * Math.cos(turn) - dx * Math.sin(turn);
    /* flat on a table there is no down in the glass: keep a floor under it */
    want = Math.max(-LEAN, Math.min(LEAN, Math.atan2(rx, Math.max(0.3, ry))));
  };

  const stopAsking = onSensors(wet, () => {
    addEventListener("devicemotion", onMotion, { passive: true });
    addEventListener("deviceorientation", onTurn, { passive: true });
  });

  return {
    get gx() {
      return gx;
    },
    get gy() {
      return gy;
    },
    step(dt) {
      if (dt <= 0) return;
      lean += (want - lean) * (1 - Math.exp(-14 * dt));
      const k = Math.exp(-7 * dt);
      sx *= k;
      sy *= k;
      const W = 16;
      const ax = W * W * (screenX - wx) - 2 * W * wvx;
      const ay = W * W * (screenY - wy) - 2 * W * wvy;
      wvx += ax * dt;
      wvy += ay * dt;
      wx += wvx * dt;
      wy += wvy * dt;
      const cap = (v: number, m: number): number =>
        Math.max(-m, Math.min(m, v));
      gx = g * Math.sin(lean) + cap(sx - ax * 0.7, g * 1.6);
      gy = g * Math.cos(lean) + cap(sy - ay * 0.7, g * 1.3);
    },
    destroy() {
      stopAsking();
      removeEventListener("devicemotion", onMotion);
      removeEventListener("deviceorientation", onTurn);
    },
  };
}
