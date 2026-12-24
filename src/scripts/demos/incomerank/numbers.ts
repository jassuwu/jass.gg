/**
 * THE NUMBERS. Everything the ride says out loud is worked out here, from the
 * vendored product code and its data, and nowhere else. Both rides read this
 * file: the one with a building in it and the drawn one it falls back to.
 *
 * The subject is the product's own demo subject: ₹50,000 a month in India,
 * converted the way the product converts it. The guess is its honest one,
 * "I'm about average": the global median, top 50%.
 */
import {
  fracBelow,
  incomeAtF,
  TOWER_PEAK_DAILY,
  WORLD_CDF,
  WORLD_POP,
} from "../incomerank-tower";

/* ÷ 12 months, ÷ 365 days, ÷ the market rate the product's IND.json carries
   (83.67 ₹ per US$, 2024). The axis is nominal US$/day, so this is ~$19.6. */
const INR_PER_USD = 83.67;
export const YOU_DAILY = (50_000 * 12) / 365 / INR_PER_USD;
export const YOU_FRAC = fracBelow(WORLD_CDF, YOU_DAILY);

export const GUESS_TOP = 50;
export const GUESS_FRAC = 0.5;
export const GUESS_DAILY = incomeAtF(WORLD_CDF, GUESS_FRAC);

/* The ground and the ceiling: the poorest income the data covers, and the
   richest person alive. */
export const BOTTOM = WORLD_CDF[0][0];
export const PEAK = TOWER_PEAK_DAILY;

/* The product's own formatters (rank-copy.ts), so every number is spelled the
   way the product spells it. */
const fmtTop = (top: number): string =>
  top >= 1 ? `${Math.round(top)}%` : top >= 0.1 ? `${top.toFixed(1)}%` : "0.1%";
const fmtPeople = (n: number): string =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} billion`
    : n >= 1e6
      ? `${Math.round(n / 1e6)} million`
      : Math.round(n).toLocaleString("en-US");
const fmtMult = (m: number): string =>
  m >= 1e6 ? `${Math.round(m / 1e6)} million×` : `${Math.round(m)}×`;

/** One figure in the crowd stands for this many people. */
export const PER_FIGURE = 1_000_000;
/** So the whole world is this many figures, to the nearest one. */
export const FIGURES = Math.round(WORLD_POP / PER_FIGURE);

export const YOU_LABEL = `TOP ${fmtTop((1 - YOU_FRAC) * 100)}`;
export const GUESS_LABEL = `GUESS · TOP ${GUESS_TOP}%`;
export const GAP_LABEL = `${fmtPeople(WORLD_POP * Math.abs(YOU_FRAC - GUESS_FRAC))} people`;
export const PEAK_LABEL = fmtMult(PEAK / YOU_DAILY);
export const ONE_LABEL = `${fmtPeople(PER_FIGURE)} people`;

/* A number on its own is a riddle. These are the words the product's own demo
   reel sets round each of the three, at the landing and at the ceiling
   (remotion/src/HeroCard.tsx). */
export const YOU_LEAD = "you're actually in the global";
export const GAP_LEAD = `you guessed top ${GUESS_TOP}% — off by`;
export const PEAK_TAIL = "your income. every single day.";

/* The ride in words, for `tell`: the same sentences, with the numbers in them.
   The door carries the finished string, because working it out would put the
   whole data table in front of every visitor; `check.ts` holds it to this. */
export const CAPTION =
  `${YOU_LEAD} ${YOU_LABEL.toLowerCase()}. ${GAP_LEAD} ${GAP_LABEL}. ` +
  `and at the very top, elon musk earns ${PEAK_LABEL} ${PEAK_TAIL}`;
