/** Everything that flies: sweeping, hitting, sticking, bouncing, hunting. */
import { BODY_R, DT, KILL } from "../constants.ts";
import { applyPose, invertPose } from "../levels/motion.ts";
import {
  Btn,
  Ev,
  HitKind,
  P,
  W,
  type PlayerState,
  type Projectile,
  type World,
} from "../types.ts";
import {
  BLOCKED,
  breakChunk,
  carveCast,
  dropWeapon,
  emit,
  explode,
  guardAgainst,
  HIT,
  hurt,
  ignite,
  KILLED,
  PARRIED,
  spawnPickup,
  vulnerable,
  type Out,
} from "./combat.ts";
import {
  CAST,
  castI,
  castStage,
  cSeg,
  cStroke,
  DRAG,
  drag,
  pointToSpine,
  SPINE,
  type Geo,
} from "./geo.ts";
import {
  ARROW,
  BLAST,
  BOMB,
  DRAGON,
  FLAME,
  GUARD,
  HOOK,
  SHOT,
  SHURIKEN,
  THROWN,
} from "./tuning.ts";

const pt = { x: 0, y: 0 };

const KIND: Record<number, number> = {
  [P.Arrow]: HitKind.Pierce,
  [P.Bullet]: HitKind.Shot,
  [P.Bolt]: HitKind.Pierce,
  [P.Shuriken]: HitKind.Pierce,
  [P.Flame]: HitKind.Burn,
  [P.Hook]: HitKind.Hook,
  [P.Thrown]: HitKind.Thrown,
  [P.Rain]: HitKind.Pierce,
  [P.Ember]: HitKind.Burn,
};

export function stepProjectiles(w: World, g: Geo, dt: number, out: Out): void {
  const list = w.projectiles;
  // Things launched while this runs (nothing today) would wait for the next tick.
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const p = list[i]!;
    if (p.life > 0) one(w, g, p, dt, out);
  }
  let j = 0;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (p.life > 0) list[j++] = p;
  }
  list.length = j;
}

function one(w: World, g: Geo, p: Projectile, dt: number, out: Out): void {
  p.life -= dt;
  p.age += dt;
  if (p.kind === P.Hook) return hook(w, g, p, dt, out);
  if (p.kind === P.Dragon) return dragon(w, g, p, dt, out);
  if (p.a === 1 && p.kind !== P.Bomb && p.kind !== P.Thrown) return;

  const s = SHOT[p.kind]!;
  const sdt = dt * DT;
  if (p.kind === P.Bomb) {
    p.a -= dt;
    if (p.a <= 0 || p.life <= 0) {
      p.life = 0;
      explode(w, out, p.x, p.y, BLAST.r, BLAST.dmg, p.owner);
      return;
    }
  }
  if (p.life <= 0) {
    if (p.kind === P.Thrown) land(w, p);
    return;
  }
  p.vy +=
    (p.kind === P.Thrown ? (THROWN[p.a]?.gravity ?? s.gravity) : s.gravity) *
    g.level.gravity *
    sdt;
  if (p.kind === P.Flame) {
    const d = Math.pow(FLAME.drag, dt);
    p.vx *= d;
    p.vy *= d;
  }

  // A tick can hold a couple of bounces.
  let left = 1;
  for (let hop = 0; hop < 3 && left > 0.001 && p.life > 0; hop++) {
    const x1 = p.x + p.vx * sdt * left;
    const y1 = p.y + p.vy * sdt * left;
    const ts = castStage(w, g, p.x, p.y, x1, y1, s.r);
    const seg = castI;
    let tb = ts;
    let body: PlayerState | undefined;
    for (const q of w.players) {
      if (!q.alive || p.hit & (1 << q.slot) || !canHit(p, q)) continue;
      const t = sweepBody(q, p.x, p.y, x1, y1, s.r);
      if (t < tb) {
        tb = t;
        body = q;
      }
    }
    const t = Math.min(1, tb);
    p.x += (x1 - p.x) * t;
    p.y += (y1 - p.y) * t;
    if (body) {
      if (!meetBody(w, p, body, out)) return;
      left *= 1 - t;
      continue;
    }
    if (ts > 1) break;
    left *= 1 - t;
    if (!meetInk(w, g, p, seg, dt, out)) return;
  }

  if (
    p.x < KILL.left ||
    p.x > KILL.right ||
    p.y > KILL.bottom ||
    p.y < KILL.top - 1200
  )
    p.life = 0;
}

