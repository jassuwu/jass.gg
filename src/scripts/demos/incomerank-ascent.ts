/**
 * THE ROW RIDES ITS OWN SHAFT (ticket 22, instance three of the takeover).
 *
 * incomerank's one move is guess-then-reveal: you bet on where you rank, then
 * ride a log-scale elevator up past labelled floors to where you actually
 * are, and see how wrong you were. The row's act is that ride, running by
 * itself. It is a real building now (`incomerank/`): everyone on earth stands
 * in it, a million to a figure, each on the floor their income puts them on.
 *
 * This file is only the door. It finds the row, says how it may be entered,
 * and fetches the rest on the first sign that somebody might.
 */
import { claim, entry, free, saving, type Claim } from "@/scripts/friend";
import type { Hold } from "./incomerank/exits";
import type * as Stage from "./incomerank/stage";
import { TELL } from "./incomerank/tell";

/* Later than this it turns up for somebody who has stopped asking. */
const PATIENCE_MS = 6_000;
/* A page that moved this little has settled, not been scrolled. */
const SETTLE = 4;

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    'li[data-entry="incomerank"]',
  );
  if (!row) return;

  /* A failed fetch is forgotten, so the next try is a real one. */
  let stage: Promise<typeof Stage> | undefined;
  let here: typeof Stage | undefined;
  const load = (): Promise<typeof Stage> =>
    (stage ??= import("./incomerank/stage").then(
      (m) => (here = m),
      (e: unknown) => {
        stage = undefined;
        throw e;
      },
    ));

  /* Where the pointer is, if there is one. A key has no place on the page. */
  let at: { x: number; y: number } | undefined;
  /* The whisper, while it is still on its way. */
  let coming: Claim | undefined;
  /* Nothing this act puts up catches the pointer, so a press on the row's
     description is a press on it whether or not the picture covers it. */
  const words = row.querySelector(":scope > a + span");
  const louder = (e: MouseEvent): boolean =>
    !e.button && e.target instanceof Node && !!words?.contains(e.target);
  /* `entry()` calls one act for both its doors. A click passes through the
     row on its way to the description, so note when it did: the dwell is a
     whisper and the click speaks. A click on the description while this row's
     own whisper is up, or coming, is the same thing asked for out loud, so the
     whisper makes way here, a moment before the click gets to `entry()`. */
  let clicked = -1;
  row.addEventListener(
    "click",
    (e) => {
      clicked = performance.now();
      if (!e.detail) at = undefined;
      if (!louder(e)) return;
      coming?.drop();
      here?.hush();
    },
    true,
  );
  let hint = 0;
  for (const t of ["pointerenter", "pointermove", "pointerdown"] as const)
    row.addEventListener(
      t,
      (e) => {
        at = { x: e.clientX, y: e.clientY };
        /* Not while something is on, nor for the press that just ended it: a
           hand resting on the row after a ride is not asking for another. */
        if (t === "pointermove" || !free(e)) return;
        if (t === "pointerenter" && saving()) return;
        if (t === "pointerdown") void load().catch(() => undefined);
        /* A pointer crossing the row on its way somewhere else is nobody's
           intent. One that stays a moment, or presses, is. A finger presses to
           scroll as well, and a building going up would hold the scroll. */
        clearTimeout(hint);
        hint = window.setTimeout(
          () =>
            void load().then(
              (m) => m.warm(),
              () => undefined,
            ),
          t === "pointerdown" && e.pointerType !== "touch" ? 0 : 160,
        );
      },
      { passive: true },
    );
  row.addEventListener("pointercancel", () => clearTimeout(hint));
  /* A finger leaves whenever it lifts, which on touch is the tap itself. */
  row.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hint);
    here?.cool();
  });

  /* The stage may still be on its way. Hold the floor while it is, and let
     every exit that will work on the ride work on the wait for it. So does
     leaving the row, by either door: the reader has gone on to something else,
     and a building must not come up over it. */
  const go = (
    whisper: boolean,
    play: (m: typeof Stage, hold: Hold) => unknown,
  ): void => {
    const c = claim(PATIENCE_MS, whisper ? louder : undefined);
    if (whisper) coming = c;
    const off = new AbortController();
    const from = scrollY;
    let open = true;
    const done = (): void => {
      open = false;
      off.abort();
      if (coming === c) coming = undefined;
    };
    const quit = (): void => {
      done();
      c.drop();
    };
    void c.gone.then(done);
    row.addEventListener("pointerleave", quit, { signal: off.signal });
    addEventListener(
      "scroll",
      () => Math.abs(scrollY - from) > SETTLE && quit(),
      { signal: off.signal, passive: true },
    );
    clearTimeout(hint);
    const hold: Hold = {
      still: () => open && (!whisper || row.matches(":hover")),
      take: () => {
        done();
        return c.keep();
      },
    };
    load()
      .then((m) => open && play(m, hold))
      .catch((e: unknown) => {
        if (import.meta.env.DEV) console.error(e);
      })
      .finally(quit);
  };

  entry({
    el: row,
    act: () => {
      const door = performance.now() - clicked < 60 ? "speak" : "whisper";
      go(door === "whisper", (m, hold) => m.start(row, door, at, hold));
    },
    still: () => go(false, (m, hold) => m.drawn(row, false, at, hold)),
    sound: true,
    tell: TELL,
  });
}
