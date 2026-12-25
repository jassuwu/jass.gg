/** Hands: starting attacks, holding triggers, swinging, throwing. */
import { BODY_R, DT } from "../constants.ts";
import {
  Act,
  Btn,
  Ev,
  HitKind,
  P,
  W,
  type PlayerState,
  type World,
} from "../types.ts";
import {
  BLOCKED,
  carveCast,
  clearLine,
  dropWeapon,
  emit,
  HIT,
  hitStop,
  hurt,
  interrupt,
  KILLED,
  MISS,
  PARRIED,
  shoot,
  strike,
  vulnerable,
  type Out,
} from "./combat.ts";
import { castStage, pointToSpine, segToSpine, SPINE, type Geo } from "./geo.ts";
import {
  ARROW,
  BOMB,
  CLASH,
  COMBO_WINDOW,
  DAUB,
  DOKYU,
  FAN,
  FLAME,
  GUARD,
  HOOK,
  KICK,
  KICK_DRIVE,
  PAINT,
  PUNCH,
  SHOT,
  SHURIKEN,
  SLASH,
  TEPPO,
  THROW,
  THROWN,
  THRUST,
  THUNDER,
  type Melee,
} from "./tuning.ts";
import { roll } from "./world.ts";

/** Where arms and weapons start: a little above the middle of the body. */
export const CHEST = 12;
/** Kept in PlayerState.buttons above the real ones: pressed a moment too early, still wanted. */
export const QUEUED = 128;
export const QUEUED_THROW = 256;
export const REAL = 127;

/** The swing this fighter is in the middle of, if any. */
export function meleeOf(p: PlayerState): Melee | undefined {
  switch (p.act) {
    case Act.Punch:
      return PUNCH[p.actN] ?? PUNCH[0];
    case Act.Kick:
      return KICK;
    case Act.Slash:
      return SLASH[p.actN] ?? SLASH[0];
    case Act.Thrust:
      return THRUST;
    default:
      return undefined;
  }
}

/** Committed: the aim is fixed and nothing else can start until the blow has been struck. */
export function attackLocked(p: PlayerState): boolean {
  const m = meleeOf(p);
  return m !== undefined && p.actT < m.to;
}

function begin(p: PlayerState, act: number, dur: number, n = 0): void {
  p.act = act;
  p.actT = 0;
  p.actDur = dur;
  p.actN = n;
}

export function stepHands(
  w: World,
  g: Geo,
  p: PlayerState,
  btn: number,
  pressed: number,
  dt: number,
  able: boolean,
  out: Out,
): void {
  p.cool = Math.max(0, p.cool - dt);
  p.actT += dt;
  if (p.act !== Act.None && p.act !== Act.Charge && p.actT >= p.actDur) {
    if (p.act !== Act.Punch && p.act !== Act.Slash) p.actT = 99 + p.actDur;
    p.act = Act.None;
  }
  if (!able) {
    if (p.act === Act.Charge) interrupt(p);
    return;
  }

  if (
    (pressed & Btn.Throw || p.buttons & QUEUED_THROW) &&
    p.weapon !== W.None &&
    !attackLocked(p)
  ) {
    throwWeapon(w, g, p, out);
    return;
  }

  const held = (btn & Btn.Attack) !== 0;
  const press = (pressed & Btn.Attack) !== 0 || (p.buttons & QUEUED) !== 0;
  if (p.act === Act.Charge) {
    charge(w, g, p, held, dt, out);
    return;
  }
  if (p.cool > 0) return;
  if (p.weapon !== W.None && p.ammo <= 0) {
    if (press) {
      p.buttons &= ~QUEUED;
      throwWeapon(w, g, p, out);
    }
    return;
  }
  // Weapons that are held rather than clicked start as soon as they can, however early the press came.
  const holds =
    p.weapon === W.Dokyu ||
    p.weapon === W.Hi ||
    p.weapon === W.Fude ||
    p.weapon === W.Yumi ||
    p.weapon === W.Kaminari;
  if (!press && !(held && holds)) return;
  p.buttons &= ~QUEUED;
  p.blockT = 0;
  p.inv = 0;
  attack(w, g, p, held, dt, out);
}