function canHit(p: Projectile, q: PlayerState): boolean {
  if (q.slot !== p.owner) return true;
  if (p.kind === P.Bomb) return p.age > 24;
  return p.kind === P.Shuriken && p.b < SHURIKEN.bounces && p.age > 8;
}

/** Fraction of the path at which a circle touches a body, or 2. */
export function sweepBody(
  q: PlayerState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
): number {
  const m = BODY_R + r;
  if (
    Math.min(x0, x1) - m > q.x ||
    Math.max(x0, x1) + m < q.x ||
    Math.min(y0, y1) - m - SPINE > q.y ||
    Math.max(y0, y1) + m + SPINE < q.y
  )
    return 2;
  const len = Math.hypot(x1 - x0, y1 - y0);
  let s = 0;
  for (let i = 0; i < 24; i++) {
    const t = len > 0 ? s / len : 0;
    const d =
      pointToSpine(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, q.x, q.y) - m;
    if (d < 0.2) return t;
    s += d;
    if (s > len) return 2;
  }
  return 2;
}

/** Returns true if the projectile keeps flying. */
function meetBody(w: World, p: Projectile, q: PlayerState, out: Out): boolean {
  if (!vulnerable(w, q)) {
    p.hit |= 1 << q.slot;
    return true;
  }
  const s = SHOT[p.kind]!;
  if (p.kind === P.Bomb) {
    if (guardAgainst(q, p.vx, p.vy) === PARRIED) return reflect(w, p, q, out);
    p.life = 0;
    explode(w, out, p.x, p.y, BLAST.r, BLAST.dmg, p.owner);
    return false;
  }
  if (p.kind !== P.Flame && guardAgainst(q, p.vx, p.vy) === PARRIED) {
    hurt(w, out, q.slot, 0, KIND[p.kind]!, p.owner, p.vx, p.vy, 0, 0, p.x, p.y);
    return reflect(w, p, q, out);
  }
  p.hit |= 1 << q.slot;
  let dmg = s.dmg;
  let kb = s.kb;
  if (p.kind === P.Arrow || p.kind === P.Rain) dmg = p.b || dmg;
  if (p.kind === P.Arrow)
    kb =
      ARROW.kbMin +
      (s.kb - ARROW.kbMin) *
        Math.max(0, (dmg - ARROW.dmgMin) / (s.dmg - ARROW.dmgMin));
  if (p.kind === P.Thrown) {
    dmg = THROWN[p.a]?.dmg ?? dmg;
    kb = THROWN[p.a]?.kb ?? kb;
    if (p.a === W.Bakudan && p.b > 0) {
      // A whole bag of bombs.
      p.life = 0;
      explode(w, out, p.x, p.y, BLAST.r, BLAST.dmg, p.owner);
      return false;
    }
  }
  const armed = q.weapon !== W.None;
  const r = hurt(
    w,
    out,
    q.slot,
    dmg,
    KIND[p.kind]!,
    p.owner,
    p.vx,
    p.vy,
    kb,
    s.lift,
    p.x,
    p.y,
  );
  if (p.kind === P.Flame || p.kind === P.Ember) {
    if (r === HIT) ignite(w, out, q.slot, FLAME.burn, p.owner);
    p.life -= p.kind === P.Ember ? 999 : 6;
    return p.life > 0;
  }
  if (p.kind === P.Thrown) {
    if (r === HIT && armed) dropWeapon(w, q, p.vx * 0.2, -700);
    p.vx *= -0.18;
    p.vy = -420;
    land(w, p);
  }
  p.life = 0;
  return false;
}

