/**
 * THE PAGE, PHOTOGRAPHED. Ink that bends and drags the words under it needs
 * the words, and no browser hands a page over as pixels. This one is plain
 * enough to redraw: text in four faces and one signature, so every word is
 * set again on a canvas, in its own computed font and colour, on the baseline
 * the browser chose for it. Laid over the real thing the two agree to well
 * under a pixel, which is what lets the ink show a bent copy of a word
 * without the straight one seeming to jump.
 *
 * The document is only read. Nothing here writes to it.
 */
import type { InkColors, RGB } from "./ink";

const SKIP = "script,style,noscript,template,.sr-only,svg,[data-ink]";

/**
 * A CSS colour as three sRGB numbers. The tokens are `light-dark(oklch())`
 * and a custom property hands that back unresolved, so a throwaway element
 * resolves it and one canvas pixel does the arithmetic.
 */
function readColors(): InkColors {
  const probe = document.createElement("i");
  probe.setAttribute("data-ink", "");
  probe.style.display = "none";
  document.body.append(probe);
  const px = document.createElement("canvas");
  px.width = px.height = 1;
  const g = px.getContext("2d", { willReadFrequently: true })!;
  const read = (token: string): RGB => {
    probe.style.color = `var(--color-${token})`;
    g.fillStyle = getComputedStyle(probe).color;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0]! / 255, d[1]! / 255, d[2]! / 255];
  };
  const paper = read("background");
  const c: InkColors = {
    dark: paper[0] < 0.5,
    paper,
    mark: read("accent-mark"),
    accent: read("accent"),
    onAccent: read("on-accent"),
  };
  probe.remove();
  return c;
}

export interface Photograph {
  canvas: HTMLCanvasElement;
  colors: InkColors;
}

/** The signature's own outlines, where they sit in the document right now. */
export interface Signature {
  /** Document CSS pixels of the em box's left edge and its baseline. */
  x: number;
  y: number;
  /** CSS pixels per font unit. */
  k: number;
}

export function signature(sig: SVGSVGElement): Signature {
  const r = sig.getBoundingClientRect();
  const k = r.height / 1000;
  return { x: r.left + scrollX, y: r.top + scrollY + 756 * k, k };
}

/**
 * @param x,y,w,h the document rectangle to photograph, in CSS pixels
 * @param ratio device pixels per CSS pixel
 * @param words false takes the signature alone, which is all the arrival needs
 * @param read for a picture somebody will read back: drawn where that is free
 */
export function photograph(
  sig: SVGSVGElement,
  [x, y, w, h]: [number, number, number, number],
  ratio: number,
  { words = true, read = false } = {},
): Photograph {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const g = canvas.getContext("2d", { willReadFrequently: read })!;
  const colors = readColors();

  const s = signature(sig);
  const glyph = (id: string, dx: number): void => {
    const d = sig.querySelector(`#${id}`)?.getAttribute("d");
    if (!d) return;
    g.setTransform(
      ratio * s.k,
      0,
      0,
      ratio * s.k,
      (s.x - x + dx * s.k) * ratio,
      (s.y - y) * ratio,
    );
    g.fill(new Path2D(d));
  };
  g.fillStyle = getComputedStyle(sig).color;
  glyph("wm-js", 0);
  glyph("wm-jd", 0);
  glyph("wm-a", 0);
  glyph("wm-s", 904);
  glyph("wm-s", 1447);

  if (words) {
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let owner: Element | null = null;
    let ascent = 0;
    const set = (text: string, r: DOMRect): void => {
      g.fillText(text, r.left + scrollX - x, r.top + scrollY - y + ascent);
    };
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const node = n as Text;
      const el = node.parentElement;
      if (!el || !/\S/.test(node.data) || el.closest(SKIP)) continue;
      if (el !== owner) {
        owner = el;
        const cs = getComputedStyle(el);
        g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        g.fillStyle = cs.color;
        const m = g.measureText("x");
        ascent = m.fontBoundingBoxAscent;
      }
      const word = /\S+/g;
      for (let m = word.exec(node.data); m; m = word.exec(node.data)) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const rects = range.getClientRects();
        /* not on the page at all: a hidden word has no box */
        if (!rects.length) continue;
        if (rects.length === 1) {
          set(m[0], rects[0]!);
          continue;
        }
        /* a word that breaks at its hyphen is set letter by letter */
        for (let i = 0; i < m[0].length; i++) {
          range.setStart(node, m.index + i);
          range.setEnd(node, m.index + i + 1);
          set(m[0][i]!, range.getBoundingClientRect());
        }
      }
    }
  }
  return { canvas, colors };
}
