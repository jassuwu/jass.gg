/**
 * THE PAGE TAKES IT IN. This is the stage: the page's letters as things with a
 * place, a lean and a speed; the bed of blocks they are set into; the lamp and
 * the camera over both. `act.ts` tells it what the reader is doing, `intake.ts`
 * what they brought, `shaders.ts` how it looks.
 *
 *   near    something is held over the page. The house lights go down, the
 *           thing carries a lamp, and the letters lean towards it, stand up,
 *           and leave a space under it.
 *   take    it is let go. It lands as itself, the page takes the knock, and
 *           the letters pour in under it as it opens to its full size. Each
 *           one lands on a block and is given the patch of picture it covers.
 *   play    the bed is the reader's. The lamp is in their hand, blocks sink
 *           under it and the wave runs out, and leaning moves the camera.
 *   home    the letters let go of the colours and walk back to their lines.
 *
 * NOTHING IN THE DOCUMENT IS TOUCHED. The canvas starts as the page to the
 * pixel (its own marks printed once, its letters from their own rasters) and
 * ends the same way, so taking it off at any moment is all there is to undo.
 */
import { drop, Lull, type Rig } from "@/scripts/gl-rig";
import { paintPage, readPage as readMarks } from "@/scripts/page-capture";

import {
  type Letter,
  pack,
  readPage,
  rgba,
  Shapes,
} from "../mojify/stage-page";
import { knock as thump, type Tick } from "./foley";
import type { Kind, Thing } from "./intake";
import { pack16, relief } from "./relief";

/* ---- the numbers ---- */

/** Blocks in a bed, on a desk and on a phone. */
const BED = 5600;
const BED_SMALL = 2600;
/** A block is never smaller than this, in css px, or nobody can read it. */
const LEAST = 6.5;
const MAX_PIXELS = 5_200_000;
/** Seconds: the fall, when the letters start to leave, the opening. */
const FALL = 0.34;
const LEAVE = 0.3;
const OPEN = [0.5, 1.95] as const;
/** How long the shutter stays open while they fly, in seconds. */
const SHUTTER = 0.08;
/** What a letter off the paper is made of: floats per instance. */
const F = 20;
/** How thick the bed is where the picture is furthest away, in blocks. */
const FLOOR = 2.6;
/** The lamp a held thing carries, by what it is. Linear light. */
const LAMPS: Record<Kind, readonly [number, number, number]> = {
  picture: [1.0, 0.74, 0.42],
  film: [0.34, 0.66, 1.0],
  sound: [1.0, 0.32, 0.62],
  words: [0.86, 0.95, 1.0],
  thing: [1.0, 0.36, 0.16],
};
const HAND = [1.0, 0.92, 0.8] as const;

const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const ease = (p: number): number => p * p * p * (p * (p * 6 - 15) + 10);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** A value with weight that never overshoots, for a lamp and a camera. */
class Heavy {
  v = 0;
  constructor(
    public x: number,
    private w: number,
  ) {}
  to(goal: number, dt: number): number {
    const { w } = this;
    const k = Math.exp(-w * dt);
    const d = this.x - goal;
    const n = (this.v + w * d) * dt;
    this.v = (this.v - w * n) * k;
    this.x = goal + (d + n) * k;
    return this.x;
  }
}

export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly act: "near" | "take" | "play" | "home" | "back";
  readonly thing: Thing | undefined;
  /** The thing is held here, or the hand is. */
  hold(x: number, y: number): void;
  hand(x: number, y: number, down: boolean): void;
  /** A press. True if it means something to the thing itself. */
  grip(x: number, y: number, how: "down" | "move" | "up"): boolean;
  /** It went away again. */
  back(): void;
  take(thing: Thing, x: number, y: number, still: boolean, more: boolean): void;
  next(thing: Thing): void;
  home(): void;
  /** One step and one picture. False once it is over. */
  frame(dt: number, blind?: boolean): boolean;
  /** Fewer pixels. */
  coarser(k: number): void;
  end(): void;
}

let shapes: Shapes | undefined;
/** How far each outline reaches from its middle, in ems, by slot. */
const reach = new Map<number, [number, number]>();
function extent(s: Shapes, slot: number): [number, number] {
  let r = reach.get(slot);
  if (!r) {
    const x0 = (slot % 16) * 48;
    const y0 = Math.floor(slot / 16) * 48;
    let w = 0;
    let h = 0;
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++)
        if (s.data[(y0 + y) * s.size + x0 + x]! > 120) {
          w = Math.max(w, Math.abs(x - 23.5));
          h = Math.max(h, Math.abs(y - 23.5));
        }
    reach.set(slot, (r = [(w + 1) / 32, (h + 1) / 32]));
  }
  return r;
}

type GL = WebGL2RenderingContext;

function tex(gl: GL, filter: number, wrap = gl.CLAMP_TO_EDGE): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}

