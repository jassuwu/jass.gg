/**
 * ONE ROOM, ONE RENDERER. Fourteen acts at once would melt the laptop, so
 * this is a single scene with everybody in it: two shadow maps (the spot and
 * the footlights), the floor's mirror at half size, one lit pass with real
 * edges, glass that looks through what is already drawn, and then the air.
 *
 * While the curtain is all there is to see, none of that runs. The page's
 * photograph is hung at the page's own resolution, so the first frame and the
 * last are the page and nobody can find the join.
 */
import type { Rig } from "@/scripts/gl-rig";
import { cached } from "./days";
import { letters, Loom, PASSES, plan } from "./fabric";
import { GLYPHS } from "../mojify/recipe";
import { print } from "../better-splitwise-bill";
import { Cat, litter, type Litter } from "./cat";
import { COIN_FLOATS, Till } from "./coins";
import { CUE } from "./cues";
import eyeUrl from "./eye.png?url";
import * as G from "./glsl";
import {
  chase,
  clamp,
  inverse,
  lens,
  look,
  mix,
  pose,
  ramp,
  sub,
  norm,
  times,
  type Mat,
  type V3,
} from "./maths";
import { chorus, NAME_FLOATS, place, type Block } from "./names";
import { PAPER_FLOATS, Roll } from "./paper";
import {
  body,
  CAP_STRIDE,
  CASE_STRIDE,
  GLOW,
  holes,
  legends,
  Pit,
  widths,
} from "./pit";

/** Every program, for the rig to build while a pointer is still on its way. */
export const SOURCES: Record<string, readonly [string, string]> = {
  curtain: [G.CURTAIN_V, G.CURTAIN_F],
  last: [G.TRI_V, G.LAST_F],
  set: [G.SET_V, G.SET_F],
  lamp: [G.LAMP_V, G.LAMP_F],
  quilt: [G.QUILT_V, G.QUILT_F],
  cat: [G.CAT_V, G.CAT_F],
  catD: [G.CAT_V, G.NOTHING],
  paper: [G.PAPER_V, G.PAPER_F],
  paperD: [G.PAPER_V, G.NOTHING],
  coin: [G.COIN_V, G.COIN_F],
  coinD: [G.COIN_V, G.NOTHING],
  glass: [G.GLASS_V, G.GLASS_F],
  glassD: [G.GLASS_V, G.NOTHING],
  eye: [G.EYE_V, G.EYE_F],
  cap: [G.CAP_V, G.CAP_F],
  hull: [G.HULL_V, G.hullF(holes)],
  dust: [G.DUST_V, G.DUST_F],
  tear: [G.TEAR_V, G.TEAR_F],
  air: [G.TRI_V, G.AIR_F],
  soft: [G.TRI_V, G.SOFT_F],
  down: [G.TRI_V, G.DOWN_F],
  up: [G.TRI_V, G.UP_F],
  ...PASSES,
};

/* One unit per sampler, for good: nothing has to be told twice. */
const UNITS: Record<string, number> = {
  uSpotMap: 8,
  uFootMap: 9,
  uMirror: 1,
  uBehind: 1,
  uNor: 1,
  uGlyphs: 1,
  uBare: 1,
  uBloom: 1,
  uName: 2,
  uAir: 2,
};
const SAMPLERS = [
  ...Object.keys(UNITS),
  ..."uCol uInk uAmp uCells uLegend uGlow uWords uPage uDepth uT uScene".split(
    " ",
  ),
];

/* ---- where everything goes ---- */

export interface Plot {
  narrow: boolean;
  tx: number;
  ty: number;
  /** Where the audience sits, and how it looks. */
  eye: V3;
  pitch: number;
  /** Half the width of stage that can be used, and where the flies begin. */
  wing: number;
  high: number;
  cat: number;
  name: number;
  pile: number;
  board: number;
  boardZ: number;
  eyeAt: V3;
  eyeCell: number;
  paperX: number;
  paperZ: number;
  paperW: number;
  coin: number;
  /** Folds from the middle of the curtain to its edge. */
  folds: number;
}

/** A wide house looks across the stage. A phone looks up into it. */
export function plot(w: number, h: number): Plot {
  const a = w / h;
  const k = clamp((a - 0.5) / 0.8);
  const ty = mix(0.45, 0.3057, k);
  const tx = ty * a;
  const wing = mix(2.45, 4.7, k);
  const d = Math.max(9.8, wing / tx);
  const narrow = k < 0.45;
  return {
    narrow,
    tx,
    ty,
    eye: [0, mix(3.1, 2.55, k), d - 1.5],
    pitch: mix(-0.012, -0.112, k),
    wing,
    high: mix(9, 6.4, k),
    cat: mix(1.5, 1.95, k),
    name: mix(0.33, 0.4, k),
    pile: wing * 0.655,
    board: mix(0.245, 0.33, k),
    boardZ: mix(1.45, 1.3, k),
    eyeAt: [0, mix(6.15, 4.05, k), -4.5],
    eyeCell: mix(0.036, 0.031, k),
    paperX: wing * mix(0.86, 1.07, k),
    paperZ: mix(-1.7, -3.2, k),
    paperW: mix(0.4, 0.66, k),
    coin: mix(0.13, 0.155, k),
    folds: Math.max(4, Math.round((w / 2) * 0.0085 + 1.4)),
  };
}

/* ---- the kit: everything made once, before the lights go down ---- */

