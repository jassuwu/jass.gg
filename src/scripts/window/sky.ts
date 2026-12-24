/**
 * WHAT IS UP THERE. Everything a clock can know about the sky: where the
 * sun, the moon and five planets stand for this instant and this place, how
 * much of the moon is lit, and which way the stars have turned. No network,
 * no geolocation prompt: the place is the time zone's principal city.
 *
 * Moon: the leading terms of Meeus, Astronomical Algorithms ch. 47 (about
 * 0.03°, then corrected for standing on the ground rather than at the
 * centre of the earth, which moves it by up to a degree). Sun: the
 * Astronomical Almanac's low-precision series (0.01°). Planets: Standish's
 * approximate elements, 1800–2050 (a few arcminutes). Checked against JPL
 * Horizons; numbers in the hand-back report.
 *
 * World frame, right-handed: x east, y up, z south. Vectors are unit length.
 */
import { ZONES } from "./zones";

export type Vec = [number, number, number];
export interface Place {
  lat: number;
  lng: number;
}

const D = Math.PI / 180;
const { sin, cos, atan2, sqrt, asin, hypot, abs } = Math;
const sind = (a: number): number => sin(a * D);
const cosd = (a: number): number => cos(a * D);
export const dot = (a: Vec, b: Vec): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = ([x, y, z]: Vec): Vec => {
  const l = hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
/** Degrees above the horizon, and degrees round from north through east. */
export const altOf = (v: Vec): number => asin(v[1]) / D;
export const azOf = (v: Vec): number => (atan2(v[0], -v[2]) / D + 360) % 360;

/* ---- where ---- */

/** Minutes ahead of UTC at an instant, in a named zone or the reader's own. */
export function offsetAt(ms: number, zone?: string): number {
  if (!zone) return -new Date(ms).getTimezoneOffset();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(ms);
  const n = (type: string): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(
    n("year"),
    n("month") - 1,
    n("day"),
    n("hour"),
    n("minute"),
  );
  return Math.round((wall - ms) / 60000);
}

/**
 * A known zone is a point on the map. An unknown one still gives itself away:
 * standard time puts the longitude within a few degrees, and the season the
 * clocks go forward says which hemisphere. No summer time at all usually
 * means the tropics.
 */
export function placeOf(zone: string | undefined, ms: number): Place {
  const cut = zone?.indexOf("/") ?? -1;
  if (zone && cut > 0) {
    const name = zone.slice(cut + 1);
    const hit = ZONES[zone.slice(0, cut)]
      ?.split(" ")
      .map((s) => /^(.+?)([+-]\d+)([+-]\d+)$/.exec(s))
      .find((m) => m?.[1] === name);
    if (hit) return { lat: Number(hit[2]), lng: Number(hit[3]) };
  }
  let known = zone;
  try {
    offsetAt(ms, zone);
  } catch {
    known = undefined;
  }
  const y = new Date(ms).getUTCFullYear();
  const jan = offsetAt(Date.UTC(y, 0, 5), known);
  const jul = offsetAt(Date.UTC(y, 6, 5), known);
  return {
    lat: jan > jul ? -34 : jul > jan ? 44 : 18,
    lng: Math.min(jan, jul) / 4,
  };
}

/* ---- the series ---- */

/* D, M, M', F; longitude (1e-6 deg); distance (km). */
const MOON_LR = [
  [0, 0, 1, 0, 6288774, -20905],
  [2, 0, -1, 0, 1274027, -3699],
  [2, 0, 0, 0, 658314, -2956],
  [0, 0, 2, 0, 213618, -570],
  [0, 1, 0, 0, -185116, 49],
  [0, 0, 0, 2, -114332, -3],
  [2, 0, -2, 0, 58793, 246],
  [2, -1, -1, 0, 57066, -152],
  [2, 0, 1, 0, 53322, -171],
  [2, -1, 0, 0, 45758, -205],
  [0, 1, -1, 0, -40923, -130],
  [1, 0, 0, 0, -34720, 109],
  [0, 1, 1, 0, -30383, 105],
  [2, 0, 0, -2, 15327, 10],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 80],
  [4, 0, -1, 0, 10675, -35],
  [0, 0, 3, 0, 10034, -23],
  [4, 0, -2, 0, 8548, -22],
  [2, 1, -1, 0, -7888, 24],
  [2, 1, 0, 0, -6766, 31],
] as const;
const MOON_B = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
] as const;

