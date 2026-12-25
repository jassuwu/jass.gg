/**
 * Arms: a hand that chases the point it wants to hit, with a tremor that settles the longer it
 * stays on somebody, and a finger that knows each weapon's rhythm.
 */
import { BODY_R } from "../constants.ts";
import {
  ARROW,
  BOMB,
  DOKYU,
  FAN,
  HOOK,
  KICK,
  KICK_DRIVE,
  PAINT,
  PUNCH,
  SHOT,
  SLASH,
  TEPPO,
  THROWN,
  THRUST,
  THUNDER,
} from "../sim/tuning.ts";
import { Act, Btn, P, W, type PlayerState, type World } from "../types.ts";
import { copyBody, newBody, type Body } from "./body.ts";
import { nodePos } from "./graph.ts";
import type { Legs } from "./legs.ts";
import { Air, fly, newFate, newPlan, setPlan } from "./plan.ts";
import type { Persona, Skill } from "./persona.ts";
import type { Seen } from "./sense.ts";

export interface Arms {
  aim: number;
  /** Tremor, a slow random walk in -1..1. */
  shake: number;
  shakeV: number;
  /** Ticks spent on the current target. */
  onIt: number;
  who: number;
  /** Ticks left to keep attack held, and to keep it released. */
  press: number;
  rest: number;
  /** Ticks attack has been held (bow, thunder, bursts). */
  held: number;
  /** Draw at which to let the arrow go. */
  draw: number;
  burst: number;
  guard: number;
  guardAim: number;
  /** Throw the weapon at the next good moment. */
  toss: number;
  /** Search for a shove that ends on solid ground: next candidate, and the angle found (NaN = none). */
  resI: number;
  resA: number;
}

export const newArms = (): Arms => ({
  aim: 0,
  shake: 0,
  shakeV: 0,
  onIt: 0,
  who: -1,
  press: 0,
  rest: 0,
  held: 0,
  draw: 0.8,
  burst: 0,
  guard: 0,
  guardAim: 0,
  toss: 0,
  resI: 0,
  resA: NaN,
});

/** Distances between body centres at which each weapon is at home. */
export interface Range {
  near: number;
  best: number;
  far: number;
  /** Fight on foot, toe to toe. */
  close: boolean;
}
const reachOf = (r: number, s = 0) => r + s + BODY_R;
export const RANGE: Record<number, Range> = {
  [W.None]: {
    near: 0,
    best: reachOf(PUNCH[0].reach) - 8,
    far: reachOf(PUNCH[0].reach, 8),
    close: true,
  },
  [W.Katana]: {
    near: 0,
    best: reachOf(SLASH[0].reach) - 16,
    far: reachOf(SLASH[0].reach) + 4,
    close: true,
  },
  [W.Yari]: {
    near: 70,
    best: reachOf(THRUST.reach) - 22,
    far: reachOf(THRUST.reach) + 12,
    close: true,
  },
  [W.Yumi]: { near: 240, best: 560, far: 1250, close: false },
  [W.Teppo]: { near: 130, best: 380, far: 1100, close: false },
  [W.Dokyu]: { near: 120, best: 330, far: 720, close: false },
  [W.Shuriken]: { near: 90, best: 300, far: 620, close: false },
  [W.Bakudan]: { near: 230, best: 360, far: 560, close: false },
  [W.Kaze]: { near: 0, best: 170, far: FAN.range * 0.82, close: true },
  [W.Hi]: { near: 0, best: 130, far: 205, close: true },
  [W.Kaminari]: { near: 150, best: 520, far: THUNDER.range - 60, close: false },
  [W.Kusari]: { near: 130, best: 380, far: 590, close: false },
  [W.Fude]: { near: 90, best: 170, far: 320, close: false },
  [W.Ryu]: { near: 200, best: 520, far: 1500, close: false },
};

const wrap = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const angleDiff = (a: number, b: number): number => wrap(a - b);

