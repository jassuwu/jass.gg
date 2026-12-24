/**
 * THE LOOSE THINGS, part four: taking words off the page without touching it.
 *
 * Not one text node is split or wrapped. A loose word is a clone in a fixed,
 * aria-hidden layer, and the original stays where it was, painted transparent
 * through the CSS Custom Highlight API. So nothing can reflow, a screen reader
 * still meets "404" and whole sentences, find-in-page works, and undoing it is
 * deleting one highlight. Links are the exception on purpose: the anchor
 * itself is what floats.
 */
import { wetInk } from "./stage";

export type Kind = "monitor" | "digit" | "link" | "word" | "peg";

/** Where a piece sits on the page and how to draw it. Document coordinates. */
export interface Spot {
  /** Centre of the ink. */
  x: number;
  y: number;
  /** Half size of the ink box. */
  hw: number;
  hh: number;
  /** Where the text is drawn from, relative to the centre: left, baseline. */
  tx: number;
  ty: number;
  font: string;
  color: string;
  ls: string;
}

const NAME = "flood-loose";
const BIG = /(^|\s)\d+(\s|$)/;

export interface Found {
  kind: Kind;
  text: string;
  node: Text;
  from: number;
  to: number;
  /** The anchor, for a link. */
  el: HTMLAnchorElement | null;
}

/** Every word, digit and link under `root`, in reading order. */
export function findPieces(root: Element, emoji: string): Found[] {
  const out: Found[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const node = n as Text;
    const p = node.parentElement;
    if (!p || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName)) continue;
    const el = p.closest("a");
    const digits = !el && BIG.test(node.data) && /^\s*\d+\s*$/.test(node.data);
    for (const m of node.data.matchAll(digits ? /\d/g : /\S+/g))
      out.push({
        kind: el
          ? "link"
          : digits
            ? "digit"
            : m[0].includes(emoji)
              ? "peg"
              : "word",
        text: m[0],
        node,
        from: m.index,
        to: m.index + m[0].length,
        el,
      });
  }
  return out;
}

const range = (f: Found): Range => {
  const r = document.createRange();
  r.setStart(f.node, f.from);
  r.setEnd(f.node, f.to);
  return r;
};

/** null when the piece isn't laid out on one line. */
export function measureSpot(
  f: Found,
  ctx: CanvasRenderingContext2D,
): Spot | null {
  const r = range(f);
  if (r.getClientRects().length !== 1) return null;
  const b = r.getBoundingClientRect();
  const el = f.node.parentElement;
  if (!el || b.width === 0) return null;
  const cs = getComputedStyle(el);
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.font = font;
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(f.text);
  /* the DOM's own baseline: the range's box is the font's ascent + descent */
  const base = b.top + Math.round(m.fontBoundingBoxAscent);
  const left = b.left - m.actualBoundingBoxLeft;
  const right = f.kind === "peg" ? b.right : b.left + m.actualBoundingBoxRight;
  let up = m.actualBoundingBoxAscent;
  let down = m.actualBoundingBoxDescent;
  if (f.kind !== "digit") {
    /* one height for every word of a line, so a line is a flat shelf and a
     * pile of words has even gaps; descenders may dip into the row below */
    up = ctx.measureText("l").actualBoundingBoxAscent + 1;
    down = Math.min(2.5, up * 0.2);
  }
  if (f.kind === "link") {
    /* a thumb's worth of clear space above and below */
    up += 3;
    down += 3;
  }
  return {
    x: (left + right) / 2 + scrollX,
    y: base + (down - up) / 2 + scrollY,
    hw: (right - left) / 2 + (f.kind === "digit" ? 0.5 : 2),
    hh: (up + down) / 2,
    tx: b.left - (left + right) / 2,
    ty: (up - down) / 2,
    font,
    color: wetInk(cs.color),
    ls: cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing,
  };
}

/** Corners around the centre, clockwise. */
export function shapeOf(kind: Kind, text: string, s: Spot): number[] {
  const { hw, hh } = s;
  if (kind === "digit") {
    /* hulls of the figures as drawn: the 4's open shoulder lets it lean and
     * tumble, the 0 rolls */
    if (text === "4")
      return [
        0.1, -1, 0.72, -1, 1, 0.3, 1, 0.62, 0.72, 1, 0.3, 1, -1, 0.62, -1, 0.34,
      ].map((v, i) => v * (i % 2 ? hh : hw));
    const out: number[] = [];
    for (let i = 0; i < 12; i++) {
      const t = ((i + 0.5) / 12) * 2 * Math.PI - Math.PI / 2;
      out.push(Math.cos(t) * hw * 1.12, Math.sin(t) * hh * 0.97);
    }
    return out;
  }
  if (kind === "word" || kind === "link") {
    /* nicked corners: neighbours slide off each other instead of catching */
    const c = Math.min(3, hh * 0.35);
    return [
      -hw + c,
      -hh,
      hw - c,
      -hh,
      hw,
      -hh + c,
      hw,
      hh - c,
      hw - c,
      hh,
      -hw + c,
      hh,
      -hw,
      hh - c,
      -hw,
      -hh + c,
    ];
  }
  return [-hw, -hh, hw, -hh, hw, hh, -hw, hh];
}

export interface Loose {
  /** False where the browser has no highlights: only links and the monitor
   * can come off the page there. */
  readonly able: boolean;
  /** A floating copy of the piece, laid exactly over it. */
  clone(f: Found, s: Spot): HTMLElement;
  /** Lines the copy up again after a re-layout. */
  align(el: HTMLElement, f: Found): void;
  hide(f: Found): Range;
  show(r: Range): void;
  destroy(): void;
}

export function createLoose(): Loose {
  const able = typeof Highlight === "function" && "highlights" in CSS;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.flood = "";
  /* no position of its own: each copy picks its side of the water's canvas */
  layer.style.cssText =
    "pointer-events:none;-webkit-user-select:none;user-select:none";
  document.body.appendChild(layer);
  const sheet = document.createElement("style");
  /* on paper the page is a page again */
  sheet.textContent = `@media screen{::highlight(${NAME}){color:transparent}}@media print{[data-flood]{display:none}}`;
  document.head.appendChild(sheet);
  const gone = able ? new Highlight() : null;
  if (gone) CSS.highlights.set(NAME, gone);

  const align = (el: HTMLElement, f: Found): void => {
    const keep = el.style.transform;
    el.style.transform = "none";
    const want = range(f).getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(el);
    const is = r.getBoundingClientRect();
    el.style.left = `${parseFloat(el.style.left) + want.left - is.left}px`;
    el.style.top = `${parseFloat(el.style.top) + want.top - is.top}px`;
    el.style.transform = keep;
  };

  return {
    able,
    clone(f, s) {
      const el = document.createElement("span");
      el.className = f.node.parentElement?.className ?? "";
      el.textContent = f.text;
      const reach = f.kind === "digit" ? 6 : 3;
      el.style.cssText = `position:fixed;z-index:1;left:0px;top:0px;margin:0;padding:${reach}px;white-space:pre;width:max-content;pointer-events:auto;touch-action:none;cursor:grab`;
      layer.appendChild(el);
      align(el, f);
      const b = el.getBoundingClientRect();
      el.style.transformOrigin = `${s.x - scrollX - b.left}px ${s.y - scrollY - b.top}px`;
      return el;
    },
    align,
    hide(f) {
      const r = range(f);
      gone?.add(r);
      return r;
    },
    show(r) {
      gone?.delete(r);
    },
    destroy() {
      if (able) CSS.highlights.delete(NAME);
      layer.remove();
      sheet.remove();
    },
  };
}
