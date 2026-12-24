/**
 * THE PAGE, AS A PICTURE. No browser lets a shader look at the DOM, so an act
 * that wants to bend the page, burn it or walk it out the door needs a drawing
 * of it that nobody can tell from the original. This is that drawing: read the
 * live document once, paint it on a canvas as often as you like.
 *
 *   const page = readPage();
 *   paintPage(ctx, page, { x: scrollX, y: scrollY, scale: devicePixelRatio });
 *
 * It is synchronous on purpose. The usual trick, an SVG foreignObject, is
 * asynchronous, needs every font re-embedded, and Safari has spent years
 * refusing to hand the pixels back. The page is words, one signature and the
 * odd picture, and all of those can be drawn outright.
 *
 * WHY THE SWAP IS INVISIBLE. Five things, each of which was visible when it
 * was missing:
 *
 *   - The unit is the WORD, and every word is placed where the browser put
 *     it. Drawing a whole line and trusting the canvas to space it drifts by
 *     a third of a pixel by the right margin.
 *   - The BASELINE is asked for, not derived. Browsers round a font's ascent
 *     before laying out the line and the canvas reports it unrounded, so
 *     `fontBoundingBoxAscent` lands some faces a pixel low. One hidden probe
 *     per face gives the number layout really used.
 *   - `textRendering: geometricPrecision` turns on the sub-pixel glyph
 *     positions the DOM already uses.
 *   - The canvas is OPAQUE. macOS draws a glyph fatter when it knows the
 *     surface behind it is solid; on a transparent canvas the whole page
 *     loses weight. (`pageCanvas` asks for this; so does `inkSheet`. WebKit
 *     does not take the option yet, so in Safari the copy may set a hair
 *     lighter. Unchecked.)
 *   - The canvas is wide-gamut when the screen is. The lime sits at the edge
 *     of sRGB and a clipped wordmark is a different green.
 *
 * What it does not draw: transforms beyond where they put a word, clipping,
 * shadows, borders, pseudo-elements, a text-decoration, a text selection. The
 * site has none at rest. Anything `position: fixed` is drawn where it was when
 * the page was read. A picture from another origin without CORS taints the
 * canvas, and a tainted canvas cannot be read back or handed to WebGL. A WebGL
 * canvas is blank here unless it was made with `preserveDrawingBuffer`.
 * `data-capture="skip"` keeps an element out of the picture, and every act
 * that lays its own canvas over the page should wear it.
 */

/** One word, or one unbroken stretch of glyphs on one line. */
export interface PageWord {
  text: string;
  /** Where it lives, for anyone who wants to hide or select the original. */
  node: Text;
  start: number;
  end: number;
  /** The element that styles it. */
  el: Element;
  /** Document coordinates, css px. `y` is the baseline. */
  x: number;
  y: number;
  width: number;
  /** The line's own box, for standing on. */
  top: number;
  bottom: number;
  /** Everything `ctx` needs to set it. */
  font: string;
  size: number;
  color: string;
  letterSpacing: string;
  alpha: number;
}

type Paint = (ctx: CanvasRenderingContext2D) => void;

export interface PagePicture {
  /** The document's size, css px. */
  width: number;
  height: number;
  background: string;
  dark: boolean;
  words: PageWord[];
  /** Everything that is not a word, in paint order, document coordinates. */
  marks: Paint[];
  /** The same, for pictures that are positioned: those lie over the words. */
  over: Paint[];
}

export interface PaintOptions {
  /** Document coordinate that lands in the canvas's top-left corner. */
  x?: number;
  y?: number;
  /** Device pixels per css pixel. */
  scale?: number;
  /** Paint the page's own background first. Default true. */
  background?: boolean;
  /** Leave a word out: it has gone for a walk. Words only; for anything else,
   *  `data-capture="skip"` before reading. */
  omit?: (word: PageWord) => boolean;
}

const SKIP = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "IFRAME",
  "OBJECT",
  "TITLE",
]);
/* Inside an svg these hold drawings that are referenced, never painted. */
const SVG_UNPAINTED = "defs,mask,clipPath,symbol,pattern,marker";

/** Wide-gamut where the screen is, so the lime is the same lime. */
export function pageColorSpace(): PredefinedColorSpace {
  return matchMedia("(color-gamut: p3)").matches ? "display-p3" : "srgb";
}

