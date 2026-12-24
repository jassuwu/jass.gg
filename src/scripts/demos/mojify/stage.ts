/**
 * THE STAGE. The page's own letters come loose, go round, and settle as a film
 * made of characters; the film's eye finds the reader; and then every letter
 * goes home.
 *
 * TWO SIZES, ONE ENGINE. A whisper (dwell) plays in a box over the row, made
 * of the letters under it. Speaking (click, tap) takes the whole window. Both
 * are the same canvas over the same page; the box is only where it goes dark.
 *
 * THE PAGE IS NEVER HIDDEN, ONLY COVERED. The canvas starts empty over the
 * real text. A letter that lifts paints its own place blank and is drawn from
 * then on; a letter that is back stops being drawn. So the first frame is the
 * page itself, the last frame is the page itself, and taking the canvas away
 * at any moment is the whole of putting things right. Nothing in the document
 * is written, so there is nothing to restore.
 *
 * WHAT IT DRAWS IT DOES NOT KNOW. A source writes cells into a texture
 * (`recipe.ts` has the contract) and the stage gives them bodies. Only a
 * source that says it has an eye gets one.
 *
 * IT IS A COMMAND. mojify is a program for a terminal, so what the reader sees
 * first is what they would type, the readme's own line, and the letters answer
 * it. It clears when the film starts, as it does there. (There was a door to
 * the reader's camera here once. jass: "it's a CLI… even a live camera of it,
 * it doesn't even make sense".)
 *
 * WHO ENDS IT. Escape and a press anywhere, through the friend's `easyOut`. A
 * scroll, a hidden tab, a lost context. For the whisper, the pointer leaving
 * the box; for the other, the pointer leaving the window. All of those are
 * instant. Only the film running out gets the long goodbye.
 *
 * ONE PRESS DOES ONE THING. The text under the stage is still there, links and
 * all, and a press that takes the stage away would go on to land on it. So the
 * press that ends the act ends there. The exception is the row's own
 * description while its whisper is up: that is the same thing asked for again,
 * louder, and it is left alone for the row to answer. That bends the rule that
 * any press gives the page back; the lead of the text track decided it, and
 * jass has not been asked yet.
 */
import { easyOut, occupy, scenery } from "@/scripts/friend";
import { carded, Lull } from "@/scripts/gl-rig";
import { letGo } from "@/scripts/let-go";

import { GLYPHS, type Film, type FilmHead } from "./recipe";
import { eyeMask, FOCUS, Gaze, IRIS, PETALS, Petals } from "./stage-eye";
import {
  type Program,
  type Programs,
  programs,
  target,
  texture,
  type TextureKind,
} from "./stage-gl";
import { type Letter, pack, readPage, rgba, Shapes } from "./stage-page";

/** Something that fills a texture with cells. */
export interface CellSource {
  readonly cols: number;
  readonly rows: number;
  /**
   * Write the cells for this moment into `texture` (RGBA8, cols × rows, rgb
   * and glyph). `nowMs` counts from when the source went on stage. Any GL
   * state may be changed; the stage sets everything it needs afterwards.
   */
  update(
    gl: WebGL2RenderingContext,
    texture: WebGLTexture,
    nowMs: number,
  ): unknown;
  /** The film: it has lids to respect and an iris to move. */
  readonly eye?: boolean;
  /** Milliseconds in one pass, for a source that ends. */
  readonly lasts?: number;
}

export interface Stage {
  /** The page, now. */
  end(): void;
}

export interface StageOptions {
  row: HTMLElement;
  /** The row's description. While it whispers, a press here is not an exit. */
  handle?: HTMLElement | null;
  /** Speak: the whole window. Otherwise a box over the row. */
  wide: boolean;
  /** Where the reader is. */
  at: { x: number; y: number };
  /** Asked for with a key, so there is no hand to look at until one moves. */
  handless?: boolean;
  source: CellSource;
  /** Runs once, synchronously, however it ends. */
  onEnd?: () => void;
}

/**
 * The film as a source. It only plays forwards, so a second time through is a
 * second film: `again` opens it a second before the seam, and the one that has
 * run out is closed. A frame that is late leaves the last one standing.
 */
export function filmSource(
  first: Film,
  head: FilmHead,
  again: () => Film,
): CellSource & { close(): void } {
  let now = first;
  let next: Film | undefined;
  let pass = 0;
  let shown = -1;
  let drawnOn: WebGLTexture | undefined;
  return {
    cols: head.cols,
    rows: head.rows,
    eye: true,
    lasts: (1000 * head.frames) / head.fps,
    update(gl, tex, nowMs) {
      const n = Math.floor((Math.max(0, nowMs) * head.fps) / 1000);
      const i = n % head.frames;
      const p = (n - i) / head.frames;
      if (p !== pass || i < shown) {
        now.close();
        now = next ?? again();
        next = undefined;
        pass = p;
        shown = -1;
      }
      if (i > head.frames - head.fps && !next) next = again();
      if (i === shown && drawnOn === tex) return;
      const cells = now.frame(i);
      if (!cells) return;
      shown = i;
      drawnOn = tex;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        head.cols,
        head.rows,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        cells,
      );
    },
    close() {
      now.close();
      next?.close();
    },
  };
}

/* ---- the numbers ---- */

