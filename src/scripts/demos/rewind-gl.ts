/**
 * THE PAD. Every version of the home page as a sheet of paper, newest on top,
 * bound along the far edge, and a camera that comes away from it as soon as
 * time moves. This file only draws: where the hand is and how fast time runs
 * is `rewind-act.ts`, and it asks for one picture at a time.
 *
 * `p` is how many sheets have been turned. A sheet starts to turn when p
 * reaches it and is over the top `spread` sheets later: one at a time when it
 * is slow, half a dozen in the air at once when it is not. Everything is a
 * function of those two numbers, so going forward is going back in reverse and
 * p = 0 is the page the reader was on, to the pixel.
 */
import { pageColorSpace } from "@/scripts/page-capture";
import { drop, Lull, Rigs } from "@/scripts/gl-rig";
import type { Rig } from "@/scripts/gl-rig";
import { SOURCES } from "./rewind-shaders";

export type Rgb = readonly [number, number, number];

export interface Sheet {
  /** The page's own colour, as this reader would have seen it. */
  paper: Rgb;
  ink: Rgb;
  /** Set when the picture on file is the other scheme's, and is turned over. */
  negative?: { paper: Rgb; ink: Rgb };
  /** Where its lines sit: first row, and which line. Nothing for a page kept
   * as one picture. */
  lines?: readonly number[];
  /** How much of it was stuck to the bottom of the window, css px. */
  foot: number;
  /** 0 new .. 1 the first. */
  age: number;
  /** Commits made after this one: how many sheets of the block lie above it. */
  above: number;
}

/** Every line of text the pages are made of, in a few tall files. */
export interface Lines {
  /** Pixels across, and down one file. */
  width: number;
  rows: number;
  /** A page's own height in rows. */
  height: number;
  files: number;
  /** For each line: its file, its first row there, how many. */
  strips: readonly number[];
}

/** Rows a css pixel. The photographs were taken on a retina screen. */
const DENSE = 2;

export interface Shot {
  p: number;
  /** Sheets in the air at once, 1 or more. */
  spread: number;
  /** 0 the camera is home .. 1 it has come away. */
  open: number;
  /** The way the sheets are pulled, unit, y up. */
  dir: readonly [number, number];
  /** Where the reader is leaning, -1..1 each way. */
  lean: readonly [number, number];
  /** Sheets a second, signed, for the blur. */
  speed: number;
  /** 0 .. 1: going by too fast for any of it to blink. */
  rush: number;
  dt: number;
}

const MESH = [56, 72] as const;
/** The table, after dark. */
export const DARK: Rgb = [0.075, 0.072, 0.07];
/** Nobody has squared the pile: it leans out toward the reader as it goes down,
 * which is how you see how much of it there is. */
const SLEW = [-0.16, -0.42] as const;
const rigs = new Rigs(SOURCES);
export const warm = (): void => rigs.warm();

type Uniforms = Record<string, WebGLUniformLocation | null>;

interface Frame {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  /** How much of it has a picture in it, across and up. */
  part: readonly [number, number];
}

/** Four kinds of cloud in one tile that repeats: fibre, stains, dust. */
function grain(): Uint8Array {
  const N = 256;
  const out = new Uint8Array(N * N * 4);
  let s = 7;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
  for (let ch = 0; ch < 4; ch++) {
    const sum = new Float32Array(N * N);
    let amp = 1;
    let total = 0;
    for (let cells = ch === 3 ? 64 : 8; cells <= 128; cells *= 2) {
      const lattice = Float32Array.from({ length: cells * cells }, rnd);
      const step = cells / N;
      for (let y = 0; y < N; y++) {
        const fy = y * step;
        const y0 = Math.floor(fy);
        const ty = fy - y0;
        const wy = ty * ty * (3 - 2 * ty);
        const a = (y0 % cells) * cells;
        const b = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < N; x++) {
          const fx = x * step;
          const x0 = Math.floor(fx);
          const tx = fx - x0;
          const wx = tx * tx * (3 - 2 * tx);
          const x1 = (x0 + 1) % cells;
          const u = lattice[a + x0] + (lattice[a + x1] - lattice[a + x0]) * wx;
          const v = lattice[b + x0] + (lattice[b + x1] - lattice[b + x0]) * wx;
          sum[y * N + x] += (u + (v - u) * wy) * amp;
        }
      }
      total += amp;
      amp *= ch === 3 ? 0.9 : 0.55;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < sum.length; i++)
      out[i * 4 + ch] = ((sum[i] - lo) / (hi - lo)) * 255;
    if (!total) break;
  }
  return out;
}

