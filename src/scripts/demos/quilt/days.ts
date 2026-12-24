/**
 * THE DAYS, one account at a time, because each grows a grass of its own. They
 * come off quilt's own card: the service prints a calendar as an svg in which
 * every square carries its count and its date.
 *
 * The request is same-origin (`/quilt/<name>.svg`, forwarded to quilt.jass.gg),
 * because the service sends no cors header. When the network says no, the same
 * two years are in the repo as `snapshot.json`.
 */
import type { AccountContributions, ContributionDay } from "./lib/types";

const NAMES = ["jassuwu", "jassucyd"] as const;
/** Nobody waits longer than this for today's. */
const LIVE_MS = 1200;

const DAY_MS = 86_400_000;
const TIP = /<title>(\d+) contributions? on (\d{4}-\d\d-\d\d)</g;

/* The level is worked out again once the accounts are one, so it's nothing. */
const day = (date: string, count: number): ContributionDay => ({
  date,
  count,
  level: 0,
});

async function live(
  username: string,
  signal: AbortSignal,
): Promise<AccountContributions> {
  const got = await fetch(`/quilt/${username}.svg`, { signal });
  const days = [...(await got.text()).matchAll(TIP)].map(([, count, date]) =>
    day(date!, Number(count)),
  );
  /* It answers with a card that says sorry, and that has no days on it. */
  if (days.length < 7) throw new Error(`no days for ${username}`);
  return { username, days };
}

async function kept(): Promise<AccountContributions[]> {
  const { default: all } = await import("./snapshot.json");
  const from = Date.parse(all.from);
  const date = (i: number): string =>
    new Date(from + i * DAY_MS).toISOString().slice(0, 10);
  return NAMES.map((username) => ({
    username,
    days: all[username].map((count, i) => day(date(i), count)),
  }));
}

/** Both of them live, or both of them not: they have to be the same days. */
export async function year(): Promise<AccountContributions[]> {
  const signal = AbortSignal.timeout(LIVE_MS);
  try {
    return await Promise.all(NAMES.map((name) => live(name, signal)));
  } catch {
    return kept();
  }
}
