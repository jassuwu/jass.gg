/**
 * THE STAGE: puts the ride in front of the reader and takes it away again.
 *
 * Two sizes of one thing. A dwell gets a window over the row, its edges
 * thinning into the page, that ends the moment the pointer leaves. A click
 * gets the whole viewport. Both start as the page itself, seen through the
 * glass floor of a lift standing on it, and both end by falling back into it.
 *
 * The building has its own light in both modes. It is a place, not a theme,
 * and the page it stands on is still whatever colour the reader's page is.
 *
 * The page underneath is covered and never touched. When the act ends there
 * is nothing left to undo: the canvas goes, its context is handed back on
 * purpose, and the listeners go with it.
 */
import { scenery } from "@/scripts/friend";
import { DECADE, worldY } from "../incomerank-tower";
import { storeys, type Storey } from "./building";
import { drawn } from "./drawn";
import { open, ratchet, type Hold, type Session } from "./exits";
import { BOTTOM, PEAK } from "./numbers";
import { Renderer, type View } from "./renderer";
import { Head, ride, type Door } from "./ride";
import { faces, Words } from "./words";

export { drawn };

/* The scene is drawn into its own buffers and the words straight to the
   canvas, so when a machine struggles the scene softens and the type does
   not. This is as many scene pixels as anyone gets. */
const PIXELS = 2_600_000;
/* Slower than this a frame, and the scene gives up resolution. */
const SLOW_MS = 18.5;
const CUT = 0.8;
const SETTLED = 6;
const JUDGED = 18;
/* How far the dwell's window spreads past the row on each side, CSS px. Its
   edge thins out over exactly this, so it is solid before the first letter
   of the page and no name shows through the picture. */
const SPILL = 84;

let floors: Storey[] | undefined;

/* A renderer built ahead of time, while the reader is still making up their
   mind. Building the shaders is the slow part, and it would otherwise be a
   pause between asking and getting. */
let ready: Renderer | undefined;
/* And how long it is kept for somebody who never comes. */
const KEEP_MS = 4_000;
/* For a reader who asked for less motion there is nothing to build: the still
   is drawn. */
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let kept = 0;

/** Get ready on the first real sign of intent. */
export function warm(): void {
  void faces();
  if (ready || reduced.matches) return;
  try {
    const canvas = document.createElement("canvas");
    const r = new Renderer(canvas, (floors ??= storeys()));
    ready = r;
    r.built.catch((e: unknown) => {
      if (import.meta.env.DEV) console.warn("incomerank:", e);
    });
    kept = window.setTimeout(cool, KEEP_MS);
  } catch (e) {
    /* No WebGL2, or a driver that will not have it. `start` will draw. */
    if (import.meta.env.DEV) console.warn("incomerank: no building", e);
  }
}

/** They thought better of it. */
export function cool(): void {
  clearTimeout(kept);
  ready?.destroy();
  ready = undefined;
}

/** How light the page is, 0..1, whatever its colour is written in. */
function paper(): number {
  const x = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });
  if (!x) return 0;
  x.fillStyle = getComputedStyle(document.body).backgroundColor;
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return (r + g + b) / 765;
}

/* The dwell's ride, while it is up. */
let whisper: Session | undefined;
let louder = false;
/**
 * A press on the row's own words, over a whisper, wants the whole thing. The
 * building is already up, so it is handed over and not built again.
 */
export function hush(): void {
  louder = true;
  whisper?.end(true);
  louder = false;
}

