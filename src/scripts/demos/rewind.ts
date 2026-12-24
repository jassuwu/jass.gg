/**
 * THE DATE IS A HANDLE. "last touched 24 dec 2026" is the one line on the page
 * about time, and the site knows every day it ever had, so take hold of it.
 *
 *   rest on it   it slips back a day or two and catches itself
 *   drag it      time runs back as far as you pull, whichever way that is, and
 *                forward again in one rush when you let go
 *   press it     the whole trip, by itself, until you touch it: then drag
 *                anywhere, scroll, or use the arrows
 *
 * This file is only the handle. What it is a handle of is `rewind-act.ts`, and
 * the old pages themselves are not asked for until somebody really pulls.
 */
import { ambient, claim, control, free, hint, near } from "@/scripts/friend";

const LATE_MS = 4000;

export function register(): void {
  const date = document.querySelector<HTMLElement>("footer > span > time");
  if (!date) return;
  let here = false;
  date.addEventListener("pointerenter", () => (here = true));
  date.addEventListener("pointerleave", () => (here = false));
  /* Everything a hand can do to it is sent on to the act, which knows what it
     means: this much of it is loaded by everybody who never touches it. */
  const ask = (e?: Event): void => {
    /* Dragging a word is dragging, not selecting; and Left is not a scroll. */
    const what = (e as KeyboardEvent)?.key ?? e?.type;
    if (/^mouse|^Arrow[LD]/.test(what)) e!.preventDefault();
    /* Asked now, because by the time the act is here the answer is another. */
    if (e && !free(e as MouseEvent)) return;
    /* Pressed for, it has the stage while it loads, so whatever would end it
       calls it off. Rested on, it is for as long as the hand is there. */
    const wait = /^click|^Arrow[LD]/.test(what) ? claim(LATE_MS) : undefined;
    const y = scrollY;
    import("./rewind-act").then(
      (m) => {
        const release = Math.abs(scrollY - y) > 1 ? undefined : wait?.keep();
        release?.();
        if (wait ? release : e || here) m.on(date, e);
        wait?.drop();
      },
      () => wait?.drop(),
    );
  };
  control(date);
  date.setAttribute("aria-describedby", hint());
  /* Room for a thumb. Sideways is ours; up and down is still the page's. */
  date.style.cssText = "cursor:grab;touch-action:pan-y;padding:12px 0";
  near(date, ask);
  for (const type of "pointerdown mousedown click keydown".split(" "))
    date.addEventListener(type, ask);
  ambient({ el: date, act: ask });
}
