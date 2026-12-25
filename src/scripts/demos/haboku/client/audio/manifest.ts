/** The numbers of haboku's mix, out of its public/audio/manifest.json. The recordings it names stay there. */
import type { Sfx, Voice } from "./api.ts";

export interface SfxEntry {
  /** Mix level. 1 = as loud as the reference. */
  gain: number;
  /** Random pitch spread, 0.06 = +-6 %. */
  pitch: number;
  /** Most copies at once. */
  voices: number;
  /** 0..10. Low ones are stolen first. */
  priority: number;
  /** Shortest time between two of them, ms. */
  gap: number;
  /** Reverb send. */
  room: number;
  /** dB taken off the music while it hits. */
  duck: number;
  /** Low cut in Hz. */
  cut?: number;
}

export interface VoiceEntry {
  gain: number;
  /** Higher goes first in the queue. */
  priority: number;
  /** Not worth saying after this many seconds. */
  stale: number;
  /** May cut a less important line short. */
  cuts?: boolean;
}

const s = (
  gain: number,
  pitch: number,
  voices: number,
  priority: number,
  gap: number,
  room: number,
  duck = 0,
): SfxEntry => ({ gain, pitch, voices, priority, gap, room, duck });

export const SFX: Record<Sfx, SfxEntry> = {
  jump: s(0.55, 0.08, 4, 3, 40, 0.12),
  walljump: s(0.6, 0.08, 4, 3, 40, 0.15),
  land: s(0.7, 0.08, 4, 3, 50, 0.15),
  step: s(0.55, 0.12, 3, 0, 60, 0.08),
  punch: s(0.8, 0.08, 4, 6, 35, 0.18),
  punch_heavy: s(1.05, 0.06, 3, 7, 50, 0.25),
  kick: s(0.92, 0.07, 3, 6, 45, 0.2),
  whoosh: s(0.7, 0.1, 4, 3, 40, 0.12),
  slash: s(0.62, 0.07, 4, 5, 40, 0.2),
  slash_hit: s(1, 0.07, 3, 7, 40, 0.22),
  thrust: s(0.55, 0.07, 3, 5, 40, 0.16),
  pierce: s(0.85, 0.07, 4, 6, 35, 0.18),
  bow_draw: s(0.38, 0.03, 3, 4, 0, 0.12),
  bow_release: s(0.72, 0.05, 3, 5, 40, 0.2),
  arrow_stick: s(0.75, 0.08, 4, 4, 45, 0.18),
  teppo: s(1.45, 0.04, 3, 8, 60, 0.35, 4),
  dokyu: s(0.42, 0.07, 3, 4, 70, 0.12),
  shuriken: s(0.5, 0.07, 3, 4, 50, 0.15),
  shuriken_bounce: s(0.6, 0.1, 4, 3, 45, 0.2),
  bomb_throw: s(0.45, 0.06, 3, 4, 50, 0.12),
  bomb_fuse: s(0.55, 0.04, 3, 4, 0, 0.08),
  explosion: s(1.8, 0.06, 3, 9, 60, 0.4, 9),
  gust: s(0.85, 0.06, 3, 6, 80, 0.2),
  flame: s(0.55, 0.04, 3, 5, 0, 0.12),
  ignite: s(0.65, 0.07, 3, 5, 80, 0.18),
  thunder_charge: s(0.5, 0.03, 2, 6, 0, 0.15),
  thunder: s(1.7, 0.05, 2, 9, 70, 0.4, 8),
  chain_throw: s(0.5, 0.06, 3, 4, 60, 0.15),
  chain_hit: s(0.8, 0.06, 3, 6, 50, 0.22),
  paint: s(0.5, 0.05, 3, 4, 0, 0.06),
  dragon: s(1.7, 0.03, 1, 10, 500, 0.45, 9),
  block: s(0.68, 0.07, 4, 6, 35, 0.2),
  parry: s(1.15, 0.012, 2, 8, 60, 0.45, 4),
  clash: s(0.95, 0.05, 2, 8, 60, 0.35, 2),
  deflect: s(0.6, 0.07, 4, 5, 40, 0.25),
  pickup: s(0.6, 0.012, 3, 5, 60, 0.25),
  drop: s(0.7, 0.04, 3, 3, 120, 0.3),
  throw: s(0.55, 0.07, 3, 4, 45, 0.15),
  empty: s(0.42, 0.05, 2, 4, 90, 0.12),
  break: s(0.62, 0.12, 4, 4, 55, 0.2),
  splat: s(0.6, 0.12, 4, 5, 45, 0.12),
  death: s(1.7, 0.03, 2, 10, 120, 0.4, 10),
  fall: s(0.6, 0.05, 2, 6, 150, 0.3),
  telegraph: s(0.95, 0.03, 2, 7, 250, 0.25),
  brush_stroke: s(0.8, 0.1, 3, 5, 45, 0.15),
  stamp: s(1.15, 0.03, 2, 8, 90, 0.35, 3),
  paper: s(0.42, 0.08, 3, 3, 90, 0.12),
  taiko: s(1.1, 0.025, 4, 7, 50, 0.4),
};

export const VOICES: Record<Voice, VoiceEntry> = {
  round_1: { gain: 1, priority: 5, stale: 1.6 },
  hajime: { gain: 1.15, priority: 9, stale: 0.5, cuts: true },
  ippon: { gain: 1.1, priority: 8, stale: 1.2, cuts: true },
  aiuchi: { gain: 1.1, priority: 8, stale: 1.2, cuts: true },
  double_kill: { gain: 0.95, priority: 4, stale: 1.2 },
  triple_kill: { gain: 1, priority: 5, stale: 1.5 },
  mikiri: { gain: 0.9, priority: 3, stale: 0.45 },
  ryu: { gain: 1, priority: 6, stale: 0.8 },
  last_two: { gain: 0.9, priority: 4, stale: 1.2 },
};
