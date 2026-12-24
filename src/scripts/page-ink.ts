/**
 * THE PAGE, READ AS INK. andrew-dictate takes the page's own words off the
 * paper and bends them through glass on a canvas. It needs two facts, exactly:
 * where every word sits, and what it looks like there.
 *
 * Read-only. It walks the real document and measures it; nothing is cloned,
 * wrapped or changed, so there is nothing to put back. Positions are page
 * coordinates, so a scroll in the middle of an act moves nothing.
 */

export interface Word {
  text: string;
  /** The box, in page pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where the letters stand. Words on one line share it. */
  base: number;
  font: string;
  color: string;
  node: Text;
  /** Offset just past the word in `node`, for matching it to a chunk. */
  to: number;
  line: number;
}

export interface Line {
  /** The baseline and the two ends, in page pixels. */
  base: number;
  x0: number;
  x1: number;
  words: Word[];
}

/** Not copy: drawings, labels for screen readers, code, the friend's aside. */
const NOT_INK =
  "svg, .sr-only, script, style, noscript, template, [data-murmur]";

/** Every text node a reader would call text, in reading order. */
export function inkNodes(root: Element): Text[] {
  const out: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n as Text;
    if (/\S/.test(t.data) && !t.parentElement?.closest(NOT_INK)) out.push(t);
  }
  return out;
}

/** How far below the top of its box each face stands, asked of layout. It
 * rounds, a canvas does not, and the half pixel between them is a twitch when
 * the print is taken away. (page-capture.ts found this out the hard way.) */
function ascents(fonts: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  const rule = document.createElement("div");
  rule.style.cssText =
    "position:absolute;visibility:hidden;white-space:nowrap;line-height:normal";
  const x = document.createTextNode("x");
  const foot = document.createElement("span");
  foot.style.cssText = "display:inline-block;width:0;height:0";
  rule.append(x, foot);
  document.body.append(rule);
  const range = document.createRange();
  range.selectNode(x);
  for (const font of fonts) {
    rule.style.font = font;
    const top = range.getBoundingClientRect().top;
    out.set(font, foot.getBoundingClientRect().bottom - top);
  }
  rule.remove();
  return out;
}

const fontOf = (cs: CSSStyleDeclaration): string =>
  `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

export function readInk(nodes: Text[]): { words: Word[]; lines: Line[] } {
  const range = document.createRange();
  const words: Word[] = [];
  const sx = scrollX;
  const sy = scrollY;
  const styles = nodes.map((n) => getComputedStyle(n.parentElement!));
  const ups = ascents(new Set(styles.map(fontOf)));

  for (const [i, node] of nodes.entries()) {
    const cs = styles[i]!;
    const font = fontOf(cs);
    const up = ups.get(font)!;
    const add = (from: number, to: number): void => {
      range.setStart(node, from);
      range.setEnd(node, to);
      const rects = range.getClientRects();
      const r = rects[0];
      if (!r || !r.width) return;
      /* A word that wrapped at its own hyphen is two words to us. */
      if (rects.length > 1 && to - from > 1) {
        for (let i = from + 1; i < to; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          if (range.getBoundingClientRect().top > r.top + r.height / 2) {
            add(from, i);
            add(i, to);
            return;
          }
        }
      }
      words.push({
        text: node.data.slice(from, to),
        x: r.left + sx,
        y: r.top + sy,
        w: r.width,
        h: r.height,
        base: r.top + sy + up,
        font,
        color: cs.color,
        node,
        to,
        line: 0,
      });
    };
    for (const m of node.data.matchAll(/\S+/g))
      add(m.index, m.index + m[0].length);
  }

  /* A line is whatever stands on one baseline: a name and its description,
     six social links, eighteen-pixel prose and its eleven-pixel aside. */
  const lines: Line[] = [];
  for (const w of [...words].sort((a, b) => a.base - b.base || a.x - b.x)) {
    let l = lines.at(-1);
    if (!l || w.base - l.base > 5) {
      l = { base: w.base, x0: w.x, x1: w.x, words: [] };
      lines.push(l);
    }
    l.words.push(w);
    l.x0 = Math.min(l.x0, w.x);
    l.x1 = Math.max(l.x1, w.x + w.w);
    w.line = lines.length - 1;
  }
  for (const l of lines) l.words.sort((a, b) => a.x - b.x);
  return { words, lines };
}

/** The one picture on the page: the window in the footer, and the light it
 * throws across the words beside it. */
export const SKY = "[data-window] canvas";

/**
 * Print the words onto a canvas whose origin is (`x`, `y`) in page pixels,
 * in their own fonts and colours. Same rasteriser, same positions, so the
 * print can lie over the page and be taken away unseen. Give it `sky`, how
 * far down the footer has been pushed, and the window is in the print too.
 */
export function printInk(
  words: Word[],
  box: { x: number; y: number; w: number; h: number },
  scale: number,
  sky?: number,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.ceil(box.w * scale);
  c.height = Math.ceil(box.h * scale);
  const pen = c.getContext("2d")!;
  pen.scale(scale, scale);
  pen.textBaseline = "alphabetic";
  pen.fontKerning = "normal";
  /* The sub-pixel spacing the page itself is set with. */
  pen.textRendering = "geometricPrecision";
  for (const w of words) {
    pen.font = w.font;
    pen.fillStyle = w.color;
    pen.fillText(w.text, w.x - box.x, w.base - box.y);
  }
  const pane =
    sky === undefined ? null : document.querySelector<HTMLCanvasElement>(SKY);
  if (pane?.width) {
    const r = pane.getBoundingClientRect();
    /* It lies over the words, and on white it is a stain. */
    if (getComputedStyle(pane).mixBlendMode === "multiply")
      pen.globalCompositeOperation = "multiply";
    pen.drawImage(
      pane,
      r.x + scrollX - box.x,
      r.y + scrollY + sky! - box.y,
      r.width,
      r.height,
    );
  }
  return c;
}

/** Any CSS colour as the 0..1 sRGB the screen will show. */
export function rgb(css: string): [number, number, number] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const pen = c.getContext("2d", { willReadFrequently: true })!;
  pen.fillStyle = css;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}
