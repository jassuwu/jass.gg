// Shared data shapes, produced by scripts/build-data.ts.

export type Period = "annual" | "monthly";

/** src/data/world.json — pooled population-weighted world distribution. */
export interface WorldData {
  unit: string;
  /** True global total (World Bank WLD); used for "X people live on less" counts. */
  worldPopulation: number;
  /** Sum of the `countries` with a PIP distribution — the population the CDF is built on. */
  coveredPopulation: number;
  countries: number;
  /** Nominal market-FX US$ basis (the default), same shape. */
  cdfNom: [number, number][];
  /** US CPI 2021→latest — bumps real (2021-base) buying-power figures to today's US$. */
  usCpiRatio?: number;
}
