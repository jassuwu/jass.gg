/**
 * The contract every module is written against.
 *
 * World state is plain data: numbers, flat objects, arrays, typed arrays. No classes, no
 * closures, no references between entities (use slots / ids). That is what lets the server
 * send it, the client rewind and re-simulate it, and the menu run it as an attract mode.
 */

// ---------------------------------------------------------------- input

export const Btn = {
  Left: 1,
  Right: 2,
  Jump: 4,
  Down: 8,
  Attack: 16,
  Block: 32,
  Throw: 64,
} as const;

/** One tick of input for one fighter. */
export interface Input {
  /** Bitmask of Btn. Held state, not edges; the sim derives edges from the previous tick. */
  buttons: number;
  /** Aim angle in radians, y down (0 = right, PI/2 = down). */
  aim: number;
}

// ---------------------------------------------------------------- enums

/** Weapon ids. 0 means bare hands. Metadata lives in shared/weapons.ts. */
export const W = {
  None: 0,
  Katana: 1, //   刀
  Yari: 2, //     槍 spear
  Yumi: 3, //     弓 bow
  Teppo: 4, //    銃 matchlock
  Dokyu: 5, //    弩 repeating crossbow
  Shuriken: 6, // 星
  Bakudan: 7, //  爆 bomb
  Kaze: 8, //     風 war fan
  Hi: 9, //       火 flame
  Kaminari: 10, // 雷 lightning
  Kusari: 11, //  鎖 chain hook
  Fude: 12, //    筆 the brush: paint your own ground
  Ryu: 13, //     龍 dragon
} as const;
export type WeaponId = (typeof W)[keyof typeof W];

/** What a fighter's arms are doing. Drives animation. */
export const Act = {
  None: 0,
  Punch: 1, //  actN = combo index 0,1,2 (2 is the heavy)
  Kick: 2, //   airborne unarmed attack
  Slash: 3, //  actN = combo index 0,1
  Thrust: 4,
  Shoot: 5, //  teppo / dokyu / yumi release / shuriken toss / bomb toss
  Charge: 6, // yumi drawn, kaminari charging. p.charge is 0..1
  Throw: 7, //  throwing the held weapon away
  Gust: 8,
  Flame: 9,
  Paint: 10,
  Hook: 11,
  Summon: 12,
} as const;
export type ActId = (typeof Act)[keyof typeof Act];

export const Phase = {
  /** Waiting room. Playable, infinite respawns, nothing counts. */
  Lobby: 0,
  /** The brush writes the stage. Fighters are placed but frozen. */
  Intro: 1,
  Fight: 2,
  /** Somebody won the round (or nobody did). Slow motion, then the seal is stamped. */
  RoundEnd: 3,
  MatchEnd: 4,
} as const;
export type PhaseId = (typeof Phase)[keyof typeof Phase];

/** Projectile kinds. */
export const P = {
  Arrow: 1,
  Bullet: 2,
  Bolt: 3,
  Shuriken: 4,
  Bomb: 5,
  Flame: 6,
  Hook: 7,
  Dragon: 8,
  /** A weapon somebody threw. `a` = WeaponId, `b` = ammo left. */
  Thrown: 9,
  /** Hazards: falling arrow from 雨, falling ember from 火. */
  Rain: 10,
  Ember: 11,
} as const;
export type ProjKind = (typeof P)[keyof typeof P];

/** Material of a stage stroke. */
export const Mat = {
  /** Solid from every side. */
  Solid: 0,
  /** Jump up through it, land on top, press down to drop. */
  OneWay: 1,
  Ice: 2,
  Bounce: 3,
  /** Vermilion ink. Touching it kills. */
  Deadly: 4,
  /** Solid, but breaks shortly after somebody stands on it. */
  Crumble: 5,
} as const;
export type MatId = (typeof Mat)[keyof typeof Mat];

// ---------------------------------------------------------------- world state

