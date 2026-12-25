/**
 * THE WATER, part one: the fuse. The reader lands on the 404 and nothing
 * happens. A few seconds pass. Then the emoji in the joke line starts to cry,
 * and its tears fill the page.
 *
 * This file is only the delay. The water, the crying and everything that
 * floats live behind dynamic imports that are not fetched unless the reader is
 * still here shortly before the beat. Someone who bounces in three seconds
 * pays nothing for the flood they never saw.
 *
 * Three builds, best first, and each only when the one before it says no, or
 * turns out not to be able to after all:
 *
 *   flood/            WebGPU. The tears are the fluid, the page is in the
 *                     tank, and there is a plug.
 *   water-404-gl.ts   WebGL2. Evan Wallace's heightfield, a floating monitor.
 *   water-404-sim.ts  A 2D canvas and a chain of springs, for everyone else.
 *
 * Reduced motion: the fuse never lights. Rising water is nothing but motion.
 * There is no honest still form of a page filling up, so the still form is
 * the page, dry. Checked again at ignition in case the preference flipped
 * while we waited; every build watches for a mid-flood flip and drains.
 *
 * More contrast, or a forced palette: the fuse never lights either. Water over
 * words is what somebody who set those is trying to get away from, and they are
 * never given an overlay they did not ask for (`friend.ts`). `#flood` is asking.
 *
 * Escape stops it in every build, and the flood's plug does too.
 *
 * /404#flood is the impatient path, for showing someone and for anyone who
 * reads source: the same beat on a short fuse. The tank still starts dry,
 * because the rise IS the bit. /404#flood=60 is the one exception, for looking
 * at a stage of it: the tank starts 60% full.
 */

/** Long enough to read the joke; short enough that most readers are still
 * here when the crying starts. The beat, not a loading strategy. */
const FUSE_MS = 4500;
/** How long before the beat the water is fetched and warmed up. */
const EARLY_MS = 1300;
/** A graphics driver can take forever to answer. The beat can't. But the first
 * time, Safari takes over five seconds on an M4 to build the shaders, and a
 * phone is slower: with less than this it would be given the older water. */
const PATIENCE_MS = 12000;

/** Safari 26.0 to 26.3, and every other browser on an iPhone that has it: what
 * WebGPU draws there blinks (webkit.org/b/301627), and the page can't see that
 * it does. Those browsers don't say which one they are, so this asks for
 * something 26.4 was the first to have. */
const flickers = (): boolean =>
  navigator.vendor.startsWith("Apple") &&
  !CSS.supports("display", "grid-lanes");

const wait = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

export function register(): void {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches) return;
  const asked = location.hash.startsWith("#flood");
  const plain = "(prefers-contrast: more), (forced-colors: active)";
  if (!asked && matchMedia(plain).matches) return;
  /* Data saver: a flood is not fetched for somebody who didn't ask for one. */
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  if (!asked && connection?.saveData) return;
  const fuse = asked ? 300 : FUSE_MS;

  /* The question an iPhone wants answered can only be asked by a tap, and
     the first one may come before the water does. So this small piece is
     fetched next to it, and doesn't wait for it. */
  const phone = () => import("./water-404-sensors");

  const old = async (): Promise<void> => {
    if (reduced.matches) return;
    const drawn = await import("./water-404-gl")
      .then((m) => m.start())
      .catch(() => false);
    if (drawn) return;
    /* this one feels no phone, so nobody is asked for theirs */
    void phone()
      .then((m) => m.closePhone())
      .catch(() => {});
    await import("./water-404-sim").then((m) => m.start());
  };

  const flood = async (): Promise<boolean> => {
    if (!navigator.gpu || flickers()) return false;
    const beat = wait(Math.min(fuse, EARLY_MS));
    const [{ start }, { createEngine }] = await Promise.all([
      import("./flood"),
      import("./flood/engine-volume"),
    ]);
    /* whoever asked for the flood by name will wait for the good one */
    const patience = fuse < FUSE_MS ? 60000 : PATIENCE_MS;
    return start(
      createEngine,
      beat,
      patience,
      () => void old().catch(() => {}),
    );
  };

  void wait(Math.max(0, fuse - EARLY_MS))
    .then(async () => {
      if (reduced.matches) return;
      const lit = performance.now() + Math.min(fuse, EARLY_MS);
      void phone()
        .then((m) => m.openPhone(lit - performance.now()))
        .catch(() => {});
      /* A failed chunk load is a dry 404, which is just the 404. */
      if (!(await flood().catch(() => false))) await old();
    })
    .catch(() => {});
}