export async function start(
  row: HTMLElement,
  door: Door,
  at: { x: number; y: number } | undefined,
  hold: Hold,
): Promise<void> {
  const whole = door === "speak";
  /* Pressing the row's own description is not a way out of its whisper, it is
     the way further in. The door does the rest when the click arrives. */
  const said = row.querySelector(":scope > a + span");
  const mine = (e: PointerEvent): boolean =>
    !e.button && !!said?.contains(e.target as Node);
  await faces();
  if (!hold.still()) {
    cool();
    return;
  }
  warm();
  clearTimeout(kept);
  const r = ready;
  ready = undefined;
  try {
    if (!r) throw new Error("no building");
    await r.built;
    /* The card can go while a building waits for its reader, and nobody is
       told: there would be a ride, and a sound, and nothing to see. */
    if (r.gl.isContextLost()) throw new Error("the card is gone");
  } catch {
    r?.destroy();
    if (!hold.still()) return;
    if (whole) drawn(row, true, at, hold);
    else whisper = drawn(row, true, at, hold, mine);
    return;
  }
  if (!hold.still()) {
    r.destroy();
    return;
  }
  const all = (floors ??= storeys());
  const trip = ride(all, door);
  r.page = paper();

  const canvas = r.canvas;
  canvas.style.cssText =
    `position:${whole ? "fixed" : "absolute"};z-index:50;display:block;` +
    `pointer-events:none;${whole ? "inset:0;width:100%;height:100%" : ""}`;

  /* The window: as wide as the row and a little more, tall enough that a
     storey has room to come and go. */
  const place = (): { w: number; h: number } => {
    if (whole) {
      r.soft = undefined;
      return { w: innerWidth, h: innerHeight };
    }
    const b = row.getBoundingClientRect();
    const w = Math.min(
      b.width + SPILL * 2,
      document.documentElement.clientWidth,
    );
    const h = Math.min(400, innerHeight * 0.62);
    const top = Math.max(
      0,
      Math.min(b.top + b.height / 2 - h / 2, innerHeight - h),
    );
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.style.left = `${scrollX + b.left + (b.width - w) / 2}px`;
    canvas.style.top = `${scrollY + top}px`;
    r.soft = [Math.max(0.04, (w - b.width) / w), 0.3];
    return { w, h };
  };

  let words: Words;
  let scale = 1;
  let seen = 0;
  let spent = 0;
  let before = 0;
  const fit = (): void => {
    const { w, h } = place();
    const px = Math.min(devicePixelRatio || 1, 3);
    r.dpr = px;
    r.resize(Math.round(w * px), Math.round(h * px));
    scale = Math.min(1, Math.sqrt(PIXELS / (r.width * r.height)));
    r.quality(scale);
    /* A new size is a new picture to judge. */
    seen = -SETTLED;
    spent = before = 0;
    r.forget();
    words = new Words(r, all, trip, door, px);
  };
  fit();
  document.body.append(scenery(canvas));

  /* Links the reader cannot see should not turn the cursor into a hand. */
  const plain = document.createElement("style");
  plain.textContent = "*{cursor:default!important}";
  if (whole) document.head.append(plain);

  let frame = 0;
  /* The ride ends by the clock, and only frames look at the clock. If they
     stop coming, this gives the page back anyway. */
  let latest = 0;
  const off = new AbortController();
  const session: Session = open(
    hold,
    row,
    canvas,
    whole,
    at,
    () => {
      cancelAnimationFrame(frame);
      clearTimeout(latest);
      off.abort();
      plain.remove();
      if (whisper === session) whisper = undefined;
      if (!louder || ready) r.destroy();
      else {
        ready = r;
        kept = window.setTimeout(cool, KEEP_MS);
      }
    },
    whole ? undefined : mine,
  );
  if (!whole) whisper = session;
  canvas.addEventListener("webglcontextlost", () => session.end(true), {
    signal: off.signal,
  });
  addEventListener("resize", fit, { signal: off.signal });

  /* Where the reader is looking, -1..1 each way from the middle. */
  let toX = 0;
  let toY = 0;
  const head = new Head();
  let steered = false;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const b = canvas.getBoundingClientRect();
      const x = ((e.clientX - b.left) / b.width) * 2 - 1;
      const y = ((e.clientY - b.top) / b.height) * 2 - 1;
      toX = Math.max(-1, Math.min(1, x));
      toY = Math.max(-1, Math.min(1, y));
      steered = true;
    },
    { signal: off.signal },
  );

  const decades = (worldY(BOTTOM) - worldY(PEAK)) / DECADE;
  const sound = ratchet(whole, 0);
  let t0 = 0;
  let prev = 0;
  let landings = [trip.at.you, trip.at.peak, trip.total - 0.03];

  /* Keep the frame rate and let the sharpness go, never the reverse. A few
     frames to settle, then as many again to judge by. If a cut buys nothing
     the pixels were not what was slow: some screens are held to 30 a second,
     and those get their pixels back and are left alone. */
  let pace = SLOW_MS;
  const pacing = (ms: number): void => {
    if (++seen <= 0) return;
    spent += ms;
    if (seen < JUDGED) return;
    const mean = spent / seen;
    seen = -SETTLED;
    spent = 0;
    if (before && mean > before * 0.88) {
      r.quality((scale /= CUT));
      pace = mean * 1.3;
      before = 0;
    } else if (mean > pace && scale * CUT > 0.35) {
      r.quality((scale *= CUT));
      before = mean;
    } else before = 0;
  };

  const step = (now: number): void => {
    if (!session.live) return;
    /* The clock starts with the first picture, not with the compile. */
    t0 ||= now;
    const t = (now - t0) / 1000;
    const dt = Math.min(0.1, (now - (prev || now)) / 1000);
    prev = now;
    if (t >= trip.total) {
      session.end(false);
      return;
    }

    if (dt > 0) pacing(dt * 1000);

    const v = trip.view(t, r.width / r.height);
    if (!steered) {
      /* No pointer to look around with: a slow drift of its own. */
      toX = Math.sin(t * 0.9) * 0.5;
      toY = Math.sin(t * 0.63 + 1) * 0.35;
    }
    head.turn(v, toX, toY, dt);

    r.aim(v);
    r.draw(v, words.signs(t, v));

    sound.to(trip.q(t) * decades);
    while (landings.length && t >= landings[0]) {
      sound.land();
      landings = landings.slice(1);
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  latest = window.setTimeout(() => session.end(true), trip.total * 1000 + 1500);
}

/**
 * Dev only: draw any moment of either ride into a canvas of your own, exactly.
 * `await __incomerank("speak", 1280, 800, 2)` then `.draw(t)`.
 */
if (import.meta.env.DEV)
  Object.assign(globalThis, {
    __incomerank: async (door: Door, w: number, h: number, px: number) => {
      await faces();
      const all = storeys();
      const trip = ride(all, door);
      const canvas = document.createElement("canvas");
      const r = new Renderer(canvas, all);
      await r.built;
      r.soft = door === "speak" ? undefined : [0.21, 0.3];
      r.dpr = px;
      r.resize(Math.round(w * px), Math.round(h * px));
      r.quality(Math.min(1, Math.sqrt(PIXELS / (r.width * r.height))));
      const words = new Words(r, all, trip, door, px);
      return {
        canvas,
        r,
        trip,
        all,
        words,
        head: new Head(),
        draw: (t: number, turn?: (v: View) => void) => {
          const v = trip.view(t, r.width / r.height);
          turn?.(v);
          r.aim(v);
          r.draw(v, words.signs(t, v));
          return v;
        },
      };
    },
  });
