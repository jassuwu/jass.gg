/**
 * MONITORING THE SITUATION, the thin half. "im terminally on twitter, shipping
 * & monitoring the situation" is a picture everybody who gets it already has in
 * their head: one man, a dark room, forty screens. `situation/act.ts` is the
 * room. This finds the words and wires the doors.
 *
 * The words are wrapped at runtime for the reason "agents" is: with JavaScript
 * off the page is whole, and a span whose only job is a gag stays out of the
 * document. Nothing about them looks any different until they are asked. The
 * agents gag finds its own word by the text around it, so it registers first.
 *
 * Two doors, as everywhere. A rest whispers: three small sets stand up on the
 * words and turn to look. A press, a tap, or Enter opens the room.
 *
 * It also keeps count of how long each row is rested on, in memory and nowhere
 * else, because that is one of the few true things a camera on this page has to
 * report. Reduced motion or no WebGL2: the words stay words.
 */
import { ambient, claim, control, free, hint, near } from "@/scripts/friend";

export const WORDS = "monitoring the situation";
const LATE_MS = 4000;

export function register(): void {
  const p = document.querySelector("main header > p");
  if (!p || !("WebGL2RenderingContext" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let hit: Text | undefined;
  while (!hit && walk.nextNode()) {
    const t = walk.currentNode as Text;
    if (t.data.includes(WORDS)) hit = t;
  }
  if (!hit) return;
  const text = hit.splitText(hit.data.indexOf(WORDS));
  text.splitText(WORDS.length);
  const words = document.createElement("span");
  text.before(words);
  words.append(text);
  control(words);
  words.setAttribute("aria-describedby", hint());

  const rest = new Map<string, number>();
  for (const row of document.querySelectorAll<HTMLElement>("li[data-entry]")) {
    const name = row.dataset.entry ?? "";
    let since = 0;
    row.addEventListener("pointerenter", () => (since = performance.now()));
    row.addEventListener("pointerleave", () => {
      if (since)
        rest.set(name, (rest.get(name) ?? 0) + performance.now() - since);
      since = 0;
    });
  }

  /* A hand arriving is the first sign of intent, and the rest it has to wait
     out is longer than the fetch. A finger passing by means nothing by it. */
  const load = () => import("./situation/act");
  const warm = (): void => {
    void load().then(
      (m) => m.warm(),
      () => {},
    );
  };
  near(words, warm);
  for (const sign of ["pointerdown", "focus"])
    words.addEventListener(sign, warm);

  /* A selection somebody is holding is not a thing to throw a room over. */
  const holding = (): boolean => getSelection()?.isCollapsed === false;
  const mine = (e: PointerEvent): boolean => words.contains(e.target as Node);
  let here = { x: 0, y: 0 };
  let up = false;
  words.addEventListener("pointermove", (e) => {
    here = { x: e.clientX, y: e.clientY };
  });
  words.addEventListener("pointerleave", () => {
    if (up) void load().then((m) => m.hush());
    up = false;
  });
  ambient({
    el: words,
    act: () => {
      if (holding()) return;
      up = true;
      void load()
        .then((m) =>
          up ? m.peek(words, here, mine, () => (up = false)) : undefined,
        )
        .catch(() => {});
    },
  });

  words.addEventListener("click", (e) => {
    /* While the small sets are up the stage is theirs, and so is this press. */
    if ((!free(e) && !up) || holding()) return;
    up = false;
    const box = words.getClientRects()[0];
    const at = e.detail
      ? { x: e.clientX, y: e.clientY }
      : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const wait = claim(LATE_MS);
    /* A scroll ends the room, so it ends the wait for it. */
    const y = scrollY;
    const keep = (): ReturnType<typeof wait.keep> =>
      Math.abs(scrollY - y) > 1 ? undefined : wait.keep();
    load()
      .then((m) => m.open({ ...at, rest }, keep))
      .catch(() => {})
      .finally(wait.drop);
  });
}
