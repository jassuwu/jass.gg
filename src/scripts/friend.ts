/**
 * THE FRIEND'S BODY (ticket 14). Everything static on this site is the
 * document; everything JavaScript is the friend — a character who leans over
 * while you read, waits for the beat, and never repeats a bit. This module is
 * how the friend knows when to lean.
 *
 * The grammar, settled with jass (aug 22, superseding the grilling session's
 * scroll-dwell) and not to be re-decided here:
 *
 *   dwell    — the WHISPER entry, hover devices only. An act arms when the
 *              cursor enters its element and fires 500ms later if it hasn't
 *              left. Instant hover is a soundboard; a friend has timing.
 *   tap      — the DELIBERATE entry, and on touch the ONLY entry. A click or
 *              tap on a row's DESCRIPTION starts its act immediately — no
 *              dwell wait, because a tap already is the wait. The name stays
 *              a pure link and always navigates; the description is the
 *              act's handle and says so with a cursor.
 *
 * Scroll-dwell is dead grammar. jass, from his phone: "middle of the scroll
 * view initiating actions is not it at all" — and the audit agreed (every
 * act resting in the band fired at once; the footer could never fire at
 * all). Scroll position initiates nothing, ever again. Do not rebuild it.
 *
 * One-shot gags play once per VISIT (sessionStorage) — a friend doesn't redo
 * a bit because you refreshed. Ambient acts repeat freely on re-dwell, and
 * a click may always repeat: consent is consent.
 *
 * Reduced motion: acts that are motion vanish; an act with an honest static
 * form registers that form as `still` and gets it instead.
 *
 * FOR EVERYONE. What an act gets for nothing, and what it still owes.
 *
 * For nothing, by calling `entry()`, `occupy()` and `easyOut()`:
 *
 *   keys     — the description is a real control for as long as its row wears
 *              `data-acts`: a tab stop, a button to a screen reader, Enter and
 *              Space, a ring. A row with no act stays text. Take `data-acts`
 *              off and the control goes with it.
 *   waiting  — an act still loading when the reader tabs on or hits Escape
 *              gets a `pointerleave` on its row, the same as from a mouse. Let
 *              that call the load off.
 *   leaving  — Escape, a press anywhere, Tab, Enter on the handle again, and
 *              the print dialog all call the `end` given to `easyOut()`. Tab
 *              is a keyboard walking away, and it must end the act: focus that
 *              travels under an overlay is a ring nobody can see.
 *   focus    — `occupy()` remembers where focus was and its release puts it
 *              back, unless the reader has already taken it somewhere else.
 *   contrast — a reader who asked for more contrast is never whispered at. The
 *              press is still there; an overlay they did not ask for is not.
 *
 * Owed, by any act that puts something on the page:
 *
 *   scenery()  — pass every overlay, clone and canvas through it. It makes the
 *                thing silent and unfocusable, and takes copied ids off it, so
 *                nothing is read out or found twice. `scenery(el, true)` keeps
 *                it touchable.
 *   takeKeys() — an act played on the keyboard takes focus through this, never
 *                with a bare `focus()`. Leave Escape and Tab alone.
 *   `tell`     — what the act shows, in words the site or the product already
 *                has, for whoever pressed the handle and cannot see the answer.
 *                `say()` is the same voice for a result that comes later.
 *   mayFlash() — ask before every full flash. It says no to a fourth in any
 *                one second.
 *
 * FLASHES CAN HURT PEOPLE, so these are numbers and not taste (WCAG 2.3.1). A
 * flash is a pair of opposite changes in brightness, up then down or down then
 * up, of 10% of white or more, where the darker side is below 80% of white.
 *
 *   - never more than 3 in any one second, counted across the whole page
 *   - that applies once the flashing patches add up to about 150 x 150 css px
 *     inside any 341 x 256, a quarter of the middle of someone's sight
 *   - saturated red (red is 80% or more of r+g+b) counts at any brightness
 *   - no strobing, no alternating frames, no full-screen noise that changes
 *     every frame: a slower fade or a moving edge carries the same energy
 *
 * The budget matters: this loads whether or not anyone plays, so it stays
 * under 3 KB gzipped. No dependencies, ever — the sound bus next door is a
 * sibling, not a dependency.
 */