/**
 * A canvas in the page's own colour space, OPAQUE unless asked otherwise.
 * Opaque is what makes the text match: macOS fattens glyphs it knows are
 * landing on something solid and draws them thin when it does not, so words
 * painted on a transparent canvas come out visibly lighter than the page's.
 * For cut-out words at the page's weight, see `inkSheet`.
 */
export function pageCanvas(
  width: number,
  height: number,
  alpha = false,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d", { alpha, colorSpace: pageColorSpace() });
  return ctx ? { canvas, ctx } : null;
}

/** Any css colour as 0..1 rgba, in the page's colour space: for uniforms. */
export function readColor(css: string): [number, number, number, number] {
  /* Kept in memory and not on the graphics card, where asking one pixel for its
     colour means waiting for everything else the card was doing. */
  const ctx = document.createElement("canvas").getContext("2d", {
    colorSpace: pageColorSpace(),
    willReadFrequently: true,
  });
  if (!ctx) return [0, 0, 0, 1];
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
}

/** The ink properties, for anyone setting one of these words themselves. */
export function setWord(ctx: CanvasRenderingContext2D, w: PageWord): void {
  ctx.font = w.font;
  ctx.fillStyle = w.color;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  /* Not in every engine; assigning them where they are missing is inert. */
  ctx.letterSpacing = w.letterSpacing;
  ctx.fontKerning = "normal";
  ctx.textRendering = "geometricPrecision";
}

/* ---- reading ---- */

/* Layout's ascent for each face, measured by layout: a zero-height
   inline-block sits on the baseline, so the distance from the top of a glyph's
   box down to it is the number. Keyed by font, kept for the visit; the faces
   do not change once they have loaded. */
const ascents = new Map<string, number>();
/* Until one does load: then every number may have been a stand-in's. */
document.fonts?.addEventListener("loadingdone", () => ascents.clear());

function measureAscents(styles: Map<string, CSSStyleDeclaration>): void {
  const missing = [...styles].filter(([font]) => !ascents.has(font));
  if (missing.length === 0) return;
  const pen = document.createElement("div");
  pen.setAttribute("aria-hidden", "true");
  pen.style.cssText =
    "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;" +
    "white-space:nowrap;line-height:normal";
  const probes = missing.map(([font, cs]) => {
    const line = document.createElement("div");
    line.style.fontFamily = cs.fontFamily;
    line.style.fontSize = cs.fontSize;
    line.style.fontWeight = cs.fontWeight;
    line.style.fontStyle = cs.fontStyle;
    const glyph = document.createTextNode("x");
    const foot = document.createElement("span");
    foot.style.cssText = "display:inline-block;width:0;height:0";
    line.append(glyph, foot);
    pen.append(line);
    return { font, glyph, foot };
  });
  document.body.append(pen);
  const range = document.createRange();
  for (const p of probes) {
    range.selectNodeContents(p.glyph);
    ascents.set(
      p.font,
      p.foot.getBoundingClientRect().bottom - range.getBoundingClientRect().top,
    );
  }
  pen.remove();
}

const cased = (text: string, transform: string): string =>
  transform === "uppercase"
    ? text.toUpperCase()
    : transform === "lowercase"
      ? text.toLowerCase()
      : text;

