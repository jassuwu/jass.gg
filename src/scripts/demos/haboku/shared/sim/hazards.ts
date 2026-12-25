/**
 * What the stage itself does to people. Tuning lives in each level's HazardDef.params (ticks, world units):
 *
 *  Sea     y                      ink sea at a fixed height
 *  Flood   low high step          surface swings between low and high; high climbs by `step` each cycle
 *          first rise hold fall rest    ticks: before the first flood, then the length of each part of a cycle
 *  Rain    first every width count      a volley of `count` arrows over `width`, near somebody
 *  Wind    first calm blow accel  a gust from a random side
 *  Storm   first every crown      lightning at somebody's feet; crown 1 = whoever stands highest
 *  Embers  first every flare burst      sparks one by one, and every `flare` ticks a fountain of `burst`
 *
 * hz[0] belongs to Sea and Flood, hz[1..7] to whichever of the others the level has: one sea and one
 * weather per stage. Everything that hurts is announced WARN ticks ahead with Ev.Telegraph, or is slow
 * enough to see coming.
 */
import { ARENA_W, DT } from "../constants.ts";
import { Hz, type HazardDef, type LevelDef } from "../levels/types.ts";
import {
  Ev,
  HitKind,
  P,
  Phase,
  type PlayerState,
  type SimEvent,
  type World,
} from "../types.ts";
import {
  credit,
  emit,
  kill,
  shoot,
  strike,
  vulnerable,
  type Out,
} from "./combat.ts";
import { roll } from "./world.ts";

/** Ticks between the warning and the thing. The stage painter draws the omen over exactly this long. */
const WARN = 60;
/** A body this far under the surface is gone; until then it can still jump out. */
const DROWN_AT = 10;

export function initHazards(w: World, level: LevelDef): void {
  for (const h of level.hazards) {
    const p = h.params;
    if (h.type === Hz.Sea) w.hz[0] = p.y!;
    else if (h.type === Hz.Flood) w.hz[0] = p.low!;
    else if (h.type === Hz.Wind) w.hz[2] = p.first!;
    else w.hz[1] = p.first!;
    if (h.type === Hz.Embers) w.hz[2] = p.flare!;
  }
}

export function stepHazards(
  w: World,
  level: LevelDef,
  dt: number,
  out?: SimEvent[],
): void {
  for (const h of level.hazards) {
    switch (h.type) {
      case Hz.Sea:
        sea(w, dt, out);
        break;
      case Hz.Flood:
        w.hz[0] = tide(h.params, w.levelT);
        sea(w, dt, out);
        break;
      case Hz.Rain:
        rain(w, h, dt, out);
        break;
      case Hz.Wind:
        wind(w, h, dt, out);
        break;
      case Hz.Storm:
        storm(w, h, dt, out);
        break;
      case Hz.Embers:
        embers(w, h, dt, out);
        break;
    }
  }
}

/** Weather only comes while people are fighting under it. */
const live = (w: World): boolean =>
  w.phase === Phase.Fight || w.phase === Phase.Lobby;

/** The more of the round has gone, the less patience the sky has. */
const haste = (w: World): number => Math.max(0.55, 1 - w.levelT / 6000);

/** Somebody alive, picked by the world's dice. */
function anyone(w: World): PlayerState | undefined {
  let n = 0;
  for (const p of w.players) n += p.alive;
  if (!n) return undefined;
  let k = Math.floor(roll(w) * n);
  for (const p of w.players) if (p.alive && k-- === 0) return p;
  return undefined;
}

// ---------------------------------------------------------------- ink sea

/** Height of the flood at levelT. A pure function of time, so a rewound client always agrees. */
function tide(p: Record<string, number>, t: number): number {
  t -= p.first!;
  if (t <= 0) return p.low!;
  const cycle = p.rise! + p.hold! + p.fall! + p.rest!;
  const n = Math.floor(t / cycle);
  t -= n * cycle;
  const top = p.high! - p.step! * n;
  let f = 1;
  if (t < p.rise!) f = t / p.rise!;
  else if (t < p.rise! + p.hold!) f = 1;
  else if (t < p.rise! + p.hold! + p.fall!)
    f = 1 - (t - p.rise! - p.hold!) / p.fall!;
  else f = 0;
  return p.low! + (top - p.low!) * f * f * (3 - 2 * f);
}