import { isAwake, onWake, stopAll, tune } from "./sound";

export interface FriendAct {
  /** The element the act belongs to — what the reader is dwelling on. */
  el: Element;
  /** The bit itself. */
  act: () => void;
  /**
   * Set for one-shot gags: a stable key, played once per visit. Ambient
   * acts leave it unset and repeat on re-dwell.
   */
  once?: string;
  /**
   * The act's honest static form, for readers who asked for less motion.
   * Left unset, the act simply never happens for them — a transient bit is
   * motion, and the affordance being removed is nothing: the page at rest.
   */
  still?: () => void;
}

/** A row's act, for `entry()`. The extra fields are declarations. */
export interface EntryAct extends FriendAct {
  /**
   * The act speaks. This is what buys the row the murmur below: a
   * sound-bearing act dwelled before the bus's first wake gesture plays
   * mute, and the friend gets one chance per visit to admit it.
   */
  sound?: boolean;
  /**
   * What the act shows, for a reader who pressed the handle and cannot see
   * it: spoken once, politely, on a press and never on a dwell. Words that
   * exist already — the image's own alt, the product's own output. Unset, a
   * silent act that takes the stage says PLAYING, and one that makes sound
   * says nothing, because the sound is the answer.
   */
  tell?: string;
}

const DWELL_MS = 500;

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const pointerish = matchMedia("(hover: hover)");
/* Someone who asked for more contrast is working to read this page, often
   through a magnifier that parks the pointer on the line being read. A
   whisper would drop an overlay on exactly that line. */
const reading = matchMedia("(prefers-contrast: more), (forced-colors: active)");
/** Or for less to be downloaded: nothing is fetched until they press. */
export const saving = (): boolean =>
  !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/* sessionStorage throws in some privacy modes. The friend shrugs: with no
   memory, one-shot gags simply stay one-shot per page instead. */
const seen = (key: string): boolean => {
  try {
    return sessionStorage.getItem(`friend:${key}`) === "1";
  } catch {
    return false;
  }
};
const remember = (key: string): void => {
  try {
    sessionStorage.setItem(`friend:${key}`, "1");
  } catch {
    /* no memory, no problem */
  }
};

const playedThisPage = new Set<FriendAct>();

/* ---- one act at a time ---- */

/* A takeover holds the whole stage; while one is live no ambient act may
   start (audit, aug 22: the glass halo overlaps the savemefrom row, and the
   vergil cut fired UNDER a live takeover — two acts fighting over one page
   and one mouth). The deliberate path respects the stage too. A click is
   also every takeover's exit, and the exit runs first — but the same click
   never starts the next act (see `outAt` below): one press gives the page
   back, and the next press, on whichever handle, is a fresh ask. */
let occupied = 0;

/** Whether someone has the stage, for an act that is a poke and not a row. */
export const isOccupied = (): boolean => occupied > 0;

/* Where focus was when the stage was taken, and the act's own surface if it
   took the keys. `returning` is the moment between an act's end and focus
   going back: a game that ends and starts again in one breath is still the
   same visit, and must not remember <body> as the place to return to. */
let back: Element | null = null;
let seat: Element | undefined;
let returning = false;

/* The act the reader last pressed for, until something claims the stage. */
let asked: EntryAct | undefined;

/* The row whose act was started last and has not claimed the stage: it is
   still loading, or it is small enough never to claim. Either way nothing has
   installed a way out yet, so the friend holds the door (see `leave()`). */
let loose: Element | undefined;

/* When a pointer last went down, and when the reader last asked for the page
   back, by a press or a key (event clock). They are equal when it was the same
   press, and then the click that follows is spent: the reader made it to get
   the page back. The second click of a double click is spent too. Any other
   press is a fresh ask. A rest that had already begun is spent as well. */
let downAt = 0;
let outAt = -Infinity;
const OUT_MS = 1000;
const spent = (e: MouseEvent): boolean =>
  e.detail > 1 ? e.timeStamp - outAt < OUT_MS : !!e.detail && downAt === outAt;
addEventListener(
  "pointerdown",
  (e) => {
    downAt = e.timeStamp;
    follow(e);
    /* A finger has no way to leave a row but to press somewhere else. */
    if (!loose?.contains(e.target as Node)) leave();
  },
  true,
);

