/**
 * THE PERFORMANCE. See ../music-to-my-ai.ts for what this act is and why. This
 * much, the room and the players come when a mouse stops on the row. The
 * recordings wait for somebody who can hear them (`warm(true)`).
 */
import { easyOut, scenery } from "@/scripts/friend";
import { carded, Pace } from "@/scripts/gl-rig";
import { keepWarm, letGo } from "@/scripts/let-go";
import { isMuted, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import { close, open, record } from "./band/studio";
import type { Part } from "./band/worker";
import { copyPage, land } from "./page";
import type { Look } from "./room/light";
import type { Room } from "./room/room";

/**
 * JASS'S KNOBS. A dwell act whispers, and so does this one when it's pressed:
 * his ear called the full rung too loud for the piece that was here before.
 * `level` trims under the rung, 0 to 1; to go louder than that, change `tier`.
 */
const LOUD = { tier: "whisper", level: 1 } as const;

/** In whichever theme the page is in. */
const look = (): Look => (DARK_PAGE.matches ? "night" : "day");
const DARK_PAGE = matchMedia("(prefers-color-scheme: dark)");

/** Seconds: the page being emptied, and the last of the band off it. */
const OUT = 0.2;
const BACK = 0.2;
/** How long a page that's asked for in the middle of it takes, milliseconds. */
const GONE_MS = 180;
/** Somebody who pressed can wait this long for the first second of sound. */
const PATIENCE_MS = 900;
/** From a dwell into a press: enough for the first note to be there. */
const LEAD_MS = 60;
/** What's drawn now is seen a frame from now. What's played has allowed for that. */
const AHEAD = 0.012;
/** How long a room with nobody in it is kept. */
const KEEP_MS = 20_000;
const LIME = "#d4fd80";

/* ---- the room, kept ready ---- */

interface Hall {
  room: Room;
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
}
let hall: Promise<Hall | undefined> | undefined;
/** What it was built to be seen in. */
let built: Look | undefined;
let timer: number | undefined;
let running: ((silence: boolean) => void) | undefined;
/** Where the piece has got to, in seconds. The room plays by it. */
let clock = 0;

const breathe = (): Promise<void> => new Promise((done) => setTimeout(done));

async function build(look: Look): Promise<Hall | undefined> {
  const canvas = document.createElement("canvas");
  /* No card means three frames a second. The words can do it alone. */
  const gl = carded(canvas, { alpha: true, antialias: true });
  if (!gl) return undefined;
  try {
    const [{ Room }, { card, light }, { INSTRUMENTS }] = await Promise.all([
      import("./room/room"),
      import("./room/light"),
      import("./room/instruments"),
    ]);
    /* A bit at a time: the page is still being read. */
    const renderer = card(gl, look);
    await breathe();
    const env = light(renderer, look);
    await breathe();
    const room = new Room({ renderer, env }, look, INSTRUMENTS, () => clock);
    room.fit(innerWidth, innerHeight, 624);
    await room.ready(breathe);
    return { room, gl, canvas };
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    letGo(gl);
    return undefined;
  }
}

/** The hall alone. The sound is the same in either colour. */
function clear(): void {
  void hall?.then((was) => {
    if (!was) return;
    was.canvas.remove();
    was.room.dispose();
    letGo(was.gl);
  });
  hall = undefined;
}

function cool(): void {
  if (running) return;
  clearTimeout(timer);
  close();
  clear();
}

/** The one there is, or a new one if the page has changed colour since. */
function find(): Promise<Hall | undefined> {
  const now = look();
  if (now !== built) clear();
  built = now;
  return (hall ??= build(now));
}

function keep(): void {
  clearTimeout(timer);
  timer = window.setTimeout(cool, KEEP_MS);
  keepWarm("music-to-my-ai", cool);
}

/** Start everything towards us, once a pointer is on the row. */
export function warm(sounds: boolean): void {
  if (running) return;
  keep();
  if (sounds && !isMuted()) open();
  void import("./score");
  void find();
}

/** Ends whatever is playing. Safe when nothing is. */
export function end(silence = true): void {
  running?.(silence);
}

const ease = (k: number): number => k * k * (3 - 2 * k);

/** The last one, on its way off the page. */
let leaving: { sheet: HTMLElement; off: Animation } | undefined;

/**
 * Say the page. A press is the same reply at a chatbot's own pace, with room
 * for the whole of the last chord.
 */
export async function perform(main: HTMLElement, ask: Ask): Promise<void> {
  const pressed = !!ask.at;
  const [theirs, { compose, DWELL, PRESS }] = await Promise.all([
    find(),
    import("./score"),
  ]);
  const release = ask.stage();
  if (!release) return keep();

  /* ---- the way out ---- */

  clearTimeout(timer);
  let live = true;
  let frame = 0;
  const sheet = scenery(document.createElement("div"));
  const offs: Array<() => void> = [release];
  const stop = (silence: boolean): void => {
    if (!live) return;
    live = false;
    running = undefined;
    cancelAnimationFrame(frame);
    for (const off of offs) off();
    keep();
    /* A natural finish leaves the hall ringing. Every other exit takes the
       sound with it, and what was on the screen, as it stood. */
    if (!silence) return sheet.remove();
    stopAll();
    const off = sheet.animate(
      { opacity: 0 },
      { duration: GONE_MS, fill: "forwards" },
    );
    const mine = (leaving = { sheet, off });
    off.onfinish = () => {
      sheet.remove();
      if (leaving === mine) leaving = undefined;
    };
  };
  running = stop;
  const quit = (): void => stop(true);
  const on = (to: EventTarget, type: string, f: () => void): void => {
    to.addEventListener(type, f, { passive: true });
    offs.push(() => to.removeEventListener(type, f));
  };
  offs.push(easyOut(quit, ask.louder));
  on(window, "resize", quit);
  on(document, "visibilitychange", () => {
    if (document.hidden) quit();
  });
  if (theirs) on(theirs.canvas, "webglcontextlost", quit);
  on(DARK_PAGE, "change", quit);

  /* ---- the sheet: a clean page, the band, then the words ---- */

  const ground = "var(--color-background)";
  sheet.style.cssText = `position:fixed;inset:0;z-index:50;overflow:hidden;pointer-events:none`;
  const paper = document.createElement("div");
  paper.style.cssText = `position:absolute;inset:0;background:${ground}`;
  sheet.append(paper);
  document.body.append(sheet);
  const W = sheet.clientWidth;
  const H = sheet.clientHeight;
  const copy = copyPage(main, sheet);
  /* Whatever's behind the words, they can be read. */
  copy.el.style.textShadow = [0.12, 0.2, 0.3, 0.3, 0.5, 0.5, 1.2]
    .map((r) => `0 0 ${r}em ${ground}`)
    .join();
  if (!copy.blocks.length) {
    sheet.remove();
    return stop(false);
  }
  const score = compose(copy.blocks, pressed ? PRESS : DWELL);
  if (theirs) {
    const { room, canvas } = theirs;
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    paper.after(canvas);
    room.reset();
    room.fit(W, H, copy.column.width);
    room.hear(score.gestures);
  }
  const caret = document.createElement("div");
  caret.style.cssText = `position:absolute;left:0;top:0;width:0.5em;height:1.05em;background:${LIME};box-shadow:0 0 1.2em 0.1em rgb(212 253 128 / 0.55)`;
  copy.el.append(caret);

  /* The window at the foot of the page is a real one. It stays open. */
  const pane = main.querySelector("[data-window]");
  const cutout = (): void => {
    const r = pane?.getBoundingClientRect();
    if (!r || r.top > H || r.bottom < 0) paper.style.clipPath = "";
    else
      paper.style.clipPath = `path(evenodd,"M0 0H${W}V${H}H0ZM${r.left} ${r.top}H${r.right}V${r.bottom}H${r.left}Z")`;
  };
  cutout();
  /* The page still scrolls under a press, and the words go with it. */
  const y0 = scrollY;
  on(window, "scroll", () => {
    copy.el.style.transform = `translateY(${y0 - scrollY}px)`;
    cutout();
  });

  /** Where the writing has got to, in client pixels. */
  const pen = { x: 0, y: 0 };
  const write = (at: HTMLElement, after: boolean): void => {
    const r = at.getBoundingClientRect();
    const o = copy.el.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(at).fontSize);
    /* A drawing's box is its letters. A word's is its line. */
    const top = r.top + (r.height - size * 1.05) / 2;
    pen.x = after ? r.right + size * 0.1 : r.left;
    pen.y = top + size / 2;
    caret.style.fontSize = `${size}px`;
    caret.style.transform = `translate(${pen.x - o.left}px,${top - o.top}px)`;
  };
  /* Where every word is, for keeping off them. Nothing's below the pen yet. */
  const boxes = copy.marks.flat().map((m) => m.getBoundingClientRect());
  const say = (weight: number): void => {
    const y = pen.y + scrollY - y0;
    let clear = 0;
    for (const b of boxes)
      if (b.bottom > y - 120 && b.top < y + 16)
        clear = Math.max(clear, b.right);
    theirs?.room.say(pen.x, pen.y, clear, weight);
  };
  write(copy.marks[0]![0]!, false);

  /* The words from the last one were never on the page, so nothing of it shows
     through: straight from one into the other. */
  const again = !!leaving;
  leaving?.off.cancel();
  leaving?.sheet.remove();
  leaving = undefined;
  if (!again) sheet.style.opacity = "0";
  /* Nothing's been played yet. */
  clock = -1;
  theirs?.room.draw(0.001);

  /* ---- the sound ---- */

  let t0 = Infinity;
  const time = (): number => (performance.now() - t0) / 1000;
  /* Seconds of the piece, as the players hand them over. */
  const parts: Part[] = [];
  let arrived = (): void => {};
  const first = new Promise<void>((done) => (arrived = done));
  let sound = (): void => {};
  play({
    tier: LOUD.tier,
    level: LOUD.level,
    /* It brings the project's own hall, and seats every player itself. */
    room: 0,
    synth: (ctx, mouth) => {
      const door = ctx.createGain();
      door.gain.value = 0;
      door.connect(mouth);
      let zero: number | undefined;
      let opened = false;
      sound = () => {
        const { sampleRate: rate, currentTime: now } = ctx;
        /* The sample the piece begins on. The picture has the clock, and what
           is played now is heard a moment later. */
        if (zero === undefined) {
          let at = now - time() - (ctx.outputLatency || 0);
          /* The browser may know better than that what's being heard right now. */
          const s = ctx.getOutputTimestamp?.();
          if (s?.performanceTime) {
            const known = s.contextTime! + (t0 - s.performanceTime) / 1000;
            if (Math.abs(known - at) < 0.2) at = known;
          }
          zero = Math.round(at * rate);
        }
        for (const { from, left, right } of parts.splice(0)) {
          const buffer = ctx.createBuffer(2, left.length, rate);
          buffer.getChannelData(0).set(left);
          buffer.getChannelData(1).set(right);
          const at = (zero + from) / rate;
          const late = Math.max(0, now + 0.01 - at);
          if (late >= buffer.duration) continue;
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(door);
          src.start(at + late, late);
          if (!opened)
            door.gain.setTargetAtTime(1, at + late, late ? 0.04 : 0.002);
          opened = true;
        }
      };
      /* Not before the clock runs: a tab that slept has to wake up first. */
      void ctx.resume().then(() => {
        if (!live) return;
        const hear = (part: Part): void => {
          parts.push(part);
          arrived();
          if (time() > -Infinity) sound();
        };
        offs.push(record(ctx.sampleRate, score.gestures, score.over, hear));
      });
    },
  });

  /* ---- the clock ---- */

  /* The lights wait for the band if somebody asked for it, but not for long. */
  if (pressed)
    await Promise.race([
      first,
      new Promise((done) => setTimeout(done, PATIENCE_MS)),
    ]);
  if (!live) return;
  t0 = performance.now() + (again ? LEAD_MS : OUT * 1000);
  sound();
  const pace = new Pace();
  let next = 0;
  let before = performance.now();
  let ending = 0;
  let done = false;
  const step = (): void => {
    const now = performance.now();
    const passed = Math.max(0.001, (now - before) / 1000);
    before = now;
    clock = time() + AHEAD;
    if (clock < 0) {
      if (again) return;
      sheet.style.opacity = String(ease(1 + clock / OUT));
    } else if (!ending) sheet.style.opacity = "";

    for (
      ;
      next < score.pieces.length && score.pieces[next]!.at <= clock;
      next++
    ) {
      const piece = score.pieces[next]!;
      write(land(copy, piece, built === "day").at(-1)!, true);
      say(Math.min(1, piece.text.length / 24));
    }
    if (!done && clock >= score.said) {
      done = true;
      theirs?.room.hushed();
      caret.remove();
    }
    /* The last chord has been let go of and the last of them has left. */
    if (clock > score.over) {
      theirs?.room.dismiss();
      if (!ending && (theirs?.room.empty ?? true)) ending = clock;
    }
    if (ending) {
      const k = (clock - ending) / BACK;
      if (k >= 1) return stop(false);
      sheet.style.opacity = String(1 - ease(k));
    }
    if (theirs) {
      theirs.room.draw(Math.min(0.05, passed), passed);
      if (pace.late()) theirs.room.coarser();
    }
  };
  const tick = (): void => {
    frame = requestAnimationFrame(tick);
    try {
      step();
    } catch (e) {
      stop(true);
      throw e;
    }
  };
  tick();
}