export class Pad {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  /** For a new size while it is being drawn. */
  readonly lull: Lull;
  private readonly at: Record<string, Uniforms> = {};
  private readonly quad: WebGLVertexArrayObject;
  private readonly mesh: WebGLVertexArrayObject;
  private readonly count: number;
  private readonly noise: WebGLTexture;
  private readonly bands: WebGLTexture;
  /** Pages kept whole, by sheet. */
  private readonly whole = new Map<
    number,
    { tex: WebGLTexture; since: number; shape: number }
  >();
  private readonly lines: WebGLTexture;
  private readonly where: WebGLTexture;
  /** When each file of lines came. */
  private readonly came: number[] = [];
  private readonly blank: WebGLTexture;
  private commits = 1;
  private W = 1;
  private H = 1;
  private scale = 1;
  private frames: Frame[] = [];
  private msaa: { fb: WebGLFramebuffer; rbs: WebGLRenderbuffer[] } | undefined;
  private kept = false;

  static async open(
    sheets: Sheet[],
    text: Lines,
    desk: Rgb,
  ): Promise<Pad | undefined> {
    const rig = await rigs.take();
    return rig && new Pad(rig, sheets, text, desk);
  }

  private constructor(
    private readonly rig: Rig,
    private readonly sheets: Sheet[],
    private readonly text: Lines,
    private readonly desk: Rgb,
  ) {
    this.canvas = rig.canvas;
    const gl = (this.gl = rig.gl);
    this.lull = new Lull(gl);
    const space = pageColorSpace();
    if ("drawingBufferColorSpace" in gl) gl.drawingBufferColorSpace = space;
    for (const [name, prog] of Object.entries(rig.progs)) {
      const u: Uniforms = {};
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(prog, i)!;
        u[info.name] = gl.getUniformLocation(prog, info.name);
      }
      this.at[name] = u;
    }

