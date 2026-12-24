/**
 * WHAT IT LOOKS LIKE. sky.ts knows where things are; this decides how bright
 * the eye would find them, which way the window faces, what the weather is
 * doing, and how the light lands on the page. Every number that is taste
 * rather than astronomy is in this file.
 *
 * What is true: the sun, moon, planets, stars, the phase, the season, the
 * colours of the air. What is made up: the clouds, the rain, and the town.
 */
import type { Shot } from "./gl";
import { altOf, azOf, dot, unit } from "./sky";
import type { Place, Sky, Vec } from "./sky";

const D = Math.PI / 180;
const { min, max, exp, log10, tan, atan, sin, cos, abs, floor } = Math;
export const clamp = (x: number, a = 0, b = 1): number => min(b, max(a, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Piecewise-linear through [x, y] pairs. */
const curve = (
  pts: readonly (readonly [number, number])[],
  x: number,
): number => {
  let i = 1;
  while (i < pts.length - 1 && x > pts[i][0]) i++;
  const [a, b] = [pts[i - 1], pts[i]];
  return mix(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0])));
};

/* ---- light ---- */

/** log10 of how bright the sky is in the direction of a lamp at this altitude,
 * against the lamp's own strength. Read back from the sky-view table itself
 * (.scratch/overnight/tools/window/calib.js), so it moves if the air does. The
 * eye covers all eight decades, and so must this. */
const METER = [
  [-20, -9.96],
  [-18, -9.08],
  [-16, -8.37],
  [-14, -7.56],
  [-12, -6.61],
  [-10, -5.72],
  [-8, -4.9],
  [-6, -4.1],
  [-4, -3.36],
  [-2, -2.75],
  [0, -2.26],
  [2, -1.95],
  [4, -1.76],
  [10, -1.52],
  [20, -1.41],
  [60, -1.4],
] as const;
/** How bright that is allowed to look: a night stays darker than a noon. */
const KEY = [
  [-8.7, 0.017],
  [-7.6, 0.026],
  [-6.6, 0.03],
  [-4.9, 0.06],
  [-3.4, 0.085],
  [-2.3, 0.14],
  [-1.6, 0.29],
  [-1.3, 0.35],
] as const;
/** The faintest star the eye would find against it. */
const FAINTEST = [
  [-8.7, 6],
  [-8, 5.6],
  [-7.2, 4.6],
  [-6.6, 3.6],
  [-5.5, 1.4],
  [-4.9, 0.2],
  [-4.1, -1.5],
  [-3.4, -3.2],
  [-2.3, -4.6],
  [-1.6, -5.4],
] as const;
/** Airglow, starlight and other people's lamps: the floor. */
const FLOOR = 2e-9;
const MOON_E = 2.5e-6;

/** What colour a patch of sun is on a wall, by how high the sun stands. Not
 * the disc's own colour, which near the horizon is far redder than anything
 * it lights: half of what arrives is the glow around it. */
const PATCH = {
  g: [
    [0, 0.52],
    [3, 0.64],
    [9, 0.77],
    [22, 0.88],
    [60, 0.95],
  ],
  b: [
    [0, 0.26],
    [3, 0.33],
    [9, 0.5],
    [22, 0.72],
    [60, 0.87],
  ],
} as const;

/* ---- weather, which is invented ---- */

const hash = (n: number): number => {
  const x = sin(n * 127.1) * 43758.5453;
  return x - floor(x);
};
const wander = (x: number): number => {
  const i = floor(x);
  const f = x - i;
  return mix(hash(i), hash(i + 1), f * f * (3 - 2 * f));
};

export interface Weather {
  cover: number;
  thick: number;
  ice: number;
  rain: number;
}

/** The same hour in the same zone always has the same weather, so two people
 * in one city who compare windows see one sky. */
export function weatherAt(ms: number, place: Place, sunAlt = 0): Weather {
  const h = ms / 3.6e6;
  const s = floor(place.lat) * 7.3 + floor(place.lng) * 1.9;
  const w = wander(h / 7 + s);
  const front = wander(h / 19 + s + 40.7);
  const wet = smooth(0.8, 0.93, front);
  /* Fair-weather cloud is made by warm ground, so it thins out overnight. */
  const fair = (0.13 + 0.3 * w) * mix(0.72, 1, smooth(-12, 12, sunAlt));
  return {
    cover: clamp(fair + 0.42 * wet, 0.1, 0.84),
    thick: 13 + 12 * wander(h / 5 + s + 11) + 6 * wet,
    ice: clamp(0.15 + 0.68 * wander(h / 9 + s + 23) - 0.4 * wet),
    rain: smooth(0.35, 0.9, wet),
  };
}