/* The whisper's box: as wide as it ever was, at the film's own shape. */
const BOX_W = 960;
const EDGE = 12;
const HALO = 24;
/* How far outside the box a letter can be and still be called up. */
const REACH = 34;
/* The most the canvas will ever hold; past this it gets softer, not slower. */
const MAX_PIXELS = 5_400_000;
const MAX_FLIGHTS = 7000;
/* Nobody has moved for this many seconds: a hand that has stopped playing. */
const STILL = 3;
/* A set of shaders nobody has used by now is only a graphics context. */
const PRIMED_MS = 4000;
/* How long a page may go on shifting about after the window changed, in ms. */
const SETTLE = 800;
/* The site's dark background, in both themes: the film is drawn for it. */
const DARK = "oklch(0.145 0 0)";
/* Seconds. The `when` texture has eight bits, so this is 12ms a step. */
const WHEN_SPAN = 3.2;
/* A seam in the film is covered by letting its petals go, for this long. */
const SEAM = 0.45;
const FLOATS = 20;
/* From mojify's readme, and how fast it's typed, in seconds a letter. */
const COMMAND = "mojify film.mp4";
const KEY = 0.035;

interface Grid {
  cols: number;
  rows: number;
  /** CSS px per cell, and where cell 0,0 starts. */
  cell: number;
  x: number;
  y: number;
  /** The source cell under stage cell 0,0. */
  off: [number, number];
  cells: WebGLTexture;
  aux: WebGLTexture;
  resolve: WebGLFramebuffer;
  when: WebGLTexture;
  springs: [WebGLTexture, WebGLTexture];
  sim: [WebGLFramebuffer, WebGLFramebuffer];
  glow: WebGLTexture[];
  glowTo: WebGLFramebuffer[];
  gw: number;
  gh: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const TAU = Math.PI * 2;
const lap = (a: number): number => ((a % TAU) + TAU) % TAU;

const machine = (): string => {
  const probe = document.createElement("span");
  probe.className = "font-machine";
  probe.hidden = true;
  document.body.append(probe);
  const face = getComputedStyle(probe).fontFamily;
  probe.remove();
  return face;
};

let shapes: Shapes | undefined;
/** The fields are the slow part of starting, so they are made on intent. */
function warmShapes(): Shapes {
  return (shapes ??= new Shapes(machine()));
}

/**
 * The same, once the face they are drawn from is really here. Nothing on the
 * page at rest is set in the machine bold, so the browser has not fetched it,
 * and a canvas that asks for a missing face quietly draws another one. These
 * drawings are kept for the visit, so that would be the film's face for good.
 * A font that is this late is not coming: the film is drawn in what there is.
 */
export async function readyShapes(): Promise<void> {
  if (shapes) return;
  await Promise.race([
    document.fonts.load(`700 16px ${machine()}`, GLYPHS).catch(() => []),
    new Promise((r) => setTimeout(r, 1500)),
  ]);
  warmShapes();
}

/* For whoever is looking at this file's work: `__mojify.hold = true` before
   the act, and then time only moves when it is told to. */
interface Bench {
  hold?: boolean;
  fixed?: boolean;
  noFloat?: boolean;
  /** 1 draws letters that have not left; 2 also blanks the page's own. */
  all?: number;
  run?: (seconds: number) => void;
  point?: (x: number, y: number) => void;
  canvas?: HTMLCanvasElement;
  state?: () => unknown;
  home?: () => void;
  gl?: WebGL2RenderingContext;
  stage?: Stage;
  source?: CellSource;
}
const bench: Bench | undefined = import.meta.env.DEV
  ? ((globalThis as { __mojify?: Bench }).__mojify ??= {})
  : undefined;

interface Lit {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  programs: { done(): boolean; take(): Programs };
}
let primed: Lit | undefined;

function ignite(): Lit | undefined {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;";
  const gl = carded(canvas, {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
  });
  return gl ? { canvas, gl, programs: programs(gl) } : undefined;
}
const put = (l: Lit): void => letGo(l.gl);

/**
 * A pointer that has settled on the row is about to ask. Compiling takes
 * longer than any of the rest, so it starts now, beside the page, and is
 * thrown away if nothing has come of it in a few seconds. Returns the throwing
 * away.
 */
export function prime(): () => void {
  const mine = (primed ??= ignite());
  const cool = (): void => {
    if (!mine || primed !== mine) return;
    primed = undefined;
    put(mine);
  };
  setTimeout(cool, PRIMED_MS);
  return cool;
}

/** Whether this machine can put the stage up at all. */
export function able(): boolean {
  prime();
  return !!primed;
}

/** Starts them if nobody has, and resolves when the stage can go up without
 * the page standing still for it. */
export async function kindled(signal: AbortSignal): Promise<void> {
  prime();
  const by = performance.now() + PRIMED_MS;
  while (primed && !primed.programs.done()) {
    if (signal.aborted || performance.now() > by) return;
    await new Promise((r) => setTimeout(r, 8));
  }
}

/** The click this press would have become is not for whatever is under it. */
function swallow(): void {
  const on = ["click", "auxclick", "pointerdown", "pointercancel"] as const;
  const stop = (e: Event): void => {
    for (const type of on) removeEventListener(type, stop, true);
    /* A click without a count came from a key, and is somebody else's. */
    if (!e.type.endsWith("click") || !(e as MouseEvent).detail) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of on) addEventListener(type, stop, true);
}

/**
 * Put it up. Undefined means it could not start at all (no WebGL2, a refused
 * context): nothing has been touched, and the page is what the reader sees.
 */
export function openStage(o: StageOptions): Stage | undefined {
  const shape = warmShapes();
  const ready = primed ?? ignite();
  primed = undefined;
  if (!ready) return undefined;
  const { canvas, gl } = ready;
  const root = document.createElement("div");
  root.setAttribute("data-mojify-stage", "");
  root.style.cssText = `position:fixed;inset:0;z-index:50;pointer-events:${o.wide ? "auto" : "none"};`;
  root.append(canvas);
  scenery(root, o.wide);
  const lose = (): void => put(ready);

  /* Half floats are enough for a spring and more widely renderable. */
  const float =
    !bench?.noFloat &&
    !!(
      gl.getExtension("EXT_color_buffer_float") ??
      gl.getExtension("EXT_color_buffer_half_float")
    );
  let prog: Programs;
  try {
    prog = ready.programs.take();
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    lose();
    return undefined;
  }
  document.body.append(root);

  /* ---- kinds of texture ---- */
  const BYTES: TextureKind = {
    internal: gl.RGBA8,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
  };
  const ONE: TextureKind = {
    internal: gl.R8,
    format: gl.RED,
    type: gl.UNSIGNED_BYTE,
  };
  const HALF: TextureKind = {
    internal: gl.RGBA16F,
    format: gl.RGBA,
    type: gl.HALF_FLOAT,
  };

  /* ---- where everything is ---- */
  let vw = 0;
  let vh = 0;
  let scale = 1;
  let quality = 1;
  let box = { x: 0, y: 0, w: 0, h: 0 };
  const source = bench?.source ?? o.source;
  let grid!: Grid;
  let cellsIn!: WebGLTexture;
  let mask: WebGLTexture | undefined;
  let petals: Petals | undefined;
  const gaze = new Gaze();
  const paper = rgba(getComputedStyle(document.body).backgroundColor);
  const ground = rgba(DARK);
  const light = paper[0] + paper[1] + paper[2] > 1.5;

  const measure = (): void => {
    vw = root.clientWidth;
    vh = root.clientHeight;
    const want = Math.min(devicePixelRatio || 1, 3) * quality;
    scale = Math.min(want, Math.sqrt(MAX_PIXELS / (vw * vh)));
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
  };

  /** Choose the size of a cell, and lay the source under the stage. */
  const layout = (): void => {
    const f = source.eye ? FOCUS : [0, 0, source.cols, source.rows];
    const kx = source.eye ? source.cols / 240 : 1;
    const ky = source.eye ? source.rows / 135 : 1;
    const fw = (f[2]! - f[0]!) * kx;
    const fh = (f[3]! - f[1]!) * ky;
    const fx = ((f[0]! + f[2]!) / 2) * kx;
    const fy = ((f[1]! + f[3]!) / 2) * ky;
    const snap = (v: number): number =>
      Math.max(2, Math.round(v * scale)) / scale;
    let cell: number;
    let cols: number;
    let rows: number;
    if (o.wide) {
      box = { x: 0, y: 0, w: vw, h: vh };
      const air = Math.max(0.98, Math.min(1.34, vw / vh));
      cell = snap(
        source.eye
          ? Math.min(vw / (fw * air), vh / (fh * 1.22))
          : Math.max(vw / fw, vh / fh),
      );
      cols = Math.ceil(vw / cell) + 6;
      rows = Math.ceil(vh / cell) + 6;
    } else {
      const r = o.row.getBoundingClientRect();
      const bw = Math.min(vw - 2 * EDGE, BOX_W);
      const bh = Math.min((bw * 9) / 16, vh * 0.8);
      cell = snap(
        source.eye
          ? Math.min(bw / (fw * 1.3), bh / (fh * 1.18))
          : Math.max(bw / fw, bh / fh),
      );
      cols = Math.floor(bw / cell);
      rows = Math.floor(bh / cell);
      const w = cols * cell;
      const h = rows * cell;
      const on = (v: number): number => Math.round(v * scale) / scale;
      box = {
        x: on(
          Math.max(EDGE, Math.min(r.left + (r.width - w) / 2, vw - w - EDGE)),
        ),
        y: on(
          Math.max(EDGE, Math.min(r.top + (r.height - h) / 2, vh - h - EDGE)),
        ),
        w,
        h,
      };
    }
    const cx = vw / 2;
    const cy = vh * 0.49;
    const off: [number, number] = o.wide
      ? [Math.round(fx - cx / cell) - 3, Math.round(fy - cy / cell) - 3]
      : [Math.round(fx - cols / 2), Math.round(fy - rows / 2)];
    const at = (v: number): number => Math.round(v * scale) / scale;
    const x = o.wide ? at(cx - (fx - off[0]) * cell) : box.x;
    const y = o.wide ? at(cy - (fy - off[1]) * cell) : box.y;

    if (grid) scrap(grid);
    const cells = texture(gl, cols, rows, BYTES);
    const aux = texture(gl, cols, rows, BYTES);
    const springs = [0, 1].map(() =>
      texture(gl, cols, rows, float ? HALF : BYTES),
    ) as Grid["springs"];
    const gw = Math.ceil(cols / 2);
    const gh = Math.ceil(rows / 2);
    const glow = [0, 1, 2, 3].map(() =>
      texture(gl, gw, gh, { ...BYTES, smooth: true }),
    );
    grid = {
      cols,
      rows,
      cell,
      x,
      y,
      off,
      cells,
      aux,
      resolve: target(gl, cells, aux),
      when: texture(gl, cols, rows, ONE, new Uint8Array(cols * rows)),
      springs,
      sim: springs.map((t) => target(gl, t)) as Grid["sim"],
      glow,
      glowTo: glow.map((t) => target(gl, t)),
      gw,
      gh,
    };
    /* Springs start at rest, which is not what a new texture promises. */
    gl.clearColor(0, 0, 0, 0);
    for (const f of grid.sim) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    petals = source.eye
      ? new Petals(
          cols,
          rows,
          Math.min(PETALS, Math.round(3 + (rows * cols) / 3600)),
        )
      : undefined;
  };
  const scrap = (g: Grid): void => {
    for (const t of [g.cells, g.aux, g.when, ...g.springs, ...g.glow])
      gl.deleteTexture(t);
    for (const f of [g.resolve, ...g.sim, ...g.glowTo]) gl.deleteFramebuffer(f);
  };

  const load = ({ cols, rows, eye }: CellSource): void => {
    cellsIn = texture(gl, cols, rows, BYTES);
    if (eye) mask = texture(gl, cols, rows, BYTES, eyeMask(cols, rows));
    layout();
  };

  /* ---- the clock ---- */
  type Act = "in" | "play" | "home";
  let act: Act = "in";
  /** Seconds in this act, and since the curtain. */
  let t = 0;
  let clock = 0;
  /** Where the film is, in seconds. */
  let reel = 0;
  let landed = 2.4;
  let homeSpan = 1.6;
  let wake = Infinity;
  let front = 0;
  let origin = { ...o.at };
  let flights = 0;
  let sprung = 0;
  let owed = 0;
  let quiet = 0;
  let sting = 0;
  let stir = 0;

  /* ---- the pointer ---- */
  const hovers = matchMedia("(hover: hover)").matches;
  const ptr = {
    x: o.at.x,
    y: o.at.y,
    vx: 0,
    vy: 0,
    seen: hovers && !o.handless,
  };
  const last = { x: ptr.x, y: ptr.y };

  /* ---- letters in flight ---- */
  const vao = gl.createVertexArray();
  const flightBuf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, flightBuf);
  for (let i = 0; i < 5; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  const bare = gl.createVertexArray();
  gl.bindVertexArray(bare);

  const fieldTex = gl.createTexture();
  let fieldVersion = -1;
  const syncFields = (): void => {
    if (fieldVersion === shape.version) return;
    fieldVersion = shape.version;
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      shape.size,
      shape.data.length / shape.size,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      shape.data,
    );
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const rasterTex = gl.createTexture();

  const hub = (): { x: number; y: number } =>
    source.eye
      ? {
          x: grid.x + (IRIS.x - grid.off[0]) * grid.cell,
          y: grid.y + (IRIS.y + 6 - grid.off[1]) * grid.cell,
        }
      : { x: box.x + box.w / 2, y: box.y + box.h / 2 };

  /** How far along the front reaches a place, 0 to 1. Mirrors darkAt. */
  const reach = (x: number, y: number): number => {
    const fx = Math.max(origin.x - box.x, box.x + box.w - origin.x);
    const fy = Math.max(origin.y - box.y, box.y + box.h - origin.y);
    return Math.min(
      1,
      Math.hypot(x - origin.x, y - origin.y) / Math.hypot(fx, fy),
    );
  };

  /**
   * Give every inked cell a letter, or every letter a cell, whichever there
   * are fewer of. Both are taken in order of their bearing from the eye, so
   * neighbours leave together and arrive together: a stream, not a swarm.
   */
  const cast = (homeward: boolean): boolean => {
    const near = (x: number, y: number): boolean =>
      o.wide ||
      (x > box.x - REACH &&
        x < box.x + box.w + REACH &&
        y > box.y - REACH * 0.7 &&
        y < box.y + box.h + REACH * 0.7);
    const letters: Letter[] = readPage(shape, scale, near);
    if (!letters.length) return false;
    const sheet = pack(letters, scale);
    gl.bindTexture(gl.TEXTURE_2D, rasterTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.ALPHA,
      gl.ALPHA,
      gl.UNSIGNED_BYTE,
      sheet,
    );
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    syncFields();

    const { cols, rows, cell } = grid;
    const px = new Uint8Array(cols * rows * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, grid.resolve);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const h = hub();
    const sorted = <T>(list: T[], at: (v: T) => [number, number]): T[] =>
      list
        .map((v) => {
          const [x, y] = at(v);
          return {
            v,
            k: lap(Math.atan2(y - h.y, x - h.x) + (Math.random() - 0.5) * 0.7),
          };
        })
        .sort((a, b) => a.k - b.k)
        .map((e) => e.v);
    const place = (i: number): [number, number] => [
      grid.x + ((i % cols) + 0.5) * cell,
      grid.y + (Math.floor(i / cols) + 0.5) * cell,
    ];
    let inked: number[] = [];
    for (let i = 0; i < cols * rows; i++) {
      if (!px[i * 4 + 3]) continue;
      const [x, y] = place(i);
      if (x > -cell && x < vw + cell && y > -cell && y < vh + cell)
        inked.push(i);
    }
    inked = sorted(inked, place);
    const folk = sorted(letters, (l) => [l.x, l.y]);
    const n = Math.min(MAX_FLIGHTS, Math.max(inked.length, folk.length));

    const when = new Uint8Array(cols * rows);
    const speed = o.wide ? 1 : 0.66;
    for (let i = 0; i < when.length; i++) {
      const s = homeward
        ? 0.02 + Math.random() * 0.3
        : (1.5 + Math.random() * 0.6) * speed;
      when[i] = (s / WHEN_SPAN) * 255;
    }
    const met = new Set<number>();
    const data = new Float32Array(n * FLOATS);
    let end = 0;
    let before = -1;
    let copy = 0;
    const reachMax = Math.hypot(box.w, box.h) / 2;
    for (let i = 0; i < n; i++) {
      const li = Math.floor((i * folk.length) / n);
      const l = folk[li]!;
      copy = li === before ? copy + 1 : 0;
      before = li;
      const ci = inked[Math.floor((i * inked.length) / n)] ?? 0;
      const [cx, cy] = place(ci);
      const r = Math.random();
      let start: number;
      let span: number;
      if (homeward) {
        const far = Math.hypot(cx - h.x, cy - h.y) / reachMax;
        const back = Math.hypot(l.x - h.x, l.y - h.y) / reachMax;
        start = (0.03 + 0.3 * r + 0.25 * (1 - Math.min(1, far * 2.4))) * speed;
        span =
          (0.95 + 0.25 * Math.random() + 0.25 * (1 - Math.min(1, back))) *
          speed;
      } else {
        start = (0.03 + reach(l.x, l.y) * 0.72 + r * r * 0.3) * speed;
        span = (1.2 + 0.5 * Math.random()) * speed;
      }
      end = Math.max(end, start + span);
      const mark = homeward ? start : start + span;
      const m = Math.min(255, Math.round((mark / WHEN_SPAN) * 255));
      if (!met.has(ci)) when[ci] = m;
      else
        when[ci] = homeward ? Math.max(when[ci]!, m) : Math.min(when[ci]!, m);
      met.add(ci);

      let way = lap(
        Math.atan2(cy - h.y, cx - h.x) - Math.atan2(l.y - h.y, l.x - h.x),
      );
      if (homeward) way -= TAU;
      if (Math.abs(way) < 2.4) way += homeward ? -TAU : TAU;
      const [cr, cg, cb, ca] = l.color;
      const chroma = Math.max(cr, cg, cb) - Math.min(cr, cg, cb) > 0.12 ? 1 : 0;
      data.set(
        [
          l.x,
          l.y,
          l.size,
          Math.random(),
          l.rx,
          l.ry,
          l.rw * scale,
          l.rh * scale,
          cr,
          cg,
          cb,
          l.slot,
          ci % cols,
          Math.floor(ci / cols),
          start,
          span,
          way,
          copy,
          ca,
          chroma,
        ],
        i * FLOATS,
      );
    }
    flights = n;
    gl.bindBuffer(gl.ARRAY_BUFFER, flightBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, grid.when);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      cols,
      rows,
      gl.RED,
      gl.UNSIGNED_BYTE,
      when,
    );
    if (homeward) homeSpan = end + 0.03;
    else landed = end;
    return true;
  };