/** Read the document as it stands. About two milliseconds for the homepage. */
export function readPage(root: Element = document.body): PagePicture {
  const sx = scrollX;
  const sy = scrollY;
  const html = document.documentElement;
  const words: PageWord[] = [];
  const marks: Paint[] = [];
  const over: Paint[] = [];
  const faces = new Map<string, CSSStyleDeclaration>();
  const range = document.createRange();

  const readText = (
    node: Text,
    el: Element,
    cs: CSSStyleDeclaration,
    alpha: number,
  ): void => {
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const letterSpacing =
      cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    const push = (start: number, end: number, r: DOMRect): void => {
      faces.set(font, cs);
      words.push({
        text: cased(node.data.slice(start, end), cs.textTransform),
        node,
        start,
        end,
        el,
        x: r.left + sx,
        y: 0,
        width: r.width,
        top: r.top + sy,
        bottom: r.bottom + sy,
        font,
        size: parseFloat(cs.fontSize),
        color: cs.color,
        letterSpacing,
        alpha,
      });
    };
    for (const m of node.data.matchAll(/\S+/g)) {
      const start = m.index;
      const end = start + m[0].length;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = range.getClientRects();
      if (rects.length === 0) continue;
      if (rects.length === 1) {
        if (rects[0].width > 0) push(start, end, rects[0]);
        continue;
      }
      /* The word broke across lines. Walk it a character at a time and start
         a new piece whenever the line changes. By code point, because half an
         emoji measures as nothing. */
      let from = start;
      let at = start;
      let box: DOMRect | undefined;
      for (const ch of m[0]) {
        range.setStart(node, at);
        range.setEnd(node, at + ch.length);
        const r = range.getBoundingClientRect();
        if (box && Math.abs(r.top - box.top) > 2) {
          push(from, at, box);
          from = at;
          box = undefined;
        }
        box = box
          ? new DOMRect(box.x, box.y, r.right - box.x, box.height)
          : new DOMRect(r.x, r.y, r.width, r.height);
        at += ch.length;
      }
      if (box) push(from, end, box);
    }
  };

  const readSvg = (svg: SVGSVGElement, alpha: number): void => {
    for (const s of svg.querySelectorAll<SVGGraphicsElement>("path,use,rect")) {
      if (s.closest(SVG_UNPAINTED)) continue;
      const m = s.getScreenCTM();
      const cs = getComputedStyle(s);
      if (!m || cs.visibility === "hidden" || cs.display === "none") continue;
      let shape: Element | null = s;
      if (s instanceof SVGUseElement)
        shape = document.getElementById(s.href.baseVal.replace(/^[^#]*#/, ""));
      const path = new Path2D();
      if (shape?.tagName === "path") {
        path.addPath(new Path2D(shape.getAttribute("d") ?? ""));
      } else if (shape instanceof SVGRectElement) {
        path.rect(
          shape.x.baseVal.value,
          shape.y.baseVal.value,
          shape.width.baseVal.value,
          shape.height.baseVal.value,
        );
      } else continue;
      const at = new DOMMatrix([m.a, m.b, m.c, m.d, m.e + sx, m.f + sy]);
      const { fill, stroke } = cs;
      const rule = cs.fillRule === "evenodd" ? "evenodd" : "nonzero";
      const width = parseFloat(cs.strokeWidth) || 0;
      const a = alpha * parseFloat(cs.opacity) * parseFloat(cs.fillOpacity);
      marks.push((ctx) => {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.transform(at.a, at.b, at.c, at.d, at.e, at.f);
        if (fill !== "none") {
          ctx.fillStyle = fill;
          ctx.fill(path, rule);
        }
        if (stroke !== "none" && width > 0) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = width;
          ctx.stroke(path);
        }
        ctx.restore();
      });
    }
  };

  const readPicture = (
    el: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
    cs: CSSStyleDeclaration,
    alpha: number,
  ): void => {
    const fit = cs.objectFit;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const x = r.left + sx;
    const y = r.top + sy;
    (cs.position === "static" ? marks : over).push((ctx) => {
      const [nw, nh] =
        el instanceof HTMLImageElement
          ? [el.naturalWidth, el.naturalHeight]
          : el instanceof HTMLVideoElement
            ? [el.videoWidth, el.videoHeight]
            : [el.width, el.height];
      if (!nw || !nh) return;
      ctx.globalAlpha = alpha;
      /* `cover` crops the source, `contain` insets the target. */
      const k =
        fit === "cover"
          ? Math.max(r.width / nw, r.height / nh)
          : fit === "contain"
            ? Math.min(r.width / nw, r.height / nh)
            : 0;
      const dw = k ? nw * k : r.width;
      const dh = k ? nh * k : r.height;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, r.width, r.height);
      ctx.clip();
      try {
        ctx.drawImage(
          el,
          x + (r.width - dw) / 2,
          y + (r.height - dh) / 2,
          dw,
          dh,
        );
      } catch {
        /* a picture that will not be drawn is left blank, not thrown */
      }
      ctx.restore();
    });
  };

  const readBox = (
    el: Element,
    cs: CSSStyleDeclaration,
    alpha: number,
  ): void => {
    const fill = cs.backgroundColor;
    if (
      el !== document.body &&
      !/^rgba\(.*,\s*0\)$|\/\s*0\)$|^transparent$/.test(fill)
    ) {
      const rects = [...el.getClientRects()];
      marks.push((ctx) => {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fill;
        for (const r of rects)
          ctx.fillRect(r.left + sx, r.top + sy, r.width, r.height);
      });
    }
    /* The site's one gradient is the link underline: two stops of the same
       lime, `background-size` wide. Read mid-draw it is drawn mid-draw. */
    if (cs.backgroundImage.startsWith("linear-gradient(")) {
      const [w, h] = cs.backgroundSize.split(" ");
      const ink = /[a-z-]+\([^()]*\)/.exec(cs.backgroundImage.slice(16))?.[0];
      const share = w.endsWith("%") ? parseFloat(w) / 100 : NaN;
      const tall = parseFloat(h ?? "");
      if (ink && share > 0 && tall > 0) {
        const foot = parseFloat(cs.paddingBottom) || 0;
        const rects = [...el.getClientRects()];
        marks.push((ctx) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = ink;
          for (const r of rects)
            ctx.fillRect(
              r.left + sx,
              r.bottom + sy - foot - tall,
              r.width * share,
              tall,
            );
        });
      }
    }
  };

  /* The focus ring: one line around however many lines the words wrapped to,
     which is everything in the outer boxes and in none of the inner ones. */
  const readRing = (
    el: Element,
    cs: CSSStyleDeclaration,
    alpha: number,
  ): void => {
    const wide = parseFloat(cs.outlineWidth) || 0;
    if (cs.outlineStyle === "none" || wide === 0) return;
    const gap = parseFloat(cs.outlineOffset) || 0;
    const ink = cs.outlineColor;
    const rects = [...el.getClientRects()];
    marks.push((ctx) => {
      const box = (r: DOMRect, by: number): void =>
        ctx.rect(
          r.left + sx - by,
          r.top + sy - by,
          r.width + by * 2,
          r.height + by * 2,
        );
      ctx.save();
      for (const r of rects) {
        ctx.beginPath();
        box(r, 1e5);
        box(r, gap);
        ctx.clip("evenodd");
      }
      ctx.beginPath();
      for (const r of rects) box(r, gap + wide);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.restore();
    });
  };

  const walk = (el: Element, above: number): void => {
    if (SKIP.has(el.tagName) || el.getAttribute("data-capture") === "skip")
      return;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const alpha = above * parseFloat(cs.opacity);
    if (alpha === 0) return;
    /* `sr-only` text is on the page and not on the screen. */
    if (cs.clipPath === "inset(50%)") return;
    const shown = cs.visibility !== "hidden";
    if (el instanceof SVGSVGElement) {
      if (shown) readSvg(el, alpha);
      return;
    }
    if (shown) {
      readBox(el, cs, alpha);
      readRing(el, cs, alpha);
    }
    if (
      el instanceof HTMLImageElement ||
      el instanceof HTMLVideoElement ||
      el instanceof HTMLCanvasElement
    ) {
      if (shown) readPicture(el, cs, alpha);
      return;
    }
    for (const kid of el.childNodes) {
      if (kid instanceof Text) {
        if (shown && kid.data.trim()) readText(kid, el, cs, alpha);
      } else if (kid instanceof Element) walk(kid, alpha);
    }
  };
  walk(root, 1);

  measureAscents(faces);
  for (const w of words) w.y = w.top + (ascents.get(w.font) ?? 0);

  const background = getComputedStyle(document.body).backgroundColor;
  const [r, g, b] = readColor(background);
  return {
    width: html.clientWidth,
    height: Math.max(html.scrollHeight, innerHeight),
    background,
    dark: r * 0.21 + g * 0.72 + b * 0.07 < 0.5,
    words,
    marks,
    over,
  };
}

