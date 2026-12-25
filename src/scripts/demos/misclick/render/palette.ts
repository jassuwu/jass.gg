// Colour. Players are light sources, so their colours are linear light: orange and blue are chosen
// to add up to white where two people meet.

import type { Sky } from "./light";
import type { RGB } from "./stage";

export const PLAYER: RGB[] = [
  [1, 0.4, 0.07],
  [0.07, 0.42, 1],
  [0.42, 1, 0.1],
  [0.85, 0.16, 0.95],
];
export const PLAYER_NAMES = ["orange", "blue", "green", "violet"];

export const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** The same hue as paint rather than as a lamp: lighter, for things drawn over the world. */
export const paint = (c: RGB): RGB => [
  Math.sqrt(c[0]),
  Math.sqrt(c[1]),
  Math.sqrt(c[2]),
];

/** 8 by 8 desktop patterns, one byte a row. */
const PATTERNS: Record<string, number[]> = {
  weave: [0xf8, 0x74, 0x22, 0x47, 0x8f, 0x17, 0x22, 0x71],
  bricks: [0xff, 0x80, 0x80, 0x80, 0xff, 0x08, 0x08, 0x08],
  dots: [0x88, 0x00, 0x22, 0x00, 0x88, 0x00, 0x22, 0x00],
  scales: [0x80, 0x80, 0x41, 0x3e, 0x08, 0x08, 0x14, 0xe3],
  basket: [0xff, 0x01, 0x01, 0x01, 0xff, 0x10, 0x10, 0x10],
  thatch: [0xf8, 0x88, 0x88, 0x88, 0x8f, 0x88, 0x88, 0x88],
  confetti: [0xb1, 0x30, 0x03, 0x1b, 0xd8, 0xc0, 0x0c, 0x8d],
  tiles: [0x80, 0x40, 0x20, 0x00, 0x02, 0x04, 0x08, 0x00],
};

export interface Theme {
  name: string;
  pattern: string;
  a: string;
  b: string;
  night: RGB;
  ambient: RGB;
  exposure: number;
  sky: Sky;
  blinds?: boolean;
}

const dark: Sky = { color: [0, 0, 0] };
export const THEMES: Theme[] = [
  {
    name: "platinum",
    pattern: "weave",
    a: "#b9bdc4",
    b: "#9da2ab",
    night: [0.075, 0.085, 0.115],
    ambient: [0.016, 0.018, 0.024],
    exposure: 2.6,
    sky: dark,
  },
  {
    name: "teal",
    pattern: "dots",
    a: "#a3c2be",
    b: "#7ea6a2",
    night: [0.03, 0.105, 0.115],
    ambient: [0.008, 0.026, 0.027],
    exposure: 2.8,
    sky: dark,
  },
  {
    name: "plum",
    pattern: "scales",
    a: "#c2b2c7",
    b: "#a391a9",
    night: [0.12, 0.06, 0.125],
    ambient: [0.024, 0.012, 0.026],
    exposure: 2.8,
    sky: dark,
  },
  {
    name: "brick",
    pattern: "bricks",
    a: "#cbb5ac",
    b: "#a99085",
    night: [0.135, 0.062, 0.058],
    ambient: [0.028, 0.013, 0.011],
    exposure: 2.8,
    sky: dark,
  },
  {
    name: "moss",
    pattern: "thatch",
    a: "#b8c0ab",
    b: "#97a288",
    night: [0.062, 0.095, 0.05],
    ambient: [0.013, 0.022, 0.009],
    exposure: 2.8,
    sky: dark,
  },
  // Light mode. The window blinds are open and everything throws a shadow.
  {
    name: "light mode",
    pattern: "tiles",
    a: "#d9d6cc",
    b: "#bdb9ad",
    night: [0.19, 0.2, 0.27],
    ambient: [0.05, 0.05, 0.06],
    exposure: 2.3,
    sky: { color: [0.1, 0.105, 0.13], sun: [-0.86, -0.51, 26, 60] },
    blinds: true,
  },
];
/** Laid with one 8 by 8 tile: a pixel at a time took a tenth of a second at the size of a window. */
export function wallpaper(c: CanvasRenderingContext2D, t: Theme) {
  const tile = document.createElement("canvas"),
    p = PATTERNS[t.pattern];
  tile.width = tile.height = 8;
  const g = tile.getContext("2d")!;
  g.fillStyle = t.a;
  g.fillRect(0, 0, 8, 8);
  g.fillStyle = t.b;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      if ((p[y] >> (7 - x)) & 1) g.fillRect(x, y, 1, 1);
  c.fillStyle = c.createPattern(tile, "repeat")!;
  c.fillRect(-800, -800, 4000, 4000);
}
