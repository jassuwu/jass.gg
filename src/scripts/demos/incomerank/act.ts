/**
 * THE EVENING. See ../incomerank.ts for what this act is and why. This much
 * comes when a mouse stops on the row, and the ride and everybody in it (./ride)
 * right behind it.
 */
import { easyOut, mayFlash, say, spend } from "@/scripts/friend";
import { carded, fitting, snug } from "@/scripts/gl-rig";
import { keepWarm, letGo, swallow } from "@/scripts/let-go";
import { isMuted, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import wide from "./down-16.avif?url";
import tall from "./down-16-tall.avif?url";
import { DARK, openDusk, type Dusk } from "./dusk";
import type { Evening as Noise } from "./lib/evening";
import type { Moment, Now, Ride } from "./ride";
import {
  DAILY,
  HIGH,
  letter,
  LOW,
  MIDDLE,
  Sheet,
  STILL,
  TELL,
  TOP,
  unletter,
  WRONG,
} from "./sheet";

/**
 * JASS'S KNOBS. Seconds. `quick` is how much faster than incomerank the sun goes
 * down. `crowd` is "8.1 billion people." on its own, `guess` is how long the
 * lantern is in their hands, `under` and `over` are how long each of the two
 * numbers stays, `climb` is the way up to the car and `car` is how long you're
 * beside it. A whisper stops after the first number.
 */
const PRESS = {
  quick: 1,
  crowd: 1.5,
  guess: 3.9,
  under: 2.4,
  over: 1.7,
  climb: 4.2,
  car: 1.3,
};
const WHISPER = { ...PRESS, quick: 1.45, crowd: 0.35, guess: 1.95, under: 1.7 };
/** The rung for a press. The project mixes it to be played on its own. */
const LOUD = 0.8;

/** Falling, before the paper starts to come up over it, and how long it takes. */
const FALL_MS = 420;
const PAPER_MS = 620;
/** How long the page takes to come back when it's asked for. */
const GONE_MS = 180;
/** How long lamps may go on coming on, with nobody there yet. */
const PATIENCE_S = { press: 22, rest: 14 };
/** How long before it's dark the ride starts being drawn behind it. Until then it
 * only gets ready: the sun going down and everybody alive, both at once, were
 * more than the card could keep up with. */
const SOON_S = 0.35;
/** The still, for a rest. A press has it for as long as they like. */
const ALONE_MS = 6000;
const KEEP_MS = 20_000;

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---- the evening, kept ready ---- */

interface Field {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  /** 0 to 1, for the lamps. */
  done: number;
  ride: Promise<Ride | undefined>;
}
/** Whoever is in it now. The evening outlives them, so it asks here. */
interface Watcher {
  frame(now: Now): void;
  moment(what: Moment, daily: number): void;
  gone(): void;
}
let field: Field | undefined;
let watcher: Watcher | undefined;
let timer: number | undefined;
let running: (() => void) | undefined;
/** Whether anybody can see it, or is about to. */
let evening = false;

/** Everybody, on a card. Nothing if there isn't one, and it says so at once. */
function seat(): Field | undefined {
  if (field) return field;
  const canvas = document.createElement("canvas");
  canvas.className = "sky";
  const W = document.documentElement.clientWidth;
  const k = Math.min(
    fitting(W, innerHeight, 2),
    Math.sqrt(3.4e6 / (W * innerHeight)),
  );
  snug(canvas, W * k, innerHeight * k);
  /* What the ride would have asked for itself. */
  const gl = carded(canvas, {
    antialias: false,
    alpha: false,
    depth: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return undefined;
  const mine: Field = { canvas, gl, done: 0, ride: Promise.resolve(undefined) };
  mine.ride = (async () => {
    try {
      const { openRide } = await import("./ride");
      const ride = await openRide(canvas, {
        dusk: () => (evening ? 1 : -1),
        onProgress: (done) => (mine.done = done),
        onFrame: (now) => watcher?.frame(now),
        onMoment: (what, daily) => watcher?.moment(what, daily),
        /* Lost with nobody looking, it's still no good to the next one. */
        onLost: (gone) => gone && (watcher ? watcher.gone() : cool()),
      });
      if (!running) ride.pause();
      return ride;
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      /* The line dropped, most likely. The next ask tries again. */
      if (field === mine) field = undefined;
      letGo(gl);
      return undefined;
    }
  })();
  return (field = mine);
}

function cool(): void {
  if (running) return;
  clearTimeout(timer);
  unletter();
  const was = field;
  field = undefined;
  void was?.ride.then((ride) => {
    was.canvas.remove();
    ride?.close();
  });
}

function keep(): void {
  clearTimeout(timer);
  timer = window.setTimeout(cool, KEEP_MS);
  keepWarm("incomerank", cool);
}

/** Start everything towards us, once a pointer is on the row. */
export function warm(sounds: boolean): void {
  if (running) return;
  keep();
  void letter();
  if (calm.matches || !seat()) still();
  else if (sounds && !isMuted()) void import("./lib/evening");
}

/** Ends whatever is on. Safe when nothing is. */
export function end(): void {
  running?.();
}

/** The project's own picture of looking down from there, for a page that can't
 * have the ride. */
let picture: HTMLImageElement | undefined;
function still(): HTMLImageElement {
  if (!picture) {
    picture = new Image();
    /* Not kept if it didn't come, or it would be missing all visit. */
    picture.onerror = () => (picture = undefined);
    picture.src = innerHeight > innerWidth ? tall : wide;
    picture.alt = "";
    picture.className = "sky";
    picture.style.objectFit = "cover";
  }
  return picture;
}

/* ---- the act ---- */

const wait = (s: number): Promise<void> =>
  new Promise((done) => setTimeout(done, s * 1000));
const clamp = (x: number, a: number, b: number): number =>
  Math.min(b, Math.max(a, x));
/** Heights by powers, the way the project's own hand has it. */
const lg = (h: number): number => Math.log(h + 0.6);

export async function perform(row: HTMLElement, ask: Ask): Promise<void> {
  const pressed = !!ask.at;
  const times = pressed ? PRESS : WHISPER;
  const there = calm.matches ? undefined : seat();
  void letter();
  const release = ask.stage();
  if (!release) return keep();
  clearTimeout(timer);
  /* A rest was already looking at it, and a press sees the sun go down first. */
  evening = false;
  if (pressed) say(TELL);

  /* ---- the ways out ---- */

  let live = true;
  let ride: Ride | undefined;
  let dusk: Dusk | undefined;
  let noise: Noise | undefined;
  /** Whom the ride tells. Nobody, for a still. */
  let me: Watcher | undefined;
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

  const sheet = new Sheet();
  const { host, root } = sheet;
  /* A rest leaves the mouse on the row. A press gives it to the evening. */
  host.style.pointerEvents = pressed ? "auto" : "none";
  host.style.touchAction = "none";

  /** `paper`: it's over, and the page comes back up over it. */
  const stop = (paper = false): void => {
    if (!live) return;
    live = false;
    running = undefined;
    release();
    over.abort();
    off();
    stopAll();
    setTimeout(() => noise?.close(), 200);
    host.style.pointerEvents = "none";
    const gone = paper
      ? host.animate(
          { transform: "translateY(-100%)" },
          {
            duration: PAPER_MS,
            easing: "cubic-bezier(.5,0,.25,1)",
            fill: "forwards",
          },
        )
      : host.animate(
          { opacity: 0 },
          { duration: calm.matches ? 0 : GONE_MS, fill: "forwards" },
        );
    gone.onfinish = () => {
      dusk?.stop();
      if (me && watcher === me) watcher = undefined;
      if (!running) evening = false;
      /* Left before it was dark, it's ready and nobody here has it yet. */
      void there?.ride.then((r) => running || r?.pause());
      if (there?.canvas.getRootNode() === root.getRootNode())
        there.canvas.remove();
      host.remove();
    };
    keep();
  };
  running = stop;
  const out = (): void => {
    /* A rest has the page under it, and the name there is still a link. */
    if (pressed) swallow();
    stop();
  };
  /** While the lantern's in their hands, a finger on it is a hand on it. */
  let asking = false;
  const off = easyOut(
    out,
    pressed
      ? (e) => asking && e.pointerType === "touch" && e.target === host
      : ask.louder,
  );
  const y0 = scrollY;
  on(window, "scroll", () => Math.abs(scrollY - y0) > 4 && stop());
  /* At the foot of the page a wheel turns and nothing scrolls. */
  let turned = 0;
  on(
    window,
    "wheel",
    (e: WheelEvent) => (turned += Math.abs(e.deltaY)) > 24 && stop(),
  );
  on(window, "resize", () => stop());
  on(document, "visibilitychange", () => document.hidden && stop());

  document.body.append(host);

  /* ---- without motion, or without a card ---- */

  const plain = async (): Promise<void> => {
    const img = still();
    root.prepend(img);
    await Promise.race([
      Promise.all([img.decode().catch(() => {}), letter()]),
      wait(3),
    ]);
    if (!live) return;
    root.classList.add("lit", "cold");
    sheet.dusk.classList.add("gone");
    for (const el of [img, sheet.dusk]) el.style.transitionDuration = "0.25s";
    img.classList.add("on");
    sheet.edge.classList.add("on");
    sheet.write("still", STILL, { huge: true, hard: true, sum: true });
    sheet.hold();
    if (!pressed) {
      await wait(ALONE_MS / 1000);
      stop();
    }
  };
  if (!there) return plain();

  /* ---- the sound ---- */

  const sing = (): void =>
    play({
      tier: pressed ? "full" : "whisper",
      level: LOUD,
      /* It's out of doors. */
      room: 0,
      synth: (ctx, mouth) =>
        void Promise.all([
          import("./lib/evening"),
          import("./data/who"),
          import("./data/facts"),
          ctx.resume(),
        ])
          .then(([{ createEvening }, { who }, { world }]) =>
            createEvening(ctx, mouth, { world, who }),
          )
          .then((made) => {
            if (!live) return made.close();
            noise = made;
            if (lit) made.begin();
          })
          .catch(() => {}),
    });
  let lit = false;
  sing();

  /* ---- where the guess hangs ---- */

  let guess = MIDDLE;
  /** Nobody's hand has been on it yet. */
  let idle = true;
  const aim = (daily: number): void => {
    guess = sheet.guess = clamp(daily, LOW, HIGH);
    ride?.lantern(guess);
  };
  const aimAt = (l: number): void => aim(Math.exp(l) - 0.6);

  /* ---- the climb, the way a hand does it, only further ---- */

  let climb = 0;
  /** 0 to 1 of the way up in powers: slowly off the ground, so everybody can be
   * seen to become one ball, and then not. */
  const way = (u: number): number => {
    const e = u * u * (3 - 2 * u);
    return e * 0.75 + u * u * u * 0.25;
  };

  let arrived = (): void => {};
  const arrival = new Promise<void>((done) => (arrived = done));
  me = {
    frame(n) {
      /* Still in the last one, under the dusk. */
      if (!ride) return;
      if (climb && n.phase !== "top") {
        const u = Math.min(1, (performance.now() - climb) / 1000 / times.climb);
        if (u < 1)
          ride!.pull(
            Math.exp(
              Math.log(1 + DAILY) +
                (Math.log(1 + TOP) - Math.log(1 + DAILY)) * way(u),
            ) - 1,
          );
        else {
          climb = 0;
          ride!.pull(TOP);
          /* The last of it is a cut, faded over: it's a million kilometres. */
          ride!.skip();
          noise?.name(TOP);
          noise?.end();
        }
      }
      sheet.frame(n);
      noise?.frame({
        daily: Math.max(0.05, n.phase === "guess" ? guess : n.h),
        speed: n.speed,
        look: n.look,
        near: n.near,
      });
    },
    moment(what) {
      if (what === "letGo") noise?.still();
      else if (what === "cold") {
        root.classList.add("cold");
        noise?.snap();
      } else if (what === "arrive") {
        sheet.stage = "here";
        arrived();
      } else if (what === "other") sheet.stage = "other";
      else if (what === "rest") sheet.stage = "other";
    },
    gone() {
      stop();
      cool();
    },
  };
  watcher = me;

  /* ---- the evening, in order ---- */

  /* The words that were pressed are the sun. */
  const handle = row.querySelector<HTMLElement>(":scope > a + span") ?? row;
  const lines = [...handle.getClientRects()];
  const y = (ask.at?.y ?? -1) - scrollY;
  const from =
    lines.find((r) => y >= r.top && y <= r.bottom) ??
    lines[0] ??
    row.getBoundingClientRect();

  sheet.dusk.before(there.canvas);
  there.canvas.classList.remove("on");
  dusk = openDusk(sheet.dusk, () => there.done);
  const dark = dusk.fall(from, times.quick);
  setTimeout(() => sheet.edge.classList.add("on"), 1600 / times.quick);
  /** They came after the still was up, and are for the next one who asks. */
  let late = false;
  /* They're all on the grass with their lamps lit by the time it's lifted. */
  void there.ride.then((r) => live && r?.resume());
  void Promise.all([there.ride, wait(DARK / times.quick - SOON_S)]).then(
    ([r]) => {
      if (!live || late || !r) return;
      evening = true;
      r.begin(DAILY);
    },
  );
  const [got] = await Promise.all([
    Promise.race([there.ride, wait(PATIENCE_S[pressed ? "press" : "rest"])]),
    dark,
  ]);
  if (!live) return;
  if (!got) {
    dusk.stop();
    late = true;
    return plain();
  }
  ride = got;
  sheet.asks = pressed;
  ride.begin(DAILY);
  aim(MIDDLE);
  lit = true;
  noise?.begin();
  root.classList.add("lit");
  there.canvas.classList.add("on");
  dusk.lift();

  await wait(times.crowd);
  if (!live) return;
  ride.skip();

  /* The lantern's theirs. A mouse only has to be higher or lower than it was,
     and a finger has to be on it. */
  asking = pressed;
  /** When that was over. */
  let asked = Infinity;
  let hand: { y: number; l: number } | undefined;
  let finger: { y: number; l: number; moved: number } | undefined;
  if (pressed) {
    /* The first finger, that is. Another one resting there isn't a guess. */
    on(window, "pointermove", (e: PointerEvent) => {
      if (!asking || !e.isPrimary) return;
      if (finger) {
        const up = finger.y - e.clientY;
        finger.moved = Math.max(finger.moved, Math.abs(up));
        if (finger.moved < 4) return;
        idle = false;
        return aimAt(finger.l + (up / innerHeight) * 5.2);
      }
      if (e.pointerType === "touch") return;
      hand ??= { y: e.clientY, l: lg(guess) };
      const up = hand.y - e.clientY;
      if (idle && Math.abs(up) < 6) return;
      idle = false;
      /* All the way up the window is all the way up, wherever it began. */
      const room = up > 0 ? hand.y : innerHeight - hand.y;
      const range = up > 0 ? lg(HIGH) - hand.l : hand.l - lg(LOW);
      aimAt(hand.l + (up / Math.max(room, innerHeight * 0.4)) * range);
    });
    on(host, "pointerdown", (e: PointerEvent) => {
      if (asking && e.isPrimary && e.pointerType === "touch")
        finger = { y: e.clientY, l: lg(guess), moved: 0 };
    });
    for (const type of ["pointerup", "pointercancel"])
      on(window, type, (e: PointerEvent) => {
        if (!e.isPrimary) return;
        const tap = finger && finger.moved < 8 && type === "pointerup";
        finger = undefined;
        if (!tap) return;
        spend();
        out();
      });
    on(
      window,
      "keydown",
      (e: KeyboardEvent) => {
        const by = { ArrowUp: 1.12, ArrowDown: 1 / 1.12 }[e.key];
        if (!by) return;
        if (!asking) {
          /* A hand still on it when the time's up isn't scrolling the page. */
          if (e.repeat || performance.now() - asked < 1000) e.preventDefault();
          return;
        }
        e.preventDefault();
        idle = false;
        aimAt(lg(guess) + Math.log(by));
      },
      false,
    );
  }
  /* Nobody's moved it, so it goes up by itself, to where a lot of people think
     they are. */
  const began = performance.now();
  const drift = (): void => {
    if (!live || !idle) return;
    const s = (performance.now() - began) / 1000;
    const u = clamp((s - (pressed ? 0.8 : 0.1)) / 1.6, 0, 1);
    aimAt(lg(MIDDLE) + (lg(WRONG) - lg(MIDDLE)) * u * u * (3 - 2 * u));
    if (u < 1) requestAnimationFrame(drift);
  };
  drift();

  await wait(times.guess);
  /* One frame takes the light away, so it's counted with everybody else's. */
  while (live && !mayFlash()) await wait(0.2);
  if (!live) return;
  asking = false;
  asked = performance.now();
  idle = false;
  if (finger) swallow();
  ride.letGo();
  await arrival;
  await wait(times.under);
  if (!live) return;
  if (!pressed) return stop(true);

  ride.skip();
  await wait(times.over);
  if (!live) return;
  noise?.goOn();
  climb = performance.now();
  await wait(times.climb + times.car);
  if (!live) return;

  /* And back down, into the page. */
  climb = 0;
  ride.home();
  await wait(FALL_MS / 1000);
  stop(true);
}
