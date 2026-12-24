/**
 * THE QUILT ROW, AND THEN RTX ON. quilt puts all your github accounts in one
 * contribution graph. It's a card for a README and a highly utilitarian thing,
 * so the row brings the card: jass's two accounts, today's days, flat squares.
 * It has a switch over it that says RTX OFF. The switch goes over, and the same
 * squares turn into a bed of real grass where they lie, just before sunset.
 *
 * IT IS THE PROJECT AND NOT A LOOKALIKE. The card is drawn by quilt's own
 * renderer (./quilt/lib), and the grass, the light and the sound are its own
 * (./quilt/webgl, ./quilt/place, ./quilt/sound.ts). What's different here is
 * that the picture opens out to the whole window, and that it's planted before
 * anybody asks, so the switch has something to turn on.
 *
 * TWO DOORS. A dwell plays it in about thirteen seconds: the card, the grass,
 * the sun going down, the fireflies, and the card again. Leaving the row ends
 * it. A press opens the same way and then it's the reader's, at quilt's own
 * pace: the mouse is a hand in the grass, a drag looks around, the wheel goes
 * in and out, the sun and the moon can be dragged. Escape ends it, and so does
 * the switch, or a press that isn't on the grass.
 *
 * Nothing on the page is touched. It all happens on a sheet over the top.
 * Without webgl2 the card stays as it is, switched off. Reduced motion gets the
 * card, and then the grass standing still.
 *
 * This file is only the doors (./doors.ts). The act's own code comes when a
 * mouse gets near, and the grass and its recordings, 1.3 MB, wait until one is
 * on the row itself.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>('li[data-entry="quilt"]');
  if (!row) return;

  const open = doors(row, () => import("./quilt/act"));
  const act = open((quilt, ask) => quilt.perform(row, ask));
  entry({
    el: row,
    sound: true,
    act,
    still: act,
    /* The graph's own alt, from when this row showed the svg. */
    tell: "the last year of github contributions, both accounts merged, fetched live",
  });
}
