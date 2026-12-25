/** The dead: ragdolls that fall, come apart, leak and stay. */
import { KILL } from "../../shared/constants.ts";
import { hash } from "../../shared/rng.ts";
import { HitKind } from "../../shared/types.ts";
import type { InkRenderer } from "../gfx/api.ts";
import {
  drawBack,
  drawFrontArm,
  drawFrontLeg,
  drawHead,
  type Feet,
} from "./body.ts";
import {
  Cut,
  J,
  JN,
  newDoll,
  seize,
  stepDoll,
  SUB,
  type Doll,
} from "./doll.ts";
import type { Ground } from "./ground.ts";
import { lookOf, newLook } from "./look.ts";
import { lerp, sat, smooth } from "./math.ts";
import {
  drawKnot,
  drawTail,
  newScarf,
  updateScarf,
  type Air,
  type Scarf,
} from "./scarf.ts";
import { burning } from "./tells.ts";

export interface Corpse {
  slot: number;
  doll: Doll;
  scarf: Scarf;
  kind: number;
  t: number;
  carry: number;
  nx: number;
  ny: number;
  /** Seconds until the next drop of ink falls out, and how many are left. */
  leak: number;
  drops: number;
  /** Fading out (lobby only), 0..1. */
  fade: number;
  asleep: boolean;
  gravity: number;
}

const still: Air = { x: 0, y: 0, life: 0 };
const feet: Feet = { a: 0, b: 0 };
const look = newLook();

/** `now`/`was` = the last two poses of the living body, (vx, vy) = velocity at death. */
export function newCorpse(
  slot: number,
  now: Float32Array,
  was: Float32Array,
  dt: number,
  face: number,
  kind: number,
  vx: number,
  vy: number,
  scarf: Scarf,
  seed: number,
): Corpse {
  const doll = newDoll();
  const speed = Math.hypot(vx, vy);
  const dir = Math.sign(vx) || face;
  const spin =
    dir * Math.min(13, 2.5 + speed * 0.0075) * (hash(seed, 1) < 0.8 ? 1 : -0.6);
  seize(doll, now, was, dt, face, vx, vy, spin, 0.4);
  const c: Corpse = {
    slot,
    doll,
    scarf: newScarf(slot * 3),
    kind,
    t: 0,
    carry: 0,
    nx: now[J.Neck * 2]!,
    ny: now[J.Neck * 2 + 1]!,
    leak: 0,
    drops: 16,
    fade: 0,
    asleep: false,
    gravity: 2700,
  };
  for (let i = 0; i < 2; i++) {
    c.scarf.tails[i]!.p.set(scarf.tails[i]!.p);
    c.scarf.tails[i]!.q.set(scarf.tails[i]!.q);
  }
  c.scarf.ready = scarf.ready;
  const roll = hash(seed, 2);
  if (kind === HitKind.Slash) {
    if (roll < 0.52) sever(doll, Cut.Waist, vx, vy, dir);
    else if (roll < 0.8) sever(doll, Cut.Head, vx, vy, dir);
    else
      sever(
        doll,
        Cut.ArmA | (hash(seed, 3) < 0.5 ? Cut.Head : Cut.LegB),
        vx,
        vy,
        dir,
      );
  } else if (kind === HitKind.Blast || kind === HitKind.Dragon) {
    let cut = 0;
    for (const b of [
      Cut.Head,
      Cut.ArmA,
      Cut.ArmB,
      Cut.LegA,
      Cut.LegB,
      Cut.Waist,
    ])
      if (hash(seed, b + 7) < (kind === HitKind.Dragon ? 0.42 : 0.34)) cut |= b;
    sever(doll, cut, vx, vy, dir);
  } else if (kind === HitKind.Shot && roll < 0.35)
    sever(doll, Cut.Head, vx, vy, dir);
  return c;
}

const kick = (d: Doll, i: number, vx: number, vy: number) => {
  d.q[i * 2] = d.q[i * 2]! - vx * SUB;
  d.q[i * 2 + 1] = d.q[i * 2 + 1]! - vy * SUB;
};
const UPPER = [
  J.Head,
  J.Neck,
  J.Waist,
  J.ElbowA,
  J.HandA,
  J.ElbowB,
  J.HandB,
] as const;
const LOWER = [J.Loin, J.Hip, J.KneeA, J.FootA, J.KneeB, J.FootB] as const;

function sever(
  d: Doll,
  cut: number,
  vx: number,
  vy: number,
  dir: number,
): void {
  d.cut |= cut;
  if (cut & Cut.Waist) {
    // The top half leaves; the legs take a moment to hear about it.
    for (const i of UPPER) kick(d, i, dir * 170, -330);
    for (const i of LOWER) kick(d, i, -vx * 0.62, -vy * 0.62);
    kick(d, J.Head, dir * 210, 60);
  }
  if (cut & Cut.Head) kick(d, J.Head, dir * 190, -470);
  for (const [bit, a, b] of [
    [Cut.ArmA, J.ElbowA, J.HandA],
    [Cut.ArmB, J.ElbowB, J.HandB],
    [Cut.LegA, J.KneeA, J.FootA],
    [Cut.LegB, J.KneeB, J.FootB],
  ] as const) {
    if (!(cut & bit)) continue;
    const s = hash(bit, d.face + 3) - 0.5;
    kick(d, a, s * 700, -300 - Math.abs(s) * 300);
    kick(d, b, s * 1100, -120);
  }
}

