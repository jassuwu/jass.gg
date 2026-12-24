/**
 * The light, at any hour. Pure numbers, no graphics calls, so both engines
 * stand in the same evening.
 *
 * Each frame, or whenever the hour or the tint changes:
 *
 *   const l = lightAt(hour, { aspect, tint });
 *   l.from, l.sun          the one light that casts shade
 *   l.over, l.under        what fills the shade
 *   skyColour(l, d)        the sky that way. Written out here once in plain
 *   hazeColour(l, d)       numbers: copy both into your shaders line for line.
 *   const dye = dyeOf(tint)
 *   dye.grass              3x3, over every leaf colour, off and through
 *   dye.soil, dye.page     times the soil; the dark round the graph from above
 *   dye.ramp               the five flat greens, for the graph from above
 *
 * Colours are linear and already exposed: 1 is about as bright as paper gets in
 * the finished picture, and a surface that sends back `r` of its light, facing
 * the sun, is `r * sun` bright. In full shade and facing up it's `r * over`.
 * Nothing needs scaling by the hour after that.
 */
import { resolvePalette } from "../lib/svg";
import type { Tint } from "../view";
import { eveningSun, toward, upright, type Vec3 } from "./camera";

export type Rgb = [number, number, number];

/** When you arrive: a little before sunset. */
export const HOUR = 18.67;
/** When the sun is on the horizon. */
export const SUNRISE = 5.9;
export const SUNSET = 19.6;
/** When the shade changes hands, sun to moon and back. Both are out just then. */
const MOONSET = 5.2;
const MOONRISE = 20.2;

/**
 * How fast the day goes by, in hours a second. All the way round is a minute and a
 * half: slow while the sun's going down, and quick through the afternoon, when the
 * light hardly changes.
 */
const PASSING: [hour: number, rate: number][] = [
  [2, 0.28],
  [5, 0.17],
  [6.6, 0.17],
  [9, 0.5],
  [15, 0.5],
  [18, 0.14],
  [19.6, 0.1],
  [20.6, 0.18],
  [22, 0.28],
];

export interface Light {
  /** Towards the disc in the sky, sun or moon. It can be under the horizon. */
  at: Vec3;
  /**
   * Towards where the light comes from. The same way round, but never as low:
   * a sun three degrees up would lay one day's shade over the next four weeks.
   */
  from: Vec3;
  /** 1 by night: `at`, `from` and `sun` are the moon's. */
  moon: 0 | 1;
  /** 0 by day, 1 at night, for anything that wants to know. */
  night: number;
  /** That light, on something facing it. */
  sun: Rgb;
  /** The disc itself. Brighter than paper, so it blooms. */
  disc: Rgb;
  /** The sky overhead, a third of the way down, and on the horizon by the sun. */
  top: Rgb;
  mid: Rgb;
  low: Rgb;
  /** The horizon everywhere else. By evening it's already blue. */
  away: Rgb;
  /** The air round the sun, on top of the sky. */
  glow: Rgb;
  /** What shade is filled with, from above and from below. */
  over: Rgb;
  under: Rgb;
  /** What distance fades to, looking towards the sun. */
  haze: Rgb;
  /** How much of each, 0 to 1. */
  thick: number;
  mist: number;
  cloud: number;
  stars: number;
  dew: number;
  dust: number;
  flies: number;
}

type Colour =
  "sun" | "top" | "mid" | "low" | "away" | "glow" | "over" | "under" | "haze";
/** [thick, mist, cloud, stars, dew, dust, flies] */
type Air = [number, number, number, number, number, number, number];
type Hour = Record<Colour, Rgb> & { air: Air };

/**
 * The day as a painter would keep it: a dozen hours mixed by hand, and
 * everything between them blended.
 */
