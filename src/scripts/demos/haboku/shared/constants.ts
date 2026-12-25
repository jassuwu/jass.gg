/** Numbers shared by the simulation, the network layer and the renderer. */

/** Simulation rate. Every duration in the sim is expressed in ticks. */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** Server sends a snapshot every N ticks. */
export const SNAPSHOT_EVERY = 2;

export const MAX_PLAYERS = 6;

/** World units. The arena is 1920x1080, y down. Levels are composed inside it. */
export const ARENA_W = 1920;
export const ARENA_H = 1080;
/** The sheet of paper extends past the arena on every side. Ink can land anywhere on it. */
export const PAPER = { x: -240, y: -135, w: 2400, h: 1350 };
/** haboku's own sheet, which everything on it was composed for. */
export const SHEET = { ...PAPER } as const;
/** Anything whose centre leaves this rect is dead. (Below the bottom edge is the usual way out.) */
export const KILL = {
  left: -360,
  right: 2280,
  top: -900,
  bottom: 1290,
} as const;

/** Fighter collider: vertical capsule. x,y is its centre. Feet are at y + BODY_H/2. */
export const BODY_R = 19;
export const BODY_H = 92;

export const MAX_HP = 100;

/** Stage strokes are polylines resampled so that consecutive points are about this far apart.
 *  One segment between two points is one destructible chunk. */
export const CHUNK_LEN = 40;
/** Hard cap on destructible segments in a level (chunk hp is one byte each). */
export const MAX_CHUNKS = 255;
