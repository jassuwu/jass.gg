/**
 * THE HABOKU ROW IS A SHEET OF WASHI. haboku is a brawl on a giant kanji: a
 * brush writes one, and its strokes are the floors and the walls. So the page
 * is the paper. Water lands on it and spreads, the words sink in, and the brush
 * writes 心, heart, over all of it. Five fighters with bright scarves drop on it
 * and fight one round for real, down to the red seal on the finished painting.
 * Then the words come back up and the paper dries away.
 *
 * IT IS THE GAME AND NOT A LOOKALIKE. The simulation, the bots, the ink, the
 * stage, the fighters and the synthesiser are haboku's own (./haboku/shared and
 * ./haboku/client), with one stage of its twenty-seven, and no menus or
 * netcode. Its recordings may not leave its repo, so what plays is what its
 * synthesiser plays when they're missing.
 *
 * TWO DOORS. A dwell is seven seconds: the paper, the writing, the start of the
 * fight, and the page again. Leaving the row ends it. A press is the whole
 * round, about twenty. It's always the same one, and a click ends it, unless
 * somebody joins in: A, D, W, space or an arrow picks up a fighter, and then
 * the mouse aims and clicks attack, as in haboku, until that fighter is dead or
 * has won. Escape always ends it.
 *
 * The real page is never touched. It's read, and the ink is a copy. Without a
 * graphics card the row does nothing. Reduced motion gets the finished
 * painting. A kill turns the paper black for a moment, and there are never more
 * than two of those in a second.
 *
 * This file is only the doors (./doors.ts). The rest comes when a mouse stops
 * on the row.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>('li[data-entry="haboku"]');
  if (!row) return;

  const open = doors(row, () => import("./haboku/act"));
  const act = open((haboku, ask) => haboku.perform(row, ask));
  entry({ el: row, sound: true, act, still: act });
}