/**
 * Claim the stage. Returns the one release — idempotent, so an exit path
 * that runs twice cannot free someone else's claim.
 */
export function occupy(): () => void {
  if (!occupied++ && !returning) back = document.activeElement;
  loose = undefined;
  if (asked && !asked.tell && !asked.sound) say(PLAYING);
  asked = undefined;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    /* A microtask, so the act's whole teardown has run: the surface is gone
       and whatever covered the page has let go of it. It is still before the
       browser acts on a Tab, which then moves on from the right place. */
    if (--occupied) return;
    left = { ...hand };
    if (saying === PLAYING) say("");
    returning = true;
    queueMicrotask(refocus);
  };
}

/* An act with a surface of its own covers rows, and taking the surface away
   makes the browser announce a resting pointer to whatever was under it. That
   is not an arrival: unanswered, it put an act back up half a second after
   Escape took it down, or started the one beneath. So the stage remembers
   where the hand was when it was given back, and the row at that spot waits
   for it to leave and return. */
const hand = { x: NaN, y: NaN };
let left: typeof hand | undefined;
const follow = (e: MouseEvent): void => {
  hand.x = e.clientX;
  hand.y = e.clientY;
};
/* A drag has no moves in it, and leaves the hand wherever it let go. */
for (const type of ["pointermove", "drop"] as const)
  addEventListener(type, follow, { capture: true, passive: true });

/* A page that scrolls under a resting mouse says the mouse has entered every
   row that goes by, and the one it stopped on used to start. The mouse is where
   it was, so nobody pointed at anything: the row waits for it to move. So does
   one that comes up before the mouse has been seen to move at all. A real
   arrival is followed by its move in the same breath, and loses nothing. (The
   call sheet's word is not the browser's, and it only speaks for a real move.) */
const rested = (e: MouseEvent): boolean =>
  e.isTrusted &&
  (Number.isNaN(hand.x) || (e.clientX === hand.x && e.clientY === hand.y));
const stayed = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  const at = left;
  left = undefined;
  return (
    !!at &&
    at.x >= r.left &&
    at.x <= r.right &&
    at.y >= r.top &&
    at.y <= r.bottom
  );
};

/* Focus goes back only if the act is what took it: it sits on the act's own
   surface, or it fell to <body> because its element was hidden or removed. A
   reader who has moved on is left where they are. */
function refocus(): void {
  returning = false;
  if (occupied) return;
  const at = document.activeElement;
  const lost = !at || at === document.body || seat?.contains(at);
  seat = undefined;
  if (!lost || !(back instanceof HTMLElement)) return;
  if (back === document.body) (at as HTMLElement | null)?.blur();
  else back.focus({ preventScroll: true });
}

/**
 * THE EASY OUT, SHARED (ticket 22's one law, implemented once). Every
 * takeover ends on Escape and on a click anywhere — pointerdown, capture
 * phase: the down IS the reader asking for the page back, and no element
 * gets to swallow the ask. Call it when the act takes the stage; it returns
 * the uninstall, which the act's own teardown owns. Natural exits — the
 * pointer leaving the region, scroll, a hidden tab — stay each act's
 * business.
 *
 * The entry gesture is swallowed by clock, not plumbing. A deliberate entry
 * fires on `click`, whose pointerdown is already history when the act
 * installs this — but acts install asynchronously (the glass imports its
 * package first) and event order is exactly the kind of fact that shifts
 * under a refactor, so exits also refuse any gesture stamped before this
 * breath: an act can never be killed by its own birth.
 *
 * `mine` is for an act that is a thing in the reader's hands (quilt's grass): a
 * press it claims is a grab, and only a press beside it asks for the page.
 *
 * The keyboard's version of clicking away is Tab, or pressing the handle a
 * second time (see `entry()`). Printing ends it too: paper is no place for
 * half an act.
 */
