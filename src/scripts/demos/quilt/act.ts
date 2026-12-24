/**
 * THE SWITCH GOING OVER. See ../quilt.ts for what this act is and why. This
 * much, the card and the grass come when a mouse stops on the row. The
 * recordings wait for somebody who can hear them (`warm(true)`).
 */
import { easyOut, spend } from "@/scripts/friend";
import { carded } from "@/scripts/gl-rig";
import { keepWarm, letGo, swallow } from "@/scripts/let-go";
import { isMuted, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import { Card } from "./card";
import { year } from "./days";
import type { AccountContributions } from "./lib/types";
import signs from "./signs.woff2?url";
import type { Clips, Playing } from "./sound";
import type { BedDay } from "./bed";
import type { Heard, LiveBed } from "./view";

/**
 * JASS'S KNOBS. It whispers, whichever way it was asked for, because it's a
 * meadow. `lift` is how far quilt's own mix is brought up to meet the rung: it's
 * mixed to be played on its own, and a whisper of that measured next to nothing.
 */
const LOUD = { tier: "whisper", level: 1, lift: 4 } as const;

/** The plain card on its own, long enough to be read as what it is. */
const HOLD_MS = 1000;
/** The switch is seen to go over before anything happens because of it. */
const FLICK_MS = 180;
/** The squares are grass where they lie, before any of it moves. */
const TURF_MS = 320;
/** A dwell, from the card coming up to the grass lying down again. */
const TELL_MS = 12_300;
/** The card once more, with the squares back in it. */
const FLAT_MS = 420;
/** And if there's no grass to be had here, that long. */
const ALONE_MS = 5000;
/** How long the page takes to come back when it's asked for. */
const GONE_MS = 180;
/** How long a bed nobody is looking at is kept. */
const KEEP_MS = 20_000;

/** Reduced motion gets one still picture, and the clock stands at this. */
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const STILL = 20;

/**
 * A dwell sees the sun go down and the fireflies come out, so until it's dark
 * the day goes by faster than it does on quilt. After that it takes its time.
 */
const hurry = (hour: number): number => {
  const t = Math.min(1, Math.max(0, (hour - 20.2) / 1.4));
  return 3.1 - 2.3 * t * t * (3 - 2 * t);
};

/* ---- the bed, kept ready ---- */

interface Field {
  bed: LiveBed;
  canvas: HTMLCanvasElement;
}
/** Whoever is looking at it now. The bed outlives them, so it asks here. */
interface Watcher {
  card: Card;
  point(day: BedDay | null, x: number, y: number): void;
  press(grass: boolean): void;
  hear(heard: Heard): void;
  gone(): void;
}
let watcher: Watcher | undefined;

let days: Promise<AccountContributions[]> | undefined;
let field: Promise<Field | undefined> | undefined;
let clips: Promise<Clips> | undefined;
let fetching = new AbortController();
let face: FontFace | undefined;
let timer: number | undefined;
let running: (() => void) | undefined;

/** quilt's signs are lettered in quilt's own typeface. */
async function letter(): Promise<void> {
  if (face) return;
  face = new FontFace("Bricolage Grotesque Variable", `url(${signs})`, {
    weight: "700",
  });
  document.fonts.add(face);
  await face.load().catch(() => {});
}

function squares(): Promise<AccountContributions[]> {
  days ??= year();
  /* Cut off, there are not even ours. The next ask tries again. */
  days.catch(() => (days = undefined));
  return days;
}

async function plant(): Promise<Field | undefined> {
  const canvas = document.createElement("canvas");
  /* No card means a frame a second. The flat one is there already. */
  const gl = carded(canvas, {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return undefined;
  let bed: LiveBed | undefined;
  try {
    const [{ start }, accounts] = await Promise.all([
      import("./webgl"),
      squares(),
      letter(),
    ]);
    bed = start({
      canvas,
      accounts,
      still: calm ? STILL : undefined,
      flat: () => watcher?.card.flat(),
      onPoint: (day, x, y) => watcher?.point(day, x, y),
      onPress: (grass) => watcher?.press(grass),
      onFrame: (heard) => watcher?.hear(heard),
      /* Lost with nobody looking, it is still no good to the next one. */
      onGone: () => (watcher ? watcher.gone() : cool()),
    });
    await bed.ready;
    return { bed, canvas };
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    /* The line dropped, most likely. A card that can't is not asked again
       until this one has cooled. */
    if (bed) bed.destroy();
    else field = undefined;
    letGo(gl);
    return undefined;
  }
}

function cool(): void {
  if (running) return;
  clearTimeout(timer);
  fetching.abort();
  fetching = new AbortController();
  clips = undefined;
  if (face) document.fonts.delete(face);
  face = undefined;
  void field?.then((was) => {
    was?.canvas.remove();
    was?.bed.destroy();
  });
  field = undefined;
}

function keep(): void {
  clearTimeout(timer);
  timer = window.setTimeout(cool, KEEP_MS);
  keepWarm("quilt", cool);
}

function load(): Promise<Clips> {
  clips ??= import("./sound").then((m) => m.fetchClips(fetching.signal));
  /* No recordings is a quiet meadow, and the next ask tries again. */
  clips.catch(() => (clips = undefined));
  return clips;
}

/** Start everything towards us, once a pointer is on the row. */
export function warm(sounds: boolean): void {
  if (running) return;
  keep();
  void squares();
  field ??= plant();
  if (sounds && !calm && !isMuted()) void load();
}

/** Ends whatever is on. Safe when nothing is. */
export function end(): void {
  running?.();
}

/* ---- the act ---- */

const wait = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

/** The last one, on its way off the page. */
interface Leaving {
  card: Card;
  /** The squares are grass, and nobody has asked for them back. */
  up: boolean;
  /** Its switch is on its way off, so there's nothing to go on with. */
  shut: boolean;
  fade: Animation;
}
let leaving: Leaving | undefined;

/**
 * Bring the card up, and turn it on. A dwell is shown the evening and is given
 * the card back. A press is given the grass.
 */
export async function perform(row: HTMLElement, ask: Ask): Promise<void> {
  const pressed = !!ask.at;
  const sources = await squares();
  const release = ask.stage();
  if (!release) return keep();
  clearTimeout(timer);

  /* A press on the row while the dwell plays asks for the same thing out loud,
     so it's handed over as it stands. */
  const was = leaving;
  leaving = undefined;
  was?.fade.cancel();
  const same = pressed && was && !was.shut ? was : undefined;
  if (!same) was?.card.sheet.remove();
  const card = same?.card ?? new Card(row, sources, calm);

  let live = true;
  let up = !!same?.up;
  let shut = false;
  let bed: LiveBed | undefined;
  const over = new AbortController();
  const on = <E extends Event>(
    to: EventTarget,
    type: string,
    f: (e: E) => void,
    passive = true,
  ): void =>
    to.addEventListener(type, f as EventListener, {
      signal: over.signal,
      passive,
    });

  /* ---- the sound ---- */

  let ctx: AudioContext | undefined;
  let door: GainNode | undefined;
  let playing: Playing | undefined;
  const sing = (): void => {
    if (calm) return;
    play({
      tier: LOUD.tier,
      level: LOUD.level,
      /* It's out of doors, and it seats the hand itself. */
      room: 0,
      synth: (c, mouth) => {
        ctx = c;
        door = new GainNode(c, { gain: 0 });
        /* Two handfuls at once can add up to more than there's room for. */
        const limit = new DynamicsCompressorNode(c, {
          threshold: -6,
          knee: 4,
          ratio: 20,
          attack: 0.002,
          release: 0.12,
        });
        door.connect(limit).connect(mouth);
        void Promise.all([import("./sound"), load(), c.resume()])
          .then(([{ start }, got]) => {
            if (!live || shut) return;
            playing = start(c, door!, got);
            door!.gain.setTargetAtTime(LOUD.lift, c.currentTime, 0.12);
          })
          .catch(() => {});
      },
    });
  };

  /* ---- the ways out ---- */

  const stop = (): void => {
    if (!live) return;
    live = false;
    running = undefined;
    release();
    over.abort();
    off();
    bed?.rest();
    if (watcher === me) watcher = undefined;
    if (ctx) stopAll();
    if (playing) setTimeout(() => playing!.stop(), 150);
    card.point(null, 0, 0);
    card.sheet.style.pointerEvents = "none";
    const fade = card.sheet.animate(
      { opacity: 0 },
      { duration: calm ? 0 : GONE_MS, fill: "forwards" },
    );
    const mine: Leaving = (leaving = { card, up, shut, fade });
    fade.onfinish = () => {
      if (leaving === mine) leaving = undefined;
      card.sheet.remove();
      if (!running) bed?.rinse();
    };
    keep();
  };
  running = stop;
  /** A press that ends it is for the page, and not for what's under it. */
  const out = (): void => {
    spend();
    swallow();
    stop();
  };
  /** The switch, the other way: the grass lies down and is squares again. */
  const turnOff = async (): Promise<void> => {
    /* A press may have taken it over since this was asked for. */
    if (!live || shut || !up) return;
    shut = true;
    card.says(false);
    door?.gain.setTargetAtTime(0, ctx!.currentTime, 0.2);
    card.open(false);
    await bed?.close();
    if (!live) return;
    bed?.rest();
    card.lit(false);
    await wait(FLAT_MS);
    stop();
  };

  const me: Watcher = {
    card,
    point: (day, x, y) => card.point(day, x, y),
    press: (grass) => {
      if (!grass) out();
    },
    hear: (heard) => {
      if (ctx?.state === "running") playing?.frame(heard, ctx.currentTime);
    },
    gone() {
      stop();
      cool();
    },
  };
  watcher = me;

  let flicked = (): void => {};
  const flick = new Promise<void>((done) => (flicked = done));
  const off = easyOut(
    stop,
    /* The whole window is the act's, so it decides what a press was for. */
    pressed ? (e) => card.sheet.contains(e.target as Node) : ask.louder,
  );
  const y0 = scrollY;
  on(window, "scroll", () => Math.abs(scrollY - y0) > 4 && stop());
  on(window, "resize", () => card.lay());
  on(document, "visibilitychange", () => document.hidden && stop());
  if (pressed) {
    card.give();
    on(card.sheet, "wheel", (e) => e.preventDefault(), false);
    on(card.sheet, "pointerdown", (e: PointerEvent) => {
      const at = e.target as Node;
      if (card.switch.contains(at) && !shut) {
        if (!up) return flicked();
        spend();
        swallow();
        void turnOff();
      } else if (shut || (!up && !card.holds(e.clientX, e.clientY))) out();
    });
  } else
    /* The hand is on the row, and the grass is under it all the same. */
    on(window, "pointermove", (e: PointerEvent) => {
      if (up && !shut) bed?.hand(e.clientX, e.clientY);
    });

  /* ---- off, and then on ---- */

  const held = performance.now() - card.since;
  const [there] = await Promise.all([
    (field ??= plant()),
    Promise.race([wait(HOLD_MS - held), flick]),
  ]);
  if (!live) return;
  if (!there) {
    if (!pressed) setTimeout(stop, ALONE_MS);
    return;
  }
  bed = there.bed;
  bed.haste = pressed ? () => 1 : hurry;
  if (up) {
    /* The dwell may have been cut off before it got this far. */
    card.open(true);
    bed.open();
  } else {
    card.stage.prepend(there.canvas);
    card.says(true);
    if (!calm) await wait(FLICK_MS);
    if (!live) return;
    await bed.begin();
    if (!live) return;
    up = true;
    card.lit(true);
    if (!calm) await wait(TURF_MS);
    if (!live || shut) return;
    card.open(true);
    bed.open();
  }
  sing();
  if (!pressed && !calm)
    setTimeout(() => void turnOff(), TELL_MS - HOLD_MS - FLICK_MS - TURF_MS);
}
