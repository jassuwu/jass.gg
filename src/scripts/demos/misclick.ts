/**
 * THE MISCLICK ROW. misclick is a game whose character is your cursor. You open
 * a link and you're already in the fight, so the row does that to this page:
 * the lights go down, the page drops to the game's fat pixels, its own rows are
 * set in the arena as the game's windows, and the visitor's cursor picks up a
 * flail exactly where it already was. Speed is damage. One round, to a winner,
 * and the pixels sharpen back into the page.
 *
 * IT IS THE GAME AND NOT A LOOKALIKE. The rules, the bots, the renderer, the
 * light and the sound are misclick's own (./misclick/sim, render, audio), with
 * the other six modes, the lobby and the netcode left behind. What's different:
 * the arena is as big as the reader's window and not 640 by 360, everything
 * hurts more and the pop-ups come sooner so a round fits in twenty seconds, and
 * nothing in it flashes faster than twice a second.
 *
 * TWO DOORS. A rest on the row is a whisper: the dark comes down beside it and
 * two bots have five seconds of a duel there, by the light of the reader's own
 * cursor. A press is a round, and moving is playing it, so moving never ends
 * it. A click does, and Escape, a scroll or a hidden tab. A finger is a hand
 * too: the cursor rides above it, and a tap that doesn't drag is the way out.
 * Whoever doesn't move is left alone, and the bots fight each other. Whoever
 * came by keyboard has no cursor to fight with, and watches.
 *
 * Reduced motion gets one still moment of a fight. No graphics card, no row.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>('li[data-entry="misclick"]');
  if (!row) return;

  const open = doors(row, () => import("./misclick/act"));
  const act = open((game, ask) => game.perform(row, ask));
  entry({
    el: row,
    act,
    still: act,
    /* From the project's README. */
    tell: "your cursor is the character. open a link and you're already in the fight.",
  });
}