  /* ---- drawing ---- */
  const bind = (
    p: Program,
    name: string,
    unit: number,
    tex: WebGLTexture,
  ): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(p.u[name] ?? null, unit);
  };
  const pass = (
    p: Program,
    to: WebGLFramebuffer | null,
    w: number,
    h: number,
  ): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.p);
  };

  const resolve = (): void => {
    const p = prog.resolve;
    gl.activeTexture(gl.TEXTURE0);
    source.update(gl, cellsIn, reel * 1000);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(bare);
    pass(p, grid.resolve, grid.cols, grid.rows);
    bind(p, "uSource", 0, cellsIn);
    bind(p, "uMask", 1, mask ?? cellsIn);
    gl.uniform2i(p.u.uOff!, grid.off[0], grid.off[1]);
    gl.uniform4f(p.u.uGaze!, gaze.x, gaze.y, gaze.lid, gaze.pupil);
    gl.uniform1f(p.u.uEye!, source.eye ? 1 : 0);
    let fade = 0;
    if (source.lasts && act === "play") {
      const at = reel % (source.lasts / 1000);
      const left = source.lasts / 1000 - at;
      const first = reel < source.lasts / 1000;
      fade = Math.max(1 - left / SEAM, first ? 0 : 1 - at / SEAM, 0);
    }
    gl.uniform1f(p.u.uFade!, fade);
    gl.uniform1f(p.u.uSeed!, Math.floor(reel * 2) % 7);
    gl.uniform1f(
      p.u.uDim!,
      act === "in" ? 0.82 : 0.82 + 0.18 * smooth(0, 0.35, clock - wake),
    );
    gl.uniform2f(p.u.uIris!, IRIS.x, IRIS.y);
    gl.uniform1i(p.u.uPetals!, petals?.count ?? 0);
    if (petals) {
      gl.uniform4fv(p.u.uPa!, petals.a);
      gl.uniform4fv(p.u.uPb!, petals.b);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const spring = (dt: number): void => {
    if (!float) return;
    const p = prog.springs;
    const give = 0.08 + 0.92 * calm();
    gl.disable(gl.BLEND);
    gl.bindVertexArray(bare);
    pass(p, grid.sim[1 - sprung]!, grid.cols, grid.rows);
    bind(p, "uPrev", 0, grid.springs[sprung]!);
    gl.uniform4f(
      p.u.uPtr!,
      (ptr.x - grid.x) / grid.cell,
      (ptr.y - grid.y) / grid.cell,
      (ptr.vx * give) / grid.cell,
      (ptr.vy * give) / grid.cell,
    );
    const h = hub();
    gl.uniform4f(
      p.u.uBlast!,
      (h.x - grid.x) / grid.cell,
      (h.y - grid.y) / grid.cell,
      0,
      Math.max(grid.cols, grid.rows) * 0.45,
    );
    gl.uniform1f(p.u.uDt!, dt);
    gl.uniform1f(p.u.uTime!, clock);
    gl.uniform1f(p.u.uPress!, ptr.seen && act === "play" ? give : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    sprung = 1 - sprung;
  };

  const shine = (): void => {
    const p = prog.blur;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(bare);
    const { glow, glowTo, gw, gh } = grid;
    const run = (
      from: WebGLTexture,
      to: number,
      x: number,
      y: number,
      first: number,
    ): void => {
      pass(p, glowTo[to]!, gw, gh);
      bind(p, "uFrom", 0, from);
      gl.uniform2f(p.u.uStep!, x, y);
      gl.uniform1f(p.u.uFirst!, first);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    run(grid.cells, 0, 0, 0, 1);
    run(glow[0]!, 1, 0.8, 0, 0);
    run(glow[1]!, 0, 0, 0.8, 0);
    run(glow[0]!, 2, 3, 0, 0);
    run(glow[2]!, 3, 0, 3, 0);
  };

  /**
   * How freely the picture answers the cursor, 1 to 0. One sweep gets all of
   * it. A hand going back and forth over the same red glyphs as fast as it can
   * would have them flashing at its own rate, so the longer that goes on the
   * less they give: light, colour and shove all come down together.
   */
  const calm = (): number => 1 - smooth(800, 1900, stir);

  const dark = (p: Program): void => {
    gl.uniform2f(p.u.uView!, vw, vh);
    gl.uniform4f(p.u.uBox!, box.x, box.y, box.w, box.h);
    gl.uniform4f(p.u.uFront!, origin.x, origin.y, front, o.wide ? 0.2 : 0.26);
    gl.uniform1f(p.u.uBoxed!, o.wide ? 0 : 1);
    if (p.u.uGrid) gl.uniform4f(p.u.uGrid, grid.x, grid.y, grid.cell, scale);
  };

  const draw = (): void => {
    syncFields();
    if (act !== "home") resolve();
    shine();
    const W = canvas.width;
    const H = canvas.height;
    const ease = calm();
    /* The light round the hand goes by how it has been moving, not by how it
       is: a scrub stops and starts ten times a second, and so would the light. */
    const speed = ease * Math.min(1, stir / 1400);
    const lit = act === "play" && ptr.seen ? 1 : 0;
    const frac = [
      gaze.x - Math.floor(gaze.x + 0.5),
      gaze.y - Math.floor(gaze.y + 0.5),
    ] as const;
    const h = hub();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const letters = (erase: number): void => {
      const p = prog.letters;
      gl.bindVertexArray(vao);
      pass(p, null, W, H);
      dark(p);
      bind(p, "uField", 0, fieldTex);
      bind(p, "uCells", 1, grid.cells);
      bind(p, "uAux", 2, grid.aux);
      bind(p, "uSprings", 3, grid.springs[sprung]!);
      bind(p, "uRaster", 4, rasterTex);
      gl.uniform2i(p.u.uCount ?? null, grid.cols, grid.rows);
      gl.uniform3f(p.u.uHub!, h.x, h.y, o.wide ? Math.max(vw, vh) * 0.85 : 560);
      gl.uniform2f(p.u.uFrac!, frac[0], frac[1]);
      gl.uniform1f(p.u.uNow!, act === "play" ? 99 : t);
      gl.uniform1f(p.u.uHome!, act === "home" ? 1 : 0);
      gl.uniform1f(p.u.uLight!, light ? 1 : 0);
      gl.uniform1f(p.u.uErase!, erase);
      gl.uniform1f(p.u.uAll!, bench?.all ?? 0);
      gl.uniform1f(p.u.uTime!, clock);
      gl.uniform1f(p.u.uHasSim!, float ? 1 : 0);
      gl.uniform1f(p.u.uTilt!, 1.2);
      gl.uniform3f(p.u.uPaper!, paper[0], paper[1], paper[2]);
      gl.uniform1f(p.u.uBold!, 0.05);
      gl.uniform1f(p.u.uGain!, 1.12);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flights);
    };

    if (act !== "play" || !o.wide) letters(1);

    {
      const p = prog.ground;
      gl.bindVertexArray(bare);
      pass(p, null, W, H);
      dark(p);
      if (!o.wide) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(
          Math.floor(box.x * scale),
          Math.floor(H - (box.y + box.h) * scale),
          Math.ceil(box.w * scale) + 1,
          Math.ceil(box.h * scale) + 1,
        );
      }
      bind(p, "uField", 0, fieldTex);
      bind(p, "uGlowA", 1, grid.glow[0]!);
      bind(p, "uGlowB", 2, grid.glow[3]!);
      gl.uniform2f(p.u.uCount!, grid.cols, grid.rows);
      gl.uniform3f(p.u.uGround!, ground[0], ground[1], ground[2]);
      const g =
        act === "in"
          ? smooth(landed * 0.45, landed, t) * 0.8
          : act === "home"
            ? 1 - smooth(0, homeSpan * 0.4, t)
            : 0.8 + 0.2 * smooth(0, 0.4, clock - wake);
      /* A picture that fills the window is bright enough as it is. */
      gl.uniform1f(p.u.uGlow!, g * (source.eye ? 1 : 0.4));
      gl.uniform1f(p.u.uLit!, lit);
      gl.uniform4f(p.u.uLamp!, ptr.x, ptr.y, 0.25 + 0.75 * speed, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
    }
    {
      const p = prog.cells;
      pass(p, null, W, H);
      dark(p);
      bind(p, "uField", 0, fieldTex);
      bind(p, "uCells", 1, grid.cells);
      bind(p, "uAux", 2, grid.aux);
      bind(p, "uSprings", 3, grid.springs[sprung]!);
      bind(p, "uWhen", 4, grid.when);
      gl.uniform2i(p.u.uCount!, grid.cols, grid.rows);
      gl.uniform4f(
        p.u.uPtr ?? null,
        (ptr.x - grid.x) / grid.cell,
        (ptr.y - grid.y) / grid.cell,
        ptr.vx / grid.cell,
        ptr.vy / grid.cell,
      );
      gl.uniform2f(p.u.uFrac!, frac[0], frac[1]);
      gl.uniform1f(p.u.uNow!, act === "play" ? 99 : t);
      gl.uniform1f(p.u.uSpan!, WHEN_SPAN);
      gl.uniform1f(p.u.uHome!, act === "home" ? 1 : 0);
      gl.uniform1f(p.u.uTime!, clock);
      gl.uniform1f(p.u.uHasSim!, float ? 1 : 0);
      gl.uniform1f(p.u.uSway!, 1);
      gl.uniform4f(p.u.uLamp!, ptr.x, ptr.y, lit * speed, ease);
      gl.uniform1f(p.u.uBold!, 0.05);
      gl.uniform1f(p.u.uGain!, 1.12);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, grid.cols * grid.rows);
    }
    if (act !== "play") letters(0);
  };

  /* ---- time ---- */
  const goHome = (): void => {
    if (act !== "play") return;
    /* The page may have moved on while the film played, so it is read again. */
    resolve();
    if (!cast(true)) return end();
    act = "home";
    t = 0;
    if (o.wide) origin = hub();
  };

  const step = (dt: number): void => {
    clock += dt;
    t += dt;
    quiet += dt;

    /* Velocity from where the pointer was, not from the events: events stop
       coming when a hand does, and the wind has to stop with it. */
    const vx = (ptr.x - last.x) / dt;
    const vy = (ptr.y - last.y) / dt;
    last.x = ptr.x;
    last.y = ptr.y;
    const k = 1 - Math.exp(-dt * 38);
    ptr.vx += (vx - ptr.vx) * k;
    ptr.vy += (vy - ptr.vy) * k;
    stir += (Math.hypot(vx, vy) - stir) * (1 - Math.exp(-dt / 0.5));

    if (act === "in") {
      type(t);
      front = smooth(-0.35, 0.95 * (o.wide ? 1 : 0.6), t);
      front = Math.max(
        0,
        (front - smooth(-0.35, 0.95 * (o.wide ? 1 : 0.6), 0)) /
          (1 - smooth(-0.35, 0.95 * (o.wide ? 1 : 0.6), 0)),
      );
      if (t > landed * 0.62) reel += dt;
      if (t >= landed) {
        act = "play";
        t = 0;
        wake = clock + (source.eye ? 0.12 : 0);
      }
    } else if (act === "play") {
      reel += dt;
      if (!gaze.awake && clock >= wake) gaze.wake();
      const pass_ = source.lasts ? source.lasts / 1000 : Infinity;
      if (source.eye && o.wide && pass_ - (reel % pass_) < 0.1) gaze.shut();
      if (reel >= pass_ - SEAM && !(o.wide && busy())) return goHome();
    } else {
      front = 1 - smooth(homeSpan * 0.3, homeSpan * 0.97, t);
      if (t >= homeSpan) return end();
    }

    /* The eye. Where the reader is, in film cells from the iris at rest. */
    if (source.eye) {
      const h = hub();
      const lx = (ptr.x - h.x) / grid.cell;
      const ly = (ptr.y - h.y) / grid.cell;
      const inside = Math.hypot(lx / 30, (ly - 4) / 26);
      const rush = Math.hypot(ptr.vx, ptr.vy) / grid.cell;
      /* A hand that moves on the eye hurts. One that rests there is only being
         looked at, so the flinch wears off. */
      const on = ptr.seen ? Math.min(1, Math.max(0, 1 - inside) * 2.2) : 0;
      sting = Math.min(1, sting * Math.exp(-dt * 1.5) + on * rush * dt * 0.09);
      const poke = on * sting;
      const px = IRIS.x - grid.off[0];
      const py = IRIS.y - grid.off[1];
      gaze.step(
        dt,
        ptr.seen && quiet < 7 ? [lx, ly] : undefined,
        act === "play" ? poke : 0,
        petals?.nearest(px, py),
      );
      if (petals && (act === "play" || t > landed * 0.62))
        petals.step(
          dt,
          clock,
          (ptr.x - grid.x) / grid.cell,
          (ptr.y - grid.y) / grid.cell,
          ptr.vx / grid.cell,
          ptr.vy / grid.cell,
        );
    }

    /* The springs want small even steps whatever the screen refreshes at. */
    owed = Math.min(owed + dt, 0.05);
    while (owed >= 1 / 125) {
      spring(1 / 120);
      owed -= 1 / 120;
    }
  };

  /* Once through is the film. It stays for as long as somebody is playing with
     it, and leaves when they have stopped. */
  const busy = (): boolean => quiet < STILL;

  /* ---- the command ---- */
  const line = document.createElement("div");
  line.className = "font-machine";
  let since: number | undefined;
  const type = (at: number): void => {
    /* It's white on black, so it waits for the black to get to its corner. */
    if (since === undefined && front > reach(line.offsetLeft, line.offsetTop))
      since = at;
    if (since === undefined) return;
    const n = Math.min(COMMAND.length, Math.floor((at - since) / KEY));
    line.textContent = `${COMMAND.slice(0, n)}\u2588`;
    /* The screen clears when the film starts. */
    line.style.opacity = String(1 - smooth(landed * 0.68, landed * 0.8, at));
  };
  const seat = (): void => {
    const pad = o.wide ? Math.max(16, vw * 0.02) : 14;
    line.style.cssText +=
      `;position:absolute;left:${box.x + pad}px;top:${box.y + pad}px;` +
      `font-size:${o.wide ? 18 : 13}px;line-height:1;white-space:pre;color:oklch(0.985 0 0)`;
  };

  /* ---- the way out ---- */
  let over = false;
  let raf = 0;
  let offOut: (() => void) | undefined;
  const release = occupy();

  const end = (): void => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    offOut?.();
    release();
    removeEventListener("pointermove", onMove);
    removeEventListener("scroll", onScroll, true);
    removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onHide);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("webglcontextlost", end);
    root.remove();
    lose();
    if (bench)
      for (const k of [
        "run",
        "point",
        "canvas",
        "state",
        "home",
        "gl",
        "stage",
      ] as const)
        delete bench[k];
    o.onEnd?.();
  };

  /** Whose press is this? Ours to keep, or the end of the act. */
  const mine = (e: PointerEvent): boolean => {
    if (!o.wide && !e.button)
      for (const r of o.handle?.getClientRects() ?? [])
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        )
          return true;
    swallow();
    return false;
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    if (!ptr.seen) {
      ptr.seen = true;
      last.x = ptr.x;
      last.y = ptr.y;
    }
    quiet = 0;
    if (
      !o.wide &&
      (ptr.x < box.x - HALO ||
        ptr.x > box.x + box.w + HALO ||
        ptr.y < box.y - HALO ||
        ptr.y > box.y + box.h + HALO)
    )
      end();
  };
  /* The last few pixels of a flick are not somebody walking away. */
  const from = { x: scrollX, y: scrollY };
  let turned = -Infinity;
  const onScroll = (): void => {
    /* A phone on its side reflows the page, and the browser scrolls to keep
       its place. Nobody asked it to. */
    if (performance.now() - turned < SETTLE) {
      from.x = scrollX;
      from.y = scrollY;
    }
    if (Math.abs(scrollY - from.y) + Math.abs(scrollX - from.x) > 4) end();
  };
  const onHide = (): void => {
    if (document.hidden) end();
  };
  const onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") end();
  };
  const onResize = (): void => {
    if (root.clientWidth === vw && root.clientHeight === vh) return;
    /* Mid-flight every letter is on its way to a place that has moved, and the
       small box is only where it is because its row was there. */
    if (act !== "play" || !o.wide) return end();
    turned = performance.now();
    measure();
    layout();
  };

  const stage: Stage = { end };

  /* ---- curtain ---- */
  measure();
  load(source);
  resolve();
  if (!cast(false)) {
    end();
    return undefined;
  }

  seat();
  root.append(line);
  offOut = easyOut(end, mine);
  addEventListener("pointermove", onMove, { passive: true });
  addEventListener("scroll", onScroll, true);
  addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onHide);
  document.documentElement.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("webglcontextlost", end);

  let prev = performance.now();
  let slow = 0;
  let pace = 1 / 60;
  /* The drop that is on trial: what it was before, how it ran, frames since. */
  let trial: { quality: number; pace: number; n: number } | undefined;
  let done = !!bench?.fixed;
  const lull = new Lull(gl);
  const resharpen = (q: number): void => {
    /* It waited for the card, and the letters may have left for home. */
    if (act !== "play") return;
    quality = q;
    slow = 0;
    measure();
    layout();
  };
  /**
   * Behind for a while: fewer pixels before fewer frames. But a screen can be
   * slow because it is told to be (a phone saving its battery runs at thirty),
   * and then fewer pixels buy nothing. So a drop that does not shorten the gap
   * is taken back, and that is the end of trying.
   */
  const adapt = (gap: number): void => {
    if (done || act !== "play" || gap > 0.2) return;
    pace += (gap - pace) * 0.06;
    if (trial) {
      if (++trial.n < 70) return;
      if (pace > trial.pace * 0.88) {
        done = true;
        const was = trial.quality;
        lull.first(() => resharpen(was));
      }
      trial = undefined;
      return;
    }
    slow = slow * 0.98 + (gap > 0.021 ? 0.02 : 0);
    if (slow < 0.75 || quality < 0.6) return;
    trial = { quality, pace, n: 0 };
    lull.first(() => resharpen(quality * 0.8));
  };
  const frame = (now: number): void => {
    if (over) return;
    raf = requestAnimationFrame(frame);
    const gap = (now - prev) / 1000;
    prev = now;
    if (gap <= 0) return;
    adapt(gap);
    step(Math.min(gap, 0.05));
    if (!over && !lull.on) draw();
  };

  if (bench) {
    Object.assign(bench, {
      canvas,
      gl,
      stage,
      run: (s: number) => {
        for (let n = Math.round(s * 60); n > 0 && !over; n--) step(1 / 60);
        if (!over) draw();
      },
      point: (x: number, y: number) => {
        ptr.x = x;
        ptr.y = y;
        ptr.seen = true;
        quiet = 0;
      },
      home: () => {
        goHome();
        draw();
      },
      state: () => ({
        act,
        t,
        clock,
        reel,
        landed,
        homeSpan,
        flights,
        front,
        box,
        scale,
        cell: grid.cell,
        cols: grid.cols,
        rows: grid.rows,
        off: grid.off,
        gaze: [gaze.x, gaze.y, gaze.lid, gaze.pupil],
        quality,
        light,
      }),
    } satisfies Bench);
  }
  draw();
  if (!bench?.hold) raf = requestAnimationFrame(frame);
  return stage;
}