function attack(
  w: World,
  g: Geo,
  p: PlayerState,
  held: boolean,
  dt: number,
  out: Out,
): void {
  const ax = Math.cos(p.aim);
  const ay = Math.sin(p.aim);
  switch (p.weapon) {
    case W.None: {
      if (!p.onGround && p.airT > 3) kick(w, p, ax, ay, out);
      else {
        const n = follows(p) ? (p.actN + 1) % 3 : 0;
        swing(w, p, PUNCH[n]!, n, ax, out);
      }
      return;
    }
    case W.Katana: {
      const n = follows(p) ? (p.actN + 1) % 2 : 0;
      swing(w, p, SLASH[n]!, n, ax, out);
      if (!p.onGround) p.vy += ay > 0.3 ? ay * 260 : 0;
      spend(w, p, 1, out);
      return;
    }
    case W.Yari:
      swing(w, p, THRUST, 0, ax, out);
      if (!p.onGround) p.vy = Math.max(-520, p.vy + ay * THRUST.lunge * 0.7);
      spend(w, p, 1, out);
      return;
    case W.Yumi:
    case W.Kaminari:
      // A tap that was over before the bow was ready still looses a weak arrow.
      begin(p, Act.Charge, 1);
      p.charge = 0;
      if (!held) charge(w, g, p, false, dt, out);
      return;
    case W.Teppo: {
      const s = SHOT[P.Bullet]!;
      fire(w, g, p, P.Bullet, p.aim, s.speed, 0, out);
      begin(p, Act.Shoot, 20);
      p.cool = TEPPO.cool;
      recoil(p, ax, ay, TEPPO.recoil, TEPPO.recoilLift);
      spend(w, p, 1, out);
      return;
    }
    case W.Dokyu: {
      const a = p.aim + (roll(w) - 0.5) * 2 * DOKYU.spread;
      fire(w, g, p, P.Bolt, a, SHOT[P.Bolt]!.speed, 0, out);
      begin(p, Act.Shoot, 7);
      p.cool = DOKYU.every;
      p.vx -= ax * DOKYU.recoilX * (p.onGround ? 0.5 : 1);
      if (!p.onGround && ay > 0)
        p.vy = Math.min(
          p.vy,
          Math.max(DOKYU.riseCap, p.vy - ay * DOKYU.recoilUp),
        );
      spend(w, p, 1, out);
      return;
    }
    case W.Shuriken: {
      for (let i = -1; i <= 1; i++)
        fire(
          w,
          g,
          p,
          P.Shuriken,
          p.aim + i * SHURIKEN.fan,
          SHOT[P.Shuriken]!.speed,
          SHURIKEN.bounces,
          i ? undefined : out,
        );
      begin(p, Act.Shoot, 14);
      p.cool = SHURIKEN.cool;
      spend(w, p, 1, out);
      return;
    }
    case W.Bakudan: {
      const b = fire(w, g, p, P.Bomb, p.aim, SHOT[P.Bomb]!.speed, 0, out);
      b.a = BOMB.fuse;
      b.vx += p.vx * BOMB.inherit;
      b.vy += p.vy * BOMB.inherit - 120;
      begin(p, Act.Shoot, 16);
      p.cool = BOMB.cool;
      spend(w, p, 1, out);
      return;
    }
    case W.Kaze:
      gust(w, g, p, ax, ay, out);
      spend(w, p, 1, out);
      return;
    case W.Hi: {
      if (p.act !== Act.Flame) begin(p, Act.Flame, 6);
      p.actT = Math.min(p.actT, 2);
      const a = p.aim + (roll(w) - 0.5) * 2 * FLAME.spread;
      fire(
        w,
        g,
        p,
        P.Flame,
        a,
        SHOT[P.Flame]!.speed * (0.85 + 0.3 * roll(w)),
        0,
        out,
      );
      p.cool = FLAME.every;
      p.vx -= ax * FLAME.recoil;
      if (!p.onGround) p.vy -= Math.max(0, ay) * FLAME.recoil * 4;
      spend(w, p, FLAME.every, out);
      return;
    }
    case W.Kusari: {
      for (const q of w.projectiles)
        if (q.kind === P.Hook && q.owner === p.slot) return;
      fire(w, g, p, P.Hook, p.aim, SHOT[P.Hook]!.speed, -1, out);
      begin(p, Act.Hook, 24);
      p.cool = HOOK.cool;
      spend(w, p, 1, out);
      return;
    }
    case W.Fude:
      paint(w, p, dt, out);
      return;
    case W.Ryu: {
      const d = fire(
        w,
        g,
        p,
        P.Dragon,
        p.aim,
        SHOT[P.Dragon]!.speed,
        -1,
        undefined,
      );
      d.a = p.aim;
      emit(w, out, Ev.Dragon, {
        a: p.slot,
        b: p.slot,
        x: d.x,
        y: d.y,
        dx: ax,
        dy: ay,
      });
      begin(p, Act.Summon, 34);
      p.cool = 34;
      recoil(p, ax, ay, 420, 120);
      spend(w, p, 1, out);
      return;
    }
  }
}

