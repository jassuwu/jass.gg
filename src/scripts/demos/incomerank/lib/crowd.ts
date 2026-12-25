/**
 * crowd.ts: everyone alive, as figures. The one place that says who stands where.
 *
 * One figure is 10,000 people. Figure i (0 is the poorest) stands at the income
 * found half way through its own ten thousand, on the same world curve the rank
 * is read from, so the crowd at any height is exactly as dense as the data says
 * and "how many are below you" and "how many figures are below you" are the same
 * fact. Whatever the picture does, it asks this file and changes nothing.
 *
 * Where each figure lives is drawn from the same country curves the world curve
 * is a mixture of: at any income, the countries turn up in their real proportion.
 */
import type { WorldData } from "./types";

/** What one figure stands for. Said out loud on the page, so it never changes quietly. */
export const PEOPLE_PER_FIGURE = 10_000;

/** WID.world's slope above the top 0.1%, the one build-data.ts splices in. */
const TAIL_ALPHA = Math.log(10) / Math.log(3_078_473 / 781_563);

export type Cdf = [number, number][];

/** Where the baked table ends and the same tail carries on by formula. */
const end = (cdf: Cdf) => cdf[cdf.length - 1];

/** Fraction of everyone who makes less than `daily`, with the tail carried past the table. */
export function below(cdf: Cdf, daily: number): number {
  const [xEnd, fEnd] = end(cdf);
  if (daily <= cdf[0][0]) return cdf[0][1] * Math.max(0, daily / cdf[0][0]);
  if (daily >= xEnd) return 1 - (1 - fEnd) * Math.pow(xEnd / daily, TAIL_ALPHA);
  let lo = 0,
    hi = cdf.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cdf[m][0] < daily) lo = m;
    else hi = m;
  }
  const t = (daily - cdf[lo][0]) / (cdf[hi][0] - cdf[lo][0]);
  return cdf[lo][1] + t * (cdf[hi][1] - cdf[lo][1]);
}

/** The income `f` of everyone makes less than. The inverse of `below`. */
export function incomeAt(cdf: Cdf, f: number): number {
  const [xEnd, fEnd] = end(cdf);
  if (f <= cdf[0][1]) return cdf[0][0] * Math.max(0, f / cdf[0][1]);
  if (f >= fEnd)
    return xEnd * Math.pow((1 - fEnd) / Math.max(1 - f, 1e-15), 1 / TAIL_ALPHA);
  let lo = 0,
    hi = cdf.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cdf[m][1] < f) lo = m;
    else hi = m;
  }
  const t = (f - cdf[lo][1]) / (cdf[hi][1] - cdf[lo][1]);
  return cdf[lo][0] + t * (cdf[hi][0] - cdf[lo][0]);
}

/** How many figures everyone alive comes to. */
export const figureCount = (w: WorldData) =>
  Math.round(w.worldPopulation / PEOPLE_PER_FIGURE);

/** US$ a day for every figure, poorest first. ~814,000 floats, a few milliseconds. */
export function figureIncomes(w: WorldData, step = 1): Float32Array {
  const n = figureCount(w),
    cdf = w.cdfNom,
    out = new Float32Array(Math.floor(n / step));
  // walks the table once instead of searching it 800,000 times
  const [xEnd, fEnd] = end(cdf);
  let k = 0;
  for (let i = 0; i < out.length; i++) {
    const f = (i * step + step / 2) / n;
    if (f <= cdf[0][1]) {
      out[i] = cdf[0][0] * (f / cdf[0][1]);
      continue;
    }
    if (f >= fEnd) {
      out[i] = xEnd * Math.pow((1 - fEnd) / (1 - f), 1 / TAIL_ALPHA);
      continue;
    }
    while (cdf[k + 1][1] < f) k++;
    const t = (f - cdf[k][1]) / (cdf[k + 1][1] - cdf[k][1]);
    out[i] = cdf[k][0] + t * (cdf[k + 1][0] - cdf[k][0]);
  }
  return out;
}

/** How many figures stand below an income, and how many still stand above it. */
export function figuresAround(
  w: WorldData,
  daily: number,
): { below: number; above: number } {
  const n = figureCount(w),
    b = Math.round(below(w.cdfNom, daily) * n);
  return { below: b, above: n - b };
}

/** The income above which there aren't enough people left to make one more figure. */
export const lastFigureIncome = (w: WorldData) =>
  incomeAt(w.cdfNom, 1 - PEOPLE_PER_FIGURE / w.worldPopulation);

/* ── who lives where on the curve ─────────────────────────────────────────── */

/** src/data/who.json, baked by scripts/build-who.ts. */
export interface WhoData {
  /** Income bins, log-spaced from `min` to `max` US$/day. */
  min: number;
  max: number;
  bins: number;
  countries: { iso: string; iso2: string; name: string; pop: number }[];
  /** For each bin, [country index, share in ten-thousandths, …], biggest first. */
  shares: number[][];
}

const binOf = (who: WhoData, daily: number) =>
  Math.max(
    0,
    Math.min(
      who.bins - 1,
      Math.floor(
        (Math.log(daily / who.min) / Math.log(who.max / who.min)) * who.bins,
      ),
    ),
  );

/** Who else is at this income: countries by their real share of the people there. */
export function whoIsAt(
  who: WhoData,
  daily: number,
  top = 8,
): { iso2: string; name: string; share: number }[] {
  const row = who.shares[binOf(who, daily)],
    sum = row.reduce((a, v, i) => (i & 1 ? a + v : a), 0);
  const out: { iso2: string; name: string; share: number }[] = [];
  for (let i = 0; i < row.length && out.length < top; i += 2) {
    const c = who.countries[row[i]];
    out.push({ iso2: c.iso2, name: c.name, share: row[i + 1] / sum });
  }
  return out;
}

/** The country of figure `i`. Same figure, same country, every time. */
export function countryOf(who: WhoData, i: number, daily: number): number {
  const row = who.shares[binOf(who, daily)];
  let sum = 0;
  for (let k = 1; k < row.length; k += 2) sum += row[k];
  // golden-ratio steps: neighbours on the curve come from different places, in proportion
  let r = ((i * 0.6180339887498949) % 1) * sum;
  for (let k = 0; k < row.length; k += 2) {
    r -= row[k + 1];
    if (r < 0) return row[k];
  }
  return row[row.length - 2];
}
