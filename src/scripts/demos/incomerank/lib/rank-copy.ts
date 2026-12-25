/** "top %": a whole number, with one decimal at either end. "top 100%" is everybody, so nobody gets told that. */
export function formatTopPercent(top: number): string {
  if (top >= 99.5) return `${Math.min(99.9, top).toFixed(1)}%`;
  if (top >= 1) return `${Math.round(top)}%`;
  if (top >= 0.1) return `${top.toFixed(1)}%`;
  return "0.1%";
}
