/** What a pair of legs does with one tick of input. */
import { BODY_H, DT } from "../constants.ts";
import {
  Act,
  Btn,
  Ev,
  HitKind,
  Mat,
  Phase,
  W,
  type Input,
  type PlayerState,
  type World,
} from "../types.ts";
import { credit, emit, kill, type Out } from "./combat.ts";
import { drag, DRAG, FEET, type Geo } from "./geo.ts";
import { reachWall } from "./move.ts";
import { ATTACK_BUFFER, BURN, GUARD, MOVE, SLOWED } from "./tuning.ts";
import {
  attackLocked,
  QUEUED,
  QUEUED_THROW,
  REAL,
  stepHands,
} from "./weapons.ts";

const approach = (v: number, to: number, by: number): number =>
  v < to ? Math.min(to, v + by) : Math.max(to, v - by);

/** Everything a fighter decides this tick: velocities, guard, attacks. Movement itself comes later. */
export function control(
  w: World,
  g: Geo,
  p: PlayerState,
  inp: Input | undefined,
  dt: number,
  out: Out,
): void {
  const prev = p.buttons & REAL;
  const btn = inp ? inp.buttons & REAL : 0;
  const pressed = btn & ~prev;
  const released = prev & ~btn;
  let queued = p.buttons & (QUEUED | QUEUED_THROW);
  if (inp && Number.isFinite(inp.aim) && !attackLocked(p)) p.aim = inp.aim;
  const ca = Math.cos(p.aim);
  if (ca > 0.04) p.facing = 1;
  else if (ca < -0.04) p.facing = -1;

  p.lastHitT += dt;
  if (pressed & Btn.Jump) p.jumpBuf = MOVE.jumpBuffer;
  else p.jumpBuf = Math.max(0, p.jumpBuf - dt);
  if (
    pressed & Btn.Attack &&
    (p.freeze > 0 ||
      (Math.max(p.cool, p.stun) > 0 &&
        Math.max(p.cool, p.stun) <= ATTACK_BUFFER))
  )
    queued |= QUEUED;
  if (
    pressed & Btn.Throw &&
    p.weapon !== W.None &&
    (p.freeze > 0 || attackLocked(p))
  )
    queued |= QUEUED_THROW;
  p.buttons = btn | queued;

  if (w.phase === Phase.Intro) {
    p.buttons = btn;
    p.vx = 0;
    p.vy = p.onGround ? 0 : 240;
    return;
  }
  if (p.freeze > 0) {
    p.freeze = Math.max(0, p.freeze - dt);
    return;
  }

  const sdt = dt * DT;
  if (p.inv > 0) p.inv = Math.max(0, p.inv - dt);
  if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
  if (p.tumble > 0) p.tumble = Math.max(0, p.tumble - dt);
  if (p.onGround) p.groundT += dt;
  else {
    p.airT += dt;
    p.coyote = Math.max(0, p.coyote - dt);
  }
  if (p.burn > 0) smoulder(w, p, dt, out);
  if (!p.alive) return;

  const able = p.stun <= 0 && p.tumble <= 0;
  guard(p, btn, pressed, able, dt);

  // -------------------------------------------------------------- run

  const want = able ? (btn & Btn.Right ? 1 : 0) - (btn & Btn.Left ? 1 : 0) : 0;
  const lean = (btn & Btn.Right ? 1 : 0) - (btn & Btn.Left ? 1 : 0);
  const mat =
    p.onGround && p.groundStroke >= 0
      ? g.level.strokes[p.groundStroke]!.mat
      : 0;
  const ice = mat === Mat.Ice;
  let top = (p.weapon === W.None ? MOVE.runBare : MOVE.run) * slowed(p);
  if (p.onGround && p.tumble <= 0) {
    if (ice) top *= MOVE.iceRun / MOVE.run;
    const v = Math.hypot(p.vx, p.vy);
    let s = v * (p.vx < 0 ? -1 : 1);
    // The margin keeps somebody at exactly full speed on the same side of the line on every machine.
    const over = Math.abs(s) > top + 2;
    if (!able)
      s = approach(s, 0, (ice ? MOVE.iceFriction : MOVE.stunFriction) * sdt);
    else if (want === 0)
      s = approach(
        s,
        0,
        (ice
          ? MOVE.iceFriction
          : over
            ? MOVE.overGround * 1.6
            : MOVE.friction) * sdt,
      );
    else if (s * want < 0)
      s = approach(
        s,
        top * want,
        (ice ? MOVE.iceAccel * 1.4 : MOVE.turn) * sdt,
      );
    else if (over)
      s = approach(
        s,
        top * want,
        (ice ? MOVE.iceFriction : MOVE.overGround) * sdt,
      );
    else s = approach(s, top * want, (ice ? MOVE.iceAccel : MOVE.accel) * sdt);
    if (v > 1) {
      const k = Math.abs(s) / v;
      const flip = s * p.vx < 0 ? -1 : 1;
      p.vx *= k * flip;
      p.vy *= k * flip;
    } else {
      p.vx = s;
      p.vy = 0;
    }
  } else if (able) {
    const over = Math.abs(p.vx) > top + 2;
    if (want === 0)
      p.vx = approach(p.vx, 0, (over ? MOVE.overAir : MOVE.airFriction) * sdt);
    else if (p.vx * want < 0)
      p.vx = approach(p.vx, top * want, MOVE.airTurn * sdt);
    else if (over) p.vx = approach(p.vx, top * want, MOVE.overAir * sdt);
    else p.vx = approach(p.vx, top * want, MOVE.airAccel * sdt);
  } else {
    p.vx = approach(p.vx, 0, 120 * sdt);
    if (lean && p.vx * lean < MOVE.run * 0.6)
      p.vx += lean * MOVE.tumbleControl * sdt;
    if (p.onGround) p.vx = approach(p.vx, 0, MOVE.tumbleFriction * sdt);
  }

  // -------------------------------------------------------------- jump, drop, fall

  let jumped = false;
  if (able && p.jumpBuf > 0) {
    if (p.onGround || p.coyote > 0) {
      const held = btn & Btn.Jump;
      p.vy = -MOVE.jump * (held ? 1 : 0.68);
      if (p.onGround && p.groundStroke >= 0) {
        drag(g, p.groundStroke, p.x, p.y + FEET);
        p.vx += DRAG.x / sdt;
        p.vy += Math.min(0, DRAG.y / sdt);
      }
      jumped = true;
      emit(w, out, Ev.Jump, {
        a: p.slot,
        b: p.slot,
        x: p.x,
        y: p.y,
        dx: p.vx,
        dy: p.vy,
      });
    } else {
      const side = reachWall(w, g, p);
      if (side) {
        p.vx = -side * MOVE.wallX;
        p.vy = -MOVE.wallY;
        jumped = true;
        emit(w, out, Ev.WallJump, {
          a: p.slot,
          b: p.slot,
          x: p.x + side * 19,
          y: p.y,
          dx: -side,
          dy: -1,
        });
      }
    }
    if (jumped) {
      p.jumpBuf = 0;
      p.coyote = 0;
      p.onGround = 0;
      p.groundStroke = -1;
      p.wall = 0;
      p.airT = 0;
    }
  }
  if (
    !jumped &&
    released & Btn.Jump &&
    p.vy < 0 &&
    !p.onGround &&
    p.airT < 30 &&
    p.lastHitT > 30
  )
    p.vy *= MOVE.jumpCut;

  if (
    p.onGround &&
    mat === Mat.OneWay &&
    able &&
    btn & Btn.Down &&
    (pressed & Btn.Down || p.groundT > 12)
  ) {
    p.onGround = 0;
    p.groundStroke = -1;
    p.coyote = 0;
    p.airT = 0;
    p.y += MOVE.oneWaySlack + 3;
    p.vy = 180;
  }

  if (!p.onGround || p.tumble > 0) {
    let grav = MOVE.gravity * g.level.gravity;
    let cap: number = MOVE.maxFall;
    if (able) {
      if (btn & Btn.Down && !p.wall) {
        cap = MOVE.fastFall;
        grav *= MOVE.fastGravity;
      } else if (btn & Btn.Jump && Math.abs(p.vy) < MOVE.apexSpeed)
        grav *= MOVE.apexGravity;
    }
    const v = p.vy + grav * sdt;
    p.vy = p.vy > cap ? approach(p.vy, cap, grav * sdt) : Math.min(v, cap);
    if (able && p.wall && want === p.wall && p.vy > 0) {
      const slide =
        p.groundStroke < 0 && wallIsIce(g, p)
          ? MOVE.wallSlideIce
          : MOVE.wallSlide;
      if (p.vy > slide)
        p.vy = approach(p.vy, slide, (MOVE.wallGrip + grav) * sdt);
    }
  }

  stepHands(w, g, p, btn, pressed, dt, able, out);

  const sp = Math.hypot(p.vx, p.vy);
  if (sp > MOVE.maxSpeed) {
    p.vx *= MOVE.maxSpeed / sp;
    p.vy *= MOVE.maxSpeed / sp;
  }
}

