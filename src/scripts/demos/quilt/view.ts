import type { Bed, BedDay } from "./bed";
import type { AccountContributions } from "./lib/types";
import type { Flat } from "./place/camera";

/** The three composed heights. Scrolling slides between them. */
export type View = "above" | "today" | "in";
export const VIEWS: readonly View[] = ["above", "today", "in"];

/** Colours the grass and the air take on for a named or custom look. */
export interface Tint {
  /** The brightest grass, #rrggbb. Absent: green. */
  color?: string;
  /** The ground and the night behind it, #rrggbb. Absent: the page's own. */
  bg?: string;
}

/** What there is to hear in a frame. See ./sound. */
export interface Heard {
  /** Seconds since the last one. */
  dt: number;
  /** 0 to 24. */
  hour: number;
  /** Wind at the camera, 0 to 1. */
  gust: number;
  /** Where the strongest gust is, -1 (left) to 1. */
  gustPan: number;
  /** 0 = down in the grass, 1 = far above. */
  altitude: number;
  /** Null: nobody's touching it. */
  hand: {
    /** Its own widths a second, 0 when still. A brisk stroke is 10 to 20. */
    speed: number;
    /** What it's in. Everything off the bed is dry stubble. */
    on: "grass" | "soil" | "stubble";
    /** 1 as near as what you're looking at, and less further off. */
    near: number;
    /** -1 (left) to 1. */
    pan: number;
    /** How tall the day under it grew, 0 (bare soil) to 1. */
    height: number;
    /** How thick, 0 to 1. */
    density: number;
    /** 0 = fescue, 1 = barley. */
    stiffness: number;
  } | null;
}

export interface BedSetup {
  canvas: HTMLCanvasElement;
  accounts: AccountContributions[];
  /**
   * The flat graph the grass comes up out of: the corner of its first column
   * and Sunday's row on the canvas, and a patch's size, in CSS pixels.
   */
  flat?(): Flat | undefined;
  /** Hold the clock at this second and only draw when something changes. */
  still?: number;
  /** Which day is under the hand, and where the hand is on the canvas. */
  onPoint?(day: BedDay | null, x: number, y: number): void;
  /** A press that didn't drag anything, and whether there was grass under it. */
  onPress?(grass: boolean): void;
  onFrame?(heard: Heard): void;
  /** The graphics card went away and took the grass with it. */
  onGone?(): void;
}

/** A bed that's growing on a canvas. */
export interface LiveBed {
  /** Settles when it could start at once, rejects if it never will. */
  readonly ready: Promise<void>;
  readonly bed: Bed;
  readonly hour: number;
  /** How many times faster than its own pace the day goes by, at that hour. */
  haste: (hour: number) => number;
  /**
   * The flat graph as grass, just before sunset. The canvas has to be on the
   * page. Settles when the first frame of it is on screen.
   */
  begin(): Promise<void>;
  /** Down out of it, to where you'd stand. */
  open(): void;
  /** Back up over the flat graph. Settles when it's lying on it again. */
  close(): Promise<void>;
  /** Stands still where it is, and draws nothing until it's told to. */
  rest(): void;
  /** And on from there. */
  wake(): void;
  /** Gives back everything that's as big as the picture, until it's drawn again. */
  rinse(): void;
  /** A hand that isn't a pointer on the canvas, in CSS pixels. */
  hand(x: number, y: number): void;
  stats(): Record<string, unknown>;
  destroy(): void;
}

export type StartBed = (setup: BedSetup) => LiveBed;
