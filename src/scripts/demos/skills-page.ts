/**
 * THE PAGE, AS THINGS THAT CAN FALL. Reads the live text by measuring Range
 * rects (the way the flood on /404 does), sorts it into visual lines and the
 * words on them, and draws every word into one atlas at the exact subpixel
 * phase it has on the page, so a word that has not moved lands on the same
 * device pixels the browser put it on. Nothing here writes to the document.
 *
 * A line is what the reader sees as a line. On a phone a row wraps, and each
 * of its pieces is its own plank.
 */

/** What the browser laid out in one go: one text node's share of one line. */
interface Run {
  text: string;
  x: number;
}

export interface Part {
  text: string;
  /** Drawn whole and clipped to the word. A glyph's subpixel phase comes
      from where its RUN began, not from where its word did. */
  run: Run;
  r: number;
  font: string;
  color: string;
  ls: string;
  x: number;
  base: number;
}

export interface Word {
  text: string;
  /** Text box on the page, viewport px. */
  l: number;
  t: number;
  r: number;
  b: number;
  base: number;
  fs: number;
  parts: Part[];
  /** Which entry (or paragraph, or link) it came from. */
  group: string;
  /** The brick it turns into: centre and half extents. */
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  /** Its picture: place in the atlas and on the page, device px. */
  u: number;
  v: number;
  tw: number;
  th: number;
  px: number;
  py: number;
  sign: boolean;
  /** The row's own description, which the instruction stands in for. */
  el: Element;
}

export interface Line {
  words: Word[];
  base: number;
  /** Selection band: the line box, like the browser's own. */
  top: number;
  bottom: number;
  heading: boolean;
  entry: string | null;
}

export interface Page {
  lines: Line[];
  words: Word[];
}

const PAD = 4;

const probe = (() => {
  let c: CanvasRenderingContext2D | null = null;
  return (): CanvasRenderingContext2D | null =>
    (c ??= document.createElement("canvas").getContext("2d"));
})();

const ascents = new Map<string, number>();
/** Layout rounds a font's ascent in DEVICE pixels, so it is asked for at
    that size: half a pixel out is a whole row of pixels out on a retina
    screen, and the first frame would jump. */
export function ascent(font: string, fs: number, dpr: number): number {
  const key = `${font}@${dpr}`;
  let a = ascents.get(key);
  if (a === undefined) {
    const c = probe();
    if (c) {
      c.font = font.replace(`${fs}px`, `${fs * dpr}px`);
      a = Math.round(c.measureText("x").fontBoundingBoxAscent) / dpr;
    }
    ascents.set(key, (a ??= fs * 0.98));
  }
  return a;
}
export function measure(text: string, font: string): number {
  const c = probe();
  if (!c) return text.length * 7;
  c.font = font;
  return c.measureText(text).width;
}

/** How far the brick reaches above and below the baseline, in ems. */
const UP = 0.77;
const DOWN = 0.27;

export function brick(w: Word): void {
  const padX = w.fs > 14 ? 2.1 : 1.6;
  const top = w.base - UP * w.fs - 1;
  const bottom = w.base + DOWN * w.fs + 1;
  w.cx = (w.l + w.r) / 2;
  w.cy = (top + bottom) / 2;
  w.hw = (w.r - w.l) / 2 + padX;
  w.hh = (bottom - top) / 2;
}

export function word(p: Part, r: DOMRect, fs: number, el: Element): Word {
  const w: Word = {
    text: p.text,
    l: r.left,
    t: r.top,
    r: r.right,
    b: r.bottom,
    base: p.base,
    fs,
    parts: [p],
    group: "",
    cx: 0,
    cy: 0,
    hw: 0,
    hh: 0,
    u: 0,
    v: 0,
    tw: 0,
    th: 0,
    px: 0,
    py: 0,
    sign: false,
    el,
  };
  return w;
}

const groupOf = (el: Element): string => {
  const li = el.closest("li");
  if (li) return li.getAttribute("data-entry") ?? `s:${li.textContent.trim()}`;
  const p = el.closest("p");
  if (p?.closest("header")) return el.closest("span.font-hand") ? "aside" : "p";
  return el.closest("h2") ? "h" : "foot";
};

