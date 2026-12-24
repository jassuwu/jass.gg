/**
 * THE EASY OUT, for all three ways this row can perform: the building, the
 * drawn shaft it falls back to, and the still. Escape and click-anywhere come
 * from the shared `easyOut`. The rest are this act's own: the pointer leaving
 * the region, scrolling away, the window losing the pointer, a hidden tab.
 * Every one of them is instant and takes the sound with it.
 */
import { easyOut } from "@/scripts/friend";
import { play, stopAll } from "@/scripts/sound";

import { DECADE, land, tick } from "../incomerank-tower";

const pointerish = matchMedia("(hover: hover)");

/** The region's forgiveness: how far past its edge a hand may drift. */
export const HALO = 24;

export interface Session {
  live: boolean;
  end: (silence: boolean) => void;
}

/** The stage, held for a ride that is still on its way. */
export interface Hold {
  /** Does the reader still want it? */
  still: () => boolean;
  /** The ride is here. Its one release, or nothing if it is too late. */
  take: () => (() => void) | undefined;
}

/** A trackpad is still settling when it clicks, so this much is not leaving. */
export const SETTLE = 4;

/** Is the press on these words? By where they are, not by what covers them. */
export const over = (el: Element | null, e: MouseEvent): boolean =>
  [...(el?.getClientRects() ?? [])].some(
    (r) =>
      e.clientX >= r.left &&
      e.clientX <= r.right &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom,
  );

/**
 * Begin. `box` is the picture and `row` is the row it belongs to. With `whole`
 * the act has the entire viewport and only leaving that counts. A press that
 * `mine` claims is not a way out. Ask `hold.still()` first, with nothing
 * awaited in between.
 */
export function open(
  hold: Hold,
  row: HTMLElement,
  box: HTMLElement,
  whole: boolean,
  start: { x: number; y: number } | undefined,
  cleanup: () => void,
  mine?: (e: PointerEvent) => boolean,
): Session {
  const release = hold.take();
  const off = new AbortController();
  const on = { signal: off.signal };
  let { x, y } = start ?? { x: 0, y: 0 };
  /* A pointer that was never here cannot leave. Somebody who pressed a key
     has a mouse too, lying wherever it was last put down. */
  let here = !!start;
  const scrolled = scrollY;
  /* The one hidden link that is still what they are pressing: the row's own
     name, if that is where the hand was when the picture came and it has not
     moved off since. A name is always a link. */
  const name = row.querySelector(":scope > a");
  let named =
    !whole &&
    !!start &&
    over(name, new MouseEvent("", { clientX: x, clientY: y }));

  const session: Session = {
    live: true,
    end: (silence) => {
      if (!session.live) return;
      session.live = false;
      off.abort();
      offOut();
      release?.();
      cleanup();
      box.remove();
      /* The natural finish leaves the last sound ringing; a reader who asked
         for the page back gets silence with it. */
      if (silence) stopAll();
    },
  };
  const out = (): void => session.end(true);

  /* The region is the row and the picture together, so the picture can never
     be ended by the pointer still being on its own door. */
  const inside = (): boolean => {
    const a = box.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    return (
      x >= Math.min(a.left, b.left) - HALO &&
      x <= Math.max(a.right, b.right) + HALO &&
      y >= Math.min(a.top, b.top) - HALO &&
      y <= Math.max(a.bottom, b.bottom) + HALO
    );
  };

  let pressed = false;
  addEventListener("pointerdown", () => (pressed = true), {
    ...on,
    capture: true,
  });
  const offOut = easyOut(() => {
    /* Only a press has a click still to come. */
    if (!pressed) return out();
    /* The picture covers links the reader cannot see. The press that ends it
       must not also follow one, however long the finger stays down. It is over
       at the next press; a key's click was never part of it. */
    const spent = new AbortController();
    const once = { capture: true, signal: spent.signal };
    const swallow = (e: MouseEvent): void => {
      if (!e.detail || (named && over(name, e))) return;
      spent.abort();
      e.preventDefault();
      e.stopPropagation();
    };
    addEventListener("click", swallow, once);
    addEventListener("auxclick", swallow, once);
    addEventListener("pointerdown", () => spent.abort(), once);
    out();
  }, mine);

  document.addEventListener(
    "visibilitychange",
    () => document.hidden && out(),
    on,
  );
  document.documentElement.addEventListener(
    "pointerleave",
    (e) => e.pointerType === "mouse" && out(),
    on,
  );
  if (pointerish.matches && !whole)
    document.addEventListener(
      "pointermove",
      (e) => {
        x = e.clientX;
        y = e.clientY;
        named &&= over(name, e);
        if (inside()) here = true;
        else if (here) out();
      },
      on,
    );
  addEventListener(
    "scroll",
    () => {
      /* A scroll from before the act can be reported after it began. */
      if (Math.abs(scrollY - scrolled) <= SETTLE) return;
      /* On touch a scroll is walking away, and so is any scroll out from
         under a full page. Otherwise the page moved under a still hand. */
      if (whole || !here || !pointerish.matches || !inside()) out();
    },
    { ...on, passive: true },
  );
  return session;
}

/* The product's notch, its three-a-frame cap, and its backlog drop. */
const NOTCH = 11;
/* THESE ARE JASS'S KNOBS. The dwell keeps the whisper it always had, with the
   product's tick (0.32) and landing (1) lifted toward that rung's ceiling. The
   click is consent, so it takes the full rung, trimmed until the tick peaks at
   about half of what it does on incomerank.jass.gg. */
const TICK = 0.5;
const LAND = 1.5;
const CLICK_LEVEL = 0.32;

export interface Ratchet {
  /** Tell it where the lift is, in decades of income. */
  to: (decades: number) => void;
  land: () => void;
}

/** The product's casino ratchet, asked for the mouth once per ride. */
export function ratchet(loud: boolean, from: number): Ratchet {
  let ctx: AudioContext | undefined;
  let out: GainNode | undefined;
  play({
    tier: loud ? "full" : "whisper",
    level: loud ? CLICK_LEVEL : 1,
    synth: (c, g) => {
      ctx = c;
      out = g;
    },
  });
  let last = from;
  let owed = 0;
  return {
    to: (at) => {
      owed += Math.abs(at - last) * DECADE;
      last = at;
      for (let n = 0; owed >= NOTCH && n < 3; n++) {
        owed -= NOTCH;
        if (ctx && out) tick(ctx, out, TICK);
      }
      if (owed > NOTCH) owed = NOTCH;
    },
    land: () => {
      if (ctx && out) land(ctx, out, LAND);
    },
  };
}