export function easyOut(
  end: () => void,
  mine?: (e: PointerEvent) => boolean,
): () => void {
  const t0 = performance.now();
  const down = (e: PointerEvent): void => {
    if (e.timeStamp > t0 && !mine?.(e)) {
      outAt = e.timeStamp;
      end();
    }
  };
  const key = (e: KeyboardEvent): void => {
    if ((e.key === "Escape" || e.key === "Tab") && e.timeStamp > t0) end();
  };
  const print = (): void => end();
  outs.push(end);
  addEventListener("pointerdown", down, true);
  addEventListener("keydown", key, true);
  addEventListener("beforeprint", print);
  return () => {
    const i = outs.lastIndexOf(end);
    if (i >= 0) outs.splice(i, 1);
    removeEventListener("pointerdown", down, true);
    removeEventListener("keydown", key, true);
    removeEventListener("beforeprint", print);
  };
}

export interface Claim {
  /** Settles if it is called off, by the reader or by the clock. */
  gone: Promise<void>;
  /** Call it off. */
  drop(): void;
  /** The act is here. The stage's release, or nothing if it is too late. */
  keep(): (() => void) | undefined;
}

/**
 * Hold the stage for an act that is still on its way. Everything that ends an
 * act ends the wait for one, at once and without asking the network, and `ms`
 * is how long is too long: an act that turns up later than that turns up for
 * somebody who has stopped asking.
 */
export function claim(ms: number, mine?: (e: PointerEvent) => boolean): Claim {
  const release = occupy();
  let open = true;
  let tell = (): void => {};
  const gone = new Promise<void>((done) => (tell = done));
  const keep = (): (() => void) | undefined => {
    if (!open) return;
    open = false;
    window.clearTimeout(clock);
    off();
    document.removeEventListener("visibilitychange", drop);
    return release;
  };
  const drop = (): void => {
    if (!keep()) return;
    release();
    tell();
  };
  const clock = window.setTimeout(drop, ms);
  const off = easyOut(drop, mine);
  document.addEventListener("visibilitychange", drop);
  return { gone, drop, keep };
}

/* Every way out that is currently installed, newest last. */
const outs: Array<() => void> = [];

/* An act that is only a sound has nothing on the page to leave, so it never
   installs a way out. Escape still has to stop it, and has to call off one
   that is still loading. */
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" && e.key !== "Tab") return;
  if (e.key === "Escape") stopAll();
  outAt = e.timeStamp;
  leave();
});

/**
 * Walk away from the act that was asked for and never took the stage. A mouse
 * says this by leaving the row, and every act already listens for that, so a
 * key, a press elsewhere, and the next act asked for all say it with the same
 * event: nothing may open over a reader who asked, waited, and went on.
 */
function leave(): void {
  const row = loose;
  loose = undefined;
  row?.dispatchEvent(new PointerEvent("pointerleave"));
}

/* ---- for everyone ---- */

/* AGENT DRAFT — jass rewrites. Two words nobody sees. DEMO follows "button"
   when a screen reader lands on a handle; PLAYING answers the press. */
const DEMO = "demo";
const PLAYING = "playing";

let voice: HTMLElement | undefined;
let speaking: number | undefined;
let saying = "";

/* The region has to be in the page before the words are, or they are not
   announced — so a handle taking focus puts it there. */
function ear(): HTMLElement {
  if (!voice) {
    voice = document.createElement("div");
    voice.className = "sr-only";
    voice.setAttribute("role", "status");
    document.body.append(voice);
  }
  return voice;
}

/**
 * Tell a screen reader something, politely: after whatever it is saying now,
 * and without moving focus. Nothing is shown. The words clear themselves, so
 * nobody finds them lying at the bottom of the page later. Words that are not
 * English say so in `lang`, or an English voice reads them out as English.
 */
export function say(words: string, lang = "en"): void {
  const el = ear();
  saying = words;
  el.textContent = "";
  el.lang = lang;
  window.clearTimeout(speaking);
  speaking = window.setTimeout(() => {
    el.textContent = words;
    speaking = window.setTimeout(() => (el.textContent = ""), 8000);
  }, 120);
}

/**
 * Dress an overlay, a clone or a canvas as scenery: not read out, not
 * focusable, stripped of any id the page already uses (an id of its own, like
 * a filter it draws with, it keeps), and left in its own colours when the
 * system forces a palette. Pass `touchable` for a surface the reader plays
 * with a pointer; `inert` would swallow the presses, so it is left off and
 * nothing focusable may live inside. Take the last one off the page before
 * dressing its replacement, or the new one's own ids look copied. Returns the
 * element.
 */