function wallIsIce(g: Geo, p: PlayerState): boolean {
  for (const s of g.level.strokes) {
    if (s.mat !== Mat.Ice) continue;
    for (let i = 0; i < s.pts.length; i += 3) {
      if (
        Math.abs(s.pts[i]! - p.x) < 70 &&
        Math.abs(s.pts[i + 1]! - p.y) < BODY_H * 0.6
      )
        return true;
    }
  }
  return false;
}

function slowed(p: PlayerState): number {
  if (p.blockT > 0) return SLOWED.block;
  if (p.act === Act.Charge)
    return p.weapon === W.Yumi ? SLOWED.bow : SLOWED.thunder;
  if (p.act === Act.Flame) return SLOWED.flame;
  if (p.act === Act.Paint) return SLOWED.paint;
  return 1;
}

function guard(
  p: PlayerState,
  btn: number,
  pressed: number,
  able: boolean,
  dt: number,
): void {
  const up = able && btn & Btn.Block && !attackLocked(p);
  if (up && p.blockT > 0 && p.guard > 0) {
    p.blockT += dt;
    p.guard = Math.max(0, p.guard - GUARD.hold * dt);
  } else if (
    up &&
    p.blockT <= 0 &&
    (pressed & Btn.Block || p.guard > 0.25) &&
    p.guard > GUARD.raise
  ) {
    p.blockT = 0.01; // Up, but no time has passed: the parry window is a full GUARD.parryTicks.
    p.guard -= GUARD.raise;
    p.act = Act.None;
    p.actT = 99;
    p.charge = 0;
  } else {
    p.blockT = 0;
    p.guard = Math.min(1, p.guard + GUARD.regen * dt);
  }
}

