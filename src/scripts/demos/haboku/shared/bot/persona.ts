/** Who a bot is. Skill decides how well it plays, the seed decides what it is like. */
import { rngFloat, rngNext } from "../rng.ts";

export interface Skill {
  /** Ticks between something happening and the bot knowing. */
  react: number;
  /** Aim error in radians right after picking a target, and once settled. */
  aimWild: number;
  aimFine: number;
  /** Ticks for the error to shrink to a third. */
  settle: number;
  /** Fastest hand, radians per tick. */
  turn: number;
  /** Ticks between changes of mind. */
  think: number;
  /** Chance to answer a threat it has seen, with a guard. */
  guard: number;
  /** Chance that such a guard is timed as a parry rather than just held up. */
  parry: number;
  /** Chance to get out of the way of a projectile it has seen. */
  dodge: number;
  /** Idle ticks between attacks on top of the weapon's own rhythm. */
  lull: number;
  /** How much of the correct lead is applied. */
  lead: number;
  /** Chance per decision to do something dumb or nothing at all. */
  daze: number;
  /** Chance a take-off is mistimed. */
  sloppy: number;
  /** How far away from its best use a weapon is still tried. */
  greedShot: number;
}

/** Somebody who has never held a controller should win about as often as not. */
export const EASY: Skill = {
  react: 31,
  aimWild: 0.7,
  aimFine: 0.24,
  settle: 60,
  turn: 0.08,
  think: 44,
  guard: 0.04,
  parry: 0,
  dodge: 0.05,
  lull: 74,
  lead: 0.1,
  daze: 0.34,
  sloppy: 0.09,
  greedShot: 1.35,
};
export const NORMAL: Skill = {
  react: 16,
  aimWild: 0.28,
  aimFine: 0.08,
  settle: 26,
  turn: 0.18,
  think: 21,
  guard: 0.3,
  parry: 0.12,
  dodge: 0.32,
  lull: 13,
  lead: 0.65,
  daze: 0.08,
  sloppy: 0.02,
  greedShot: 1.1,
};
/** Never faster than a very good human: about 130 ms from seeing to moving. */
export const HARD: Skill = {
  react: 8,
  aimWild: 0.1,
  aimFine: 0.022,
  settle: 12,
  turn: 0.35,
  think: 10,
  guard: 0.8,
  parry: 0.6,
  dodge: 0.8,
  lull: 1,
  lead: 0.97,
  daze: 0.01,
  sloppy: 0,
  greedShot: 1,
};

export function skillOf(s: number): Skill {
  const t = Math.max(0, Math.min(2, s));
  const [a, b, k] = t <= 1 ? [EASY, NORMAL, t] : [NORMAL, HARD, t - 1];
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof Skill)[])
    out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

export interface Persona {
  name: string;
  /** Closes distance, trades hits, chases. */
  fury: number;
  /** Keeps distance, minds edges, runs when hurt. */
  fear: number;
  /** Wants every talisman on the stage, even when armed. */
  greed: number;
  /** Jumps for no reason, drop-kicks, throws weapons, gloats. */
  flair: number;
  /** Waits for the other to commit. */
  calm: number;
  /** Goes after whoever hit it last. */
  spite: number;
}

const KINDS: Persona[] = [
  {
    name: "brawler",
    fury: 0.95,
    fear: 0.05,
    greed: 0.35,
    flair: 0.3,
    calm: 0.05,
    spite: 0.5,
  },
  {
    name: "coward",
    fury: 0.15,
    fear: 0.9,
    greed: 0.6,
    flair: 0.15,
    calm: 0.5,
    spite: 0.1,
  },
  {
    name: "collector",
    fury: 0.45,
    fear: 0.35,
    greed: 1,
    flair: 0.35,
    calm: 0.3,
    spite: 0.2,
  },
  {
    name: "showoff",
    fury: 0.65,
    fear: 0.15,
    greed: 0.4,
    flair: 1,
    calm: 0.15,
    spite: 0.4,
  },
  {
    name: "duelist",
    fury: 0.5,
    fear: 0.3,
    greed: 0.4,
    flair: 0.2,
    calm: 0.95,
    spite: 0.35,
  },
  {
    name: "avenger",
    fury: 0.7,
    fear: 0.15,
    greed: 0.3,
    flair: 0.25,
    calm: 0.25,
    spite: 1,
  },
];

/** `slot` shifts the pick, so bots made from one seed are all different people. */
export function personaOf(rand: () => number, slot: number): Persona {
  const k = KINDS[(Math.floor(rand() * KINDS.length) + slot) % KINDS.length];
  const j = (v: number) => Math.max(0, Math.min(1, v + (rand() - 0.5) * 0.24));
  return {
    name: k.name,
    fury: j(k.fury),
    fear: j(k.fear),
    greed: j(k.greed),
    flair: j(k.flair),
    calm: j(k.calm),
    spite: j(k.spite),
  };
}

/** Private random stream. */
export function stream(seed: number): () => number {
  let s = (seed ^ 0x5bd1e995) | 0;
  return () => {
    s = rngNext(s);
    return rngFloat(s);
  };
}
