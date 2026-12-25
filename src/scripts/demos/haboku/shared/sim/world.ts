/** Making, copying and populating worlds. */
import { BODY_H, MAX_HP, MAX_PLAYERS } from "../constants.ts";
import { LEVELS } from "../levels/index.ts";
import { rngFloat, rngNext } from "../rng.ts";
import {
  Act,
  Mat,
  Phase,
  W,
  type PaintSeg,
  type Pickup,
  type PlayerState,
  type Projectile,
  type World,
} from "../types.ts";
import type { WorldOpts } from "./api.ts";
import { cMat, gather, geoAt, sepBody } from "./geo.ts";
import { initHazards } from "./hazards.ts";
import { DROP, RESPAWN_INV } from "./tuning.ts";

/** A float in [0,1) from the world's own dice. The only randomness the sim may use. */
export function roll(w: World): number {
  w.rng = rngNext(w.rng);
  return rngFloat(w.rng);
}

function newPlayer(slot: number): PlayerState {
  return {
    slot,
    active: 0,
    alive: 0,
    hp: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    aim: 0,
    buttons: 0,
    onGround: 0,
    groundStroke: -1,
    wall: 0,
    coyote: 0,
    jumpBuf: 0,
    airT: 0,
    groundT: 0,
    act: Act.None,
    actT: 0,
    actDur: 0,
    actN: 0,
    cool: 0,
    charge: 0,
    weapon: W.None,
    ammo: 0,
    blockT: 0,
    guard: 1,
    stun: 0,
    tumble: 0,
    freeze: 0,
    burn: 0,
    burnBy: -1,
    inv: 0,
    lastHitBy: -1,
    lastHitT: 0,
    wins: 0,
    kills: 0,
    deaths: 0,
  };
}

export function createWorld(o: WorldOpts): World {
  const w: World = {
    tick: 0,
    rng: (o.seed | 0) ^ 0x5bd1e995,
    phase: Phase.Lobby,
    phaseT: 0,
    ts: 1,
    level: 0,
    levelT: 0,
    round: 0,
    target: o.target ?? 5,
    winner: -1,
    players: Array.from({ length: MAX_PLAYERS }, (_, i) => newPlayer(i)),
    projectiles: [],
    pickups: [],
    paint: [],
    chunks: new Uint8Array(0),
    hz: [0, 0, 0, 0, 0, 0, 0, 0],
    dropIn: DROP.first,
    nextId: 1,
  };
  // Stir, so that neighbouring seeds do not start out alike.
  for (let i = 0; i < 3; i++) roll(w);
  setStage(w, o.level ?? lobbyLevel());
  return w;
}

export function lobbyLevel(): number {
  const i = LEVELS.findIndex((l) => l.pool === "lobby");
  return i < 0 ? 0 : i;
}

/** Fresh paper: swap the stage and forget everything lying around on the old one. */
export function setStage(w: World, index: number): void {
  const level = LEVELS[index] ?? LEVELS[0]!;
  w.level = LEVELS[index] ? index : 0;
  w.levelT = 0;
  if (w.chunks.length !== level.chunkCount)
    w.chunks = new Uint8Array(level.chunkCount);
  for (const s of level.strokes)
    w.chunks.fill(s.hp, s.chunk0, s.chunk0 + s.pts.length / 3 - 1);
  w.projectiles.length = 0;
  w.pickups.length = 0;
  w.paint.length = 0;
  w.hz.fill(0);
  w.dropIn = DROP.first;
  initHazards(w, level);
}