/* ---- which way the window faces ---- */

/** Worth turning to when neither lamp is up: the galaxy's centre, Orion, the
 * Summer Triangle, the Southern Cross. Right ascension, declination, worth. */
const SIGHTS = [
  [266, -29, 1.5],
  [84, 0, 1.2],
  [300, 32, 0.9],
  [187, -60, 0.9],
] as const;

/** Toward the light. The sun while there is any of it, then the moon, then
 * the best stars. A window is put in the wall that faces the view. */
function toward(sky: Sky): number {
  const sun = altOf(sky.sun);
  const moon = altOf(sky.moon);
  /* A big moon is worth staying with until the dawn has something to say. */
  if (sun > (sky.lit > 0.5 && moon > 8 ? -15 : -19)) return azOf(sky.sun);
  if (moon > 2 && sky.lit > 0.06) return azOf(sky.moon);
  let best = 180;
  let worth = 0;
  for (const [ra, de, w] of SIGHTS) {
    const e: Vec = [
      cos(ra * D) * cos(de * D),
      sin(ra * D) * cos(de * D),
      sin(de * D),
    ];
    const t = sky.turn;
    const v: Vec = [
      t[0] * e[0] + t[3] * e[1] + t[6] * e[2],
      t[1] * e[0] + t[4] * e[1] + t[7] * e[2],
      t[2] * e[0] + t[5] * e[1] + t[8] * e[2],
    ];
    const a = altOf(v);
    const s = w * smooth(2, 25, a) * smooth(95, 45, a);
    if (s > worth) [worth, best] = [s, azOf(v)];
  }
  return best;
}

/** The light is never dead centre: it sits to the side it came from. */
const lean = (az: number): number => clamp(1.7 * sin(az * D), -1, 1);

/** The house across the way stands where the window looks at bedtime, on the
 * far side of the picture from the light. */
export const homeOf = (sky: Sky): number => {
  const az = toward(sky);
  return az + 21 * (lean(az) || 1);
};

/**
 * The same question for a clock that is moving. The raw answer jumps from the
 * moon to the dawn in one step; a head turns. So it is averaged over a stretch
 * of time that is nothing at the present and widens as the clock leaves it,
 * turning past the equator's side of the sky when the two are opposite.
 */
export function facing(
  at: (offset: number) => Sky,
  offset: number,
  away: number,
  place: Place,
): number {
  const width = min(55, abs(away) / 60000);
  if (width < 1) return toward(at(offset));
  const mid = place.lat >= 0 ? 180 : 0;
  const rel = (az: number): number => ((az - mid + 540) % 360) - 180;
  let prev: number | undefined;
  let sum = 0;
  let n = 0;
  for (let i = -5; i <= 5; i++) {
    let a = rel(toward(at(offset + (i / 5) * width * 60000)));
    if (prev !== undefined) {
      const near = prev + ((((a - prev + 540) % 360) + 360) % 360) - 180;
      /* Opposite each other, either way round is as short: pass the equator. */
      a = abs(near - prev) > 130 ? a : near;
    }
    prev = a;
    const w = 1 - abs(i) / 6;
    sum += a * w;
    n += w;
  }
  return sum / n + mid;
}

/* ---- the town ---- */

/** The share of windows still lit, by the reader's hour. */
const LIT = [
  [0, 0.13],
  [2, 0.05],
  [4, 0.045],
  [5, 0.09],
  [6.5, 0.2],
  [16, 0.25],
  [19, 0.55],
  [21, 0.5],
  [23, 0.24],
  [24, 0.13],
] as const;
/** His lamp. The murmur says he has been in bed since 9:15, so it is out. */
const BED = 21.25;

/* ---- the whole decision ---- */

export interface Moment {
  ms: number;
  sky: Sky;
  place: Place;
  /** The reader's hour, 0 to 24, with its fraction. */
  hour: number;
  /** Azimuth the window faces. */
  face: number;
  /** Where the house across the way stands. */
  home: number;
  weather: Weather;
  /** Seconds the clouds have been moving. */
  drift: number;
  /** Seconds of ordinary time, for twinkle, rain and grain. */
  time: number;
  /** The opening, device px, y up from the canvas's own bottom. */
  rect: [number, number, number, number];
  /** The canvas, css px, so the light can die before it reaches the edge. */
  canvas: [number, number];
  /** The picture's size in device px, which need not match the opening's. */
  picture: [number, number];
  dpr: number;
  /** 0 on the page, 1 when the opening has swallowed the screen. */
  open: number;
  scale: number;
  dark: boolean;
  eye: [number, number];
  steps: number;
  still: boolean;
  meteor?: { a: Vec; b: Vec; k: number };
  jet?: { at: Vec; tail: Vec; flash: number; red: number; trail: number };
}

