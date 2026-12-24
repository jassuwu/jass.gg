/**
 * A PHOTOGRAPH OF THE PAGE, for acts that need to do something to it that a
 * document cannot survive: cut it, slap it, ring it like a bar.
 *
 * Ticket 22 records what cloning <main> costs: scripts live inside it, ids
 * double, inline text that wraps has no single box, and six clones is six
 * layouts. SVG foreignObject has its own bill, because every web font has to
 * be inlined first and Safari paints the first frame without them anyway.
 *
 * This page is words and one signature, so the photo is set the way the page
 * was: ask the browser where each word already landed, then draw that word
 * there, in the same face, with the same colour. It is synchronous, it needs
 * no network, it cannot taint the canvas, and it never writes to the document
 * it is looking at. Coordinates are viewport css pixels throughout, so a
 * scrolled page is photographed as the reader left it.
 *
 * What it knows how to draw: text nodes, the reader's selection, inline svg
 * made of filled paths (the wordmark), and pictures that live in <main>, which
 * today is the window at the end of the page. Whatever hangs off <body> is some
 * act's own overlay, and stays out. A WebGL canvas can only be copied if it
 * keeps its last frame (`preserveDrawingBuffer`).
 */

/** One word, where the browser put it. */
export interface Word {
  text: string;
  /** Left edge and baseline, viewport css px. */
  x: number;
  y: number;
  /** The word's line box: what a finger would call its bounds. */
  top: number;
  w: number;
  h: number;
  /** A canvas font shorthand, and the computed css colour. */
  font: string;
  color: string;
  spacing: string;
  /** The element whose text this is. */
  el: Element;
}

/** Filled outlines, already in viewport css px through `matrix`. */
export interface Mark {
  path: Path2D;
  matrix: DOMMatrix;
  color: string;
  el: Element;
}

/** An image or a canvas that is part of the page, viewport css px. */
export interface Picture {
  src: HTMLImageElement | HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  /** How it sits on the paper: the page's own mix-blend-mode. */
  blend: GlobalCompositeOperation;
  alpha: number;
}

export interface Plate {
  words: Word[];
  marks: Mark[];
  pictures: Picture[];
  /** Where the reader's selection sits, so it survives being photographed. */
  selected: DOMRect[];
  /** The page colour, resolved for the current theme. */
  background: string;
  w: number;
  h: number;
}

/** Text that is source code, or that only a screen reader hears. */
const unseen = (el: Element): boolean =>
  el.closest("script,style,noscript,svg,.sr-only") !== null;

/**
 * Where everything is. Reads layout, writes nothing. `pad` keeps words this
 * many px outside the viewport, for acts whose page moves under the frame.
 */
export function read(root: ParentNode = document.body, pad = 0): Plate {
  const W = document.documentElement.clientWidth;
  const H = innerHeight;
  const words: Word[] = [];
  const probe = document.createElement("canvas").getContext("2d")!;
  const ascents = new Map<string, number>();
  const range = document.createRange();

  const push = (node: Text, from: number, to: number, s: Style): void => {
    range.setStart(node, from);
    range.setEnd(node, to);
    const boxes = range.getClientRects();
    if (boxes.length === 0) return;
    /* A word the browser broke across lines is two words here. */
    if (boxes.length > 1 && to - from > 1) {
      for (let i = from; i < to; i++) push(node, i, i + 1, s);
      return;
    }
    const b = boxes[0];
    if (b.width === 0 || b.bottom < -pad || b.top > H + pad) return;
    let up = ascents.get(s.font);
    if (up === undefined) {
      /* The browser snaps a face's ascent to the device grid before it sets
         the line, so the photo has to as well: half a pixel off is a page
         that twitches when the act takes over. Canvas rounds its own answer
         to whole css px, so ask at 1000px, where that rounding is nothing. */
      const px = parseFloat(s.size);
      probe.font = s.font.replace(s.size, "1000px");
      up =
        Math.round(
          (probe.measureText("x").fontBoundingBoxAscent / 1000) *
            px *
            devicePixelRatio,
        ) / devicePixelRatio;
      ascents.set(s.font, up);
    }
    words.push({
      text: node.data.slice(from, to),
      x: b.left,
      y: b.top + up,
      top: b.top,
      w: b.width,
      h: b.height,
      font: s.font,
      color: s.color,
      spacing: s.spacing,
      el: s.el,
    });
  };

  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let el: Element | null = null;
  let style: Style | null = null;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const node = n as Text;
    const parent = node.parentElement;
    if (!parent || !node.data.trim()) continue;
    if (parent !== el) {
      el = parent;
      style = unseen(parent) ? null : styleOf(parent);
    }
    if (!style) continue;
    for (const m of node.data.matchAll(/\S+/g))
      push(node, m.index, m.index + m[0].length, style);
  }

  const marks: Mark[] = [];
  for (const svg of root.querySelectorAll("svg")) {
    if (svg.getBoundingClientRect().height === 0) continue;
    const color = getComputedStyle(svg).color;
    for (const shape of svg.querySelectorAll<SVGGraphicsElement>("use,path")) {
      if (shape.closest("defs,mask,clipPath,symbol")) continue;
      const src =
        shape instanceof SVGUseElement
          ? document.querySelector(shape.getAttribute("href") ?? "_")
          : shape;
      const d = src?.getAttribute("d");
      const m = shape.getScreenCTM();
      if (!d || !m) continue;
      marks.push({
        path: new Path2D(d),
        matrix: new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]),
        color,
        el: svg,
      });
    }
  }

  const pictures: Picture[] = [];
  for (const src of document.querySelectorAll<Picture["src"]>(
    "main img,main canvas",
  )) {
    const b = src.getBoundingClientRect();
    if (!b.width || !b.height || b.bottom < -pad || b.top > H + pad) continue;
    const c = getComputedStyle(src);
    if (c.visibility === "hidden") continue;
    const mix = c.mixBlendMode;
    pictures.push({
      src,
      x: b.left,
      y: b.top,
      w: b.width,
      h: b.height,
      blend: (mix === "normal"
        ? "source-over"
        : mix) as GlobalCompositeOperation,
      alpha: Number(c.opacity),
    });
  }

  const sel = getSelection();
  const selected =
    sel && !sel.isCollapsed && sel.rangeCount
      ? [...sel.getRangeAt(0).getClientRects()]
      : [];

  return {
    words,
    marks,
    pictures,
    selected,
    background: getComputedStyle(document.body).backgroundColor,
    w: W,
    h: H,
  };
}

