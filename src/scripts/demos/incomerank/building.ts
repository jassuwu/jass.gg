/**
 * THE BUILDING, before anyone draws it: how many storeys, how high each one
 * is, and who is standing on it.
 *
 * Height is the product's `worldY` and nothing else, at three of its units to
 * the metre, so ten times the income is forty metres. Every landmark in the
 * product's tower gets a ledge at exactly its own income, and the space
 * between two landmarks is divided into storeys of about four metres.
 *
 * The crowd is sampled the way the product's `buildTower` samples its dots:
 * figure i stands at the income found at fraction i / (n + 1) of the
 * distribution. A figure stands on the highest ledge its income reaches. So
 * the figures between two ledges can be counted, and the count is the data.
 */
import {
  buildTower,
  DECADE,
  incomeAtF,
  WORLD_CDF,
  worldY,
  type Floor,
} from "../incomerank-tower";
import { BOTTOM, FIGURES, GUESS_DAILY, PEAK, YOU_DAILY } from "./numbers";

/** Metres per unit of the product's axis. */
export const METRE = 1 / 3;
/** The tower's height on the product's log axis, ground to ceiling. */
export const HEIGHT = (worldY(BOTTOM) - worldY(PEAK)) * METRE;
const STOREY = 4;

/**
 * The plan. A round atrium that leans away: its near wall is plumb, an arm's
 * length and a half from the lift, and every storey is a little wider than
 * the one below, so the far side falls back like the tiers of an opera
 * house. From anywhere on the ride there are people beside you and, across
 * the void, everybody else.
 */
export const ATRIUM = {
  /** From the lift to the near rail, metres. */
  near: 5.2,
  /** How deep a ledge is. */
  depth: 3.2,
  radius: (s: number): number => 13 + Math.min(s, 46) * 0.55,
  /** Centre of the ring, metres along +x from the lift. */
  centre: (s: number): number => ATRIUM.radius(s) - ATRIUM.near,
};

/** Where on ring `s` a line leaving the lift at `bearing` comes to the rail. */
export function ringAngle(s: number, bearing: number, back = 0): number {
  const e = ATRIUM.centre(s);
  const r = ATRIUM.radius(s) + back;
  const c = Math.cos(bearing);
  const n = Math.sin(bearing);
  const d = e * c + Math.sqrt(r * r - e * e * n * n);
  return Math.atan2(d * n, d * c - e);
}

export interface Storey {
  daily: number;
  /** Metres above the ground on the log axis. */
  y: number;
  /** The same, as a fraction of the whole climb. */
  q: number;
  /** The product's landmark, if this ledge is one. */
  floor?: Floor;
  guess: boolean;
  /** The figures standing here: [from, to) in the crowd. */
  from: number;
  to: number;
}

/**
 * The axis, un-logged. `k` slides it from the product's logarithm (0) to a
 * plain linear scale (1) through the power family (d^k - 1) / k, whose limit
 * at zero is the logarithm. Every step on the way is a real axis, with every
 * floor in its right order. At 1 the answer is exactly daily / PEAK.
 */
export function height01(daily: number, k: number): number {
  const lb = Math.log(BOTTOM);
  const lp = Math.log(PEAK);
  const ld = Math.log(daily);
  if (k < 1e-5) return (ld - lb) / (lp - lb);
  /* The ground stops being "the poorest income" and becomes zero dollars by
     the end, which is where a linear scale starts. */
  const base = Math.exp(lb * k) * (1 - k * k);
  return (Math.exp(ld * k) - base) / (Math.exp(lp * k) - base);
}

export function storeys(): Storey[] {
  const { floors } = buildTower(WORLD_CDF, YOU_DAILY, 0);
  const marks: { daily: number; floor?: Floor }[] = [
    { daily: BOTTOM },
    ...floors.map((floor) => ({ daily: floor.daily, floor })),
  ];
  const out: Storey[] = [];
  const add = (daily: number, floor?: Floor): void => {
    const y = (worldY(BOTTOM) - worldY(daily)) * METRE;
    out.push({
      daily,
      y,
      q: y / HEIGHT,
      floor,
      guess: Math.abs(daily / GUESS_DAILY - 1) < 1e-6,
      from: 0,
      to: 0,
    });
  };
  marks.forEach((m, i) => {
    add(m.daily, m.floor);
    const next = marks[i + 1];
    if (!next) return;
    const span = Math.log10(next.daily / m.daily);
    const n = Math.max(1, Math.round((span * DECADE * METRE) / STOREY));
    for (let j = 1; j < n; j++) add(m.daily * Math.pow(10, (span * j) / n));
  });

  /* Hand out the crowd. Incomes come back in order, so each storey's people
     are one run. */
  let s = 0;
  for (let i = 0; i < FIGURES; i++) {
    const income = incomeAtF(WORLD_CDF, (i + 1) / (FIGURES + 1));
    while (s + 1 < out.length && out[s + 1].daily <= income * (1 + 1e-12)) {
      s++;
      out[s].from = out[s].to = i;
    }
    out[s].to = i + 1;
  }
  for (let j = s + 1; j < out.length; j++) out[j].from = out[j].to = FIGURES;
  return out;
}

/** The most crowded storey on earth: where the ride stops to look at people. */
export const busiest = (all: Storey[]): number =>
  all.reduce((a, s, i) => (s.to - s.from > all[a].to - all[a].from ? i : a), 0);