/** Stand a fighter up, whole and empty-handed, with feet at (x, footY). Keeps the scoreboard. */
export function placePlayer(
  _w: World,
  p: PlayerState,
  x: number,
  footY: number,
): void {
  p.alive = 1;
  p.hp = MAX_HP;
  p.x = x;
  p.y = footY - BODY_H / 2 - 0.5;
  p.vx = p.vy = 0;
  p.facing = x > 960 ? -1 : 1;
  p.aim = p.facing > 0 ? 0 : Math.PI;
  p.onGround = 0;
  p.groundStroke = -1;
  p.wall = 0;
  p.coyote = p.jumpBuf = p.airT = p.groundT = 0;
  p.act = Act.None;
  p.actT = 99;
  p.actDur = p.actN = p.cool = p.charge = 0;
  p.weapon = W.None;
  p.ammo = 0;
  p.blockT = 0;
  p.guard = 1;
  p.stun = p.tumble = p.freeze = p.burn = 0;
  p.burnBy = -1;
  p.inv = 0;
  p.lastHitBy = -1;
  p.lastHitT = 999;
}

/** The spawn point furthest from everybody still standing. */
export function respawn(w: World, p: PlayerState): void {
  const { spawns } = LEVELS[w.level]!;
  let best = -1e9;
  let at = spawns[0] ?? [960, 500];
  for (const s of spawns) {
    let near = 1e9;
    for (const q of w.players)
      if (q.alive && q !== p)
        near = Math.min(near, Math.hypot(q.x - s[0], q.y - s[1]));
    near =
      Math.min(near, 900) +
      roll(w) * 160 -
      (blocked(w, s[0], s[1] - BODY_H / 2 - 0.5) ? 5000 : 0);
    if (near > best) {
      best = near;
      at = s;
    }
  }
  placePlayer(w, p, at[0], at[1]);
  p.inv = RESPAWN_INV;
}

/** Moving ink may be passing through a spawn point right now. */
function blocked(w: World, x: number, y: number): boolean {
  const n = gather(w, geoAt(w), x - 30, y - BODY_H / 2, x + 30, y + BODY_H / 2);
  for (let i = 0; i < n; i++)
    if (cMat[i] !== Mat.OneWay && sepBody(i, x, y) < -3) return true;
  return false;
}

/** Everyone to their marks: the first spawns are the best separated, who gets which is luck. */
export function placeAll(w: World): void {
  const { spawns } = LEVELS[w.level]!;
  let n = 0;
  for (const p of w.players) if (p.active) n++;
  let used = 0;
  for (const p of w.players) {
    p.alive = 0;
    if (!p.active) continue;
    // The k-th free spawn among the first n.
    let k = Math.floor(roll(w) * (n - popcount(used)));
    let i = 0;
    for (; i < n; i++) if (!(used & (1 << i)) && k-- === 0) break;
    used |= 1 << i;
    const s = spawns[i % Math.max(1, spawns.length)] ?? [300 + i * 260, 500];
    placePlayer(w, p, s[0], s[1]);
  }
}
function popcount(n: number): number {
  let c = 0;
  for (; n; n &= n - 1) c++;
  return c;
}

export function addPlayer(w: World, slot: number): void {
  const p = w.players[slot];
  if (!p || p.active) return;
  Object.assign(p, newPlayer(slot));
  p.active = 1;
  if (w.phase === Phase.Lobby) respawn(w, p);
}

export function removePlayer(w: World, slot: number): void {
  const p = w.players[slot];
  if (!p || !p.active) return;
  Object.assign(p, newPlayer(slot));
  for (const q of w.players) {
    if (q.lastHitBy === slot) q.lastHitBy = -1;
    if (q.burnBy === slot) q.burnBy = -1;
  }
  // Someone new may take the slot: what the leaver left in the air belongs to nobody.
  for (const s of w.projectiles) if (s.owner === slot) s.owner = -1;
}

// ---------------------------------------------------------------- copying