/* ---- painting ---- */

/** Paint a stretch of the page. Leaves the context's state as it found it. */
export function paintPage(
  ctx: CanvasRenderingContext2D,
  page: PagePicture,
  o: PaintOptions = {},
): void {
  const { x = 0, y = 0, scale = 1, background = true, omit } = o;
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  if (background) {
    ctx.fillStyle = page.background;
    ctx.fillRect(0, 0, width, height);
  } else ctx.clearRect(0, 0, width, height);
  ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  for (const mark of page.marks) mark(ctx);
  const foot = y + height / scale;
  let set = "";
  for (const w of page.words) {
    if (w.bottom + w.size < y || w.top - w.size > foot) continue;
    if (omit?.(w)) continue;
    /* Assigning a font is the expensive line in this loop, and neighbours
       nearly always share one. */
    const key = w.font + w.color + w.letterSpacing;
    if (key !== set) setWord(ctx, w);
    set = key;
    ctx.globalAlpha = w.alpha;
    ctx.fillText(w.text, w.x, w.y);
  }
  for (const mark of page.over) mark(ctx);
  ctx.restore();
}

/* ---- words, cut out ---- */

/** Which letters of which word. Leave `from`/`to` off for all of them. */
export interface Cutting {
  word: PageWord;
  from?: number;
  to?: number;
}

