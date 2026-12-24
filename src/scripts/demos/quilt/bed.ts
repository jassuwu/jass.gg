import { mergeContributions } from "./lib/merge";
import { computeThresholds } from "./lib/levels";
import type { AccountContributions, Level } from "./lib/types";

/**
 * The bed: every account's year laid on the same ground, ready to be planted.
 * Pure data, no drawing. Each renderer (the live one, the picture one, the
 * README one) grows its grass from this, so they all show the same lawn.
 *
 * Ground plan, in patches: x is the week (0 = oldest), z is the weekday
 * (0 = Sunday, at the back, 6 = Saturday, nearest you), y is up. That is
 * GitHub's own layout seen from the south side.
 */
export interface BedDay {
  date: string;
  /** Column, 0 = the oldest week. */
  week: number;
  /** Row, 0 = Sunday. */
  weekday: number;
  /** Where in the calendar year this day falls, 0 = 1 Jan, 1 = 31 Dec. */
  season: number;
  count: number;
  /** GitHub's five steps. Colour follows this, so the graph is recognisable. */
  level: Level;
  /** What each account did that day, in `Bed.accounts` order. */
  split: number[];
  /** How tall it grew: 0 = bare soil, 1 = this bed's best day. */
  growth: number;
}

export interface Bed {
  accounts: { username: string; total: number }[];
  days: BedDay[];
  weeks: number;
  total: number;
  maxCount: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  /** ISO dates, "" when there are no days. */
  from: string;
  to: string;
  /**
   * How quiet the year was: 0 = a full lawn, 1 = next to nothing grew. A quiet
   * bed isn't a failed one, it's a rarer one: what did grow should flower.
   */
  quiet: number;
}

const DAY_MS = 86_400_000;
const utc = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Growth at the top of each level's band. Level 0 is always bare. */
const BAND = [0, 0.28, 0.46, 0.66, 1] as const;

/**
 * How tall a day grows. It never disagrees with the level (a higher level is
 * always taller), but inside a level more is still taller, and the top band is
 * logarithmic so one 500-commit day doesn't mow everybody else down.
 */
export function growthFor(
  count: number,
  level: Level,
  [t1, t2, t3]: readonly number[],
  maxCount: number,
): number {
  if (level === 0 || count <= 0) return 0;
  const lo = [0, 0, t1, t2, t3][level];
  const hi = [0, t1, t2, t3, Math.max(maxCount, t3 + 1)][level];
  const t =
    level === 4
      ? Math.log1p(Math.max(0, count - lo)) / Math.log1p(Math.max(1, hi - lo))
      : (count - lo) / Math.max(1, hi - lo);
  const floor = BAND[level - 1] + 0.02;
  return floor + (BAND[level] - floor) * clamp01(t);
}

/** A calendar year that's all in, so it ends on 31 December and not on today. */
export const isOver = (bed: Bed): boolean =>
  bed.from.endsWith("-01-01") && bed.to.endsWith("-12-31");

export function makeBed(sources: AccountContributions[]): Bed {
  const quilt = mergeContributions(sources);
  const byAccount = sources.map(
    (s) => new Map(s.days.map((d) => [d.date, d.count])),
  );
  const thresholds = computeThresholds(quilt.days.map((d) => d.count));
  const active = quilt.days.filter((d) => d.count > 0).length;

  const first = quilt.from ? utc(quilt.from) : 0;
  const firstSunday = first - new Date(first).getUTCDay() * DAY_MS;

  const days = quilt.days.map((d): BedDay => {
    const at = utc(d.date);
    const date = new Date(at);
    const jan1 = Date.UTC(date.getUTCFullYear(), 0, 1);
    return {
      date: d.date,
      week: Math.floor((at - firstSunday) / (7 * DAY_MS)),
      weekday: date.getUTCDay(),
      season: (at - jan1) / (364 * DAY_MS),
      count: d.count,
      level: d.level,
      split: byAccount.map((m) => m.get(d.date) ?? 0),
      growth: growthFor(d.count, d.level, thresholds, quilt.maxCount),
    };
  });

  return {
    accounts: sources.map((s) => ({
      username: s.username,
      total: s.days.reduce((sum, d) => sum + d.count, 0),
    })),
    days,
    weeks: days.length ? days[days.length - 1].week + 1 : 0,
    total: quilt.total,
    maxCount: quilt.maxCount,
    activeDays: active,
    longestStreak: quilt.longestStreak,
    currentStreak: quilt.currentStreak,
    from: quilt.from,
    to: quilt.to,
    quiet: days.length
      ? clamp01(1 - active / Math.max(1, days.length * 0.2))
      : 1,
  };
}
