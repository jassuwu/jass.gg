/**
 * THE PAGE AS A PILE OF LETTERS. Before anything on screen moves, this reads
 * every character the reader can see: where its ink sits, how big it is, what
 * face and what colour it is set in. The stage then lifts those, and only
 * those, so what flies is the page and not a prop that resembles it.
 *
 * Nothing here is left in the document. The stage paints over the text it has
 * lifted and stops painting when the text is back, so selection, links, focus
 * and the accessibility tree never hear that anything happened.
 *
 * EACH LETTER IS RASTERISED TWICE. Once at the exact size and sub-pixel phase
 * the page shows it at, in its own slot of an atlas, for the moment it leaves
 * and the moment it lands: that is what makes the handover invisible. And once
 * per distinct glyph as a distance field, for everything between, because a
 * letter flying at the reader gets big, and because two distance fields can be
 * mixed. That mix is the act's one real trick: an `m` does not fade into an
 * `@`, its outline becomes one.
 *
 * THE WORDMARK IS A DRAWING, so it is lifted as one: its four letterforms are
 * filled from the same outlines the page fills, through the page's own
 * transform. If the markup ever stops looking like that, the wordmark is
 * simply not lifted, and the dark covers it like anything else that isn't text.
 */
import { GLYPHS } from "./recipe";

/** A distance-field slot covers this many ems, centred on the glyph's ink. */
export const SLOT_EM = 1.5;
const SLOT = 48;
const EM = SLOT / SLOT_EM;
const SPREAD = 8;
const FIELD_COLS = 16;

export interface Letter {
  /** Centre of the ink, in viewport px. */
  x: number;
  y: number;
  size: number;
  color: [number, number, number, number];
  /** Its distance-field slot. */
  slot: number;
  /** Where its own raster sits: atlas px of the ink centre, half extents. */
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  /** The rasteriser, run once the letter is known to be wanted. */
  draw: (c: CanvasRenderingContext2D) => void;
}

type C2D = CanvasRenderingContext2D;

const context = (w: number, h: number): C2D => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: true })!;
};

/* ---- distance fields ---- */

const INF = 1e20;

/** Felzenszwalb and Huttenlocher's exact transform, one row or column. */
function edt(
  g: Float64Array,
  at: number,
  step: number,
  n: number,
  f: Float64Array,
  v: Int16Array,
  z: Float64Array,
): void {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = g[at]!;
  for (let q = 1, k = 0; q < n; q++) {
    f[q] = g[at + q * step]!;
    let s = 0;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const r = v[k]!;
    g[at + q * step] = f[r]! + (q - r) ** 2;
  }
}

/**
 * The shapes the act can wear, as fields. The first fourteen are mojify's own
 * glyphs in recipe order, so a cell's alpha byte is its slot; the page's
 * letters are appended as they are met and kept for the visit.
 */
export class Shapes {
  readonly size = SLOT * FIELD_COLS;
  data = new Uint8Array(this.size * SLOT);
  /** Bumped whenever a slot is written, so a GL copy knows it is behind. */
  version = 0;
  private c = context(SLOT, SLOT);
  private at = new Map<string, number>();
  private ink = new Map<string, [number, number]>();
  private out = new Float64Array(SLOT * SLOT);
  private inn = new Float64Array(SLOT * SLOT);
  private f = new Float64Array(SLOT);
  private v = new Int16Array(SLOT);
  private z = new Float64Array(SLOT + 1);

  constructor(face: string) {
    /* mojify's exporter draws every glyph in a square box; a mono advance is
       about half as wide as it is tall, so each is set wide enough to fill the
       square. Vertical position is the font's own: a full stop stays low. */
    const c = this.c;
    for (const ch of GLYPHS) {
      this.add(`cell:${ch}`, () => {
        c.font = `700 ${EM * 1.02}px ${face}`;
        const w = c.measureText("@").width;
        c.translate(SLOT / 2, SLOT / 2);
        c.scale((EM * 0.98) / w, 1);
        c.fillText(ch, -w / 2, EM * 0.33);
      });
    }
  }

