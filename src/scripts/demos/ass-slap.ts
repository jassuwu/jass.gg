/**
 * THE TOY SLAPS BACK (ticket 21, the ass row), now with the half you can see.
 * ass is a soft-body slap toy: museum-grade physics lavished on the dumbest
 * possible subject, with total sincerity. Here the subject is five characters
 * of punctuation, and the soft body is the paper they are printed on.
 *
 * This file is only the door. It says what a press was; ass-slap-act.ts does
 * everything else, and is not fetched until someone reaches for the row.
 *
 * `entry()` keeps the dwell and the affordance. The press is ours, because a
 * slap needs to know where it landed and how long it was held, and a click
 * knows neither. A key can be held too, so Enter and Space wind up and let go
 * the same way, and pressing again is another slap, not the way out: Escape
 * and Tab are that. A screen reader's click is a slap, and its second one ends
 * it, like any other row. Reduced motion is not registered: the honest still
 * form of a slap is a page at rest, which the page already has.
 */
import { entry, isOccupied, near } from "@/scripts/friend";
import type { Press } from "./ass-slap-act";

type Act = typeof import("./ass-slap-act");

export function register(): void {
  const row = document.querySelector('[data-entry="ass"]');
  const handle = row?.querySelector<HTMLElement>(":scope > a + span");
  if (!row || !handle) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let act: Act | undefined;
  let coming: Promise<Act> | undefined;
  const load = (): Promise<Act> =>
    (coming ??= import("./ass-slap-act").then(
      (m) => (act = m),
      (e: unknown) => {
        coming = undefined;
        throw e;
      },
    ));
  const pass = (): void => {};

  /** Hand it over once the act is here, unless the reader has left by then. */
  const go = (then: (m: Act) => void): void => {
    if (act) return then(act);
    const off = new AbortController();
    const gone = { capture: true, signal: off.signal };
    addEventListener(
      "keydown",
      (e) => (e.key === "Escape" || e.key === "Tab") && off.abort(),
      gone,
    );
    addEventListener(
      "pointerdown",
      (e) => row.contains(e.target as Node) || off.abort(),
      gone,
    );
    load().then((m) => {
      if (off.signal.aborted) return;
      off.abort();
      if (!others()) then(m);
    }, pass);
  };

  let over = false;
  let held = false;
  let upAt = -1e4;
  let clicked = false;

  /* Another act may have the stage, or be giving it up under this very press.
     Asked on the way down and before anyone can end anything: this listener is
     older than every act's. */
  let taken = false;
  const others = (): boolean => isOccupied() && !act?.mine();
  addEventListener("pointerdown", () => (taken = others()), true);

  row.addEventListener("pointerenter", () => (over = true));
  near(row, () => void load().then((m) => m.warm(), pass));
  row.addEventListener("pointerleave", () => (over = false));
  handle.addEventListener("focus", () => void load().catch(pass));
  /* A held mouse would drag out a selection, and drop the reader's own. */
  handle.addEventListener("mousedown", (e) => {
    if (e.button === 0) e.preventDefault();
  });
  handle.addEventListener("contextmenu", (e) => {
    if (held) e.preventDefault();
  });
  /* A thumb may still scroll from here. It may not zoom, or select. */
  handle.style.touchAction = "manipulation";
  if (matchMedia("(hover: none)").matches)
    handle.style.cssText +=
      "-webkit-user-select:none;user-select:none;-webkit-touch-callout:none";

  /** A press has begun. Returns what to call when it is let go. */
  const down = (p: Omit<Press, "at">): ((up: Press["up"]) => void) => {
    const press: Press = { ...p, at: performance.now() };
    held = true;
    go((m) => m.press(press, handle));
    return (up) => {
      held = false;
      upAt = performance.now();
      press.up = up;
      press.done?.();
    };
  };

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary || held || taken) return;
    const { clientX: x, clientY: y, pointerId } = e;
    const done = down({ x, y, touch: e.pointerType === "touch" });
    const off = new AbortController();
    const up = (u: PointerEvent): void => {
      if (u.pointerId !== pointerId) return;
      off.abort();
      done(
        u.type === "pointerup"
          ? { x: u.clientX, y: u.clientY, at: performance.now() }
          : null,
      );
    };
    addEventListener("pointerup", up, { signal: off.signal });
    addEventListener("pointercancel", up, { signal: off.signal });
  });

  /* Before `entry()`, whose own keys stand down for a handled one. */
  handle.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.ctrlKey || e.metaKey || e.altKey || others()) return;
    e.preventDefault();
    if (e.repeat || held) return;
    const done = down({ x: 0, y: 0, touch: false, key: true });
    const off = new AbortController();
    const { signal } = off;
    addEventListener(
      "keyup",
      (u) => {
        if (u.key !== e.key) return;
        off.abort();
        done({ x: 0, y: 0, at: performance.now() });
      },
      { signal },
    );
    for (const [on, name] of [
      [handle, "blur"],
      [window, "blur"],
    ] as const)
      on.addEventListener(name, () => (off.abort(), done(null)), { signal });
  });

  handle.addEventListener("click", (e) => (clicked = !e.detail));

  entry({
    el: row,
    sound: true,
    act: () => {
      /* A click with no press behind it is a screen reader's. */
      if (clicked) {
        clicked = false;
        const at = { x: 0, y: 0 };
        down({ ...at, touch: false, key: true })({
          ...at,
          at: performance.now(),
        });
        return;
      }
      /* The click at the end of a press that was already a slap. */
      if (held || performance.now() - upAt < 700) return;
      go((m) => over && m.dwell(handle, () => over));
    },
  });
}