export interface Kit {
  cat: Litter;
  eye: ImageBitmap;
  days: Awaited<ReturnType<typeof cached>>;
}
export async function kit(): Promise<Kit> {
  const picture = async (): Promise<ImageBitmap> => {
    const r = await fetch(eyeUrl);
    return createImageBitmap(await r.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
  };
  const [cat, eye, days] = await Promise.all([
    litter(),
    picture(),
    cached(),
    letters(),
  ]);
  return { cat, eye, days };
}

export interface Props {
  /** The page as it stands, the page without its name, and the name alone. */
  page: HTMLCanvasElement;
  bare: HTMLCanvasElement;
  name: HTMLCanvasElement;
  /** Where the name goes, as fractions of the window: x, y, w, h. */
  sig: [number, number, number, number];
  /** Whether the page has it there already. */
  seen: boolean;
  paper: V3;
  lime: V3;
  dark: boolean;
  names: string[];
  fonts: { paper: string; machine: string };
  space: PredefinedColorSpace;
}

/** What the act tells the stage each frame. */
export interface Now {
  t: number;
  dt: number;
  /** Where the light is pointed, in the window: -1..1, y up. */
  spot: [number, number];
  /** Whether that is the reader's doing. */
  led: boolean;
  frozen: boolean;
  /** Move everybody on without lighting them. Only for looking at a moment. */
  unlit?: boolean;
}

interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

const SHADOW = 1024;
const FLOATS = 104;

export class Stage {
  readonly plot: Plot;
  readonly till: Till;
  readonly cat: Cat;
  readonly pit = new Pit();
  private readonly gl: WebGL2RenderingContext;
  private readonly at = new Map<
    string,
    Map<string, WebGLUniformLocation | null>
  >();
  private prog = "";
  private readonly vaos: Record<string, WebGLVertexArrayObject> = {};
  private readonly bufs: Record<string, WebGLBuffer> = {};
  private readonly tex: Record<string, WebGLTexture> = {};
  private readonly blocks: Block[];
  private readonly nameData: Float32Array;
  private readonly rolls: Roll[];
  private readonly counts: Record<string, number> = {};
  private quiltSize: [number, number];
  private quiltPatches: [number, number];
  private scale: number;
  /** The usual gap between frames, and how many there have been to judge by. */
  private gap = 16;
  private frames = 0;
  private last = 0;
  private targets: Target[] = [];
  private show?: {
    ms: WebGLFramebuffer;
    /** The same room at half size, for the glass to look through. */
    small: WebGLFramebuffer;
    one: Target;
    depth: WebGLTexture;
    behind: Target;
    mirror: Target;
    air: Target;
    soft: Target;
    bloom: Target[];
    w: number;
    h: number;
  };
  private flat?: Target;
  private bufferW: number;
  private bufferH: number;
  private aim: V3 = [0, 1.2, -1.2];
  private gaze: V3 = [0, 0, 0];
  private seed = 0;

  constructor(
    rig: Rig,
    private readonly w: number,
    private readonly h: number,
    dpr: number,
    private readonly kit: Kit,
    private readonly props: Props,
  ) {
    const { gl, canvas } = rig;
    this.gl = gl;
    this.bufferW = canvas.width = Math.round(w * dpr);
    this.bufferH = canvas.height = Math.round(h * dpr);
    gl.getExtension("EXT_color_buffer_float");
    for (const light of [gl.RGBA16F, gl.R11F_G11F_B10F]) this.ask(light);
    if ("drawingBufferColorSpace" in gl)
      gl.drawingBufferColorSpace = props.space;
    for (const [name, p] of Object.entries(rig.progs)) {
      gl.useProgram(p);
      const block = gl.getUniformBlockIndex(p, "Frame");
      if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
      const map = new Map<string, WebGLUniformLocation | null>();
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const u = gl.getActiveUniform(p, i)!;
        const l = gl.getUniformLocation(p, u.name);
        map.set(u.name, l);
        if (l && SAMPLERS.includes(u.name)) gl.uniform1i(l, UNITS[u.name] ?? 0);
      }
      this.at.set(name, map);
      this.progs[name] = p;
    }
    /* Retina is for text. Under stage light, three quarters of it will do. */
    this.scale = dpr > 1.4 ? 0.75 : 1;
    const p = (this.plot = plot(w, h));
    this.till = new Till(p.coin, p.wing, p.high);
    this.till.pit = {
      z: p.boardZ,
      top: -0.2,
      half: p.board * 8,
      hit: (at) => this.struck(at),
    };
    this.cat = new Cat(p.cat, p.wing * 1.75);
    this.rolls = [
      new Roll(-p.paperX, p.paperZ, p.paperW, p.high, 0, 0.22),
      new Roll(p.paperX, p.paperZ - 0.2, p.paperW, p.high, 0.25, -0.22),
    ];
    const { sheet, blocks } = chorus(
      props.names,
      props.fonts.paper,
      p.name,
      p.narrow,
      p.pile,
    );
    this.blocks = blocks;
    this.nameData = new Float32Array(blocks.length * NAME_FLOATS);

    this.picture("page", props.page, true);
    this.picture("bare", props.bare, true);
    this.picture("name", props.name, false);
    this.picture("words", sheet, false);
    this.picture("legend", legends(props.fonts.machine), false);
    this.picture("receipt", print(props.fonts.machine, 2.5, new Date()), false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.picture("amp", this.ampersand(), false);
    this.picture("glyphs", this.glyphs(), false);
    this.tex.cells = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex.cells);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      kit.eye,
    );
    this.nearest();
    this.tex.glow = gl.createTexture();
    this.tex.black = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex.black);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
    this.nearest();
    this.shadow("spotMap", SHADOW, SHADOW);
    this.shadow("footMap", SHADOW, SHADOW / 2);
    this.build();

    const wide = p.narrow ? ([1000, 900] as const) : ([1400, 760] as const);
    const pl = plan(53, wide[0], wide[1]);
    const qw = p.wing * (p.narrow ? 2.3 : 2.1);
    this.quiltSize = [qw, (qw * pl.v) / pl.u];
    this.quiltPatches = [pl.u, pl.v];
    const loom = new Loom(gl, this.progs, () => {
      gl.bindVertexArray(this.vaos.quad!);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    const density = 1750 / pl.u / pl.unit;
    [this.tex.cloth, this.tex.weave] = loom.weave(pl, kit.days, density);
    this.open();
  }
  private progs: Record<string, WebGLProgram> = {};

  /* ---- making things ---- */

  private picture(name: string, src: TexImageSource, srgb: boolean): void {
    const { gl } = this;
    const t = (this.tex[name] = gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    if ("unpackColorSpace" in gl)
      gl.unpackColorSpace = srgb ? this.props.space : "srgb";
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      src,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const af = gl.getExtension("EXT_texture_filter_anisotropic");
    if (af) gl.texParameterf(gl.TEXTURE_2D, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  private nearest(): void {
    const { gl } = this;
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  }
  private shadow(name: string, w: number, h: number): void {
    const { gl } = this;
    const t = (this.tex[name] = gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_COMPARE_MODE,
      gl.COMPARE_REF_TO_TEXTURE,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      t,
      0,
    );
    gl.drawBuffers([gl.NONE]);
    this.fbos[name] = fbo;
  }
  private fbos: Record<string, WebGLFramebuffer> = {};

  private ampersand(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#fff";
    g.font = `210px ${this.props.fonts.paper}`;
    g.textAlign = "center";
    const m = g.measureText("&");
    g.fillText(
      "&",
      128,
      128 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
    );
    return c;
  }
  private glyphs(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 64 * GLYPHS.length;
    c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, 64);
    g.fillStyle = g.strokeStyle = "#fff";
    g.lineWidth = 3;
    g.font = `700 62px ${this.props.fonts.machine}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    [...GLYPHS].forEach((s, i) => {
      g.fillText(s, i * 64 + 32, 34);
      g.strokeText(s, i * 64 + 32, 34);
    });
    return c;
  }

  /** A vertex array out of buffers: `[buffer, location, size, instanced]`. */
  private array(
    name: string,
    parts: {
      buf: string;
      data: Float32Array | number;
      at: [number, number][];
      each?: boolean;
    }[],
    index?: Uint16Array,
  ): void {
    const { gl } = this;
    const v = (this.vaos[name] = gl.createVertexArray());
    gl.bindVertexArray(v);
    for (const p of parts) {
      let b = this.bufs[p.buf];
      if (!b) {
        b = this.bufs[p.buf] = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        if (typeof p.data === "number")
          gl.bufferData(gl.ARRAY_BUFFER, p.data * 4, gl.DYNAMIC_DRAW);
        else gl.bufferData(gl.ARRAY_BUFFER, p.data, gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      const stride = p.at.reduce((n, [, size]) => n + size, 0) * 4;
      let from = 0;
      for (const [loc, size] of p.at) {
        if (loc >= 0) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, from);
          if (p.each) gl.vertexAttribDivisor(loc, 1);
        }
        from += size * 4;
      }
    }
    if (index) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      this.counts[name] = index.length;
    }
    gl.bindVertexArray(null);
  }

  private build(): void {
    const { gl, plot: p, kit } = this;
    this.array("quad", [
      {
        buf: "quad",
        data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
        at: [[0, 2]],
      },
    ]);
    this.array("square", [
      {
        buf: "square",
        data: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        at: [[0, 2]],
      },
    ]);
    this.vaos.none = gl.createVertexArray();

    const grid = (
      nx: number,
      ny: number,
      x0: number,
      x1: number,
      y0: number,
      y1: number,
    ): [Float32Array, Uint16Array] => {
      const v: number[] = [];
      const i: number[] = [];
      for (let y = 0; y <= ny; y++)
        for (let x = 0; x <= nx; x++)
          v.push(mix(x0, x1, x / nx), mix(y0, y1, y / ny));
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const a = y * (nx + 1) + x;
          i.push(a, a + 1, a + nx + 1, a + nx + 1, a + 1, a + nx + 2);
        }
      return [new Float32Array(v), new Uint16Array(i)];
    };
    const [cv, ci] = grid(
      Math.min(420, p.folds * 44),
      72,
      -1.34,
      1.34,
      -0.12,
      1.075,
    );
    this.array("curtain", [{ buf: "curtain", data: cv, at: [[0, 2]] }], ci);
    const [qv, qi] = grid(150, 40, 0, 1, 0, 1);
    this.array("quilt", [{ buf: "quilt", data: qv, at: [[0, 2]] }], qi);

    /* A box, for the cat's blocks and the glass. */
    const box: number[] = [];
    const bi: number[] = [];
    for (let axis = 0; axis < 3; axis++)
      for (const s of [-1, 1]) {
        const n = box.length / 6;
        for (const [u, v] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          const q = [0, 0, 0];
          const m = [0, 0, 0];
          q[axis] = m[axis] = s;
          q[(axis + 1) % 3] = u;
          q[(axis + 2) % 3] = v;
          box.push(...q, ...m);
        }
        bi.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
      }
    const B = {
      buf: "box",
      data: new Float32Array(box),
      at: [
        [0, 3],
        [1, 3],
      ] as [number, number][],
    };
    this.array(
      "cat",
      [B, { buf: "blocks", data: kit.cat.blocks, at: [[2, 4]], each: true }],
      new Uint16Array(bi),
    );
    this.array(
      "glass",
      [
        B,
        {
          buf: "names",
          data: this.nameData.length,
          at: [
            [2, 4],
            [3, 4],
            [4, 4],
            [5, 4],
          ],
          each: true,
        },
      ],
      new Uint16Array(bi),
    );

    this.array(
      "paper",
      [
        {
          buf: "paper",
          data: this.rolls.length * this.rolls[0]!.data.length,
          at: [
            [0, 3],
            [1, 3],
            [2, 2],
          ],
        },
      ],
      Roll.index(),
    );

    /* A coin: two faces, a milled edge, and the turned corner between. */
    const cv2: number[] = [];
    const cx: number[] = [];
    const N = 40;
    for (const s of [1, -1]) {
      const mid = cv2.length / 6;
      cv2.push(0, 0, 0.11 * s, 0, 0, s);
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        cv2.push(Math.cos(a) * 0.93, Math.sin(a) * 0.93, 0.11 * s, 0, 0, s);
        if (i) cx.push(mid, mid + i, mid + i + 1);
      }
      const rim = cv2.length / 6;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        const [c, n] = [Math.cos(a), Math.sin(a)];
        cv2.push(
          c * 0.93,
          n * 0.93,
          0.11 * s,
          c * 0.5,
          n * 0.5,
          s * 0.86,
          c,
          n,
          0.065 * s,
          c * 0.95,
          n * 0.95,
          s * 0.3,
          c,
          n,
          0,
          c,
          n,
          0,
        );
        if (i)
          for (let k = 0; k < 2; k++) {
            const a0 = rim + (i - 1) * 3 + k;
            cx.push(a0, a0 + 1, a0 + 3, a0 + 3, a0 + 1, a0 + 4);
          }
      }
    }
    this.array(
      "coin",
      [
        {
          buf: "coin",
          data: new Float32Array(cv2),
          at: [
            [0, 3],
            [1, 3],
          ],
        },
        {
          buf: "coins",
          data: this.till.data.length,
          at: [
            [2, 4],
            [3, 4],
          ],
          each: true,
        },
      ],
      new Uint16Array(cx),
    );

    /* The board. */
    widths.forEach((w, i) =>
      this.array(
        `cap${i}`,
        [
          {
            buf: `cap${i}`,
            data: w.mesh.data,
            at: [
              [0, 3],
              [1, 3],
              [-1, 2],
              [2, 1],
            ],
          },
          {
            buf: "keys",
            data: this.pit.caps.length,
            at: [
              [3, 4],
              [4, 3],
            ],
            each: true,
          },
        ],
        w.mesh.index,
      ),
    );
    if (CAP_STRIDE !== 9 || CASE_STRIDE !== 7)
      throw new Error("the board has changed shape");
    const hull = body();
    this.array(
      "hull",
      [
        {
          buf: "hull",
          data: hull.data,
          at: [
            [0, 3],
            [1, 3],
            [2, 1],
          ],
        },
      ],
      hull.index,
    );

    const dust = new Float32Array(420 * 4).map((_, i) => {
      const s = Math.sin(i * 78.233 + 1.7) * 43758.5453;
      const v = s - Math.floor(s);
      return i % 4 ? v : v * 2 - 1;
    });
    this.array("dust", [{ buf: "dust", data: dust, at: [[0, 4]] }]);

    this.house();
    this.bufs.frame = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.bufs.frame);
    gl.bufferData(gl.UNIFORM_BUFFER, FLOATS * 4 * 4 + 1024, gl.DYNAMIC_DRAW);
  }

  /** The floor, the lip, and cloth hung either side to hide behind. */
  private house(): void {
    const { plot: p } = this;
    const v: number[] = [];
    const ix: number[] = [];
    const quad = (a: V3, b: V3, c: V3, d: V3, n: V3, part: number): void => {
      const o = v.length / 9;
      for (const q of [a, b, c, d]) v.push(...q, ...n, 0, 1, part);
      ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    };
    quad([-14, 0, 0], [14, 0, 0], [-14, 0, -8], [14, 0, -8], [0, 1, 0], 0);
    quad([-14, -3, 0], [14, -3, 0], [-14, 0, 0], [14, 0, 0], [0, 0, 1], 1);
    this.counts.floor = ix.length;
    for (const [z, inner] of [
      [-1.0, 1.03],
      [-2.7, 1.2],
      [-5.2, 1.24],
    ] as const)
      for (const side of [-1, 1]) {
        const n = 70;
        const o = v.length / 9;
        const wide = 6;
        const fold = 0.42;
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          const a = (u * wide * Math.PI * 2) / fold + z;
          const x = side * (p.wing * inner + u * wide);
          const f = Math.sin(a) * 0.12 + Math.sin(a * 0.31) * 0.06;
          const slope = ((Math.cos(a) * 0.12 * Math.PI * 2) / fold) * side;
          const m = norm([-slope, 0, 1]);
          const ao = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(a));
          for (const y of [0, p.high + 1]) v.push(x, y, z + f, ...m, u, ao, 2);
          if (i)
            ix.push(
              o + i * 2 - 2,
              o + i * 2,
              o + i * 2 - 1,
              o + i * 2 - 1,
              o + i * 2,
              o + i * 2 + 1,
            );
        }
      }
    this.array(
      "set",
      [
        {
          buf: "set",
          data: new Float32Array(v),
          at: [
            [0, 3],
            [1, 3],
            [2, 3],
          ],
        },
      ],
      new Uint16Array(ix),
    );
  }

  /* ---- places to draw ---- */

  private target(
    w: number,
    h: number,
    levels = 1,
    format: number = this.gl.RGBA16F,
  ): Target {
    const { gl } = this;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    const t = { fbo, tex, w, h };
    this.targets.push(t);
    return t;
  }

  /**
   * Whether this is more than the machine can do at sixty. The rig's own `Pace`
   * lets twenty-five a second go, which is right for an act that is mostly a
   * page. This one moves everywhere at once, so it gives up sharpness sooner.
   */
  private behindTime(): boolean {
    const now = performance.now();
    if (this.last)
      this.gap += (Math.min(now - this.last, 60) - this.gap) * 0.06;
    this.last = now;
    if (++this.frames < 45 || this.gap < 21 || this.scale <= 0.5) return false;
    this.frames = 0;
    this.gap = 16;
    return true;
  }

  /** The curtain's own target: every pixel the page has, and no more. */
  private open(): void {
    const { gl } = this;
    this.flat = this.target(this.bufferW, this.bufferH);
    gl.bindRenderbuffer(gl.RENDERBUFFER, gl.createRenderbuffer());
    gl.renderbufferStorage(
      gl.RENDERBUFFER,
      gl.DEPTH_COMPONENT24,
      this.bufferW,
      this.bufferH,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer,
    );
    this.stageAt(this.scale);
  }

  /** How finely this card draws an edge in this kind of light, and whether it
   * can at all. It only answers when it has done everything it was given, and
   * the page waits with it: ask before it is given anything. */
  private ask(light: number): void {
    const { gl } = this;
    const can = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      light,
      gl.SAMPLES,
    ) as Int32Array | null;
    const edges = Math.min(4, can?.[0] ?? 0);
    this.edges.set(light, edges);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const made = (
      [
        [gl.COLOR_ATTACHMENT0, light],
        [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
      ] as const
    ).map(([to, format]) => {
      const r = gl.createRenderbuffer();
      const B = gl.RENDERBUFFER;
      gl.bindRenderbuffer(B, r);
      gl.renderbufferStorageMultisample(B, edges, format, 4, 4);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, to, B, r);
      return r;
    });
    const fine =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.deleteFramebuffer(fbo);
    for (const r of made) gl.deleteRenderbuffer(r);
    if (!fine) throw new Error("no stage");
  }

  /**
   * The picture is kept in half the bytes, with no room for alpha, until the
   * sword is out. From there the last pass has to be able to tell the cloth
   * coming down from the picture that was cut, and alpha is how.
   */
  private stageAt(scale: number, alpha = this.alpha): void {
    const { gl } = this;
    this.alpha = alpha;
    const light = alpha ? gl.RGBA16F : gl.R11F_G11F_B10F;
    if (this.show) {
      const s = this.show;
      for (const t of [s.one, s.behind, s.mirror, s.air, s.soft, ...s.bloom]) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      gl.deleteTexture(s.depth);
      gl.deleteFramebuffer(s.ms);
      gl.deleteFramebuffer(s.small);
      for (const r of this.rbs.splice(0)) gl.deleteRenderbuffer(r);
    }
    const w = Math.round(this.bufferW * scale);
    const h = Math.round(this.bufferH * scale);
    const rb = (
      format: number,
      samples: number,
      rw: number,
      rh: number,
    ): WebGLRenderbuffer => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(
        gl.RENDERBUFFER,
        samples,
        format,
        rw,
        rh,
      );
      this.rbs.push(r);
      return r;
    };
    const edges = this.edges.get(light)!;
    const room = (rw: number, rh: number): WebGLFramebuffer => {
      const fbo = gl.createFramebuffer();
      const color = rb(light, edges, rw, rh);
      const deep = rb(gl.DEPTH_COMPONENT24, edges, rw, rh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      for (const [to, what] of [
        [gl.COLOR_ATTACHMENT0, color],
        [gl.DEPTH_ATTACHMENT, deep],
      ] as const)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, to, gl.RENDERBUFFER, what);
      return fbo;
    };
    const ms = room(w, h);

    const one = this.target(w, h, 1, light);
    const depth = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    this.nearest();
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      depth,
      0,
    );

    const half = (n: number, k: number): number =>
      Math.max(2, Math.round(n / k));
    const thin = gl.R11F_G11F_B10F;
    const behind = this.target(half(w, 2), half(h, 2), 3, light);
    const small = room(behind.w, behind.h);
    const mirror = this.target(half(w, 2), half(h, 2), 6, thin);
    const md = rb(gl.DEPTH_COMPONENT24, 0, mirror.w, mirror.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.fbo);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      md,
    );
    const bloom: Target[] = [];
    for (let i = 1; i <= 6; i++)
      bloom.push(this.target(half(w, 2 ** i), half(h, 2 ** i), 1, thin));
    const air = this.target(half(w, 4), half(h, 4));
    const soft = this.target(air.w, air.h);
    this.show = {
      ms,
      small,
      one,
      depth,
      behind,
      mirror,
      air,
      soft,
      bloom,
      w,
      h,
    };
  }
  private rbs: WebGLRenderbuffer[] = [];
  private edges = new Map<number, number>();
  private alpha = false;

  /* ---- drawing ---- */

  private use(name: string): (u: string) => WebGLUniformLocation | null {
    if (this.prog !== name) this.gl.useProgram(this.progs[name]!);
    this.prog = name;
    const map = this.at.get(name)!;
    return (u) => map.get(u) ?? null;
  }
  private bind(unit: number, t: WebGLTexture): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
  }
  private mesh(vao: string, instances = 0): void {
    const { gl } = this;
    gl.bindVertexArray(this.vaos[vao]!);
    const n = this.counts[vao]!;
    if (instances)
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        n,
        gl.UNSIGNED_SHORT,
        0,
        instances,
      );
    else gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, 0);
  }
  private fill(name: string, data: Float32Array, at = 0): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]!);
    gl.bufferSubData(gl.ARRAY_BUFFER, at * 4, data);
  }
  /** Somewhere that is about to be covered. Clearing it is free, and not saying
   * so makes the card fetch the old picture first. */
  private onto(t?: Target): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fbo ?? null);
    gl.viewport(0, 0, t?.w ?? this.bufferW, t?.h ?? this.bufferH);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  private tri(): void {
    this.gl.bindVertexArray(this.vaos.none!);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  /** The performers, whoever is asking: a lamp, the floor, or the house. */
  private company(pass: "shade" | "glass" | "mirror" | "house"): void {
    const { gl, tex } = this;
    const depth = pass === "shade";
    const d = depth ? "D" : "";
    const c = this.cat.at;
    let u = this.use(`cat${d}`);
    const [from, count] = this.kit.cat.range[c.pose];
    gl.uniformMatrix4fv(u("uModel"), false, c.model);
    gl.bindVertexArray(this.vaos.cat!);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.blocks!);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, from * 16);
    gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, count);
    if (this.papers) {
      this.use(`paper${d}`);
      this.bind(0, tex.receipt!);
      gl.bindVertexArray(this.vaos.paper!);
      for (let i = 0; i < this.rolls.length; i++) {
        if (!(this.papers & (1 << i))) continue;
        const o = i * this.rolls[0]!.data.length * 4;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.paper!);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, PAPER_FLOATS * 4, o);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, PAPER_FLOATS * 4, o + 12);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, PAPER_FLOATS * 4, o + 24);
        gl.drawElements(gl.TRIANGLES, this.counts.paper!, gl.UNSIGNED_SHORT, 0);
      }
    }
    if (this.till.count) {
      this.use(`coin${d}`);
      this.bind(0, tex.amp!);
      this.mesh("coin", this.till.count);
    }
    if (pass === "shade" || pass === "mirror") {
      u = this.use(`glass${d}`);
      if (!depth) {
        gl.uniform1f(u("uPlain"), 1);
        this.bind(0, tex.words!);
      }
      this.mesh("glass", this.blocks.length);
    }
  }
  private papers = 0;

  private scenery(now: Now, L: Lamps): void {
    const { gl, tex, plot: p } = this;
    const { t } = now;
    let u = this.use("quilt");
    this.bind(0, tex.cloth!);
    this.bind(1, tex.weave!);
    gl.uniform4f(u("uHang"), 0, 0.03, -5.9, 0);
    gl.uniform2f(u("uSize"), ...this.quiltSize);
    gl.uniform2f(u("uPatches"), ...this.quiltPatches);
    gl.uniform1f(u("uLit"), clamp((t - CUE.quilt) / 1.5));
    this.mesh("quilt");
    if (L.iris > 0) {
      u = this.use("eye");
      this.bind(0, tex.cells!);
      this.bind(1, tex.glyphs!);
      gl.uniformMatrix4fv(
        u("uModel"),
        false,
        pose(p.eyeAt, p.eyeCell, 0.16, 0, Math.sin(t * 0.7) * 0.012),
      );
      gl.uniform2f(u("uGrid"), 108, 66);
      gl.uniform2f(u("uIrisAt"), 49, 23);
      gl.uniform3f(u("uGaze"), this.gaze[0], this.gaze[1], L.lids);
      gl.uniform1f(u("uGain"), 2.6 + 1.2 * L.wash);
      gl.bindVertexArray(this.vaos.none!);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 108 * 66);
    }
  }

  private frame(vp: Mat, eye: V3, mirror: boolean, L: Lamps, t: number): void {
    const { gl } = this;
    const f = new Float32Array(FLOATS);
    f.set(vp, 0);
    f.set(L.spotVP, 16);
    f.set(L.footVP, 32);
    f.set([...eye, mirror ? 1 : 0], 48);
    f.set([...L.spotP, L.spot], 52);
    f.set([...L.spotD, Math.cos(L.wide)], 56);
    f.set([1.05 * 4.4, 1.0 * 4.4, 0.86 * 4.4, Math.cos(L.wide * 0.8)], 60);
    L.gels.forEach((g, i) => {
      f.set([...g.at, 0], 64 + i * 4);
      f.set([...g.to, Math.cos(g.wide)], 72 + i * 4);
      f.set([...g.c, Math.cos(g.wide * 0.55)], 80 + i * 4);
    });
    f.set(
      [1.5 * L.foot, 0.86 * L.foot, 0.4 * L.foot, this.plot.wing * 1.02],
      88,
    );
    f.set([...this.plot.eyeAt, L.iris], 92);
    const s = this.pit.shine;
    f.set([s[0] * 2.4, s[1] * 2.4, s[2] * 2.4, 0], 96);
    f.set([t, L.room, L.wash, 0], 100);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.bufs.frame!);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.bufs.frame!);
  }

  /** Move everybody on by `dt`. Nothing moves once the sword is out. */
  private act(now: Now, eye: V3, view: Mat): void {
    const { t, dt, spot } = now;
    const { plot: p } = this;
    /* Where the light is pointed: through the glass, on to whatever is there. */
    const x = spot[0] * p.tx;
    const y = spot[1] * p.ty;
    const d = norm([
      view[0]! * x + view[1]! * y - view[2]!,
      view[4]! * x + view[5]! * y - view[6]!,
      view[8]! * x + view[9]! * y - view[10]!,
    ]);
    let k = (-1.6 - eye[2]) / d[2];
    if (eye[1] + d[1] * k < 0) k = -eye[1] / d[1];
    const to: V3 = [
      clamp(eye[0] + d[0] * k, -p.wing * 1.2, p.wing * 1.2),
      clamp(eye[1] + d[1] * k, 0, p.high),
      Math.min(-0.15, eye[2] + d[2] * k),
    ];
    for (let i = 0; i < 3; i++)
      this.aim[i] = chase(this.aim[i]!, to[i]!, now.led ? 11 : 4.5, dt);
    this.gaze[0] = chase(
      this.gaze[0]!,
      clamp(this.aim[0] / p.wing, -1, 1) * 7,
      9,
      dt,
    );
    this.gaze[1] = chase(
      this.gaze[1]!,
      clamp(1 - this.aim[1] / 3, -0.4, 1) * 3.4,
      9,
      dt,
    );
    this.cat.step(t, dt, now.led ? this.aim[0] : undefined);
    this.pit.step(t, dt);
    this.till.step(t, dt);
    place(this.blocks, t, this.nameData);
    this.papers = 0;
    this.rolls.forEach((r, i) => {
      if (r.step(t, Math.sin(t * 0.6 + i * 2) * 0.12)) {
        this.papers |= 1 << i;
        this.fill("paper", r.data, i * r.data.length);
      }
    });
    this.fill("names", this.nameData);
    this.fill(
      "coins",
      this.till.data.subarray(
        0,
        Math.max(COIN_FLOATS, this.till.count * COIN_FLOATS),
      ),
    );
    this.fill("keys", this.pit.caps);
  }

  /** Where a throw from this place in the window would land. */
  reach(sx: number, sy: number): { from: V3; to: V3 } {
    const { plot: p } = this;
    const y = p.pitch + sy * p.ty * 0.9;
    const k = Math.min(p.eye[2] + 5, p.eye[1] / Math.max(0.02, -y));
    const z = p.eye[2] - k;
    const from: V3 = [sx * p.tx * 3.2, p.eye[1] - 1.5, p.eye[2] - 3];
    /* Short of the lip there is no stage. There is a keyboard. */
    if (sy < -0.42) {
      const deep = clamp((-0.42 - sy) * 2.2) * 1.3;
      const at = p.boardZ - 0.6 + deep;
      return { from, to: [sx * p.tx * (p.eye[2] - at), -0.1 - deep * 0.4, at] };
    }
    return {
      from,
      to: [clamp(sx * p.tx * k, -p.wing, p.wing), 0.1, clamp(z, -4.8, -0.35)],
    };
  }

  /** A coin came down on the board: whichever key that is goes down too. */
  private struck(at: V3): void {
    const { plot: p, pit } = this;
    pit.press(
      pit.near(at[0] / p.board, (p.boardZ - at[2]) / p.board / Math.cos(0.4)),
    );
    this.till.onLand(at, 0.7, 0, true);
  }

  /**
   * Draw everything once where nobody can see it. The card builds a program
   * the first time it is really used, and that takes a tenth of a second that
   * the first glass name to come on would otherwise have to wait for.
   */
  prime(): void {
    this.papers = 3;
    this.till.count = 1;
    const at = {
      dt: 0,
      spot: [0, 0] as [number, number],
      led: false,
      frozen: true,
    };
    for (const t of [CUE.rise + 0.8, CUE.bow2 + 1, CUE.drop + 0.2])
      this.draw({ ...at, t });
    this.papers = this.till.count = 0;
    this.stageAt(this.scale, false);
  }

  draw(now: Now): void {
    const { gl, plot: p, tex } = this;
    const { t } = now;
    const C = drape(t);
    const inside = C.up > 0.001;
    this.seed = (this.seed + 17.3) % 97;
    if (inside && !now.unlit && this.behindTime())
      this.stageAt((this.scale = Math.max(0.5, this.scale * 0.8)));
    /* The moment after the cut is held still, so this is when nobody can see
       the stage being changed. */
    const alpha = t > CUE.cut + 0.3;
    if (inside && !now.unlit && alpha !== this.alpha)
      this.stageAt(this.scale, alpha);
    gl.disable(gl.CULL_FACE);

    /* The house, very slowly, leans in. */
    const lean = 0.55 * (1 - ramp(CUE.rise, CUE.cut, t));
    const eye: V3 = [p.eye[0], p.eye[1] + lean * 0.1, p.eye[2] + lean];
    const view = look(eye, [
      eye[0],
      eye[1] + Math.sin(p.pitch),
      eye[2] - Math.cos(p.pitch),
    ]);
    const P = lens(p.tx, p.ty, 0.5, 40);
    if (now.unlit) {
      if (inside && !now.frozen) this.act(now, eye, view);
      return;
    }
    const L = lamps(t, p, this.aim);
    let out: Target;

    if (inside) {
      const s = this.show!;
      if (!now.frozen) this.act(now, eye, view);
      const vp = times(P, view);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      /* What is in the way of the two lamps that cast. */
      gl.activeTexture(gl.TEXTURE0 + 8);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + 9);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      for (const [map, m, h] of [
        ["spotMap", L.spotVP, SHADOW],
        ["footMap", L.footVP, SHADOW / 2],
      ] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[map]!);
        gl.viewport(0, 0, SHADOW, h);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.frame(m, eye, false, L, t);
        this.company("shade");
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      this.bind(8, tex.spotMap!);
      this.bind(9, tex.footMap!);

      /* The room, upside down, for the floor to show. */
      const flip = new Float32Array([
        1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
      ]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.mirror.fbo);
      gl.viewport(0, 0, s.mirror.w, s.mirror.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.frame(times(vp, flip), [eye[0], -eye[1], eye[2]], true, L, t);
      this.scenery(now, L);
      this.company("mirror");
      this.wings();
      gl.bindTexture(gl.TEXTURE_2D, s.mirror.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);

      /* And the right way up. */
      this.frame(vp, eye, false, L, t);
      this.glow();
      let u = this.use("set");
      const room = (w: number, h: number): void => {
        this.board(t);
        this.company("house");
        this.wings();
        u = this.use("set");
        this.bind(1, s.mirror.tex);
        gl.uniform2f(u("uRes"), w, h);
        gl.uniform3f(u("uCloth"), ...this.wingCloth());
        gl.bindVertexArray(this.vaos.set!);
        gl.drawElements(gl.TRIANGLES, this.counts.floor!, gl.UNSIGNED_SHORT, 0);
        this.scenery(now, L);
        u = this.use("lamp");
        const shells = p.narrow ? 5 : 9;
        gl.uniform1f(u("uCount"), shells);
        gl.bindVertexArray(this.vaos.square!);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shells);
      };
      const settle = (a: WebGLFramebuffer, b: Target, bits: number): void => {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fbo);
        gl.blitFramebuffer(0, 0, b.w, b.h, 0, 0, b.w, b.h, bits, gl.NEAREST);
      };

      /* Glass looks through the room, softly. It gets a small one of its own,
         and only as much as it can see: stopping the big one half way to look
         at it means carrying every sample of it out to memory and back. */
      const seen = this.through(vp, t);
      if (seen) {
        const b = s.behind;
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.small);
        gl.viewport(0, 0, b.w, b.h);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const [x0, y0] = [
          Math.floor(seen[0]! * b.w),
          Math.floor(seen[1]! * b.h),
        ];
        const [x1, y1] = [Math.ceil(seen[2]! * b.w), Math.ceil(seen[3]! * b.h)];
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x0, y0, x1 - x0, y1 - y0);
        room(b.w, b.h);
        gl.disable(gl.SCISSOR_TEST);
        gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
        settle(s.small, b, gl.COLOR_BUFFER_BIT);
        this.bind(1, b.tex);
        gl.generateMipmap(gl.TEXTURE_2D);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, s.ms);
      gl.viewport(0, 0, s.w, s.h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      room(s.w, s.h);
      this.bind(1, s.behind.tex);
      u = this.use("glass");
      gl.uniform1f(u("uPlain"), 0);
      gl.uniform2f(u("uRes"), s.w, s.h);
      this.bind(0, tex.words!);
      this.mesh("glass", this.blocks.length);
      this.weep(t, s);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      u = this.use("dust");
      gl.uniform4f(u("uPuff"), 0, 0, 0, s.h / p.ty / 2);
      gl.bindVertexArray(this.vaos.dust!);
      gl.drawArrays(gl.POINTS, 0, 420);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      if (C.up < 1) this.curtain(P, t, C);
      settle(s.ms, s.one, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);

      this.onto(s.air);
      u = this.use("air");
      this.bind(0, s.depth);
      gl.uniformMatrix4fv(u("uInv"), false, inverse(vp));
      this.tri();
      this.onto(s.soft);
      u = this.use("soft");
      this.bind(0, s.air.tex);
      gl.uniform2f(u("uPx"), 1 / s.air.w, 1 / s.air.h);
      this.tri();

      u = this.use("down");
      let from = s.one;
      s.bloom.forEach((b, i) => {
        this.onto(b);
        this.bind(0, from.tex);
        gl.uniform2f(u("uPx"), 1 / from.w, 1 / from.h);
        gl.uniform1f(u("uFirst"), i ? 0 : 1);
        this.tri();
        from = b;
      });
      gl.enable(gl.BLEND);
      u = this.use("up");
      gl.uniform1f(u("uK"), 0.82);
      for (let i = s.bloom.length - 1; i > 0; i--) {
        const [a, b] = [s.bloom[i]!, s.bloom[i - 1]!];
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        gl.viewport(0, 0, b.w, b.h);
        this.bind(0, a.tex);
        gl.uniform2f(u("uPx"), 0.5 / a.w, 0.5 / a.h);
        this.tri();
      }
      gl.disable(gl.BLEND);
      out = s.one;
    } else {
      out = this.flat!;
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.viewport(0, 0, out.w, out.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.curtain(P, t, C);
      gl.disable(gl.DEPTH_TEST);
    }

    this.onto();
    const u = this.use("last");
    this.bind(0, out.tex);
    this.bind(1, inside ? this.show!.bloom[0]!.tex : tex.black!);
    this.bind(2, inside ? this.show!.soft.tex : tex.black!);
    gl.uniform2f(u("uView"), this.w, this.h);
    const film =
      ramp(CUE.dim, 1.9, t) * (1 - ramp(CUE.house, CUE.end - 0.5, t));
    gl.uniform4f(u("uFilm"), film, 0.055, 1 - 0.38 * L.wash, this.seed);
    /* His own first stroke, from the foot of the page to its top corner. */
    const as = this.w / this.h;
    const n = norm([1, -0.909 * as, 0]);
    gl.uniform4f(u("uCut"), 0.08 * as, 0, n[0], n[1]);
    const b = t - CUE.cut;
    const long = Math.hypot(0.909 * as, 1);
    const cold =
      b > 0
        ? ramp(0, 0.12, b) *
          (1 - ramp(CUE.thud - CUE.cut, CUE.thud - CUE.cut + 0.25, b))
        : 0;
    gl.uniform4f(
      u("uBlade"),
      clamp(b / 0.13) * (long + 0.1),
      b > 0 ? 2.4 * Math.exp(-Math.max(0, b - 0.1) * 2.6) + 0.35 * cold : 0,
      cold
        ? (0.0025 +
            0.014 * ramp(CUE.sheath - CUE.cut, CUE.drop - CUE.cut + 0.25, b)) *
            cold
        : 0,
      cold,
    );
    this.tri();
  }

  private wingCloth(): V3 {
    return this.props.dark ? [0.03, 0.026, 0.028] : [0.42, 0.39, 0.35];
  }
  private wings(): void {
    const { gl } = this;
    const u = this.use("set");
    gl.uniform3f(u("uCloth"), ...this.wingCloth());
    gl.bindVertexArray(this.vaos.set!);
    const n = this.counts.floor!;
    gl.drawElements(
      gl.TRIANGLES,
      this.counts.set! - n,
      gl.UNSIGNED_SHORT,
      n * 2,
    );
  }

  /** What of the window the glass, or the tear, can see: x0 y0 x1 y1, 0..1. */
  private through(vp: Mat, t: number): number[] | undefined {
    const b = [1, 1, 0, 0];
    const box = (c: number[], h: number[]): void => {
      for (let i = 0; i < 8; i++) {
        const [x, y, z] = c.map((v, k) => v + h[k]! * (i & (1 << k) ? 1 : -1));
        const at = [0, 1, 3].map(
          (k) => vp[k]! * x! + vp[k + 4]! * y! + vp[k + 8]! * z! + vp[k + 12]!,
        );
        const w = Math.max(0.1, at[2]!);
        for (let k = 0; k < 2; k++) {
          const v = clamp((at[k]! / w) * 0.5 + 0.5);
          b[k] = Math.min(b[k]!, v);
          b[k + 2] = Math.max(b[k + 2]!, v);
        }
      }
    };
    for (let i = 0; i < this.nameData.length; i += NAME_FLOATS) {
      const [x, y, z, , hx, hy, hz] = this.nameData.subarray(i, i + 7);
      /* However it is turned, and as far as the light in it can bend. */
      const bent = hz! * 5.4;
      const far = Math.hypot(hx!, hz!) + bent;
      if (y! < 8) box([x!, y!, z!], [far, hx! + hy! + bent, far]);
    }
    const k = t - CUE.bow2 + 0.4;
    const [x, y, z] = this.plot.eyeAt;
    if (k > 0 && k < 2.6) box([x, y / 2, z / 2], [0.9, y / 2 + 0.5, -z / 2]);
    return b[2]! > b[0]! && b[3]! > b[1]! ? b : undefined;
  }

  /** The board's lights, as they are this frame. */
  private glow(): void {
    const { gl, pit, tex } = this;
    this.bind(0, tex.glow!);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      GLOW.w,
      GLOW.h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pit.glow,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  private board(t: number): void {
    const { gl, plot: p, pit, tex } = this;
    const m = pit.model(t, p.board, p.boardZ);
    this.bind(0, tex.glow!);
    let u = this.use("hull");
    gl.uniformMatrix4fv(u("uModel"), false, m);
    gl.uniform3f(u("uTft"), 0.012, 0.03, 0.055);
    this.mesh("hull");
    u = this.use("cap");
    this.bind(0, tex.legend!);
    gl.uniformMatrix4fv(u("uModel"), false, m);
    widths.forEach((w, i) => {
      const name = `cap${i}`;
      gl.bindVertexArray(this.vaos[name]!);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.keys!);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 28, pit.offsets[i]! * 28);
      gl.vertexAttribPointer(
        4,
        3,
        gl.FLOAT,
        false,
        28,
        pit.offsets[i]! * 28 + 16,
      );
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        this.counts[name]!,
        gl.UNSIGNED_SHORT,
        0,
        w.keys.length,
      );
    });
  }

  /** The 404's tear. It is the eye that cries here, and once is enough. */
  private weep(t: number, s: NonNullable<Stage["show"]>): void {
    const { gl, plot: p } = this;
    const k = t - CUE.bow2 + 0.4;
    if (k < 0) return;
    const [x, y, z] = p.eyeAt;
    const grow = ramp(0, 1.1, k);
    const f = Math.max(0, k - 1.25);
    const top = y - p.eyeCell * 27;
    const now = top - 0.5 * 9.8 * f * f;
    if (now < 0.05) return;
    const go = clamp(f / 0.8);
    const u = this.use("tear");
    gl.uniform4f(
      u("uTear"),
      x - p.eyeCell * 8,
      now - 0.1 * grow,
      mix(z + 0.4, -0.3, go),
      0.115 * grow,
    );
    gl.uniform1f(u("uLong"), 1.25 + 0.5 * go);
    gl.uniform3f(u("uRight"), 1, 0, 0);
    gl.uniform2f(u("uRes"), s.w, s.h);
    this.bind(1, s.behind.tex);
    gl.bindVertexArray(this.vaos.square!);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private curtain(P: Mat, t: number, C: Drape): void {
    const { gl, plot: p, props, tex } = this;
    const d = 4.4;
    const u = this.use("curtain");
    const [tx, ty] = [p.tx * d, p.ty * d];
    gl.uniformMatrix4fv(u("uP"), false, P);
    gl.uniform4f(u("uC"), tx, ty, d, t);
    gl.uniform4f(u("uK"), C.fold, p.folds, C.sway, C.land);
    gl.uniform2f(u("uUp"), C.up, C.edge);
    gl.uniform3f(u("uPaper"), ...props.paper);
    gl.uniform4f(
      u("uHouse"),
      C.house,
      C.foot,
      props.dark ? 1 : 0,
      props.seen ? 0 : 1,
    );
    const [sx, sy, sw, sh] = props.sig;
    /* The name's place, on cloth that is still gathered. */
    const squeeze = mix(1, 0.845, C.fold);
    const X = ((sx + sw / 2) * 2 - 1) * tx * squeeze;
    const Y = (1 - (sy + sh / 2) * 2) * ty;
    const r = Math.max(
      sw * tx * (props.seen ? 1.7 : 1.2),
      0.2 * Math.min(tx, ty),
    );
    const wander = 1 - ramp(CUE.find - 0.1, CUE.find + 0.55, t);
    gl.uniform4f(
      u("uSpot"),
      X + wander * tx * 0.35 * (X > 0 ? -1 : 1),
      Y - wander * ty * 0.25,
      r,
      C.spot,
    );
    gl.uniform4f(u("uSig"), sx, sy, sw, sh);
    gl.uniform4f(
      u("uCalm"),
      (sx + sw / 2) * 2 - 1,
      sy + sh / 2,
      Math.max(sw * 1.5, 0.16),
      t > CUE.cut ? 0.72 : 0,
    );
    gl.uniform4f(
      u("uPen"),
      C.pen,
      C.wet,
      /* Dry, it is the page's own name again, to the pixel. */
      t > CUE.cut ? 1 - ramp(CUE.end - 0.7, CUE.end - 0.15, t) : 0,
      props.seen ? 1 : 1 - ramp(CUE.house, CUE.end - 0.7, t),
    );
    gl.uniform3f(u("uLime"), ...props.lime);
    this.bind(0, tex.page!);
    this.bind(1, tex.bare!);
    this.bind(2, tex.name!);
    this.mesh("curtain");
  }
}

/* ---- the lamps, by the clock ---- */

interface Gel {
  at: V3;
  to: V3;
  wide: number;
  c: V3;
}
interface Lamps {
  spotP: V3;
  spotD: V3;
  spotVP: Mat;
  footVP: Mat;
  spot: number;
  wide: number;
  gels: [Gel, Gel];
  foot: number;
  iris: number;
  lids: number;
  room: number;
  wash: number;
}

function lamps(t: number, p: Plot, aim: V3): Lamps {
  /* From a perch at the side, so that it crosses the picture. */
  const spotP: V3 = [-p.wing * 1.12, p.high * 1.12, 5.4];
  const spotD = norm(sub(aim, spotP));
  const all = ramp(CUE.bow - 0.6, CUE.bow + 0.4, t);
  const wide = mix(0.115, 0.15, all);
  const spotVP = times(
    lens(Math.tan(wide * 1.15), Math.tan(wide * 1.15), 2, 26),
    look(spotP, aim),
  );
  const F: V3 = [0, 0.15, 2.4];
  const footVP = times(
    lens(p.wing * 0.5, p.high * 0.21, 0.9, 12),
    look(F, [0, 1.7, -4]),
  );
  const gel = (side: 1 | -1, on: number, c: V3): Gel => {
    const at: V3 = [side * p.wing * 0.92, p.high * 0.93, -5.2];
    const sway = Math.sin(t * 0.42 + side) * 0.5;
    const to = norm(sub([side * -0.4 + sway, 0.4, -1.1], at));
    return { at, to, wide: 0.3, c: [c[0] * on, c[1] * on, c[2] * on] };
  };
  const lift = 1 + all * 0.25;
  const blink = (at: number): number =>
    1 - ramp(at, at + 0.07, t) + ramp(at + 0.1, at + 0.26, t);
  const lids =
    ramp(CUE.eye, CUE.eye + 0.75, t) *
    blink(CUE.eye + 1.5) *
    blink(CUE.quilt + 1.9) *
    blink(CUE.bow2 - 0.5);
  return {
    spotP,
    spotD,
    spotVP,
    footVP,
    wide,
    spot: ramp(CUE.cat - 0.35, CUE.cat + 0.3, t),
    gels: [
      gel(
        -1,
        ramp(CUE.names - 0.4, CUE.names + 0.5, t) * 3.1 * lift,
        [1, 0.42, 0.16],
      ),
      gel(
        1,
        ramp(CUE.paper - 0.4, CUE.paper + 0.5, t) * 3.1 * lift,
        [0.18, 0.46, 1],
      ),
    ],
    foot:
      ramp(CUE.dim + 0.8, 3, t) *
      mix(0.5, 1, ramp(CUE.rise, CUE.up, t)) *
      (1 + all * 0.15),
    iris: ramp(CUE.eye, CUE.eye + 0.6, t) * 1.5,
    lids,
    room: 0.6,
    wash: ramp(CUE.quilt - 0.1, CUE.quilt + 0.2, t) * (1 + all * 0.12),
  };
}

/* ---- the curtain, by the clock ---- */

interface Drape {
  fold: number;
  up: number;
  edge: number;
  sway: number;
  land: number;
  house: number;
  foot: number;
  spot: number;
  pen: number;
  wet: number;
}
function drape(t: number): Drape {
  const late = t > CUE.cut;
  /* It is hauled up from the middle. It comes down as fast as things fall. */
  const lift = (from: number): number => {
    const k = clamp((t - from) / (CUE.up - CUE.rise));
    return k * k * (3 - 2 * k);
  };
  const f = clamp((t - CUE.drop) / (CUE.thud - CUE.drop));
  const fall = 1 - f * f;
  const since = Math.max(0, t - CUE.thud);
  return {
    fold: late
      ? 1 - ramp(CUE.house + 0.1, CUE.end - 0.15, t)
      : ramp(CUE.dim + 0.1, 2.6, t),
    up: late ? fall : lift(CUE.rise),
    edge: late
      ? 1 - clamp((t - CUE.drop - 0.03) / (CUE.thud - CUE.drop)) ** 2
      : lift(CUE.rise + 0.32),
    sway: late
      ? 0.25 +
        0.9 * Math.exp(-since * 1.6) -
        0.25 * ramp(CUE.house, CUE.end - 0.3, t)
      : 0.35 * ramp(0.4, 2.4, t) + ramp(CUE.roll, CUE.rise, t) * 0.4,
    land: late && since > 0 ? Math.exp(-since * 5.5) * Math.cos(since * 15) : 0,
    house: late
      ? ramp(CUE.house, CUE.end - 0.35, t)
      : 1 - ramp(CUE.dim, 2.1, t),
    foot: late
      ? 0.5 * (1 - ramp(CUE.thud, CUE.thud + 0.9, t)) +
        0.3 * (1 - ramp(CUE.house, CUE.end - 0.6, t))
      : ramp(CUE.dim + 0.5, 2.6, t),
    spot: late
      ? ramp(CUE.find, CUE.find + 0.3, t) *
        (1 - ramp(CUE.house, CUE.house + 1.1, t))
      : 0,
    pen: clamp((t - CUE.sign) / (CUE.signed - CUE.sign)),
    wet: 1 - ramp(CUE.house, CUE.end - 0.4, t),
  };
}