/** Everything the arms need from the mind this tick. */
export interface Intent {
  /** Slot to hurt, or -1. */
  foe: number;
  /** The foe as last perceived. */
  seen: Seen;
  /** Clear line to the foe, as of the last look. */
  los: boolean;
  /** Second foe close to the first. */
  crowd: number;
  /** Keep the trigger alone (gloating, hiding, hesitating). */
  peace: boolean;
  /** Where to look when there is nobody to hit. */
  gaze: number;
}

const probe = newPlan();
const body = newBody();
const fate = newFate();
export const debug = { why: "" };

/** Would being shoved by (dvx, dvy) right now end in a fall? */
function shoveSafe(L: Legs, w: World, dvx: number, dvy: number): boolean {
  copyBody(body, L.me);
  body.vx += dvx;
  body.vy += dvy;
  if (dvy < -50) body.ground = 0;
  setPlan(probe, 0, 0, 0, Air.Home, 0, 1, L.me.x, L.me.y);
  L.env.t = w.levelT;
  fly(probe, 5, body, L.env, 90, fate);
  return fate.dead === 0;
}

/** Launch angle to drop something on (dx, dy). NaN when out of reach. */
export function lob(
  dx: number,
  dy: number,
  speed: number,
  g: number,
  high: boolean,
): number {
  if (g <= 0) return Math.atan2(dy, dx);
  const x = Math.abs(dx) || 1;
  const v2 = speed * speed;
  // y is down: solve for tan(theta) with theta measured upwards.
  const up = -dy;
  const disc = v2 * v2 - g * (g * x * x + 2 * up * v2);
  if (disc < 0) return NaN;
  const t = (v2 + (high ? 1 : -1) * Math.sqrt(disc)) / (g * x);
  const th = Math.atan(t);
  return dx >= 0 ? -th : Math.PI + th;
}

/** Where the foe will be in `t` ticks, as far as this bot is able to guess. */
let px = 0;
let py = 0;
function predict(s: Seen, t: number, lead: number): void {
  const k = (t * lead) / 60;
  px = s.x + s.vx * k;
  py = s.y;
  if (!s.ground) py += s.vy * k + 0.5 * 2700 * k * k * 0.8;
  if (py > s.y + 160) py = s.y + 160;
}