function reflect(w: World, p: Projectile, q: PlayerState, out: Out): boolean {
  const v = Math.max(700, Math.hypot(p.vx, p.vy)) * GUARD.reflectSpeed;
  emit(w, out, Ev.Deflect, {
    a: p.owner,
    b: q.slot,
    k: p.kind,
    x: p.x,
    y: p.y,
    dx: Math.cos(q.aim),
    dy: Math.sin(q.aim),
  });
  p.vx = Math.cos(q.aim) * v;
  p.vy = Math.sin(q.aim) * v;
  p.owner = q.slot;
  p.hit = 0;
  p.age = 0;
  p.life = Math.max(p.life, SHOT[p.kind]!.life * 0.7);
  if (p.kind === P.Bomb) p.a = Math.max(p.a, 30);
  return true;
}

/** Returns true if the projectile keeps flying. */
function meetInk(
  w: World,
  g: Geo,
  p: Projectile,
  seg: number,
  dt: number,
  out: Out,
): boolean {
  const s = SHOT[p.kind]!;
  const stroke = cStroke[seg]!;
  const vn = p.vx * CAST.x + p.vy * CAST.y;
  switch (p.kind) {
    case P.Arrow:
    case P.Bolt:
    case P.Rain:
    case P.Ember:
      carveCast(w, out, s.carve);
      stick(w, g, p, stroke, out);
      return false;
    case P.Bullet:
      carveCast(w, out, s.carve);
      emit(w, out, Ev.Stick, {
        a: p.owner,
        k: p.kind,
        x: p.x,
        y: p.y,
        dx: CAST.x,
        dy: CAST.y,
      });
      p.life = 0;
      return false;
    case P.Shuriken:
      carveCast(w, out, s.carve);
      if (p.b <= 0) {
        stick(w, g, p, stroke, out);
        return false;
      }
      p.b--;
      p.hit = 0;
      p.vx = (p.vx - 2 * vn * CAST.x) * SHURIKEN.keep;
      p.vy = (p.vy - 2 * vn * CAST.y) * SHURIKEN.keep;
      emit(w, out, Ev.Bounce, {
        a: p.owner,
        k: p.kind,
        v: -vn,
        x: p.x,
        y: p.y,
        dx: CAST.x,
        dy: CAST.y,
      });
      return true;
    case P.Bomb: {
      const tx = -CAST.y;
      const ty = CAST.x;
      const vt =
        (p.vx * tx + p.vy * ty) *
        (vn < -120 ? BOMB.friction : Math.pow(0.93, dt));
      const out1 = vn < -120 ? -vn * BOMB.bounce : 0;
      p.vx = tx * vt + CAST.x * out1;
      p.vy = ty * vt + CAST.y * out1;
      // Lying on ink that moves, it goes along.
      drag(g, stroke, p.x, p.y);
      p.x += CAST.x * (CAST.depth + 0.1) + DRAG.x;
      p.y += CAST.y * (CAST.depth + 0.1) + DRAG.y;
      if (vn < -160)
        emit(w, out, Ev.Bounce, {
          a: p.owner,
          k: p.kind,
          v: -vn,
          x: p.x,
          y: p.y,
          dx: CAST.x,
          dy: CAST.y,
        });
      return true;
    }
    case P.Flame:
      carveCast(w, out, s.carve);
      // Fire runs along whatever it meets.
      p.vx = (p.vx - vn * CAST.x) * 0.8;
      p.vy = (p.vy - vn * CAST.y) * 0.8;
      p.x += CAST.x * 0.1;
      p.y += CAST.y * 0.1;
      p.life -= 3;
      return p.life > 0;
    case P.Thrown:
      carveCast(w, out, s.carve);
      if (p.a === W.Bakudan && p.b > 0) {
        p.life = 0;
        explode(w, out, p.x, p.y, BLAST.r, BLAST.dmg, p.owner);
        return false;
      }
      emit(w, out, Ev.Bounce, {
        a: p.owner,
        k: p.kind,
        v: -vn,
        x: p.x,
        y: p.y,
        dx: CAST.x,
        dy: CAST.y,
      });
      p.vx = (p.vx - 1.4 * vn * CAST.x) * 0.35;
      p.vy = (p.vy - 1.4 * vn * CAST.y) * 0.35 - 160;
      land(w, p);
      return false;
  }
  p.life = 0;
  return false;
}

