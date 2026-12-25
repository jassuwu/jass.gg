/**
 * THE STAGE: the page, redrawn as a texture. A shader cannot sample the DOM,
 * so every text run is measured off the live page once per layout and painted
 * into a 2D canvas the water bends. Anything a body has taken loose is drawn
 * at that body's pose instead of its place in the column.
 */

/** Rows left empty between the page's picture and the small one under it. */
export const GAP = 4;

export const EMOJI = "\u{1F614}";

/** One measured line-fragment of page text, in document coordinates. */
export interface Run {
  text: string;
  x: number;
  /** Its baseline. */
  y: number;
  font: string;
  color: string;
  ls: string;
  node: Text;
}

/** Something that paints part of the page itself (a loose word, the monitor).
 * `owns` text nodes are skipped by the static pass. */
export interface Painter {
  owns(node: Node): boolean;
  paint(ctx: CanvasRenderingContext2D): void;
}

/** An element's ink, wet. The water takes the same share of every colour, and
 * the grey and the green have none to spare: they go most of the way to the
 * page's own ink. The lime of the dark page is bright already and stays lime. */
export function wetInk(own: string): string {
  const full = getComputedStyle(document.body).color;
  if (own === full) return own;
  const key = `${own} ${full}`;
  const known = inks.get(key);
  if (known) return known;
  const ink = mixed(own, full);
  inks.set(key, ink);
  return ink;
}
const inks = new Map<string, string>();

function mixed(own: string, full: string): string {
  const dot = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });
  if (!dot) return own;
  const read = (css: string, share: number): Uint8ClampedArray => {
    dot.globalAlpha = share;
    dot.fillStyle = css;
    dot.fillRect(0, 0, 1, 1);
    return dot.getImageData(0, 0, 1, 1).data;
  };
  const light = (c: Uint8ClampedArray): number =>
    0.05 +
    0.2126 * (c[0] / 255) ** 2.2 +
    0.7152 * (c[1] / 255) ** 2.2 +
    0.0722 * (c[2] / 255) ** 2.2;
  const gap = light(read(full, 1)) / light(read(own, 1));
  if (gap < 1.5 && gap > 1 / 1.5) return own;
  const c = read(full, 0.7);
  return `rgb(${c[0]} ${c[1]} ${c[2]})`;
}

/** Measures text under `root`, one run per line fragment. */
function measureRuns(root: Node): Run[] {
  const runs: Run[] = [];
  const ruler = document.createElement("canvas").getContext("2d");
  const range = document.createRange();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n as Text;
    const el = t.parentElement;
    if (!el || !t.data.trim()) continue;
    if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    /* a range's box is the font's ascent over its descent, so this is the
       baseline the browser drew on; canvas "middle" sits a pixel off it */
    let ascent = 0;
    if (ruler) {
      ruler.font = font;
      ascent = Math.round(ruler.measureText("x").fontBoundingBoxAscent);
    }
    const ls = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    const color = wetInk(cs.color);
    let cur: Run | null = null;
    let i = 0;
    /* code points, not code units: half an emoji measures as nothing */
    for (const ch of t.data) {
      const at = i;
      i += ch.length;
      range.setStart(t, at);
      range.setEnd(t, at + ch.length);
      const r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const y = r.top + ascent + scrollY;
      if (cur && Math.abs(y - cur.y) < 2) cur.text += ch;
      else {
        cur = {
          text: ch,
          x: r.left + scrollX,
          y,
          font,
          color,
          ls,
          node: t,
        };
        runs.push(cur);
      }
    }
  }
  return runs;
}

function paintRun(ctx: CanvasRenderingContext2D, r: Run): void {
  ctx.font = r.font;
  ctx.fillStyle = r.color;
  ctx.letterSpacing = r.ls;
  ctx.fillText(r.text, r.x - scrollX, r.y - scrollY);
}

export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly paper: [number, number, number];
  readonly dark: boolean;
  /** Draws the ink of the whole page as it stands now, on nothing. */
  draw(painter: Painter | null): HTMLCanvasElement;
  /** Re-measures everything. Call after a resize, a theme flip or a re-wrap. */
  measure(w: number, h: number, scale: number): void;
}

export function createStage(): Stage | null {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  let runs: Run[] = [];
  let w = 1;
  let h = 1;
  const stage = {
    canvas,
    paper: [1, 1, 1] as [number, number, number],
    dark: false,
    measure(nw: number, nh: number, scale: number): void {
      w = nw;
      h = nh;
      canvas.width = Math.max(1, Math.round(w * scale));
      const tall = Math.max(1, Math.round(h * scale));
      canvas.height = tall + GAP + Math.ceil(tall / 3);
      stage.dark = scheme.matches;
      const css = getComputedStyle(document.body).backgroundColor || "#fff";
      /* on its own canvas: one readback would demote the big one to the CPU */
      const dot = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true });
      let p: ArrayLike<number> = [255, 255, 255];
      if (dot) {
        dot.fillStyle = css;
        dot.fillRect(0, 0, 1, 1);
        p = dot.getImageData(0, 0, 1, 1).data;
      }
      stage.paper = [p[0] / 255, p[1] / 255, p[2] / 255];
      runs = measureRuns(document.querySelector("main") ?? document.body);
    },
    draw(painter: Painter | null): HTMLCanvasElement {
      const s = canvas.width / w;
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.textBaseline = "alphabetic";
      for (const r of runs) if (!painter?.owns(r.node)) paintRun(ctx, r);
      painter?.paint(ctx);
      if (!painter) return canvas;
      /* what has come loose may also be on the screen itself, in front of the
         water. Here is where that is, under the page and small, so the shader
         doesn't show it twice */
      const under = Math.round(h * s);
      ctx.clearRect(0, h, w, h);
      ctx.save();
      ctx.setTransform(s / 3, 0, 0, s / 3, 0, under + GAP);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      painter.paint(ctx);
      ctx.restore();
      return canvas;
    },
  };
  return stage;
}