/** Timers ending in T count up, all others count down. Both are floats in ticks, scaled by world.ts. */
export interface PlayerState {
  slot: number;
  /** 1 if a human or bot owns this slot. */
  active: number;
  alive: number;
  hp: number;

  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 1 or -1. Follows aim. */
  facing: number;
  aim: number;
  /** Buttons applied last tick. The sim keeps presses it still owes you in bits 128 and 256. */
  buttons: number;

  onGround: number;
  /** Index of the stroke stood on, or -1. */
  groundStroke: number;
  /** -1 wall on the left, 1 wall on the right, 0 none. Nonzero only while airborne. */
  wall: number;
  coyote: number;
  jumpBuf: number;
  /** Ticks since leaving / touching ground. */
  airT: number;
  groundT: number;

  act: number; // ActId
  actT: number;
  /** Total length of the current action in ticks. */
  actDur: number;
  /** Combo index. */
  actN: number;
  /** Ticks until the next attack may start. */
  cool: number;
  charge: number;

  weapon: number; // WeaponId
  ammo: number;

  /** Ticks the guard has been up. 0 = not guarding. Under PARRY_TICKS it is a perfect parry. */
  blockT: number;
  /** Guard stamina 0..1. */
  guard: number;

  /** No control. */
  stun: number;
  /** Knocked off their feet: no control, limp body, bounces. */
  tumble: number;
  /** Hit-stop. The fighter does not move at all. */
  freeze: number;
  burn: number;
  burnBy: number;
  /** Spawn protection. */
  inv: number;
  /** Slot that last hurt this fighter, for ring-out credit. -1 none. */
  lastHitBy: number;
  /** Once dead: ticks since death. */
  lastHitT: number;

  /** Scoreboard. */
  wins: number;
  kills: number;
  deaths: number;
}

export interface Projectile {
  id: number;
  kind: number; // ProjKind
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Ticks left. */
  life: number;
  /** Ticks lived. */
  age: number;
  /** Kind-specific. Thrown: weapon id. Arrow/Bolt: 1 when stuck. Bomb: fuse. Hook: state. Dragon: heading. */
  a: number;
  /** Kind-specific. Thrown: ammo. Arrow: damage. Shuriken: bounces left. Hook: target slot or -1. Dragon: target slot. */
  b: number;
  /** Bitmask of slots already hit. */
  hit: number;
  /** Stroke it is stuck to, or -1. When stuck, x/y are in stroke-local space at levelT 0. */
  stuck: number;
}

export interface Pickup {
  id: number;
  weapon: number;
  ammo: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Rotation of the falling talisman, for looks. */
  rot: number;
  onGround: number;
  life: number;
}

/** A dab of solid ground painted with 筆. */
export interface PaintSeg {
  id: number;
  owner: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
  life: number;
}

export interface World {
  tick: number;
  /** RNG state, advanced only by the sim. */
  rng: number;
  phase: number; // PhaseId
  /** Real ticks since the phase began (not scaled). */
  phaseT: number;
  /** Time scale. 1 normally, dips on the killing blow. */
  ts: number;

  /** Index into LEVELS. */
  level: number;
  /** Scaled ticks since the round began. Drives stage motion and hazards. */
  levelT: number;
  round: number;
  /** Rounds needed to win the match. */
  target: number;
  /** Slot that won the round / match, -1 for nobody. */
  winner: number;

  /** Always MAX_PLAYERS long, indexed by slot. */
  players: PlayerState[];
  projectiles: Projectile[];
  pickups: Pickup[];
  paint: PaintSeg[];
  /** Hp of each stage segment, 0 = gone. Length = level.chunkCount. Unbreakable strokes sit at 255. */
  chunks: Uint8Array;
  /** Hazard scratch space: 8 floats, meaning defined by the level's hazards. See levels/types.ts. */
  hz: number[];
  /** Ticks until the next weapon drops. */
  dropIn: number;
  nextId: number;
}

// ---------------------------------------------------------------- events