/** Bury it in the stroke, in the stroke's own space, so that it rides along. */
function stick(
  w: World,
  g: Geo,
  p: Projectile,
  stroke: number,
  out: Out,
): void {
  emit(w, out, Ev.Stick, {
    a: p.owner,
    k: p.kind,
    x: p.x,
    y: p.y,
    dx: p.vx,
    dy: p.vy,
  });
  p.a = 1;
  p.life = stroke >= 0 ? ARROW.stuckLife : 45;
  p.stuck = stroke;
  if (stroke < 0) return;
  const pose = g.pose1[stroke]!;
  if (g.moves[stroke]) {
    invertPose(pose, p.x, p.y, pt);
    p.x = pt.x;
    p.y = pt.y;
    const c = Math.cos(-pose.rot);
    const s = Math.sin(-pose.rot);
    const vx = p.vx;
    p.vx = vx * c - p.vy * s;
    p.vy = vx * s + p.vy * c;
  }
  if (w.chunks[cSeg[castI]!] === 0) p.life = 1;
}

/** A thrown weapon has done its work: back to being a talisman, if there is anything left in it. */
function land(w: World, p: Projectile): void {
  p.life = 0;
  if (p.b > 0) spawnPickup(w, p.a, p.b, p.x, p.y, p.vx, p.vy);
}

// ---------------------------------------------------------------- chain

function hook(w: World, g: Geo, p: Projectile, dt: number, out: Out): void {
  const me = p.owner >= 0 ? w.players[p.owner]! : undefined;
  if (!me || !me.alive || p.life <= 0 || me.tumble > 0) {
    p.life = 0;
    return;
  }
  const sdt = dt * DT;
  if (p.a === 0) {
    const x1 = p.x + p.vx * sdt;
    const y1 = p.y + p.vy * sdt;
    const r = SHOT[P.Hook]!.r;
    const ts = castStage(w, g, p.x, p.y, x1, y1, r);
    const seg = castI;
    let tb = ts;
    let body: PlayerState | undefined;
    for (const q of w.players) {
      if (!q.alive || q === me || p.hit & (1 << q.slot)) continue;
      const t = sweepBody(q, p.x, p.y, x1, y1, r + 5);
      if (t < tb) {
        tb = t;
        body = q;
      }
    }
    const t = Math.min(1, tb);
    p.x += (x1 - p.x) * t;
    p.y += (y1 - p.y) * t;
    if (body) {
      if (!vulnerable(w, body)) {
        p.hit |= 1 << body.slot;
        return;
      }
      const res = hurt(
        w,
        out,
        body.slot,
        SHOT[P.Hook]!.dmg,
        HitKind.Hook,
        me.slot,
        p.vx,
        p.vy,
        0,
        0,
        p.x,
        p.y,
      );
      if (res === PARRIED) {
        // They pull on it instead.
        me.stun = Math.max(me.stun, 24);
        me.vx = -Math.sign(p.vx || 1) * -700;
        me.vy = -380;
        me.onGround = 0;
        p.life = 0;
        return;
      }
      if (res === BLOCKED || res === KILLED) {
        p.life = 0;
        return;
      }
      body.stun = Math.max(body.stun, HOOK.stun);
      p.a = 1;
      p.b = body.slot;
      p.life = HOOK.pullTicks;
      emit(w, out, Ev.Hook, { a: me.slot, b: body.slot, x: p.x, y: p.y });
    } else if (ts <= 1) {
      const stroke = cStroke[seg]!;
      emit(w, out, Ev.Hook, { a: me.slot, b: -1, x: p.x, y: p.y });
      p.a = 2;
      p.b = -1;
      p.life = HOOK.reelTicks;
      p.stuck = stroke;
      if (stroke >= 0 && g.moves[stroke]) {
        invertPose(g.pose1[stroke]!, p.x, p.y, pt);
        p.x = pt.x;
        p.y = pt.y;
      }
    }
    return;
  }

  if (p.a === 1) {
    const q = w.players[p.b];
    if (!q || !q.alive) {
      p.life = 0;
      return;
    }
    p.x = q.x;
    p.y = q.y - 8;
    const dx = me.x - q.x;
    const dy = me.y - 24 - q.y;
    const d = Math.hypot(dx, dy);
    if (d < HOOK.near) {
      q.vx *= HOOK.letGo * 0.6;
      q.vy = Math.min(q.vy * HOOK.letGo, -160);
      p.life = 0;
      return;
    }
    q.vx = (dx / d) * HOOK.pull;
    q.vy = (dy / d) * HOOK.pull - 90;
    q.onGround = 0;
    return;
  }

  // Reeling yourself in.
  let x = p.x;
  let y = p.y;
  if (p.stuck >= 0) {
    applyPose(g.pose1[p.stuck]!, p.x, p.y, pt);
    x = pt.x;
    y = pt.y;
  }
  const dx = x - me.x;
  const dy = y - me.y;
  const d = Math.hypot(dx, dy);
  if (d < HOOK.near * 0.75 || me.stun > 0) {
    p.life = 0;
    me.vx *= HOOK.letGo;
    me.vy = Math.min(me.vy * HOOK.letGo, -HOOK.hop * 0.6);
    return;
  }
  if (p.age > 6 && me.buttons & Btn.Jump && me.jumpBuf > 0) {
    // Let go with a hop and keep the swing.
    me.jumpBuf = 0;
    me.vy = Math.min(me.vy, 0) - HOOK.hop;
    p.life = 0;
    return;
  }
  me.vx = (dx / d) * HOOK.reel;
  me.vy = (dy / d) * HOOK.reel;
  me.onGround = 0;
  me.groundStroke = -1;
}