const follows = (p: PlayerState): boolean =>
  p.actDur > 0 && p.actT - p.actDur < COMBO_WINDOW;

function spend(w: World, p: PlayerState, n: number, out: Out): void {
  p.ammo = Math.max(0, p.ammo - n);
  if (p.ammo <= 0)
    emit(w, out, Ev.Empty, {
      a: p.slot,
      b: p.slot,
      k: p.weapon,
      x: p.x,
      y: p.y - CHEST,
    });
}

function swing(
  w: World,
  p: PlayerState,
  m: Melee,
  n: number,
  ax: number,
  out: Out,
): void {
  begin(p, m.act, m.dur, n);
  p.cool = m.cool;
  // Step into it, but never slower than you were already going.
  if (Math.abs(ax) > 0.25) {
    const d = ax < 0 ? -1 : 1;
    const v = m.lunge * Math.min(1, Math.abs(ax) * 1.3);
    if (p.vx * d < v) p.vx = p.vx * d < 0 ? p.vx * 0.3 + d * v * 0.8 : d * v;
    if (p.onGround) p.vy = 0;
  }
  emit(w, out, Ev.Swing, {
    a: p.slot,
    b: p.slot,
    k: m.act,
    v: p.weapon,
    x: p.x,
    y: p.y - CHEST,
    dx: Math.cos(p.aim),
    dy: Math.sin(p.aim),
  });
}

function kick(
  w: World,
  p: PlayerState,
  ax: number,
  ay: number,
  out: Out,
): void {
  begin(p, Act.Kick, KICK.dur);
  p.cool = KICK.cool;
  const vx = ax * KICK_DRIVE.x;
  p.vx =
    p.vx * vx > 0 && Math.abs(p.vx) > Math.abs(vx) ? p.vx : p.vx * 0.3 + vx;
  if (ay > 0.15) p.vy = Math.max(p.vy, ay * KICK_DRIVE.down);
  else p.vy = Math.min(p.vy, Math.max(-1, ay * 1.5) * KICK_DRIVE.up);
  emit(w, out, Ev.Swing, {
    a: p.slot,
    b: p.slot,
    k: Act.Kick,
    v: W.None,
    x: p.x,
    y: p.y,
    dx: ax,
    dy: ay,
  });
}

function recoil(
  p: PlayerState,
  ax: number,
  ay: number,
  v: number,
  lift: number,
): void {
  p.vx = p.vx * 0.4 - ax * v;
  p.vy = Math.min(p.vy, 0) * 0.4 - ay * v - lift * (1 - Math.max(0, -ay));
  if (p.vy < -60) {
    p.onGround = 0;
    p.groundStroke = -1;
    p.coyote = 0;
    p.airT = 0;
  }
}

/** Launch something from the hand, or from the chest when the hand is inside a wall. */
function fire(
  w: World,
  g: Geo,
  p: PlayerState,
  kind: number,
  angle: number,
  speed: number,
  b: number,
  out: Out,
) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const y0 = p.y - CHEST;
  const t = castStage(
    w,
    g,
    p.x,
    y0,
    p.x + dx * 42,
    y0 + dy * 42,
    SHOT[kind]!.r,
  );
  const m = t > 1 ? 42 : Math.max(0, t * 42 - 1);
  const x = p.x + dx * m;
  const y = y0 + dy * m;
  emit(w, out, Ev.Shoot, {
    a: p.slot,
    b: p.slot,
    k: kind,
    v: p.weapon,
    x,
    y,
    dx,
    dy,
  });
  return shoot(w, kind, p.slot, x, y, dx * speed, dy * speed, b);
}

