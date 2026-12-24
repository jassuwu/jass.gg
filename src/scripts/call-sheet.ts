/**
 * THE CALL SHEET. The page is done before any of this exists: every word, link
 * and route is in the HTML, and what this file loads is only the friend.
 *
 * So the friend waits in the wings. The whole cast (`cast.ts`, one thin
 * `register()` per act) is one lazy chunk, and it comes on when the first of
 * these happens:
 *
 *   the page has loaded and gone quiet     nothing left to compete with
 *   somebody moves, touches, tabs or taps  they are about to want it
 *
 * The first one is not only a head start. An act's description is a real
 * button once its act has registered, and someone reading with a screen reader
 * sends no pointer and no key for us to notice, so a cast that waited to be
 * asked would never exist for them. On a connection that has asked for less
 * (data saver, 2g) the first one is skipped and only a person will do.
 *
 * WHAT HAPPENS IN BETWEEN is the only subtle part. A pointer can already be
 * resting on a row, or a thumb can already have tapped one, before that row's
 * act has registered. Neither is lost: the pointer is re-announced from where
 * it now is, and the tap is pressed again. A tap is only owed for a moment,
 * though. An act that starts two seconds after the touch is a page doing
 * something by itself.
 *
 * Acts never see any of this. `register()` runs once, with the page already
 * there, exactly as if it had been called at the end of <body>.
 */
const OWED_MS = 1500;

type Net = { saveData?: boolean; effectiveType?: string };

/* Only a row whose act is not here yet owes anybody anything. The cast comes on
   one at a time, and a press that an act already heard, pressed again, would
   end it. */
const HANDLE = "li[data-entry]:not([data-acts]) > a + span";
const SIGNS = [
  "pointermove",
  "pointerdown",
  "keydown",
  "focusin",
  /* A drag sends no pointer events at all. */
  "dragenter",
] as const;
/* What takes a tap back, before its act is here as much as after. */
const OUTS = ["pointerdown", "keydown", "scroll", "visibilitychange"] as const;

let called = false;
let mouse: PointerEvent | undefined;
let tap: { handle: HTMLElement; at: number } | undefined;

const track = (e: PointerEvent): void => {
  mouse = e.pointerType === "touch" ? undefined : e;
};
const owe = (e: Event): void => {
  const handle = (e.target as Element).closest<HTMLElement>(HANDLE);
  tap = handle ? { handle, at: e.timeStamp } : undefined;
};
const forget = (e: Event): void => {
  if (!(e instanceof KeyboardEvent) || /^(Escape|Tab)$/.test(e.key))
    tap = undefined;
};

/** Say again what the page was told before anyone was listening. */
function settle(): void {
  removeEventListener("pointermove", track, true);
  removeEventListener("click", owe, true);
  for (const out of OUTS) removeEventListener(out, forget, true);
  if (tap) {
    if (performance.now() - tap.at < OWED_MS) tap.handle.click();
    return;
  }
  if (!mouse) return;
  const { clientX, clientY, pointerType } = mouse;
  /* From the section (or the intro) down to whatever is under the pointer:
     everything the cast listens on, and nothing that was listening already. */
  let el = document.elementFromPoint(clientX, clientY);
  const top = el?.closest("section, header p");
  const path: Element[] = [];
  for (; top && el; el = el.parentElement) {
    path.unshift(el);
    if (el === top) break;
  }
  for (const node of path)
    node.dispatchEvent(
      new PointerEvent("pointerenter", { clientX, clientY, pointerType }),
    );
}

function call(): void {
  if (called) return;
  called = true;
  for (const sign of SIGNS) removeEventListener(sign, call, true);
  import("@/scripts/cast")
    .then((m) => m.enter())
    .then(settle)
    .catch(() => {
      /* No cast tonight. The page is still the page. */
    });
}

addEventListener("pointermove", track, { capture: true, passive: true });
addEventListener("click", owe, true);
for (const out of OUTS)
  addEventListener(out, forget, { capture: true, passive: true });
for (const sign of SIGNS)
  addEventListener(sign, call, { capture: true, passive: true });
/* A file let go of before anybody is here to catch it would replace the page
   with itself. */
for (const type of ["dragover", "drop"] as const)
  addEventListener(type, (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });

const { saveData, effectiveType = "4g" } =
  (navigator as { connection?: Net }).connection ?? {};
if (!saveData && !effectiveType.endsWith("2g")) {
  const quiet = (): void => {
    /* Safari only has the timer. */
    if ("requestIdleCallback" in window)
      requestIdleCallback(call, { timeout: 3000 });
    else setTimeout(call, 200);
  };
  if (document.readyState === "complete") quiet();
  else addEventListener("load", quiet, { once: true });
}