function copyPlayer(d: PlayerState, s: PlayerState): void {
  d.slot = s.slot;
  d.active = s.active;
  d.alive = s.alive;
  d.hp = s.hp;
  d.x = s.x;
  d.y = s.y;
  d.vx = s.vx;
  d.vy = s.vy;
  d.facing = s.facing;
  d.aim = s.aim;
  d.buttons = s.buttons;
  d.onGround = s.onGround;
  d.groundStroke = s.groundStroke;
  d.wall = s.wall;
  d.coyote = s.coyote;
  d.jumpBuf = s.jumpBuf;
  d.airT = s.airT;
  d.groundT = s.groundT;
  d.act = s.act;
  d.actT = s.actT;
  d.actDur = s.actDur;
  d.actN = s.actN;
  d.cool = s.cool;
  d.charge = s.charge;
  d.weapon = s.weapon;
  d.ammo = s.ammo;
  d.blockT = s.blockT;
  d.guard = s.guard;
  d.stun = s.stun;
  d.tumble = s.tumble;
  d.freeze = s.freeze;
  d.burn = s.burn;
  d.burnBy = s.burnBy;
  d.inv = s.inv;
  d.lastHitBy = s.lastHitBy;
  d.lastHitT = s.lastHitT;
  d.wins = s.wins;
  d.kills = s.kills;
  d.deaths = s.deaths;
}
function copyProjectile(d: Projectile, s: Projectile): void {
  d.id = s.id;
  d.kind = s.kind;
  d.owner = s.owner;
  d.x = s.x;
  d.y = s.y;
  d.vx = s.vx;
  d.vy = s.vy;
  d.life = s.life;
  d.age = s.age;
  d.a = s.a;
  d.b = s.b;
  d.hit = s.hit;
  d.stuck = s.stuck;
}
function copyPickup(d: Pickup, s: Pickup): void {
  d.id = s.id;
  d.weapon = s.weapon;
  d.ammo = s.ammo;
  d.x = s.x;
  d.y = s.y;
  d.vx = s.vx;
  d.vy = s.vy;
  d.rot = s.rot;
  d.onGround = s.onGround;
  d.life = s.life;
}
function copyPaint(d: PaintSeg, s: PaintSeg): void {
  d.id = s.id;
  d.owner = s.owner;
  d.x1 = s.x1;
  d.y1 = s.y1;
  d.x2 = s.x2;
  d.y2 = s.y2;
  d.r = s.r;
  d.life = s.life;
}

/** Copy a list of flat things, reusing whatever dst already holds. */
function copyList<T extends object>(
  d: T[],
  s: readonly T[],
  copy: (d: T, s: T) => void,
): void {
  if (d.length > s.length) d.length = s.length;
  for (let i = 0; i < s.length; i++) {
    const t = d[i];
    if (t) copy(t, s[i]!);
    else d.push({ ...s[i]! });
  }
}

export function copyWorld(d: World, s: World): World {
  d.tick = s.tick;
  d.rng = s.rng;
  d.phase = s.phase;
  d.phaseT = s.phaseT;
  d.ts = s.ts;
  d.level = s.level;
  d.levelT = s.levelT;
  d.round = s.round;
  d.target = s.target;
  d.winner = s.winner;
  d.dropIn = s.dropIn;
  d.nextId = s.nextId;
  copyList(d.players, s.players, copyPlayer);
  copyList(d.projectiles, s.projectiles, copyProjectile);
  copyList(d.pickups, s.pickups, copyPickup);
  copyList(d.paint, s.paint, copyPaint);
  if (d.chunks.length !== s.chunks.length) d.chunks = new Uint8Array(s.chunks);
  else d.chunks.set(s.chunks);
  d.hz.length = s.hz.length;
  for (let i = 0; i < s.hz.length; i++) d.hz[i] = s.hz[i]!;
  return d;
}

export function cloneWorld(s: World): World {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p })),
    projectiles: s.projectiles.map((p) => ({ ...p })),
    pickups: s.pickups.map((p) => ({ ...p })),
    paint: s.paint.map((p) => ({ ...p })),
    chunks: new Uint8Array(s.chunks),
    hz: s.hz.slice(),
  };
}
