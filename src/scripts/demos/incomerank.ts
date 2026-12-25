/**
 * THE SUN GOES DOWN BEHIND THE PAGE. incomerank asks what you make, has you say
 * where you think that puts you among everyone alive, and then pulls you to
 * where it does. A dollar a day is a metre, and everybody is in the air at the
 * height of what they make, each with a light, one figure for 10,000 people.
 *
 * IT IS THE PROJECT AND NOT A LOOKALIKE. The ride is its own engine with its own
 * people (./incomerank/ride), its own sound (./incomerank/lib/evening.ts), its
 * own lines and lettering, and every number is worked out from its own data. The
 * dusk is its own too, only the paper it comes up behind is this page, and the
 * sun is the words that were pressed.
 *
 * THE NUMBER IS AN EXAMPLE, ₹50,000 a month, the one in the project's film.
 * Nobody's real income is asked for or shown here.
 *
 * TWO DOORS. A press is the whole evening, about eighteen seconds: everybody,
 * a red lantern that follows the height of the mouse for a few seconds and is
 * the guess when the time's up, every lamp out in one frame, how many people
 * that is, and then up past all of them to the last one, and back down into the
 * page. With a finger it's a drag, and the arrow keys do it too. If nobody
 * moves it, it goes somewhere wrong by itself. A rest is the dusk, the crowd and
 * the snap, about six seconds, and leaving the row ends it.
 *
 * Nothing on the page is touched. It all happens on a sheet over the top.
 * Reduced motion and no graphics card get one of the project's own stills with
 * its number.
 *
 * This file is only the doors (./doors.ts). Everybody alive is 750 KB, and comes
 * when a mouse stops on the row.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    'li[data-entry="incomerank"]',
  );
  if (!row) return;

  const open = doors(row, () => import("./incomerank/act"));
  const act = open((evening, ask) => evening.perform(row, ask));
  entry({ el: row, sound: true, act, still: act });
}