function charge(
  w: World,
  g: Geo,
  p: PlayerState,
  held: boolean,
  dt: number,
  out: Out,
): void {
  const bow = p.weapon === W.Yumi;
  const full = bow ? ARROW.charge : THUNDER.charge;
  if (held) p.charge = Math.min(1, p.charge + dt / full);
  p.actDur = p.actT + 1;
  const ax = Math.cos(p.aim);
  const ay = Math.sin(p.aim);
  if (bow) {
    if (held) return;
    const c = p.charge;
    const s = SHOT[P.Arrow]!;
    // The last stretch of the draw is worth the most.
    const f = c * (0.6 + 0.4 * c);
    const dmg = ARROW.dmgMin + (s.dmg - ARROW.dmgMin) * f;
    fire(
      w,
      g,
      p,
      P.Arrow,
      p.aim,
      ARROW.speedMin + (s.speed - ARROW.speedMin) * f,
      dmg,
      out,
    );
    p.charge = 0;
    begin(p, Act.Shoot, 12);
    p.cool = ARROW.cool;
    recoil(p, ax, ay, 120 * c, 0);
    spend(w, p, 1, out);
    return;
  }
  if (!held) {
    p.charge = 0;
    p.act = Act.None;
    p.cool = 6;
    return;
  }
  if (p.charge < 1) return;
  p.charge = 0;
  const x = p.x + ax * 40;
  const y = p.y - CHEST + ay * 40;
  begin(p, Act.Shoot, 18);
  p.cool = THUNDER.cool;
  strike(
    w,
    out,
    x,
    y,
    x + ax * THUNDER.range,
    y + ay * THUNDER.range,
    p.slot,
    THUNDER.dmg,
  );
  recoil(p, ax, ay, THUNDER.recoil, 90);
  spend(w, p, 1, out);
}

function throwWeapon(w: World, g: Geo, p: PlayerState, out: Out): void {
  const t = THROWN[p.weapon];
  const s = fire(
    w,
    g,
    p,
    P.Thrown,
    p.aim,
    t?.speed ?? SHOT[P.Thrown]!.speed,
    p.ammo,
    undefined,
  );
  s.a = p.weapon;
  s.vx += p.vx * THROW.inherit;
  s.vy += p.vy * THROW.inherit - 60;
  emit(w, out, Ev.ThrowWeapon, {
    a: p.slot,
    b: p.slot,
    k: p.weapon,
    x: s.x,
    y: s.y,
    dx: Math.cos(p.aim),
    dy: Math.sin(p.aim),
  });
  p.weapon = W.None;
  p.ammo = 0;
  p.charge = 0;
  p.blockT = 0;
  p.buttons &= REAL;
  begin(p, Act.Throw, THROW.dur);
  p.cool = THROW.cool;
}

