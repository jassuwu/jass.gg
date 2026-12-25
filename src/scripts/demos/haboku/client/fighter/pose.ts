/**
 * What the body wants to look like. Everything here is in "facing space": x forward, y down,
 * hands relative to the shoulder, angles 0 = forward and negative = up. The rig turns these
 * wishes into motion with springs, so poses may jump; the drawing never does.
 */
import { Act, W } from "../../shared/types.ts";
import { clamp, easeIn, easeOut, lerp, sat, smooth, track } from "./math.ts";

export interface PoseGoal {
  hipX: number;
  hipY: number;
  lean: number;
  bend: number;
  /** Torso length multiplier. */
  len: number;
  head: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Weapon angle. */
  w: number;
  /** 0..1 how much the off hand holds the weapon too. */
  grip: number;
  /** How far the front foot steps out. */
  step: number;
  /** Answer speed of body and arms, in Hz, and their damping. */
  hz: number;
  z: number;
  /** Kicking leg target relative to the hip, used when kick > 0. */
  kick: number;
  kx: number;
  ky: number;
  /** 0..1 how open the war fan is. */
  open: number;
}

export const newPose = (): PoseGoal => ({
  hipX: 0,
  hipY: 7,
  lean: 0,
  bend: 0,
  len: 1,
  head: 0,
  ax: 0,
  ay: 0,
  bx: 0,
  by: 0,
  w: 0,
  grip: 0,
  step: 0,
  hz: 10,
  z: 0.7,
  kick: 0,
  kx: 0,
  ky: 0,
  open: 0.25,
});

export interface WeaponShape {
  /** Main hand to tip, main hand to butt, main hand to where the off hand grips. */
  tip: number;
  butt: number;
  grip2: number;
  /** Answer speed of the weapon itself. Heavy things are slow. */
  hz: number;
}
const shape = (
  tip: number,
  butt: number,
  grip2: number,
  hz: number,
): WeaponShape => ({ tip, butt, grip2, hz });
export const SHAPES: readonly WeaponShape[] = [
  shape(6, 0, 0, 14), // fists
  shape(70, 14, -10, 9), // katana
  shape(84, 58, -26, 8), // yari
  shape(8, 0, 0, 12), // yumi
  shape(56, 18, 20, 9), // teppo
  shape(34, 12, 14, 12), // dokyu
  shape(12, 0, 0, 14), // shuriken
  shape(12, 0, 0, 10), // bomb
  shape(36, 6, 0, 10), // fan
  shape(40, 16, 0, 9), // flame
  shape(22, 0, 0, 6), // thunder
  shape(20, 0, 0, 12), // chain
  shape(66, 46, -24, 6), // fude
  shape(14, 14, 0, 9), // scroll
];

/** Progress through an act: 0..1 wind-up, 1..2 strike, 2..3 recovery. */
export function beat(
  act: number,
  actT: number,
  actDur: number,
  hitFrom: number,
  hitTo: number,
): number {
  if (act === Act.None || actDur <= 0) return 0;
  const u = actT;
  if (u < hitFrom) return u / Math.max(hitFrom, 0.01);
  if (u < hitTo) return 1 + (u - hitFrom) / Math.max(hitTo - hitFrom, 0.01);
  return 2 + sat((u - hitTo) / Math.max(actDur - hitTo, 0.01));
}

const handA = (o: PoseGoal, r: number, ang: number, dx = 0, dy = 0) => {
  o.ax = Math.cos(ang) * r + dx;
  o.ay = Math.sin(ang) * r + dy;
};
const handB = (o: PoseGoal, r: number, ang: number, dx = 0, dy = 0) => {
  o.bx = Math.cos(ang) * r + dx;
  o.by = Math.sin(ang) * r + dy;
};

/** Neutral fighting stance. `a` = aim in facing space. */
export function stance(o: PoseGoal, a: number, t: number): void {
  const breath = Math.sin(t * 2.6);
  o.hipX = 0;
  o.hipY = 9 + breath * 0.9 + Math.sin(a) * 2;
  o.lean = 0.17 + a * 0.12;
  o.bend = 1.6 + breath * 0.5;
  o.len = 1 - breath * 0.012;
  o.head = 0.1 + a * 0.22;
  o.grip = 0;
  o.step = 0;
  o.hz = 9;
  o.z = 0.6;
  o.kick = 0;
  o.open = 0.3;
}