export function scenery<T extends HTMLElement | SVGElement>(
  el: T,
  touchable = false,
): T {
  el.setAttribute("aria-hidden", "true");
  el.toggleAttribute("inert", !touchable);
  el.style.setProperty("forced-color-adjust", "none");
  for (const named of [el, ...el.querySelectorAll("[id]")]) {
    const first = document.getElementById(named.id);
    if (first && first !== named) named.removeAttribute("id");
  }
  return el;
}

/**
 * Hand the keyboard to an act that is played with it. The surface takes focus
 * under `name`, and arrow keys and letters reach the page even through a
 * screen reader. Call it after `occupy()`, whose release gives focus back, on
 * a surface with no `scenery()` around it: `inert` on a parent wins silently.
 * The act handles only the keys it plays with, and leaves Escape and Tab.
 */
export function takeKeys(el: HTMLElement, name: string): void {
  seat = el;
  el.removeAttribute("aria-hidden");
  el.removeAttribute("inert");
  el.setAttribute("role", "application");
  el.setAttribute("aria-label", name);
  el.tabIndex = -1;
  el.style.outline = "none";
  el.focus({ preventScroll: true });
}

/* When each recent flash began, page-wide. 1100 rather than 1000 because a
   dropped frame can push two flashes closer together than they were asked. */
const flashes: number[] = [];

/**
 * Whether one more flash is safe right now. Ask before each one and skip it on
 * `false`; a yes is counted. The rule it keeps is in the header.
 */
export function mayFlash(): boolean {
  const now = performance.now();
  while (flashes.length && now - flashes[0] > 1100) flashes.shift();
  return flashes.length < 3 && flashes.push(now) > 0;
}

/**
 * Make an element a button in everything but its tag. The tag is the problem:
 * a <button> is one box and cannot wrap across two lines the way a description
 * does at 390px. Enter fires on the way down and Space on the way up, as the
 * real one does, and both arrive as a `click`, so there is one path to listen
 * on. Returns the undo.
 */
export function control(el: HTMLElement): () => void {
  let spaced = false;
  let pressed = -Infinity;
  /* A tab stop also takes focus from a mouse, which nobody with a mouse asked
     for: the space bar would then press this again, in the middle of a game
     or a scroll. So a pointer's focus is handed back, a tick later: let go
     inside the event and the browser drops the text selection this same press
     is starting. A click lets go of what a key had put here. A key's click has
     no detail. */
  const press = (e: PointerEvent): void => void (pressed = e.timeStamp);
  const focus = (e: FocusEvent): void => {
    ear();
    if (e.timeStamp - pressed < 1000) window.setTimeout(() => el.blur());
  };
  const click = (e: MouseEvent): void => {
    pressed = -Infinity;
    if (e.detail) el.blur();
  };
  const down = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === "Enter") el.click();
    else spaced = true;
  };
  const up = (e: KeyboardEvent): void => {
    if (e.key === " " && spaced) el.click();
    spaced = false;
  };
  const role = el.getAttribute("role");
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  el.addEventListener("keydown", down);
  el.addEventListener("keyup", up);
  el.addEventListener("pointerdown", press);
  el.addEventListener("focus", focus);
  el.addEventListener("click", click);
  return () => {
    if (role) el.setAttribute("role", role);
    else el.removeAttribute("role");
    el.removeAttribute("tabindex");
    el.removeEventListener("keydown", down);
    el.removeEventListener("keyup", up);
    el.removeEventListener("pointerdown", press);
    el.removeEventListener("focus", focus);
    el.removeEventListener("click", click);
  };
}

/**
 * For an act that keeps its own presses (`mine`) and has just let one of them
 * end it: that press is spent, here as everywhere.
 */
export function spend(): void {
  outAt = downAt;
}

function run(a: FriendAct): void {
  if (occupied) return;
  asked = undefined;
  if (reduced.matches) {
    a.still?.();
    return;
  }
  if (a.once) {
    if (seen(a.once) || playedThisPage.has(a)) return;
    playedThisPage.add(a);
    remember(a.once);
  }
  if (loose !== a.el) leave();
  loose = a.el;
  a.act();
}

