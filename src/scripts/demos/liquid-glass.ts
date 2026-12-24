/**
 * THE ROW PERFORMS ITS OWN PRODUCT (ticket 22, instance one of the takeover).
 * liquid-glass-cursor turns your cursor into glass that refracts the page, so
 * the demo is your cursor: rest on the row, or press its line, and the arrow
 * you point with swells up into a thick piece of liquid glass over this page.
 *
 * IT USED TO MOUNT THE PACKAGE, and it no longer does. The package works by
 * asking the browser to run an SVG filter on whatever is behind an element,
 * and only Chromium will; everyone else got a row that did nothing. What is
 * here now is the package's own arrow, point for point, and the physics its
 * README explains, taken the rest of the way: rays through a real thickness of
 * glass instead of a shift along its slope, on a copy of the page instead of
 * the page. It is a portrait of the product by the product's own rules, and it
 * runs in Safari and Firefox too.
 *
 * This file is only the doorbell. The copier is page-capture.ts, the liquid is
 * liquid-glass-body.ts, the optics liquid-glass-gl.ts, and what happens to the
 * person holding it liquid-glass-act.ts, none of which is fetched until
 * somebody's pointer is on the row.
 *
 * Under reduced motion there is no act and no handle: the honest still form of
 * "your cursor, but glass" is your cursor.
 */
import { easyOut, entry, occupy, saving } from "../friend";
import type { Hand, Prepared } from "./liquid-glass-act";

type Act = typeof import("./liquid-glass-act");

/** Long enough to be interest, short enough to have compiled by the dwell. */
const INTEREST_MS = 180;

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    '[data-entry="liquid-glass-cursor"]',
  );
  if (!row || !("WebGL2RenderingContext" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const touch = !matchMedia("(hover: hover)").matches;
  let act: Promise<Act | undefined> | undefined;
  /* A failed fetch is forgotten, so the next visit to the row tries again. */
  const fetchAct = (): Promise<Act | undefined> =>
    (act ??= import("./liquid-glass-act").catch(() => {
      act = undefined;
      return undefined;
    }));

  /* One piece of glass at a time, on its way or waiting. Undefined when the
     fetch failed, null when this browser cannot do it after all. */
  let pour: Promise<Prepared | null | undefined> | undefined;
  let timer = 0;
  let over = false;
  let dead = false;
  let hand: Hand = touch ? "finger" : "mouse";
  let x = 0;
  let y = 0;
  const at = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
  };
  const start = (): NonNullable<typeof pour> =>
    (pour ??= fetchAct()
      .then((a) => a?.prepare(touch))
      .catch(() => undefined));
  const spill = (): void => {
    void pour?.then((glass) => glass?.discard());
    pour = undefined;
  };

  row.addEventListener("pointerenter", (e) => {
    at(e);
    if (dead) return;
    if (touch) return saving() ? undefined : void fetchAct();
    hand = "mouse";
    over = true;
    window.clearTimeout(timer);
    if (saving()) return;
    /* The row goes on being pointed at while the glass is over it, and one
       piece of glass is enough. */
    timer = window.setTimeout(() => {
      void fetchAct().then((a) => {
        if (a && over && !a.playing()) void start();
      });
    }, INTEREST_MS);
  });
  row.addEventListener("pointermove", at);
  row.addEventListener("pointerdown", at);
  /* A press from a keyboard arrives as a click nobody pointed. The glass still
     has to come out of somewhere: the words that were pressed. */
  row.addEventListener(
    "click",
    (e) => {
      if (e.detail) return;
      const r = row.querySelector(":scope > a + span")?.getBoundingClientRect();
      if (!r) return;
      if (!touch) hand = "keys";
      x = r.left + 40;
      y = (r.top + r.bottom) / 2;
    },
    true,
  );
  /* A click is a promise, where a rest is only interest. The first glass of a
     visit can take a second or two to pour, and by then a hand that clicked has
     moved on: it is brought to the hand. */
  let pressed = false;
  let promised = false;
  row.addEventListener(
    "click",
    () => {
      pressed = true;
      setTimeout(() => (pressed = false));
    },
    true,
  );
  let giveUp: (() => void) | undefined;
  row.addEventListener("pointerleave", () => {
    /* A finger leaves the moment it lifts, just before the tap it made. */
    if (touch) return;
    over = false;
    window.clearTimeout(timer);
    if (promised) return;
    /* Walked off while it was still being poured. */
    giveUp?.();
    spill();
  });

  entry({
    el: row,
    sound: true,
    act: () => {
      if (dead) return;
      window.clearTimeout(timer);
      /* The stage is taken from the moment of asking, and the easy out works
         from then too, though there is nothing yet to be let out of. */
      const release = occupy();
      const mine = start();
      let wanted = true;
      promised = pressed && !touch;
      if (promised) addEventListener("pointermove", at, true);
      const settle = (): void => {
        wanted = promised = false;
        removeEventListener("pointermove", at, true);
        giveUp = undefined;
        out();
        release();
      };
      const out = easyOut(() => {
        settle();
        spill();
      });
      giveUp = settle;
      void mine.then((glass) => {
        if (!wanted) return;
        settle();
        pour = undefined;
        if (glass) glass.begin(row, x, y, hand) || glass.discard();
        /* It cannot be done here, so the row stops saying that it can. */
        if (glass === null) {
          dead = true;
          row.removeAttribute("data-acts");
        }
      });
    },
  });
}