/* a, e, I, L, peri, node, then the per-century rates of e, L, peri, node. */
const ELEMENTS = {
  earth: [
    1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, -4.4e-5,
    35999.37244981, 0.32327364, 0,
  ],
  mercury: [
    0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593,
    1.9e-5, 149472.67411175, 0.16047689, -0.12534081,
  ],
  venus: [
    0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255,
    -4.1e-5, 58517.81538729, 0.00268329, -0.27769418,
  ],
  mars: [
    1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891,
    7.9e-5, 19140.30268499, 0.44441088, -0.29257343,
  ],
  jupiter: [
    5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909,
    -1.3e-4, 3034.74612775, 0.21252668, 0.20469106,
  ],
  saturn: [
    9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448,
    -5.1e-4, 1222.49362201, -0.41897216, -0.28867794,
  ],
} as const;

/** Heliocentric ecliptic position, J2000, in astronomical units. */
function helio(el: readonly number[], T: number): Vec {
  const e = el[1] + el[6] * T;
  const peri = el[4] + el[8] * T;
  const node = el[5] + el[9] * T;
  const M = (((el[3] + el[7] * T - peri) % 360) + 360) % 360;
  let E = M * D;
  for (let i = 0; i < 6; i++) E -= (E - e * sin(E) - M * D) / (1 - e * cos(E));
  const x = el[0] * (cos(E) - e);
  const y = el[0] * sqrt(1 - e * e) * sin(E);
  const [w, o, I] = [(peri - node) * D, node * D, el[2] * D];
  const u = x * cos(w) - y * sin(w);
  const v = x * sin(w) + y * cos(w);
  return [
    u * cos(o) - v * sin(o) * cos(I),
    u * sin(o) + v * cos(o) * cos(I),
    v * sin(I),
  ];
}

/** What the planets are worth at one astronomical unit, and with phase. */
const BRIGHT = {
  mercury: (i: number) => -0.42 + 0.038 * i - 2.73e-4 * i * i + 2e-6 * i ** 3,
  venus: (i: number) => -4.4 + 9e-4 * i + 2.39e-4 * i * i - 6.5e-7 * i ** 3,
  mars: (i: number) => -1.52 + 0.016 * i,
  jupiter: (i: number) => -9.4 + 0.005 * i,
  saturn: () => -9.2,
};
/** B-V, so a planet colours itself by the same rule as a star. */
const TINT = { mercury: 0.9, venus: 0.8, mars: 1.4, jupiter: 0.85, saturn: 1 };

export interface Planet {
  name: keyof typeof TINT;
  dir: Vec;
  mag: number;
  bv: number;
}

export interface Sky {
  /** Degrees the sidereal day has turned, for this meridian. */
  lst: number;
  /** Column-major rotation, equatorial to world: feed it to a shader. */
  turn: number[];
  sun: Vec;
  moon: Vec;
  /** Where the sun is as seen from the moon: this is what draws the phase. */
  moonSun: Vec;
  /** The moon's own north, so its face is the right way up. */
  moonNorth: Vec;
  /** Share of the disc that is lit, 0 to 1. */
  lit: number;
  /** Moonlight against full moon at its mean distance. */
  moonlight: number;
  /** Apparent size against the mean. */
  moonSize: number;
  /** North pole of the ecliptic: the zodiacal light lies along its equator. */
  ecliptic: Vec;
  planets: Planet[];
}

/** `turned` is the instant to take the earth's rotation from, for a day that
 * has to end exactly where it began. Anyone else wants them the same. */