/* ---- pointer: dwell ---- */

/** Returns the disarm, for a press that arrives inside the dwell window. */
function armDwell(a: FriendAct): () => void {
  let timer: number | undefined;
  const wait = (): void => {
    /* Hybrid devices can deliver a second enter (mouse resting + finger
       tap) with no leave between; without the clear the first timer is
       orphaned and the act fires twice. */
    disarm();
    const since = performance.now();
    timer = window.setTimeout(() => {
      if (outAt < since && !reading.matches && !saving()) run(a);
    }, DWELL_MS);
  };
  const disarm = (): void => {
    window.clearTimeout(timer);
    a.el.removeEventListener("pointermove", wait);
  };
  a.el.addEventListener("pointerenter", (ev) => {
    const e = ev as PointerEvent;
    const still = rested(e);
    if (!occupied) {
      follow(e);
      if (stayed(a.el)) return;
    }
    if (!still) return wait();
    disarm();
    a.el.addEventListener("pointermove", wait);
  });
  a.el.addEventListener("pointerleave", () => {
    left = undefined;
    disarm();
  });
  return disarm;
}

/* ---- pointer: near ---- */

/* A mouse has stopped when it has stayed within a few px for this long, or has
   been on the row for so long that a dwell is halfway there. */
const STILL_MS = 110;
const STILL_PX = 10;
const LONG_MS = 260;

/**
 * Get ready for an ask. Everything an act fetches, compiles or decodes ahead
 * of time waits for this: a mouse that has stopped on `el`. One on its way
 * down the page used to wake every row it crossed, and that was 3.7 MB and a
 * third of a second of nothing moving, for acts nobody had asked for. Never
 * for a finger, which passes over rows and means nothing by it, and never for
 * a reader who is saving data: theirs is fetched when they ask.
 */
export function near(el: Element, ready: (e: PointerEvent) => void): void {
  let timer: number | undefined;
  let x = 0;
  let y = 0;
  let by = 0;
  const watch = (ev: Event): void => {
    const e = ev as PointerEvent;
    if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) < STILL_PX) return;
    x = e.clientX;
    y = e.clientY;
    const left = Math.min(STILL_MS, by - performance.now());
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      stop();
      tune();
      ready(e);
    }, left);
  };
  const stop = (): void => {
    clearTimeout(timer);
    el.removeEventListener("pointermove", watch);
  };
  el.addEventListener("pointerenter", (ev) => {
    const e = ev as PointerEvent;
    stop();
    if (e.pointerType === "touch" || saving()) return;
    by = performance.now() + LONG_MS;
    x = NaN;
    el.addEventListener("pointermove", watch, { passive: true });
    watch(e);
  });
  el.addEventListener("pointerleave", stop);
}

/* ---- the murmur ---- */

/**
 * A dwell-borne act that carries sound plays MUTE before the bus's first
 * wake gesture — the browser's law, not a bug — and until now the reader
 * had no way to know a performance was running half of itself. So the one
 * time per visit it happens, the friend leans in beside the row's
 * description and admits it, in the hand, in the quiet accent, and takes
 * the aside back the moment any gesture wakes the bus. Text only: a note
 * about withheld sound that made sound would be a liar.
 */
const MURMUR = "(psst. im \u{1F910} til u click me)";

/* The in-memory half of "once": where sessionStorage throws, seen() is
   always false, and without this the aside would stack on every mute dwell. */
let murmured = false;

function murmur(row: Element): void {
  if (murmured || isAwake() || seen("murmured")) return;
  const desc = row.querySelector(":scope > a + span");
  if (!desc) return;
  murmured = true;
  remember("murmured");
  const el = document.createElement("span");
  /* Marked, so an act that photographs the page (music-to-my-ai clones
     <main>) can leave the aside out of the picture: it is the friend
     leaning in beside the row, not a line the page reads aloud. */
  el.setAttribute("data-murmur", "");
  /* Existing utilities only — the closer's aside already pays for these. */
  el.className = "ml-2 inline-block font-hand text-micro text-accent-quiet";
  el.textContent = MURMUR;
  desc.after(el);
  /* Reachable only through run(), so reduced motion never sees the fades. */
  el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 400,
    easing: "ease-out",
  });
  onWake(() => {
    const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 400,
      easing: "ease-out",
    });
    fade.onfinish = () => el.remove();
  });
}