export function read(
  main: Element,
  above: number,
  below: number,
  dpr: number,
): Page {
  const words: Word[] = [];
  const range = document.createRange();
  const tw = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  /* Words in two text nodes with nothing between them are one word: the
     friend splits "agents" out of its sentence, and "toys" is four spans. */
  let glue = false;
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const node = n as Text;
    const el = node.parentElement;
    if (!el) continue;
    if (el.closest("script,style,noscript,[data-murmur],.sr-only,svg"))
      continue;
    if (!node.data.trim()) {
      if (/\s/.test(node.data)) glue = false;
      continue;
    }
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const fs = parseFloat(cs.fontSize);
    const ls = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    const up = ascent(font, fs, dpr);
    let run: Run | null = null;
    let runTop = 0;
    const push = (
      text: string,
      r: DOMRect,
      join: boolean,
      spaced: boolean,
    ): void => {
      if (!run || Math.abs(r.top - runTop) > 2) {
        run = { text: "", x: r.left };
        runTop = r.top;
      }
      run.text += (run.text && spaced ? " " : "") + text;
      const part: Part = {
        text,
        run,
        r: r.right,
        font,
        color: cs.color,
        ls,
        x: r.left,
        base: r.top + up,
      };
      const last = words[words.length - 1];
      if (
        join &&
        last &&
        Math.abs(last.base - part.base) < 1 &&
        r.left - last.r < 1.5
      ) {
        last.parts.push(part);
        last.text += text;
        last.r = r.right;
        return;
      }
      const w = word(part, r, fs, el);
      w.group = groupOf(el);
      words.push(w);
    };
    for (const m of node.data.matchAll(/\S+/g)) {
      const at = m.index;
      const join = glue && at === 0;
      range.setStart(node, at);
      range.setEnd(node, at + m[0].length);
      const rects = range.getClientRects();
      if (rects.length === 1) {
        push(m[0], rects[0], join, true);
        continue;
      }
      /* A word broken over two lines (a hyphen on a phone): by character. */
      let bit = "";
      let box: DOMRect | null = null;
      let first = join;
      let i = at;
      for (const ch of m[0]) {
        range.setStart(node, i);
        range.setEnd(node, i + ch.length);
        i += ch.length;
        const r = range.getBoundingClientRect();
        if (!r.width) continue;
        if (box && Math.abs(r.top - box.top) > 2) {
          push(bit, box, first, true);
          first = false;
          box = null;
          bit = "";
        }
        bit += ch;
        box = box
          ? new DOMRect(box.left, box.top, r.right - box.left, box.height)
          : r;
      }
      if (box) push(bit, box, first, true);
    }
    glue = !/\s$/.test(node.data);
  }

  const kept = words.filter((w) => w.b > -above && w.t < innerHeight + below);
  for (const w of kept) brick(w);

  /* The signature is four outlines, not text. */
  const sig = main.querySelector("h1 svg");
  if (sig) {
    const r = sig.getBoundingClientRect();
    if (r.bottom > -above && r.top < innerHeight + below) {
      const w = word(
        {
          text: "jass",
          run: { text: "", x: 0 },
          r: 0,
          font: "",
          color: "",
          ls: "",
          x: r.left,
          base: 0,
        },
        r,
        44,
        sig,
      );
      let l = Infinity;
      let t = Infinity;
      let rr = -Infinity;
      let b = -Infinity;
      for (const u of sig.querySelectorAll("use")) {
        if (u.closest("mask,defs")) continue;
        const q = u.getBoundingClientRect();
        l = Math.min(l, q.left);
        t = Math.min(t, q.top);
        rr = Math.max(rr, q.right);
        b = Math.max(b, q.bottom);
      }
      w.l = l;
      w.r = rr;
      w.t = t;
      w.b = b;
      w.base = b;
      w.cx = (l + rr) / 2;
      w.cy = (t + b) / 2;
      w.hw = (rr - l) / 2 + 7;
      w.hh = (b - t) / 2 + 6;
      w.sign = true;
      w.group = "jass";
      kept.push(w);
    }
  }

  const lines: Line[] = [];
  for (const w of kept) {
    let line = lines.find((l) => Math.abs(l.base - w.base) < 3);
    if (!line) {
      line = {
        words: [],
        base: w.base,
        top: 0,
        bottom: 0,
        heading: !!w.el.closest("h2"),
        entry: w.el.closest("li")?.getAttribute("data-entry") ?? null,
      };
      lines.push(line);
    }
    line.words.push(w);
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.l - b.l);
    const big = l.words.reduce((a, b) => (b.fs > a.fs ? b : a));
    const lh = parseFloat(getComputedStyle(big.el).lineHeight) || big.fs * 1.4;
    const mid = (big.t + big.b) / 2;
    l.top = mid - lh / 2;
    l.bottom = mid + lh / 2;
  }
  lines.sort((a, b) => a.base - b.base);
  /* What is above the window falls into it too, nearest first, until there
     is as much of it as the window can hold and still have air at the top. */
  let room = innerWidth * innerHeight * 0.36;
  const area = (l: Line): number =>
    l.words.reduce((n, w) => n + 4 * w.hw * w.hh, 0);
  for (const l of lines) if (l.bottom > 0) room -= area(l);
  let from = lines.findIndex((l) => l.bottom > 0);
  while (from > 0 && (room -= area(lines[from - 1])) > 0) from--;
  const near = lines.slice(Math.max(0, from));
  return { lines: near, words: near.flatMap((l) => l.words) };
}

