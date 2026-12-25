/**
 * IS ANYBODY THERE. No water finishes by itself: a 404 left open on a second
 * screen would keep the machine warm until somebody closed the tab. So all
 * three builds stop the moment the tab is hidden, stand still once nobody has
 * been here for a while, monitor included, and go on at the first sign of
 * anybody.
 */
import { toGround } from "./water-404-sensors";

export interface Watch {
  /** Stands everything still if nobody has been here for `s` seconds. */
  rest(s: number): void;
  destroy(): void;
}

const SIGNS = [
  "pointermove",
  "pointerdown",
  "keydown",
  "focusin",
  "wheel",
  "scroll",
  "resize",
];
/** A phone turned this far, in radians, is in somebody's hand. */
const TURN = 0.14;

/** Both have to be safe to call twice. */
export function createWatch(play: () => void, pause: () => void): Watch {
  const tv = document.querySelector<HTMLVideoElement>("main video");
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  let seen = performance.now();
  let still = false;
  /** The monitor was on, and stopped with the water. */
  let dark = false;
  let later = 0;
  let ground = [0, 0, 0];

  const light = (): void => {
    if (dark && tv) void tv.play().catch(() => {});
    dark = false;
  };
  const here = (): void => {
    seen = performance.now();
    if (!still || document.hidden) return;
    still = false;
    play();
    /* after the click, if this is one: pressing a monitor that has stopped
       has to start it, not find it running and stop it again */
    later = window.setTimeout(light, 400);
  };
  const onTurn = (e: DeviceOrientationEvent): void => {
    const now = toGround(e);
    if (!now || Math.hypot(...now.map((v, i) => v - ground[i])) < TURN) return;
    ground = now;
    here();
  };
  const onVis = (): void => {
    if (document.hidden) return pause();
    if (still) return here();
    seen = performance.now();
    play();
  };

  const how = { capture: true, passive: true };
  for (const s of SIGNS) addEventListener(s, here, how);
  addEventListener("deviceorientation", onTurn);
  scheme.addEventListener("change", here);
  document.addEventListener("visibilitychange", onVis);

  return {
    rest(s) {
      if (still || performance.now() - seen < s * 1000) return;
      still = true;
      pause();
      clearTimeout(later);
      if (!tv || tv.paused) return;
      dark = true;
      tv.pause();
    },
    destroy() {
      for (const s of SIGNS) removeEventListener(s, here, how);
      removeEventListener("deviceorientation", onTurn);
      scheme.removeEventListener("change", here);
      document.removeEventListener("visibilitychange", onVis);
      clearTimeout(later);
      light();
    },
  };
}
