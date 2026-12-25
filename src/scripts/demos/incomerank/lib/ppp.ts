import type { Period } from "./types";

/**
 * Convert an entered gross income to market-FX US dollars per day — the basis
 * for the default "exchange rate" comparison. Returns null without an FX rate.
 */
export function toDailyNominal(
  amount: number,
  period: Period,
  fx: number | null,
): number | null {
  if (!fx) return null;
  const annual = period === "monthly" ? amount * 12 : amount;
  return annual / 365 / fx;
}
