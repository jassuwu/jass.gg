/**
 * Harm: hurting and killing fighters, breaking ink, launching projectiles, explosions, lightning.
 * Weapons, projectiles and hazards all go through these. `out` may always be undefined.
 *
 * For hazards.ts, the useful ones are:
 *   emit(w, out, Ev.X, { ... })
 *   hurt(w, out, slot, dmg, HitKind.X, -1, dirX, dirY, kb, lift, x, y)
 *   kill(w, out, slot, HitKind.Drown, credit(w.players[slot]))
 *   ignite(w, out, slot, ticks, -1)
 *   shoot(w, P.Rain, -1, x, y, vx, vy, dmg)
 *   strike(w, out, x0, y0, x1, y1, -1, dmg)          lightning along a line, stops at ink
 *   explode(w, out, x, y, r, dmg, -1)
 *   carveChunk(w, out, chunk, dmg) / carveAt(w, out, x, y, r, dmg)
 */
import { LEVELS } from "../levels/index.ts";
import {
  Act,
  Ev,
  HitKind,
  P,
  Phase,
  W,
  type PlayerState,
  type Projectile,
  type SimEvent,
  type World,
} from "../types.ts";
import {
  castI,
  castStage,
  cSeg,
  geoAt,
  pointToSpine,
  segToSpine,
  type Geo,
} from "./geo.ts";
import { BLAST, BURN, DROP, GUARD, HURT, SHOT, THUNDER } from "./tuning.ts";
import { BODY_R } from "../constants.ts";

export type Out = SimEvent[] | undefined;

/** Results of hurt(). */
export const MISS = 0;
export const HIT = 1;
export const BLOCKED = 2;
export const PARRIED = 3;
export const KILLED = 4;

export function emit(
  w: World,
  out: Out,
  t: number,
  e: Partial<SimEvent>,
): void {
  if (!out) return;
  out.push({
    t,
    tick: w.tick,
    a: e.a ?? -1,
    b: e.b ?? -1,
    k: e.k ?? 0,
    v: e.v ?? 0,
    x: e.x ?? 0,
    y: e.y ?? 0,
    dx: e.dx ?? 0,
    dy: e.dy ?? 0,
  });
}

/** Who gets the credit if this fighter dies right now without a direct cause. */
export function credit(p: PlayerState): number {
  return p.lastHitBy >= 0 && p.lastHitBy !== p.slot && p.lastHitT < HURT.credit
    ? p.lastHitBy
    : -1;
}

/** Can anything happen to this fighter? */
export function vulnerable(w: World, p: PlayerState): boolean {
  return (
    p.alive === 1 &&
    p.inv <= 0 &&
    (w.phase === Phase.Fight || w.phase === Phase.Lobby)
  );
}

/**
 * How a guard meets something travelling along (dx, dy): HIT, BLOCKED or PARRIED.
 * Projectiles ask first, because a parried projectile turns around instead of landing.
 */
export function guardAgainst(p: PlayerState, dx: number, dy: number): number {
  if (p.blockT <= 0) return HIT;
  const len = Math.hypot(dx, dy);
  if (
    len > 1e-6 &&
    -(Math.cos(p.aim) * dx + Math.sin(p.aim) * dy) / len < Math.cos(GUARD.arc)
  )
    return HIT;
  return p.blockT < GUARD.parryTicks && p.guard >= GUARD.parryMin
    ? PARRIED
    : BLOCKED;
}

/**
 * Hurt a fighter. (dx, dy) is the direction the blow travels (any length), kb the launch speed along it,
 * lift the extra upward speed, (x, y) the point of impact. Handles guard, knockback, stun, tumble,
 * hit-stop, blame and death. `by` is a slot, or -1 for the stage itself.
 */