/** How each weapon is carried when nothing is happening. */
export function hold(
  o: PoseGoal,
  weapon: number,
  a: number,
  t: number,
  ammo: number,
): void {
  const breath = Math.sin(t * 2.6 - 0.6);
  o.w = a;
  switch (weapon) {
    case W.Katana:
      handA(o, 17, a * 0.8 + 0.25, 2, 5 + breath * 0.8);
      o.w = a - 0.62;
      o.grip = 1;
      break;
    case W.Yari:
      handA(o, 17, a + 0.35, 2, 6 + breath * 0.7);
      o.w = a;
      o.grip = 1;
      break;
    case W.Yumi:
      handA(o, 27, a, 0, 2 + breath * 0.5);
      handB(o, 10, a + 0.5, 0, 5);
      break;
    case W.Teppo:
      handA(o, 9, a + 0.8, 1, 7 + breath * 0.5);
      o.grip = 1;
      break;
    case W.Dokyu:
      handA(o, 14, a + 0.5, 1, 5 + breath * 0.5);
      o.grip = 1;
      break;
    case W.Shuriken:
      // Fanned out in front like a hand of cards.
      handA(o, 23, a * 0.8 - 0.1, 0, 2 + breath);
      handB(o, 12, 1.9, 0, 6);
      o.w = a * 0.8 - 0.75;
      break;
    case W.Bakudan:
      // On the palm, at arm's length. Sensible.
      handA(o, 24, a * 0.6 + 0.12, 0, 2 + breath);
      handB(o, 15, 2.5, 0, 2);
      o.w = -1.45;
      break;
    case W.Kaze:
      handA(o, 20, a * 0.7 + 0.45, 0, 2 + breath);
      handB(o, 13, 2.2, 0, 4);
      o.w = a - 0.75;
      break;
    case W.Hi:
      handA(o, 23, a + 0.25, 0, 2 + breath);
      handB(o, 12, 2.0, 0, 6);
      o.w = a - 0.35;
      break;
    case W.Kaminari:
      handA(o, 27, -0.62 + a * 0.35, 0, breath * 1.5);
      handB(o, 18, a + 0.65, 0, 4);
      o.w = -1.15;
      break;
    case W.Kusari:
      handA(o, 19, -0.7 + a * 0.4, 0, 0);
      handB(o, 14, 1.0, 0, 5);
      o.w = a;
      break;
    case W.Fude:
      handA(o, 16, a * 0.6 + 0.7, 2, 4 + breath);
      o.w = a * 0.75 - 0.5;
      o.grip = 1;
      break;
    case W.Ryu:
      handA(o, 23, a * 0.5 + 0.1, 0, 3 + breath);
      handB(o, 21, a * 0.5 + 0.5, 0, 5);
      o.w = a * 0.4 - 0.5;
      break;
    default:
      handA(o, 23, a * 0.8 - 0.02, 1, 2 + breath);
      handB(o, 14, a * 0.7 + 0.35, 0, 4 - breath);
      break;
  }
  // A dry weapon droops: nobody aims an empty brush.
  if (weapon && ammo <= 0) o.w += 0.35;
}

/** Arms down, swaying: knocked silly. */
export function dazed(o: PoseGoal, t: number): void {
  const s = Math.sin(t * 5.2);
  const c = Math.cos(t * 5.2);
  o.hipX = s * 6;
  o.hipY = 12 + c * 2.5;
  o.lean = 0.12 + s * 0.3;
  o.bend = 5;
  o.head = 0.45 - s * 0.5;
  // Arms swing clear of the body, or the silhouette loses them.
  o.ax = 17 + c * 8;
  o.ay = 22 - s * 3;
  o.bx = -17 + c * 7;
  o.by = 21 + s * 4;
  o.w = 1.25;
  o.grip = 0;
  o.hz = 5;
  o.z = 0.45;
}

