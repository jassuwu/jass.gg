/** Format an amount in the given ISO-4217 currency (no decimals). */
export function formatCurrency(
  n: number,
  currency: string,
  locale?: string,
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${currency} ${Math.round(n).toLocaleString(locale)}`;
  }
}
