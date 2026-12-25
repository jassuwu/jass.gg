/**
 * THIS PAGE AS THE DESKTOP. Which of its blocks become windows, what they say,
 * and where they stand. The words are the page's own and so are the places: a
 * window comes up where its block was, and everything that isn't a window is
 * printed on the desktop underneath.
 */
import type { Pane } from "./sim/world";
import type { Place } from "./render/stage";

/** The most windows, and the least room to get a cursor and a chain between. */
const MOST = 7;
const GAP = 19;
/** How far past the ends of the column they stand. */
const SPREAD = 40;
/** Nothing comes up on top of a hand. */
const ELBOW = 46;
/** Tiny5's line. */
const LINE = 9;

export interface Blocks {
  panes: Pane[];
  pages: string[][];
}

interface Block {
  title: string;
  text: string;
  el: Element;
  wide: number;
}

const said = (el: Element | null | undefined): string =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The page, top to bottom, as things with a name and something to say. */
function blocks(): Block[] {
  const out: Block[] = [];
  /* The intro is the page's own window. His name at the top stays printed. */
  for (const el of document.querySelectorAll("main header > :is(h1, p)"))
    if (said(el).includes(" "))
      out.push({
        title: out.length ? "" : document.title.split(" | ")[0],
        text: said(el),
        el,
        wide: 184,
      });
  for (const el of document.querySelectorAll("main li[data-entry]"))
    out.push({
      title: said(el.querySelector(":scope > a")),
      text: said(el.querySelector(":scope > a + span")),
      el,
      wide: 148,
    });
  for (const el of document.querySelectorAll("main footer > :is(span, p)"))
    out.push({ title: "", text: said(el), el, wide: 148 });
  return out;
}

function wrap(text: string, room: number, width: (t: string) => number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > room) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

type Box = Pick<Pane, "x" | "y" | "w" | "h">;

const near = (
  a: Box,
  gap: number,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean =>
  Math.abs(a.x - x) < (a.w + w) / 2 + gap &&
  Math.abs(a.y - y) < (a.h + h) / 2 + gap;

/** `per` is canvas pixels to one of the page's, `hand` where the reader is. */
export function windows(
  place: Place,
  per: number,
  hand: { x: number; y: number },
  width: (t: string) => number,
  skip: Element,
): Blocks {
  const panes: Pane[] = [];
  const pages: string[][] = [];
  let side = 0;
  for (const b of blocks()) {
    if (panes.length === MOST) break;
    if (b.el === skip || !b.text) continue;
    const r = b.el.getBoundingClientRect();
    const left = (r.left * per - place.left) / place.fat;
    const right = (r.right * per - place.left) / place.fat;
    const middle = ((r.top + r.height / 2) * per - place.top) / place.fat;
    const lines = wrap(b.text, Math.min(b.wide, place.w * 0.62) - 10, width);
    const w = Math.max(width(b.title) + 30, ...lines.map((l) => width(l) + 11));
    const h = 15 + lines.length * LINE;
    /* All of it on the desktop, if that's no distance to move it. */
    const inside = (v: number, half: number, size: number): number =>
      Math.round(Math.min(size - half - 3, Math.max(half + 3, v)));
    const y = inside(middle, h / 2, place.h);
    if (Math.abs(y - middle) > 26 || w > place.w - 6) continue;
    /* They'd be one column down the middle otherwise, and nobody could pass. */
    const ends = [left - SPREAD + w / 2, right + SPREAD - w / 2].map((x) =>
      inside(x, w / 2, place.w),
    );
    if (side % 2) ends.reverse();
    const x = ends.find(
      (x) =>
        !near({ ...hand, w: 0, h: 0 }, ELBOW, x, y, w, h) &&
        !panes.some((p) => near(p, GAP, x, y, w, h)),
    );
    if (x === undefined) continue;
    panes.push({ title: b.title, x, y, w, h });
    pages.push(lines);
    side++;
  }
  return { panes, pages };
}

/** Somewhere to come in from: clear of the windows, and as far off as it gets. */
export function stands(
  place: Place,
  panes: Pane[],
  hand: { x: number; y: number },
): [[number, number], [number, number]] {
  const { w, h } = place;
  const m = Math.min(46, w * 0.16);
  const spots: [number, number][] = [
    [m, m],
    [w - m, m],
    [m, h - m],
    [w - m, h - m],
    [m, h / 2],
    [w - m, h / 2],
  ].filter(
    ([x, y]) =>
      !panes.some(
        (p) =>
          Math.abs(p.x - x) < p.w / 2 + 24 && Math.abs(p.y - y) < p.h / 2 + 24,
      ),
  ) as [number, number][];
  const off = (a: [number, number], x: number, y: number): number =>
    Math.hypot(a[0] - x, a[1] - y);
  spots.sort((a, b) => off(b, hand.x, hand.y) - off(a, hand.x, hand.y));
  const one = spots[0] ?? [m, m];
  const rest = spots.filter((s) => s !== one);
  rest.sort(
    (a, b) =>
      Math.min(off(b, hand.x, hand.y), off(b, ...one)) -
      Math.min(off(a, hand.x, hand.y), off(a, ...one)),
  );
  return [one, rest[0] ?? [w - m, h - m]];
}