// ---------------------------------------------------------------- dragon

function dragon(w: World, g: Geo, p: Projectile, dt: number, out: Out): void {
  if (p.life <= 0) return;
  let q = p.b >= 0 ? w.players[p.b] : undefined;
  if (!q || !q.alive || p.hit & (1 << q.slot)) {
    q = undefined;
    let near = 1e9;
    for (const c of w.players) {
      if (!c.alive || c.slot === p.owner || p.hit & (1 << c.slot)) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < near) {
        near = d;
        q = c;
      }
    }
    p.b = q ? q.slot : -1;
  }
  if (q) {
    let da = Math.atan2(q.y - p.y, q.x - p.x) - p.a;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    // Slow to turn at first, so the one who called it is not the first to regret it.
    const turn = DRAGON.turn * dt * Math.min(1, 0.4 + p.age / DRAGON.ramp);
    p.a += Math.max(-turn, Math.min(turn, da));
  } else p.a += Math.sin(p.age * 0.05) * 0.03 * dt;
  const v =
    SHOT[P.Dragon]!.speed * Math.min(1, DRAGON.wake + p.age / DRAGON.ramp);
  // It never flies straight.
  const a = p.a + Math.sin(p.age * 0.16) * 0.34;
  p.vx = Math.cos(a) * v;
  p.vy = Math.sin(a) * v;
  const x0 = p.x;
  const y0 = p.y;
  p.x += p.vx * dt * DT;
  p.y += p.vy * dt * DT;

  const r = SHOT[P.Dragon]!.r;
  for (let c = 0; c < g.n; c++) {
    const hp = w.chunks[c]!;
    if (
      hp === 0 ||
      hp === 255 ||
      g.minX[c]! > p.x + r ||
      g.maxX[c]! < p.x - r ||
      g.minY[c]! > p.y + r ||
      g.maxY[c]! < p.y - r
    )
      continue;
    const mx = (g.ax[c]! + g.bx[c]!) / 2 - p.x;
    const my = (g.ay[c]! + g.by[c]!) / 2 - p.y;
    if (mx * mx + my * my < (r + 14) * (r + 14)) breakChunk(w, out, c);
  }
  const s = SHOT[P.Dragon]!;
  for (const c of w.players) {
    if (
      !c.alive ||
      p.hit & (1 << c.slot) ||
      (c.slot === p.owner && p.age < DRAGON.spare)
    )
      continue;
    if (sweepBody(c, x0, y0, p.x, p.y, r) > 1) continue;
    p.hit |= 1 << c.slot;
    hurt(
      w,
      out,
      c.slot,
      s.dmg,
      HitKind.Dragon,
      p.owner,
      p.vx,
      p.vy,
      s.kb,
      s.lift,
      c.x,
      c.y,
      true,
    );
  }
}