/**
 * Things that happened during a tick, for sound and effects only. Never needed to reconstruct
 * state. One flat shape so the codec and the de-duplication stay trivial.
 */
export const Ev = {
  Jump: 1,
  WallJump: 2,
  Land: 3, //        v = impact speed
  Swing: 4, //       k = ActId, v = weapon id, dx,dy = aim direction. The moment a melee attack starts
  Shoot: 5, //       k = ProjKind, v = weapon id, dx,dy = direction
  Hit: 6, //         a = attacker (-1 hazard), b = victim, k = HitKind, v = damage, dx,dy = knockback velocity
  Block: 7, //       a = attacker, b = blocker
  Parry: 8, //       a = attacker, b = blocker. Perfect block
  Death: 9, //       a = killer (-1 none), b = victim, k = HitKind, dx,dy = velocity at death
  Explode: 10, //    v = radius
  PickUp: 11, //     a = slot, k = weapon id
  ThrowWeapon: 12, // a = slot, k = weapon id
  Empty: 13, //      weapon ran dry. k = weapon id
  Break: 14, //      stage chunk destroyed. k = chunk index, v = stroke index, x,y = position
  Stick: 15, //      projectile stuck in the stage. k = ProjKind
  Bounce: 16, //     k = ProjKind
  Bolt: 17, //       lightning. x,y -> dx,dy are absolute world coordinates of both ends. v=1 from hazard
  Gust: 18, //       dx,dy = direction
  Hook: 19, //       chain connected. b = victim or -1 for stage
  Drop: 20, //       talisman enters the world. k = weapon id
  Splash: 21, //     something hit the ink sea. b = slot or -1
  Dragon: 22, //     dragon released
  Phase: 23, //      k = new phase, v = round number, a = winner when relevant
  Respawn: 24,
  Telegraph: 25, //  a hazard is about to happen at x,y. k = hazard type
  Ignite: 26, //     b caught fire
  Deflect: 27, //    a projectile was knocked back. b = who did it, k = ProjKind
  Paint: 28,
  Clash: 29, //      two blades met. a,b
} as const;
export type EvType = (typeof Ev)[keyof typeof Ev];

/** What killed / hurt you. Picks the kanji that slams onto the screen. */
export const HitKind = {
  Punch: 1, //    殴
  Kick: 2, //     蹴
  Slash: 3, //    斬
  Pierce: 4, //   突  spear, arrow, bolt, shuriken
  Shot: 5, //     撃  matchlock
  Blast: 6, //    爆
  Burn: 7, //     焼
  Shock: 8, //    雷
  Fall: 9, //     落  ring-out
  Thrown: 10, //  投  hit by a thrown weapon
  Dragon: 11, //  龍
  Deadly: 12, //  朱  vermilion ink
  Drown: 13, //   溺  ink sea
  Crush: 14, //   潰  squeezed by moving strokes
  Hook: 15, //    鎖
} as const;
export type HitKindId = (typeof HitKind)[keyof typeof HitKind];

export interface SimEvent {
  t: number; // EvType
  tick: number;
  a: number;
  b: number;
  k: number;
  v: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

// ---------------------------------------------------------------- people

export interface Profile {
  name: string;
  /** Index into SEALS (shared/identity.ts): the kanji on this player's red seal. */
  seal: number;
}

export interface Member extends Profile {
  slot: number;
  bot: boolean;
  /** Bots only: 0 easy, 1 normal, 2 hard. */
  skill: number;
  ready: boolean;
  connected: boolean;
  ping: number;
}

export interface RoomSettings {
  /** Rounds to win: 3, 5, 7 or 10. */
  target: number;
  /** Listed for quick match. */
  isPublic: boolean;
}

export interface RoomInfo {
  code: string;
  host: number;
  members: Member[];
  settings: RoomSettings;
  /** Whole seconds until the match starts by itself. Absent when nothing is counting down. */
  startsIn?: number;
}
