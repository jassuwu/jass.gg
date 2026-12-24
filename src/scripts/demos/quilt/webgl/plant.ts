import type { Bed, BedDay } from "../bed";
import { PATH, groundAt, type Garden, type Small } from "../place/garden";
import { CANOPY } from "./scene";

/**
 * Planting: a `Bed` becomes a list of blades, and the bits that hang off the
 * taller stems (awns, seeds, petals). Everything random is seeded by the date,
 * so a day grows the same tuft every time you come back to it.
 */

/** Floats per blade and per part: three texels and two. */
export const BLADE = 12;
export const PART = 8;

/** What a strip of plant is made of. The shader colours by these. */
export const TYPE = { blade: 0, stem: 1, straw: 2, wild: 3 } as const;
/** The shapes that hang off a stem. */
export const SHAPE = {
  hair: 0,
  grain: 1,
  petal: 2,
  locket: 3,
  bowl: 4,
  leaflet: 5,
} as const;

type Rgb = readonly [number, number, number];
/** What they're coloured with: the light that comes off, and through. */
const PAINTS = {
  gold: [
    [0.3, 0.25, 0.16],
    [0.6, 0.52, 0.34],
  ],
  kernel: [
    [0.17, 0.16, 0.06],
    [0.42, 0.36, 0.09],
  ],
  buff: [
    [0.2, 0.18, 0.12],
    [0.32, 0.29, 0.17],
  ],
  plume: [
    [0.1, 0.045, 0.12],
    [0.17, 0.06, 0.2],
  ],
  slate: [
    [0.19, 0.19, 0.17],
    [0.42, 0.38, 0.25],
  ],
  locket: [
    [0.2, 0.135, 0.075],
    [0.42, 0.29, 0.15],
  ],
  white: [
    [0.62, 0.62, 0.57],
    [0.7, 0.62, 0.44],
  ],
  yolk: [
    [0.6, 0.36, 0.02],
    [0.4, 0.2, 0.01],
  ],
  dark: [
    [0.03, 0.02, 0.02],
    [0.05, 0.03, 0.02],
  ],
  red: [
    [0.36, 0.018, 0.008],
    [1.05, 0.05, 0.008],
  ],
  clover: [
    [0.44, 0.11, 0.21],
    [0.6, 0.16, 0.22],
  ],
  fluff: [
    [0.56, 0.5, 0.4],
    [1.05, 0.86, 0.56],
  ],
  pink: [
    [0.66, 0.36, 0.42],
    [0.95, 0.46, 0.44],
  ],
  cream: [
    [0.7, 0.62, 0.55],
    [0.98, 0.8, 0.55],
  ],
  rose: [
    [0.55, 0.2, 0.33],
    [0.9, 0.27, 0.36],
  ],
  leaf: [
    [0, 0, 0],
    [0, 0, 0],
  ],
} as const satisfies Record<string, readonly [Rgb, Rgb]>;
type Paint = keyof typeof PAINTS;
const NAMES = Object.keys(PAINTS) as Paint[];
/** As the shader wants them: sixteen colours off, sixteen through. */
export const paints = (): [off: Float32Array, through: Float32Array] => [
  new Float32Array(NAMES.flatMap((n) => [...PAINTS[n][0]])),
  new Float32Array(NAMES.flatMap((n) => [...PAINTS[n][1]])),
];

/** Accounts take them in this order. Whoever comes after the tenth starts again. */
type GrassId =
  | "meadow"
  | "barley"
  | "fescue"
  | "clover"
  | "moor"
  | "daisy"
  | "quaking"
  | "ribbon"
  | "hare"
  | "blood";

/** How a kind of grass grows. */
export interface Kind {
  id: GrassId;
  width: number;
  /** Blades against the broad kind, which is 1. */
  dense: number;
  height: number;
  lean: number;
  curl: number;
  /** How far each tussock keeps to itself. */
  tussock: number;
  /** Multiplies the level's green. Luminance stays put, so levels still read. */
  tint: [number, number, number];
  /** 0 = limp, 1 = wire. For the sound of a hand going through it. */
  stiff: number;
}

