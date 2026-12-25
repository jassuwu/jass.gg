/**
 * Every number that decides how the game feels.
 *
 * Units: world units (the arena is 1920x1080, a body is 92 tall), seconds for speeds and
 * accelerations (u/s, u/s²), ticks for durations. "kb" is the launch speed a hit gives, "lift" is
 * extra upward speed on top of it. With gravity 2700 a launch of 1000 at 45° flies about 370.
 */
import { Act, P, W } from "../types.ts";

// ---------------------------------------------------------------- phases

/** The brush writes the stage. Real ticks. */
export const INTRO_TICKS = 100;
/** Slow motion, then the seal. Real ticks. */
export const ROUND_END_TICKS = 200;
/** After the last-but-one death we wait this long before calling it, so trades are draws. */
export const DOUBLE_KO_TICKS = 6;
export const RESPAWN_TICKS = 75;
export const RESPAWN_INV = 70;
/** levelT at which the ink dries and the stage starts to fall apart. */
export const SUDDEN_DEATH = 1500;
/** From the first crumb to nothing left. */
export const SUDDEN_LENGTH = 1300;
/** A chunk visibly dries this long before it falls in sudden death. */
export const SUDDEN_WARN = 70;
export const SLOWMO = { floor: 0.2, hold: 46, ease: 90 } as const;

// ---------------------------------------------------------------- body

export const MOVE = {
  gravity: 2700,
  run: 560,
  /** Bare hands are light. A small edge for whoever has nothing else. */
  runBare: 600,
  accel: 6800,
  turn: 10500,
  friction: 7600,
  /** Bleeding off speed above the run cap (after a lunge, a blast, a ramp). */
  overGround: 2600,
  overAir: 420,
  airAccel: 4300,
  airTurn: 5200,
  airFriction: 1000,

  iceAccel: 1500,
  iceFriction: 240,
  iceRun: 700,

  jump: 1000,
  /** Letting go of jump early keeps this much of the rise. */
  jumpCut: 0.45,
  /** Around the apex, with jump held, gravity softens: time to aim. */
  apexSpeed: 130,
  apexGravity: 0.62,
  maxFall: 1500,
  fastFall: 1900,
  fastGravity: 1.7,
  coyote: 6,
  jumpBuffer: 7,

  wallSlide: 230,
  wallSlideIce: 700,
  /** Speed lost per second when a wall slide starts too fast. */
  wallGrip: 6500,
  wallX: 620,
  wallY: 940,
  /** A wall this close still counts for a wall jump. */
  wallReach: 11,

  bounceMin: 1180,
  bounceKeep: 0.92,

  /** Normal y of the steepest slope that can be walked: about 51 degrees. */
  walkN: -0.63,
  /** Bumps up to this high are walked over as if they were not there. */
  stepUp: 24,
  stepUpAir: 15,
  /** Being inside a one-way stroke deeper than this means passing through it. */
  oneWaySlack: 6,
  /** Squeezed this deep between moving ink and anything else: 潰. */
  crush: 11,

  tumbleBounce: 0.46,
  tumbleFriction: 900,
  stunFriction: 2300,
  /** Air control while helpless: just enough to feel responsible for what happens. */
  tumbleControl: 520,

  maxSpeed: 3400,

  /** Fighters push each other apart: overlap distances and the most they move per tick. */
  apartX: 34,
  apartY: 84,
  apart: 2.4,
} as const;

/** How much of your run you keep while your hands are busy. */
export const SLOWED = {
  block: 0.42,
  bow: 0.62,
  thunder: 0.55,
  flame: 0.78,
  paint: 0.9,
} as const;

// ---------------------------------------------------------------- getting hurt

export const HURT = {
  /** Ink lost per point of damage: the one dial for how long a round lasts. Stun, hit-stop and knockback
   *  go by the full number, so turning it does not change how a blow feels. */
  scale: 0.7,
  /** Damage scaling for follow-ups: within this long of the last hit, blows do this much. */
  reelTicks: 48,
  reelScale: 0.5,
  /** Wounded bodies are lighter: knockback grows by this much towards 0 hp. */
  woundKb: 0.25,
  /** Fastest anybody is ever knocked upwards: about 340 high. */
  maxRise: 1360,
  /** Launches faster than this take you off your feet. */
  tumbleAt: 760,
  tumbleMin: 13,
  tumbleMax: 40,
  tumblePer: 42,
  /** Damage below this does not interrupt anything. */
  flinchAt: 10,
  stunBase: 6,
  stunPer: 0.36,
  stunMax: 26,
  freezeBase: 3,
  freezePer: 0.11,
  freezeMax: 11,
  /** Any hit pops you off the ground at least this fast, so friction does not eat the knockback. */
  pop: 120,
  /** How long whoever touched you last is to blame for your fall. */
  credit: 260,
  killFreeze: 9,
} as const;

/** Touching vermilion ink. Hurt, thrown clear along its surface, and safe for long enough to land elsewhere.
 *  Two touches kill a fresh fighter. */