function gust(
  w: World,
  g: Geo,
  p: PlayerState,
  ax: number,
  ay: number,
  out: Out,
): void {
  begin(p, Act.Gust, FAN.dur);
  p.cool = FAN.cool;
  const x = p.x;
  const y = p.y - CHEST;
  emit(w, out, Ev.Gust, { a: p.slot, b: p.slot, x, y, dx: ax, dy: ay });
  for (const q of w.players) {
    if (!q.alive || q === p) continue;
    const dx = q.x - x;
    const dy = q.y - y;
    const d = Math.max(1, pointToSpine(x, y, q.x, q.y) - BODY_R);
    if (d > FAN.range || !inCone(dx, dy, ax, ay, FAN.half, d)) continue;
    if (!clearLine(w, g, x, y, q.x, q.y)) continue;
    const f = d / FAN.range;
    hurt(
      w,
      out,
      q.slot,
      FAN.dmg,
      HitKind.Punch,
      p.slot,
      ax * 0.8 + (dx / Math.hypot(dx, dy)) * 0.2,
      ay * 0.8 + (dy / Math.hypot(dx, dy)) * 0.2,
      FAN.kb + (FAN.kbFar - FAN.kb) * f,
      FAN.lift * (1 - 0.5 * f),
      q.x - ax * 16,
      q.y - ay * 16,
    );
  }
  for (const s of w.projectiles) {
    if (s.a === 1 && s.stuck >= 0) continue;
    const dx = s.x - x;
    const dy = s.y - y;
    const d = Math.hypot(dx, dy);
    if (
      d > FAN.range + 30 ||
      s.kind === P.Dragon ||
      s.kind === P.Hook ||
      !inCone(dx, dy, ax, ay, FAN.half + 0.15, d)
    )
      continue;
    const v = Math.max(700, Math.hypot(s.vx, s.vy)) * FAN.turn;
    s.vx = ax * v;
    s.vy = ay * v - 90;
    if (s.owner !== p.slot)
      emit(w, out, Ev.Deflect, {
        a: s.owner,
        b: p.slot,
        k: s.kind,
        x: s.x,
        y: s.y,
        dx: ax,
        dy: ay,
      });
    s.owner = p.slot;
    s.hit = 0;
    s.age = 0;
  }
  for (const k of w.pickups) {
    const dx = k.x - x;
    const dy = k.y - y;
    const d = Math.hypot(dx, dy);
    if (d > FAN.range || !inCone(dx, dy, ax, ay, FAN.half, d)) continue;
    k.vx += ax * 900;
    k.vy += ay * 900 - 260;
    k.onGround = 0;
  }
  recoil(p, ax, ay, FAN.recoil, 60);
}

function inCone(
  dx: number,
  dy: number,
  ax: number,
  ay: number,
  half: number,
  d: number,
): boolean {
  if (d < 40) return dx * ax + dy * ay > -20;
  const l = Math.hypot(dx, dy) || 1;
  // Widen by the angle a body subtends, so that touching the edge of the cone counts.
  return (
    (dx * ax + dy * ay) / l >
    Math.cos(Math.min(3, half + Math.asin(Math.min(1, 26 / l))))
  );
}

/** What the tip does to anybody in its way. */
function daub(
  w: World,
  p: PlayerState,
  x: number,
  y: number,
  from: { x2: number; y2: number } | undefined,
  out: Out,
): void {
  let dx = Math.cos(p.aim) * 12;
  let dy = Math.sin(p.aim) * 12;
  if (from) {
    dx += x - from.x2;
    dy += y - from.y2;
  }
  for (const q of w.players) {
    if (
      q === p ||
      !vulnerable(w, q) ||
      (q.lastHitBy === p.slot && q.lastHitT < DAUB.again)
    )
      continue;
    if (pointToSpine(x, y, q.x, q.y) > DAUB.r) continue;
    hurt(
      w,
      out,
      q.slot,
      DAUB.dmg,
      HitKind.Punch,
      p.slot,
      dx,
      dy,
      DAUB.kb,
      DAUB.lift,
      x,
      y,
    );
  }
}

/** The brush reaches out from the body while held and leaves solid ink behind its tip. */
function paint(w: World, p: PlayerState, dt: number, out: Out): void {
  const fresh = p.act !== Act.Paint;
  if (fresh) {
    begin(p, Act.Paint, 4);
    p.charge = 0;
  }
  p.actT = Math.min(p.actT, 2);
  p.charge = Math.min(1, p.charge + dt / PAINT.extend);
  const reach = PAINT.near + (PAINT.far - PAINT.near) * p.charge;
  const x = p.x + Math.cos(p.aim) * reach;
  const y = p.y - CHEST + Math.sin(p.aim) * reach;
  spend(w, p, dt, out);
  // The stroke in progress is this painter's youngest dab.
  let last: World["paint"][number] | undefined;
  if (!fresh)
    for (const s of w.paint)
      if (s.owner === p.slot && (!last || s.id > last.id)) last = s;
  daub(w, p, x, y, last, out);
  if (last && last.life > PAINT.life - 40) {
    const d = Math.hypot(x - last.x2, y - last.y2);
    if (
      d < PAINT.every &&
      d + Math.hypot(last.x2 - last.x1, last.y2 - last.y1) > PAINT.every * 1.6
    )
      return;
    if (Math.hypot(last.x2 - last.x1, last.y2 - last.y1) < PAINT.every) {
      last.x2 = x;
      last.y2 = y;
      return;
    }
    if (d < 1) return;
    w.paint.push({
      id: w.nextId++,
      owner: p.slot,
      x1: last.x2,
      y1: last.y2,
      x2: x,
      y2: y,
      r: PAINT.r,
      life: PAINT.life,
    });
  } else
    w.paint.push({
      id: w.nextId++,
      owner: p.slot,
      x1: x,
      y1: y,
      x2: x,
      y2: y,
      r: PAINT.r,
      life: PAINT.life,
    });
  emit(w, out, Ev.Paint, {
    a: p.slot,
    b: p.slot,
    x,
    y,
    dx: Math.cos(p.aim),
    dy: Math.sin(p.aim),
  });
  if (w.paint.length > PAINT.max) w.paint.shift();
}