export const KINDS: Kind[] = [
  // plain, and the only one with nothing to prove: it has to look like a lawn
  {
    id: "meadow",
    width: 0.027,
    dense: 1.25,
    height: 0.98,
    lean: 0.26,
    curl: 1,
    tussock: 0.35,
    tint: [1, 1, 1],
    stiff: 0.32,
  },
  {
    id: "barley",
    width: 0.024,
    dense: 1.1,
    height: 1.02,
    lean: 0.2,
    curl: 1.15,
    tussock: 0.6,
    tint: [1.16, 1.0, 0.6],
    stiff: 0.45,
  },
  {
    id: "fescue",
    width: 0.0115,
    dense: 2.1,
    height: 0.86,
    lean: 0.36,
    curl: 0.45,
    tussock: 1,
    tint: [0.66, 1.0, 1.7],
    stiff: 0.75,
  },
  // the leaves are what you see of it: these are only what holds them up
  {
    id: "clover",
    width: 0.016,
    dense: 0.6,
    height: 0.6,
    lean: 0.36,
    curl: 0.9,
    tussock: 0.8,
    tint: [0.78, 1.04, 0.95],
    stiff: 0.2,
  },
  {
    id: "moor",
    width: 0.02,
    dense: 1.3,
    height: 1.02,
    lean: 0.3,
    curl: 1.5,
    tussock: 0.95,
    tint: [0.95, 0.98, 1.25],
    stiff: 0.55,
  },
  {
    id: "daisy",
    width: 0.03,
    dense: 0.9,
    height: 0.66,
    lean: 0.34,
    curl: 1.1,
    tussock: 0.7,
    tint: [0.9, 1.02, 0.85],
    stiff: 0.3,
  },
  {
    id: "quaking",
    width: 0.016,
    dense: 1.4,
    height: 0.86,
    lean: 0.18,
    curl: 0.8,
    tussock: 0.5,
    tint: [1.08, 1.0, 0.85],
    stiff: 0.4,
  },
  {
    id: "ribbon",
    width: 0.05,
    dense: 0.62,
    height: 1.02,
    lean: 0.24,
    curl: 1.05,
    tussock: 0.4,
    tint: [0.95, 1.02, 0.95],
    stiff: 0.6,
  },
  {
    id: "hare",
    width: 0.019,
    dense: 1.3,
    height: 0.62,
    lean: 0.26,
    curl: 0.8,
    tussock: 0.6,
    tint: [0.92, 1.0, 1.1],
    stiff: 0.25,
  },
  {
    id: "blood",
    width: 0.029,
    dense: 1.05,
    height: 0.96,
    lean: 0.08,
    curl: 0.35,
    tussock: 0.5,
    tint: [1.02, 1, 0.85],
    stiff: 0.8,
  },
];

/** Something planted together, and so drawn or skipped together. */
export interface Tuft {
  x: number;
  z: number;
  blades: [start: number, count: number];
  parts: [start: number, count: number];
  /** Top of the tallest thing in it, full grown. */
  top: number;
}

export interface Patch extends Tuft {
  day: BedDay;
}

export interface Planting {
  blades: Float32Array;
  bladeCount: number;
  parts: Float32Array;
  partCount: number;
  patches: Patch[];
  /** What's outside the bricks. Never green, or it would read as days. */
  wild: Tuft[];
  /** The canopy as a height field, for the light. */
  canopy: Canopy;
}

/** World rectangle the height field and the hand cover, and its resolution. */
export interface Canopy {
  x0: number;
  z0: number;
  w: number;
  d: number;
  cols: number;
  rows: number;
  /** Height, density, tone and how much of it is bare, per texel. */
  data: Uint8Array;
}

const TAU = Math.PI * 2;

export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h;
}

/** How tall a day stands at its full height, in patches. Both engines agree. */
export const canopyHeight = (growth: number): number =>
  growth <= 0 ? 0 : 0.13 + 0.95 * growth ** 1.2;