/** Guard: the weapon, or crossed forearms, between you and the aim. */
export function guard(
  o: PoseGoal,
  weapon: number,
  a: number,
  blockT: number,
  stamina: number,
  t: number,
): void {
  const snap = 1 - smooth(0, 9, blockT);
  const tired = 1 - smooth(0.05, 0.5, stamina);
  const shake = tired * Math.sin(t * 41) * 1.6;
  o.hipX = -3 - snap * 3;
  o.hipY = 11 - snap * 3 + tired * 5;
  o.lean = -0.08 - snap * 0.12 + tired * 0.28 + a * 0.12;
  o.bend = 2.5 + tired * 3;
  o.head = 0.24 + a * 0.2;
  o.step = 5;
  o.hz = 22;
  o.z = 0.6;
  const r = 18 + snap * 5 - tired * 5;
  if (
    weapon === W.Katana ||
    weapon === W.Yari ||
    weapon === W.Teppo ||
    weapon === W.Fude ||
    weapon === W.Hi ||
    weapon === W.Dokyu
  ) {
    handA(o, r, a + 0.55, shake, 0);
    o.w = a - 1.45;
    o.grip = 0;
    // The off hand braces the shaft further up.
    handB(o, r, a - 0.35, shake, 0);
  } else {
    handA(o, r, a - 0.35, shake, 0);
    handB(o, r - 2, a + 0.4, shake, 0);
    o.w = a - 1.2;
    o.open = 1;
  }
}

const SLASH_A = [-2.25, 1.0, 1.5, -1.75] as const;