export function skyAt(ms: number, { lat, lng }: Place, turned = ms): Sky {
  const n = ms / 86400000 + 2440587.5 - 2451545;
  /* Ephemeris time runs about 69 seconds ahead of the clock. */
  const T = (n + 69 / 86400) / 36525;
  const eps = 23.4393 - 0.013 * T;
  const gmst = 280.46061837 + 360.98564736629 * (n + (turned - ms) / 86400000);
  const lst = (((gmst + lng) % 360) + 360) % 360;

  const [sl, cl] = [sind(lst), cosd(lst)];
  const [sp, cp] = [sind(lat), cosd(lat)];
  /* prettier-ignore */
  const turn = [
    -sl, cp * cl,  sp * cl,
     cl, cp * sl,  sp * sl,
     0,  sp,      -cp,
  ];
  const world = ([x, y, z]: Vec): Vec => [
    turn[0] * x + turn[3] * y + turn[6] * z,
    turn[1] * x + turn[4] * y + turn[7] * z,
    turn[2] * x + turn[5] * y + turn[8] * z,
  ];
  const [se, ce] = [sind(eps), cosd(eps)];
  const fromEcliptic = ([x, y, z]: Vec): Vec =>
    world([x, y * ce - z * se, y * se + z * ce]);
  const polar = (lon: number, b: number, r = 1): Vec => [
    r * cosd(lon) * cosd(b),
    r * sind(lon) * cosd(b),
    r * sind(b),
  ];

  /* The sun. */
  const g = 357.528 + 35999.05 * T;
  const sunLon =
    280.46 + 36000.7698 * T + 1.915 * sind(g) + 0.02 * sind(2 * g) - 0.0057;
  const sunKm = 149597871 * (1.00014 - 0.01671 * cosd(g));
  const sunE = polar(sunLon, 0, sunKm);

  /* The moon. */
  const Lm = 218.3164477 + 481267.88123421 * T;
  const args = [
    297.8501921 + 445267.1114034 * T,
    357.5291092 + 35999.0502909 * T,
    134.9633964 + 477198.8675055 * T,
    93.272095 + 483202.0175233 * T,
  ];
  const sum = (r: readonly number[]): number =>
    r[0] * args[0] + r[1] * args[1] + r[2] * args[2] + r[3] * args[3];
  let lon = Lm;
  let lt = 0;
  let km = 385000.56;
  for (const r of MOON_LR) {
    lon += r[4] * 1e-6 * sind(sum(r));
    km += r[5] * cosd(sum(r));
  }
  for (const r of MOON_B) lt += r[4] * 1e-6 * sind(sum(r));
  const moonE = polar(lon, lt, km);
  const moonW = fromEcliptic(moonE);
  /* Stand on the ground, not at the centre of the earth. */
  moonW[1] -= 6371;
  const near = hypot(...moonW);
  const moonSun = unit(
    fromEcliptic([sunE[0] - moonE[0], sunE[1] - moonE[1], sunE[2] - moonE[2]]),
  );
  const moon = unit(moonW);
  const phase = Math.acos(Math.max(-1, Math.min(1, -dot(moon, moonSun)))) / D;

  /* The planets. Their elements are J2000; the equinox has walked since. */
  const walk = 1.39697 * T;
  const earth = helio(ELEMENTS.earth, T);
  const planets: Planet[] = [];
  for (const name of [
    "mercury",
    "venus",
    "mars",
    "jupiter",
    "saturn",
  ] as const) {
    const p = helio(ELEMENTS[name], T);
    const q: Vec = [p[0] - earth[0], p[1] - earth[1], p[2] - earth[2]];
    const [r, d, s] = [hypot(...p), hypot(...q), hypot(...earth)];
    const i = Math.acos(Math.min(1, (r * r + d * d - s * s) / (2 * r * d))) / D;
    const dir = fromEcliptic([
      q[0] * cosd(walk) - q[1] * sind(walk),
      q[0] * sind(walk) + q[1] * cosd(walk),
      q[2],
    ]);
    planets.push({
      name,
      dir: unit(dir),
      mag: BRIGHT[name](i) + 5 * Math.log10(r * d),
      bv: TINT[name],
    });
  }

  return {
    lst,
    turn,
    sun: unit(fromEcliptic(sunE)),
    moon,
    moonSun,
    moonNorth: fromEcliptic([0, 0, 1]),
    lit: (1 + cosd(phase)) / 2,
    moonlight:
      10 ** (-0.4 * (0.026 * abs(phase) + 4e-9 * phase ** 4)) *
      (384400 / near) ** 2,
    moonSize: 384400 / near,
    ecliptic: fromEcliptic([0, 0, 1]),
    planets,
  };
}