export const SEAR = { dmg: 75, kb: 1080, lift: 260, inv: 40 } as const;

export const BURN = { perTick: 0.17, max: 120, eventEvery: 4 } as const;

export const GUARD = {
  parryTicks: 9,
  /** Half-angle covered, radians from the aim. */
  arc: 1.4,
  leak: 0.2,
  kb: 0.4,
  /** Guard lost per point of damage soaked, and for each raise (mashing is not parrying). */
  perDamage: 0.0115,
  raise: 0.07,
  hold: 0.0022,
  regen: 0.0065,
  /** Below this the raise is too tired to parry. */
  parryMin: 0.12,
  breakStun: 48,
  parryStun: 44,
  parryGain: 0.25,
  freeze: 8,
  reflectSpeed: 1.2,
} as const;

// ---------------------------------------------------------------- melee

export interface Melee {
  act: number;
  /** Active from..to in action ticks. */
  from: number;
  to: number;
  dur: number;
  cool: number;
  /** Measured from the chest. */
  reach: number;
  /** Half-thickness of a thrust, or half-angle of an arc in radians. */
  size: number;
  arc: boolean;
  dmg: number;
  kb: number;
  lift: number;
  lunge: number;
  /** Extra damage dealt to ink. */
  carve: number;
}

const jab: Melee = {
  act: Act.Punch,
  from: 3,
  to: 7,
  dur: 14,
  cool: 14,
  reach: 56,
  size: 21,
  arc: false,
  dmg: 11,
  kb: 250,
  lift: 150,
  lunge: 330,
  carve: 2,
};
export const PUNCH: readonly Melee[] = [
  jab,
  { ...jab, kb: 290, lift: 190 },
  {
    ...jab,
    from: 5,
    to: 10,
    dur: 25,
    cool: 30,
    reach: 70,
    size: 27,
    dmg: 20,
    kb: 880,
    lift: 600,
    lunge: 470,
    carve: 12,
  },
];
export const KICK: Melee = {
  act: Act.Kick,
  from: 4,
  to: 14,
  dur: 21,
  cool: 32,
  reach: 50,
  size: 23,
  arc: false,
  dmg: 12,
  kb: 760,
  lift: 420,
  lunge: 0,
  carve: 8,
};
/** The kick throws your whole body: a dive when aimed down, a lunge when level. */
export const KICK_DRIVE = { x: 430, down: 760, up: 260, rebound: 470 } as const;

const cut: Melee = {
  act: Act.Slash,
  from: 3,
  to: 8,
  dur: 18,
  cool: 18,
  reach: 122,
  size: 1.15,
  arc: true,
  dmg: 42,
  kb: 620,
  lift: 340,
  lunge: 330,
  carve: 14,
};
export const SLASH: readonly Melee[] = [
  cut,
  { ...cut, dur: 25, cool: 31, kb: 820, lift: 480 },
];
export const THRUST: Melee = {
  act: Act.Thrust,
  from: 5,
  to: 11,
  dur: 27,
  cool: 31,
  reach: 172,
  size: 17,
  arc: false,
  dmg: 38,
  kb: 780,
  lift: 330,
  lunge: 560,
  carve: 18,
};

/** A follow-up pressed this soon after the last swing ends continues the combo. */
export const COMBO_WINDOW = 15;
/** An attack pressed this many ticks too early is remembered. */
export const ATTACK_BUFFER = 11;
export const CLASH = {
  kb: 620,
  lift: 200,
  stun: 9,
  freeze: 7,
  cool: 12,
} as const;

// ---------------------------------------------------------------- ranged

export interface Shot {
  speed: number;
  gravity: number;
  /** Collision radius. */
  r: number;
  life: number;
  dmg: number;
  kb: number;
  lift: number;
  carve: number;
}

