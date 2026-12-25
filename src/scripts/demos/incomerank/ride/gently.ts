/** Long work in small pieces, so that nothing else on the page has to wait for it. */

/** until the next picture; or a moment, on a tab nobody is looking at */
export const breath = () =>
  new Promise<void>((r) => {
    let t: ReturnType<typeof setTimeout>,
      f = 0;
    const go = () => {
      clearTimeout(t);
      cancelAnimationFrame(f);
      r();
    };
    t = setTimeout(go, 60);
    f = requestAnimationFrame(go);
  });
/** a few milliseconds of it between two pictures */
export async function gently(work: Iterable<unknown>, ms = 4) {
  let from = performance.now();
  for (const _ of work)
    if (performance.now() - from > ms) {
      await breath();
      from = performance.now();
    }
}