/** Where a cutting landed on the sheet, and how to put it back. */
export interface Cut {
  /** Source rectangle on the sheet, device px. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Its size in css px. */
  w: number;
  h: number;
  /** From the sprite's corner to the cutting's own pen position and baseline. */
  ox: number;
  oy: number;
  /** That pen position, in document coordinates: drawn at
   *  (homeX - ox, homeY - oy) the cutting is exactly where the page has it. */
  homeX: number;
  homeY: number;
  /** How far the pen travels across it, css px. */
  advance: number;
}

/**
 * Words, or letters out of them, as one transparent sprite sheet at the weight
 * they have on the page. Each is painted opaque, ink on background, and the
 * background is solved back out of every pixel afterwards. Letters are placed
 * where the whole word sets them, so kerning survives the scissors, and every
 * cutting keeps the fraction of a pixel it sits on at home, or it would change
 * shape on the way out. One readback for the lot: a few milliseconds for a
 * hundred letters.
 */
export function inkSheet(
  page: PagePicture,
  cuttings: Cutting[],
  scale: number,
): { sheet: HTMLCanvasElement; cuts: Cut[] } | null {
  const WIDE = 2048;
  const probe = pageCanvas(1, 1);
  if (!probe) return null;
  const cuts: Cut[] = [];
  let penX = 0;
  let penY = 0;
  let row = 0;
  for (const { word, from = 0, to = word.text.length } of cuttings) {
    setWord(probe.ctx, word);
    const upto = probe.ctx.measureText(word.text.slice(0, to)).width;
    const advance = probe.ctx.measureText(word.text.slice(from, to)).width;
    const homeX = word.x + upto - advance;
    const pad = Math.ceil(word.size * 0.4 * scale);
    const rise = Math.ceil((word.y - word.top) * scale) + pad;
    const sw = Math.min(WIDE, Math.ceil(advance * scale) + pad * 2 + 1);
    const sh = rise + Math.ceil((word.bottom - word.y) * scale) + pad + 1;
    if (penX + sw > WIDE) {
      penX = 0;
      penY += row;
      row = 0;
    }
    const part = (v: number): number => v * scale - Math.floor(v * scale);
    cuts.push({
      sx: penX,
      sy: penY,
      sw,
      sh,
      w: sw / scale,
      h: sh / scale,
      ox: (pad + part(homeX)) / scale,
      oy: (rise + part(word.y)) / scale,
      homeX,
      homeY: word.y,
      advance,
    });
    penX += sw;
    row = Math.max(row, sh);
  }
  const wet = pageCanvas(WIDE, penY + row);
  const dry = pageCanvas(WIDE, penY + row, true);
  if (!wet || !dry) return null;
  const { ctx, canvas } = wet;
  ctx.fillStyle = page.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  cuttings.forEach(({ word, from = 0, to = word.text.length }, i) => {
    const c = cuts[i];
    ctx.setTransform(scale, 0, 0, scale, c.sx, c.sy);
    setWord(ctx, word);
    ctx.fillText(word.text.slice(from, to), c.ox, c.oy);
  });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const paper = readColor(page.background).map((v) => v * 255);
  const inks = new Map<string, number[]>();
  cuttings.forEach(({ word }, i) => {
    const c = cuts[i];
    let ink = inks.get(word.color);
    if (!ink)
      inks.set(
        word.color,
        (ink = readColor(word.color).map((v) => Math.round(v * 255))),
      );
    /* Solve on whichever channel ink and paper differ in most. */
    let k = 0;
    for (const j of [1, 2])
      if (Math.abs(ink[j] - paper[j]) > Math.abs(ink[k] - paper[k])) k = j;
    const span = ink[k] - paper[k];
    for (let y = c.sy; y < c.sy + c.sh; y++)
      for (let x = c.sx; x < c.sx + c.sw; x++) {
        const at = (y * canvas.width + x) * 4;
        const a = Math.max(0, Math.min(1, (d[at + k] - paper[k]) / span));
        d[at] = ink[0];
        d[at + 1] = ink[1];
        d[at + 2] = ink[2];
        d[at + 3] = a * 255 * word.alpha;
      }
  });
  /* One at a time: whatever no cutting claimed is still opaque background. */
  for (const c of cuts) dry.ctx.putImageData(img, 0, 0, c.sx, c.sy, c.sw, c.sh);
  return { sheet: dry.canvas, cuts };
}