const HOURS: [number, Hour][] = [
  [
    2.5,
    {
      sun: [0.18, 0.243, 0.4],
      top: [0.0024, 0.0049, 0.0158],
      mid: [0.0044, 0.0089, 0.0237],
      low: [0.0125, 0.0195, 0.038],
      away: [0.0085, 0.0145, 0.03],
      glow: [0.056, 0.07, 0.104],
      over: [0.034, 0.0535, 0.111],
      under: [0.0065, 0.0091, 0.0157],
      haze: [0.0098, 0.0155, 0.028],
      air: [0.85, 0.9, 0.35, 1, 0.45, 0, 1],
    },
  ],
  [
    4.6,
    {
      sun: [0.12, 0.165, 0.29],
      top: [0.0034, 0.0062, 0.019],
      mid: [0.0073, 0.012, 0.03],
      low: [0.024, 0.026, 0.046],
      away: [0.01, 0.015, 0.032],
      glow: [0.039, 0.042, 0.065],
      over: [0.1, 0.135, 0.23],
      under: [0.0073, 0.0097, 0.0158],
      haze: [0.0126, 0.0168, 0.03],
      air: [0.9, 0.9, 0.5, 0.8, 0.7, 0, 0.3],
    },
  ],
  [
    5.6,
    {
      sun: [0.17, 0.08, 0.067],
      top: [0.0157, 0.0263, 0.068],
      mid: [0.06, 0.055, 0.094],
      low: [0.27, 0.12, 0.1],
      away: [0.045, 0.05, 0.092],
      glow: [0.45, 0.165, 0.096],
      over: [0.38, 0.37, 0.5],
      under: [0.028, 0.0247, 0.028],
      haze: [0.08, 0.055, 0.064],
      air: [1, 1, 0.8, 0.12, 0.9, 0, 0],
    },
  ],
  [
    6.6,
    {
      sun: [2.04, 1.02, 0.47],
      top: [0.039, 0.064, 0.13],
      mid: [0.14, 0.128, 0.155],
      low: [0.39, 0.23, 0.16],
      away: [0.105, 0.115, 0.165],
      glow: [0.93, 0.46, 0.23],
      over: [0.18, 0.215, 0.31],
      under: [0.046, 0.039, 0.0275],
      haze: [0.155, 0.11, 0.095],
      air: [0.95, 1, 0.8, 0, 1, 0.3, 0],
    },
  ],
  [
    8.4,
    {
      sun: [2.9, 2.1, 1.3],
      top: [0.075, 0.18, 0.4],
      mid: [0.26, 0.36, 0.49],
      low: [0.7, 0.65, 0.55],
      away: [0.42, 0.5, 0.58],
      glow: [1.0, 0.75, 0.45],
      over: [0.32, 0.42, 0.57],
      under: [0.1, 0.09, 0.065],
      haze: [0.4, 0.4, 0.39],
      air: [0.7, 0.6, 0.6, 0, 0.8, 0.4, 0],
    },
  ],
  [
    12.5,
    {
      sun: [3.75, 3.2, 2.2],
      top: [0.06, 0.2, 0.55],
      mid: [0.2, 0.42, 0.78],
      low: [0.62, 0.8, 0.95],
      away: [0.55, 0.74, 0.92],
      glow: [0.5, 0.48, 0.42],
      over: [0.42, 0.56, 0.76],
      under: [0.15, 0.14, 0.1],
      haze: [0.42, 0.54, 0.64],
      air: [0.42, 0.1, 0.75, 0, 0, 0.25, 0],
    },
  ],
  [
    16,
    {
      sun: [3.2, 2.5, 1.6],
      top: [0.06, 0.16, 0.4],
      mid: [0.22, 0.34, 0.5],
      low: [0.68, 0.64, 0.54],
      away: [0.4, 0.5, 0.6],
      glow: [0.9, 0.72, 0.44],
      over: [0.33, 0.42, 0.56],
      under: [0.11, 0.1, 0.07],
      haze: [0.36, 0.38, 0.38],
      air: [0.5, 0.15, 0.6, 0, 0, 0.6, 0],
    },
  ],
  [
    18,
    {
      sun: [2.6, 1.52, 0.62],
      top: [0.032, 0.062, 0.155],
      mid: [0.145, 0.112, 0.142],
      low: [0.5, 0.268, 0.115],
      away: [0.074, 0.074, 0.13],
      glow: [1.08, 0.6, 0.225],
      over: [0.148, 0.18, 0.262],
      under: [0.06, 0.045, 0.026],
      haze: [0.175, 0.116, 0.07],
      air: [0.7, 0.4, 0.7, 0, 0, 1, 0],
    },
  ],
  [
    HOUR,
    {
      sun: [2.75, 1.3, 0.41],
      top: [0.02, 0.034, 0.105],
      mid: [0.128, 0.078, 0.118],
      low: [0.56, 0.24, 0.083],
      away: [0.034, 0.03, 0.068],
      glow: [1.28, 0.56, 0.155],
      over: [0.108, 0.13, 0.215],
      under: [0.048, 0.031, 0.0185],
      haze: [0.17, 0.088, 0.05],
      air: [0.8, 0.55, 0.85, 0, 0, 1, 0],
    },
  ],
  [
    19.15,
    {
      sun: [2.4, 0.86, 0.21],
      top: [0.0165, 0.025, 0.083],
      mid: [0.118, 0.058, 0.104],
      low: [0.56, 0.18, 0.058],
      away: [0.028, 0.023, 0.06],
      glow: [1.3, 0.43, 0.098],
      over: [0.098, 0.106, 0.19],
      under: [0.04, 0.0235, 0.0155],
      haze: [0.142, 0.063, 0.043],
      air: [0.85, 0.65, 0.9, 0, 0, 0.8, 0.12],
    },
  ],
  [
    19.8,
    {
      sun: [0.2, 0.078, 0.06],
      top: [0.011, 0.0165, 0.054],
      mid: [0.052, 0.036, 0.08],
      low: [0.33, 0.1, 0.066],
      away: [0.024, 0.02, 0.056],
      glow: [0.53, 0.14, 0.05],
      over: [0.2, 0.19, 0.31],
      under: [0.0234, 0.0164, 0.0175],
      haze: [0.08, 0.039, 0.047],
      air: [0.9, 0.8, 0.9, 0.1, 0.1, 0.2, 0.55],
    },
  ],
  [
    20.6,
    {
      sun: [0.08, 0.104, 0.175],
      top: [0.0053, 0.0098, 0.0335],
      mid: [0.0148, 0.0172, 0.048],
      low: [0.08, 0.039, 0.062],
      away: [0.011, 0.0135, 0.035],
      glow: [0.1, 0.044, 0.049],
      over: [0.12, 0.145, 0.27],
      under: [0.0117, 0.0117, 0.0183],
      haze: [0.0249, 0.0205, 0.037],
      air: [0.9, 0.95, 0.6, 0.6, 0.25, 0, 1],
    },
  ],
  [
    22,
    {
      sun: [0.18, 0.243, 0.4],
      top: [0.0024, 0.0049, 0.0158],
      mid: [0.0044, 0.0089, 0.0237],
      low: [0.0125, 0.0195, 0.038],
      away: [0.0085, 0.0145, 0.03],
      glow: [0.056, 0.07, 0.104],
      over: [0.034, 0.0535, 0.111],
      under: [0.0065, 0.0091, 0.0157],
      haze: [0.0098, 0.0155, 0.028],
      air: [0.85, 0.9, 0.35, 1, 0.45, 0, 1],
    },
  ],
];

