import type { World } from "../types.ts";

/** How a stroke moves over levelT. Omit for a still stroke. */
export type Motion =
  /** Slides along (dx,dy) and back, sinusoidal. period in ticks, phase 0..1. */
  | { type: "slide"; dx: number; dy: number; period: number; phase: number }
  /** Rotates about (cx,cy) forever. period in ticks for a full turn, sign gives direction. */
  | { type: "spin"; cx: number; cy: number; period: number; phase: number }
  /** Swings about (cx,cy) by +-amp radians. */
  | {
      type: "swing";
      cx: number;
      cy: number;
      amp: number;
      period: number;
      phase: number;
    };

export interface StrokeDef {
  /** Flat x,y,r triples in world units, at levelT 0. Consecutive points ~CHUNK_LEN apart.
   *  r is the collision half-thickness and also the visual half-width of the brush there. */
  pts: number[];
  mat: number; // MatId
  /** Index of this stroke's first segment in World.chunks. Segment i joins point i and i+1. */
  chunk0: number;
  /** Starting hp of each segment. 255 = unbreakable. */
  hp: number;
  motion?: Motion;
}

export const Hz = {
  /** Ink sea rises from the bottom. hz[0] = surface y. */
  Flood: 1,
  /** Still ink sea at a fixed height. hz[0] = surface y. */
  Sea: 2,
  /** Volleys of falling arrows. hz[1] = ticks to next volley, hz[2] = x of volley, hz[3] = width. */
  Rain: 3,
  /** Sideways gusts. hz[1] = current wind accel (signed), hz[2] = ticks to change. */
  Wind: 4,
  /** Lightning strikes. hz[1] = ticks to strike, hz[2] = x. Telegraphs first. */
  Storm: 5,
  /** Embers rise and fall. hz[1] = ticks to next. */
  Embers: 6,
} as const;

export interface HazardDef {
  type: number; // Hz
  /** Type-specific tuning, documented next to the implementation in sim/hazards.ts. */
  params: Record<string, number>;
}

export interface LevelDef {
  id: string;
  /** The character you fight on. */
  kanji: string;
  romaji: string;
  /** One or two words of English. */
  meaning: string;
  /** Three short lines, original. jp is brushed vertically on the paper's margin. */
  haiku: { jp: [string, string, string]; en: [string, string, string] };
  /** In writing order. */
  strokes: StrokeDef[];
  chunkCount: number;
  /** At least MAX_PLAYERS feet positions [x, y], best-separated first. */
  spawns: [number, number][];
  /** Where talismans may fall from: x ranges [x0, x1]. */
  drops: [number, number][];
  hazards: HazardDef[];
  /** Multiplier on gravity. 1 = normal. */
  gravity: number;
  /** Ink wash backdrop: which motif the painter uses. */
  backdrop:
    | "mountains"
    | "river"
    | "bamboo"
    | "moon"
    | "storm"
    | "pines"
    | "waves"
    | "village"
    | "fire"
    | "snow"
    | "void"
    | "blossoms";
  /** 'normal' in the rotation, 'final' only on match point, 'title' = menu, 'lobby' = waiting room. */
  pool: "normal" | "final" | "title" | "lobby";
}

/** Rigid transform of a stroke at a point in time: rotate by `rot` about (cx,cy), then translate. */
export interface Pose {
  cx: number;
  cy: number;
  rot: number;
  tx: number;
  ty: number;
}

export type HazardStep = (w: World, level: LevelDef, dt: number) => void;