  /** The slot for `key`, drawn by `paint` into a cleared SLOT×SLOT canvas. */
  add(key: string, paint: () => void): number {
    const known = this.at.get(key);
    if (known !== undefined) return known;
    const slot = this.at.size;
    this.at.set(key, slot);
    const top = Math.floor(slot / FIELD_COLS) * SLOT;
    if ((top + SLOT) * this.size > this.data.length) {
      const more = new Uint8Array((top + SLOT) * this.size);
      more.set(this.data);
      this.data = more;
    }
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, SLOT, SLOT);
    c.fillStyle = "#fff";
    c.textBaseline = "alphabetic";
    paint();
    this.field(c, (slot % FIELD_COLS) * SLOT, top);
    this.version++;
    return slot;
  }

  /** A page glyph: its slot and its ink centre from the pen, in ems. */
  glyph(font: string, ch: string): { slot: number; ink: [number, number] } {
    const key = `${font}|${ch}`;
    let ink = this.ink.get(key);
    const c = this.c;
    if (!ink) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.font = font.replace("$", `${EM}px`);
      const m = c.measureText(ch);
      ink = [
        (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2 / EM,
        (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2 / EM,
      ];
      this.ink.set(key, ink);
    }
    const [ix, iy] = ink;
    const slot = this.add(key, () => {
      c.font = font.replace("$", `${EM}px`);
      c.fillText(ch, SLOT / 2 - ix * EM, SLOT / 2 - iy * EM);
    });
    return { slot, ink };
  }

  /** A drawn letterform, 1000 units to the em, centred on (cx, cy). */
  path(p: Path2D, cx: number, cy: number): void {
    const k = EM / 1000;
    this.c.setTransform(k, 0, 0, k, SLOT / 2 - cx * k, SLOT / 2 - cy * k);
    this.c.fill(p);
  }

  private field(c: C2D, x0: number, y0: number): void {
    const px = c.getImageData(0, 0, SLOT, SLOT).data;
    const { out, inn, f, v, z } = this;
    for (let i = 0; i < SLOT * SLOT; i++) {
      /* A browser that blurs what a canvas reads back, so nobody can be told
         apart by it, leaves specks of one or two in the empty parts. */
      const raw = px[i * 4 + 3]!;
      const a = raw < 3 ? 0 : raw > 252 ? 1 : raw / 255;
      const d = 0.5 - a;
      out[i] = a === 1 ? 0 : a === 0 ? INF : Math.max(0, d) ** 2;
      inn[i] = a === 1 ? INF : a === 0 ? 0 : Math.max(0, -d) ** 2;
    }
    for (const g of [out, inn]) {
      for (let x = 0; x < SLOT; x++) edt(g, x, SLOT, SLOT, f, v, z);
      for (let y = 0; y < SLOT; y++) edt(g, y * SLOT, 1, SLOT, f, v, z);
    }
    for (let y = 0; y < SLOT; y++)
      for (let x = 0; x < SLOT; x++) {
        const i = y * SLOT + x;
        const d = Math.sqrt(out[i]!) - Math.sqrt(inn[i]!);
        this.data[(y0 + y) * this.size + x0 + x] = Math.max(
          0,
          Math.min(255, Math.round(255 * (0.5 - d / (2 * SPREAD)))),
        );
      }
  }
}

/* ---- colour ---- */

const swatch = context(1, 1);
const colors = new Map<string, [number, number, number, number]>();

/** Any CSS colour as the bytes the screen gets, 0 to 1. */
export function rgba(css: string): [number, number, number, number] {
  let c = colors.get(css);
  if (!c) {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = css;
    swatch.fillRect(0, 0, 1, 1);
    const d = swatch.getImageData(0, 0, 1, 1).data;
    c = [d[0]! / 255, d[1]! / 255, d[2]! / 255, d[3]! / 255];
    colors.set(css, c);
  }
  return c;
}

/* ---- reading the page ---- */

const SKIP =
  "script,style,noscript,template,.sr-only,[data-mojify-stage],[data-mojify-controls]";
const PICTURE = /\p{Emoji_Presentation}/u;

/** How much of an element shows, once every ancestor has had its say. */
function shown(el: Element | null, memo: Map<Element, number>): number {
  if (!el || el === document.documentElement) return 1;
  let o = memo.get(el);
  if (o === undefined) {
    const s = getComputedStyle(el);
    o =
      s.display === "none" || s.visibility === "hidden"
        ? 0
        : parseFloat(s.opacity) * shown(el.parentElement, memo);
    memo.set(el, o);
  }
  return o;
}

/**
 * Every glyph with ink inside the viewport that `wanted` says yes to, in
 * document order. `scale` is device pixels per CSS pixel of the stage's
 * canvas, which is what the rasters have to match.
 */
