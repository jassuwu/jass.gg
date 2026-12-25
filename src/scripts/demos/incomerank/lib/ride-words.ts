/**
 * ride-words.ts: every line somebody reads in the ride.
 * Most have two parts: a number, and what it counts. Nobody is greeted and nothing is a joke.
 */
import { below, incomeAt, type Cdf } from "./crowd";
import { formatTopPercent } from "./rank-copy";
import { spoken } from "./places";
import { FAMOUS } from "./tower";
import type { WorldData } from "./types";

export type Line = [big: string, small?: string];

/** For a number that is still moving: rounded the same way all the time, so it doesn't jitter. */
export function countLive(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} billion`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} million`;
  return (Math.round(Math.max(0, n) / 10_000) * 10_000).toLocaleString("en-US");
}

/** For one that has stopped. Under ten thousand the data can't really count, so it doesn't pretend to. */
export function count(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} billion`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} million`;
  if (n >= 10_000) return (Math.round(n / 1000) * 1000).toLocaleString("en-US");
  if (n >= 1000) return "a few thousand";
  if (n >= 100) return "a few hundred";
  if (n >= 10) return "a few dozen";
  return n < 1.5 ? "one" : "a few";
}

/** A height, which is dollars a day. */
export function height(m: number): string {
  if (m < 0.05) return "0 m";
  if (m < 10) return `${m.toFixed(1)} m`;
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 10_000) return `${(m / 1000).toFixed(1)} km`;
  if (m < 100_000) return `${Math.round(m / 1000)} km`;
  return `${Number((m / 1000).toPrecision(3)).toLocaleString("en-US")} km`;
}

export const topAt = (cdf: Cdf, daily: number) => (1 - below(cdf, daily)) * 100;

export function rideWords(w: WorldData) {
  const cdf = w.cdfNom as Cdf,
    pop = w.worldPopulation,
    most = FAMOUS[FAMOUS.length - 1];
  const under = (d: number) => pop * below(cdf, d),
    over = (d: number) => pop - under(d);
  // up where the curve says nobody's left, there still are the ones with names
  const left = (d: number) =>
    d >= most.daily * 0.98
      ? 0
      : Math.max(over(d), FAMOUS.filter((f) => f.daily > d * 1.0001).length);
  const top = (d: number) => `top ${formatTopPercent(topAt(cdf, d))}`;
  /** Somebody can film this, so your own height is worked out from the rank on the screen and not from what you typed. It says nothing the rank doesn't */
  const yours = (d: number) => {
    const t = topAt(cdf, d),
      n = left(d),
      few =
        n < 10_000
          ? 3 * 10 ** Math.floor(Math.log10(Math.max(1, n)))
          : Math.round(n / 1000) * 1000; // over the top 0.1% it's the count over you that says it, as roughly as it's written
    if (d > 2e6)
      return height(
        d >= most.daily * 0.98 && d < most.daily * 1.02
          ? most.daily
          : Number(d.toPrecision(1)),
      ); // a dozen people
    const h = incomeAt(
        cdf,
        1 - (t < 0.15 ? few / pop : parseFloat(formatTopPercent(t)) / 100),
      ),
      r = Number(h.toPrecision(h < 1 ? 1 : 2));
    return r < 1 ? `${r} m` : r < 10 ? `${r.toFixed(1)} m` : height(r);
  };
  /** so near to your own that the exact metres would say what you make */
  const near = (h: number, d: number) =>
    Math.abs(Math.log((h + 0.3) / (d + 0.3))) < 0.34;
  /** more than half of everyone makes more than this, so that's what there is to say */
  const low = (d: number) => topAt(cdf, d) > 50;
  return {
    under,
    over,
    left,
    top,
    yours,
    near,
    low,
    grass: [
      `${count(pop)} people.`,
      "everyone alive. one figure is 10,000 of them.",
    ] as Line,
    ask: [
      "where do you think you land?",
      "a metre up is a dollar a day. drag to your guess.",
    ] as Line,
    guess: "your guess",
    /** the one number, when the lamps go out */
    here(d: number, guess: number): Line {
      const side = low(d) ? over : under,
        same = Math.abs(topAt(cdf, d) - topAt(cdf, guess)) < 1.5;
      return [
        count(side(d)),
        `people make ${low(d) ? "more" : "less"} than you. ${same ? "you guessed right." : `you guessed ${count(side(guess))}.`}`,
      ];
    },
    other: (d: number): Line =>
      low(d)
        ? [count(under(d)), "people make less than you."]
        : left(d) < 1
          ? ["nobody", "makes more than you."]
          : left(d) < 1.5
            ? ["one person", `makes more than you. you're ${top(d)}.`]
            : [count(left(d)), `people make more than you. you're ${top(d)}.`],
    rest: (d: number): Line =>
      low(d) ? [count(over(d)), "people make more than you."] : [top(d), ""],
    /** anywhere else, while it moves. The big number stops long before the small one does */
    at(h: number, d: number): Line {
      const n = left(h);
      return [
        countLive(under(h)),
        `people under. ${n < 1 ? "nobody" : n > 1e6 ? countLive(n) : count(n)} above.${near(h, d) ? "" : ` ${height(h)} up.`}`,
      ];
    },
    name: (name: string, h: number): Line => [
      name,
      `${height(h)} up. ${count(left(h))} people above.`,
    ],
    /** on them as they go by */
    passing: (name: string, h: number) => `${name}, ${height(h)}`,
    moon: [
      "the moon",
      `${height(384_400_000)} up. one person is above it.`,
    ] as Line,
    top1: (): Line => [
      most.label,
      `the richest person. ${height(most.daily)} up.`,
    ],
    met(daily: number, country?: string): string {
      const money =
        daily < 10
          ? daily.toFixed(2)
          : Math.round(daily).toLocaleString("en-US");
      return country
        ? `10,000 people in ${spoken(country)}, on $${money} a day`
        : `10,000 people on $${money} a day`;
    },
    you: "you",
    themoon: "the moon",
    /** the line at the side */
    scale: {
      rich: "the richest person",
      rich1: height(most.daily),
      you: "you",
      poor: "the poorest person",
      poor1: "0 m",
      both: "you and the poorest person",
      apart: (d: number) => `${yours(d)} apart`,
      people: (n: number) =>
        n < 1
          ? "nobody"
          : n < 1.5
            ? "one person"
            : `${n > 1e6 ? countLive(n) : count(n)} people`,
    },
    do: {
      guess: "that's my guess",
      skip: "skip",
      away: "keep going, who's up top?",
      next: "next",
      home: "back to your height",
      again: "go up again",
      numbers: "the numbers",
    },
    hint: "or drag up yourself. touch anyone.",
    pictures: "your browser can't draw this live, so these are pictures.",
  };
}
export type RideWords = ReturnType<typeof rideWords>;