export function updateCorpse(
  c: Corpse,
  g: Ground,
  gravity: number,
  dt: number,
): boolean {
  c.t += dt;
  const d = c.doll;
  if (c.asleep && d.seen === g.version) return true;
  if (c.asleep) {
    c.asleep = false;
    d.still = 0;
  }
  c.carry += dt;
  const n = Math.min(10, Math.floor(c.carry / SUB));
  c.carry = n === 10 ? 0 : c.carry - n * SUB;
  if (n === 0) return true;
  const twitch =
    (c.kind === HitKind.Shock && c.t < 0.75) ||
    (c.kind === HitKind.Burn && c.t < 0.5);
  if (twitch) {
    for (let i = 0; i < JN; i++) {
      const k = Math.floor(c.t * 30);
      kick(d, i, (hash(k, i) - 0.5) * 420, (hash(k, i + 50) - 0.5) * 420);
    }
  }
  d.thud = 0;
  for (let i = 0; i < n; i++) stepDoll(d, g, gravity, 0.35, n);
  let move = 0;
  let alive = false;
  for (let i = 0; i < JN * 2; i += 2) {
    move = Math.max(
      move,
      Math.abs(d.p[i]! - d.q[i]!) + Math.abs(d.p[i + 1]! - d.q[i + 1]!),
    );
    if (
      d.p[i + 1]! < KILL.bottom + 220 &&
      d.p[i]! > KILL.left - 260 &&
      d.p[i]! < KILL.right + 260
    )
      alive = true;
  }
  if (move < 0.09) d.still += dt;
  else d.still = 0;
  if (d.still > 0.45) {
    c.asleep = true;
    d.seen = g.version;
    // Settled: stop the clock on every joint.
    d.q.set(d.p);
  }
  const nx = d.p[J.Neck * 2]!;
  const ny = d.p[J.Neck * 2 + 1]!;
  updateScarf(c.scarf, nx, ny, c.nx, c.ny, d.face, still, g, c.t, dt);
  c.nx = nx;
  c.ny = ny;
  return alive;
}

/** Permanent stains. Called once per frame from draw, never while exporting. */
export function leak(r: InkRenderer, c: Corpse, dt: number): void {
  if (c.drops <= 0) return;
  c.leak -= dt;
  if (c.leak > 0) return;
  const d = c.doll;
  const n = 16 - c.drops--;
  c.leak = 0.05 + n * 0.035;
  const wound =
    d.cut & Cut.Waist
      ? n % 2
        ? J.Waist
        : J.Loin
      : d.cut & Cut.Head
        ? J.Neck
        : n % 3
          ? J.Waist
          : J.Hip;
  const x = d.p[wound * 2]!;
  const y = d.p[wound * 2 + 1]!;
  const vx = (x - d.q[wound * 2]!) / SUB;
  const vy = (y - d.q[wound * 2 + 1]!) / SUB;
  const v = Math.hypot(vx, vy);
  lookOf(look, c.slot, 100);
  if (c.drops === 0) {
    r.splat({
      x,
      y: y + 3,
      r: 17,
      color: look.body,
      ink: 0.85,
      wet: 0.95,
      seed: c.slot * 9 + n,
    });
    return;
  }
  r.splat({
    x: x + (hash(n, c.slot) - 0.5) * 9,
    y: y + 2,
    r: 2.6 + 5.5 * hash(n, 4),
    color: look.body,
    ink: 0.8,
    dx: vx,
    dy: vy,
    spread: sat(v / 1300) * 0.85,
    wet: 0.5,
    seed: c.slot * 30 + n,
  });
}

export function drawCorpse(r: InkRenderer, c: Corpse): void {
  const j = c.doll.p;
  lookOf(look, c.slot, 100);
  // What ran out on the paper is missing from the body.
  const dry = smooth(0, 3.2, c.t);
  look.load = lerp(0.92, 0.42, dry) * (1 - c.fade);
  look.fray = lerp(0.35, 0.8, dry);
  look.fat = lerp(1, 0.93, dry);
  look.alpha = 1 - c.fade;
  const f = c.doll.face;
  const cut = c.doll.cut;
  const s = c.scarf;
  const boil = c.asleep ? 0.18 : 0.3;
  drawBack(r, j, look, f, feet, cut, "mid", boil);
  drawTail(r, s, 1, look.scarf, look.body, 0, look.alpha);
  drawTail(r, s, 0, look.scarf, look.body, 0, look.alpha);
  drawFrontLeg(r, j, look, f, feet, cut, "mid", boil);
  const hx = j[0]! - j[J.Neck * 2]!;
  const hy = j[1]! - j[J.Neck * 2 + 1]!;
  const d = Math.hypot(hx, hy) || 1;
  // Eye shut: a flat line across the dab, square to the neck.
  drawHead(
    r,
    j,
    look,
    Math.atan2(hy, hx) + (Math.PI / 2) * f,
    0.42,
    "mid",
    boil,
  );
  drawKnot(
    r,
    j[J.Neck * 2]! + (hx / d) * 2,
    j[J.Neck * 2 + 1]! + (hy / d) * 2,
    hx / d,
    hy / d,
    f,
    look.scarf,
    c.slot,
    look.alpha,
  );
  drawFrontArm(r, j, look, cut, "mid", boil);
  if (c.kind === HitKind.Burn && c.t < 2.6)
    burning(r, j, c.t * 1.1 + c.slot, 1 - smooth(1.2, 2.6, c.t), c.slot, 0);
}