const COLOURS = Object.keys(HOURS[0][1]).filter((k) => k !== "air") as Colour[];

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const blend = <T extends number[]>(a: T, b: T, t: number): T =>
  a.map((v, i) => lerp(v, b[i], t)) as T;
const wrap = (h: number): number => ((h % 24) + 24) % 24;
const DEG = Math.PI / 180;

/** What time it is a moment later. `seconds` is a frame or so. */
export function later(hour: number, seconds: number): number {
  const n = PASSING.length;
  const i = Math.max(
    0,
    PASSING.findIndex(([at]) => at > hour),
  );
  const [t1, b] = PASSING[i];
  const [t0, a] = PASSING[(i + n - 1) % n];
  const t = wrap(hour - t0) / wrap(t1 - t0);
  return wrap(hour + seconds * lerp(a, b, t));
}

function mixedAt(h: number): Hour {
  const n = HOURS.length;
  const i = Math.max(
    0,
    HOURS.findIndex(([at]) => at > h),
  );
  const [t1, b] = HOURS[i];
  const [t0, a] = HOURS[(i + n - 1) % n];
  const t = wrap(h - t0) / (wrap(t1 - t0) || 24);
  const out = { air: blend(a.air, b.air, t) } as Hour;
  for (const k of COLOURS) out[k] = blend(a[k], b[k], t);
  return out;
}

/** How high the sun stands, degrees. Low for a long time at either end. */
const CLIMB: [hour: number, height: number][] = [
  [MOONSET, -4],
  [SUNRISE, 0],
  [6.6, 3.2],
  [8.4, 14],
  [12.5, 50],
  [16, 21],
  [18, 5.6],
  [HOUR, 3.4],
  [SUNSET, 0],
  [MOONRISE, -4],
];

/**
 * Where the sun or the moon hangs. `eveningSun` says where the evening one is in
 * the picture; the rest of its way stays in front of the lens too, rising over
 * last year and setting to the right of it, because the whole point is to look
 * at the grass against it.
 */