function smoulder(w: World, p: PlayerState, dt: number, out: Out): void {
  const before = p.burn;
  p.burn = Math.max(0, p.burn - dt);
  if (p.inv > 0 || w.phase > Phase.Fight) return;
  p.hp -= BURN.perTick * dt;
  if (
    p.burnBy >= 0 &&
    p.burnBy !== p.slot &&
    (p.lastHitBy === p.burnBy || p.lastHitT > 60)
  ) {
    p.lastHitBy = p.burnBy;
    // Fresh enough for the blame, stale enough not to look like a blow that just landed.
    p.lastHitT = Math.min(p.lastHitT, 40);
  }
  if (p.hp <= 0)
    kill(
      w,
      out,
      p.slot,
      HitKind.Burn,
      p.burnBy >= 0 && p.burnBy !== p.slot ? p.burnBy : credit(p),
    );
  else if (
    Math.floor(before / BURN.eventEvery) !==
    Math.floor(p.burn / BURN.eventEvery)
  ) {
    emit(w, out, Ev.Hit, {
      a: p.burnBy,
      b: p.slot,
      k: HitKind.Burn,
      v: BURN.perTick * BURN.eventEvery,
      x: p.x,
      y: p.y,
      dx: p.vx,
      dy: p.vy,
    });
  }
}
