/**
 * Is the building telling the truth? Run it with
 *
 *   bun src/scripts/demos/incomerank/check.ts
 *
 * Nothing on the site imports this. It counts the figures against the
 * product's own distribution, measures the floors on both axes, and holds the
 * spoken line in `tell.ts` to the numbers it is supposed to be made of.
 */
import { fracBelow, WORLD_CDF } from "../incomerank-tower";
import { height01, storeys } from "./building";
import * as n from "./numbers";
import { TELL } from "./tell";

const all = storeys();
let wrong = 0;
const hold = (what: string, ok: boolean): void => {
  console.log(ok ? "ok   " : "WRONG", what);
  if (!ok) wrong++;
};
const standing = (from: number, to: number): number =>
  all.slice(from, to).reduce((sum, s) => sum + s.to - s.from, 0);

const everyone = standing(0, all.length);
hold(
  `${everyone} figures, one for each million people`,
  everyone === n.FIGURES,
);

/* Everybody between the guess and YOU, counted by heads. */
const guess = all.findIndex((s) => s.guess);
const you = all.findIndex((s) => s.floor?.kind === "you");
const between = standing(guess, you);
hold(
  `${between} figures between the guess and you, signed "${n.GAP_LABEL}"`,
  `${(between / 1000).toFixed(1)} billion people` === n.GAP_LABEL,
);

/* Each decade of income holds the share of figures the data gives it. */
for (let e = -1; e <= 3; e++) {
  const lo = 10 ** e;
  const hi = 10 ** (e + 1);
  const below = fracBelow(WORLD_CDF, lo);
  const above = fracBelow(WORLD_CDF, hi);
  let count = 0;
  for (const s of all)
    for (let i = s.from; i < s.to; i++) {
      const f = (i + 1) / (n.FIGURES + 1);
      if (f > below && f <= above) count++;
    }
  /* 8,142 people in a line have 8,143 gaps between them and the two ends. */
  const share = (above - below) * (n.FIGURES + 1);
  hold(
    `${lo} to ${hi} dollars a day: ${count} figures, ${share.toFixed(1)} by the data`,
    Math.abs(count - share) < 1,
  );
}

/* The kind axis is the product's, and the true one is dollars over dollars. */
hold(
  "every floor is at its log height, and at daily / peak once that is gone",
  all.every(
    (s) =>
      Math.abs(height01(s.daily, 0) - s.q) < 1e-9 &&
      Math.abs(height01(s.daily, 1) - s.daily / n.PEAK) < 1e-12,
  ),
);

hold("the spoken line is the caption the numbers make", TELL === n.CAPTION);

if (wrong) throw new Error(`${wrong} wrong`);