export function armsTick(
  A: Arms,
  w: World,
  p: PlayerState,
  L: Legs,
  it: Intent,
  sk: Skill,
  who: Persona,
  rand: () => number,
): number {
  if (A.rest > 0) A.rest--;
  // Tremor.
  A.shakeV += (rand() - 0.5) * 0.16 - A.shake * 0.02 - A.shakeV * 0.12;
  A.shake += A.shakeV;
  if (A.shake > 1.6) A.shake = 1.6;
  else if (A.shake < -1.6) A.shake = -1.6;

  if (p.freeze > 0) return A.press > 0 || A.held > 0 ? Btn.Attack : 0;
  if (p.stun > 0 || p.tumble > 0) {
    A.press = A.held = A.burst = A.guard = 0;
    return 0;
  }

  // Falling to certain death beats every other concern.
  if (L.doomed && !p.onGround) {
    const b = save(A, w, p, L, sk);
    if (b >= 0) return b;
  } else {
    A.resI = 0;
    A.resA = NaN;
  }

  if (A.guard > 0) {
    A.guard--;
    A.held = 0;
    turn(A, A.guardAim, sk.turn * 1.6);
    return Btn.Block;
  }

  const s = it.seen;
  if (it.foe < 0 || !s.alive) {
    A.onIt = 0;
    A.who = -1;
    turn(A, it.gaze, 0.09);
    // Let go of a drawn bow rather than holding it for ever.
    if (A.held > 0 && ++A.held < 90 && p.weapon === W.Yumi) return Btn.Attack;
    A.held = 0;
    return 0;
  }
  if (A.who !== it.foe) {
    A.who = it.foe;
    A.onIt = 0;
  }
  A.onIt++;

  const dx0 = s.x - p.x;
  const dy0 = s.y - p.y;
  const d0 = Math.sqrt(dx0 * dx0 + dy0 * dy0) || 1;
  // Fast movers and long gaps are hard to stay on.
  if ((Math.abs(s.vx) > 500 || Math.abs(s.vy) > 700) && A.onIt > 6)
    A.onIt -= 0.9;

  const R = RANGE[p.weapon] ?? RANGE[W.None];
  const dry = p.weapon !== W.None && p.ammo <= 0;
  let want = Math.atan2(dy0, dx0);
  /** Ready to pull, if the hand is on target. */
  let go = false;
  /** How far off the hand may be, as a half-width at the target. */
  let slack = 34;
  let hold = 0;
  let gap = 8;
  const peace = it.peace;

  if (dry || A.toss > 0) {
    if (A.toss > 0) A.toss--;
    const T = THROWN[p.weapon] ?? SHOT[P.Thrown];
    predict(s, sk.react + (d0 / T.speed) * 60, sk.lead);
    const a = lob(px - p.x, py - p.y, T.speed, T.gravity, false);
    if (!Number.isNaN(a)) want = a;
    go = it.los && d0 < 620 && !peace;
    aimAt(A, want, sk, d0);
    if (go && onLine(A, want, d0, 46) && A.rest <= 0) {
      A.rest = 20;
      A.toss = 0;
      A.held = 0;
      return dry && rand() < 0.5 ? Btn.Attack : Btn.Throw;
    }
    // Nobody in sight: a dry weapon is only in the way of the next one.
    if (dry && A.rest <= 0 && (A.onIt > 100 || !it.los) && rand() < 0.02) {
      A.rest = 20;
      return Btn.Throw;
    }
    if (dry) return 0;
  }

  switch (p.weapon) {
    case W.None: {
      predict(s, sk.react + 4, sk.lead);
      const dx = px - p.x;
      const dy = py - p.y;
      const d = Math.hypot(dx, dy);
      want = Math.atan2(dy, dx);
      if (p.onGround) {
        go = d < R.far * sk.greedShot && Math.abs(dy) < 75;
        slack = 60;
        gap = 11 + sk.lull * rand() * 0.6;
      } else {
        // Drop-kick: throws the whole body, so look before leaping.
        const reach = KICK.reach + BODY_R + 95;
        go = d < reach && (L.planT < 0 || p.airT > 5);
        slack = 60;
        gap = 24;
        if (go && A.rest <= 0 && !peace) {
          const c = Math.cos(A.aim);
          const sn = Math.sin(A.aim);
          if (!shoveSafe(L, w, c * 430, sn > 0 ? sn * 760 : sn * 260))
            go = false;
        }
      }
      break;
    }
    case W.Katana:
    case W.Yari: {
      const m = p.weapon === W.Katana ? SLASH[0] : THRUST;
      predict(s, sk.react + m.from, sk.lead);
      const dx = px - p.x;
      const dy = py - p.y;
      const d = Math.hypot(dx, dy);
      want = Math.atan2(dy, dx);
      const lunge = (m.lunge * (m.from + 2)) / 60;
      go = d < R.far * sk.greedShot + lunge * 0.8;
      slack = p.weapon === W.Katana ? 90 : 38;
      gap = m.cool + sk.lull * (0.3 + rand());
      if (go && A.rest <= 0 && p.onGround && d > 90 && who.fury < 1.5) {
        const dir = Math.cos(A.aim) > 0 ? 1 : -1;
        if (
          L.node >= 0 &&
          (dir > 0 ? L.nav.roomR : L.nav.roomL)[L.node] < 130 &&
          !shoveSafe(L, w, Math.cos(A.aim) * m.lunge, 0)
        )
          go = false;
      }
      // The best throw in the game, kept for people who are running or out of reach.
      if (
        p.weapon === W.Yari &&
        it.los &&
        d > 260 &&
        d < 620 &&
        (p.ammo <= 2 || rand() < 0.004 + who.flair * 0.008)
      )
        A.toss = 40;
      break;
    }
    case W.Yumi: {
      const ch = Math.max(0.15, p.charge);
      const sp =
        ARROW.speedMin +
        (SHOT[P.Arrow].speed - ARROW.speedMin) *
          (A.held ? Math.max(ch, A.draw * 0.8) : 0.8);
      for (let i = 0; i < 2; i++) {
        predict(
          s,
          sk.react +
            (i ? (Math.hypot(px - p.x, py - p.y) / sp) * 60 : (d0 / sp) * 60),
          sk.lead,
        );
      }
      const a = lob(px - p.x, py - p.y, sp, SHOT[P.Arrow].gravity, false);
      want = Number.isNaN(a) ? Math.atan2(py - p.y - 120, px - p.x) : a;
      aimAt(A, want, sk, d0);
      if (A.rest > 0 || (peace && !A.held)) return 0;
      if (!A.held) {
        if (!it.los && rand() > 0.02) return 0;
        A.held = 1;
        const quick = d0 < 260 ? 0.35 : 0.7;
        A.draw = Math.min(1, quick + rand() * 0.35 + who.calm * 0.15);
        return Btn.Attack;
      }
      A.held++;
      const ready =
        p.charge >= A.draw - 0.02 && it.los && onLine(A, want, d0, 40);
      const panic = d0 < 150 && p.charge > 0.25;
      if (ready || panic || A.held > 130) {
        A.held = 0;
        A.rest = 4 + ARROW.cool * 0.5 + sk.lull * rand();
        return 0;
      }
      return Btn.Attack;
    }
    case W.Teppo: {
      predict(s, sk.react + (d0 / SHOT[P.Bullet].speed) * 60, sk.lead);
      want = Math.atan2(py - p.y, px - p.x);
      go = it.los && d0 < R.far && A.onIt > sk.settle * (0.4 + who.calm * 0.8);
      slack = 26;
      gap = TEPPO.cool + sk.lull * rand();
      if (go && A.rest <= 0 && onLine(A, want, d0, slack)) {
        const safe = shoveSafe(
          L,
          w,
          -Math.cos(A.aim) * TEPPO.recoil,
          -Math.sin(A.aim) * TEPPO.recoil - TEPPO.recoilLift,
        );
        // The brave pull the trigger anyway. Sometimes it is the last thing they do.
        if (!safe && rand() > 0.012 * who.fury) go = false;
      }
      break;
    }
    case W.Dokyu: {
      predict(s, sk.react + (d0 / SHOT[P.Bolt].speed) * 60, sk.lead);
      const a = lob(
        px - p.x,
        py - p.y,
        SHOT[P.Bolt].speed,
        SHOT[P.Bolt].gravity,
        false,
      );
      if (!Number.isNaN(a)) want = a;
      go = it.los && d0 < R.far;
      slack = 60;
      aimAt(A, want, sk, d0);
      if (peace) return 0;
      if (A.burst > 0) {
        A.burst--;
        if (!it.los && rand() < 0.2) A.burst = 0;
        return Btn.Attack;
      }
      if (go && A.rest <= 0 && onLine(A, want, d0, slack)) {
        A.burst = Math.round(DOKYU.every * (2 + rand() * 5));
        A.rest = A.burst + 8 + sk.lull * rand();
        return Btn.Attack;
      }
      return 0;
    }
    case W.Shuriken: {
      const S = SHOT[P.Shuriken];
      predict(s, sk.react + (d0 / S.speed) * 60, sk.lead);
      const a = lob(px - p.x, py - p.y, S.speed, S.gravity, false);
      if (!Number.isNaN(a)) want = a;
      go = it.los && d0 < R.far * sk.greedShot;
      slack = 60;
      gap = 17 + sk.lull * (0.4 + rand());
      break;
    }
    case W.Bakudan: {
      const S = SHOT[P.Bomb];
      predict(s, sk.react + (d0 / S.speed) * 60, sk.lead);
      const ty = py + 30; // the ground under them
      const a = lob(
        px - p.x,
        ty - p.y,
        S.speed,
        S.gravity,
        it.crowd > 0 || !it.los,
      );
      if (Number.isNaN(a)) {
        want = dx0 > 0 ? -0.8 : -2.34;
        go = false;
      } else {
        want = a;
        go = d0 > R.near * (0.55 + sk.react * 0.0) && d0 < R.far;
        // Beginners forget how big the blast is.
        if (sk.daze > 0.12 && d0 > 110) go = true;
      }
      if (go && dy0 < -260 && !it.los) go = false;
      slack = 70;
      gap = BOMB.cool + 24 + sk.lull * rand();
      break;
    }
    case W.Kaze: {
      predict(s, sk.react + 3, sk.lead);
      const d = Math.hypot(px - p.x, py - p.y);
      // A little under them: people go further when lifted.
      want = Math.atan2(py - p.y + d * 0.12, px - p.x);
      go = d < R.far * sk.greedShot && it.los;
      slack = 80;
      gap = FAN.cool + sk.lull * rand();
      if (
        go &&
        A.rest <= 0 &&
        !shoveSafe(
          L,
          w,
          -Math.cos(A.aim) * FAN.recoil,
          -Math.sin(A.aim) * FAN.recoil,
        )
      )
        go = false;
      break;
    }
    case W.Hi: {
      predict(s, sk.react + 6, sk.lead);
      want = Math.atan2(py - p.y, px - p.x);
      go = d0 < R.far * sk.greedShot && it.los;
      aimAt(A, want, sk, d0);
      if (go && !peace && onLine(A, want, d0, 70))
        A.burst = Math.max(A.burst, 12);
      if (A.burst > 0) {
        A.burst--;
        return Btn.Attack;
      }
      return 0;
    }
    case W.Kaminari: {
      predict(s, sk.react * 0.8, sk.lead);
      want = Math.atan2(py - p.y, px - p.x);
      aimAt(A, want, sk, d0);
      if (peace && !A.held) return 0;
      if (A.held > 0) {
        A.held++;
        const full = p.charge >= 0.98 || A.held > THUNDER.charge + 4;
        if (
          (full && it.los && onLine(A, want, d0, 30)) ||
          A.held > THUNDER.charge + 60
        ) {
          A.held = 0;
          A.rest = THUNDER.cool + sk.lull * rand();
          return 0;
        }
        return Btn.Attack;
      }
      if (A.rest <= 0 && it.los && d0 < R.far) {
        A.held = 1;
        return Btn.Attack;
      }
      return 0;
    }
    case W.Kusari: {
      predict(s, sk.react + (d0 / SHOT[P.Hook].speed) * 60, sk.lead);
      want = Math.atan2(py - p.y, px - p.x);
      const d = Math.hypot(px - p.x, py - p.y);
      go =
        it.los &&
        d > 90 &&
        d < (SHOT[P.Hook].speed * SHOT[P.Hook].life) / 60 - 30;
      slack = 30;
      gap = HOOK.cool + sk.lull * rand();
      break;
    }
    case W.Fude: {
      // The wet tip shoves people as it reaches out: poke, let it pass through them, pull back, again.
      aimAt(A, want, sk, d0);
      if (p.act === Act.Paint && p.buttons & Btn.Attack) {
        if (PAINT.near + (PAINT.far - PAINT.near) * p.charge < d0 + 34)
          return Btn.Attack;
        A.rest = 4 + rand() * sk.react * 0.5;
        return 0;
      }
      return p.ammo > 0 &&
        it.los &&
        !peace &&
        A.rest <= 0 &&
        d0 > 70 &&
        d0 < PAINT.far + 10 &&
        onLine(A, want, d0, 34)
        ? Btn.Attack
        : 0;
    }
    case W.Ryu: {
      go = d0 > 170 || A.onIt > 120;
      slack = 400;
      gap = 40;
      break;
    }
  }

  aimAt(A, want, sk, d0);
  if (A.press > 0) {
    A.press--;
    return Btn.Attack;
  }
  if (go && !peace && A.rest <= 0 && onLine(A, want, d0, slack)) {
    A.press = hold || 1;
    A.rest = gap;
    return Btn.Attack;
  }
  return 0;
}