// ---------------------------------------------------------------- blows landing

const isBlade = (p: PlayerState): boolean =>
  p.act === Act.Slash || p.act === Act.Thrust;

/** Is this body inside the reach of the swing? */
function touches(m: Melee, p: PlayerState, q: PlayerState): boolean {
  const x = p.x;
  const y = p.y - CHEST;
  const ax = Math.cos(p.aim);
  const ay = Math.sin(p.aim);
  if (!m.arc) {
    // Starts behind the shoulder: somebody hugging you is still in reach.
    return (
      segToSpine(
        x - ax * 14,
        y - ay * 14,
        x + ax * m.reach,
        y + ay * m.reach,
        q.x,
        q.y,
      ) <
      BODY_R + m.size
    );
  }
  if (pointToSpine(x, y, q.x, q.y) > BODY_R + m.reach) return false;
  const cy = y < q.y - SPINE ? q.y - SPINE : y > q.y + SPINE ? q.y + SPINE : y;
  const dx = q.x - x;
  const dy = cy - y;
  return inCone(dx, dy, ax, ay, m.size, Math.hypot(dx, dy));
}

/** Resolve everything this fighter's current swing meets. Called after everybody has moved. */
export function landBlows(w: World, g: Geo, p: PlayerState, out: Out): void {
  const m = meleeOf(p);
  if (!m || p.actT < m.from || p.actT > m.to || p.freeze > 0) return;
  const ax = Math.cos(p.aim);
  const ay = Math.sin(p.aim);
  const x = p.x;
  const y = p.y - CHEST;

  if (isBlade(p)) {
    for (const q of w.players) {
      if (q === p || !q.alive || !isBlade(q)) continue;
      const o = meleeOf(q)!;
      if (q.actT < o.from - 3 || q.actT > o.to + 1) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      if (
        Math.hypot(dx, dy) > m.reach + o.reach * 0.6 ||
        dx * ax + dy * ay < 0 ||
        dx * Math.cos(q.aim) + dy * Math.sin(q.aim) > 0
      )
        continue;
      const d = Math.hypot(dx, dy) || 1;
      emit(w, out, Ev.Clash, {
        a: p.slot,
        b: q.slot,
        x: (p.x + q.x) / 2,
        y: (p.y + q.y) / 2 - CHEST,
        dx: dx / d,
        dy: dy / d,
      });
      rebound(p, -dx / d);
      rebound(q, dx / d);
      return;
    }
  }

  const f = hitStop(m.dmg);
  const sameSwing = p.actT - m.from + f + 1.5;
  let landed = false;
  for (const q of w.players) {
    if (
      q === p ||
      !vulnerable(w, q) ||
      (q.lastHitBy === p.slot && q.lastHitT < sameSwing) ||
      !touches(m, p, q)
    )
      continue;
    const near = Math.max(q.y - SPINE, Math.min(q.y + SPINE, y));
    if (
      !clearLine(w, g, x, y, q.x, near) &&
      !clearLine(w, g, x, y, q.x, q.y - SPINE)
    )
      continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const kind =
      m.act === Act.Punch
        ? HitKind.Punch
        : m.act === Act.Kick
          ? HitKind.Kick
          : m.act === Act.Slash
            ? HitKind.Slash
            : HitKind.Pierce;
    // Blows go where they are aimed, bent a little towards where the body actually is.
    const armed = q.weapon !== W.None;
    const r = hurt(
      w,
      out,
      q.slot,
      m.dmg,
      kind,
      p.slot,
      ax * 0.72 + (dx / d) * 0.28,
      ay * 0.72 + (dy / d) * 0.28,
      m.kb,
      m.lift,
      q.x - (dx / d) * 14,
      near,
    );
    if (r === MISS) continue;
    landed = true;
    if (r === PARRIED) {
      p.stun = Math.max(p.stun, GUARD.parryStun);
      p.freeze = Math.max(p.freeze, GUARD.freeze);
      p.vx = -(dx / d) * 380;
      p.vy = -220;
      p.onGround = 0;
      dropWeapon(w, p, -(dx / d) * 240, -780);
      interrupt(p);
      return;
    }
    if (r === BLOCKED) {
      p.vx -= (dx / d) * 260;
      p.freeze = Math.max(p.freeze, 4);
    } else if (r !== KILLED) {
      p.freeze = Math.max(p.freeze, f);
      // The third punch opens hands. So bare fists always have a way back in.
      if (r === HIT && armed && m === PUNCH[2])
        dropWeapon(w, q, ax * 300, -760);
    }
  }
  if (m.act === Act.Kick && landed) {
    p.vx = p.vx * 0.25 - ax * 140;
    p.vy = -KICK_DRIVE.rebound;
    p.actT = m.to + 0.01;
    p.cool = Math.min(p.cool, 12);
  }

  parryAir(w, p, m, x, y, ax, ay, out);

  if (p.actT - w.ts < m.from) {
    // Once per swing: whatever ink the blow ends in takes a knock.
    const t = castStage(w, g, x, y, x + ax * m.reach, y + ay * m.reach, 6);
    if (t <= 1) carveCast(w, out, m.carve);
  }
}