/** Indexed by ProjKind. Thrown, Hook, Bomb and Dragon have more to say further down. */
export const SHOT: readonly Shot[] = [];
const S = SHOT as Shot[];
S[0] = {
  speed: 0,
  gravity: 0,
  r: 4,
  life: 1,
  dmg: 0,
  kb: 0,
  lift: 0,
  carve: 0,
};
S[P.Arrow] = {
  speed: 2050,
  gravity: 900,
  r: 5,
  life: 200,
  dmg: 50,
  kb: 780,
  lift: 260,
  carve: 10,
};
S[P.Bullet] = {
  speed: 5400,
  gravity: 0,
  r: 5,
  life: 30,
  dmg: 85,
  kb: 1120,
  lift: 460,
  carve: 70,
};
S[P.Bolt] = {
  speed: 1750,
  gravity: 260,
  r: 5,
  life: 90,
  dmg: 9,
  kb: 190,
  lift: 45,
  carve: 4,
};
S[P.Shuriken] = {
  speed: 1350,
  gravity: 420,
  r: 9,
  life: 95,
  dmg: 13,
  kb: 300,
  lift: 90,
  carve: 4,
};
S[P.Bomb] = {
  speed: 900,
  gravity: 1900,
  r: 13,
  life: 200,
  dmg: 0,
  kb: 0,
  lift: 0,
  carve: 0,
};
S[P.Flame] = {
  speed: 820,
  gravity: -260,
  r: 15,
  life: 24,
  dmg: 2.6,
  kb: 40,
  lift: 0,
  carve: 5,
};
S[P.Hook] = {
  speed: 1850,
  gravity: 0,
  r: 11,
  life: 21,
  dmg: 26,
  kb: 0,
  lift: 0,
  carve: 0,
};
S[P.Dragon] = {
  speed: 660,
  gravity: 0,
  r: 36,
  life: 190,
  dmg: 80,
  kb: 1150,
  lift: 560,
  carve: 255,
};
S[P.Thrown] = {
  speed: 1300,
  gravity: 1150,
  r: 13,
  life: 170,
  dmg: 22,
  kb: 640,
  lift: 360,
  carve: 8,
};
S[P.Rain] = {
  speed: 1300,
  gravity: 500,
  r: 5,
  life: 200,
  dmg: 24,
  kb: 260,
  lift: 0,
  carve: 3,
};
S[P.Ember] = {
  speed: 260,
  gravity: 420,
  r: 8,
  life: 260,
  dmg: 5,
  kb: 120,
  lift: 60,
  carve: 8,
};

export const ARROW = {
  charge: 40,
  dmgMin: 18,
  speedMin: 950,
  kbMin: 300,
  cool: 20,
  stuckLife: 260,
} as const;
export const TEPPO = { cool: 55, recoil: 1120, recoilLift: 260 } as const;
export const DOKYU = {
  every: 6,
  spread: 0.045,
  recoilX: 95,
  recoilUp: 262,
  riseCap: -90,
} as const;
export const SHURIKEN = {
  cool: 19,
  fan: 0.13,
  bounces: 2,
  keep: 0.86,
} as const;
export const BOMB = {
  cool: 24,
  fuse: 85,
  bounce: 0.46,
  friction: 0.72,
  inherit: 0.45,
  armed: 8,
} as const;
export const BLAST = {
  r: 175,
  dmg: 90,
  kb: 1450,
  lift: 560,
  self: 0.55,
  carve: 230,
} as const;
export const FAN = {
  cool: 32,
  dur: 18,
  range: 340,
  half: 0.6,
  kb: 1320,
  kbFar: 700,
  lift: 480,
  dmg: 5,
  recoil: 760,
  turn: 1.15,
} as const;
export const FLAME = {
  every: 3,
  spread: 0.12,
  drag: 0.955,
  burn: 34,
  recoil: 26,
} as const;
export const THUNDER = {
  charge: 32,
  range: 950,
  dmg: 55,
  kb: 800,
  lift: 420,
  chain: 360,
  chainDmg: 0.6,
  stun: 24,
  recoil: 520,
  cool: 24,
  r: 14,
  carve: 90,
} as const;
export const HOOK = {
  cool: 34,
  pull: 1500,
  pullTicks: 26,
  reel: 1650,
  reelTicks: 34,
  near: 92,
  stun: 34,
  letGo: 0.55,
  hop: 560,
} as const;
/** The wet tip shoves whoever it passes over, the way it was moving, at most once every `again` ticks. */
export const DAUB = { dmg: 10, kb: 560, lift: 260, again: 16, r: 30 } as const;
export const PAINT = {
  near: 96,
  far: 330,
  extend: 26,
  every: 24,
  r: 13,
  life: 480,
  max: 96,
} as const;
export const DRAGON = { turn: 0.06, wake: 0.35, spare: 50, ramp: 24 } as const;

/** Thrown weapons, by WeaponId: damage, speed, gravity. Everything else uses SHOT[Thrown]. */
export const THROWN: Record<
  number,
  { dmg: number; speed: number; gravity: number; kb: number }
> = {
  [W.Katana]: { dmg: 42, speed: 1500, gravity: 950, kb: 720 },
  [W.Yari]: { dmg: 65, speed: 2100, gravity: 620, kb: 1000 },
  [W.Teppo]: { dmg: 26, speed: 1300, gravity: 1250, kb: 760 },
};
export const THROW = { dur: 14, cool: 11, inherit: 0.35 } as const;

// ---------------------------------------------------------------- talismans

export const DROP = {
  first: 90,
  /** The opening shower: one talisman for every two fighters, this far apart. */
  opening: 24,
  /** Mean ticks between drops with 2 and with 6 fighters, +- a third. */
  every2: 215,
  every6: 125,
  max: 7,
  /** Flutter: terminal fall speed, sway speed and rate. */
  fall: 285,
  sway: 95,
  swayRate: 0.062,
  y: -70,
  life: 1080,
  /** Reach of a fighter's hands. */
  reachX: 42,
  reachY: 66,
  /** A dropped weapon cannot be grabbed for this long (age is DROP.life - life). */
  settle: 14,
} as const;

export const LOBBY_REGROW = 40;
export const CRUMBLE_TICKS = 60;