/* ---- the public surface ---- */

/**
 * Register an ambient act: dwell, hover devices only. The entry point for
 * anything the friend does uninvited that is NOT a row — rows go through
 * `entry()`, which arms this and the tap handle both. On touch this arms
 * nothing at all: an uninvited act with no row has no honest trigger under
 * a thumb, and scroll position is not one.
 */
export function ambient(a: FriendAct): void {
  if (pointerish.matches) armDwell(a);
}

/** May this gesture start something? Not while the stage is taken, and not if
 * it is the same press that just gave the page back. For handles that are not
 * rows; rows get the same answer from `entry()`. */
export const free = (e: MouseEvent): boolean =>
  !occupied && !spent(e) && !(e.type === "pointerdown" && downAt === outAt);

/**
 * Register an act-bearing row — a `li[data-entry]` whose act now has both
 * entries. On hover devices the whole row dwells, exactly as `ambient()`.
 * On every device a click or tap on the DESCRIPTION span starts the act
 * immediately; the name's <a> is never touched, so a tap on the name
 * navigates, always. Registration marks the row `data-acts`, which is what
 * global.css keys the description's cursor and hover lift off — the markup
 * can't know, because an act may refuse its row at runtime (capability
 * gates) and a bare row must stay bare. The same mark is what makes the
 * description a control, so an act that dies and takes `data-acts` off its
 * row takes the tab stop and the button away with it.
 *
 * The click path ignores `once` on purpose — consent means it may repeat —
 * and it wakes the bus by being a gesture, which is why it never earns the
 * murmur: the murmur belongs to the dwell, the one entry that can arrive
 * before sound is allowed.
 */
export function entry(a: EntryAct): void {
  const dwelt: FriendAct = a.sound
    ? {
        ...a,
        act: () => {
          murmur(a.el);
          a.act();
        },
      }
    : a;
  const disarm = pointerish.matches ? armDwell(dwelt) : undefined;

  const handle = a.el.querySelector<HTMLElement>(":scope > a + span");
  /* Nothing behind the handle for this reader means no handle. */
  if (!handle || (reduced.matches && !a.still)) return;
  a.el.setAttribute("data-acts", "");

  const undo = control(handle);
  handle.setAttribute("aria-describedby", hint());
  let retired = false;
  new MutationObserver((_, watch) => {
    if (a.el.hasAttribute("data-acts")) return;
    watch.disconnect();
    retired = true;
    const strip = (): void => {
      undo();
      handle.removeAttribute("aria-describedby");
    };
    /* An act that failed under someone's finger does not also take the floor
       away: the tab stop goes once they have moved on. */
    if (document.activeElement === handle)
      handle.addEventListener("blur", strip, { once: true });
    else strip();
  }).observe(a.el, { attributeFilter: ["data-acts"] });

  /* A press inside the dwell window is the same intent said louder, not a
     second one: the pending whisper yields, or a slap would land twice. It
     yields on the way down, or it could still land under the finger. */
  handle.addEventListener("pointerdown", () => disarm?.());
  handle.addEventListener("click", (e) => {
    disarm?.();
    /* The click whose pointerdown just ended an act is the reader asking
       for the page back — the page is the answer, not the act again. This
       is also what makes the live act's own handle an exit like any other
       spot, instead of the one place on the page that restarts it. */
    if (retired || spent(e)) return;
    /* A pointer has already ended the act by now, on its way down; if one is
       live here, it was born under this very press. A key or a screen reader's
       click has no way down, so the press ends it here. */
    if (occupied) {
      if (!e.detail) outs.at(-1)?.();
      return;
    }
    asked = a;
    if (loose !== a.el) leave();
    loose = a.el;
    if (a.tell) say(a.tell);
    if (reduced.matches) a.still?.();
    else a.act();
  });
}

/** One hidden word, described once and pointed at by every handle. */
export function hint(): string {
  const id = "friend-demo";
  if (!document.getElementById(id)) {
    const el = document.createElement("span");
    el.id = id;
    el.hidden = true;
    el.textContent = DEMO;
    document.body.append(el);
  }
  return id;
}
