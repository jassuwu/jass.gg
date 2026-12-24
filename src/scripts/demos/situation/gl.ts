/**
 * THE CARD'S SIDE OF THE ROOM. The page goes up once, as one picture. After
 * that a frame is five passes and about ten draw calls, however many sets are
 * on the wall, because every set is the same box and the same glass again.
 */
import { pageColorSpace } from "@/scripts/page-capture";
import { drop, Rigs, type Rig } from "@/scripts/gl-rig";

import * as S from "./glsl";
import {
  lens,
  matrix,
  pointer,
  sheet,
  softBox,
  type Eye,
  type Mesh,
  type Pose,
  type V3,
} from "./mesh";

/** Floats to an instance: a pose, a size, and three fours of whatever. */
export const STEP = 28;
export const FEED_STEP = 32;
/** The sheet every camera writes on: seven across, six down. */
export const COLS = 7;
export const ROWS = 6;

export const rigs = new Rigs(
  {
    feed: [S.FEED_VS, S.FEED_FS],
    light: [S.LIGHT_VS, S.LIGHT_FS],
    box: [S.BOX_VS, S.BOX_FS],
    glass: [S.GLASS_VS, S.GLASS_FS],
    arrow: [S.ARROW_VS, S.ARROW_FS],
    floor: [S.FLOOR_VS, S.FLOOR_FS],
    down: [S.SCREEN_VS, S.DOWN_FS],
    up: [S.SCREEN_VS, S.UP_FS],
    film: [S.SCREEN_VS, S.FILM_FS],
  },
  ["EXT_color_buffer_float"],
);

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

/** Everything a frame needs to know. The act fills it in; this file draws. */
export interface Frame {
  t: number;
  eye: Eye;
  feeds: Float32Array;
  feedCount: number;
  /** One more camera, large, for the set in the reader's hands. */
  hero?: Float32Array;
  /** And one across the whole wall. */
  mosaic?: Float32Array;
  boxes: Float32Array;
  boxCount: number;
  glass: Float32Array;
  glassCount: number;
  /** Whoever is in the chair. Nobody, and there is no floor either. */
  arrow?: Pose;
  arrowScale: number;
  /** The camera that watches the chair, when something is watching it. */
  chair?: Eye;
  chairBoxes: [from: number, count: number];
  region: [number, number, number, number];
  me: [number, number];
  path: Float32Array;
  hand: [number, number];
  /** 1 is the page itself, 0 is the room. */
  real: number;
  flat: number;
  /** How far the picture grows or shrinks while the shutter is open. */
  rush: number;
  film: number;
  mood: V3;
  face: number;
  desk: [number, number, number, number];
  seat: [number, number, number, number];
  cyl: [number, number, number, number];
  map: [number, number, number, number];
  gain: number;
  /** How far down the light on the furniture is. */
  dusk?: number;
  /** Light let out over the page, when there is no room to be lit. */
  spill?: number;
}

export interface Paper {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  scale: number;
  dark: boolean;
  bg: V3;
}

/** A phone, or a window the size of one: smaller tiles and fewer corners. */
export const small = (): boolean => Math.min(innerWidth, innerHeight) < 560;

export class Gl {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly at = new Map<
    string,
    Map<string, WebGLUniformLocation | null>
  >();
  private readonly tex: Record<string, WebGLTexture> = {};
  private readonly vaos: Record<
    string,
    { vao: WebGLVertexArrayObject; count: number }
  > = {};
  private readonly bufs: Record<string, WebGLBuffer> = {};
  private feed!: Target;
  private hero!: Target;
  private wide!: Target;
  private wall!: Target;
  private chair!: Target;
  private scene?: Target;
  private glow: Target[] = [];
  private msaa?: {
    fb: WebGLFramebuffer;
    c: WebGLRenderbuffer;
    d: WebGLRenderbuffer;
  };
  private chairDepth?: WebGLRenderbuffer;
  private prog!: WebGLProgram;
  private name = "";
  private paper!: Paper;
  private readonly samples: number;
  /** How big the room is drawn, which is not how big it is shown. */
  w = 0;
  h = 0;
  private frames = 0;
  private readonly half = new Float32Array(FEED_STEP * 21);