export function hurt(
  w: World,
  out: Out,
  victim: number,
  dmg: number,
  kind: number,
  by: number,
  dx: number,
  dy: number,
  kb: number,
  lift: number,
  x: number,
  y: number,
  unblockable = false,
): number {
  const p = w.players[victim]!;
  if (!vulnerable(w, p)) return MISS;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;

  const g = unblockable ? HIT : guardAgainst(p, dx, dy);
  if (g === PARRIED) {
    p.guard = Math.min(1, p.guard + GUARD.parryGain);
    p.freeze = Math.max(p.freeze, GUARD.freeze);
    p.cool = 0;
    emit(w, out, Ev.Parry, { a: by, b: victim, k: kind, v: dmg, x, y, dx, dy });
    return PARRIED;
  }
  if (g === BLOCKED) {
    const soaked = dmg * (1 - GUARD.leak);
    p.guard -= 0.05 + soaked * GUARD.perDamage;
    dmg *= GUARD.leak;
    kb *= GUARD.kb;
    lift *= GUARD.kb;
    emit(w, out, Ev.Block, {
      a: by,
      b: victim,
      k: kind,
      v: soaked,
      x,
      y,
      dx,
      dy,
    });
    if (p.guard <= 0) {
      p.guard = 0;
      p.blockT = 0;
      p.stun = Math.max(p.stun, GUARD.breakStun);
      kb = Math.max(kb, 420);
      dropWeapon(w, p, dx * 260, -620);
    }
  }

  // Blows that land on a body still reeling count for less: a clean hit is worth what it says, but nobody
  // is erased by one burst or by two people arriving at once. Bare fists and small stuff live off their
  // follow-ups, so those are spared.
  if (
    p.lastHitT < HURT.reelTicks &&
    p.lastHitBy >= 0 &&
    dmg >= HURT.flinchAt &&
    kind !== HitKind.Punch &&
    kind !== HitKind.Deadly
  )
    dmg *= HURT.reelScale;

  if (by >= 0 && by !== victim) {
    p.lastHitBy = by;
    p.lastHitT = 0;
  }
  p.hp -= dmg * HURT.scale;

  const boost = 1 + HURT.woundKb * (1 - Math.max(0, p.hp) / 100);
  const launch = kb * boost;
  if (kb > 0 || lift > 0) {
    const vx = dx * launch + p.vx * 0.2;
    // A blow that already goes up needs no lift, and nobody should spend seconds off the top of the sheet.
    let vy =
      dy * launch -
      lift * boost * (1 + 0.85 * Math.min(0, dy)) +
      Math.min(0, p.vy) * 0.2;
    if (vy < -HURT.maxRise) vy = -HURT.maxRise;
    if (g !== BLOCKED) {
      if (p.onGround && vy > -HURT.pop) vy = -HURT.pop - Math.max(0, vy) * 0.3;
      p.onGround = 0;
      p.coyote = 0;
    } else if (p.onGround) vy = Math.min(vy, 0);
    p.vx = vx;
    p.vy = vy;
  }

  if (p.hp <= 0) {
    kill(w, out, victim, kind, by === victim ? credit(p) : by);
    return KILLED;
  }
  emit(w, out, Ev.Hit, {
    a: by,
    b: victim,
    k: kind,
    v: dmg,
    x,
    y,
    dx: p.vx,
    dy: p.vy,
  });
  if (g === BLOCKED) {
    p.freeze = Math.max(p.freeze, 3);
    return BLOCKED;
  }

  if (dmg >= HURT.flinchAt) {
    p.freeze = Math.max(p.freeze, hitStop(dmg));
    p.stun = Math.max(
      p.stun,
      Math.round(Math.min(HURT.stunMax, HURT.stunBase + dmg * HURT.stunPer)),
    );
    interrupt(p);
  } else if (kind !== HitKind.Burn) {
    // Small stuff stings but must never lock anybody in place.
    p.freeze = Math.max(p.freeze, 1);
    p.stun = Math.max(p.stun, Math.round(dmg * 0.3));
  }
  const speed = Math.hypot(p.vx, p.vy);
  if (kb > 0 && speed > HURT.tumbleAt) {
    p.tumble = Math.max(
      p.tumble,
      Math.round(
        Math.min(
          HURT.tumbleMax,
          Math.max(HURT.tumbleMin, speed / HURT.tumblePer),
        ),
      ),
    );
    interrupt(p);
  }
  return HIT;
}

/** Whole ticks, like every duration handed out here: timers that end on a fraction would end a tick
 *  apart on two machines that rounded it differently. */
export const hitStop = (dmg: number): number =>
  Math.round(Math.min(HURT.freezeMax, HURT.freezeBase + dmg * HURT.freezePer));

/** Whatever the hands were doing, they stop. */
export function interrupt(p: PlayerState): void {
  p.act = Act.None;
  p.actT = 99;
  p.actDur = p.actN = 0;
  p.charge = 0;
  p.blockT = 0;
  p.buttons &= 127; // Forget whatever was queued up.
}

export function kill(
  w: World,
  out: Out,
  victim: number,
  kind: number,
  by: number,
): void {
  const p = w.players[victim]!;
  if (!p.alive) return;
  if (by === victim) by = -1;
  p.alive = 0;
  p.hp = 0;
  p.deaths++;
  p.lastHitT = 0; // From here on: ticks since death.
  p.burn = p.stun = p.tumble = p.freeze = p.inv = 0;
  p.onGround = 0;
  p.wall = 0;
  if (by >= 0) {
    const k = w.players[by]!;
    if (w.phase === Phase.Fight) k.kills++;
    if (k.alive) k.freeze = Math.max(k.freeze, HURT.killFreeze);
  }
  emit(w, out, Ev.Death, {
    a: by,
    b: victim,
    k: kind,
    x: p.x,
    y: p.y,
    dx: p.vx,
    dy: p.vy,
  });
  if (kind !== HitKind.Fall && kind !== HitKind.Drown)
    dropWeapon(w, p, p.vx * 0.3, -480);
  p.weapon = W.None;
  p.ammo = 0;
  interrupt(p);
}

