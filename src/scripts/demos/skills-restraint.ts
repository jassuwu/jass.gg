/**
 * THE SKILLS ROW RUNS A SKILL. The repo is instructions jass writes for his
 * coding agents, and this is the one it does not have: `small-change`, which
 * asks an agent to only touch what it was asked to. The row's own line, "bs i
 * tell my coding agents", becomes that instruction, and a second cursor gets
 * to work on this page the way they do: one line it did not need, then the
 * next, until the whole page comes down. Then it reports that it went well.
 *
 * Two doors, two sizes. Resting on the row is a whisper: the agent's cursor
 * drifts over, selects something, and thinks about it; leaving makes it let
 * go. A click or a tap is the instruction. A click during the whisper
 * carries straight on, so this file listens for it itself: the whisper holds
 * the stage, and `entry()` rightly refuses to start anything over it.
 *
 * This is only the doorbell. The solver, the glass and the agent live in
 * `skills-act.ts` and its siblings, fetched when a pointer first enters the
 * section (or with the tap itself). Reduced motion or no WebGL2: the row
 * stays bare.
 */
import { entry, isOccupied, near } from "@/scripts/friend";

import type { Act } from "./skills-act";

/* AGENT DRAFT: the skill is made up and so are its words. It lives here
   because it is also the answer for someone who pressed the handle and cannot
   see the page come down. */
const ASKED = "only touch what you were asked to.";

export function register(): void {
  const row = document.querySelector<HTMLElement>('li[data-entry="skills"]');
  const handle = row?.querySelector(":scope > a + span");
  if (!row || !handle) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!("WebGL2RenderingContext" in window)) return;

  const load = (): Promise<typeof import("./skills-act")> =>
    import("./skills-act");
  let live: Act | null = null;
  /* True only while a click on the handle is being delivered. */
  let loud = false;
  /* A click asked, and leaving the row no longer takes it back. */
  let sworn = false;
  /* Bumped whenever the reader stops wanting it, so an import that lands
     after they left finds nobody waiting. */
  let ask = 0;

  near(row, () => void load().catch(() => {}));
  row.addEventListener("pointerleave", () => {
    if (!sworn) ask++;
    live?.leave();
  });
  handle.addEventListener(
    "click",
    (e) => {
      if (live?.whispering) {
        /* Enter on a handle whose act is live means stop, and a whisper is
           live. But nobody asked for the whisper, so this is the first ask. */
        if (!(e as MouseEvent).detail) e.stopImmediatePropagation();
        live.speak();
        return;
      }
      loud = true;
      setTimeout(() => {
        loud = false;
      });
    },
    true,
  );

  entry({
    el: row,
    tell: ASKED,
    act: () => {
      const speak = loud;
      sworn = speak;
      const mine = ++ask;
      const y = scrollY;
      /* The way out opens before the act does: a press, a scroll, Escape, Tab,
         a hidden tab or a print while it is still loading, and it never
         arrives. */
      const off = new AbortController();
      const never = (e: Event): void => {
        if (!(e instanceof KeyboardEvent) || /^(Escape|Tab)$/.test(e.key))
          ask++;
      };
      for (const t of [
        "pointerdown",
        "keydown",
        "scroll",
        "wheel",
        "visibilitychange",
        "beforeprint",
      ])
        addEventListener(t, never, {
          capture: true,
          passive: true,
          signal: off.signal,
        });
      const bare = (): void => row.removeAttribute("data-acts");
      /* A key can have started another act while this one was loading. */
      const wanted = (): boolean =>
        !live && mine === ask && scrollY === y && !isOccupied();
      load()
        .then(async (m) => {
          if (!wanted()) return;
          const kiln = await m.light(wanted);
          if (kiln === undefined) return;
          live =
            kiln &&
            m.begin(row, ASKED, speak, kiln, () => {
              live = null;
            });
          if (live) return;
          /* No context to be had: no cursor promising otherwise. */
          if (kiln) m.letGo(kiln.gl);
          bare();
        }, bare)
        .finally(() => off.abort());
    },
  });
}
