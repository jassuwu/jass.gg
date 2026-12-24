/**
 * THE ROW PLAYS THE PRODUCT'S OWN OUTPUT (ticket 22, the mojify takeover).
 *
 * mojify turns media into text. So the demo is a clip mojify itself exported,
 * a red eye with petals going past, and the text it is made of is this page:
 * every letter in sight comes loose, goes round, and lands as one of the
 * characters of the picture. When the film is over they go back.
 *
 * This file is only the row. It finds it, wires the two doors, and fetches the
 * rest on the first sign of intent; `mojify/stage.ts` is the act and
 * `mojify/film.ts` is the film. Nothing is requested at rest.
 *
 * TWO DOORS, TWO SIZES. Resting on the row whispers: a box over it, gone when
 * the pointer leaves. Pressing the description speaks: the whole window, and
 * the pointer is free to roam and play. `entry()` gives both doors the same
 * act, so the press is noticed here, on its way down. A press on the
 * description while the whisper is up is still that press, and gets the window.
 *
 * THE FILM MAY NOT EXIST, and then neither does the act: no entry, no cursor,
 * no request. A promise the page can't keep is never made. Whether the file is
 * there is a build-time fact (astro.config.mjs). The same goes for a browser
 * without WebGL2, and for a reader who asked for less motion: a film with the
 * motion taken out is one frame pretending.
 */
import { entry, near } from "@/scripts/friend";

import type { Film } from "./mojify/recipe";
import type { Stage } from "./mojify/stage";

const HAS_FILM = Boolean(import.meta.env.MOJIFY_FILM);

type Kit = [typeof import("./mojify/stage"), typeof import("./mojify/film")];
let kit: Promise<Kit> | undefined;
/** Code, film and glyphs, once. A failed fetch is forgotten, not kept. */
const warm = (): Promise<Kit> =>
  (kit ??= Promise.all([
    import("./mojify/stage"),
    import("./mojify/film"),
  ]).then(
    async (k) => {
      k[1].warmFilm();
      await k[0].readyShapes();
      return k;
    },
    (e: unknown) => {
      kit = undefined;
      throw e;
    },
  ));

const hush = (): void => {};

export function register(): void {
  const row = document.querySelector<HTMLElement>('li[data-entry="mojify"]');
  if (!row || !HAS_FILM || !("WebGL2RenderingContext" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const handle = row.querySelector<HTMLElement>(":scope > a + span");
  const at = { x: 0, y: 0 };
  let pressed = false;
  let dead = false;
  /* One asking at a time; leaving, or any way out, calls it off. */
  let asked: AbortController | undefined;
  let live: Stage | undefined;
  let wideNow = false;
  let handing = false;
  /* When the last one ended, and a film opened ahead of a click. */
  let left = -Infinity;
  let spare: Film | undefined;

  const play = async (wide: boolean): Promise<void> => {
    asked?.abort();
    const mine = (asked = new AbortController());
    const { signal } = mine;
    /* While it is still loading, a press or a scroll is a change of mind, and
       so is leaving the row, below, which is also how a keyboard says it. The
       last few pixels of a flick are not. Once it is up, the stage has its own
       exits. */
    const from = scrollY;
    for (const other of ["pointerdown", "scroll", "beforeprint"])
      addEventListener(
        other,
        () => {
          if (live || (other === "scroll" && Math.abs(scrollY - from) <= 4))
            return;
          mine.abort();
        },
        { signal, capture: true, passive: true },
      );
    try {
      const [stage, film] = await warm();
      if (signal.aborted) return;
      /* No card to draw with: the row is words again, and stops asking. */
      if (!stage.able()) {
        dead = true;
        row.removeAttribute("data-acts");
        mine.abort();
        return;
      }
      const lit = stage.kindled(signal);
      const reel = spare ?? film.openFilm();
      spare = undefined;
      signal.addEventListener("abort", () => reel.close(), { once: true });
      const head = await reel.head;
      while (!signal.aborted && !reel.frame(0))
        await new Promise((r) => setTimeout(r, 8));
      await lit;
      /* On a slow line they may have been thrown away while the film came. */
      if (!signal.aborted) await stage.kindled(signal);
      /* A slow first fetch can outlive the row's place on screen. */
      const r = row.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || document.hidden) mine.abort();
      if (signal.aborted) return;
      /* The small one, if it is up, has stayed for as long as this took. */
      handing = true;
      live?.end();
      handing = false;
      asked = undefined;
      const source = stage.filmSource(reel, head, film.openFilm);
      /* A press from a keyboard comes from nowhere in particular. */
      const handless = wide && !at.x && !at.y;
      if (handless) {
        at.x = r.left + r.width / 2;
        at.y = r.top + r.height / 2;
      }
      live = stage.openStage({
        row,
        handle,
        wide,
        at,
        handless,
        source,
        onEnd() {
          live = undefined;
          left = performance.now();
          source.close();
          mine.abort();
          /* And if it was the small one, whatever was to follow it. */
          if (!handing) asked?.abort();
        },
      });
      wideNow = wide;
      if (!live) mine.abort();
    } catch {
      /* A film that would not load is not the reader's problem: the row just
         rests. */
      mine.abort();
    }
  };

  row.addEventListener("pointermove", (e) => {
    at.x = e.clientX;
    at.y = e.clientY;
  });
  /* The act has this moment ended under a resting pointer, which the browser
     announces as an arrival. Nobody is asking for anything. */
  const fresh = (): boolean => performance.now() - left < 200;
  /* A pointer that stops here for a beat is about to ask, so the shaders
     start compiling. */
  let cool: (() => void) | undefined;
  near(row, (e) => {
    if (dead || e.timeStamp - left < 200) return;
    void warm().then(([stage]) => {
      if (!live && row.matches(":hover")) cool = stage.prime();
    }, hush);
  });
  /* Until there is a box, the row is the region. */
  row.addEventListener("pointerleave", () => {
    if (live) return;
    asked?.abort();
    cool?.();
  });
  /* A press on the way down is a click in a tenth of a second. The film and
     the shaders start now. */
  handle?.addEventListener("pointerdown", (e) => {
    if (dead || e.pointerType === "touch" || e.button || fresh()) return;
    void warm().then(([stage, film]) => {
      cool = stage.prime();
      const mine = (spare ??= film.openFilm());
      setTimeout(() => {
        if (spare !== mine) return;
        mine.close();
        spare = undefined;
      }, 1500);
    }, hush);
  });

  handle?.addEventListener(
    "click",
    (e) => {
      pressed = true;
      at.x = e.clientX;
      at.y = e.clientY;
      setTimeout(() => (pressed = false));
      /* Anyone who takes their time gets the whisper before they get to click,
         and the click meant this row. The friend sees a stage that is taken
         and does nothing, so the large one is asked for here. From a key the
         friend would end the small one; it steps aside first. */
      if (!live || wideNow) return;
      if (e.detail) void play(true);
      else live.end();
    },
    true,
  );
  entry({
    el: row,
    act: () => {
      if (!live && !dead) void play(pressed);
    },
  });
}