function sea(w: World, dt: number, out: Out): void {
  const y = w.hz[0]!;
  for (const p of w.players) {
    if (!p.alive || p.y < y + DROWN_AT || !vulnerable(w, p)) continue;
    emit(w, out, Ev.Splash, { b: p.slot, x: p.x, y, v: p.vy });
    kill(w, out, p.slot, HitKind.Drown, credit(p));
  }
  const s = dt * DT;
  for (const q of w.projectiles) {
    if (q.y < y || q.life <= 0 || q.kind === P.Dragon || q.kind === P.Hook)
      continue;
    // Only what comes through the surface makes a splash; a rising flood swallows quietly.
    if (q.stuck < 0 && q.y - q.vy * s <= y + 2)
      emit(w, out, Ev.Splash, { x: q.x, y, v: q.vy });
    if (q.stuck < 0) q.life = 0;
  }
  for (const k of w.pickups) {
    if (k.y < y + 6 || k.life <= 0) continue;
    emit(w, out, Ev.Splash, { x: k.x, y, v: k.vy });
    k.life = 0;
  }
}

// ---------------------------------------------------------------- 雨

/** hz[1] ticks to the next volley, hz[2] its centre, hz[3] its width, hz[4] arrows still to fall, hz[5] ticks to the next of them. */
function rain(w: World, h: HazardDef, dt: number, out: Out): void {
  if (!live(w)) return;
  const { every, width, count } = h.params as {
    every: number;
    width: number;
    count: number;
  };
  const hz = w.hz;
  const was = hz[1]!;
  hz[1] = was - dt;
  if (was > WARN && hz[1]! <= WARN) {
    const p = anyone(w);
    const half = width / 2;
    const x = (p ? p.x : ARENA_W / 2) + (roll(w) - 0.5) * half;
    hz[2] = Math.max(half, Math.min(ARENA_W - half, x));
    hz[3] = width;
    emit(w, out, Ev.Telegraph, { k: Hz.Rain, x: hz[2]!, y: 0, v: width });
  }
  if (hz[1]! <= 0) {
    hz[4] = count;
    hz[5] = 0;
    hz[1] = Math.max(WARN + 50, every * haste(w) * (0.8 + 0.4 * roll(w)));
  }
  if (hz[4]! <= 0) return;
  hz[5] = hz[5]! - dt;
  while (hz[5]! <= 0 && hz[4]! > 0) {
    // Every arrow gets its own lane, dealt out of order, so a volley has gaps you can stand in.
    const i = (hz[4]! * 5) % count;
    const lane = (i + 0.2 + 0.6 * roll(w)) / count - 0.5;
    shoot(
      w,
      P.Rain,
      -1,
      hz[2]! + lane * hz[3]! + 60,
      -190 - 110 * roll(w),
      -90,
      1250,
      24,
    );
    hz[4] = hz[4]! - 1;
    hz[5] = hz[5]! + 2.2;
  }
}

// ---------------------------------------------------------------- 風

const FRICTION_PER_TICK = 127;