export function openStage(
  rig: Rig,
  root: HTMLElement,
  kind: Kind,
  at: { x: number; y: number },
): Stage | undefined {
  const { canvas, gl, progs } = rig;
  const lull = new Lull(gl);
  const vw = root.clientWidth;
  const vh = root.clientHeight;
  let scale = Math.min(
    devicePixelRatio || 1,
    2,
    Math.sqrt(MAX_PIXELS / (vw * vh)),
  );
  const print = scale;
  shapes ??= new Shapes("monospace");
  const letters: Letter[] = readPage(shapes, print, () => true);
  if (!letters.length) return undefined;
  const sheet = pack(letters, print);
  const N = letters.length;
  const ext = letters.map((l) => extent(shapes!, l.slot));

  /* ---- uniforms, by name, once ---- */
  const where = new Map<
    WebGLProgram,
    Map<string, WebGLUniformLocation | null>
  >();
  const u = (p: WebGLProgram, name: string): WebGLUniformLocation | null => {
    let m = where.get(p);
    if (!m) where.set(p, (m = new Map()));
    if (!m.has(name)) m.set(name, gl.getUniformLocation(p, name));
    return m.get(name)!;
  };

  /* ---- the page without its letters ---- */
  const paper = rgba(getComputedStyle(document.body).backgroundColor);
  const light = paper[0] + paper[1] + paper[2] > 1.5;
  const marks = readMarks();
  const bare = document.createElement("canvas");
  bare.width = Math.round(vw * print);
  bare.height = Math.round(vh * print);
  {
    const pen = bare.getContext("2d", { alpha: false })!;
    paintPage(pen, marks, {
      x: scrollX,
      y: scrollY,
      scale: print,
      /* A face in colours is not a letter, so it stays on the paper. */
      omit: (w) => !/\p{Emoji_Presentation}/u.test(w.text),
    });
    /* The signature is a drawing, and it has been lifted as letters. */
    const sig = document.querySelector("svg.sig")?.getBoundingClientRect();
    if (sig) {
      pen.setTransform(print, 0, 0, print, 0, 0);
      pen.fillStyle = marks.background;
      pen.fillRect(sig.x - 10, sig.y - 6, sig.width + 14, sig.height + 22);
    }
  }
  const put = (t: WebGLTexture, src: TexImageSource, premult = false): void => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premult);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  };
  const tPrint = tex(gl, gl.LINEAR);
  put(tPrint, bare);
  bare.width = bare.height = 1;
  const tRaster = tex(gl, gl.LINEAR);
  put(tRaster, sheet);
  sheet.width = sheet.height = 1;
  const tField = tex(gl, gl.LINEAR);

  /* ---- what is drawn into ---- */
  const wet = gl.createFramebuffer();
  const wetColour = gl.createRenderbuffer();
  const wetDepth = gl.createRenderbuffer();
  const dry = gl.createFramebuffer();
  const tDry = tex(gl, gl.NEAREST);
  /* Ten bits: with eight, a trail never quite goes. Made when first needed. */
  const trail = { t: [] as WebGLTexture[], f: [] as WebGLFramebuffer[], i: 0 };
  let blurred = false;
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
  const size = (): void => {
    const w = (canvas.width = Math.round(vw * scale));
    const h = (canvas.height = Math.round(vh * scale));
    for (const t_ of trail.t.splice(0)) gl.deleteTexture(t_);
    for (const f of trail.f.splice(0)) gl.deleteFramebuffer(f);
    blurred = false;
    gl.bindRenderbuffer(gl.RENDERBUFFER, wetColour);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, wetDepth);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      samples,
      gl.DEPTH_COMPONENT24,
      w,
      h,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, wet);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER,
      wetColour,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      wetDepth,
    );
    gl.bindTexture(gl.TEXTURE_2D, tDry);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, dry);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tDry,
      0,
    );
  };
  size();

  /* ---- the letters on the page ---- */
  /* Offset x y z, its speed, the lean and its speed. */
  const body = new Float32Array(N * 10);
  const shown = new Float32Array(N).fill(1);
  /* A knock on its way: when it arrives, and how hard it will be. */
  const knock = new Float32Array(N * 2).fill(-1);
  /* When the last of its copies sets out. It stands there until then, so that
     nothing has to appear in order to leave. */
  const left = new Float32Array(N);
  const printData = new Float32Array(N * 12);
  letters.forEach((l, j) => {
    printData.set(
      [l.x, l.y, 1, 0, l.rx, l.ry, l.rw * print, l.rh * print, ...l.color],
      j * 12,
    );
  });
  const attribs = (
    buf: WebGLBuffer,
    n: number,
    floats: number,
  ): WebGLVertexArrayObject => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < n; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, floats * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    return vao;
  };
  const printBuf = gl.createBuffer();
  const printVao = attribs(printBuf, 3, 12);
  const thingBuf = gl.createBuffer();
  const thingVao = attribs(thingBuf, 5, F);
  const none = gl.createVertexArray();
  let things = new Float32Array(N * F);
  let live = 0;
  /** What is in `things` is not on the card yet. */
  let fresh = true;

  /* ---- the bed ---- */
  interface Bed {
    cols: number;
    rows: number;
    cell: number;
    /** It has no holes in it, so it falls as a sheet and shades like one. */
    whole: boolean;
    /** Copies: how many, and for each its cell, its letter and its way. */
    n: number;
    to: Int32Array;
    from: Int32Array;
    way: Float32Array;
    first: Int32Array;
    landed: Uint8Array;
    /** The reader's own characters, where they brought some. */
    slot?: Int16Array;
    /** Per cell. */
    give: Float32Array;
    giveV: Float32Array;
    h: Float32Array;
    v: Float32Array;
    up: Float32Array;
    upTo: Float32Array;
    ink: Float32Array;
    inkTo: Float32Array;
    ab: Float32Array;
    abAt: Float32Array;
    there: Uint8Array;
    tex: Float32Array;
    tCells: WebGLTexture;
    tHigh: WebGLTexture;
    high: WebGLFramebuffer;
    tRelief: [WebGLTexture, WebGLTexture];
    luma: {
      t: [WebGLTexture, WebGLTexture];
      f: [WebGLFramebuffer, WebGLFramebuffer];
      i: number;
      on: boolean;
    };
  }
  let bed: Bed | undefined;
  const tPic = [0, 1].map(() => {
    const t = tex(gl, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
    return t;
  }) as [WebGLTexture, WebGLTexture];
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const picture = (i: 0 | 1, face: HTMLCanvasElement): void => {
    put(tPic[i], face, true);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    if (aniso)
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  const byteTex = (
    w: number,
    h: number,
    data: Uint8Array | null,
  ): WebGLTexture => {
    const t = tex(gl, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
    return t;
  };
  const target = (t: WebGLTexture): WebGLFramebuffer => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      0,
    );
    return f;
  };
  const flat = document.createElement("canvas");
  /** The picture at a pixel a block, cropped to the bed. */
  const tiny = (
    face: HTMLCanvasElement,
    w: number,
    h: number,
  ): Uint8ClampedArray => {
    flat.width = w;
    flat.height = h;
    const pen = flat.getContext("2d", { willReadFrequently: true })!;
    pen.imageSmoothingQuality = "high";
    pen.clearRect(0, 0, w, h);
    pen.drawImage(face, 0, 0, w, h);
    return pen.getImageData(0, 0, w, h).data;
  };

  let thing: Thing | undefined;
  let after: Thing | undefined;
  let tall = 5;

  /** Letters with enough to them to stand on a block of their own. */
  const pool: number[] = [];
  const rest: number[] = [];
  ext.forEach(([w, h], j) => (Math.max(w, h) > 0.14 ? pool : rest).push(j));

  /* The outlines change when the reader brings characters of their own. */
  let drawn = -1;
  const outlines = (): void => {
    if (drawn === shapes!.version) return;
    drawn = shapes!.version;
    gl.bindTexture(gl.TEXTURE_2D, tField);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      shapes!.size,
      shapes!.data.length / shapes!.size,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      shapes!.data,
    );
  };
  outlines();

  const lay = (t: Thing, full: boolean): Bed => {
    const small = vw < 700;
    const aspect = clamp(t.face.width / t.face.height, 0.12, 12);
    const W = vw * (small ? 0.92 : 0.76);
    const H = vh * (small ? 0.66 : 0.84);
    const w = Math.min(W, H * aspect);
    const h = w / aspect;
    const goal = Math.max(
      LEAST,
      Math.sqrt((w * h) / (small ? BED_SMALL : BED)),
    );
    const cols = t.shape?.cols ?? Math.max(4, Math.round(w / goal));
    const rows = t.shape?.rows ?? Math.max(3, Math.round(h / goal));
    const n = cols * rows;
    const { high, there } =
      t.shape ??
      (t.moves
        ? { high: new Float32Array(n), there: new Uint8Array(n).fill(1) }
        : relief(tiny(t.face, cols, rows), cols, rows, t.flat));
    if (full) there.fill(1);
    const cell = w / cols;
    /* As deep as it is wide, more or less, whatever the size of a block. */
    tall = clamp((Math.min(w, h) * 0.115) / cell, 2.5, 9);
    /* A name stands as tall as the thing it belongs to is heavy: a byte is a
       coin, a gigabyte is a wall. */
    if (t.shape) tall = t.shape.tall;
    if (t.flat) tall = clamp(1.5 + 1.15 * Math.log10(1 + t.weight), 1.5, 11.5);
    const cells: number[] = [];
    for (let i = 0; i < n; i++) if (there[i]) cells.push(i);
    const count = cells.length + rest.length;
    let own: Int16Array | undefined;
    if (t.says) {
      /* Their words in their place, over and over, and his where they stop to
         breathe. */
      const face = `400 $ ${getComputedStyle(document.body).fontFamily}`;
      const known = new Map<string, number>();
      own = new Int16Array(count).fill(-1);
      const chars = [...t.says];
      for (let i = 0; i < cells.length; i++) {
        const ch = chars[i % chars.length]!;
        if (!ch.trim()) continue;
        let slot = known.get(ch);
        if (slot === undefined) {
          if (known.size > 220) continue;
          slot = shapes!.glyph(`normal ${face}`, ch).slot;
          const [w_, h_] = extent(shapes!, slot);
          if (Math.max(w_, h_) < 0.1) slot = -1;
          known.set(ch, slot);
        }
        own[i] = slot;
      }
      outlines();
    }
    const tCells = tex(gl, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      cols,
      rows,
      0,
      gl.RGBA,
      gl.FLOAT,
      null,
    );
    const tHigh = byteTex(cols, rows, null);
    const lumas = [0, 1].map(() =>
      byteTex(cols, rows, new Uint8Array(n * 4)),
    ) as [WebGLTexture, WebGLTexture];
    return {
      cols,
      rows,
      cell,
      whole: cells.length === n,
      n: count,
      to: Int32Array.from({ length: count }, (_, i) =>
        i < cells.length
          ? cells[i]!
          : cells[Math.floor(Math.random() * cells.length)]!,
      ),
      from: Int32Array.from({ length: count }, (_, i) =>
        i < cells.length ? pool[i % pool.length]! : rest[i - cells.length]!,
      ),
      way: new Float32Array(count * 8),
      first: new Int32Array(N).fill(-1),
      landed: new Uint8Array(count),
      slot: own,
      give: new Float32Array(n),
      giveV: new Float32Array(n),
      h: new Float32Array(n),
      v: new Float32Array(n),
      up: new Float32Array(n),
      upTo: new Float32Array(n),
      ink: new Float32Array(n),
      inkTo: new Float32Array(n),
      ab: new Float32Array(n),
      abAt: new Float32Array(n),
      there,
      tex: new Float32Array(n * 4),
      tCells,
      tHigh,
      high: target(tHigh),
      tRelief: [
        byteTex(cols, rows, pack16(high)),
        byteTex(cols, rows, new Uint8Array(n * 4)),
      ],
      luma: {
        t: lumas,
        f: lumas.map((t_) => target(t_)) as [
          WebGLFramebuffer,
          WebGLFramebuffer,
        ],
        i: 0,
        on: false,
      },
    };
  };

  /* ---- time, the lamp and the camera ---- */
  type Act = Stage["act"];
  let act: Act = "near";
  let t = 0;
  let clock = 0;
  let over = false;
  let calm = false;
  let landedAt = 2.6;
  let homeAt = 1.7;
  /** When the next picture will be all the way in, or 0. */
  let turning = 0;
  let hit = false;
  const D = Math.max(vw, vh) * 1.12;
  const lamp = {
    x: new Heavy(at.x, 11),
    y: new Heavy(at.y, 11),
    z: new Heavy(70, 7),
  };
  const glow = LAMPS[kind].map((v) => new Heavy(v, 4)) as [Heavy, Heavy, Heavy];
  const far = new Heavy(Math.max(vw, vh) * 0.2, 4);
  const power = new Heavy(0, 7);
  const dim = new Heavy(0, 7);
  const room = new Heavy(1, 6);
  const tilt = new Heavy(0, 4.5);
  const turn = new Heavy(0, 4.5);
  const sink = new Heavy(0, 5);
  let jolt = 0;
  let joltV = 0;
  const hand = {
    x: at.x,
    y: at.y,
    on: true,
    down: false,
    quiet: 0,
    seen: false,
  };
  let press = 0;
  /** The hand is being thrown about: the shutter opens for that too. */
  let rush = 0;
  /* The bed: where it is and how large. */
  const g = { x: at.x, y: at.y, z: 0, s: 1, a: 0 };
  const start = { x: at.x, y: at.y, s: 1, a: 0 };
  let rot = new Float32Array(9);
  const cam = [0, 0, 0];
  const aim = (): void => {
    const cx = Math.cos(tilt.x);
    const sx = Math.sin(tilt.x);
    const cy = Math.cos(turn.x);
    const sy = Math.sin(turn.x);
    /* Rows: across, down, towards the reader. */
    const m = [
      [cy, sx * sy, cx * sy],
      [0, cx, -sx],
      [-sy, sx * cy, cx * cy],
    ] as const;
    rot = Float32Array.from([
      m[0][0],
      m[1][0],
      m[2][0],
      m[0][1],
      m[1][1],
      m[2][1],
      m[0][2],
      m[1][2],
      m[2][2],
    ]);
    const back = D + sink.x + jolt;
    cam[0] = vw / 2 + m[2][0] * back;
    cam[1] = vh / 2 + m[2][1] * back;
    cam[2] = m[2][2] * back;
  };
  /** The point `z` off the paper that is under a place on the screen. */
  const under = (x: number, y: number, z: number): [number, number] => {
    const v = [x - vw / 2, y - vh / 2, -D];
    const d = [0, 1, 2].map(
      (k) =>
        rot[k * 3]! * v[0]! + rot[k * 3 + 1]! * v[1]! + rot[k * 3 + 2]! * v[2]!,
    );
    const k = (z - cam[2]!) / Math.min(d[2]!, -1e-3);
    return [cam[0]! + d[0]! * k, cam[1]! + d[1]! * k];
  };

  /* ---- the letters lean ---- */
  /** The space under what is held: a circle, then the sheet's own shape. */
  const gap = { w: 58, h: 58, round: 1, pull: 0 };
  const lean = (dt: number): void => {
    const hx = lamp.x.x;
    const hy = lamp.y.x;
    const wide = Math.max(150, Math.min(vw, vh) * 0.34);
    const ca = Math.cos(g.a);
    const sa = Math.sin(g.a);
    for (let j = 0; j < N; j++) {
      const l = letters[j]!;
      const b = j * 10;
      const dx = l.x - hx;
      const dy = l.y - hy;
      const d = Math.hypot(dx, dy) + 1e-3;
      let tx = 0;
      let ty = 0;
      let tz = 0;
      let ax = 0;
      let ay = 0;
      if (gap.pull > 0.001) {
        const rx = ca * dx + sa * dy;
        const ry = ca * dy - sa * dx;
        const k = gap.round
          ? d / gap.w
          : Math.max(Math.abs(rx) / gap.w, Math.abs(ry) / gap.h, 0.02);
        if (k < 1.7) {
          const push = (1 + 0.412 * k) / k - 1;
          tx += dx * push;
          ty += dy * push;
        }
        const w = Math.exp(-(d * d) / (wide * wide));
        /* It stands up to look, and comes a little of the way. */
        const s = 0.5 + 0.5 * Math.sin(clock * 2.1 + j * 1.7);
        const a = 1.12 * w * (0.86 + 0.14 * s) * gap.pull;
        ax = (-dx / d) * a;
        ay = (-dy / d) * a;
        const come = k < 1 ? 0 : 15 * w * Math.min(1, (k - 1) * 1.4);
        tx = (tx - (dx / d) * come) * gap.pull;
        ty = (ty - (dy / d) * come) * gap.pull;
        tz = Math.sin(a) * l.size * 0.42 + 9 * w * w * gap.pull * s;
      }
      const at_ = knock[j * 2]!;
      if (at_ >= 0 && t >= at_) {
        const p = knock[j * 2 + 1]!;
        body[b + 5] = body[b + 5]! + 430 * p;
        body[b + 3] = body[b + 3]! + (dx / d) * 330 * p;
        body[b + 4] = body[b + 4]! + (dy / d) * 330 * p;
        body[b + 8] = body[b + 8]! + (dx / d) * 11 * p;
        body[b + 9] = body[b + 9]! + (dy / d) * 11 * p;
        knock[j * 2] = -1;
      }
      const kp = 95 + (j % 7) * 9;
      const kd = 13 + (j % 5);
      for (const [k, goal] of [
        [0, tx],
        [1, ty],
        [2, tz],
      ] as const) {
        const v =
          body[b + 3 + k]! +
          ((goal - body[b + k]!) * kp - body[b + 3 + k]! * kd) * dt;
        body[b + 3 + k] = v;
        body[b + k] = body[b + k]! + v * dt;
      }
      if (body[b + 2]! < 0) {
        body[b + 2] = 0;
        body[b + 5] = Math.abs(body[b + 5]!) * 0.25;
      }
      for (const [k, goal] of [
        [0, ax],
        [1, ay],
      ] as const) {
        const v =
          body[b + 8 + k]! +
          ((goal - body[b + 6 + k]!) * kp - body[b + 8 + k]! * kd) * dt;
        body[b + 8 + k] = v;
        body[b + 6 + k] = clamp(body[b + 6 + k]! + v * dt, -1.5, 1.5);
      }
    }
  };

  const send = (
    o: number,
    x: number,
    y: number,
    z: number,
    em: number,
    q0: number,
    q1: number,
    q2: number,
    q3: number,
    j: number,
    thick: number,
    bold: number,
    pic: number,
    on: number,
    cx: number,
    cy: number,
    slot = letters[j]!.slot,
    e = ext[j]!,
  ): void => {
    const l = letters[j]!;
    const d = things;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = em;
    d[o + 4] = q0;
    d[o + 5] = q1;
    d[o + 6] = q2;
    d[o + 7] = q3;
    d[o + 8] = slot;
    d[o + 9] = thick;
    d[o + 10] = bold;
    d[o + 11] = pic;
    d[o + 12] = l.color[0];
    d[o + 13] = l.color[1];
    d[o + 14] = l.color[2];
    d[o + 15] = on;
    d[o + 16] = cx;
    d[o + 17] = cy;
    d[o + 18] = e[0];
    d[o + 19] = e[1];
  };

  /* ---- the way over ---- */
  /* start, span, arc, swirl, spin axis angle, turns, seed, size on the block */
  const W = 8;
  const plan = (b: Bed, homeward: boolean): void => {
    const small = vw < 700;
    const span = Math.hypot(vw, vh);
    let last = 0;
    left.fill(0);
    for (let i = 0; i < b.n; i++) {
      const j = b.from[i]!;
      const l = letters[j]!;
      const c = b.to[i]!;
      const r = Math.random();
      const copy = Math.floor(i / pool.length);
      const o = i * W;
      let from: number;
      let long: number;
      if (homeward) {
        const cx = ((c % b.cols) + 0.5) / b.cols - 0.5;
        const cy = (Math.floor(c / b.cols) + 0.5) / b.rows - 0.5;
        from = 0.02 + 0.42 * Math.hypot(cx, cy) + 0.22 * r;
        long = 0.8 + 0.3 * Math.random();
      } else {
        const d = Math.hypot(l.x - start.x, l.y - start.y) / span;
        from = LEAVE + 0.62 * d + 0.3 * r * r + 0.05 * copy;
        long = 0.95 + 0.45 * Math.random();
      }
      last = Math.max(last, from + long);
      left[j] = Math.max(left[j]!, from);
      const e =
        b.slot && b.slot[i]! >= 0 ? extent(shapes!, b.slot[i]!) : ext[j]!;
      b.way[o] = from;
      b.way[o + 1] = long;
      b.way[o + 2] = (70 + 190 * Math.random()) * (small ? 0.7 : 1);
      b.way[o + 3] = (Math.random() - 0.5) * 260 * (small ? 0.6 : 1);
      b.way[o + 4] = Math.random() * Math.PI * 2;
      b.way[o + 5] =
        (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.8 ? 1 : 2);
      b.way[o + 6] = Math.random();
      b.way[o + 7] = i < b.n - rest.length ? 0.37 / Math.max(e[0], e[1]) : 0;
    }
    if (homeward) homeAt = last + 0.05;
    else landedAt = last + 0.02;
  };

  const fly = (b: Bed): boolean => {
    const homeward = act === "home";
    const { cols, rows, cell } = b;
    const s = g.s;
    const ca = Math.cos(g.a);
    const sa = Math.sin(g.a);
    let moving = act === "take" || homeward;
    for (let i = 0; i < b.n; i++) {
      const o = i * W;
      const p = act === "play" ? 1 : clamp((t - b.way[o]!) / b.way[o + 1]!);
      const at_ = i * F;
      const seated = homeward ? p <= 0 : p >= 1;
      const j = b.from[i]!;
      if (homeward ? p >= 1 : p <= 0) {
        things[at_ + 3] = 0;
        if (homeward) shown[j] = 1;
        continue;
      }
      if (!homeward) shown[j] = t < left[j]! ? 1 : 0;
      const c = b.to[i]!;
      const cx = c % cols;
      const cy = Math.floor(c / cols);
      const e = homeward ? 1 - ease(p) : ease(p);
      const u_ = (cx + 0.5 - cols / 2) * cell * s;
      const v_ = (cy + 0.5 - rows / 2) * cell * s;
      const bx = g.x + ca * u_ - sa * v_;
      const by = g.y + sa * u_ + ca * v_;
      const l = letters[j]!;
      const k = j * 10;
      const ax = l.x + (homeward ? 0 : body[k]!);
      const ay = l.y + (homeward ? 0 : body[k + 1]!);
      const az = homeward ? 0 : body[k + 2]!;
      const arc = Math.sin(Math.PI * e);
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) + 1;
      const side = b.way[o + 3]! * arc;
      const emB = b.way[o + 7]! * cell * s * 2;
      const em = mix(l.size, emB, smooth(0.25, 1, e)) * (1 + 0.25 * arc);
      const z = mix(az, g.z, e) + arc * b.way[o + 2]!;
      /* Whole turns, about an axis in the paper, so it starts and ends flat. */
      const a =
        Math.PI * b.way[o + 5]! * smooth(0.02, 0.98, e) * (calm ? 0 : 1);
      const sn = Math.sin(a);
      let q0 = Math.cos(b.way[o + 4]!) * sn;
      let q1 = Math.sin(b.way[o + 4]!) * sn;
      let q2 = 0;
      let q3 = Math.cos(a);
      if (!homeward && e < 0.5) {
        /* It leaves from however it was standing. */
        const w = 1 - smooth(0, 0.5, e);
        const lx = body[k + 6]! * w;
        const ly = body[k + 7]! * w;
        const la = Math.hypot(lx, ly);
        if (la > 0.01) {
          const h = Math.sin(la / 2) / la;
          const c0 = -ly * h;
          const c1 = lx * h;
          const c3 = Math.cos(la / 2);
          const n0 = q3 * c0 + q0 * c3 - q2 * c1;
          const n1 = q3 * c1 + q1 * c3 + q2 * c0;
          const n2 = q0 * c1 - q1 * c0 + q2 * c3;
          const n3 = q3 * c3 - q0 * c0 - q1 * c1;
          q0 = n0;
          q1 = n1;
          q2 = n2;
          q3 = n3;
        }
      }
      if (g.a) {
        const h = (g.a / 2) * e;
        const c3 = Math.cos(h);
        const c2 = Math.sin(h);
        const n0 = q0 * c3 - q1 * c2;
        const n1 = q1 * c3 + q0 * c2;
        const n2 = q2 * c3 + q3 * c2;
        const n3 = q3 * c3 - q2 * c2;
        q0 = n0;
        q1 = n1;
        q2 = n2;
        q3 = n3;
      }
      /* It turns into the reader's character on edge, where nobody can see. */
      const own = b.slot?.[i] ?? -1;
      const theirs = own >= 0 && e > 0.5;
      const off = smooth(0, 0.12, e);
      const thick = mix(l.size * 0.2 * off, cell * s * 0.24, e);
      send(
        at_,
        ax + dx * e - (dy / len) * side,
        ay + dy * e + (dx / len) * side,
        z,
        em,
        q0,
        q1,
        q2,
        q3,
        j,
        thick,
        0.055 * e,
        homeward ? smooth(0.1, 0.62, e) : smooth(0.02, 0.2, e),
        seated ? 1 : smooth(0.9, 1, e),
        cx,
        cy,
        theirs ? own : undefined,
        theirs ? extent(shapes!, own) : undefined,
      );
      if (homeward) {
        if (!b.landed[i]) continue;
        if (p > 0) {
          b.landed[i] = 0;
          b.inkTo[c] = 0;
        }
      } else if (seated && !b.landed[i]) {
        b.landed[i] = 1;
        if (b.way[o + 7]) {
          b.upTo[c] = 1;
          if (!calm) b.v[c] = b.v[c]! - 16;
        }
      }
    }
    live = b.n;
    return moving;
  };

  /** Letters still on the page: print, or up on their feet. */
  const stand = (): void => {
    let n = 0;
    const from =
      bed && (act === "take" || act === "home" || act === "play") ? bed.n : 0;
    for (let j = 0; j < N; j++) {
      const b = j * 10;
      const busy =
        Math.abs(body[b]!) +
        Math.abs(body[b + 1]!) +
        body[b + 2]! +
        8 * (Math.abs(body[b + 6]!) + Math.abs(body[b + 7]!));
      const up = act === "home" ? 0 : clamp(busy / 1.6);
      printData[j * 12 + 2] = shown[j]! * (1 - clamp(up * 3));
      if (up <= 0 || !shown[j]) continue;
      const l = letters[j]!;
      const lx = body[b + 6]!;
      const ly = body[b + 7]!;
      const la = Math.hypot(lx, ly) + 1e-6;
      const h = Math.sin(la / 2) / la;
      send(
        (from + n++) * F,
        l.x + body[b]!,
        l.y + body[b + 1]!,
        body[b + 2]!,
        l.size,
        -ly * h,
        lx * h,
        0,
        Math.cos(la / 2),
        j,
        l.size * 0.2 * up,
        0.012 * up,
        0,
        0,
        0,
        0,
      );
    }
    live = from + n;
  };

  /* ---- the bed gives ---- */
  const spring = (b: Bed, dt: number): void => {
    const { cols, rows, h, v, give, giveV, up, upTo, ink, inkTo, ab, abAt } = b;
    const K = 46;
    const C = 5.2;
    const T = 110;
    let px = -99;
    let py = -99;
    let on = 0;
    if (act === "play" && hand.on && hand.seen && !calm) {
      const [wx, wy] = under(hand.x, hand.y, (tall * 0.5 + FLOOR) * b.cell);
      px = (wx - g.x) / b.cell + cols / 2;
      py = (wy - g.y) / b.cell + rows / 2;
      on = 1;
    }
    /* A hand going over it: the blocks bow to the floor under the hand and
       crowd up round it. Pressed, they go right down, and it is a wider hand. */
    const R = (4.4 + press * 3.6) * Math.max(0.7, Math.min(cols, rows) / 70);
    const deep = 0.6 + press * 0.38;
    const steps = Math.max(1, Math.round(dt * 120));
    const q = dt / steps;
    for (let k = 0; k < steps; k++) {
      for (let y = 0, i = 0; y < rows; y++)
        for (let x = 0; x < cols; x++, i++) {
          const c = h[i]!;
          const near =
            (x ? h[i - 1]! : c) +
            (x < cols - 1 ? h[i + 1]! : c) +
            (y ? h[i - cols]! : c) +
            (y < rows - 1 ? h[i + cols]! : c) -
            4 * c;
          let bow = 0;
          let rim = 0;
          if (on) {
            const dx = x + 0.5 - px;
            const dy = y + 0.5 - py;
            const d2 = dx * dx + dy * dy;
            if (d2 < R * R * 7) {
              bow = deep * Math.exp(-(d2 * d2) / (R * R * R * R));
              const r = Math.sqrt(d2) / R - 1.55;
              rim = (0.9 + 1.5 * press) * Math.exp(-r * r * 9);
            }
          }
          v[i] =
            v[i]! +
            ((rim ? 120 * (rim - c) : -K * c) - C * v[i]! + T * near) * q;
          giveV[i] = giveV[i]! + (150 * (bow - give[i]!) - 17 * giveV[i]!) * q;
        }
      for (let i = 0; i < h.length; i++) {
        h[i] = clamp(h[i]! + v[i]! * q, -9, 6);
        give[i] = give[i]! + giveV[i]! * q;
      }
    }
    if (turning && clock >= turning) {
      turning = 0;
      tPic.reverse();
      b.tRelief.reverse();
      ab.fill(0);
      abAt.fill(0);
    }
    const quick = 1 - Math.exp(-dt * (act === "home" ? 9 : 6));
    /* Going home the colour stays in the paper a while after its letter. */
    const soak = 1 - Math.exp(-dt * 2.6);
    const dry = act === "home" ? 1 - smooth(homeAt * 0.5, homeAt * 0.9, t) : 1;
    for (let i = 0; i < h.length; i++) {
      up[i] = up[i]! + (upTo[i]! - up[i]!) * quick;
      ink[i] = ink[i]! + (inkTo[i]! - ink[i]!) * soak;
      if (abAt[i]! > 0 && clock >= abAt[i]!) {
        if (!ab[i] && !calm) v[i] = v[i]! - 26;
        ab[i] = Math.min(1, ab[i]! + dt * 2.6);
      }
      const o = i * 4;
      b.tex[o] = h[i]! * Math.min(1, up[i]! * 1.5);
      b.tex[o + 1] = up[i]! * clamp(1 - give[i]!, 0.02, 1.3);
      b.tex[o + 2] = b.there[i] && ink[i]! * dry > 0.01 ? ink[i]! * dry : 0;
      b.tex[o + 3] = ab[i]!;
    }
  };

  /* ---- a step ---- */
  const step = (dt: number): void => {
    clock += dt;
    t += dt;
    hand.quiet += dt;
    press += ((hand.down ? 1 : 0) - press) * (1 - Math.exp(-dt * 10));
    joltV += (-160 * jolt - 15 * joltV) * dt;
    jolt += joltV * dt;
    const big = Math.max(vw, vh);
    const b = bed;

    let lx = hand.x;
    let ly = hand.y;
    let lz = 62;
    let way = 1;
    let goalTilt = 0;
    let goalTurn = 0;
    let goalSink = 0;
    let goalRoom = light ? 0.74 : 0.34;
    let goalDim = 1;
    let goalFar = big * 0.17;
    let goalPower = light ? 1.25 : 9;
    let colour: readonly number[] = LAMPS[kind];

    if (act === "back") {
      gap.pull *= Math.exp(-dt * 9);
      goalDim = 0;
      goalPower = 0;
      goalRoom = 1;
    } else gap.pull += (1 - gap.pull) * (1 - Math.exp(-dt * 9));

    if (b && act !== "near" && act !== "back") {
      const size_ = Math.min(b.cols, b.rows) * b.cell;
      colour = HAND;
      goalFar = Math.max(b.cols, b.rows) * b.cell * 0.6;
      goalPower = light ? 1.0 : 2.3;
      goalRoom = light ? 0.78 : 0.42;
      lz = tall * b.cell + size_ * 0.2 + 46;
      if (thing?.shape && light) {
        /* Porcelain in a bright room, or every wave would be a shutter. */
        goalPower = 0.34;
        goalRoom = 0.96;
        lz += 90;
      }
      const open = act === "take" ? smooth(OPEN[0], OPEN[1], t) : 1;
      if (act === "take") {
        const f = clamp(t / FALL);
        g.z = calm ? 0 : 170 * (1 - f * f);
        g.x = mix(start.x, vw / 2, open);
        g.y = mix(start.y, vh / 2, open);
        g.s = mix(start.s, 1, open);
        g.a = start.a * (1 - open);
        gap.w = (b.cols * b.cell * g.s) / 2 + 14;
        gap.h = (b.rows * b.cell * g.s) / 2 + 14;
        gap.round = 0;
        /* The letters lean to it until they are asked to come. */
        gap.pull = Math.min(gap.pull, 1 - smooth(FALL, 1.2, t));
        lx = mix(start.x, hand.seen ? hand.x : vw * 0.3, open);
        ly = mix(start.y - 40, hand.seen ? hand.y : vh * 0.3, open);
        lz = mix(200, lz, open);
        if (f >= 1 && !hit) {
          hit = true;
          /* What has a sound of its own is let speak. */
          if (thing?.begin) thing.begin();
          else if (!calm) {
            const ticks: Tick[] = [];
            for (let i = 0; i < b.n; i += Math.ceil(b.n / 380))
              ticks.push([
                b.way[i * W]! + b.way[i * W + 1]! - FALL,
                ((b.to[i]! % b.cols) + 0.5) / b.cols,
              ]);
            thump(thing?.weight ?? 0, g.x / vw, ticks);
          }
          const m = clamp(
            0.35 + Math.log10(1 + (thing?.weight ?? 0)) / 9,
            0.3,
            1.25,
          );
          if (!calm) {
            joltV = 260 * m;
            for (let j = 0; j < N; j++) {
              const l = letters[j]!;
              const d = Math.max(
                0,
                Math.hypot(l.x - g.x, l.y - g.y) - (gap.w + gap.h) / 2,
              );
              knock[j * 2] = t + d / 1500;
              knock[j * 2 + 1] =
                m * Math.exp(-d / 330) * (0.7 + 0.6 * Math.random());
            }
          }
        }
        if (t >= landedAt && open >= 1) {
          act = "play";
          t = 0;
        }
      }
      if (
        act === "play" &&
        (!hand.on || !hand.seen || hand.quiet > 3.5) &&
        !calm
      ) {
        /* Nobody is holding the lamp, so it looks round by itself. */
        const w = hand.seen ? smooth(3.5, 6, hand.quiet) : 1;
        const a = clock * 0.55;
        lx = mix(lx, vw / 2 + Math.cos(a) * b.cols * b.cell * 0.42, w);
        ly = mix(ly, vh / 2 + Math.sin(a * 1.3) * b.rows * b.cell * 0.4, w);
      }
      const nx = clamp((lx / vw) * 2 - 1, -1, 1);
      const ny = clamp((ly / vh) * 2 - 1, -1, 1);
      if (act === "home") {
        const w = 1 - smooth(0.05, homeAt * 0.7, t);
        goalTilt = 0;
        goalDim = t > homeAt * 0.5 ? 0 : 1;
        way = w;
        if (t > homeAt * 0.5) goalRoom = 1;
      } else if (!calm) {
        goalTilt = (0.5 - 0.2 * ny) * open;
        goalTurn = 0.34 * nx * open;
        goalSink = -0.02 * D * open;
      }
    }
    /* The picture is over the paper, so the lamp is found up there too. */
    aim();
    const [px, py] =
      act === "play"
        ? under(lx, ly, b ? (tall * 0.5 + FLOOR) * b.cell : 0)
        : [lx, ly];
    lamp.x.to(px, dt);
    lamp.y.to(py, dt);
    lamp.z.to(lz, dt);
    rush = Math.max(
      smooth(450, 1500, Math.hypot(lamp.x.v, lamp.y.v)),
      rush * Math.exp(-dt / 0.3),
    );
    for (const k of [0, 1, 2] as const) glow[k].to(colour[k]!, dt);
    far.to(goalFar, dt);
    power.to(goalPower * way, dt);
    dim.to(goalDim, dt);
    room.to(goalRoom, dt);
    tilt.to(goalTilt, dt);
    turn.to(goalTurn, dt);
    sink.to(goalSink, dt);
    if (act === "home") {
      /* It has to be the page by the time the last letter is in. */
      const w = smooth(homeAt * 0.55, homeAt * 0.96, t);
      tilt.x *= 1 - w;
      turn.x *= 1 - w;
      sink.x *= 1 - w;
      dim.x *= 1 - w;
      jolt *= 1 - w;
    }
    aim();

    if (act === "near" || act === "back" || act === "take") {
      if (act === "take") {
        /* They lean towards the thing, wherever its lamp has got to. */
        const { x, y } = lamp;
        const keep = [x.x, y.x];
        x.x = g.x;
        y.x = g.y;
        lean(dt);
        [x.x, y.x] = keep as [number, number];
      } else lean(dt);
    }
    if (b && act !== "near" && act !== "back") spring(b, dt);
    if (act === "back" && dim.x < 0.004) {
      let still_ = 0;
      for (let k = 0; k < body.length; k++)
        still_ = Math.max(
          still_,
          Math.abs(body[k]!) * (k % 10 > 2 && k % 10 < 6 ? 0.05 : 1),
        );
      if (still_ < 0.25 || t > 1.6) end();
    }
    if (act === "home" && t >= homeAt) end();
  };

  /* ---- a picture ---- */
  const bind = (
    p: WebGLProgram,
    name: string,
    unit: number,
    x: WebGLTexture,
  ): void => {
    const loc = u(p, name);
    if (!loc) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.uniform1i(loc, unit);
  };
  const blank = byteTex(1, 1, new Uint8Array(4));
  const use = (name: string): WebGLProgram => {
    const p = progs[name]!;
    gl.useProgram(p);
    const b = act === "near" || act === "back" ? undefined : bed;
    gl.uniform2f(u(p, "uView"), vw, vh);
    gl.uniformMatrix3fv(u(p, "uRot"), false, rot);
    gl.uniform2f(u(p, "uLens"), D, sink.x + jolt);
    gl.uniform3f(u(p, "uCam"), cam[0]!, cam[1]!, cam[2]!);
    gl.uniform4f(u(p, "uGrid"), g.x, g.y, g.z, b ? b.cell * g.s : 0);
    gl.uniform2f(u(p, "uTurn"), Math.cos(g.a), Math.sin(g.a));
    gl.uniform2i(u(p, "uCount"), b?.cols ?? 0, b?.rows ?? 0);
    gl.uniform3f(u(p, "uLamp"), lamp.x.x, lamp.y.x, lamp.z.x);
    gl.uniform4f(
      u(p, "uGlow"),
      glow[0].x * power.x,
      glow[1].x * power.x,
      glow[2].x * power.x,
      far.x,
    );
    gl.uniform2f(u(p, "uRoom"), room.x, clamp(dim.x));
    gl.uniform3f(u(p, "uPaper"), paper[0], paper[1], paper[2]);
    const a = thing?.shape?.aura;
    const k = b && a ? clamp(dim.x) * (light ? 0.5 : 1) : 0;
    gl.uniform4f(
      u(p, "uAura"),
      k * (a?.[0] ?? 0),
      k * (a?.[1] ?? 0),
      k * (a?.[2] ?? 0),
      a ? 1 : 0,
    );
    /* Dark paper drinks a lamp whole; this one has a little tooth to it. */
    if (light) gl.uniform3f(u(p, "uStage"), 0.93, 0.93, 0.93);
    else gl.uniform3f(u(p, "uStage"), 0.016, 0.0155, 0.017);
    bind(p, "uHigh", 0, b?.tHigh ?? blank);
    bind(p, "uCells", 1, b?.tCells ?? blank);
    bind(p, "uField", 2, tField);
    bind(p, "uPicA", 3, tPic[0]);
    bind(p, "uPicB", 4, tPic[1]);
    bind(p, "uPrint", 5, tPrint);
    bind(p, "uRaster", 6, tRaster);
    bind(p, "uReel", 7, b?.luma.t[b.luma.i] ?? blank);
    gl.uniform1f(u(p, "uMoves"), b?.luma.on ? 1 : 0);
    return p;
  };

  const heights = (b: Bed, dt: number): void => {
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(none);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, b.tCells);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      b.cols,
      b.rows,
      gl.RGBA,
      gl.FLOAT,
      b.tex,
    );
    gl.viewport(0, 0, b.cols, b.rows);
    if (thing?.shape) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, b.tRelief[0]);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        b.cols,
        b.rows,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pack16(thing.shape.high),
      );
    } else if (thing?.moves) {
      const p = progs.luma!;
      const l = b.luma;
      gl.useProgram(p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.f[1 - l.i]!);
      bind(p, "uPic", 0, tPic[0]);
      bind(p, "uPrev", 1, l.t[l.i]!);
      gl.uniform3f(u(p, "uKeep"), Math.exp(-dt / 0.085), l.on ? 1 : 0, dt);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      l.i = 1 - l.i;
      l.on = true;
    }
    const p = progs.height!;
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.high);
    bind(p, "uReliefA", 0, b.luma.on ? b.luma.t[b.luma.i]! : b.tRelief[0]);
    bind(p, "uReliefB", 1, b.tRelief[1]);
    bind(p, "uCells", 2, b.tCells);
    /* Going home it all goes down together: block by block, every one would
       throw its shadow on the next. */
    const k = act === "home" ? 1 - smooth(0, homeAt * 0.34, t) : 1;
    gl.uniform2f(u(p, "uLift"), tall * k, FLOOR * k);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const draw = (dt: number): void => {
    const b = act === "near" || act === "back" ? undefined : bed;
    if (b) heights(b, dt);
    gl.bindFramebuffer(gl.FRAMEBUFFER, wet);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    const ground = (): void => {
      const p = use("ground");
      const s = b ? 1 : 0;
      gl.uniform4f(
        u(p, "uSlab"),
        ((b?.cols ?? 0) * (b?.cell ?? 0) * g.s) / 2,
        ((b?.rows ?? 0) * (b?.cell ?? 0) * g.s) / 2,
        g.z,
        s *
          (b?.whole ? 0.75 : 0) *
          (act === "take" ? 1 - smooth(OPEN[0], OPEN[1], t) : 0),
      );
      gl.bindVertexArray(none);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    /* Printed letters lie on the paper, so it goes down first; once there are
       none it goes last, and only where it shows. */
    const bare_ = act === "play";
    if (!bare_) ground();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!bare_) {
      const p = use("print");
      gl.uniform1f(u(p, "uScale"), print);
      gl.bindBuffer(gl.ARRAY_BUFFER, printBuf);
      gl.bufferData(gl.ARRAY_BUFFER, printData, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(printVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N);
    }
    if (live && fresh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, thingBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        things.subarray(0, live * F),
        gl.DYNAMIC_DRAW,
      );
      fresh = !bare_;
    }
    if (live && !bare_) {
      const p = use("shade");
      gl.uniform1f(u(p, "uDark"), (light ? 0.45 : 0.8) * clamp(dim.x));
      gl.bindVertexArray(thingVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, live);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (b) {
      const p = use("block");
      const open =
        act === "take"
          ? smooth(OPEN[0] + 0.1, OPEN[1], t)
          : act === "home"
            ? 1 - smooth(0.3, homeAt * 0.8, t)
            : 1;
      /* Going home they close up as they go down, or the seams draw a grid. */
      const apart = act === "home" ? 1 - smooth(0, homeAt * 0.34, t) : open;
      gl.uniform1f(u(p, "uSnug"), mix(1.002, 0.93, apart));
      gl.uniform2f(u(p, "uFace"), light ? 0.6 : 0.42, open);
      gl.bindVertexArray(none);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, b.cols * b.rows);
    }
    if (live) {
      const p = use("letter");
      gl.uniform1f(u(p, "uPx"), 1 / scale);
      gl.uniform1f(
        u(p, "uUnder"),
        act === "home"
          ? light
            ? 0.66
            : 0.5
          : mix(1, light ? 0.78 : 0.64, smooth(OPEN[0] + 0.1, OPEN[1], t)),
      );
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(thingVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, live);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
    if (bare_) ground();
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, wet);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dry);
    gl.blitFramebuffer(
      0,
      0,
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
      gl.COLOR_ATTACHMENT0,
      gl.DEPTH_ATTACHMENT,
    ]);
    gl.bindVertexArray(none);
    /* Open from the start, or a striped thing would strobe on its way down. It
       lies still once it has hit, so it is sharp again before anybody comes. */
    const slow =
      act === "take"
        ? 1 - smooth(landedAt - 0.9, landedAt, t)
        : act === "home"
          ? smooth(0, 0.1, t) * (1 - smooth(homeAt * 0.72, homeAt * 0.94, t))
          : rush * clamp(dim.x * 3);
    let from = tDry;
    if (slow > 0.01 && !calm) {
      if (!trail.t.length)
        for (let k = 0; k < 2; k++) {
          const t_ = tex(gl, gl.NEAREST);
          gl.texStorage2D(
            gl.TEXTURE_2D,
            1,
            gl.RGB10_A2,
            canvas.width,
            canvas.height,
          );
          trail.t.push(t_);
          trail.f.push(target(t_));
        }
      const p = progs.blur!;
      gl.useProgram(p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, trail.f[1 - trail.i]!);
      bind(p, "uFrom", 0, tDry);
      bind(p, "uOld", 1, trail.t[trail.i]!);
      gl.uniform1f(
        u(p, "uStay"),
        blurred ? Math.exp(-dt / (SHUTTER * slow)) : 0,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      trail.i = 1 - trail.i;
      from = trail.t[trail.i]!;
      blurred = true;
    } else blurred = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const p = progs.out!;
    gl.useProgram(p);
    bind(p, "uFrom", 0, from);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const end = (): void => {
    if (over) return;
    over = true;
    thing?.close();
    after?.close();
    thing = after = undefined;
    flat.width = flat.height = 1;
    drop(rig);
  };

  let settled = false;
  return {
    canvas,
    get act() {
      return act;
    },
    get thing() {
      return thing;
    },
    hold(x, y) {
      hand.x = x;
      hand.y = y;
      hand.on = true;
    },
    hand(x, y, down) {
      hand.x = x;
      hand.y = y;
      hand.down = down;
      hand.on = hand.seen = true;
      hand.quiet = 0;
    },
    grip(x, y, how) {
      const b = bed;
      if (act !== "play" || !b || !thing?.grip) return false;
      const [wx, wy] = under(x, y, (tall * 0.5 + FLOOR) * b.cell);
      return thing.grip(
        (wx - g.x) / (b.cell * b.cols) + 0.5,
        (wy - g.y) / (b.cell * b.rows) + 0.5,
        how,
      );
    },
    back() {
      if (act !== "near") return;
      act = "back";
      t = 0;
    },
    take(it, x, y, still_, more) {
      thing = it;
      calm = still_;
      hand.x = x;
      hand.y = y;
      const b = (bed = lay(it, more));
      things = new Float32Array((b.n + N) * F);
      picture(0, it.face);
      if (!it.moves) it.face.width = it.face.height = 1;
      b.ink.fill(1);
      b.inkTo.fill(1);
      const w = b.cols * b.cell;
      const h = b.rows * b.cell;
      start.s = Math.min(0.62, Math.min(320, vw * 0.62) / Math.max(w, h * 0.9));
      const mw = (w * start.s) / 2 + 12;
      const mh = (h * start.s) / 2 + 12;
      start.x = clamp(x, Math.min(mw, vw / 2), Math.max(vw - mw, vw / 2));
      start.y = clamp(y, Math.min(mh, vh / 2), Math.max(vh - mh, vh / 2));
      start.a = calm
        ? 0
        : (x > vw / 2 ? 1 : -1) * (0.06 + 0.07 * Math.random());
      Object.assign(g, start, { z: 170 });
      act = "take";
      t = 0;
      hit = false;
      plan(b, false);
      if (calm) {
        /* Less motion: it is simply set, and the lamp is the reader's. */
        t = Math.max(landedAt, OPEN[1]) + 1;
        for (const c of b.to) b.up[c] = b.upTo[c] = 1;
        hit = true;
        it.begin?.();
      }
    },
    next(it) {
      const b = bed;
      if (act !== "play" || !b || thing?.moves || turning) return it.close();
      /* Cropped to the bed that is already made. */
      const { face } = it;
      const k = Math.min(face.width / b.cols, face.height / b.rows);
      const cut = document.createElement("canvas");
      cut.width = Math.round(b.cols * k);
      cut.height = Math.round(b.rows * k);
      cut
        .getContext("2d")!
        .drawImage(
          face,
          (cut.width - face.width) / 2,
          (cut.height - face.height) / 2,
        );
      it.close();
      const r = relief(tiny(cut, b.cols, b.rows), b.cols, b.rows);
      gl.bindTexture(gl.TEXTURE_2D, b.tRelief[1]);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        b.cols,
        b.rows,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pack16(r.high),
      );
      picture(1, cut);
      cut.width = cut.height = 1;
      /* From the corner nearest the lamp, like a page being turned. */
      const cx = lamp.x.x < g.x ? 0 : b.cols;
      const cy = lamp.y.x < g.y ? 0 : b.rows;
      const far_ = Math.hypot(b.cols, b.rows);
      for (let i = 0; i < b.abAt.length; i++) {
        const d = Math.hypot((i % b.cols) - cx, Math.floor(i / b.cols) - cy);
        b.abAt[i] = clock + (d / far_) * 1.1 + Math.random() * 0.12 + 1e-3;
      }
      turning = clock + 1.9;
    },
    home() {
      const b = bed;
      if (act !== "play" || !b) return;
      if (calm) return end();
      act = "home";
      t = 0;
      thing?.leave?.();
      settled = false;
      body.fill(0);
      plan(b, true);
    },
    frame(dt, blind) {
      const n = Math.max(1, Math.ceil(dt / 0.02));
      for (let k = 0; k < n && !over; k++) step(dt / n);
      if (over) return false;
      const b = bed;
      /* Less motion: a film is its first frame. A song has to go on. */
      if (
        thing?.moves &&
        (!calm || thing.shape) &&
        thing.tick(performance.now())
      )
        picture(0, thing.face);
      if (b && (act === "take" || act === "home" || !settled)) {
        fly(b);
        fresh = true;
        settled = act === "play";
      }
      if (act !== "play") stand();
      if (!blind && !lull.on) draw(dt);
      return !over;
    },
    coarser(k) {
      lull.first(() => {
        scale = k;
        size();
      });
    },
    end,
  };
}
