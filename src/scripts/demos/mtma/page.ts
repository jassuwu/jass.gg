/**
 * THE PAGE, ABOUT TO BE WRITTEN. A copy of `<main>`, every word in the place it
 * has on the real one, and none of them there yet. The real page is only ever
 * read.
 */
import type { Block, Piece } from "./score";

export interface Copy {
  el: HTMLElement;
  /** What the reader can see of the page, in reading order. */
  blocks: Block[];
  /** The same words, as things to switch on. */
  marks: HTMLElement[][];
  /** Where the words' column is, in client pixels. */
  column: { x: number; width: number };
}

/** Not copy: a picture, labels for screen readers, code, the friend's aside. */
const NOT_SAID = ".sr-only, script, style, noscript, template, [data-murmur]";
/** What belongs to the real page alone. */
const ITS_OWN = [
  "id",
  "tabindex",
  "role",
  "aria-describedby",
  "data-entry",
  "data-acts",
];

const kindOf = (el: Element): Pick<Block, "place" | "level"> =>
  el.localName === "h1"
    ? { place: "heading", level: 1 }
    : el.localName === "h2"
      ? { place: "heading", level: 2 }
      : el.matches("section li")
        ? { place: "list", level: 1 }
        : { place: "prose", level: 0 };

/** Every word of `el` in a span of its own. The space between stays outside. */
function split(el: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const t of texts) {
    if (!t.data.trim()) continue;
    const bits = t.data.split(/(\s+)/).map((bit) => {
      if (!bit.trim()) return document.createTextNode(bit);
      const w = document.createElement("span");
      w.textContent = bit;
      out.push(w);
      return w;
    });
    t.replaceWith(...bits);
  }
  return out;
}

/** Puts the copy in `sheet`, which has to cover the window, and reads it. */
export function copyPage(main: HTMLElement, sheet: HTMLElement): Copy {
  const box = main.getBoundingClientRect();
  const el = main.cloneNode(true) as HTMLElement;
  for (const x of el.querySelectorAll(NOT_SAID)) x.remove();
  for (const x of el.querySelectorAll<HTMLElement>("[data-window]"))
    x.style.visibility = "hidden";
  for (const x of el.querySelectorAll("li, li > *"))
    for (const a of ITS_OWN) x.removeAttribute(a);
  for (const x of el.querySelectorAll(".sig"))
    x.classList.remove("signing", "go");
  el.style.cssText = `position:absolute;margin:0;left:${box.left}px;top:${box.top}px;width:${box.width}px;max-width:none;color:var(--color-foreground)`;
  sheet.append(el);

  const blocks: Block[] = [];
  const marks: HTMLElement[][] = [];
  const row = new Map<Element, number>();
  const seen = (m: Element): boolean => {
    const r = m.getBoundingClientRect();
    return r.bottom > 6 && r.top < innerHeight - 6;
  };
  const parts = [
    ...el.querySelectorAll(
      "h1, h2, header > p, header > ul, section li, footer > *:not([data-window])",
    ),
  ];
  /* Cut into words first and measured after, so the page is laid out once. */
  const cuts = parts.map((part) => ({
    part,
    all:
      part.localName === "h1"
        ? [...part.querySelectorAll<HTMLElement>("svg")]
        : split(part),
  }));
  for (const { part, all } of cuts) {
    let ordinal = 0;
    if (part.matches("section li")) {
      ordinal = (row.get(part.parentElement!) ?? 0) + 1;
      row.set(part.parentElement!, ordinal);
    }
    /* What's off the screen has been said already, or never will be. */
    const mine = all.filter(seen);
    if (!mine.length) continue;
    for (const m of mine) m.style.opacity = "0";
    blocks.push({
      ...kindOf(part),
      ordinal,
      words: mine.map((m) => m.textContent?.trim() || "jass"),
    });
    marks.push(mine);
  }
  const style = getComputedStyle(el);
  const left = parseFloat(style.paddingLeft);
  return {
    el,
    blocks,
    marks,
    column: {
      x: box.left + left,
      width: box.width - left - parseFloat(style.paddingRight),
    },
  };
}

/** Switch a piece on. They land marked, and that fades off them. */
export function land(copy: Copy, piece: Piece, day: boolean): HTMLElement[] {
  const now = copy.marks[piece.block]!.slice(piece.from, piece.to);
  const fresh = day
    ? {
        backgroundColor: "var(--color-accent-mark)",
        boxShadow: "0 0 0 0.125em var(--color-accent-mark)",
      }
    : { color: "#f4ffdc", textShadow: "0 0 0.7em rgb(212 253 128 / 0.9)" };
  for (const m of now) {
    m.style.opacity = "";
    m.animate([fresh, {}], { duration: 900, easing: "ease-out" });
  }
  return now;
}
