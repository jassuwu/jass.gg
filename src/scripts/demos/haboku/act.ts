/**
 * WHAT HAPPENS WHEN THE HABOKU ROW IS ASKED FOR. See ../haboku.ts for what it is
 * and why. This much, the game and its fonts come when a mouse stops on the
 * row. The sound is made here too, once somebody could hear it (`warm(true)`).
 */
import { easyOut, mayFlash, scenery, spend, takeKeys } from "@/scripts/friend";
import { carded, coarser, fitting, Lull, Pace, snug } from "@/scripts/gl-rig";
import { keepWarm, letGo, swallow } from "@/scripts/let-go";
import { isMuted, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import { develop, read } from "../page-photo";
import type { Bank, Playing } from "./client/audio";
import { CLICKS, Hands, KEYS } from "./client/app/input";
import { createLabels, CSS, type Labels } from "./client/app/labels";
import type { Game } from "./game";
import radley from "./radley.woff2?url";
import syuku from "./yuji-syuku.woff2?url";

/**
 * JASS'S KNOBS. How loud haboku's own mix is here. A press is a full brawl with
 * taiko under it, so it's kept well below what the rung would allow.
 */
const LOUD = {
  press: { tier: "full", level: 0.35 },
  dwell: { tier: "whisper", level: 1 },
} as const;

/**
 * Seconds until the page starts coming back. A press has its round to end it, at
 * about 18, but somebody may be playing by then, and it isn't the pinned one any
 * more. haboku's own sudden death takes the stage apart from 25 s into a fight,
 * so this is only for whoever hangs on after that.
 */
const UNTIL = { press: 45, dwell: 5 };
/** How much of the page's own words can still be read on the paper. */
const SUNK = { press: 0.1, dwell: 0.34 };
/** How long the page takes to come back when it's asked for. */
const GONE_MS = 180;
/** Reduced motion gets the finished painting, for this long if it wasn't pressed. */
const STILL_MS = 6000;
/** How long a sheet nobody is looking at is kept. */
const KEEP_MS = 20_000;

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- kept ready ---- */

interface Kit {
  game: Game;
  gl: WebGL2RenderingContext;
  scale: number;
}

let kit: Promise<Kit | undefined> | undefined;
let made: Kit | undefined;
let bank: Bank | undefined;
let faces: FontFace[] | undefined;
let timer: number | undefined;
let running: (() => void) | undefined;

/** haboku's own letters: the poem's, and everything else's. Both are OFL 1.1, see ./FONTS.txt. */
function letters(): Promise<unknown> {
  faces ??= [
    new FontFace("Radley", `url(${radley})`),
    new FontFace("Yuji Syuku", `url(${syuku})`),
  ];
  for (const f of faces) document.fonts.add(f);
  return Promise.all(faces.map((f) => f.load().catch(() => {})));
}

/** The window, less a scroll bar that takes up room. */
const pane = (): { w: number; h: number } => ({
  w: document.documentElement.clientWidth,
  h: innerHeight,
});

const breathe = (): Promise<void> => new Promise((done) => setTimeout(done));

async function make(): Promise<Kit | undefined> {
  const { w, h } = pane();
  const canvas = document.createElement("canvas");
  const scale = fitting(w, h, 2);
  snug(canvas, w * scale, h * scale);
  /* It has to be seen through where the paper hasn't got to yet. */
  const gl = carded(canvas, {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return undefined;
  try {
    const [{ start }, { createInk }, sim] = await Promise.all([
      import("./game"),
      import("./client/gfx"),
      import("./shared/play"),
      letters(),
    ]);
    const game = await start({ createInk, sim }, canvas, gl, {
      w,
      h,
      scale,
      phone: matchMedia("(pointer: coarse)").matches,
      calm,
      mayFlash: () => !calm && mayFlash(),
      breathe,
    });
    if (calm) void game.finish().catch(() => {});
    else game.ready();
    return (made = { game, gl, scale });
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    /* The line dropped, most likely. The next ask tries again. */
    kit = undefined;
    letGo(gl);
    return undefined;
  }
}

function cool(): void {
  if (running) return;
  clearTimeout(timer);
  const was = kit;
  kit = made = undefined;
  bank?.stop();
  bank = undefined;
  for (const f of faces ?? []) document.fonts.delete(f);
  faces = undefined;
  void was?.then((k) => {
    if (!k) return;
    k.game.canvas.remove();
    letGo(k.gl);
  });
}

function keep(): void {
  clearTimeout(timer);
  timer = window.setTimeout(cool, KEEP_MS);
  keepWarm("haboku", cool);
}

/** Whether it was made for a window this size, and still has its context. */
const good = (k: Kit): boolean =>
  k.game.size === `${pane().w}x${pane().h}` && !k.gl.isContextLost();

/** The one that's ready, or another if that one's no good any more. */
function ready(): Promise<Kit | undefined> {
  if (made && !good(made)) cool();
  return (kit ??= make());
}

async function tune(): Promise<Bank> {
  const { createBank } = await import("./client/audio");
  return (bank ??= createBank());
}

/** Start everything towards us, once a pointer is on the row. */
export function warm(sounds: boolean): void {
  if (running) return;
  keep();
  void ready();
  if (sounds && !calm && !isMuted()) void tune().catch(() => {});
}

/** Ends whatever is on. Safe when nothing is. */
export function end(): void {
  running?.();
}

/* ---- the act ---- */

/** A dwell on its way off the page. A press on the row asks for the same thing
 * out loud, and is handed it as it stands. */
interface Leaving {
  sheet: HTMLElement;
  labels: Labels;
  fade: Animation;
}
let leaving: Leaving | undefined;

/** Fresh paper for the next one, while nobody is looking. */
function refresh(game: Game): void {
  setTimeout(() => {
    if (!running && made?.game === game) game.ready();
  }, 80);
}

/** Where the row's words end, for when there's no press to say where. */
function foot(row: HTMLElement): { x: number; y: number } {
  const at = [...(row.lastElementChild ?? row).getClientRects()].at(-1)!;
  return { x: at.right, y: at.top + at.height / 2 };
}

export async function perform(row: HTMLElement, ask: Ask): Promise<void> {
  const pressed = !!ask.at;
  let there = await ready();
  /* It was cooled, resized or lost out from under us while it was being made. */
  if (there && (there !== made || !good(there))) there = await ready();
  if (there && !good(there)) return;
  if (!there) {
    /* No card. The row is plain words from here on. */
    if (kit) row.removeAttribute("data-acts");
    return;
  }
  const { game, gl } = there;
  const release = ask.stage();
  if (!release) return keep();
  clearTimeout(timer);
  /* Until there's a sheet to take down. If it goes wrong before that, doors.ts
     ends it, and the stage has to be given back or no other row could play. */
  running = () => {
    running = undefined;
    release();
    keep();
  };

  let live = true;
  const over = new AbortController();
  const on = <E extends Event>(
    to: EventTarget,
    type: string,
    f: (e: E) => void,
    how: AddEventListenerOptions = { passive: true },
  ): void =>
    to.addEventListener(type, f as EventListener, {
      ...how,
      signal: over.signal,
    });

  const was = leaving;
  leaving = undefined;
  was?.fade.cancel();
  const same = pressed && was && game.on ? was : undefined;
  if (!same) was?.sheet.remove();

  /* The words, before the sheet is on top of them. */
  const at = ask.at
    ? { x: ask.at.x - scrollX, y: ask.at.y - scrollY }
    : foot(row);
  /* Paper takes ink, and a photograph isn't any. */
  const words = same
    ? null
    : develop({ ...read(), pictures: [] }, Math.min(there.scale, 1.5), false);

  const sheet = same?.sheet ?? document.createElement("div");
  scenery(sheet, pressed);
  if (!same) {
    sheet.dataset.haboku = "";
    const style = document.createElement("style");
    style.textContent = game.notice + CSS;
    sheet.append(style, game.canvas);
  }
  const labels = same?.labels ?? createLabels(sheet);
  if (!same) document.body.append(sheet);

  /* ---- the sound ---- */

  let playing: Playing | undefined;
  let spoke = false;
  if (!calm) {
    const loud = pressed ? LOUD.press : LOUD.dwell;
    play({
      ...loud,
      /* It has a hall of its own. */
      room: 0,
      synth: (ctx, mouth) => {
        spoke = true;
        void Promise.all([import("./client/audio"), tune()])
          .then(([{ startAudio }, made]) => {
            if (!live) return;
            playing = startAudio(ctx, mouth, made);
            game.hear(playing);
          })
          .catch(() => {});
      },
    });
  }

  /* ---- the ways out ---- */

  let frame = 0;
  const stop = (faded = false): void => {
    if (!live) return;
    live = false;
    running = undefined;
    cancelAnimationFrame(frame);
    release();
    over.abort();
    off();
    game.hear(undefined);
    if (spoke) stopAll();
    const heard = playing;
    if (heard) setTimeout(() => heard.stop(), 150);
    sheet.style.pointerEvents = "none";
    if (faded || calm) {
      sheet.remove();
      if (!calm) refresh(game);
    } else {
      const fade = sheet.animate(
        { opacity: 0 },
        { duration: GONE_MS, fill: "forwards" },
      );
      const mine: Leaving = (leaving = { sheet, labels, fade });
      fade.onfinish = () => {
        sheet.remove();
        if (leaving !== mine) return;
        leaving = undefined;
        refresh(game);
      };
    }
    keep();
  };
  running = stop;
  /** A press that ends it is for the page, and not for what's under it. */
  const out = (): void => {
    spend();
    swallow();
    stop();
  };

  const off = easyOut(
    stop,
    /* The whole window is the sheet, so it decides what a press was for. */
    pressed ? (e) => sheet.contains(e.target as Node) : ask.louder,
  );
  const y0 = scrollY;
  on(window, "scroll", () => Math.abs(scrollY - y0) > 4 && stop());
  on(window, "resize", () => stop());
  on(document, "visibilitychange", () => document.hidden && stop());
  on(game.canvas, "webglcontextlost", () => {
    stop();
    cool();
  });

  /* ---- joining in ---- */

  const hands = pressed && !calm ? new Hands() : undefined;
  if (pressed) {
    sheet.style.pointerEvents = "auto";
    takeKeys(sheet, "haboku");
    on(sheet, "pointerdown", (e: PointerEvent) => {
      if (!game.fighting) return out();
      const bit = CLICKS[e.button];
      if (bit !== undefined) hands?.press("m" + e.button, bit);
    });
  }
  if (hands) {
    const mine = { capture: true };
    const aim = (e: PointerEvent): void => {
      hands.x = e.clientX;
      hands.y = e.clientY;
    };
    on(window, "pointermove", aim);
    on(window, "pointerdown", aim, { capture: true, passive: true });
    on(window, "pointerup", (e: PointerEvent) => hands.lift("m" + e.button));
    on(window, "blur", () => hands.drop());
    on(sheet, "contextmenu", (e) => game.fighting && e.preventDefault(), {});
    on(sheet, "wheel", (e) => game.fighting && e.preventDefault(), {
      passive: false,
    });
    on(
      window,
      "keydown",
      (e: KeyboardEvent) => {
        const bit = KEYS[e.code];
        if (bit === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
        /* The page under it must not scroll, whoever is playing. */
        e.preventDefault();
        if (e.repeat) return;
        if (PICK_UP.has(e.code)) game.join();
        hands.press(e.code, bit);
      },
      mine,
    );
    on(window, "keyup", (e: KeyboardEvent) => hands.lift(e.code), mine);
  }

  /* ---- and the round ---- */

  if (calm) {
    game.show(labels);
    if (!pressed) setTimeout(stop, STILL_MS);
    return;
  }
  const how = {
    sunk: pressed ? SUNK.press : SUNK.dwell,
    until: pressed ? UNTIL.press : UNTIL.dwell,
    hands: hands && matchMedia("(hover: hover)").matches ? hands : undefined,
    done: () => stop(true),
  };
  if (same) game.adopt(how);
  else {
    game.scale = there.scale;
    game.open({ ...at, ...how, words, labels });
  }
  const pace = new Pace();
  const lull = new Lull(gl);
  const draw = (t: number): void => {
    frame = requestAnimationFrame(draw);
    if (lull.on) return;
    if (pace.late() && game.scale > 1)
      return lull.first(() => (game.scale = coarser(game.scale)));
    game.frame(t);
  };
  frame = requestAnimationFrame(draw);
}

/** haboku's own keys for moving about. Any of them picks up a fighter. */
const PICK_UP = new Set([
  "KeyA",
  "KeyD",
  "KeyW",
  "Space",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
]);