/** Overwrite the pose with the act's choreography. k from beat(). */
export function perform(
  o: PoseGoal,
  act: number,
  k: number,
  n: number,
  a: number,
  weapon: number,
  charge: number,
  t: number,
): void {
  const wind = sat(k);
  const hit = sat(k - 1);
  const rec = sat(k - 2);
  const striking = k >= 1 && k < 2;
  const flat = Math.cos(a);
  const dive = Math.sin(a);
  o.hz = k < 1 ? 26 : striking ? 36 : 10;
  o.z = k < 2 ? 0.75 : 0.6;

  switch (act) {
    case Act.Punch: {
      const heavy = n === 2;
      const reach =
        k < 1
          ? lerp(12, -9, easeOut(wind))
          : k < 2
            ? lerp(-9, 37, easeOut(sat(hit * 1.7)))
            : lerp(37, 17, smooth(0.35, 1, rec));
      const drop = heavy ? track([0, 3, 1, 15, 1.4, -2, 3, 2], k) : 1;
      const fx = Math.cos(a) * reach;
      const fy = Math.sin(a) * reach + drop;
      const gx = track([0, 12, 1, 15, 2, -4, 3, 12], k);
      if (n === 1) {
        o.bx = fx;
        o.by = fy;
        o.ax = gx;
        o.ay = 3;
      } else {
        o.ax = fx;
        o.ay = fy;
        o.bx = gx;
        o.by = 4;
      }
      const p = heavy ? 1.7 : 1;
      o.lean =
        track([0, 0.08, 1, -0.2 * p, 1.5, 0.42 * p, 2, 0.4 * p, 3, 0.14], k) *
          (0.35 + 0.65 * flat) +
        dive * 0.18;
      o.hipX = track([0, 0, 1, -4 * p, 1.6, 8 * p, 2, 8 * p, 3, 1], k) * flat;
      o.hipY =
        track([0, 8, 1, heavy ? 16 : 10, 1.6, heavy ? 3 : 8, 3, 8], k) +
        dive * 4;
      o.bend = track([0, 2, 1, 4 * p, 1.6, -2 * p, 3, 2], k);
      o.head = 0.2 - o.lean * 0.4 + a * 0.2;
      o.step = track([0, 0, 1, 2, 1.4, 15 * p, 2.4, 13 * p, 3, 3], k) * flat;
      break;
    }
    case Act.Kick: {
      const ext =
        k < 1
          ? lerp(24, 13, wind)
          : k < 2
            ? lerp(13, 48, easeOut(sat(hit * 1.8)))
            : lerp(48, 26, smooth(0.6, 1, rec));
      o.kick = 1;
      o.kx = Math.cos(a) * ext;
      o.ky = Math.sin(a) * ext;
      o.lean =
        track([0, 0, 1, 0.3, 1.5, -0.95, 2.6, -0.92, 3, -0.3], k) * flat -
        dive * 0.15;
      o.bend = track([0, 2, 1, 7, 1.6, -4, 3, 1], k);
      o.hipX = track([0, 0, 1, -3, 1.6, 7, 3, 1], k) * flat;
      o.hipY = 2 + track([0, 0, 1, -3, 1.6, 0, 3, 0], k);
      o.head = 0.35;
      // One arm rides along the leg, the other counterweights behind the head.
      handA(o, track([0, 14, 1, 12, 1.6, 29, 2.6, 28, 3, 18], k), a + 0.55);
      handB(o, track([0, 14, 1, 12, 1.6, 31, 2.6, 30, 3, 16], k), a - 2.45);
      break;
    }
    case Act.Slash: {
      const i = n === 1 ? 2 : 0;
      const from = SLASH_A[i]!;
      const till = SLASH_A[i + 1]!;
      const s = Math.sign(till - from);
      const off =
        k < 1
          ? lerp(-0.6, from, easeOut(wind))
          : k < 2
            ? lerp(from, till, easeOut(sat(hit * 1.5)))
            : till + s * 0.14 * Math.sin(rec * 2.2) - s * easeIn(rec) * 0.9;
      const r = track([0, 19, 1, 20, 1.45, 33, 2, 30, 3, 21], k);
      handA(o, r, a + off * 0.8, 0, 2);
      o.w = a + off - s * track([0, 0, 1, 0.3, 1.4, 0.05, 2, -0.12, 3, 0], k);
      o.grip = n === 1 ? 1 - smooth(1, 1.4, k) * (1 - smooth(2.6, 3, k)) : 1;
      if (n === 1) handB(o, 20, a + 2.6);
      o.lean =
        track([0, 0.1, 1, -0.3, 1.5, 0.5, 2.2, 0.52, 3, 0.18], k) *
          (0.3 + 0.7 * flat) +
        dive * 0.2;
      if (n === 1) o.lean = o.lean * 0.6 - 0.06;
      o.hipX = track([0, 0, 1, -7, 1.5, 11, 2.3, 11, 3, 2], k) * flat;
      o.hipY =
        track([0, 8, 1, 6, 1.5, 14, 2.3, 14.5, 3, 8], k) +
        dive * 4 -
        (n === 1 ? smooth(1.2, 2, k) * 7 : 0);
      o.bend =
        track([0, 2, 1, -4, 1.5, 5, 2.2, 5, 3, 2], k) * (n === 1 ? -0.5 : 1);
      o.head = 0.14 + a * 0.2 - o.lean * 0.3;
      o.step = track([0, 0, 1, -2, 1.3, 20, 2.3, 20, 3, 5], k) * flat;
      break;
    }
    case Act.Thrust: {
      const r =
        k < 1
          ? lerp(17, -13, easeOut(wind))
          : k < 2
            ? lerp(-13, 34, easeOut(sat(hit * 1.6)))
            : lerp(34, 17, smooth(0.4, 1, rec));
      handA(o, r, a, 0, 5 * (1 - hit) + 2);
      o.w = a;
      o.grip = 1;
      o.lean =
        track([0, 0.1, 1, -0.26, 1.4, 0.62, 2.2, 0.6, 3, 0.15], k) *
          (0.3 + 0.7 * flat) +
        dive * 0.2;
      o.hipX = track([0, 0, 1, -8, 1.4, 14, 2.2, 14, 3, 2], k) * flat;
      o.hipY = track([0, 8, 1, 12, 1.4, 16, 2.2, 16, 3, 8], k) + dive * 4;
      o.bend = track([0, 2, 1, 3, 1.4, -2, 3, 2], k);
      o.head = 0.2 - o.lean * 0.45 + a * 0.2;
      o.step = track([0, 0, 1, -3, 1.3, 27, 2.3, 27, 3, 5], k) * flat;
      break;
    }
    case Act.Shoot:
      shoot(o, k, a, weapon, flat, t);
      break;
    case Act.Charge: {
      o.hz = 12;
      if (weapon === W.Kaminari) {
        const c = smooth(0, 1, charge);
        const q = charge >= 1 ? 1.6 : charge;
        handA(
          o,
          34,
          -1.22 + 0.3 * (1 - c),
          Math.sin(t * 57) * q,
          Math.cos(t * 49) * q,
        );
        handB(o, 24, a, 0, 2);
        o.w = -1.45;
        o.lean = -0.1 - 0.22 * c;
        o.bend = -3 - 3 * c;
        o.hipY = 10 + 5 * c;
        o.head = -0.25 * c + a * 0.15;
        o.step = 9;
      } else {
        const c = easeOut(charge);
        const q = charge >= 1 ? Math.sin(t * 63) * 0.9 : 0;
        handA(o, 32, a, 0, 0);
        handB(o, lerp(18, -15, c), a, q, -1 + q);
        o.w = a;
        o.lean = -0.05 - 0.12 * c * flat + dive * 0.12;
        o.bend = -1 - 2 * c;
        o.hipX = -2 * c;
        o.hipY = 9 + 4 * c;
        o.head = 0.14 + a * 0.35;
        o.step = 8 * c;
      }
      break;
    }
    case Act.Throw: {
      const off =
        k < 1
          ? lerp(-0.4, -2.7, easeOut(wind))
          : k < 2
            ? lerp(-2.7, 0.35, easeOut(hit))
            : lerp(0.35, 1.0, rec);
      handA(o, k < 1 ? 26 : lerp(35, 22, rec), a + off);
      handB(o, track([0, 14, 1, 28, 1.6, 12, 3, 13], k), k < 1.2 ? a : a + 1.9);
      o.w = a + off - 0.4;
      o.lean =
        track([0, 0.1, 1, -0.46, 1.5, 0.62, 2.2, 0.55, 3, 0.15], k) *
        (0.4 + 0.6 * flat);
      o.hipX = track([0, 0, 1, -7, 1.5, 10, 2.2, 10, 3, 1], k) * flat;
      o.hipY = track([0, 8, 1, 7, 1.5, 12, 3, 8], k);
      o.bend = track([0, 2, 1, -6, 1.5, 5, 3, 2], k);
      o.head = 0.2;
      o.step = track([0, 0, 1, 8, 1.3, 22, 2.3, 20, 3, 4], k) * flat;
      break;
    }
    case Act.Gust: {
      const off =
        k < 1
          ? lerp(0, 2.5, easeOut(wind))
          : k < 2
            ? lerp(2.5, -0.7, easeOut(hit))
            : lerp(-0.7, -0.35, rec);
      handA(
        o,
        track([0, 20, 1, 22, 1.5, 35, 2.2, 33, 3, 21], k),
        a + off,
        0,
        2,
      );
      handB(o, 24, a + track([0, 2, 1, 0.2, 1.6, 2.7, 3, 2], k));
      o.w = a + off * 0.9 - 0.1;
      o.open = k < 1 ? 0.3 + wind * 0.7 : 1 - rec * 0.6;
      o.lean =
        track([0, 0.1, 1, 0.42, 1.5, -0.34, 2.2, -0.3, 3, 0.05], k) *
        (0.4 + 0.6 * flat);
      o.hipX = track([0, 0, 1, -6, 1.5, 8, 3, 1], k) * flat;
      o.hipY = track([0, 8, 1, 17, 1.5, 6, 2.2, 6, 3, 8], k);
      o.bend = track([0, 2, 1, 7, 1.5, -5, 3, 2], k);
      o.head = 0.12;
      o.step = 14 * smooth(1, 1.4, k) * (1 - rec);
      break;
    }
    case Act.Flame: {
      const q = Math.sin(t * 47);
      handA(o, 29, a + 0.08, q * 0.8, 2);
      handB(o, 21, a + 2.5, 0, 4);
      o.w = a + q * 0.03;
      o.lean = -0.22 * flat + dive * 0.1;
      o.hipX = -3;
      o.hipY = 12;
      o.bend = -2 + q * 0.4;
      o.head = -0.05 + a * 0.2;
      o.step = 13;
      o.hz = 14;
      break;
    }
    case Act.Paint: {
      const sway = Math.sin(t * 8.5);
      handA(o, 25, a + sway * 0.16, 0, 3);
      o.w = a + 0.12 + sway * 0.1;
      o.grip = 1;
      o.lean = 0.22 * flat + sway * 0.07 + dive * 0.15;
      o.hipX = 3 + sway * 2;
      o.hipY = 11;
      o.bend = 3 + sway;
      o.head = 0.22 + a * 0.2;
      o.step = 9;
      o.hz = 11;
      break;
    }
    case Act.Hook: {
      const off =
        k < 1
          ? lerp(-0.7, -2.4, wind)
          : k < 2
            ? lerp(-2.4, 0, easeOut(sat(hit * 1.5)))
            : 0;
      handA(o, k < 1 ? 26 : track([1, 26, 1.4, 36, 3, 25], k), a + off);
      handB(o, track([0, 13, 1, 12, 2, 9, 3, 13], k), a + 1.2, 0, 5);
      o.w = a + off * 0.5;
      o.lean =
        track([0, 0.1, 1, -0.3, 1.5, 0.4, 2.1, 0.3, 2.6, -0.3, 3, -0.05], k) *
        flat;
      o.hipX = track([0, 0, 1, -5, 1.5, 7, 2.6, -7, 3, 0], k) * flat;
      o.hipY = track([0, 8, 1, 9, 1.5, 11, 2.6, 15, 3, 9], k);
      o.bend = track([0, 2, 1, -3, 1.5, 3, 2.6, -4, 3, 1], k);
      o.head = 0.15 + a * 0.2;
      o.step = 13 * smooth(1, 1.3, k);
      break;
    }
    case Act.Summon: {
      const up = k < 1 ? 0 : easeOut(hit);
      const q = k >= 1 ? Math.sin(t * 60) * (1 - rec) : 0;
      handA(
        o,
        k < 1 ? lerp(18, 8, wind) : 35,
        lerp(0.7, a * 0.6 - 0.75, up),
        q,
        2 + q,
      );
      handB(
        o,
        k < 1 ? lerp(15, 7, wind) : 33,
        lerp(0.9, a * 0.6 + 0.5, up),
        -q,
        3,
      );
      o.w = lerp(-1.3, a * 0.6 - 1.3, up);
      o.lean = track([0, 0.1, 1, 0.62, 1.5, -0.36, 2.4, -0.3, 3, 0.05], k);
      o.hipX = track([0, 0, 1, -3, 1.5, 4, 3, 0], k);
      o.hipY = track([0, 8, 1, 22, 1.5, 9, 3, 8], k);
      o.bend = track([0, 2, 1, 9, 1.5, -6, 2.4, -5, 3, 1], k);
      o.head = track([0, 0.1, 1, 0.5, 1.5, -0.3, 3, 0], k);
      o.step = 15 * smooth(1, 1.4, k);
      o.open = up;
      break;
    }
  }
}