function rebound(p: PlayerState, dir: number): void {
  interrupt(p);
  p.freeze = Math.max(p.freeze, CLASH.freeze);
  p.stun = Math.max(p.stun, CLASH.stun);
  p.cool = Math.max(p.cool, CLASH.cool);
  p.vx = dir * CLASH.kb;
  p.vy = -CLASH.lift;
  p.onGround = 0;
}

/** Blades cut small things out of the air. Anything swung at a bomb or a thrown weapon sends it back. */
function parryAir(
  w: World,
  p: PlayerState,
  m: Melee,
  x: number,
  y: number,
  ax: number,
  ay: number,
  out: Out,
): void {
  const list = w.projectiles;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!;
    if (s.owner === p.slot && s.kind !== P.Bomb) continue;
    if (
      s.kind === P.Dragon ||
      s.kind === P.Hook ||
      (s.kind !== P.Bomb && s.kind !== P.Thrown && s.a === 1)
    )
      continue;
    const bat = s.kind === P.Bomb || s.kind === P.Thrown;
    if (!bat && m.act !== Act.Slash) continue;
    if (s.owner === p.slot && s.age < BOMB.armed) continue;
    // Fast things cross the whole reach in a tick or two, so look at the path, not the point.
    const ox = s.x - s.vx * DT;
    const oy = s.y - s.vy * DT;
    const dx = (s.x + ox) / 2 - x;
    const dy = (s.y + oy) / 2 - y;
    const d = Math.min(
      Math.hypot(s.x - x, s.y - y),
      Math.hypot(ox - x, oy - y),
    );
    if (
      d > m.reach + 34 ||
      !inCone(
        dx,
        dy,
        ax,
        ay,
        m.arc ? m.size : 0.7,
        Math.min(d, Math.hypot(dx, dy)),
      )
    )
      continue;
    emit(w, out, Ev.Deflect, {
      a: s.owner,
      b: p.slot,
      k: s.kind,
      v: bat ? 0 : 1,
      x: s.x,
      y: s.y,
      dx: ax,
      dy: ay,
    });
    if (!bat) {
      list.splice(i, 1);
      continue;
    }
    const v = Math.max(1050, Math.hypot(s.vx, s.vy) * 1.1);
    s.vx = ax * v;
    s.vy = ay * v - 140;
    s.owner = p.slot;
    s.hit = 0;
    s.age = 0;
    if (s.kind === P.Bomb) s.a = Math.max(s.a, 26);
  }
}