  constructor(
    private readonly rig: Rig,
    paper: Paper,
    small: boolean,
  ) {
    const { gl, canvas } = rig;
    this.gl = gl;
    this.canvas = canvas;
    const space = pageColorSpace();
    if ("drawingBufferColorSpace" in gl) {
      gl.drawingBufferColorSpace = space;
      gl.unpackColorSpace = space;
    }
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const quad = sheet(1, 1);
    this.mesh("quad", quad, [2]);
    this.mesh("feed", quad, [2], FEED_STEP);
    this.mesh("light", quad, [2], STEP);
    this.mesh("box", softBox(small ? 2 : 3), [3, 3], STEP);
    this.mesh("glass", sheet(14, 10), [2], STEP);
    this.mesh("arrow", pointer(), [3, 3]);
    const tw = small ? 224 : 288;
    this.feed = this.target(tw * COLS, tw * 0.75 * ROWS, gl.RGBA8, true);
    this.hero = this.target(
      small ? 640 : 1024,
      small ? 480 : 768,
      gl.RGBA8,
      true,
    );
    this.wide = this.target(
      small ? 512 : 1536,
      small ? 1024 : 664,
      gl.RGBA8,
      true,
    );
    this.wall = this.target(256, 128, gl.RGBA16F, true);
    this.chair = this.target(
      small ? 400 : 640,
      small ? 300 : 480,
      gl.RGBA8,
      false,
    );
    this.chairDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.chairDepth);
    gl.renderbufferStorage(
      gl.RENDERBUFFER,
      gl.DEPTH_COMPONENT24,
      this.chair.w,
      this.chair.h,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.chair.fb);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      this.chairDepth,
    );
    this.print(paper);
    for (const [name, w, h] of [
      ["heat", 2, 2],
      ["tags", 1, 1],
      ["clock", 1, 1],
      ["facts", 1, 1],
    ] as const) {
      this.tex[name] = this.blank(w, h);
    }
  }

  private mesh(name: string, m: Mesh, parts: number[], step = 0): void {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    let off = 0;
    parts.forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, m.stride * 4, off * 4);
      off += n;
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
    if (step) {
      const b = (this.bufs[name] = gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      /* The cameras have one attribute before their instances, the sets two. */
      const first = step === FEED_STEP ? 1 : 2;
      for (let i = 0; i < step / 4; i++) {
        gl.enableVertexAttribArray(first + i);
        gl.vertexAttribPointer(first + i, 4, gl.FLOAT, false, step * 4, i * 16);
        gl.vertexAttribDivisor(first + i, 1);
      }
    }
    gl.bindVertexArray(null);
    this.vaos[name] = { vao, count: m.index.length };
  }

  private blank(w: number, h: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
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
    this.how(false);
    return t;
  }

  private how(mips: boolean): void {
    const { gl } = this;
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private target(w: number, h: number, format: number, mips: boolean): Target {
    const { gl } = this;
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(
      gl.TEXTURE_2D,
      mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1,
      format,
      w,
      h,
    );
    this.how(mips);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { fb, tex, w, h };
  }

  private toss(t: Target | undefined): void {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fb);
  }

  /** The page, once. */
  private print(paper: Paper): void {
    const { gl } = this;
    this.paper = paper;
    const t = (this.tex.page = gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      paper.canvas,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    this.how(true);
    const an = gl.getExtension("EXT_texture_filter_anisotropic");
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  /** Put a small canvas, or two channels of numbers, where a shader reads it. */
  put(name: "tags" | "clock" | "facts", from: HTMLCanvasElement): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, from);
  }
  heat(data: Uint8Array, w: number, h: number): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.tex.heat);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      w,
      h,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      data,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  /**
   * The canvas has every pixel the screen has, and the room is drawn with
   * `k` of them. The last pass stretches it, and lays the page over it at full
   * size, so the page's own words are never soft on the way in or out.
   */
  size(w: number, h: number, k = 1): void {
    const { gl, canvas } = this;
    w = Math.round(w);
    h = Math.round(h);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    w = Math.round(w * k);
    h = Math.round(h * k);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.toss(this.scene);
    for (const g of this.glow) this.toss(g);
    if (this.msaa) {
      gl.deleteFramebuffer(this.msaa.fb);
      gl.deleteRenderbuffer(this.msaa.c);
      gl.deleteRenderbuffer(this.msaa.d);
    }
    this.scene = this.target(w, h, gl.R11F_G11F_B10F, false);
    this.glow = [];
    for (let i = 1; i <= 6; i++)
      this.glow.push(
        this.target(w / 2 ** i, h / 2 ** i, gl.R11F_G11F_B10F, false),
      );
    const fb = gl.createFramebuffer();
    const c = gl.createRenderbuffer();
    const d = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.bindRenderbuffer(gl.RENDERBUFFER, c);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      this.samples,
      gl.R11F_G11F_B10F,
      w,
      h,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER,
      c,
    );
    gl.bindRenderbuffer(gl.RENDERBUFFER, d);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      this.samples,
      gl.DEPTH_COMPONENT24,
      w,
      h,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      d,
    );
    this.msaa = { fb, c, d };
  }

  /* ---- shorthand ---- */

  private use(name: string): void {
    this.name = name;
    this.prog = this.rig.progs[name];
    this.gl.useProgram(this.prog);
    if (!this.at.has(name)) this.at.set(name, new Map());
  }
  private loc(u: string): WebGLUniformLocation | null {
    const m = this.at.get(this.name)!;
    if (!m.has(u)) m.set(u, this.gl.getUniformLocation(this.prog, u));
    return m.get(u)!;
  }
  private set(u: string, ...v: number[]): void {
    const l = this.loc(u);
    if (!l) return;
    const { gl } = this;
    if (v.length === 1) gl.uniform1f(l, v[0]);
    else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
    else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
  }
  private bind(u: string, unit: number, t: WebGLTexture): void {
    const l = this.loc(u);
    if (!l) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    this.gl.uniform1i(l, unit);
  }
  private onto(t: Target | null): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    if (t) gl.viewport(0, 0, t.w, t.h);
    else gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }
  private many(
    name: string,
    data: Float32Array,
    n: number,
    step: number,
    from = 0,
  ): void {
    const { gl } = this;
    const { vao, count } = this.vaos[name];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(from * step, (from + n) * step),
      gl.STREAM_DRAW,
    );
    gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, n);
  }
  private one(name: string): void {
    const { vao, count } = this.vaos[name];
    this.gl.bindVertexArray(vao);
    this.gl.drawElements(this.gl.TRIANGLES, count, this.gl.UNSIGNED_SHORT, 0);
  }

  /* ---- a frame ---- */

  /** Every other camera, turn about: a set on a wall runs at half the rate of
   * the screen it is on, and the wall costs half as much. While there is one
   * picture across all of them it takes every other turn, and the small ones,
   * which nobody can see behind it, share what is left. */
  private watch(f: Frame): void {
    const n = this.frames++;
    const one = f.mosaic && n > 0;
    if (one && n & 1) {
      this.cameras(f, f.mosaic!, 1, this.wide);
      return;
    }
    const turn = (one ? n >> 1 : n) & 1;
    if (f.chair && turn) this.sitter(f, f.chair);
    let feeds = f.feeds;
    let count = f.feedCount;
    if (n) {
      feeds = this.half;
      count = 0;
      for (let i = turn; i < f.feedCount; i += 2)
        feeds.set(
          f.feeds.subarray(i * FEED_STEP, (i + 1) * FEED_STEP),
          count++ * FEED_STEP,
        );
    }
    this.cameras(f, feeds, count, this.feed);
  }

  /** Whoever is in the chair, from the camera that watches it. */
  private sitter(f: Frame, from: Eye): void {
    const { gl } = this;
    this.onto(this.chair);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.015, 0.018, 0.024, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.solids(f, from, ...f.chairBoxes, 0.12);
    gl.disable(gl.DEPTH_TEST);
  }

  private cameras(f: Frame, data: Float32Array, n: number, to: Target): void {
    const { gl, paper } = this;
    this.onto(to);
    this.use("feed");
    this.bind("uPage", 0, this.tex.page);
    this.bind("uHeat", 1, this.tex.heat);
    this.bind("uTags", 2, this.tex.tags);
    this.bind("uClock", 3, this.tex.clock);
    this.bind("uFacts", 4, this.tex.facts);
    this.bind("uChair", 5, this.chair.tex);
    this.bind("uPrev", 6, this.glow[0].tex);
    this.set("uSheet", to.w, to.h);
    this.set("uPageSize", paper.w, paper.h, paper.scale, paper.dark ? 1 : 0);
    this.set("uRegion", ...f.region);
    this.set("uBg", ...paper.bg);
    this.set("uT", f.t);
    this.set("uHand", f.hand[0], f.hand[1], f.eye.aspect, 0);
    gl.uniform4fv(this.loc("uPath"), f.path);
    this.many("feed", data, n, FEED_STEP);
    gl.bindTexture(gl.TEXTURE_2D, to.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private solids(
    f: Frame,
    e: Eye,
    from: number,
    n: number,
    face: number,
  ): void {
    const { gl } = this;
    const vp = lens(e);
    const light = (): void => {
      gl.uniformMatrix4fv(this.loc("uVP"), false, vp);
      this.bind("uWall", 0, this.wall.tex);
      this.set("uCyl", ...f.cyl);
      this.set("uEye", ...e.at);
      this.set("uMood", ...f.mood);
      this.set("uSeat", ...f.seat);
      this.set("uDesk", ...f.desk);
      this.set("uFace", face);
      this.set("uGain", f.gain);
      this.set("uDusk", f.dusk ?? 0);
    };
    this.use("box");
    light();
    this.bind("uFeed", 1, this.feed.tex);
    this.many("box", f.boxes, n, STEP, from);
    if (!f.arrow) return;
    this.use("arrow");
    light();
    gl.uniformMatrix4fv(this.loc("uM"), false, matrix(f.arrow, f.arrowScale));
    this.one("arrow");
    this.use("floor");
    light();
    this.one("quad");
  }

  draw(f: Frame): void {
    const { gl, paper } = this;
    if (!this.scene || !this.msaa) return;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    this.watch(f);
    if (f.hero) this.cameras(f, f.hero, 1, this.hero);

    this.onto(this.wall);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.use("light");
    this.bind("uFeed", 0, this.feed.tex);
    this.bind("uMosaic", 1, this.wide.tex);
    this.set("uMap", ...f.map);
    this.set("uGain", f.gain);
    this.many("light", f.glass, f.glassCount, STEP);
    gl.bindTexture(gl.TEXTURE_2D, this.wall.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa.fb);
    gl.viewport(0, 0, this.w, this.h);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.0012, 0.0016, 0.0024, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.solids(f, f.eye, 0, f.boxCount, f.face);
    this.use("glass");
    gl.uniformMatrix4fv(this.loc("uVP"), false, lens(f.eye));
    this.bind("uWall", 0, this.wall.tex);
    this.bind("uFeed", 1, this.feed.tex);
    this.bind("uMosaic", 2, this.wide.tex);
    this.bind("uHero", 3, this.hero.tex);
    this.bind("uPage", 4, this.tex.page);
    this.set("uCyl", ...f.cyl);
    this.set("uPageSize", paper.w, paper.h, paper.scale, paper.dark ? 1 : 0);
    this.set("uRegion", ...f.region);
    this.set(
      "uMe",
      f.me[0],
      f.me[1],
      0,
      f.spill === undefined ? 1 - f.real : 0,
    );
    this.set("uEye", ...f.eye.at);
    this.set("uGain", f.gain * (1 - f.flat) + f.flat);
    this.set("uT", f.t);
    this.set("uFlat", f.flat);
    this.set("uRush", f.rush);
    this.many("glass", f.glass, f.glassCount, STEP);
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fb);
    gl.blitFramebuffer(
      0,
      0,
      this.w,
      this.h,
      0,
      0,
      this.w,
      this.h,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
      gl.COLOR_ATTACHMENT0,
      gl.DEPTH_ATTACHMENT,
    ]);

    this.use("down");
    let from = this.scene;
    for (const g of this.glow) {
      this.onto(g);
      this.bind("uTex", 0, from.tex);
      this.set("uPx", 1 / from.w, 1 / from.h);
      this.one("quad");
      from = g;
    }
    this.use("up");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.glow.length - 1; i > 1; i--) {
      this.onto(this.glow[i - 1]);
      this.bind("uTex", 0, this.glow[i].tex);
      this.set("uPx", 1 / this.glow[i].w, 1 / this.glow[i].h);
      this.set("uK", 0.85);
      this.one("quad");
    }
    gl.disable(gl.BLEND);

    this.onto(null);
    this.use("film");
    this.bind("uTex", 0, this.scene.tex);
    this.bind("uGlow", 1, this.glow[1].tex);
    this.bind("uPage", 2, this.tex.page);
    this.set("uPageSize", paper.w, paper.h, paper.scale, 0);
    this.set("uView", scrollX, scrollY, innerWidth, innerHeight);
    this.set("uSpill", f.spill ?? 0);
    this.set("uReal", f.real);
    this.set("uT", f.t);
    this.set("uFilm", f.film);
    this.one("quad");
  }

  gone(): boolean {
    return this.gl.isContextLost();
  }

  end(): void {
    drop(this.rig);
  }
}