function shoot(
  o: PoseGoal,
  k: number,
  a: number,
  weapon: number,
  flat: number,
  t: number,
): void {
  // k counts from the shot itself for guns, so the wind-up may be zero ticks long.
  const s = Math.max(0, k - 1) / 2; // 0..1 over strike and recovery
  switch (weapon) {
    case W.Teppo: {
      const kick = Math.exp(-s * 5) * (1 - Math.exp(-s * 60));
      handA(o, 9 - kick * 24, a + 0.5 - kick * 0.8, 0, 5 - kick * 6);
      o.w = a - kick * 1.5;
      o.grip = 1;
      o.lean = -0.85 * kick * flat + 0.08;
      o.hipX = -10 * kick * flat;
      o.hipY = 9 + 6 * kick;
      o.bend = -7 * kick;
      o.head = 0.1 - kick * 0.5;
      o.step = 13 * kick;
      o.hz = 24;
      o.z = 0.5;
      break;
    }
    case W.Dokyu: {
      const q = Math.sin(t * 90);
      handA(o, 14 - 7 * Math.exp(-s * 6), a + 0.4, 0, 4 + q);
      o.w = a - 0.12 * Math.exp(-s * 6);
      o.grip = 1;
      o.lean = -0.12 * flat + a * 0.1;
      o.hipY = 11;
      o.step = 9;
      o.hz = 26;
      break;
    }
    case W.Yumi: {
      const fly = Math.exp(-s * 4);
      handA(o, 32, a, 0, 1);
      handB(o, 14 + 16 * fly, a + 2.75 + 0.5 * (1 - fly));
      o.w = a + 0.3 * Math.sin(s * 5) * fly;
      o.lean = 0.12 * flat;
      o.bend = -2;
      o.hipY = 10;
      o.head = 0.12 + a * 0.3;
      o.step = 9;
      o.hz = 22;
      break;
    }
    case W.Kaminari: {
      // The bolt has already left: the arm is where it went.
      const e = Math.exp(-s * 4);
      handA(o, 34, a - 0.25 * (1 - e), 0, 1);
      handB(o, 25, a + 2.6, 0, 0);
      o.w = a;
      o.lean = (0.34 * e + 0.05) * flat;
      o.bend = -4 * e;
      o.hipX = 6 * e * flat;
      o.hipY = 13;
      o.step = 16 * e;
      o.head = 0.15 + a * 0.2;
      o.hz = 40;
      break;
    }
    case W.Bakudan: {
      const off =
        k < 1 ? lerp(-2.15, -2.9, k) : lerp(-2.9, 0.1, easeOut(sat(s * 3)));
      handA(o, 30, a + off - (k < 1 ? 0 : 0.35));
      handB(o, 18, a + (k < 1 ? 0 : 2.2));
      o.w = a + off;
      o.lean = k < 1 ? -0.35 * flat : (0.5 - s * 0.35) * flat;
      o.bend = k < 1 ? -4 : 4;
      o.hipX = k < 1 ? -4 : 6;
      o.hipY = 10;
      o.step = k < 1 ? 5 : 17 * (1 - s);
      o.hz = 24;
      break;
    }
    default: {
      // Shuriken: a flick across the body.
      const off =
        k < 1 ? lerp(-2.0, -2.6, k) : lerp(-2.6, 0.75, easeOut(sat(s * 3.2)));
      handA(o, k < 1 ? 18 : 33, a + off);
      handB(o, 20, k < 1 ? a : a + 2.4);
      o.w = a + off;
      o.lean = k < 1 ? -0.25 * flat : (0.42 - s * 0.3) * flat;
      o.bend = k < 1 ? -3 : 4;
      o.hipX = k < 1 ? -3 : 6;
      o.hipY = 10;
      o.step = k < 1 ? 3 : 14 * (1 - s);
      o.hz = 28;
    }
  }
}