export function ignite(
  w: World,
  out: Out,
  victim: number,
  ticks: number,
  by: number,
): void {
  const p = w.players[victim]!;
  if (!vulnerable(w, p)) return;
  if (p.burn <= 0)
    emit(w, out, Ev.Ignite, { a: by, b: victim, x: p.x, y: p.y });
  p.burn = Math.min(BURN.max, Math.max(p.burn, 0) + ticks);
  p.burnBy = by;
}

/** The weapon leaves this fighter's hand and becomes a talisman again. Empty ones are gone for good. */
export function dropWeapon(
  w: World,
  p: PlayerState,
  vx: number,
  vy: number,
): void {
  if (p.weapon !== W.None && p.ammo > 0)
    spawnPickup(w, p.weapon, p.ammo, p.x, p.y - 20, vx, vy);
  p.weapon = W.None;
  p.ammo = 0;
}

export function spawnPickup(
  w: World,
  weapon: number,
  ammo: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
): void {
  w.pickups.push({
    id: w.nextId++,
    weapon,
    ammo,
    x,
    y,
    vx,
    vy,
    rot: 0,
    onGround: 0,
    life: DROP.life,
  });
}

// ---------------------------------------------------------------- projectiles

/** Put a projectile into the world. Life comes from the tuning table. `a`/`b` are kind-specific (see types.ts). */
export function shoot(
  w: World,
  kind: number,
  owner: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  b = 0,
  a = 0,
): Projectile {
  const p: Projectile = {
    id: w.nextId++,
    kind,
    owner,
    x,
    y,
    vx,
    vy,
    life: SHOT[kind]!.life,
    age: 0,
    a,
    b,
    hit: 0,
    stuck: -1,
  };
  w.projectiles.push(p);
  return p;
}

// ---------------------------------------------------------------- ink

/** Damage one stage segment. Stage hp of 255 cannot be broken. Returns true if it broke. */
export function carveChunk(
  w: World,
  out: Out,
  c: number,
  dmg: number,
): boolean {
  const hp = w.chunks[c]!;
  if (hp === 0 || hp === 255 || dmg <= 0) return false;
  if (dmg < hp) {
    w.chunks[c] = Math.max(1, Math.round(hp - dmg));
    return false;
  }
  breakChunk(w, out, c);
  return true;
}

/** Remove a segment no matter what it is made of, and let go of whatever was stuck in it. */
export function breakChunk(w: World, out: Out, c: number): void {
  if (w.chunks[c] === 0) return;
  w.chunks[c] = 0;
  const g = geoAt(w);
  const x = (g.ax[c]! + g.bx[c]!) / 2;
  const y = (g.ay[c]! + g.by[c]!) / 2;
  const stroke = g.stroke[c]!;
  emit(w, out, Ev.Break, { k: c, v: stroke, x, y });
  const s = LEVELS[w.level]!.strokes[stroke];
  if (!s) return;
  const o = (c - s.chunk0) * 3;
  const mx = (s.pts[o]! + s.pts[o + 3]!) / 2;
  const my = (s.pts[o + 1]! + s.pts[o + 4]!) / 2;
  for (const p of w.projectiles) {
    if (p.stuck !== stroke || Math.hypot(p.x - mx, p.y - my) > 48) continue;
    p.stuck = -1;
    p.life = Math.min(p.life, 1);
  }
}

/** Damage all ink within r of a point, less towards the edge. */
export function carveAt(
  w: World,
  out: Out,
  x: number,
  y: number,
  r: number,
  dmg: number,
): void {
  const g = geoAt(w);
  for (let c = 0; c < g.n; c++) {
    if (
      w.chunks[c] === 0 ||
      g.minX[c]! > x + r ||
      g.maxX[c]! < x - r ||
      g.minY[c]! > y + r ||
      g.maxY[c]! < y - r
    )
      continue;
    const dx = (g.ax[c]! + g.bx[c]!) / 2 - x;
    const dy = (g.ay[c]! + g.by[c]!) / 2 - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < r) carveChunk(w, out, c, dmg * (1 - d / r));
  }
  for (const p of w.paint) {
    const d = Math.hypot((p.x1 + p.x2) / 2 - x, (p.y1 + p.y2) / 2 - y);
    if (d < r) p.life -= dmg * (1 - d / r) * 4;
  }
}