    const grid = (nx: number, ny: number): [WebGLVertexArrayObject, number] => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const pts = new Float32Array((nx + 1) * (ny + 1) * 2);
      const idx = new Uint16Array(nx * ny * 6);
      let k = 0;
      for (let y = 0; y <= ny; y++)
        for (let x = 0; x <= nx; x++) {
          pts[k++] = x / nx;
          pts[k++] = y / ny;
        }
      k = 0;
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const a = y * (nx + 1) + x;
          const c = a + nx + 1;
          idx.set([a, a + 1, c, a + 1, c + 1, c], k);
          k += 6;
        }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      for (const prog of Object.values(rig.progs)) {
        const loc = gl.getAttribLocation(prog, "aAt");
        if (loc < 0) continue;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
      gl.bindVertexArray(null);
      return [vao, idx.length];
    };
    [this.quad] = grid(1, 1);
    [this.mesh, this.count] = grid(...MESH);

    this.noise = this.texture(gl.REPEAT, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      256,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      grain(),
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    this.blank = this.texture(gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );

    /* The side of the block: one line for every commit, in the colour the page
       was that day. */
    this.commits = Math.max(1, sheets.at(-1)!.above + 1);
    const line = new Uint8Array(this.commits * 4);
    let on = 0;
    for (let c = 0; c < this.commits; c++) {
      while (on + 1 < sheets.length && sheets[on + 1].above <= c) on++;
      line.set([...sheets[on].paper.map((v) => v * 255), 255], c * 4);
    }
    this.lines = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.lines);
    const levels = 3;
    gl.texStorage3D(
      gl.TEXTURE_2D_ARRAY,
      levels,
      gl.RGBA8,
      text.width,
      text.rows,
      text.files,
    );
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
      /* Past this the blank rows round a line run out. */
      [gl.TEXTURE_MAX_LOD, 2],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso)
      gl.texParameterf(
        gl.TEXTURE_2D_ARRAY,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        4,
      );
    this.where = this.texture(gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.bands = this.texture(gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.commits,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      line,
    );
  }

  /** A file of lines has come, at full size, half and a quarter. Asking the
   * card for the small ones would have it make them again for every file. */
  file(i: number, sizes: ImageBitmap[], now: number): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.lines);
    if ("unpackColorSpace" in gl) gl.unpackColorSpace = pageColorSpace();
    for (const [level, src] of sizes.entries())
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        level,
        0,
        0,
        i,
        src.width,
        src.height,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        src,
      );
    this.came[i] = now;
  }

  /** Which line each row of each page falls on, for a window this tall. A foot
   * that stuck to the bottom of the window then sticks to this one. */
  private lay(fit: number): void {
    const { gl, sheets, text } = this;
    const tall = Math.ceil((this.H / fit) * DENSE);
    const map = new Uint16Array(tall * sheets.length * 4);
    for (const [i, sheet] of sheets.entries()) {
      const list = sheet.lines ?? [];
      const foot = text.height - sheet.foot * DENSE;
      for (let k = 0; k < list.length; k += 2) {
        const stuck = sheet.foot > 0 && list[k] >= foot;
        const y = list[k] + (stuck ? tall - text.height : 0);
        const s = list[k + 1] * 3;
        const [file, from, n] = [0, 1, 2].map((j) => text.strips[s + j]);
        /* A little past each end, onto the blank rows kept there, so a line
           seen small still fades out instead of being cut. */
        const end = sheet.foot > 0 && !stuck ? tall - sheet.foot * DENSE : tall;
        for (let r = -3; r < n + 3; r++) {
          const at = y + r;
          if (at < 0 || at >= (r < 0 ? tall : end)) continue;
          const o = (at * sheets.length + i) * 4;
          if ((r < 0 || r >= n) && map[o + 2]) continue;
          map[o] = Math.max(0, y);
          map[o + 1] = from + Math.max(0, -y);
          map[o + 2] = file + 1;
        }
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, this.where);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16UI,
      sheets.length,
      tall,
      0,
      gl.RGBA_INTEGER,
      gl.UNSIGNED_SHORT,
      map,
    );
  }

  /** How far back the first dark page is, for a reader whose own is light. */
  private dusk(p: number): number {
    if (this.sheets[0].paper[1] < 0.5) return 0;
    const at = this.sheets.findIndex((s) => s.paper[1] < 0.5);
    const t = Math.min(1, Math.max(0, (p - at + 1) / 1.6));
    return t * t * (3 - 2 * t);
  }

  /** How big the old pages are set in this window. */
  private get fit(): number {
    const css = this.text.width / DENSE;
    return this.W < 640
      ? this.W / css
      : Math.max(1, (this.H * DENSE) / this.text.height);
  }

  private texture(wrap: number, mips = false): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    return t;
  }

  /** A page kept whole has come. The live one is sheet 0. */
  picture(i: number, src: ImageBitmap | HTMLCanvasElement, now: number): void {
    const { gl } = this;
    const old = this.whole.get(i);
    if (old) gl.deleteTexture(old.tex);
    const tex = this.texture(gl.CLAMP_TO_EDGE, true);
    if ("unpackColorSpace" in gl) gl.unpackColorSpace = pageColorSpace();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.whole.set(i, {
      tex,
      since: i === 0 ? -1e9 : now,
      shape: i === 0 ? this.W / this.H : src.width / src.height,
    });
  }

  resize(w: number, h: number, scale: number): void {
    if (w === this.W && h === this.H && scale === this.scale) return;
    const { gl } = this;
    [this.W, this.H, this.scale] = [w, h, scale];
    const pw = (this.canvas.width = Math.round(w * scale));
    const ph = (this.canvas.height = Math.round(h * scale));
    this.forget();
    this.frames = [0, 1, 2].map(() => {
      const tex = this.texture(gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, pw, ph);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );
      return { fb, tex, part: [1, 1] as const };
    });
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const rbs = (
      [
        [gl.RGBA8, gl.COLOR_ATTACHMENT0],
        [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT],
      ] as const
    ).map(([format, where]) => {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, format, pw, ph);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, rb);
      return rb;
    });
    this.msaa = { fb, rbs };
    this.kept = false;
    this.lay(this.fit);
  }

  private forget(): void {
    const { gl } = this;
    for (const f of this.frames) {
      gl.deleteFramebuffer(f.fb);
      gl.deleteTexture(f.tex);
    }
    this.frames = [];
    if (this.msaa) {
      gl.deleteFramebuffer(this.msaa.fb);
      for (const rb of this.msaa.rbs) gl.deleteRenderbuffer(rb);
      this.msaa = undefined;
    }
  }

  private use(name: keyof typeof SOURCES): Uniforms {
    this.gl.useProgram(this.rig.progs[name]);
    return this.at[name];
  }

  private bind(
    unit: number,
    tex: WebGLTexture,
    u: WebGLUniformLocation | null,
  ) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(u, unit);
  }

  draw(s: Shot, now: number): void {
    const { gl, W, H, sheets } = this;
    if (!this.msaa || this.lull.on) return;
    const [cw, ch] = [this.canvas.width, this.canvas.height];
    /* What goes by too fast to read need not be drawn as if it could be: in a
       blur the picture is made smaller, in a corner of the same frame, and
       pulled up to size at the end. That is half the work, just when there
       is most of it. */
    const q = 1 - 0.3 * Math.min(1, Math.max(0, Math.abs(s.speed) - 1.5) / 3);
    const [pw, ph] = [Math.round(cw * q), Math.round(ch * q)];
    const part = [pw / cw, ph / ch] as const;
    const last = sheets.length - 1;
    const base = Math.min(last, Math.max(0, Math.ceil(s.p - 1e-6)));

    /* ---- how much is left of the pile ---- */
    const older = Math.max(0, base - 1);
    const gone =
      sheets[older].above +
      (sheets[base].above - sheets[older].above) *
        Math.min(1, Math.max(0, s.p - older));
    const deep = Math.min(W, H) * 0.3 * (1 - gone / this.commits) + 1.5;

    /* ---- the camera ---- */
    const D = 1.5 * Math.max(H, W * 0.55);
    const o = s.open;
    const tx = -o * (0.42 + s.lean[1] * 0.08);
    const ty = o * (0.17 + s.lean[0] * 0.1);
    const back = D * (1 + 0.3 * o);
    const [cx, sx, cy, sy] = [
      Math.cos(tx),
      Math.sin(tx),
      Math.cos(ty),
      Math.sin(ty),
    ];
    /* Rows of turn-about-y, then about x. */
    const R = [
      [cy, 0, sy],
      [sx * sy, cx, -sx * cy],
      [-cx * sy, sx, cx * cy],
    ];
    const near = D * 0.05;
    const far = D * 9;
    const [fx, fy] = [(2 * D) / W, (2 * D) / H];
    const [za, zb] = [
      (far + near) / (near - far),
      (2 * far * near) / (near - far),
    ];
    const view = new Float32Array(16);
    for (let c = 0; c < 3; c++) {
      view[c * 4] = fx * R[0][c];
      view[c * 4 + 1] = fy * R[1][c];
      view[c * 4 + 2] = za * R[2][c];
      view[c * 4 + 3] = -R[2][c];
    }
    view[14] = -za * back + zb;
    view[15] = back;
    view[13] = fy * o * (H * 0.01 + deep * 0.16);
    const eye = [R[2][0] * back, R[2][1] * back, R[2][2] * back];

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa.fb);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(...sheets[0].paper, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    /* From the top of the pile down, and nothing is painted that something
       already covers: six sheets in the air cost about what one does. Each
       has a number, lower the lower it lies; a number may only be written
       over nothing, or over itself. */
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    const layer = (n: number): void => gl.stencilFunc(gl.GEQUAL, n, 0xff);

    /* ---- the sheets, from the one furthest gone to the one lying still ---- */
    const u = this.use("sheet");
    gl.uniformMatrix4fv(u.uView, false, view);
    gl.uniform2f(u.uSize, W, H);
    gl.uniform3f(u.uEye, eye[0], eye[1], eye[2]);
    gl.uniform1f(u.uOpen, o);
    gl.uniform1f(u.uRush, s.rush);
    gl.uniform1f(u.uFast, Math.min(1, Math.abs(s.speed) / 24));
    gl.uniform1f(u.uFade, 1);
    this.bind(1, this.noise, u.uGrain);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.lines);
    gl.uniform1i(u.uLines, 3);
    this.bind(4, this.where, u.uWhere);
    const { fit } = this;
    const since = (t: number | undefined): number =>
      t === undefined ? 0 : Math.min(1, Math.max(0, (now - t) / 180));
    gl.bindVertexArray(this.mesh);
    const roll = (i: number) => {
      const t = Math.min(1, Math.max(0, (s.p - i) / s.spread));
      /* No two are pulled quite alike. */
      const wob =
        (((i * 0.618) % 1) - 0.5) * 0.34 * Math.min(1, s.spread - 0.6);
      const [c, n] = [Math.cos(wob), Math.sin(wob)];
      const dir = [
        s.dir[0] * c - s.dir[1] * n,
        s.dir[0] * n + s.dir[1] * c,
      ] as const;
      const reach = Math.abs((W / 2) * dir[0]) + Math.abs((H / 2) * dir[1]);
      const r =
        Math.min(W, H) * (0.12 + 0.2 * Math.sin(Math.min(1, t * 1.6) * 1.57));
      return {
        t,
        dir,
        r,
        at: -reach - 1 + t * (2 * reach + 1 + r * 1.5),
        over: 2.75 - 0.75 * t,
        gone: Math.min(1, t * 9) * Math.min(1, (1 - t) * 30 + 0.6),
      };
    };
    const lowest = Math.max(0, Math.floor(s.p - s.spread + 1e-6));
    for (let i = lowest; i <= base; i++) {
      const me = roll(i);
      if (me.t >= 1) continue;
      const up = i > 0 ? roll(i - 1) : undefined;
      const sheet = sheets[i];
      const page = this.whole.get(i);
      layer(200 - i);
      const whole = !sheet.lines;
      this.bind(0, page?.tex ?? this.blank, u.uPage);
      gl.uniform1f(u.uWhole, whole ? 1 : 0);
      gl.uniform1i(u.uPageAt, i);
      gl.uniform1fv(
        u["uHas[0]"],
        whole
          ? [since(page?.since)]
          : Array.from({ length: 16 }, (_, f) => since(this.came[f])),
      );
      /* A page kept whole filled its window, so it covers this one. */
      if (whole) {
        const wide = page ? page.shape / (W / H) : 1;
        gl.uniform3f(u.uPic, Math.min(1, 1 / wide), Math.min(1, wide), 1);
      } else gl.uniform3f(u.uPic, this.text.width / DENSE, fit, DENSE);
      gl.uniform1f(u.uNeg, sheet.negative ? 1 : 0);
      gl.uniform3f(u.uPaper, ...sheet.paper);
      gl.uniform3f(u.uInk, ...sheet.ink);
      gl.uniform3f(u.uPaperN, ...(sheet.negative?.paper ?? sheet.paper));
      gl.uniform3f(u.uInkN, ...(sheet.negative?.ink ?? sheet.ink));
      gl.uniform1f(u.uAge, i === 0 ? 0 : sheet.age);
      gl.uniform1f(u.uSeed, (i * 0.7548) % 1);
      gl.uniform2f(u.uDir, me.dir[0], me.dir[1]);
      gl.uniform1f(u.uAt, me.at);
      gl.uniform1f(u.uR, me.r);
      gl.uniform1f(u.uOver, me.over);
      gl.uniform1f(u.uGoing, me.t > 0 ? me.gone : 0);
      gl.uniform1f(u.uZ, i === base ? 0 : 0.4);
      gl.uniform3f(u.uFly, 0, 0, 0);
      const shade = up && up.t > 0 && up.t < 1;
      gl.uniform1f(
        u.uUpOn,
        shade ? (1 - up.t * up.t * 0.7) / (1 + 0.45 * (s.spread - 1)) : 0,
      );
      if (shade) {
        gl.uniform2f(u.uUpDir, up.dir[0], up.dir[1]);
        gl.uniform1f(u.uUpAt, up.at);
        gl.uniform1f(u.uUpR, up.r);
      }
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }

    /* ---- what it lies on, and what is left of it ---- */
    if (o > 0.001) {
      layer(1);
      gl.bindVertexArray(this.quad);
      const d = this.use("desk");
      gl.uniformMatrix4fv(d.uView, false, view);
      gl.uniform1f(d.uDeep, deep);
      gl.uniform2f(d.uSlew, ...SLEW);
      gl.uniform2f(d.uSize, W, H);
      const from = sheets[0].paper;
      const t = Math.min(1, o * 2.5);
      /* The room goes dark with the pages: black sheets over a white table
         would blink at its edges. */
      const night = this.dusk(s.p);
      gl.uniform3f(
        d.uDesk,
        ...(from.map(
          (v, i) =>
            v + (this.desk[i] + (DARK[i] - this.desk[i]) * night - v) * t,
        ) as [number, number, number]),
      );
      this.bind(1, this.noise, d.uGrain);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);

      const b = this.use("block");
      gl.uniformMatrix4fv(b.uView, false, view);
      gl.uniform1f(b.uDeep, deep);
      gl.uniform2f(b.uSlew, ...SLEW);
      gl.uniform1f(b.uFrom, gone);
      gl.uniform1f(b.uCount, this.commits);
      this.bind(1, this.noise, b.uGrain);
      this.bind(2, this.bands, b.uBands);
      const [x, y] = [W / 2, H / 2];
      for (const [corners, face] of [
        [[-x, -y, x, -y], 1],
        [[-x, y, -x, -y], 0.62],
        [[x, -y, x, y], 0.5],
      ] as const) {
        gl.uniform4f(b.uA, ...corners);
        gl.uniform1f(b.uFace, face);
        gl.uniform1f(
          b.uLong,
          Math.hypot(corners[2] - corners[0], corners[3] - corners[1]),
        );
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      }
    }

    /* ---- speed ---- */
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.bindVertexArray(this.quad);
    const [nowF, wasF, outF] = this.frames;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, nowF.fb);
    gl.blitFramebuffer(
      0,
      0,
      pw,
      ph,
      0,
      0,
      pw,
      ph,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    const fast = Math.max(0, Math.abs(s.speed) - 2.5);
    const smear = Math.min(0.034, fast * 0.0017) * Math.sign(s.speed);
    /* What stays of the last frame is a matter of time, not of frames. On
       white it stays longer: eight pages a second is a flicker, and a trail
       is what turns a flicker back into one moving thing. */
    const pale = sheets[base].paper[1] > 0.5;
    const trail = Math.max(
      0.004 + Math.min(1, fast / 14) * 0.026,
      pale
        ? 0.062 * Math.min(1, Math.max(0, Math.abs(s.speed) - 1.8) / 2.4)
        : 0,
    );
    const keep = this.kept ? Math.exp(-s.dt / trail) : 0;
    const l = this.use("lens");
    this.bind(0, nowF.tex, l.uNow);
    this.bind(1, wasF.tex, l.uWas);
    gl.uniform2f(l.uSmear, (s.dir[0] * smear * H) / W, s.dir[1] * smear);
    gl.uniform1f(l.uKeep, keep < 0.03 ? 0 : keep);
    gl.uniform1f(l.uSeed, (now * 0.013) % 1);
    gl.uniform2f(l.uPart, ...part);
    gl.uniform2f(l.uWasPart, ...wasF.part);
    gl.bindFramebuffer(gl.FRAMEBUFFER, outF.fb);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    const c = this.use("copy");
    this.bind(0, outF.tex, c.uNow);
    gl.uniform2f(c.uPart, ...part);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    this.frames = [nowF, { ...outF, part }, wasF];
    this.kept = true;
    gl.bindVertexArray(null);
  }

  end(): void {
    drop(this.rig);
  }
}
