/**
 * What the room and the whisper both need: the page as one picture, a camera
 * standing on it, and a way to write an instance down.
 */
import {
  pageCanvas,
  paintPage,
  readColor,
  readPage,
} from "@/scripts/page-capture";

import { FEED_STEP, STEP, type Paper } from "./gl";
import type { Pose, V3 } from "./mesh";

/** Half the height of what a camera sees, one unit out. */
export const TAN = 0.36;
export const NONE = [0, 0, 0, 0];

export interface Shot {
  paper: Paper;
  page: ReturnType<typeof readPage>;
}

/** A picture of the page as it stands, once. */
export function photograph(): Shot | undefined {
  const page = readPage();
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const scale = Math.min(
    dpr,
    8192 / page.height,
    8192 / page.width,
    Math.sqrt(1.5e7 / (page.width * page.height)),
  );
  const made = pageCanvas(page.width * scale, page.height * scale);
  if (!made) return;
  paintPage(made.ctx, page, { scale });
  const [r, g, b] = readColor(page.background);
  return {
    page,
    paper: {
      canvas: made.canvas,
      w: page.width,
      h: page.height,
      scale: made.canvas.width / page.width,
      dark: page.dark,
      bg: [r, g, b],
    },
  };
}

export async function ready(): Promise<void> {
  const face = getComputedStyle(
    document.querySelector("main h2") ?? document.body,
  ).fontFamily;
  await Promise.allSettled([
    document.fonts.load(
      `16px ${face.split(",")[0]}`,
      "0123456789:.xypsf/ jass",
    ),
  ]);
}

export interface Aim {
  /** The page pixel it is looking at. */
  x: number;
  y: number;
  /** Round the compass, up from the paper, and how far off, in pixels. */
  az: number;
  el: number;
  d: number;
}

/** Where a camera is, and which way is right, up and in. */
export function stand(c: Aim): { P: V3; r: V3; u: V3; f: V3 } {
  const [ce, se] = [Math.cos(c.el), Math.sin(c.el)];
  const [ca, sa] = [Math.cos(c.az), Math.sin(c.az)];
  return {
    P: [c.x + c.d * ce * sa, c.y + c.d * ce * ca, c.d * se],
    r: [ca, -sa, 0],
    u: [-se * sa, -se * ca, ce],
    f: [-ce * sa, -ce * ca, -se],
  };
}

/** One camera, for the shader. `last` is its palette, its lateness and the rest. */
export function film(
  to: Float32Array,
  i: number,
  at: ArrayLike<number>,
  c: Aim,
  asp: number,
  src: number,
  who: readonly [x: number, y: number],
  seed: number,
  box: ArrayLike<number>,
  last: ArrayLike<number>,
): void {
  const { P, r, u } = stand(c);
  const o = i * FEED_STEP;
  to.set(at, o);
  to.set([...P, TAN, ...r, asp, ...u, src, who[0], who[1], 12, seed], o + 4);
  to.set(box, o + 20);
  to.set(last, o + 24);
}

/** One box or one pane of glass. */
export function write(
  to: Float32Array,
  i: number,
  o: Pose,
  half: V3,
  r: number,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  c: ArrayLike<number>,
): void {
  const at = i * STEP;
  for (let k = 0; k < 3; k++) {
    to[at + k * 4] = o.r[k];
    to[at + k * 4 + 1] = o.u[k];
    to[at + k * 4 + 2] = o.f[k];
    to[at + k * 4 + 3] = o.p[k];
    to[at + 12 + k] = half[k];
  }
  to[at + 15] = r;
  to.set(a, at + 16);
  to.set(b, at + 20);
  to.set(c, at + 24);
}