/** Off the ground: the body stretches going up, gathers at the top, spreads coming down. */
export function airborne(
  o: PoseGoal,
  vy: number,
  vxF: number,
  airT: number,
  t: number,
  busy: boolean,
  free: boolean,
): void {
  const up = smooth(150, 800, -vy);
  const down = smooth(60, 620, vy);
  const long = smooth(30, 70, airT) * down;
  o.hipY = 2 - up * 5 + (1 - up - down) * 1;
  o.len = 1 + up * 0.13 + down * 0.05;
  o.lean = clamp(vxF * 0.00036, -0.4, 0.45) + up * 0.1 - down * 0.08;
  o.bend = (1 - up) * (1 - down) * 4;
  if (busy) return;
  // Free arms: streaming down on the way up, thrown up on the way down, windmilling if it lasts.
  const wheel = t * 17;
  const fx = lerp(-10, 14, down);
  const fy = lerp(20, -26, down);
  o.bx = lerp(lerp(-15 - up * 6, fx - 27, down), Math.cos(wheel) * 27, long);
  o.by = lerp(lerp(lerp(4, 21, up), fy, down), Math.sin(wheel) * 27, long);
  if (free) {
    o.ax = lerp(
      lerp(lerp(20, 17, up), 23, down),
      Math.cos(wheel + 2.6) * 27,
      long,
    );
    o.ay = lerp(
      lerp(lerp(0, -27, up), -21, down),
      Math.sin(wheel + 2.6) * 27,
      long,
    );
  }
  o.hz = 8;
  o.z = 0.5;
}
