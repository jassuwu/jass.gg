/**
 * GIVING THE CARD BACK. Dropping a WebGL context waits for the card to finish
 * what it was given, and the whole page waits with it: two seconds, measured
 * on a laptop whose card was busy with something else. An act that ends has to
 * end now, so the card finishes first and only then does the context go.
 *
 * Take the canvas off the page before calling, and leave its size alone.
 * Shrinking it waits for the card as well, up to 90ms at Escape with the card
 * busy, and the context takes its pixels with it when it goes.
 */

/** Resolves once everything asked for so far has been drawn, or after `ms`. */
export async function drawn(
  gl: WebGL2RenderingContext,
  ms: number,
): Promise<void> {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  const by = performance.now() + ms;
  while (performance.now() < by && !gl.isContextLost()) {
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) break;
    await new Promise((r) => setTimeout(r, 12));
  }
  gl.deleteSync(fence);
}

/* The card has one line for everybody, and dropping a context is a call that
   waits in it. If another act is compiling, the page stands still until that is
   done: 266ms, measured, while a signature was put away. So ask the card
   something small first, and go when the answer comes back at once. */
const PROMPT_MS = 30;

export function letGo(gl: WebGL2RenderingContext | null | undefined): void {
  if (!gl) return;
  void (async () => {
    const by = performance.now() + 5000;
    let asked;
    do {
      asked = performance.now();
      await drawn(gl, by - asked);
    } while (performance.now() - asked > PROMPT_MS && asked < by);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  })();
}

/**
 * KEEPING ONE WARM. Nobody who has asked wants to wait for a context to be
 * built, so an act builds its own when a pointer comes near and holds it a
 * while. A browser has sixteen for the whole page, and when they run out it
 * takes the oldest, whoever is using it: here, the window in the footer. So a
 * hand that wanders over every row keeps only the last few warm, and the row it
 * left longest ago goes cold early.
 *
 * Call it with the act's own `cool`, every time the act warms up. It is the
 * same call the act's timer makes, so it has to be safe at any moment, and
 * may decline.
 */
const WARM = 4;
const kept = new Map<object | string, () => void>();
export function keepWarm(who: object | string, cool: () => void): void {
  kept.delete(who);
  kept.set(who, cool);
  for (const [old, chill] of kept) {
    if (kept.size <= WARM) return;
    kept.delete(old);
    chill();
  }
}

/** A tap's click is aimed after the finger lifts, and by then the stage is gone
 * and there is a link where it was. The press was for the page. */
export function swallow(): void {
  const one = new AbortController();
  const once = { capture: true, signal: one.signal };
  addEventListener(
    "click",
    (e) => {
      if (!e.detail) return;
      e.preventDefault();
      e.stopPropagation();
      one.abort();
    },
    once,
  );
  addEventListener("pointerdown", () => one.abort(), once);
  setTimeout(() => one.abort(), 700);
}