function hangs(
  h: number,
  aspect: number,
): { bearing: number; height: number; moon: 0 | 1 } {
  const evening = eveningSun(aspect);
  // A phone sees a narrower slice of sky, so the crossing is narrower as well.
  const off = (degrees: number) =>
    evening.bearing + degrees * lerp(1, 0.5, upright(aspect)) * DEG;
  if (h > MOONSET && h < MOONRISE) {
    const i = CLIMB.findIndex(([at]) => at >= h);
    const [h0, e0] = CLIMB[i - 1];
    const [h1, e1] = CLIMB[i];
    return {
      bearing: off((12 * (h - HOUR)) / (HOUR - SUNRISE)),
      height: lerp(e0, e1, (h - h0) / (h1 - h0)) * DEG,
      moon: 0,
    };
  }
  const night = wrap(h - MOONRISE) / wrap(MOONSET - MOONRISE);
  return {
    bearing: off(-10 + 12 * night),
    height: (0.6 + 5.6 * Math.sin(Math.PI * night) ** 0.4) * DEG,
    moon: 1,
  };
}

export interface Seen {
  /** The picture's width over its height: a phone's sun hangs elsewhere. */
  aspect?: number;
  tint?: Tint;
}

export function lightAt(
  hour: number,
  { aspect = 1.6, tint }: Seen = {},
): Light {
  const h = wrap(hour);
  const { bearing, height, moon } = hangs(h, aspect);
  const mixed = mixedAt(h);
  const c = tint
    ? tinted(mixed, tint, moon ? 0 : smooth(-1, 6, height / DEG))
    : mixed;
  const [thick, mist, cloud, stars, dew, dust, flies] = mixed.air;
  // Out while one hands over to the other, so no shadow ever jumps.
  const out = Math.min(Math.abs(h - MOONSET), Math.abs(h - MOONRISE));
  const sun = c.sun.map((v) => v * smooth(0, 0.35, out)) as Rgb;
  return {
    at: toward(bearing, height),
    from: toward(bearing, Math.max(height + 4 * DEG, (moon ? 15 : 9.5) * DEG)),
    moon,
    night: smooth(19.2, 20.8, h) + 1 - smooth(4.6, 6.2, h),
    sun,
    disc: moon
      ? [1.25, 1.3, 1.35]
      : ([5, 4.2, 3.4].map((v, i) => v * mixed.sun[i]) as Rgb),
    top: c.top,
    mid: c.mid,
    low: c.low,
    away: c.away,
    glow: c.glow,
    over: c.over,
    under: c.under,
    haze: c.haze,
    thick,
    mist,
    cloud,
    stars,
    // the sun has it off the grass by the middle of the morning
    dew: h < 14 ? dew * (1 - smooth(8.2, 10.4, h)) : dew,
    dust,
    flies,
  };
}

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** How much a horizon that way belongs to the sun, 0 to 1. */
function facing(l: Light, d: Vec3): number {
  const flat = Math.hypot(d[0], d[2]) * Math.hypot(l.at[0], l.at[2]);
  if (flat < 1e-6) return 0;
  return Math.max(0, (d[0] * l.at[0] + d[2] * l.at[2]) / flat) ** 5;
}

/** The clear sky along `d`, without the disc, the clouds or the stars. */
export function skyColour(l: Light, d: Vec3): Rgb {
  const up = Math.max(0, d[1]);
  const near = facing(l, d);
  const low = blend(l.away, l.low, near);
  // Overhead is the same all round. Halfway down it still leans to the sun.
  const mid = blend(blend(l.away, l.top, 0.5), l.mid, 0.25 + 0.75 * near);
  const c = blend(
    blend(low, mid, 1 - Math.exp(-up * 7)),
    l.top,
    1 - Math.exp(-up * 2.1),
  );
  const g = Math.max(0, dot(d, l.at));
  const air = 0.16 * g ** 5 + 0.3 * g ** 28 + 0.55 * g ** 240;
  return c.map((v, i) => v + l.glow[i] * air) as Rgb;
}

/** What things turn into with distance along `d`: mist, far woods, the field. */
export function hazeColour(l: Light, d: Vec3): Rgb {
  const g = Math.max(0, dot(d, l.at));
  const air = 0.05 * g ** 4 + 0.13 * g ** 16;
  return blend(l.away.map((v) => v * 0.8) as Rgb, l.haze, facing(l, d)).map(
    (v, i) => v + l.glow[i] * air,
  ) as Rgb;
}

// ---- somebody's own colours ----

const linear = (v: number): number =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;

/** #rrggbb to linear. */
export const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Rgb;

const bright = (c: Rgb): number =>
  0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The same brightness, `t` of the way to being that colour. */
function lean(c: Rgb, to: Rgb, t: number): Rgb {
  const l = bright(to);
  // Black has no colour to lean to, so it only takes the colour out.
  const hue = l > 0.003 ? to.map((v) => v / l) : [1, 1, 1];
  return c.map((v, i) => lerp(v, hue[i] * bright(c), t)) as Rgb;
}