/** Pack and draw. `extra` is anything not on the page: the instruction, the
    agent's own cursor. */
export function paint(
  words: Word[],
  dpr: number,
  extra: Array<{
    w: number;
    h: number;
    draw: (c: CanvasRenderingContext2D) => void;
    at: (u: number, v: number) => void;
  }>,
): HTMLCanvasElement {
  const W = 2048;
  let x = 1;
  let y = 1;
  let row = 0;
  const spot = (w: number, h: number): [number, number] => {
    if (x + w + 1 > W) {
      x = 1;
      y += row + 1;
      row = 0;
    }
    const at: [number, number] = [x, y];
    x += w + 1;
    row = Math.max(row, h);
    return at;
  };
  for (const w of words) {
    const pad = w.sign ? 8 : PAD;
    w.px = Math.floor((w.l - pad) * dpr);
    w.py = Math.floor((w.t - pad) * dpr);
    w.tw = Math.min(W - 2, Math.ceil((w.r + pad) * dpr) - w.px);
    w.th = Math.ceil((w.b + pad) * dpr) - w.py;
    [w.u, w.v] = spot(w.tw, w.th);
  }
  const spots = extra.map((e) =>
    spot(Math.ceil(e.w * dpr), Math.ceil(e.h * dpr)),
  );

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = y + row + 1;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  c.textBaseline = "alphabetic";
  c.fontKerning = "normal";
  for (const w of words) {
    c.setTransform(dpr, 0, 0, dpr, w.u - w.px, w.v - w.py);
    if (w.sign) {
      const col = getComputedStyle(w.el).color;
      c.fillStyle = col;
      for (const u of w.el.querySelectorAll("use")) {
        if (u.closest("mask,defs")) continue;
        const d = w.el
          .querySelector(u.getAttribute("href") ?? "")
          ?.getAttribute("d");
        const m = u.getScreenCTM();
        if (!d || !m) continue;
        const path = new Path2D();
        path.addPath(new Path2D(d), m);
        c.fill(path);
      }
      continue;
    }
    for (const p of w.parts) {
      c.font = p.font;
      c.fillStyle = p.color;
      c.letterSpacing = p.ls;
      c.save();
      c.beginPath();
      c.rect(p.x - 2.2, w.t - PAD, p.r - p.x + 4.4, w.b - w.t + 2 * PAD);
      c.clip();
      c.fillText(p.run.text, p.run.x, p.base);
      c.restore();
    }
  }
  extra.forEach((e, i) => {
    const [u, v] = spots[i];
    c.setTransform(dpr, 0, 0, dpr, u, v);
    e.draw(c);
    e.at(u, v);
  });
  return canvas;
}