/** Damage the candidate the last castStage() hit: a chunk, or somebody's painted ground. */
export function carveCast(w: World, out: Out, dmg: number): void {
  if (castI < 0) return;
  const c = cSeg[castI]!;
  if (c >= 0) carveChunk(w, out, c, dmg);
  else {
    const p = w.paint[-1 - c];
    if (p) p.life -= dmg * 4;
  }
}

/** Boom. Hurts and launches bodies, throws talismans about, sets off other bombs, carves the stage. */
export function explode(
  w: World,
  out: Out,
  x: number,
  y: number,
  r: number,
  dmg: number,
  by: number,
): void {
  emit(w, out, Ev.Explode, { a: by, x, y, v: r });
  for (const p of w.players) {
    if (!p.alive) continue;
    const d = Math.max(0, pointToSpine(x, y, p.x, p.y) - BODY_R);
    if (d >= r) continue;
    const f = 1 - d / r;
    const near = Math.sqrt(f);
    const own = p.slot === by ? BLAST.self : 1;
    hurt(
      w,
      out,
      p.slot,
      dmg * (0.18 + 0.82 * f) * own,
      HitKind.Blast,
      by,
      p.x - x,
      p.y - 14 - y,
      BLAST.kb * (0.35 + 0.65 * near),
      BLAST.lift * near,
      p.x + (x - p.x) * 0.3,
      p.y + (y - p.y) * 0.3,
    );
  }
  for (const k of w.pickups) {
    const dx = k.x - x;
    const dy = k.y - y - 20;
    const d = Math.hypot(dx, dy) || 1;
    if (d > r * 1.3) continue;
    k.vx += (dx / d) * 700;
    k.vy += (dy / d) * 700 - 250;
    k.onGround = 0;
  }
  for (const q of w.projectiles) {
    if (q.kind === P.Bomb && Math.hypot(q.x - x, q.y - y) < r)
      q.a = Math.min(q.a, 4);
  }
  carveAt(w, out, x, y, r, BLAST.carve * (dmg / BLAST.dmg));
}

/**
 * Lightning from (x0, y0) towards (x1, y1). Stops at the first ink, hits everybody close to the line and
 * jumps once from the last of them to somebody nearby. Slot `by` is never hit.
 */
export function strike(
  w: World,
  out: Out,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  by: number,
  dmg: number,
): void {
  const g = geoAt(w);
  const t = castStage(w, g, x0, y0, x1, y1, 3);
  if (t <= 1) {
    x1 = x0 + (x1 - x0) * t;
    y1 = y0 + (y1 - y0) * t;
    carveCast(w, out, THUNDER.carve);
  }
  emit(w, out, Ev.Bolt, {
    a: by,
    x: x0,
    y: y0,
    dx: x1,
    dy: y1,
    v: by < 0 ? 1 : 0,
  });
  let hitMask = by >= 0 ? 1 << by : 0;
  let last: PlayerState | undefined;
  let far = -1;
  for (const p of w.players) {
    if (!p.alive || hitMask & (1 << p.slot)) continue;
    if (segToSpine(x0, y0, x1, y1, p.x, p.y) > BODY_R + THUNDER.r) continue;
    hitMask |= 1 << p.slot;
    shock(w, out, p, dmg, by, x1 - x0, y1 - y0);
    const d = Math.hypot(p.x - x0, p.y - y0);
    if (d > far) {
      far = d;
      last = p;
    }
  }
  if (!last) return;
  let next: PlayerState | undefined;
  let near: number = THUNDER.chain;
  for (const p of w.players) {
    if (!p.alive || hitMask & (1 << p.slot)) continue;
    const d = Math.hypot(p.x - last.x, p.y - last.y);
    if (d < near && clearLine(w, g, last.x, last.y, p.x, p.y)) {
      near = d;
      next = p;
    }
  }
  if (!next) return;
  emit(w, out, Ev.Bolt, {
    a: by,
    x: last.x,
    y: last.y,
    dx: next.x,
    dy: next.y,
    v: by < 0 ? 1 : 0,
  });
  shock(
    w,
    out,
    next,
    dmg * THUNDER.chainDmg,
    by,
    next.x - last.x,
    next.y - last.y,
  );
}
function shock(
  w: World,
  out: Out,
  p: PlayerState,
  dmg: number,
  by: number,
  dx: number,
  dy: number,
): void {
  if (
    hurt(
      w,
      out,
      p.slot,
      dmg,
      HitKind.Shock,
      by,
      dx,
      dy,
      THUNDER.kb,
      THUNDER.lift,
      p.x,
      p.y,
    ) === HIT
  )
    p.stun = Math.max(p.stun, THUNDER.stun);
}

/** Nothing but air between two points. */
export function clearLine(
  w: World,
  g: Geo,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  return castStage(w, g, x0, y0, x1, y1, 0) > 1;
}