/** How far each colour goes to the grass's colour, and to the ground's. */
const LEANS: Record<Colour, [color: number, bg: number]> = {
  // an orange sun would turn purple grass grey
  sun: [0.5, 0],
  glow: [0.35, 0],
  low: [0.45, 0.1],
  haze: [0.45, 0.2],
  mid: [0.45, 0.2],
  over: [0.4, 0.3],
  under: [0.3, 0.2],
  away: [0.3, 0.6],
  top: [0.25, 0.65],
};

/** How white the mist is that a pale ground stands in, for what it fills. */
const MISTY: Partial<Record<Colour, number>> = {
  top: 0.6,
  mid: 0.7,
  low: 0.85,
  away: 0.75,
  haze: 0.7,
  over: 0.45,
};

/** `?theme=dracula` is purple grass at a purple dusk. `up`: how far the sun is. */
function tinted(c: Hour, { color, bg }: Tint, up: number): Hour {
  const out = { ...c };
  const ground = bg ? rgb(bg) : null;
  const pale = bg ? smooth(0.55, 0.9, luminance(bg)) : 0;
  for (const k of COLOURS) {
    const [grass, far] = LEANS[k];
    if (ground) out[k] = lean(out[k], ground, far);
    if (color) out[k] = lean(out[k], rgb(color), grass);
    // A pale ground is the same place in white mist, with room for dark words.
    if (ground && pale && MISTY[k])
      out[k] = blend(
        out[k],
        // white for as long as there's a sun in it
        ground.map((v) => v * MISTY[k]! * lerp(0.4, 2, up)) as Rgb,
        pale * 0.75,
      );
  }
  return out;
}

export interface Dye {
  /** Row by row. Green becomes the chosen colour, greys and golds lean to it. */
  grass: [Rgb, Rgb, Rgb];
  /** Times the colour of the soil, the field and the path. */
  soil: Rgb;
  /** Round the graph from above: the page's own dark, or the chosen ground. */
  page: Rgb;
  /** The flat graph's five colours, bare first. */
  ramp: [Rgb, Rgb, Rgb, Rgb, Rgb];
}

const GREEN = rgb("#39d353");
/** quilt's own background, so from above the grass lies on the page. */
const PAGE = "#0d1117";

/** How bright a #rrggbb looks, 0 to 1, the way quilt's page works it out. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/**
 * What a tint does to everything that has a colour of its own. Brightness is
 * the reading, so it stays: only hue and strength move.
 */
export function dyeOf(tint: Tint = {}): Dye {
  const { color, bg } = tint;
  const theme = bg && luminance(bg) > 0.6 ? "light" : "dark";
  const { levels } = resolvePalette({ theme, color, bg });
  return {
    grass: color
      ? turn(GREEN, rgb(color))
      : [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
    soil: bg ? soilOf(rgb(bg), luminance(bg)) : [1, 1, 1],
    page: rgb(bg ?? PAGE),
    ramp: levels.map(rgb) as Dye["ramp"],
  };
}

/**
 * The matrix that carries one colour's hue to another's and leaves greys grey.
 * A colour is its brightness plus what's left over; the leftovers get turned
 * and stretched in their own plane.
 */
function turn(from: Rgb, to: Rgb): Dye["grass"] {
  const rest = (c: Rgb): [number, number] => {
    // black hasn't got a colour, so it counts as grey
    const l = Math.max(1e-6, bright(c));
    return bright(c) > 1e-6 ? [c[0] / l - 1, c[2] / l - 1] : [0, 0];
  };
  const [ax, ay] = rest(from);
  const [bx, by] = rest(to);
  const size = ax * ax + ay * ay;
  // as complex numbers, b / a
  const re = (bx * ax + by * ay) / size;
  const im = (by * ax - bx * ay) / size;
  const at = (c: Rgb): Rgb => {
    const l = bright(c);
    const [x, y] = [c[0] - l, c[2] - l];
    const r = l + re * x - im * y;
    const b = l + im * x + re * y;
    // green is whatever keeps the brightness
    return [r, (l - 0.2126 * r - 0.0722 * b) / 0.7152, b];
  };
  const columns = [at([1, 0, 0]), at([0, 1, 0]), at([0, 0, 1])];
  return [0, 1, 2].map((r) => columns.map((c) => c[r])) as Dye["grass"];
}

function soilOf(bg: Rgb, light: number): Rgb {
  const hue = lean([1, 1, 1], bg, 0.55);
  // Pale pages stand on chalk, dark ones on loam.
  const lift = lerp(
    lerp(0.75, 1.1, clamp01(light * 5)),
    7,
    smooth(0.5, 0.95, light),
  );
  return hue.map((v) => v * lift) as Rgb;
}