/** The horizon is a lens: it lifts whatever is near it by half a degree. */
function lift(v: Vec): Vec {
  const a = altOf(v);
  if (a < -2) return v;
  const up = 1.02 / tan((a + 10.3 / (a + 5.11)) * D) / 60;
  const b = (a + clamp(up, 0, 0.6)) * D;
  const flat = Math.hypot(v[0], v[2]) || 1;
  return [(v[0] / flat) * cos(b), sin(b), (v[2] / flat) * cos(b)];
}

export function compose(m: Moment): Shot {
  const { sky, open, weather: w } = m;
  const sun = lift(sky.sun);
  const moon = lift(sky.moon);
  const sunAlt = altOf(sun);
  const moonAlt = altOf(moon);

  /* How much light there is, and so how wide the eye has opened. It never
     opens all the way: night has to stay darker than day. */
  const L = log10(
    10 ** curve(METER, sunAlt) +
      MOON_E * sky.moonlight * 10 ** curve(METER, moonAlt) +
      FLOOR,
  );
  const night = smooth(-5, -7, L);
  /* Out of the window, away from the lamp on this side of it, the eye goes on
     opening. A full moon really does drown the stars. Nobody leaning out into
     the night has ever been glad of that, so the open window lets the sky go
     dark behind it and keeps them. */
  const deep = open * night * smooth(-11, -16, sunAlt);
  const expo = (curve(KEY, L) / 10 ** L) * (1 - 0.62 * deep);
  const lamps = smooth(-2.9, -4.6, L);
  const lim = max(curve(FAINTEST, L) + 0.35 * open, 5.9 * deep);

  /* The camera. */
  const [rw, rh] = [m.rect[2] / m.dpr, m.rect[3] / m.dpr];
  const foc = mix(0.98 * rh, max(0.46 * rw, 0.56 * rh), open);
  const horizon = mix(0.13, 0.12, open);
  let pitch = atan(((0.5 - horizon) * rh) / foc) / D;
  /* At night it is worth looking up for the moon. */
  const high = moonAlt - atan((0.17 * rh) / foc) / D;
  if (night > 0 && high > pitch && sky.lit > 0.06)
    pitch = mix(pitch, min(high, 88), smooth(-12, -19, sunAlt));
  const aside = mix(9, 12, open) * lean(m.face);
  const az = (m.face + aside) * D;
  const p = pitch * D;
  const F: Vec = [sin(az) * cos(p), sin(p), -cos(az) * cos(p)];
  const R: Vec = [cos(az), 0, sin(az)];
  const U: Vec = [-sin(az) * sin(p), cos(p), cos(az) * sin(p)];
  const [pw, ph] = m.picture;
  const fy = foc * (ph / rh);
  const asp = pw / ph / (rw / rh);
  const project = (v: Vec): [number, number] => {
    const z = max(0.02, dot(v, F));
    return [pw / 2 + (fy * asp * dot(v, R)) / z, ph / 2 + (fy * dot(v, U)) / z];
  };
  const px = (ph / rh) * mix(0.62, 0.72, open);

  const sunE = [1, 0.965, 0.93].map((c) => c * expo);
  const moonE = [1, 0.97, 0.92].map(
    (c) => c * expo * MOON_E * sky.moonlight * smooth(-9, -4, moonAlt),
  );
  const dim = min(1, expo / 7e6);
  const hush = curve(LIT, m.hour);
  const glow = [1, 0.62, 0.42].map(
    (c) => c * 0.036 * dim * (0.45 + hush) * (1 + 0.6 * w.cover),
  );

  /* How the light comes through onto the page: the sun if it is up, else the
     moon. Where it lands follows the real azimuth; how high it comes from is
     held to a range that reaches the words. */
  const useSun = sunAlt > -0.8;
  const lamp = useSun ? sun : moon;
  const la = altOf(lamp);
  const turn = ((((azOf(lamp) - az / D + 540) % 360) + 360) % 360) - 180;
  const patch: Vec = useSun
    ? [1, curve(PATCH.g, la), curve(PATCH.b, la)]
    : [0.62, 0.78, 1];
  const strength = useSun
    ? curve(
        [
          [-0.8, 0],
          [1, 0.26],
          [6, 0.3],
          [20, 0.24],
          [60, 0.15],
        ],
        la,
      )
    : 0.15 *
      sky.moonlight ** 0.45 *
      smooth(0, 8, la) *
      smooth(-10, -16, sunAlt);
  const veil = 1 - 0.75 * smooth(0.5, 0.8, w.cover);
  const poolC = patch.map(
    (c) => c * strength * veil * smooth(105, 80, abs(turn)),
  );
  const slope = clamp(
    tan(clamp(la, 24, 52) * D) / cos(clamp(turn, -60, 60) * D),
    0.3,
    1.6,
  );

  const met = m.meteor && [...project(m.meteor.a), ...project(m.meteor.b)];
  const jet = m.jet && [...project(m.jet.at), m.jet.flash, m.jet.red];
  const trail = m.jet && [
    ...project(m.jet.tail),
    m.jet.trail,
    min(1.2, expo * 0.03 * max(0.02, smooth(-6, 4, sunAlt))),
  ];

  return {
    rect: m.rect,
    dpr: m.dpr,
    air: { uSun: sun, uMoon: moon, uSunE: sunE, uMoonE: moonE },
    view: {
      uR: R,
      uU: U,
      uF: F,
      uC: [pw / 2, ph / 2],
      uFoc: fy,
      uAsp: asp,
      uPx: px,
      uTime: m.time % 1000,
    },
    clouds: {
      uWx: [w.cover, w.thick, w.ice, m.drift * 0.0011],
      uWind: [m.drift * 0.021, m.drift * 0.009],
      uTown: glow.map((c) => c * 1.5),
      uSteps: m.steps,
      uJit: 0,
    },
    scene: {
      uMoonSun: sky.moonSun,
      uMoonN: sky.moonNorth,
      uEcl: sky.ecliptic,
      uTurn: sky.turn,
      uMoonR: mix(0.074, 0.043, open) * sky.moonSize,
      /* The two are the same size in the sky. High up nobody can look at the
         sun for long enough to know, so there it is a point with a glare. */
      uSunUp: smooth(-1.3, 0, sunAlt),
      uRose: 0.85 * exp(-(((sunAlt + 4.4) / 2) ** 2)) * (1 - w.cover * 0.6),
      uSunR: mix(0.066, 0.043, open) * mix(1, 0.5, smooth(3, 22, sunAlt)),
      /* By day the moon is honest cloud-white against the blue. By night the
         eye holds it just short of blinding, so the seas still show. */
      uMoonB: min(0.05 * expo, 2.3),
      uHalo: 0.5 * night * sky.lit ** 2,
      uShine: 0.055 * (1 - sky.lit) ** 1.5 * night,
      uGlow: [0.42, 0.72, 1.15].map((c) => c * 0.0062 * dim),
      uTown: glow,
      uDust: smooth(-7.2, -8.4, L) * (1 - 0.35 * hush),
      /* With no moon about it needs less help. */
      uDark:
        max(smooth(-7.2, -8.4, L), 0.8 * deep) *
        (1 - 0.35 * hush * (1 - deep)) *
        (1 + mix(1.9, 1, smooth(-7.2, -8.4, L)) * deep),
    },
    stars: {
      uTurn: sky.turn,
      uLim: lim,
      uGain: mix(0.55, 0.95, open) * (1 + 1.1 * deep),
      uTwk: m.still ? 0 : 1,
    },
    town: {
      uLamp: [1.5, 1.25, 1.1],
      uNight: lamps,
      uLate: hush,
      uYaw: m.face + aside,
      uHome: ((m.home + 540) % 360) - 180,
      uHomeOn: lamps * (m.hour > 12 && m.hour < BED ? 1 : 0),
      uMet: met ?? [0, 0, 0, 0],
      uMetI: m.meteor?.k ?? 0,
      uJet: jet ?? [0, 0, 0, 0],
      uTrail: trail ?? [0, 0, 0, 0],
    },
    glass: {
      uCanvas: m.canvas,
      uScale: m.scale,
      uOpen: open,
      uDarkRoom: m.dark ? 1 : 0,
      uNight: night,
      uRain: m.still ? w.rain * 0.8 : w.rain,
      uTime: m.time % 1000,
      uEye: m.eye,
      uPool: [tan(clamp(turn, -52, 52) * D), slope, 0.62, 0],
      uPoolC: poolC,
      uSpillK: mix(0.13, 0.26, lamps),
      /* The eye adapts locally: across a dusk sky it holds the bright horizon
         and the dark overhead at once, which no single exposure can. */
      uSqueeze:
        0.1 - 0.1 * night + 0.3 * smooth(-1.7, -3, L) * smooth(-7, -5.8, L),
    },
    bodies: sky.planets.map((q) => ({ ...q, dir: unit(lift(q.dir)) })),
  };
}