export function readPage(
  shapes: Shapes,
  scale: number,
  wanted: (x: number, y: number) => boolean,
): Letter[] {
  const letters: Letter[] = [];
  const memo = new Map<Element, number>();
  const metrics = new Map<string, [number, number]>();
  const m = context(1, 1);
  const vh = innerHeight;
  const vw = innerWidth;

  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text) {
    const el = n.parentElement;
    if (!el || !n.data.trim() || el.closest(SKIP)) continue;
    range.selectNodeContents(n);
    const box = range.getBoundingClientRect();
    if (!box.width || box.bottom < 0 || box.top > vh) continue;
    const alpha = shown(el, memo);
    if (alpha < 0.05) continue;

    const s = getComputedStyle(el);
    const size = parseFloat(s.fontSize);
    const font = `${s.fontStyle} ${s.fontWeight} $ ${s.fontFamily}`;
    const [r, g, b, a] = rgba(s.color);
    let fm = metrics.get(font);
    if (!fm) {
      /* These come back rounded, so they are asked for at a size where that
         does not matter. */
      m.font = font.replace("$", "1000px");
      const t = m.measureText("x");
      fm = [t.fontBoundingBoxAscent / 1000, t.fontBoundingBoxDescent / 1000];
      metrics.set(font, fm);
    }

    let i = 0;
    for (const ch of n.data) {
      const at = i;
      i += ch.length;
      if (ch.trim() === "" || PICTURE.test(ch)) continue;
      range.setStart(n, at);
      range.setEnd(n, i);
      const q = range.getClientRects()[0];
      if (!q || !q.width || q.bottom < -8 || q.top > vh + 8) continue;
      if (q.right < 0 || q.left > vw) continue;
      const { slot, ink } = shapes.glyph(font, ch);
      const pen = q.left;
      /* Browsers round a face's ascent and descent, some to device pixels and
         some to css ones, and then the baseline to a device pixel. Doing the
         same here is worth a pixel, and a pixel is the difference between
         lifting and jumping. The line's own height says which it was. */
      const top =
        [devicePixelRatio || 1, 1]
          .map((d) => {
            const up = Math.round(fm[0] * size * d) / d;
            const down = Math.round(fm[1] * size * d) / d;
            return Math.abs(q.height - up - down) < 0.1 ? q.top + up : NaN;
          })
          .find((v) => v === v) ??
        q.top + (q.height - (fm[0] + fm[1]) * size) / 2 + fm[0] * size;
      const base = Math.round(top * scale) / scale;
      const x = pen + ink[0] * size;
      const y = base + ink[1] * size;
      /* By the line and not the letter, or a row on the border loses only its
         short ones. */
      if (!wanted(x, q.top + q.height / 2)) continue;
      const css = s.color;
      letters.push({
        x,
        y,
        size,
        color: [r, g, b, a * alpha],
        slot,
        rx: 0,
        ry: 0,
        rw: size * 0.9,
        rh: size * 0.75,
        draw: (c) => {
          c.font = font.replace("$", `${size}px`);
          c.fillStyle = css;
          c.fillText(ch, pen, base);
        },
      });
    }
  }
  letters.push(...readWordmark(shapes, wanted));
  return letters;
}

/** The signature: j, a, s, s, as the outlines the svg fills. */
function readWordmark(
  shapes: Shapes,
  wanted: (x: number, y: number) => boolean,
): Letter[] {
  const svg = document.querySelector<SVGSVGElement>("svg.sig");
  const m = svg?.getScreenCTM();
  const d = (id: string): string =>
    svg?.querySelector(`#wm-${id}`)?.getAttribute("d") ?? "";
  const forms: [string, number][] = [
    [d("js") + d("jd"), 0],
    [d("a"), 0],
    [d("s"), 904],
    [d("s"), 1447],
  ];
  if (!svg || !m || forms.some(([p]) => !p)) return [];
  const css = getComputedStyle(svg).color;
  const color = rgba(css);
  const size = m.a * 1000;
  const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.append(probe);
  const out: Letter[] = [];
  for (const [path, dx] of forms) {
    probe.setAttribute("d", path);
    const b = probe.getBBox();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const x = m.a * (cx + dx) + m.e;
    const y = m.d * cy + m.f;
    if (!wanted(x, y) || y < -size || y > innerHeight + size) continue;
    const p = new Path2D(path);
    out.push({
      x,
      y,
      size,
      color,
      slot: shapes.add(`wordmark:${path.length}:${b.width}`, () =>
        shapes.path(p, cx, cy),
      ),
      rx: 0,
      ry: 0,
      rw: (m.a * b.width) / 2 + 2,
      rh: (m.a * b.height) / 2 + 2,
      draw: (c) => {
        c.save();
        c.transform(m.a, 0, 0, m.d, m.e + m.a * dx, m.f);
        c.fillStyle = css;
        c.fill(p);
        c.restore();
      },
    });
  }
  probe.remove();
  return out;
}

/**
 * Draw every letter, at its real phase, into one atlas. Slots are packed in
 * shelves; each letter learns where its own ink centre landed.
 */
export function pack(letters: Letter[], scale: number): HTMLCanvasElement {
  const W = 2048;
  let x = 0;
  let y = 0;
  let shelf = 0;
  const spots = letters.map((l) => {
    const x0 = Math.floor((l.x - l.rw) * scale) - 1;
    const y0 = Math.floor((l.y - l.rh) * scale) - 1;
    const w = Math.ceil(l.rw * 2 * scale) + 3;
    const h = Math.ceil(l.rh * 2 * scale) + 3;
    if (x + w > W) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    const spot = { x0, y0, w, h, x, y };
    x += w;
    shelf = Math.max(shelf, h);
    return spot;
  });
  const c = context(W, Math.max(1, y + shelf));
  c.textBaseline = "alphabetic";
  letters.forEach((l, i) => {
    const s = spots[i]!;
    c.save();
    c.beginPath();
    c.rect(s.x, s.y, s.w, s.h);
    c.clip();
    c.setTransform(scale, 0, 0, scale, s.x - s.x0, s.y - s.y0);
    l.draw(c);
    c.restore();
    l.rx = l.x * scale - s.x0 + s.x;
    l.ry = l.y * scale - s.y0 + s.y;
  });
  return c.canvas;
}