/** Level plus how far through it: 1.0 to 4.99. What the greens key off. */
function toneOf(day: BedDay): number {
  const band = [0, 0.28, 0.46, 0.66, 1];
  if (!day.level) return 0;
  const lo = band[day.level - 1];
  return (
    day.level +
    0.98 * Math.min(1, Math.max(0, (day.growth - lo) / (band[day.level] - lo)))
  );
}

/** A table that grows. Rows are written in place: there are 150,000 of them. */
class Rows {
  data: Float32Array;
  count = 0;
  constructor(
    private stride: number,
    room: number,
    /** The ground at a spot, so roots go into it. */
    private ground: (x: number, z: number) => number = () => 0,
  ) {
    this.data = new Float32Array(stride * room);
  }
  /** Room for one more, and where it starts. */
  next(): number {
    const at = this.count++ * this.stride;
    if (at + this.stride > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    return at;
  }
  // prettier-ignore
  blade(
    x: number, z: number, height: number, seed: number,
    azimuth: number, lean: number, curl: number, width: number,
    hue: number, kind: number, tone: number, rank: number,
  ): number {
    const at = this.next();
    const d = this.data;
    d[at] = x; d[at + 1] = z; d[at + 2] = height; d[at + 3] = seed;
    d[at + 4] = azimuth; d[at + 5] = lean; d[at + 6] = curl; d[at + 7] = width;
    // what it is, whose it is, and how high its foot stands, in one number
    d[at + 8] = hue;
    d[at + 9] = kind + Math.min(0.98, (this.ground(x, z) + PATH) * 2);
    d[at + 10] = tone; d[at + 11] = rank;
    return this.count - 1;
  }
  // prettier-ignore
  part(
    stem: number, s: number, around: number, tilt: number,
    length: number, width: number, cls: number, seed: number,
  ): void {
    const at = this.next();
    const d = this.data;
    d[at] = stem; d[at + 1] = s; d[at + 2] = around; d[at + 3] = tilt;
    d[at + 4] = length; d[at + 5] = width; d[at + 6] = cls; d[at + 7] = seed;
  }
}

/**
 * Copies one patch's parts across in a scattered order, so the first n of them
 * thin every seed head evenly instead of cutting some off.
 */
function scatter(from: Rows, to: Rows): void {
  const n = from.count;
  if (!n) return;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let step = Math.max(1, Math.round(n * 0.618));
  while (gcd(step, n) !== 1) step++;
  for (let i = 0; i < n; i++) {
    const src = ((i * step) % n) * PART;
    const at = to.next();
    for (let k = 0; k < PART; k++) to.data[at + k] = from.data[src + k];
  }
  from.count = 0;
}

interface Clump {
  x: number;
  z: number;
  az: number;
  tall: number;
  hue: number;
  kind: number;
}

/** Hands each clump to an account so the area matches the day's real split. */
function kindOf(shares: number[], roll: number): number {
  let sum = 0;
  for (let i = 0; i < shares.length; i++) {
    sum += shares[i];
    if (roll < sum) return i;
  }
  return shares.findIndex((s) => s > 0);
}

/** Lets the page have a turn. */
export const breath = () => new Promise<void>((done) => setTimeout(done));
/** How long it plants before the page has a turn. Somebody's on it. */
export const SPELL = 6;

export async function plant(
  bed: Bed,
  garden: Garden,
  thin = 1,
): Promise<Planting> {
  const ground = (x: number, z: number) => groundAt(garden, x, z);
  const blades = new Rows(BLADE, bed.activeDays * 560 + 4000, ground);
  const parts = new Rows(PART, bed.activeDays * 220 + 1000);
  const pending = new Rows(PART, 2048);
  const patches: Patch[] = [];
  // fewer blades are wider ones, or a thin planting would just look bald
  const wide = Math.pow(1 / thin, 0.6);
  const flowers = new Map<number, Small[]>();
  for (const f of garden.small) {
    if (!f.tall) continue;
    const key = Math.floor(f.x) * 7 + Math.floor(f.z);
    flowers.set(key, [...(flowers.get(key) ?? []), f]);
  }

  let since = performance.now();
  for (const day of bed.days) {
    if (performance.now() - since > SPELL) {
      await breath();
      since = performance.now();
    }
    const b0 = blades.count;
    const p0 = parts.count;
    let top = 0;
    if (day.growth > 0) {
      top = plantDay(day);
      for (const f of flowers.get(day.week * 7 + day.weekday) ?? [])
        top = Math.max(top, plantFlower(f, day));
      scatter(pending, parts);
    } else {
      litter(day);
    }
    patches.push({
      day,
      x: day.week + 0.5,
      z: day.weekday + 0.5,
      blades: [b0, blades.count - b0],
      parts: [p0, parts.count - p0],
      top,
    });
  }

  function litter(day: BedDay) {
    // a few dead bits lying on the soil, so bare isn't blank
    const rand = rng(hash(day.date));
    const n = Math.round(4 + rand() * 5);
    for (let i = 0; i < n; i++)
      blades.blade(
        day.week + 0.5 + (rand() - 0.5) * 0.8,
        day.weekday + 0.5 + (rand() - 0.5) * 0.8,
        0.1 + rand() * 0.16,
        rand(),
        rand() * TAU,
        1.35 + rand() * 0.15,
        0.1 + rand() * 0.25,
        0.008 + rand() * 0.008,
        rand() * 2 - 1,
        TYPE.straw * 16,
        0,
        i / n,
      );
  }

  /** The garden's own flowers, which belong to the season and not to anyone. */
  function plantFlower(f: Small, day: BedDay): number {
    const rand = rng(hash(day.date) ^ Math.round(f.seed * 1e9));
    const whose = day.split.indexOf(Math.max(...day.split));
    const nods = f.kind === "snowdrop";
    const thick = f.kind === "bloom" ? 0.016 : nods ? 0.009 : 0.0085;
    const stem = blades.blade(
      f.x,
      f.z,
      f.tall * (nods ? 1.3 : 1),
      rand(),
      f.turn,
      0.05 + rand() * 0.1,
      nods ? 2.5 : 0.12 + rand() * 0.25,
      thick,
      0.1,
      whose + 16 * TYPE.stem,
      4,
      0,
    );
    const add = (
      around: number,
      tilt: number,
      length: number,
      width: number,
      shape: keyof typeof SHAPE,
      paint: Paint,
      at = 1,
    ) =>
      pending.part(
        stem,
        at,
        around,
        tilt,
        length,
        width,
        SHAPE[shape] + 16 * NAMES.indexOf(paint),
        rand(),
      );
    const leaves = (n: number, tall: number, width: number) => {
      for (let i = 0; i < n; i++)
        blades.blade(
          f.x + (rand() - 0.5) * 0.05,
          f.z + (rand() - 0.5) * 0.05,
          tall * (0.6 + 0.5 * rand()),
          rand(),
          f.turn + (i * TAU) / n + rand(),
          0.25 + rand() * 0.3,
          0.7 + rand() * 1.1,
          width,
          rand() - 0.3,
          whose,
          4.2,
          0,
        );
    };
    const r = f.size / 2;
    if (f.kind === "bloom") {
      const [red, green] = f.colour;
      const paint = green > 0.65 ? "cream" : green > 0.45 ? "pink" : "rose";
      const open = 1.02 + rand() * 0.2;
      for (let i = 0; i < 8; i++)
        add(
          (i * TAU) / 8 + rand() * 0.1,
          open + (i % 2) * 0.12,
          r * 1.1,
          r * 0.62 * (0.9 + 0.2 * red),
          "bowl",
          paint,
        );
      for (let i = 0; i < 26; i++)
        add(i * 2.4, 0.05 + i * 0.034, r * 0.34, r * 0.07, "grain", "yolk");
      leaves(7, f.tall * 0.85, 0.034);
    } else if (f.kind === "poppy") {
      const open = 0.95 + rand() * 0.35;
      for (let i = 0; i < 5; i++)
        add(
          (i * TAU) / 5 + rand() * 0.2,
          open + (i % 2) * 0.16,
          r * 1.7,
          r * 1.4,
          "bowl",
          "red",
        );
      for (let i = 0; i < 9; i++)
        add(i * 0.7, 0.35 + (i % 2) * 0.3, 0.035, 0.008, "grain", "dark");
    } else if (nods) {
      for (let i = 0; i < 3; i++)
        add((i * TAU) / 3, 0.3, r * 1.9, r * 1.1, "locket", "white");
      leaves(3, f.tall, 0.014);
    } else {
      // a dandelion clock: a ball of hairs, each with a tuft on its end
      for (let i = 0; i < 70; i++) {
        const tilt = Math.acos(1 - (1.9 * (i + 0.5)) / 70);
        add(i * 2.4, tilt, r * (0.9 + 0.15 * rand()), 0.0032, "hair", "fluff");
      }
      for (let i = 0; i < 8; i++) add(i, 0.4 * i, 0.012, 0.01, "grain", "dark");
    }
    return f.tall + 0.1;
  }

  function plantDay(day: BedDay): number {
    const x = day.week + 0.5;
    const z = day.weekday + 0.5;
    const rand = rng(hash(day.date));
    const canopy = canopyHeight(day.growth);
    const tone = toneOf(day);
    const total = day.split.reduce((a, b) => a + b, 0) || 1;
    const shares = day.split.map((s) => s / total);

    // tussocks on a jittered 3x3, dealt out so their area is the day's split
    const clumps: Clump[] = [];
    const order = Array.from({ length: 9 }, (_, i) => i);
    for (let i = 8; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.forEach((cell, i) => {
      clumps.push({
        x: ((cell % 3) - 1) * 0.27 + (rand() - 0.5) * 0.16,
        z: (Math.floor(cell / 3) - 1) * 0.27 + (rand() - 0.5) * 0.16,
        az: rand() * TAU,
        tall: 0.8 + rand() * 0.32,
        hue: rand() * 2 - 1,
        kind: kindOf(shares, (i + rand()) / 9),
      });
    });

    const stems = plantStems(day, canopy, tone, shares, rand);

    // more on a busy day, but every day is a full tuft and not a bald one
    const want = (230 + 95 * day.level) * thin;
    const g1 = rand();
    const g2 = rand();
    // The R2 sequence is even without lining up, and so is every start of it:
    // the first n blades are always a fair sample, which is all LOD needs.
    const tries = want * 1.55;
    for (let i = 0; i < tries; i++) {
      let px = (g1 + i * 0.7548776662) % 1;
      let pz = (g2 + i * 0.569840291) % 1;
      px = (px - 0.5) * 0.84 + (rand() - 0.5) * 0.04;
      pz = (pz - 0.5) * 0.84 + (rand() - 0.5) * 0.04;
      const ux = (px / 0.42) ** 2;
      const uz = (pz / 0.42) ** 2;
      const edge = ux * ux * ux + uz * uz * uz;
      if (edge > 1) continue;
      let c = clumps[0];
      let nearest = 9;
      for (let k = 0; k < clumps.length; k++) {
        const o = clumps[k];
        const dx = o.x - px;
        const dz = o.z - pz;
        const d = dx * dx + dz * dz;
        if (d < nearest) {
          nearest = d;
          c = o;
        }
      }
      // a clump of one kind still has a few strangers in it, unless there are
      // none to be had
      const k = rand() < 0.12 ? kindOf(shares, rand()) : c.kind;
      const kind = KINDS[k % KINDS.length];
      if (kind.dense < 2 && rand() > kind.dense / 2) continue;
      const pull = kind.tussock;
      const straw = rand() < 0.1;
      // out from the middle of the tussock, and a bit with the clump
      const az =
        rand() < 0.62
          ? Math.atan2(pz - c.z, px - c.x) + (rand() - 0.5) * 1.8
          : c.az + (rand() - 0.5) * 2.6;
      const r = rand();
      blades.blade(
        x + px + (c.x - px) * 0.35 * pull,
        z + pz + (c.z - pz) * 0.35 * pull,
        canopy *
          kind.height *
          c.tall *
          (0.42 + 0.58 * Math.sqrt(r)) *
          (1 - 0.22 * edge) *
          (straw ? 0.75 : 1),
        rand(),
        az,
        kind.lean * (0.35 + Math.sqrt(nearest) * 5 * pull) * (0.4 + rand()),
        kind.curl * (0.25 + 1.2 * rand() * rand()) * (straw ? 1.8 : 1),
        kind.width * wide * (0.72 + 0.6 * rand()),
        c.hue * 0.55 + (rand() * 2 - 1) * 0.45,
        k + 16 * (straw ? TYPE.straw : TYPE.blade),
        tone,
        i / tries,
      );
    }
    return Math.max(canopy * 1.05, stems);
  }

  function plantStems(
    day: BedDay,
    canopy: number,
    tone: number,
    shares: number[],
    rand: () => number,
  ): number {
    const x = day.week + 0.5;
    const z = day.weekday + 0.5;
    let top = 0;

    const stem = (
      kind: number,
      height: number,
      width: number,
      lean: number,
      curl: number,
    ) => {
      top = Math.max(top, height);
      return blades.blade(
        x + (rand() - 0.5) * 0.7,
        z + (rand() - 0.5) * 0.7,
        height,
        rand(),
        rand() * TAU,
        lean,
        curl,
        width,
        rand() * 2 - 1,
        kind + 16 * TYPE.stem,
        tone,
        0,
      );
    };
    const part = (
      id: number,
      at: number,
      around: number,
      tilt: number,
      length: number,
      width: number,
      shape: keyof typeof SHAPE,
      paint: Paint,
    ) =>
      pending.part(
        id,
        at,
        around,
        tilt,
        length,
        width,
        SHAPE[shape] + 16 * NAMES.indexOf(paint),
        rand(),
      );
    /** A loose or a tight spray of little seeds up the top of a stem. */
    const spray = (
      id: number,
      n: number,
      from: number,
      open: number,
      size: number,
      paint: Paint,
    ) => {
      const turn = rand() * TAU;
      for (let a = 0; a < n; a++) {
        const t = a / n;
        part(
          id,
          from + (1 - from) * t,
          turn + a * 2.4,
          open * (0.6 + rand() * (1.3 - t)),
          size * (0.7 + 0.6 * rand()) * (1.15 - 0.6 * t),
          size * 0.13,
          "grain",
          paint,
        );
      }
    };

    /** What each kind carries, and how many of them by level. */
    const heads: Record<
      GrassId,
      [rate: readonly number[], grow: (k: number, h: number) => void]
    > = {
      meadow: [
        [0, 0, 0, 0.8, 5],
        (k, h) => {
          const id = stem(k, h * 1.02, 0.0065, 0.1 + rand() * 0.1, 0.5);
          spray(id, 26, 0.8, 0.22, 0.05, "buff");
        },
      ],
      barley: [
        [0, 0, 2, 6, 15],
        (k, h) => {
          const id = stem(
            k,
            h,
            0.009,
            0.1 + rand() * 0.15,
            0.35 + rand() * 0.6,
          );
          const turn = rand() * TAU;
          // an ear is about as long on a short stem as on a tall one
          const ear = Math.min(0.45, 0.17 / h);
          const long = (0.17 + rand() * 0.1) * Math.min(1, 0.45 + h * 0.6);
          for (let a = 0; a < 34; a++) {
            const t = a / 34;
            part(
              id,
              1 - ear * (1 - t),
              turn + a * 2.4,
              0.1 + 0.3 * (1 - t) + rand() * 0.12,
              long * (0.75 + 0.45 * rand()),
              0.0034,
              "hair",
              "gold",
            );
          }
          for (let a = 0; a < 13; a++)
            part(
              id,
              1 - ear * (1 - a / 13.5),
              turn + a * Math.PI + rand() * 0.5,
              0.24,
              0.05,
              0.013,
              "grain",
              "kernel",
            );
        },
      ],
      fescue: [
        [0, 0, 1, 4, 9],
        (k, h) => {
          const id = stem(k, h * 1.1, 0.005, 0.08 + rand() * 0.14, 0.4);
          spray(id, 20, 0.78, 0.3, 0.055, "slate");
        },
      ],
      clover: [
        [0, 1, 3, 6, 11],
        (k, h) => {
          const id = stem(k, h * 1.12, 0.008, 0.1 + rand() * 0.2, 0.4);
          for (let a = 0; a < 38; a++)
            part(
              id,
              0.985,
              a * 2.4,
              Math.acos(1 - (1.6 * (a + 0.5)) / 38),
              0.044 + 0.01 * rand(),
              0.018,
              "petal",
              "clover",
            );
        },
      ],
      moor: [
        [0, 0, 3, 7, 13],
        (k, h) => {
          const id = stem(k, h * 1.2, 0.0055, 0.1 + rand() * 0.16, 0.7);
          spray(id, 40, 0.66, 0.32, 0.07, "plume");
        },
      ],
      daisy: [
        [0, 1, 3, 6, 11],
        (k, h) => {
          const id = stem(k, h * 1.35, 0.0075, 0.1 + rand() * 0.2, 0.4);
          const turn = rand() * TAU;
          for (let a = 0; a < 16; a++)
            part(
              id,
              1,
              turn + (a * TAU) / 16 + rand() * 0.12,
              1.32 + rand() * 0.2,
              0.08,
              0.023,
              "petal",
              "white",
            );
          for (let a = 0; a < 16; a++)
            part(id, 1, a * 2.4, 0.09 * a, 0.026, 0.012, "grain", "yolk");
        },
      ],
      quaking: [
        [0, 1, 4, 9, 16],
        (k, h) => {
          const id = stem(k, h * 1.16, 0.0055, 0.1 + rand() * 0.15, 0.6);
          const turn = rand() * TAU;
          for (let a = 0; a < 15; a++)
            part(
              id,
              0.64 + (0.35 * a) / 15,
              turn + a * 2.4,
              1.0 + rand() * 0.6,
              0.042 + 0.022 * rand(),
              0.026,
              "locket",
              "locket",
            );
        },
      ],
      ribbon: [
        [0, 0, 0, 1, 4],
        (k, h) => {
          const id = stem(k, h * 1.08, 0.0075, 0.08 + rand() * 0.1, 0.3);
          spray(id, 30, 0.8, 0.25, 0.06, "cream");
        },
      ],
      hare: [
        [0, 2, 6, 13, 22],
        (k, h) => {
          const id = stem(k, h * 1.2, 0.006, 0.1 + rand() * 0.2, 0.5);
          for (let a = 0; a < 46; a++) {
            const t = a / 46;
            part(
              id,
              0.86 + 0.14 * t,
              a * 2.4,
              1.0 - 0.75 * t + rand() * 0.2,
              0.062 * (0.8 + 0.4 * rand()) * (1 - 0.3 * Math.abs(t - 0.4)),
              0.0042,
              "hair",
              "fluff",
            );
          }
        },
      ],
      blood: [[0, 0, 0, 0, 0], () => {}],
    };

    shares.forEach((share, k) => {
      if (share <= 0) return;
      const kind = KINDS[k % KINDS.length];
      const [rate, grow] = heads[kind.id];
      const n = Math.round(
        rate[day.level] * Math.sqrt(share) * (0.7 + 0.6 * rand()),
      );
      for (let i = 0; i < n; i++)
        grow(k % KINDS.length, canopy * kind.height * (1 + 0.3 * rand()));
      if (kind.id !== "clover") return;
      // three round leaves on a stalk, over and over
      const leaves = (20 + 16 * day.level) * share * Math.sqrt(thin);
      for (let i = 0; i < leaves; i++) {
        const h = canopy * kind.height * (0.55 + 0.5 * rand()) + 0.04;
        const id = stem(k % KINDS.length, h, 0.007, 0.1 + rand() * 0.35, 0.5);
        const size = (0.075 + 0.035 * rand()) / Math.sqrt(thin);
        const turn = rand() * TAU;
        for (let a = 0; a < 3; a++)
          part(
            id,
            1,
            turn + (a * TAU) / 3,
            1.25 + rand() * 0.2,
            size,
            size * 0.95,
            "leaflet",
            "leaf",
          );
      }
    });
    return top + 0.15;
  }

  await breath();
  // before the table is handed over: it moves house when it grows
  const wild = await stubble(blades, bed, thin);
  return {
    blades: blades.data,
    bladeCount: blades.count,
    parts: parts.data,
    partCount: parts.count,
    patches,
    wild,
    canopy: canopyMap(bed),
  };
}

/** Last year's dry tufts, thinning out into the dark on every side. */
async function stubble(blades: Rows, bed: Bed, thin: number): Promise<Tuft[]> {
  const rand = rng(20261224);
  const out: Tuft[] = [];
  const weeks = Math.max(1, bed.weeks);
  let since = performance.now();
  for (let x = -14; x < weeks + 17; x++) {
    if (performance.now() - since > SPELL) {
      await breath();
      since = performance.now();
    }
    for (let z = -17; z < 25; z++) {
      if (x >= -1 && x <= weeks && z >= -1 && z <= 7) continue;
      const off = Math.hypot(
        Math.max(0, -x - 1, x - weeks),
        Math.max(0, -z - 1, z - 7),
      );
      // in drifts: some of it nearly bald, some of it thick
      const drift =
        Math.sin(x * 0.41 + Math.sin(z * 0.33) * 2) +
        Math.sin(z * 0.57 + x * 0.17);
      const b0 = blades.count;
      const n = Math.round(
        (74 + drift * 24) * Math.exp(-Math.max(0, off - 7) * 0.05) * thin,
      );
      // the odd clump the mower missed
      const clumps = [0, 1, 2].map(() => ({
        x: x + rand(),
        z: z + rand(),
        tall: rand() < 0.3 + drift * 0.14 ? 0.2 + 0.4 * rand() * rand() : 0,
      }));
      let top = 0.16;
      for (let i = 0; i < n; i++) {
        const c = clumps[i % 9];
        const a = rand() * TAU;
        const r = 0.17 * Math.sqrt(rand());
        const h = c?.tall
          ? c.tall * (0.5 + 0.7 * rand())
          : 0.07 + 0.15 * rand() + 0.025 * drift;
        top = Math.max(top, h);
        blades.blade(
          c?.tall ? c.x + Math.cos(a) * r : x + rand(),
          c?.tall ? c.z + Math.sin(a) * r : z + rand(),
          Math.max(0.035, h),
          rand(),
          a,
          0.2 + rand() * 0.9,
          0.2 + rand() * 1.5,
          0.013 + rand() * 0.016,
          rand() * 2 - 1,
          TYPE.wild * 16,
          0,
          i / n,
        );
      }
      out.push({ x: x + 0.5, z: z + 0.5, blades: [b0, n], parts: [0, 0], top });
    }
  }
  return out;
}

/** How tall and thick the grass stands everywhere, coarse, for shadows. */
function canopyMap(bed: Bed): Canopy {
  const per = 12;
  const pad = 5;
  const weeks = Math.max(1, bed.weeks);
  const w = weeks + pad * 2;
  const d = 7 + pad * 2;
  const cols = w * per;
  const rows = d * per;
  const data = new Uint8Array(cols * rows * 4);
  for (const day of bed.days) {
    const height = canopyHeight(day.growth) / CANOPY;
    for (let j = 0; j < per; j++)
      for (let i = 0; i < per; i++) {
        const u = Math.abs((i + 0.5) / per - 0.5) / 0.43;
        const v = Math.abs((j + 0.5) / per - 0.5) / 0.43;
        const edge = Math.pow(u ** 6 + v ** 6, 1 / 6);
        const cover = Math.min(1, Math.max(0, (1.12 - edge) * 4));
        const at =
          (((day.weekday + pad) * per + j) * cols +
            (day.week + pad) * per +
            i) *
          4;
        data[at] = 255 * height * cover;
        data[at + 1] = day.level ? cover * (110 + 36 * day.level) : 0;
        data[at + 2] = day.level * 51 * cover;
        data[at + 3] = 255 * cover;
      }
  }
  return { x0: -pad, z0: -pad, w, d, cols, rows, data };
}