/**
 * Whether two plates would develop into the same photograph, so an act can
 * skip printing the second. A picture that moves by itself doesn't count.
 */
export function alike(a: Plate, b: Plate): boolean {
  const key = (p: Plate): string =>
    [
      p.background,
      ...p.words.map((w) => [w.text, w.x, w.y, w.color, w.font].join()),
      ...p.marks.map((m) => [m.matrix, m.color].join()),
      ...p.selected.map((r) => [r.x, r.y, r.width, r.height].join()),
      ...p.pictures.map((q) => [q.x, q.y, q.w, q.h].join()),
    ].join("|");
  return key(a) === key(b);
}

interface Style {
  font: string;
  size: string;
  color: string;
  spacing: string;
  el: Element;
}

function styleOf(el: Element): Style | null {
  const c = getComputedStyle(el);
  if (c.visibility === "hidden") return null;
  return {
    font: `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`,
    size: c.fontSize,
    color: c.color,
    spacing: c.letterSpacing === "normal" ? "0px" : c.letterSpacing,
    el,
  };
}

/**
 * Draw words and marks into a context whose units are viewport css px, over
 * the pictures if there are any. One flat `color` is for ink, so not those.
 */
export function ink(
  g: CanvasRenderingContext2D,
  p: Pick<Plate, "words" | "marks"> & Partial<Pick<Plate, "pictures">>,
  color?: string,
): void {
  for (const q of color ? [] : (p.pictures ?? [])) {
    g.save();
    g.globalAlpha = q.alpha;
    g.globalCompositeOperation = q.blend;
    try {
      g.drawImage(q.src, q.x, q.y, q.w, q.h);
    } catch {
      /* A picture still loading, or lost, is a gap and not a crash. */
    }
    g.restore();
  }
  g.textBaseline = "alphabetic";
  g.fontKerning = "normal";
  /* Subpixel positions: without it every word snaps to a whole pixel and the
     swap from document to photo shivers. */
  g.textRendering = "geometricPrecision";
  for (const w of p.words) {
    g.font = w.font;
    g.letterSpacing = w.spacing;
    g.fillStyle = color ?? w.color;
    g.fillText(w.text, w.x, w.y);
  }
  for (const m of p.marks) {
    g.save();
    const { a, b, c, d, e, f } = m.matrix;
    g.transform(a, b, c, d, e, f);
    g.fillStyle = color ?? m.color;
    g.fill(m.path);
    g.restore();
  }
}

/**
 * Develop the plate. Opaque by default, page colour and all; pass
 * `paper: false` for ink on nothing. `scale` is device px per css px.
 */
export function develop(
  p: Plate,
  scale = devicePixelRatio,
  paper = true,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(p.w * scale);
  c.height = Math.round(p.h * scale);
  const g = c.getContext("2d", { alpha: !paper })!;
  g.scale(scale, scale);
  if (paper) {
    g.fillStyle = p.background;
    g.fillRect(0, 0, p.w, p.h);
  }
  ink(g, p);
  if (p.selected.length) {
    const root = getComputedStyle(document.documentElement);
    g.save();
    g.beginPath();
    for (const r of p.selected) g.rect(r.x, r.y, r.width, r.height);
    g.clip();
    g.fillStyle = root.getPropertyValue("--color-accent-mark");
    g.fillRect(0, 0, p.w, p.h);
    ink(g, p, root.getPropertyValue("--color-on-accent"));
    g.restore();
  }
  return c;
}
