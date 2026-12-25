/** Out of incomerank's tower.ts: the one thing in it the ride still uses. */
export interface Famous {
  daily: number;
  label: string;
  tag: string;
  kind: "famous" | "peak";
}

// Famous-income ladder for the lonely tail (nominal US$/day, estimated 2025–2026).
// A deliberately INTERNATIONAL yardstick — names recognized across India, Korea,
// Japan, Africa and the West, not just Silicon Valley. Basis is mixed and disclosed:
// ANNUAL EARNINGS ÷ 365 for the creators/athletes/entertainers; year-over-year
// WEALTH GROWTH ÷ 365 for the billionaires (paper wealth, not salary — volatile,
// and in a bad year negative: Ambani's net worth actually fell in 2026, so his rung
// is a representative recent up-year, not 2026). Sources: Forbes (Billionaires 2026,
// Highest-Paid Athletes, Top Creators), Bloomberg Billionaires Index & celebrity
// earnings. See SOURCES.md.
// You blow past every one of them on "keep going" and stop at the ceiling: Elon.
export const FAMOUS: Famous[] = [
  {
    daily: 110_000,
    label: "Shah Rukh Khan",
    tag: "India · Bollywood · ~$110K/day",
    kind: "famous",
  },
  {
    daily: 233_000,
    label: "MrBeast",
    tag: "US · top creator · ~$233K/day",
    kind: "famous",
  },
  {
    daily: 370_000,
    label: "BTS",
    tag: "S. Korea · K-pop · ~$370K/day",
    kind: "famous",
  },
  {
    daily: 753_000,
    label: "Cristiano Ronaldo",
    tag: "Portugal · football · ~$750K/day",
    kind: "famous",
  },
  {
    daily: 1_100_000,
    label: "Taylor Swift",
    tag: "US · pop music · ~$1.1M/day",
    kind: "famous",
  },
  {
    daily: 18_000_000,
    label: "Aliko Dangote",
    tag: "Nigeria · Africa's richest · +~$18M/day",
    kind: "famous",
  },
  {
    daily: 30_000_000,
    label: "Tadashi Yanai",
    tag: "Japan · Uniqlo · +~$30M/day",
    kind: "famous",
  },
  {
    daily: 50_000_000,
    label: "Mukesh Ambani",
    tag: "India · Reliance · +~$50M/day",
    kind: "famous",
  },
  {
    daily: 120_000_000,
    label: "Jeff Bezos",
    tag: "US · Amazon · +~$120M/day",
    kind: "famous",
  },
  {
    daily: 1_360_000_000,
    label: "Elon Musk",
    tag: "richest person alive · +~$1.4B/day",
    kind: "peak",
  },
];