function turn(A: Arms, want: number, max: number): void {
  const d = wrap(want - A.aim);
  const step = d * 0.34;
  A.aim = wrap(A.aim + (step > max ? max : step < -max ? -max : step));
}

function aimAt(A: Arms, want: number, sk: Skill, d: number): void {
  const amp =
    sk.aimFine + (sk.aimWild - sk.aimFine) * Math.exp(-A.onIt / sk.settle);
  // Point blank, a hand's tremor in radians is the same but nobody misses a wall.
  turn(A, want + A.shake * amp * (d < 130 ? 0.6 : 1), sk.turn);
}

/** Does the bot believe it is on target? It cannot feel its own tremor, only see the rough line. */
function onLine(A: Arms, want: number, d: number, half: number): boolean {
  const off = Math.abs(wrap(want - A.aim));
  return off < Math.max(0.05, Math.atan2(half, d)) + 0.02;
}

/** What pulling the trigger at this angle does to a falling body. Mirrors sim/weapons.ts. */
function shove(weapon: number, a: number, b: Body): boolean {
  const ax = Math.cos(a);
  const ay = Math.sin(a);
  switch (weapon) {
    case W.None: {
      const vx = ax * KICK_DRIVE.x;
      b.vx =
        b.vx * vx > 0 && Math.abs(b.vx) > Math.abs(vx) ? b.vx : b.vx * 0.3 + vx;
      b.vy = Math.min(b.vy, Math.max(-1, ay * 1.5) * KICK_DRIVE.up);
      return true;
    }
    case W.Yari: {
      const d = ax < 0 ? -1 : 1;
      const v = THRUST.lunge * Math.min(1, Math.abs(ax) * 1.3);
      if (b.vx * d < v) b.vx = b.vx * d < 0 ? b.vx * 0.3 + d * v * 0.8 : d * v;
      b.vy = Math.max(-520, b.vy + ay * THRUST.lunge * 0.7);
      return true;
    }
    case W.Teppo:
      kickback(b, ax, ay, TEPPO.recoil, TEPPO.recoilLift);
      return true;
    case W.Kaze:
      kickback(b, ax, ay, FAN.recoil, 60);
      return true;
  }
  return false;
}
function kickback(
  b: Body,
  ax: number,
  ay: number,
  v: number,
  lift: number,
): void {
  b.vx = b.vx * 0.4 - ax * v;
  b.vy = Math.min(b.vy, 0) * 0.4 - ay * v - lift * (1 - Math.max(0, -ay));
}