/** hz[1] wind now (signed accel), hz[2] ticks to change, hz[3] 0 calm 1 rising 2 blowing, hz[4] direction. */
function wind(w: World, h: HazardDef, dt: number, out: Out): void {
  const { calm, blow, accel } = h.params as {
    calm: number;
    blow: number;
    accel: number;
  };
  const hz = w.hz;
  if (live(w)) {
    hz[2] = hz[2]! - dt;
    if (hz[2]! <= 0) {
      if (hz[3] === 0) {
        // Usually turns around, sometimes does not.
        hz[4] = (hz[4] || (roll(w) < 0.5 ? 1 : -1)) * (roll(w) < 0.7 ? -1 : 1);
        hz[3] = 1;
        hz[2] = WARN;
        emit(w, out, Ev.Telegraph, {
          k: Hz.Wind,
          x: hz[4]! > 0 ? 0 : ARENA_W,
          y: 500,
          dx: hz[4]!,
        });
      } else if (hz[3] === 1) {
        hz[3] = 2;
        hz[2] = blow;
        emit(w, out, Ev.Gust, {
          x: ARENA_W / 2 - hz[4]! * 700,
          y: 500,
          dx: hz[4]!,
          dy: 0,
          v: 1,
        });
      } else {
        hz[3] = 0;
        hz[2] = calm * haste(w) * (0.7 + 0.6 * roll(w));
      }
    }
  }
  const want =
    hz[3] === 2 ? hz[4]! * accel : hz[3] === 1 ? hz[4]! * accel * 0.14 : 0;
  hz[1] = hz[1]! + (want - hz[1]!) * Math.min(1, 0.09 * dt);
  const a = hz[1]!;
  const f = Math.abs(a) / accel;
  if (f < 0.02) return;
  const dir = a < 0 ? -1 : 1;
  const dv = a * DT * dt;
  for (const p of w.players) {
    if (!p.alive || p.freeze > 0) continue;
    const v = p.vx * dir;
    if (p.onGround) {
      // Feet slide: enough to overcome friction and creep, never enough to carry a runner off.
      const creep = FRICTION_PER_TICK + 95 * f;
      if (v >= 0 && v < creep && f > 0.3) p.vx = dir * creep;
      else if (v < -330) p.vx -= p.vx * 0.12 * f * dt;
    } else if (v < 1100) {
      p.vx += dv;
      if (v < -330) p.vx += dv * 1.4;
    }
  }
  for (const q of w.projectiles)
    if (
      q.stuck < 0 &&
      q.kind !== P.Bullet &&
      q.kind !== P.Hook &&
      q.kind !== P.Dragon
    )
      q.vx += dv * 0.7;
  for (const k of w.pickups) if (!k.onGround) k.x += dir * 2.2 * f * dt;
}

// ---------------------------------------------------------------- 雷

/** hz[1] ticks to the strike, hz[2] where. */
function storm(w: World, h: HazardDef, dt: number, out: Out): void {
  if (!live(w)) return;
  const hz = w.hz;
  const was = hz[1]!;
  hz[1] = was - dt;
  if (was > WARN && hz[1]! <= WARN) {
    let p = anyone(w);
    if (h.params.crown)
      for (const q of w.players) if (q.alive && p && q.y < p.y) p = q;
    hz[2] = Math.max(
      60,
      Math.min(ARENA_W - 60, (p ? p.x : ARENA_W / 2) + (roll(w) - 0.5) * 70),
    );
    emit(w, out, Ev.Telegraph, { k: Hz.Storm, x: hz[2]!, y: 0 });
  }
  if (hz[1]! > 0) return;
  strike(w, out, hz[2]! - 14, -240, hz[2]!, 1280, -1, 48);
  hz[1] = Math.max(
    WARN + 30,
    h.params.every! * haste(w) * (0.75 + 0.5 * roll(w)),
  );
}

// ---------------------------------------------------------------- 火

/** hz[1] ticks to the next spark, hz[2] ticks to the next fountain, hz[3] where it is. */
function embers(w: World, h: HazardDef, dt: number, out: Out): void {
  if (!live(w)) return;
  const { every, flare, burst } = h.params as {
    every: number;
    flare: number;
    burst: number;
  };
  const hz = w.hz;
  hz[1] = hz[1]! - dt;
  if (hz[1]! <= 0) {
    spark(w, 260 + roll(w) * (ARENA_W - 520), 60);
    hz[1] = every * haste(w) * (0.6 + 0.8 * roll(w));
  }
  const was = hz[2]!;
  hz[2] = was - dt;
  if (was > WARN && hz[2]! <= WARN) {
    const p = anyone(w);
    hz[3] = Math.max(
      260,
      Math.min(ARENA_W - 260, (p ? p.x : ARENA_W / 2) + (roll(w) - 0.5) * 300),
    );
    emit(w, out, Ev.Telegraph, { k: Hz.Embers, x: hz[3]!, y: 1080 });
  }
  if (hz[2]! <= 0) {
    for (let i = 0; i < burst; i++)
      spark(w, hz[3]! + (roll(w) - 0.5) * 90, 190);
    hz[2] = flare * haste(w) * (0.8 + 0.4 * roll(w));
  }
}
/** Up from below the paper, slow over the top, and down again somewhere else. */
function spark(w: World, x: number, spread: number): void {
  shoot(
    w,
    P.Ember,
    -1,
    x,
    1180,
    (roll(w) - 0.5) * 2 * spread,
    -780 - 190 * roll(w),
  );
}
