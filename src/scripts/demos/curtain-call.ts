/**
 * THE WAY IN TO THE LAST ACT. Whoever has met the whole cast in one visit gets
 * a curtain call: the next time an act they started comes to its own end, the
 * page takes a bow. `/#bow` calls it straight away.
 *
 * THE WHOLE CAST is as many acts as there are rows with one on this device,
 * less three: ten, today. Nothing on the page says there is a list or that
 * anybody is counting, so nobody should have to go and find the last one. The
 * acts that are not rows ("agents", "toys") count like the rest, and there is
 * nothing here a thumb can't do. Counted in memory: a reload is a new audience.
 * What is not on the bill is not counted, and does not go down as whichever row
 * the hand crossed on its way there: the pen, the window, the date in the
 * footer, a link that was thrown, a file that was dropped. Nor are the three
 * small sets on "monitoring the situation". They are a glimpse, and the act is
 * the room behind them.
 *
 * HOW IT KNOWS. The friend already keeps one stage and says when it is taken,
 * so this asks. It only asks after somebody has touched something that starts
 * an act, and stops when nothing came of it. An act has played if it held the
 * stage for two seconds, or came to its end sooner than that with nobody
 * touching anything. It ended by itself if the stage came free and the
 * reader had pressed nothing for a second and a half, was not in the middle of
 * a press or at the printer, had their mouse in the window, and had it still:
 * half of these acts end because the pointer walked off them, and that is
 * leaving. Anything they did is their answer, and the call waits for
 * another act. So it never lands on somebody who has just asked for the page
 * back, and never on somebody who asked for more contrast: they are not to be
 * shown what they did not press.
 */
import { claim, isOccupied } from "@/scripts/friend";

import { WORDS as GIVEN } from "./drop";
import { WORDS as ROOM } from "./situation";

const PLAYED_MS = 2000;
const QUIET_MS = 1500;
/** And the mouse this long. An act takes a moment to notice it was left. */
const STILL_MS = 600;
/** The page is itself for this long between the last act and the curtain. */
const BEAT_MS = 900;
const LOOK_MS = 120;
/** An act that has not taken the stage by now is not going to. */
const LATE_MS = 5000;
/** Nor is a curtain call. */
const LOAD_MS = 8000;

export function register(): void {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  if (!("WebGL2RenderingContext" in window) || calm.matches) return;
  const load = () => import("./curtain/act");
  const met = new Set<string>();
  /* Somebody reading through a magnifier has to ask. */
  const asks = matchMedia("(prefers-contrast: more), (forced-colors: active)");
  let who = "";
  /* Whose stage it is. The page says the hand is on something else as soon as
     an act is gone from over it. */
  let on = "";
  let pressed = false;
  let asked = 0;
  let since = 0;
  let touched = 0;
  let down = false;
  let moved = 0;
  let hand = [0, 0];
  let away = false;
  let stood = false;
  let timer: number | undefined;
  let mine = false;

  const cast = (): number =>
    document.querySelectorAll("li[data-entry][data-acts]").length;
  const near = (left: number): boolean => {
    const all = cast();
    return (
      all > 5 && met.size >= all - 3 - left && !asks.matches && !calm.matches
    );
  };

  const call = (): void => {
    if (mine || isOccupied() || document.hidden || calm.matches) return;
    mine = true;
    const over = (shown = false): void => {
      mine = false;
      if (shown) met.clear();
      if (location.hash === "#bow")
        history.replaceState(null, "", location.pathname + location.search);
    };
    /* It is on its way, and can be sent back, before there is anything to see. */
    const held = claim(LOAD_MS);
    void held.gone.then(() => over());
    const y = scrollY;
    load().then((m) => {
      if (Math.abs(scrollY - y) > 1) held.drop();
      const release = held.keep();
      if (!release) return;
      void m.perform(over);
      release();
    }, held.drop);
  };

  const billed = (): string =>
    who === GIVEN || (who === ROOM && !pressed) ? "" : who;
  /* Their last word was some time ago, and they are not in the middle of one. */
  const idle = (at: number): boolean => at > touched && !down && !away;

  const look = (): void => {
    const now = performance.now();
    if (mine) return;
    if (isOccupied()) {
      if (!since) {
        since = now;
        stood = false;
        on = billed();
      }
      if (on && now - since > PLAYED_MS) met.add(on);
      /* One to go: have it standing by before this act is over. */
      if (!stood && near(1)) {
        stood = true;
        load()
          .then((m) => m.ready())
          .catch(() => {});
      }
    } else if (since) {
      /* Short, and nobody cut it short. */
      if (on && touched < since) met.add(on);
      since = 0;
      asked = now;
      if (on && near(0) && idle(now - QUIET_MS) && now - moved > STILL_MS)
        window.setTimeout(() => idle(now) && call(), BEAT_MS);
    } else if (now - asked > LATE_MS) return;
    timer = window.setTimeout(look, LOOK_MS);
  };
  const start = (e: Event): void => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(
      "li[data-acts], h2, header p > span",
    );
    const name = el?.dataset.entry ?? el?.textContent ?? "";
    const press = e.type === "click";
    /* The room opens out of the small sets, and its time starts there. */
    if (press && name === ROOM && who === ROOM && !pressed) since = 0;
    else if (isOccupied()) return;
    who = name;
    pressed = press;
    if (!el) return;
    asked = performance.now();
    window.clearTimeout(timer);
    timer = window.setTimeout(look, LOOK_MS);
  };
  const touch = (): void => {
    touched = performance.now();
  };
  const quiet = { capture: true, passive: true };
  for (const type of ["pointerover", "click"])
    addEventListener(type, start, quiet);
  /* Something in the hand says nothing with a pointer, going or coming. */
  for (const type of ["dragstart", "dragenter"])
    addEventListener(type, () => isOccupied() || (who = ""), quiet);
  for (const type of ["pointerdown", "pointerup", "pointercancel"])
    addEventListener(type, () => (down = type === "pointerdown"), quiet);
  /* A print dialog stops the clocks, and shutting it is not a word to us. */
  for (const type of (
    "pointerdown pointerup pointercancel keydown wheel scroll resize " +
    "beforeprint afterprint"
  ).split(" "))
    addEventListener(type, touch, quiet);
  /* A tab that was put to sleep wakes with all its clocks run out. */
  document.addEventListener("visibilitychange", touch);
  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      away = false;
      /* A page that changes under a mouse says it moved. */
      if (e.screenX === hand[0] && e.screenY === hand[1]) return;
      hand = [e.screenX, e.screenY];
      moved = performance.now();
    },
    quiet,
  );
  /* Whoever is at the keyboard has left the mouse where it is on purpose. */
  addEventListener("keydown", () => (away = false), quiet);
  /* Walking off a row, or out of the window, is a way of leaving too. Some acts
     take their time to notice the second. */
  addEventListener(
    "pointerout",
    (e) => {
      if (!e.relatedTarget && e.pointerType === "mouse") away = true;
      const row = (e.target as Element | null)?.closest?.("li[data-acts]");
      if (!e.relatedTarget || (row && !row.contains(e.relatedTarget as Node)))
        touch();
    },
    quiet,
  );

  const bow = (): void => {
    if (location.hash !== "#bow") return;
    /* Opened in a tab nobody is looking at yet. */
    if (document.hidden)
      document.addEventListener("visibilitychange", bow, { once: true });
    else call();
  };
  addEventListener("hashchange", bow);
  bow();
}