/** Does shoving off at this angle, now, lead back to solid ground near (x, y)? */
function rescues(
  w: World,
  p: PlayerState,
  L: Legs,
  a: number,
  x: number,
  y: number,
): boolean {
  copyBody(body, L.me);
  if (!shove(p.weapon, a, body)) return false;
  if (y < p.y - 40)
    setPlan(probe, 0, x > p.x ? 1 : -1, 0, Air.Climb, 0, 1, x, y);
  else setPlan(probe, 0, 0, 0, Air.Home, 0, 1, x, y);
  L.env.t = w.levelT;
  fly(probe, 5, body, L.env, 130, fate);
  return fate.land === 1 && fate.dead === 0;
}

/** Up and across, for things that throw you forwards; the mirror image for recoil. */
const LIFTS = [-0.75, -1.15, -0.4, -1.45, -0.1];

/**
 * Nothing the legs know will save us. Use what is in the hands: a kick, recoil, wind, a chain or a
 * brush. Returns buttons, or -1 when the hands cannot help.
 */
function save(A: Arms, w: World, p: PlayerState, L: Legs, sk: Skill): number {
  const nav = L.nav;
  const bare = p.weapon === W.None;
  if (!bare && p.ammo <= 0) return -1;
  // Beginners need a moment to realise what is happening.
  if (p.airT < 2 + sk.react * 0.5 || sk.daze > 0.25) return -1;
  // Closest spot that is still there.
  let bx = NaN;
  let by = NaN;
  let bd = Infinity;
  for (let i = 0; i < nav.n; i += 2) {
    if (!w.chunks[nav.seg[i]] || L.risk[i] === Infinity) continue;
    const q = nodePos(nav, i, w.levelT + 20);
    const d = Math.abs(q.x - p.x) + Math.abs(q.y - p.y) * 0.8;
    if (d < bd) {
      bd = d;
      bx = q.x;
      by = q.y;
    }
  }
  if (Number.isNaN(bx)) return -1;
  const side = bx > p.x ? 1 : -1;
  const fast = Math.max(0.35, sk.turn * 1.8);
  switch (p.weapon) {
    case W.Fude: {
      const a = Math.atan2(150, p.vx * 0.12 + side * 40);
      turn(A, a, fast);
      return Math.abs(wrap(a - A.aim)) < 0.5 ? Btn.Attack : 0;
    }
    case W.Dokyu: {
      // Firing down cancels gravity, not the speed already gathered: fine if that is enough to glide home.
      copyBody(body, L.me);
      setPlan(probe, 0, 0, 0, Air.Home, 0, 1, bx, by);
      const g = L.env.grav;
      L.env.grav = 0.12;
      L.env.t = w.levelT;
      fly(probe, 5, body, L.env, Math.min(110, p.ammo * DOKYU.every), fate);
      L.env.grav = g;
      if (!fate.land || fate.dead) return drop(A, w, p, L, bx, by);
      const a = Math.PI / 2 + side * 0.15;
      turn(A, a, 0.6);
      L.glide = bx;
      return Math.abs(wrap(a - A.aim)) < 0.5 ? Btn.Attack : 0;
    }
    case W.Kusari: {
      const a = Math.atan2(by + 60 - p.y, bx - p.x);
      turn(A, a, fast);
      if (Math.abs(wrap(a - A.aim)) < 0.12 && A.rest <= 0) {
        A.rest = 30;
        return Btn.Attack;
      }
      return 0;
    }
    case W.None:
    case W.Yari:
    case W.Teppo:
    case W.Kaze: {
      if (p.cool > 3) return 0;
      const back = p.weapon === W.Teppo || p.weapon === W.Kaze;
      if (Number.isNaN(A.resA)) {
        for (let k = 0; k < 2; k++) {
          const l = LIFTS[A.resI++ % LIFTS.length];
          let a = side > 0 ? l : Math.PI - l;
          if (back) a += Math.PI;
          if (rescues(w, p, L, a, bx, by)) {
            A.resA = wrap(a);
            break;
          }
        }
        if (Number.isNaN(A.resA)) {
          if (bare || A.resI < LIFTS.length * 2) return -1;
          if (!back) return drop(A, w, p, L, bx, by);
          // Out of clean solutions: blast downwards and hope.
          A.resA = Math.PI / 2 - side * 0.6 + (p.vy > 700 ? side * 0.3 : 0);
          turn(A, A.resA, fast);
          const on =
            Math.abs(wrap(A.resA - A.aim)) < 0.3 &&
            p.vy > 60 &&
            p.cool <= 0 &&
            !(p.buttons & Btn.Attack);
          A.resA = NaN;
          return on ? Btn.Attack : 0;
        }
      }
      turn(A, A.resA, fast);
      if (Math.abs(wrap(A.resA - A.aim)) > 0.2 || p.cool > 0) return 0;
      if (!rescues(w, p, L, A.aim, bx, by)) {
        A.resA = NaN;
        return 0;
      }
      A.resA = NaN;
      A.rest = 6;
      // A trigger already held does not count as a pull.
      return p.buttons & Btn.Attack ? 0 : Btn.Attack;
    }
  }
  return drop(A, w, p, L, bx, by);
}

/** What is in the hands is no help, but empty hands can kick. Get rid of it if a kick would do. */
function drop(
  A: Arms,
  w: World,
  p: PlayerState,
  L: Legs,
  x: number,
  y: number,
): number {
  if (A.rest > 0) return -1;
  const held = p.weapon;
  copyBody(body, L.me);
  // The throw itself takes a dozen ticks of falling.
  body.vy = Math.min(1500, body.vy + 480);
  const l = LIFTS[A.resI++ % LIFTS.length];
  shove(W.None, x > p.x ? l : Math.PI - l, body);
  if (y < p.y - 40)
    setPlan(probe, 0, x > p.x ? 1 : -1, 0, Air.Climb, 0, 1, x, y);
  else setPlan(probe, 0, 0, 0, Air.Home, 0, 1, x, y);
  L.env.t = w.levelT;
  fly(probe, 5, body, L.env, 130, fate);
  if (!fate.land || fate.dead || held === W.None) return -1;
  A.rest = 8;
  return Btn.Throw;
}
