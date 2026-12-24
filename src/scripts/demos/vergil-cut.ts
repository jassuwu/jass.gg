/**
 * SAVEMEFROM DEMOS ITSELF (ticket 15). The row's line reads "paste a url,
 * vergil slices the page to pieces", so it does that to this page, with what
 * the product does it with: the green screen clip, keyed over the page, and
 * the page cut exactly where its strokes land.
 *
 * This file is only the door. Everything heavy is behind the import, which
 * starts at the first sign of intent. Resting on the row draws the sword, and
 * so does pressing its description; the name stays a link.
 *
 * It holds the arbiter's stage from the first moment, import included. It
 * always ends itself, so the pointer leaving the row means nothing: the
 * region is the whole page. The sound is full even when nobody pressed: a
 * judgment cut does not whisper (jass's call, ticket 21).
 */
import { easyOut, entry, near, occupy } from "@/scripts/friend";

const load = () => import("./vergil-cut-stage");

/** A cut that took longer than this to arrive has missed its moment. */
const LATE = 4000;

let running = false;

/** Nothing to draw with: the row is words again, and stops being a button. */
const retire = (row: Element, e: unknown): void => {
  if (String(e).includes("webgl2")) row.removeAttribute("data-acts");
};

async function perform(row: Element): Promise<void> {
  if (running) return;
  running = true;
  const asked = performance.now();
  const release = occupy();
  let wanted = true;
  /* Until it arrives the way out is held here, and calls it off. */
  const stay = easyOut(() => (wanted = false));
  try {
    const stage = await load();
    await stage.perform(() => {
      stay();
      return wanted && performance.now() - asked < LATE;
    });
  } catch (e) {
    /* No chunk, or no context to draw with: the page stays whole. */
    retire(row, e);
  } finally {
    stay();
    running = false;
    release();
  }
}

export function register(): void {
  const row = document.querySelector('li[data-entry="savemefrom"]');
  /* No `still`: a cut with no motion is a broken page, not a quieter one.
     Asking for a real context here would cost everyone who never comes near
     the row, so this only asks whether there is such a thing. */
  if (
    !row ||
    !("WebGL2RenderingContext" in window) ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;

  near(row, () => {
    load()
      .then((stage) => running || stage.prepare())
      .catch((e) => retire(row, e));
  });
  entry({ el: row, act: () => void perform(row), sound: true });
}
