/**
 * THE ROW PRINTS ITS OWN RECEIPT (the better-splitwise row). The product
 * scans a bill, asks who had what, and splits it by item. So the row's line
 * is the slot of a receipt printer, and what comes out of it gets scanned,
 * assigned, and then actually split: torn on the lines between the items,
 * torn again into as many pieces as people shared each one, and dealt out.
 * The dinner is the one in the product's launch reel, and the shares come
 * out of the product's own arithmetic, so the paper adds up to the paisa.
 *
 * Two doors, two sizes. A dwell feeds the foot of the bill, the total and
 * what homelander has to say about it, and waits; leaving takes it back in.
 * A click prints the rest, and if the whisper was already out it carries on
 * from there.
 *
 * This file is only the doors. The paper, the light, the numbers and the
 * noise are siblings behind one `import()`, asked for when a pointer enters
 * the section, so at rest the row costs nothing. Reduced motion, or no
 * WebGL2: nothing registers and the row stays a row.
 */
import { entry, isOccupied, near } from "@/scripts/friend";
import { keepWarm } from "@/scripts/let-go";

import type { Act, Kit } from "./better-splitwise-act";

type Lazy = typeof import("./better-splitwise-act");

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    'li[data-entry="better-splitwise"]',
  );
  const handle = row?.querySelector<HTMLElement>(":scope > a + span");
  if (!row || !handle || !("WebGL2RenderingContext" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let lazy: Promise<Lazy> | undefined;
  let kit: Promise<Kit> | undefined;
  let act: Act | undefined;
  let ask = 0;
  let dead = false;
  let clicked = false;
  let spare: number | undefined;
  const at = { x: 0, y: 0, mouse: false, scroll: 0 };

  const load = (): Promise<Lazy> => (lazy ??= import("./better-splitwise-act"));
  /* The slow half of the first frame, done while the pointer is deciding. */
  const ready = (): Promise<Kit> => {
    window.clearTimeout(spare);
    return (kit ??= load().then((m) => m.prepare()));
  };
  const toss = (): void => {
    void kit?.then((k) => k.free()).catch(() => undefined);
    kit = undefined;
  };
  /* Ready and not wanted: it is let go shortly, in case they change their mind. */
  const shelve = (): void => {
    window.clearTimeout(spare);
    spare = window.setTimeout(toss, 4000);
    keepWarm("better-splitwise", toss);
  };

  const start = async (full: boolean): Promise<void> => {
    const mine = ++ask;
    /* A scroll is only announced on the next frame, and this can be sooner. */
    at.scroll = scrollY;
    /* The easy out starts before the act does: a press or a scroll while it is
       still loading means it never arrives. Escape and Tab reach us as the row
       being left, below. */
    const off = new AbortController();
    for (const t of ["pointerdown", "scroll"])
      addEventListener(t, () => void ask++, {
        capture: true,
        signal: off.signal,
      });
    try {
      const [m, first] = await Promise.all([load(), ready()]);
      let k = first;
      /* A phone put away can take the context back while it waits here. */
      if (k.lost()) {
        toss();
        k = await ready();
      }
      if (mine !== ask || act || document.hidden) return;
      /* A key can have started another act while this one was loading. */
      if (isOccupied()) return;
      if (Math.abs(scrollY - at.scroll) > 3) return;
      kit = undefined;
      act = m.perform(row, handle, k, full, at, () => {
        act = undefined;
      });
    } catch {
      /* No context to be had, or no chunk: back to being a bare row, with no
         cursor promising otherwise. */
      kit = undefined;
      dead = true;
      row.removeAttribute("data-acts");
    } finally {
      off.abort();
      if (kit) shelve();
    }
  };

  const track = (e: PointerEvent): void => {
    at.x = e.clientX;
    at.y = e.clientY;
    at.mouse = e.pointerType === "mouse";
  };
  row.addEventListener("pointermove", track);
  row.addEventListener("pointerdown", track);
  row.addEventListener("pointerenter", track);
  near(row, () => {
    if (at.mouse && !act) void ready().catch(() => undefined);
  });
  row.addEventListener("pointerleave", (e) => {
    if (act) {
      act.left(e);
      return;
    }
    ask++;
    shelve();
  });

  /* Ahead of `entry`'s own handler: a click is the full act, a dwell is not,
     and a click on paper already on its way out just keeps it coming. */
  row.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Node) || !handle.contains(e.target)) return;
      if (!act?.whispering) {
        clicked = true;
        /* A key has no whereabouts, whatever the mouse did here earlier. */
        if (!e.detail) at.mouse = false;
        return;
      }
      act.promote();
      /* From a key it would go on to mean "enough", which it does not yet. */
      if (!e.detail) e.stopPropagation();
    },
    true,
  );
  /* No `sound: true`, though it has some. That buys the friend's murmur, and
     beside a line this long the murmur wraps the row and moves the slot. */
  entry({
    el: row,
    act: () => {
      const full = clicked;
      clicked = false;
      if (!act && !dead) void start(full);
    },
  });
  row.addEventListener("click", () => (clicked = false));
}
