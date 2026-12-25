/** Draws one moment. Everything it needs to know is in `View`; it keeps no time of its own. */
import { letGo } from "@/scripts/let-go";
import * as S from "./shaders";
import { R, SUN, TALL, TEX_W, type Crowd } from "./world";
import {
  FINE,
  GRASS,
  MOST,
  Near,
  TALLNESS,
  budgetFor,
  eyeOf,
  slices,
  type Eye,
} from "./near";
import {
  BIG,
  CORNER as HAND_STRIDE,
  DOWN,
  ELBOW,
  HAND_F,
  HAND_V,
  SIDE,
  WRIST,
  BEHIND,
  hangsAt,
  heldAt,
  leans,
} from "./hand";
import { frame, type Turn } from "./frame";
import type { Unpacked } from "./unpack";
import { BODY_V, SOLO_F } from "./body";
import {
  CROWD_F,
  CROWD_V,
  HELLO_V,
  PICTURE_F,
  PICTURE_V,
  PRESS_F,
  Pictures,
  SNAP_F,
  SNAP_V,
  sitters,
} from "./pictures";
import { CHILD, HELLO, LEVELS, ME, PEOPLE, armsOf, cold } from "./cast";
import { ACCENTS, WEAVE } from "./wear";
import { LASTS, TAIL_F, TAIL_V, tail } from "./tail";

export interface Solo {
  rel: [number, number, number];
  char: number;
  tone: number;
  seed: number;
  id: number;
  yaw: number;
  /** which way is up for them, if it isn't up */ up?: number[];
  thing?: boolean;
  fade?: number;
}
export interface View {
  time: number;
  h: number; // the eye, metres above the grass
  x: number;
  z: number; // and how far it has wandered from the middle of the shaft
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  dark: number;
  thin: number;
  exposure: number;
  fade: number;
  /** how much of the exposure is only that it's getting light */
  day?: number;
  guess: number | null;
  guessAt: [number, number];
  guessLit: number;
  solos: Solo[];
  you: [number, number, number] | null;
  youLit: number;
  moon: { dir: [number, number, number]; sin: number } | null;
  me: number;
  /** how much further down your feet are when they are on the ground */ stand?: number;
  tuck: number;
  lit: number;
  spark: number; // how much of the ball is drawn as one light
  dusk: number; // 0 paper, 1 evening
  /** 1 once you have been shown where you are: lamps out, cold light */
  cold?: number;
  /** the last ten thousand, one light each: how much of them there is, how much of each that you meet (they are drawn as themselves the rest of the time), and how many metres up you have come while the shutter was open */
  tail?: { on: number; known: number[]; rise: number };
  /** down on the grass in front of somebody: where you stand. Whoever holds a light up there is answered by everybody */
  answer?: [number, number] | null;
  /** lights held up: seconds since each went up, and since it came down (-1 while it is still up); it runs out from whoever hangs at `from` */
  hold: number[][];
  from: number;
  /** whoever was touched, how they turn to you, and how much of that they have done; their light goes up with it */
  met: ({ id: number; warm: number } & Turn) | null;
  /** the one who is reading down there: how far they have looked up at you, and how far up their light is, 0 to 1. The one comes before the other */
  hello?: { id: number; look: number; lift: number } | null;
  /** your own hand, and the light in it: 0 is under the picture and 1 is held up */
  hand?: {
    up: number;
    swing: number;
    /** 1 while there is somebody in front of you to leave the middle to */ aside?: number;
  } | null;
}
type Tex = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
/** everything the size of the picture */
interface Sheet {
  w: number;
  h: number;
  ms: WebGLFramebuffer;
  msC: WebGLRenderbuffer;
  msD: WebGLRenderbuffer;
  hdr: Tex;
  chain: Tex[];
  ups: Tex[];
}
/** everything the GPU is asked to run, by name: how a corner is placed, how a pixel is painted, and what each corner brings. Tests read this list too */
export const PROGRAMS: Record<
  string,
  [vertex: string, fragment: string, attributes?: string[]]
> = {
  lut: [S.FULL, S.LUT_F],
  sky: [S.FAR, S.SKY_F],
  ground: [S.GROUND_V, S.GROUND_F, ["aP"]],
  pool: [S.POOL_V, S.POOL_F],
  blade: [S.BLADE_V, S.BLADE_F],
  body: [CROWD_V, CROWD_F],
  snap: [SNAP_V, SNAP_F],
  press: [S.FULL, PRESS_F],
  picture: [PICTURE_V, PICTURE_F],
  solo: [BODY_V, SOLO_F],
  hello: [HELLO_V, CROWD_F],
  dot: [S.DOT_V, S.DOT_F],
  light: [S.LIGHT_V, S.LIGHT_F],
  flare: [S.FLARE_V, S.FLARE_F],
  beam: [S.BEAM_V, S.BEAM_F],
  paper: [S.PAPER_V, S.PAPER_F, ["aP"]],
  hand: [HAND_V, HAND_F, ["aPos", "aZ", "aN", "aLamp"]],
  tail: [TAIL_V, TAIL_F, ["aAt"]],
  down: [S.FULL, S.DOWN_F],
  up: [S.FULL, S.UP_F],
  final: [S.FULL, S.FINAL_F],
};

/** as much as goes to the GPU in one go: bytes of a buffer, and rows of the crowd */
const SPOON = 1 << 18,
  ROWS = 32;
/** From far away the ball is a few pixels wide and everybody's light falls on the same ones. So many lights to a pixel of it look the same as all of them do, and never fewer than this */
const LIGHTS_EACH = 6,
  LIGHTS_LEAST = 3000;
/** half the height of the light that is everyone, against half the height of the picture */
const EVERYONE = 0.07;
/** the accents, as light */
const DYES = new Float32Array(
  ACCENTS.flatMap((h) =>
    [0, 2, 4].map((k) => {
      const v = parseInt(h.slice(k, k + 2), 16) / 255;
      return v * v * (v * 0.3 + 0.7);
    }),
  ),
);
const HAIR = ["dark", "brown", "grey", "white", "any"],
  POSTURE = ["sit", "stand", "lie"],
  KIND = ["lamp", "candle", "bulb", "phone", "tv", "flame", "lantern"];

/** which way somebody on their own is turned, and which way is up for them. You come past the names from above, so what hangs there leans back to be looked at; and whatever hangs turns a little one way, and then back */
const hung = (s: Solo, t: number): Solo => {
  const { face, spins } = PEOPLE[s.char],
    lean = face ? 0.3 : 0.62,
    l = Math.hypot(s.rel[0], s.rel[2]) || 1,
    k = Math.sin(lean) / l;
  return {
    ...s,
    thing: !face,
    yaw: s.yaw + (spins ? 0.45 * Math.sin((t * 2 * Math.PI) / spins) : 0),
    up: s.up ?? [s.rel[0] * k, Math.cos(lean), s.rel[2] * k],
  };
};

export class Renderer {
  gl!: WebGL2RenderingContext;
  w = 0;
  ht = 0;
  /** `lights` are ten thousand people each, `ones` are one */ stats = {
    bodies: 0,
    pictures: 0,
    tris: 0,
    dots: 0,
    lights: 0,
    ones: 0,
    squeeze: 1,
  };
  /** how much of the detail far away there is time for, 1 for all of it */
  detail = 1;
  /** the last picture's camera, for putting words next to things */
  cam: Eye = {
    p: [0, 0, 0],
    X: [1, 0, 0],
    Y: [0, 1, 0],
    Z: [0, 0, 1],
    tx: 1,
    ty: 1,
    px: 1,
    h: 0,
  };
  shown: { id: number; d: number }[] = [];
  /** what each level of each kind of evening costs, finest first; 0 while it is still on its way */
  tris: number[][] = Array.from({ length: LEVELS }, () => PEOPLE.map(() => 0));
  private near!: Near;
  pictures!: Pictures;
  readonly forms: {
    vao: WebGLVertexArrayObject;
    at: number;
    count: number;
    moves: boolean;
  }[][] = Array.from({ length: LEVELS }, () => []);
  private prog = new Map<
    string,
    {
      p: WebGLProgram;
      u: Map<string, WebGLUniformLocation | null>;
      ok: boolean;
    }
  >();
  private cur!: {
    p: WebGLProgram;
    u: Map<string, WebGLUniformLocation | null>;
    ok: boolean;
  };
  private vaoGround!: WebGLVertexArrayObject;
  private vaoPaper!: WebGLVertexArrayObject;
  private none!: WebGLVertexArrayObject;
  private lasts!: WebGLVertexArrayObject;
  private ids!: WebGLBuffer;
  private groundN = 0;
  private paperN = 0;
  private texA!: WebGLTexture;
  private texB!: WebGLTexture;
  private pools!: WebGLTexture;
  private skyT!: Tex;
  private was: { t: WebGLTexture; w: number; h: number } | null = null;
  private holds = new Float32Array(16);
  private lamps = new Float32Array(64 * 4);
  private half = true;
  private samples = 4;
  private sheet: Sheet | null = null;
  private out: Tex | null = null;
  private flat = new Uint32Array(MOST);

  /** a drawing context that can do this, or an error that says what is missing */
  static context(canvas: HTMLCanvasElement): WebGL2RenderingContext {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("no webgl2");
    if (gl.isContextLost()) throw new Error("this canvas has been closed");
    if (
      gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 4 ||
      gl.getParameter(gl.MAX_TEXTURE_SIZE) < 2048
    )
      throw new Error("not enough webgl2");
    return gl;
  }
  private crowd!: Crowd;
  private par: { COMPLETION_STATUS_KHR: number } | null = null;
  /** Comes straight back. After that: `hand`, `fill`, `check` once it is `compiled`, and it can draw */
  constructor(
    canvas: HTMLCanvasElement,
    private lite = false,
  ) {
    this.gl = Renderer.context(canvas);
    const lamp = (who: number, i: number) => {
      const { light: l, posture } = PEOPLE[who];
      this.lamps.set(
        [
          l.at[0],
          l.at[1],
          l.at[2],
          KIND.indexOf(l.kind) + 10 * POSTURE.indexOf(posture),
        ],
        i * 4,
      );
    };
    PEOPLE.forEach((_, i) => lamp(i, i));
    armsOf(PEOPLE).forEach((who, i) => lamp(who, CHILD + i));
    this.start();
  }
  /** Nothing that was on the GPU is there any more: from the top, on the same canvas. After it come `fill`, `more` and `check`, as they did the first time */
  again() {
    this.sheet = this.out = this.was = null;
    this.prog.clear();
    this.own = null;
    this.wet.clear();
    for (const l of this.forms) l.length = 0;
    for (const l of this.tris) l.fill(0);
    this.start();
    for (const _ of this.hand());
  }
  private start() {
    const gl = this.gl;
    this.half = !!(
      gl.getExtension("EXT_color_buffer_float") ||
      gl.getExtension("EXT_color_buffer_half_float")
    );
    gl.getExtension("OES_texture_float_linear");
    gl.getExtension("EXT_float_blend");
    this.par = gl.getExtension("KHR_parallel_shader_compile");
    this.samples = this.lite ? 0 : Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    this.none = gl.createVertexArray()!;
    this.skyT = this.target(96, 160);
  }
  /** the shaders, handed to the driver one a step: all of them at once held the sun up for a third of a second */
  *hand(): Generator<void> {
    for (const [n, [v, f, at]] of Object.entries(PROGRAMS)) {
      this.prog.set(n, this.link(v, f, at ?? []));
      yield;
    }
  }
  /** the browser took the GPU away */
  get lost() {
    return this.gl.isContextLost();
  }
  /** everybody, and what they look like, on to the GPU. Every step is short, so whoever calls it can stop for breath between any two */
  *fill(crowd: Crowd, first: Unpacked): Generator<void> {
    yield* this.looks(first);
    yield* this.sit(crowd);
  }
  /** what they look like, which can be there before they are */
  *looks(first: Unpacked): Generator<void> {
    yield* this.geometry();
    yield* this.more(first);
  }
  /** and everybody */
  *sit(crowd: Crowd): Generator<void> {
    this.crowd = crowd;
    this.near = new Near(
      crowd,
      PEOPLE.map((p) => p.round),
      LEVELS,
    );
    this.pictures = new Pictures(this, sitters(crowd.ch));
    yield;
    yield* this.data();
  }
  /** everybody's picture from every side, out of the first file. A step that says true is enough for one frame. See pictures.ts */
  *portraits(first: Unpacked): Generator<boolean> {
    yield* this.pictures.take(first);
  }
  /** is the driver done with every shader? It doesn't hold anything up to ask this, and it does to ask anything else before the answer is yes */
  compiled() {
    const gl = this.gl,
      q = this.par?.COMPLETION_STATUS_KHR;
    return (
      !q ||
      gl.isContextLost() ||
      [...this.prog.values()].every((p) => gl.getProgramParameter(p.p, q))
    );
  }
  /** how many of the ones it has been given it isn't done with */
  compiling() {
    const gl = this.gl,
      q = this.par?.COMPLETION_STATUS_KHR;
    if (!q || gl.isContextLost()) return 0;
    return [...this.prog.values()].filter(
      (p) => !gl.getProgramParameter(p.p, q),
    ).length;
  }
  /** did they come out right? One a step, for drivers that only start when they are asked. And then the lamplight on the grass, which never changes */
  *check(): Generator<void> {
    yield* this.right();
    yield* this.paintPools();
  }
  *right(): Generator<void> {
    for (const n of this.prog.keys()) {
      this.use(n);
      this.u("uVP");
      yield;
    }
  }
  /** a mark in the queue of work for the GPU, and has it got that far? */
  mark(): WebGLSync | null {
    const gl = this.gl,
      m = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return m;
  }
  dry(m: WebGLSync | null) {
    const gl = this.gl;
    if (!m || gl.isContextLost()) return true;
    if (gl.getSyncParameter(m, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    gl.deleteSync(m);
    return true;
  }
  /** all of them are handed over first and only asked about when used, so the driver can work on them side by side */
  private link(v: string, f: string, at: string[]) {
    const gl = this.gl,
      p = gl.createProgram()!;
    for (const [t, s] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ] as [number, string][]) {
      const o = gl.createShader(t)!;
      gl.shaderSource(o, s);
      gl.compileShader(o);
      gl.attachShader(p, o);
    }
    at.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    return { p, u: new Map(), ok: false };
  }
  use(n: string) {
    this.cur = this.prog.get(n)!;
    if (!this.cur.ok) {
      const gl = this.gl,
        p = this.cur.p;
      this.cur.ok = true;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(
          n +
            ": " +
            gl.getProgramInfoLog(p) +
            (gl.getAttachedShaders(p) ?? [])
              .map((s) => gl.getShaderInfoLog(s))
              .join("\n"),
        );
    }
    this.gl.useProgram(this.cur.p);
  }
  u(n: string) {
    const m = this.cur.u;
    let l = m.get(n);
    if (l === undefined)
      m.set(n, (l = this.gl.getUniformLocation(this.cur.p, n)));
    return l;
  }
  f(n: string, ...v: number[]) {
    const l = this.u(n);
    if (!l) return;
    const g = this.gl;
    v.length === 1
      ? g.uniform1f(l, v[0])
      : v.length === 2
        ? g.uniform2f(l, v[0], v[1])
        : v.length === 3
          ? g.uniform3f(l, v[0], v[1], v[2])
          : g.uniform4f(l, v[0], v[1], v[2], v[3]);
  }
  tex(n: string, unit: number, t: WebGLTexture) {
    const l = this.u(n);
    if (!l) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    this.gl.uniform1i(l, unit);
  }

  /** some more levels of what they look like. They are used as soon as all of it is there */
  *more(u: Unpacked): Generator<void> {
    if (u.stride === HAND_STRIDE) {
      yield* this.mine(u);
      return;
    }
    const gl = this.gl,
      vao = gl.createVertexArray()!,
      vbo = gl.createBuffer()!,
      ibo = gl.createBuffer()!,
      st = u.stride,
      index = new Uint8Array(
        u.index.buffer,
        u.index.byteOffset,
        u.index.byteLength,
      );
    // pictures are drawn in between, so each spoonful says again where it goes
    for (const [kind, b, d] of [
      [gl.ARRAY_BUFFER, vbo, u.corners],
      [gl.ELEMENT_ARRAY_BUFFER, ibo, index],
    ] as const) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(kind, b);
      gl.bufferData(kind, d.byteLength, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      yield;
      for (let o = 0; o < d.byteLength; o += SPOON) {
        gl.bindVertexArray(vao);
        gl.bindBuffer(kind, b);
        gl.bufferSubData(kind, o, d, o, Math.min(SPOON, d.byteLength - o));
        gl.bindVertexArray(null);
        yield;
      }
    }
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, st, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_BYTE, st, 6);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.BYTE, true, st, 8);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, true, st, 10);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, st, 12);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 2, gl.SHORT, true, st, 16);
    if (st > 20)
      for (let k = 0; k < 3; k++) {
        gl.enableVertexAttribArray(7 + k);
        gl.vertexAttribPointer(7 + k, 4, gl.SHORT, true, st, 20 + k * 8);
        gl.enableVertexAttribArray(10 + k);
        gl.vertexAttribPointer(10 + k, 4, gl.BYTE, true, st, 44 + k * 4);
      }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribIPointer(5, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    for (const l of u.levels) {
      this.forms[l.level][l.who] = {
        vao,
        at: l.at,
        count: l.count,
        moves: st > 20,
      };
      this.tris[l.level][l.who] = l.count / 3;
    }
    if (st > 20) this.wet.add("hello");
    // whoever looks up at you can only do that in these two. On a slow phone they'd be too small for them, and go on reading
    if (HELLO >= 0 && this.tris[1][HELLO])
      for (let l = 2; l < LEVELS; l++) this.tris[l][HELLO] = 0;
  }
  /** your own hand; and `wet`: whatever no picture has had in it yet. The first time costs the driver a while, so it is had while nobody is waiting for it */
  private own: { vao: WebGLVertexArrayObject; count: number } | null = null;
  private wet = new Set<"hand" | "hello">();
  private *mine(u: Unpacked): Generator<void> {
    const gl = this.gl,
      vao = gl.createVertexArray()!,
      st = u.stride,
      n = (at: number, size: number, kind: number, from: number) => {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, kind, true, st, from);
      };
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, u.corners, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, u.index, gl.STATIC_DRAW);
    n(0, 3, gl.SHORT, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_BYTE, st, 6);
    n(2, 2, gl.BYTE, 8);
    n(3, 1, gl.UNSIGNED_BYTE, 10);
    gl.bindVertexArray(null);
    this.own = { vao, count: u.index.length };
    this.wet.add("hand");
    yield;
  }
  private *geometry(): Generator<void> {
    const gl = this.gl;
    this.ids = gl.createBuffer()!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
    gl.bufferData(gl.ARRAY_BUFFER, this.flat.byteLength, gl.DYNAMIC_DRAW);
    yield;
    const grid = (rows: number[], cols: number) => {
      const v = new Float32Array(rows.length * (cols + 1) * 2),
        ix = new Uint16Array((rows.length - 1) * cols * 6);
      let n = 0,
        m = 0;
      for (const r of rows)
        for (let j = 0; j <= cols; j++) {
          v[n++] = r;
          v[n++] = (j / cols) * Math.PI * 2;
        }
      for (let i = 0; i + 1 < rows.length; i++)
        for (let j = 0; j < cols; j++) {
          const a = i * (cols + 1) + j,
            b = a + cols + 1;
          ix.set([a, b, a + 1, a + 1, b, b + 1], m);
          m += 6;
        }
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const b = gl.createBuffer()!,
        e = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
      return [vao, m] as const;
    };
    // every pixel works out for itself where on the ball it is, so this only has to be round enough at the edge
    const rows = [0];
    for (
      let t = 0.6 / R;
      t < Math.PI;
      t += Math.min(0.03, Math.max(t * 0.08, 0.6 / R))
    )
      rows.push(t);
    rows.push(Math.PI);
    [this.vaoGround, this.groundN] = grid(rows, 128);
    yield;
    [this.vaoPaper, this.paperN] = grid(
      Array.from({ length: 25 }, (_, i) => i / 24),
      48,
    );
    gl.bindVertexArray(null);
  }
  private *data(): Generator<void> {
    const gl = this.gl,
      H = this.crowd.a.length / 4 / TEX_W,
      mk = () => {
        const t = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA32UI,
          TEX_W,
          H,
          0,
          gl.RGBA_INTEGER,
          gl.UNSIGNED_INT,
          null,
        );
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
        return t;
      };
    this.texA = mk();
    yield;
    this.texB = mk();
    yield;
    for (const [t, d] of [
      [this.texA, this.crowd.a],
      [this.texB, this.crowd.b],
    ] as const)
      for (let y = 0; y < H; y += ROWS) {
        const n = Math.min(ROWS, H - y);
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          y,
          TEX_W,
          n,
          gl.RGBA_INTEGER,
          gl.UNSIGNED_INT,
          d,
          y * TEX_W * 4,
        );
        yield;
      }
    this.lasts = gl.createVertexArray()!;
    gl.bindVertexArray(this.lasts);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, tail().at, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    yield;
  }
  private target(w: number, h: number) {
    const gl = this.gl,
      t = gl.createTexture()!,
      f = gl.createFramebuffer()!;
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (this.half)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA16F,
        w,
        h,
        0,
        gl.RGBA,
        gl.HALF_FLOAT,
        null,
      );
    else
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
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      0,
    );
    return { t, f, w, h };
  }
  /** everyone's lamp, on the grass under them. The planet doesn't move, so once is enough */
  *paintPools(): Generator<void> {
    const gl = this.gl,
      n = 1024,
      t = this.target(n, n);
    this.pools = t.t;
    gl.viewport(0, 0, n, n);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // everybody within sixty metres sits in one run of the list
    const { tall, theta } = this.crowd;
    let to = tall;
    while (to < theta.length && theta[to] * R < 70) to++;
    for (let i = tall; i < to; i += 4000) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.f);
      gl.viewport(0, 0, n, n);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.none);
      this.use("pool");
      this.tex("uA", 0, this.texA);
      this.tex("uB", 1, this.texB);
      gl.uniform4fv(this.u("uLamp[0]"), this.lamps);
      gl.uniform1i(this.u("uFirst"), i);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, Math.min(4000, to - i));
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      yield;
    }
  }

  /** how big the canvas is, and how much of that is really worked out: with `sharp` under 1 it is drawn in a corner of the same sheet and stretched, so changing it costs nothing */
  size(w: number, h: number, sharp = 1) {
    if (w !== this.sheet?.w || h !== this.sheet.h) {
      const c = this.gl.canvas as HTMLCanvasElement;
      c.width = w;
      c.height = h;
      this.drop(this.sheet);
      this.sheet = this.sheetOf(w, h);
    }
    this.w = Math.max(16, Math.round(w * sharp));
    this.ht = Math.max(16, Math.round(h * sharp));
  }
  private sheetOf(w: number, h: number): Sheet {
    const gl = this.gl,
      ms = gl.createFramebuffer()!,
      msC = gl.createRenderbuffer()!,
      msD = gl.createRenderbuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    gl.bindRenderbuffer(gl.RENDERBUFFER, msC);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      this.samples,
      this.half ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER,
      msC,
    );
    gl.bindRenderbuffer(gl.RENDERBUFFER, msD);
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
      msD,
    );
    const chain: Tex[] = [],
      ups: Tex[] = [];
    let a = w >> 1,
      b = h >> 1;
    for (let i = 0; i < 6 && a > 4 && b > 4; i++) {
      chain.push(this.target(a, b));
      if (i) ups.push(this.target(chain[i - 1].w, chain[i - 1].h));
      a >>= 1;
      b >>= 1;
    }
    return { w, h, ms, msC, msD, hdr: this.target(w, h), chain, ups };
  }
  private drop(s: Sheet | null) {
    if (!s) return;
    const gl = this.gl;
    gl.deleteFramebuffer(s.ms);
    gl.deleteRenderbuffer(s.msC);
    gl.deleteRenderbuffer(s.msD);
    for (const t of [s.hdr, ...s.chain, ...s.ups]) {
      gl.deleteTexture(t.t);
      gl.deleteFramebuffer(t.f);
    }
  }

  /** remember the picture that is up now, to fade from it into the next one */
  keep() {
    if (!this.sheet) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE7);
    const { w, h } = this.sheet;
    if (this.was && this.was.w === w && this.was.h === h) {
      gl.bindTexture(gl.TEXTURE_2D, this.was.t);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
      return;
    }
    if (this.was) gl.deleteTexture(this.was.t);
    this.was = { t: gl.createTexture()!, w, h };
    gl.bindTexture(gl.TEXTURE_2D, this.was.t);
    /* RGB, not incomerank's RGBA: the canvas has no alpha to copy, and Chrome refuses. */
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, w, h, 0);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }
  /** one picture at a size of its own, that never touches the canvas. Rows from the top, RGBA */
  still(v: View, w: number, h: number): Uint8ClampedArray {
    const gl = this.gl,
      most = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      k = Math.min(1, most / Math.max(w, h));
    if (k < 1) throw new Error(`no bigger than ${most} pixels a side`);
    const keep = {
        detail: this.detail,
        w: this.w,
        ht: this.ht,
        sheet: this.sheet,
        cam: this.cam,
        shown: this.shown,
      },
      t = gl.createTexture()!,
      f = gl.createFramebuffer()!,
      px = new Uint8Array(w * h * 4);
    this.shown = [];
    gl.activeTexture(gl.TEXTURE7);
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      0,
    );
    this.w = w;
    this.ht = h;
    this.detail = 1;
    this.sheet = this.sheetOf(w, h);
    this.out = { t, f, w, h };
    try {
      this.draw(v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    } finally {
      this.drop(this.sheet);
      gl.deleteTexture(t);
      gl.deleteFramebuffer(f);
      this.out = null;
      this.w = keep.w;
      this.ht = keep.ht;
      this.detail = keep.detail;
      this.sheet = keep.sheet;
      this.cam = keep.cam;
      this.shown = keep.shown;
    }
    const up = new Uint8ClampedArray(px.length),
      row = w * 4;
    for (let y = 0; y < h; y++)
      up.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    return up;
  }
  /** the page's paper, before the evening comes on */
  paper() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(244 / 255, 240 / 255, 231 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  /** give the memory back */
  close() {
    letGo(this.gl);
  }

  draw(v: View) {
    for (const _ of this.painting(v));
  }
  /** the same picture one brush at a time, for trying them all before anybody looks */
  *painting(v: View): Generator<void> {
    v = { ...v, solos: v.solos.map((s) => hung(s, v.time)) };
    const gl = this.gl,
      asp = this.w / this.ht,
      eye = eyeOf(v, this.w, this.ht),
      { p: cam, X, Y, Z, tx, ty, px } = eye;
    this.cam = eye;
    const vp = new Float32Array([
      X[0] / tx,
      Y[0] / ty,
      0,
      Z[0],
      X[1] / tx,
      Y[1] / ty,
      0,
      Z[1],
      X[2] / tx,
      Y[2] / ty,
      0,
      Z[2],
      0,
      0,
      0,
      0,
    ]);
    const dip = Math.acos(R / (R + Math.max(0, v.h)));
    const air = () => {
      this.f("uCam", cam[0], cam[1], cam[2]);
      this.f("uSun", ...SUN);
      this.f("uHigh", v.h);
      this.f("uDark", v.dark);
      this.f("uThin", v.thin);
      this.f("uDip", dip);
      this.f("uTime", v.time);
      this.f("uLit", v.lit);
      this.f("uCold", v.cold ?? 0);
      this.f("uPx", px);
      const l = this.u("uVP");
      if (l) gl.uniformMatrix4fv(l, false, vp);
      this.tex("uA", 0, this.texA);
      this.tex("uB", 1, this.texB);
      this.tex("uPools", 2, this.pools);
      this.tex("uSkyT", 5, this.skyT.t);
      const m = this.u("uLamp[0]");
      if (m) gl.uniform4fv(m, this.lamps);
      const q = this.u("uAcc[0]");
      if (q) gl.uniform3fv(q, DYES);
      const w = this.u("uHold[0]");
      if (w) {
        gl.uniform2fv(w, this.holds);
        this.f("uHoldAt", v.from);
        this.f(
          "uAnswer",
          v.answer?.[0] ?? 0,
          v.answer?.[1] ?? 0,
          v.answer ? 1 : 0,
        );
      }
      if (v.met) {
        const { nod, neck } = v.met;
        this.f("uMet", v.met.id, v.met.yaw, v.met.warm);
        this.f("uNod", nod[0], nod[1], nod[2], nod[3]);
        this.f("uNeck", neck[0], neck[1], neck[2]);
      } else this.f("uMet", -1, 0, 0);
    };
    // their light goes where their hand goes
    if (HELLO >= 0) {
      const { light, later } = PEOPLE[HELLO],
        sees = this.tris[0][HELLO] > 0 || this.tris[1][HELLO] > 0;
      this.up = sees && later && v.hello ? v.hello : { look: 0, lift: 0 };
      for (let k = 0; k < 3; k++)
        this.lamps[HELLO * 4 + k] = this.along(light.at[k], (q) => q.at[k]);
    }
    this.holds.fill(-1);
    v.hold.slice(-8).forEach((h, i) => this.holds.set(h, i * 2));
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyT.f);
    gl.viewport(0, 0, this.skyT.w, this.skyT.h);
    this.use("lut");
    this.f("uCold", v.cold ?? 0);
    this.f("uSun", ...SUN);
    this.f("uDark", v.dark);
    this.f("uThin", v.thin);
    this.f("uDip", dip);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    yield;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sheet!.ms);
    gl.viewport(0, 0, this.w, this.ht);
    gl.clearDepth(1);
    gl.clearColor(0, 0, 0, 1);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    /* the nearest first and the sky last, so that nothing is painted that somebody then stands in front of */
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.stats = {
      bodies: 0,
      pictures: 0,
      tris: 0,
      dots: 0,
      lights: 0,
      ones: 0,
      squeeze: 1,
    };
    const ballPx = (R / Math.max(1, R + v.h)) * px,
      ball = ballPx > 1.2,
      grass = v.h < 26 ? this.grassAt(eye) : [];
    if (ball) this.stats.tris += this.groundN / 3;
    for (const g of grass) this.stats.tris += g.count * (g.corners - 2);
    if (v.tail) this.stats.tris += 2 * LASTS;
    if (v.guess !== null) this.stats.tris += this.paperN / 3;
    if (this.wet.delete("hand"))
      this.held(eye, air, { ...v, hand: { up: 0, swing: 0 } });
    if (this.wet.delete("hello")) this.greets(0, 0, air, 3); // under the picture, and one small triangle
    const hand = v.hand && this.own ? this.held(eye, air, v) : null;
    this.myLight =
      hand && v.dusk < 1
        ? this.whereRel(hand, eye.X, eye.Y, eye.Z, eye.tx, eye.ty)
        : null;
    if (hand) yield;
    this.solos(v, air);
    yield;
    /* people, near enough to have faces and hands. Under so many pixels tall they become a dot with a head */
    let from = 9 * Math.sqrt(px / 860);
    if (v.h < 9000) {
      from = this.people(eye, air, v.met);
      yield;
    }
    // however high the guess hangs you can find it: it looks no smaller than it does from here
    const guess =
      v.guess === null
        ? null
        : [
            v.guessAt[0] - cam[0],
            Math.sqrt(
              (R + v.guess) ** 2 - v.guessAt[0] ** 2 - v.guessAt[1] ** 2,
            ) - cam[1],
            v.guessAt[1] - cam[2],
          ];
    if (guess) {
      const near = Math.min(1, 9.5 / ty / Math.hypot(...guess));
      guess.forEach((q, i) => (guess[i] = q * near));
    }
    if (guess) {
      this.use("paper");
      air();
      this.f("uAt", guess[0], guess[1], guess[2]);
      this.f("uSize", 0.62);
      gl.bindVertexArray(this.vaoPaper);
      gl.drawElements(gl.TRIANGLES, this.paperN, gl.UNSIGNED_SHORT, 0);
      yield;
    }
    if (grass.length) {
      this.use("blade");
      air();
      gl.bindVertexArray(this.none);
      for (const g of grass) {
        this.f("uSlice", g.first, g.per, g.from, g.to);
        this.f("uBend", g.corners > 3 ? 1 : 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, g.corners, g.count);
      }
      yield;
    }
    /* the rest of them */
    const { tall, theta, count } = this.crowd;
    const lim =
      Math.acos(R / (R + Math.max(0, v.h))) + Math.acos(R / (R + TALL)) + 0.01;
    let lo = tall,
      hi = count;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (theta[m] < lim) lo = m + 1;
      else hi = m;
    }
    const upto = lo;
    gl.bindVertexArray(this.none);
    /* only as far as somebody is more than a pixel tall. The high ones are in order of height, so it is one run of them */
    const reach = (px * TALLNESS) / 1.1,
      dots = [
        [this.above(v.h - reach), this.above(v.h + reach)],
        [tall, v.h < reach + TALL ? upto : tall],
      ].filter(([a, b]) => b > a);
    if (v.h < 9000 && dots.length) {
      this.use("dot");
      air();
      this.f("uFrom", from);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      for (const [a, b] of dots) {
        gl.drawArrays(gl.POINTS, a, b - a);
        this.stats.dots += b - a;
      }
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      yield;
    }
    if (ball) {
      this.use("ground");
      air();
      gl.bindVertexArray(this.vaoGround);
      gl.drawElements(gl.TRIANGLES, this.groundN, gl.UNSIGNED_SHORT, 0);
      yield;
    }
    gl.bindVertexArray(this.none);
    this.use("sky");
    air();
    this.f("uRx", ...(X as [number, number, number]));
    this.f("uRy", ...(Y as [number, number, number]));
    this.f("uRz", ...(Z as [number, number, number]));
    this.f("uTan", tx, ty);
    this.f("uMoon", ...(v.moon?.dir ?? [0, 1, 0]), v.moon?.sin ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    yield;
    /* lights, each adding to what is behind it */
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    if (ball && v.spark < 1) {
      const full = this.sheet!.w,
        sharp = this.w / full,
        wide = px / sharp;
      this.use("light");
      air();
      this.f("uSharp", sharp);
      this.f("uMin", 2.4 * (wide / 860) ** 0.6 * sharp);
      this.f("uMaxPt", 420);
      this.f("uStar", Math.sqrt(this.w * this.ht) / 930);
      gl.bindVertexArray(this.none);
      this.f(
        "uGain",
        (1 - v.spark) *
          (1 +
            0.8 *
              Math.min(
                1,
                Math.max(0, Math.log10(Math.max(v.h, 1) / 30) / 1.6),
              )),
      );
      const run = (
        from: number,
        to: number,
        every: number,
        blend: number,
        low: number,
        high: number,
      ) => {
        const n = Math.ceil((to - from) / every);
        if (n <= 0) return;
        gl.uniform1i(this.u("uFrom"), from);
        gl.uniform1i(this.u("uEvery"), every);
        this.f("uBlend", blend);
        this.f("uKeep", low, high);
        gl.drawArrays(gl.POINTS, 0, n);
        this.stats.lights += n;
      };
      // the last figure is ten thousand people, and when those are here themselves it isn't
      const last = v.tail ? tall - 1 : tall;
      // how many of them there are to one that could be told apart
      const many =
        upto /
        Math.max(
          LIGHTS_LEAST,
          LIGHTS_EACH * this.detail * Math.PI * ballPx * ballPx,
        );
      if (many <= 1) {
        run(0, last, 1, 0, 0, 0);
        run(tall, upto, 1, 0, 0, 0);
      } else {
        // half of them go quietly while it gets a third further away, and then they needn't be asked about. The ones who hang well clear of the ball are all there, one by one
        const l = Math.log2(many),
          out = Math.min(1, (l - Math.floor(l)) / 0.4),
          every = 2 ** (Math.floor(l) + (out < 1 ? 0 : 1)),
          blend = out < 1 ? out : 0;
        run(0, this.above(0.06 * v.h), every, blend, 1, 0);
        run(tall, upto, every, blend, 1, 0);
        run(this.above(0.04 * v.h), last, 1, 0, 0, 1);
      }
      yield;
    }
    if (v.tail) {
      this.use("tail");
      air();
      this.f("uHalf", this.w / 2, this.ht / 2);
      this.f("uStar", Math.sqrt(this.w * this.ht) / 930);
      this.f("uShow", v.tail.on);
      this.f("uRise", v.tail.rise);
      const call = v.answer ? v.hold[v.hold.length - 1] : null;
      this.f("uCall", call?.[0] ?? -1, call?.[1] ?? -1);
      const k = this.u("uKnown[0]");
      if (k) gl.uniform1fv(k, v.tail.known);
      gl.bindVertexArray(this.lasts);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, LASTS);
      this.stats.ones = LASTS;
      yield;
    }
    const flare = (rel: number[], size: number, c: number[]) => {
      this.use("flare");
      air();
      this.f("uAt", rel[0], rel[1], rel[2]);
      this.f("uSize", size);
      this.f("uAsp", 1 / asp, 1);
      this.f("uCol", c[0], c[1], c[2]);
      gl.bindVertexArray(this.none);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    if (guess) {
      const d = Math.hypot(...guess);
      flare(guess, 0.8 / d / ty, [
        1.0 * v.guessLit,
        0.2 * v.guessLit,
        0.12 * v.guessLit,
      ]);
    }
    if (hand) {
      const d = Math.hypot(...hand);
      flare(hand, 0.2 / d / ty, [0.62, 0.13, 0.06]);
    }
    /* all of them, as one light. It takes over from the ball while that gets smaller, and then it stays as big as this however far away it is. You are the red in the middle of it */
    if (v.spark > 0)
      flare(
        [-cam[0], -cam[1], -cam[2]],
        Math.max(EVERYONE, (1.5 * ballPx) / px / ty),
        (v.cold ? [0.78, 0.9, 1.05] : [1.3, 0.8, 0.4]).map(
          (c) => c * v.spark * (v.you ? 1 - 0.7 * v.youLit : 1),
        ),
      );
    if (v.you) {
      const g = [v.you[0] - cam[0], v.you[1] - cam[1], v.you[2] - cam[2]],
        d = Math.hypot(...g);
      const far = 1 + 0.9 * v.spark;
      flare(g, Math.max(0.022, 0.5 / d / ty), [
        1.7 * far * v.youLit,
        0.26 * v.youLit,
        0.13 * v.youLit,
      ]);
    }
    for (const s of v.solos) {
      const { light, beams } = PEOPLE[s.char],
        { T, U, F } = frame(s.up ?? [0, 1, 0], s.yaw),
        fade = s.fade ?? 1,
        turned = (a: number[]) =>
          T.map((_, i) => T[i] * a[0] + U[i] * a[1] + F[i] * a[2]),
        k = cold(light.kind);
      const shine = (at: number[], power: number, big: number) => {
        const g = turned(at).map((q, i) => q + s.rel[i]);
        flare(
          g,
          Math.max(0.012, big / Math.hypot(...g) / ty),
          (k || (v.cold && !beams) ? [0.36, 0.46, 0.62] : [0.62, 0.3, 0.1]).map(
            (q) => q * fade * power,
          ),
        );
      };
      if (!beams) {
        shine(light.at, 1, k ? 0.26 : 0.42);
        continue;
      }
      // a light that is sent somewhere is only bright from in front of it
      for (const b of beams) {
        const at = turned(b.at).map((q, i) => q + s.rel[i]),
          l = Math.hypot(...b.to),
          to = turned(b.to).map((q) => q / l),
          far = Math.hypot(...at),
          us = Math.max(
            0,
            -(at[0] * to[0] + at[1] * to[1] + at[2] * to[2]) / far,
          );
        shine(b.at, 0.25 + 1.1 * us ** 3, 0.34);
        this.use("beam");
        air();
        this.f("uAt", at[0], at[1], at[2]);
        this.f("uTo", to[0], to[1], to[2]);
        this.f("uCone", b.from, b.wide, b.long, b.power * fade);
        this.f("uCol", 0.5, 0.36, 0.2);
        gl.bindVertexArray(this.none);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 26);
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    yield;
    yield* this.post(v);
  }

  /** the first of the high ones who hangs at least so many metres up */
  private above(m: number) {
    const { income, tall } = this.crowd;
    let lo = 0,
      hi = tall;
    while (lo < hi) {
      const k = (lo + hi) >> 1;
      if (income[k] < m) lo = k + 1;
      else hi = k;
    }
    return lo;
  }
  /** everybody with a body; says under how many pixels tall they don't get one */
  private people(eye: Eye, air: () => void, met: View["met"]): number {
    const gl = this.gl,
      { near, flat, forms } = this;
    near.look(
      eye,
      this.tris,
      budgetFor(this.w, this.ht) * this.detail - this.stats.tris,
      this.pictures.ripe,
      met,
    );
    this.shown = near.shown;
    this.stats.bodies += near.bodies;
    this.stats.pictures = near.far.n;
    this.stats.tris += near.tris;
    this.stats.squeeze = near.squeeze;
    let o = 0;
    const at = near.lists.map((l) =>
        l.map((k) => {
          const from = o;
          flat.set(k.n === k.a.length ? k.a : k.a.subarray(0, k.n), o);
          o += k.n;
          return from;
        }),
      ),
      far = o;
    flat.set(near.far.a.subarray(0, near.far.n), o);
    o += near.far.n;
    if (this.pictures.try(this.ids)) this.portray(0, 1, air);
    if (!o) return near.from;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
    gl.bufferData(gl.ARRAY_BUFFER, flat.byteLength, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flat, 0, o);
    this.use("body");
    air();
    this.f("uSolo", 0, 0, 0, 0);
    let on: unknown = null;
    const moves = (l: number, c: number) => c === HELLO && forms[l][c]?.moves;
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); // whoever is on their way to being a picture is partly gone
    // the ones who are big first, and then the rest, so that few pixels are painted twice
    for (const [a, b] of [
      [0, 3],
      [3, LEVELS],
    ])
      PEOPLE.forEach((_, c) => {
        let posed = false;
        for (let l = a; l < b; l++) {
          const k = near.lists[l][c],
            m = forms[l][c];
          if (!k.n || moves(l, c)) continue;
          if (!posed) {
            this.pose(c);
            posed = true;
          }
          if (on !== m.vao) {
            gl.bindVertexArray(m.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
            on = m.vao;
          }
          gl.vertexAttribIPointer(5, 1, gl.UNSIGNED_INT, 0, at[l][c] * 4);
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            m.count,
            gl.UNSIGNED_INT,
            m.at * 4,
            k.n,
          );
        }
      });
    // and the one who may be looking at you
    for (let l = 0; l < 2; l++)
      if (near.lists[l][HELLO]?.n && moves(l, HELLO))
        this.greets(l, at[l][HELLO], air);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    if (near.far.n) this.portray(far, near.far.n, air);
    return near.from;
  }
  private portray(from: number, n: number, air: () => void) {
    const gl = this.gl;
    this.use("picture");
    air();
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.pictures.draw(this.ids, from, n, this.samples > 1);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }
  /** the one who may look up at you, whoever is `at` in the list of who is near */
  private greets(l: number, at: number, air: () => void, some = Infinity) {
    const gl = this.gl,
      m = this.forms[l][HELLO];
    this.use("hello");
    air();
    this.f("uSolo", 0, 0, 0, 0);
    this.pose(HELLO);
    this.f("uHello", this.up.look, this.up.lift);
    this.f(
      "uLids",
      this.along(PEOPLE[HELLO].lids, (q) => q.lids),
    );
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
    gl.vertexAttribIPointer(5, 1, gl.UNSIGNED_INT, 0, at * 4);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      Math.min(some, m.count),
      gl.UNSIGNED_INT,
      m.at * 4,
      1,
    );
  }
  /** what is a number for each of the four moments of theirs, now */
  private up = { look: 0, lift: 0 };
  private along(
    first: number,
    of: (m: { at: number[]; lids: number }) => number,
  ) {
    const [L, H, U] = PEOPLE[HELLO].later!.map(of),
      { look: a, lift: t } = this.up;
    return (
      first +
      (L - first) * a +
      (H - L) * 4 * t * (1 - t) +
      (U - L) * t * (2 * t - 1)
    );
  }
  /** where your own light is in the picture, while there's somewhere else it could be lost in */
  private myLight: { x: number; y: number; d: number } | null = null;
  /** your own hand, hung on the eye; and where its light is */
  private held(eye: Eye, air: () => void, v: View): number[] {
    const gl = this.gl,
      { Z } = eye,
      m = this.own!,
      h = v.hand!,
      at = heldAt(eye.tx, eye.ty, h.up, v.time, h.aside),
      world = (q: number[]) =>
        X.map((_, i) => X[i] * q[0] + Y[i] * q[1] + Z[i] * q[2]),
      rel = Z.map((_, i) => eye.X[i] * at[0] + eye.Y[i] * at[1] + Z[i] * at[2]),
      tilt = 0.55 * (1 - h.up),
      lean = leans(eye.tx),
      X = eye.X.map((q, i) => q * Math.cos(lean) + eye.Y[i] * Math.sin(lean)),
      Y = eye.Y.map((q, i) => q * Math.cos(lean) - eye.X[i] * Math.sin(lean));
    // down for the light is down on the planet, and a little of down in the picture so that it stays in it
    const up = eye.p.map((q) => q / Math.hypot(...eye.p)),
      own = [X, Y, Z].map((a) => -(a[0] * up[0] + a[1] * up[1] + a[2] * up[2])),
      d = [
        own[0] * 0.6 + 0.02 * Math.sin(v.time * 1.7) + h.swing * 0.5,
        own[1] * 0.6 - 0.4,
        own[2] * 0.6 + h.swing,
      ],
      l = Math.hypot(...d),
      hang = hangsAt(d.map((q) => q / l)),
      pivot = ELBOW,
      c = Math.cos(tilt),
      s = Math.sin(tilt),
      y = hang[1] - pivot[1],
      z = hang[2] - pivot[2],
      light = world([
        hang[0],
        pivot[1] + y * c - z * s,
        pivot[2] + y * s + z * c + BEHIND,
      ]).map((q, i) => q + rel[i]);
    this.use("hand");
    air();
    this.f("uAt", rel[0], rel[1], rel[2]);
    this.f("uX", X[0], X[1], X[2]);
    this.f("uY", Y[0], Y[1], Y[2]);
    this.f("uZ", Z[0], Z[1], Z[2]);
    this.f("uTilt", tilt);
    this.f("uGlow", 1);
    this.f("uWrist", ...(WRIST as [number, number, number]));
    this.f("uDown", ...(DOWN as [number, number, number]));
    this.f("uSide", ...(SIDE as [number, number, number]));
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
    this.use("paper");
    air();
    this.f("uAt", light[0], light[1], light[2]);
    this.f("uSize", BIG);
    gl.bindVertexArray(this.vaoPaper);
    gl.drawElements(gl.TRIANGLES, this.paperN, gl.UNSIGNED_SHORT, 0);
    this.stats.tris += (m.count + this.paperN) / 3;
    return light;
  }
  /** which blades of grass there are to draw. From high up they needn't bend */
  private grassAt(e: Eye) {
    return [GRASS.near, GRASS.far].flatMap((g, k) =>
      slices(e, g.from, g.to).map(([first, n]) => ({
        first: first * g.per,
        per: g.per,
        from: g.from,
        to: g.to,
        count: n * g.per,
        corners: k || e.h > 9 ? 3 : 7,
      })),
    );
  }
  private pose(c: number) {
    const { pivots: p, lids, tops, hair, wear } = PEOPLE[c],
      three = (n: string, v: number[]) => this.f(n, v[0], v[1], v[2]),
      four = (n: string, v: number[]) => this.f(n, v[0], v[1], v[2], v[3]),
      w = WEAVE[wear] ?? WEAVE.plain;
    three("uHead", p.head);
    three("uChest", p.chest);
    three("uArmR", p.armR);
    three("uArmL", p.armL);
    three("uAxR", p.axisR);
    three("uAxL", p.axisL);
    four("uSwing", p.swing);
    this.f("uSway", p.sway);
    this.f("uLids", lids);
    this.f("uHairs", HAIR.indexOf(hair));
    three("uTops", tops);
    four("uWeaveT", w[0]);
    four("uWeaveB", w[1]);
    four("uWeaveO", w[2]);
  }
  /** people who aren't in the crowd: the names, one light one person; and your own two feet */
  private solos(v: View, air: () => void) {
    const list = [
      ...v.solos,
    ]; /* lean out as far as it takes for the picture to stop at your knees, or at your shoes when what there is to see is straight down */
    const low = v.fov / 2 - v.pitch,
      q = Math.min(1, Math.max(0, (-v.pitch - 0.98) / 0.26)),
      steep = q * q * (3 - 2 * q),
      lean =
        Math.max(
          0,
          0.48 - 0.67 / Math.tan(Math.min(1.55, low)),
          2.05 * Math.tan(Math.min(0.9, low - Math.PI / 2)) + 0.13,
        ) +
        Math.max(0.36 * steep, 1.1 * v.tuck) +
        1.7 * (1 - v.me) -
        (v.stand ? 0.28 : 0);
    /* they come and go by the bottom of the picture */ if (v.me > 0)
      list.push({
        rel: [
          -Math.sin(v.yaw) * lean,
          -1.14 - (v.stand ?? 0),
          -Math.cos(v.yaw) * lean,
        ],
        char: ME,
        tone: 4,
        seed: 0.3,
        id: 777,
        yaw: v.yaw,
      });
    if (!list.length) return;
    const gl = this.gl;
    this.use("solo");
    air();
    for (const s of list) {
      const want =
          FINE * ((this.cam.px * TALLNESS) / Math.hypot(...s.rel)) ** 2,
        l = this.tris.findIndex(
          (t, k) => t[s.char] > 0 && !(this.tris[k + 1]?.[s.char] >= want),
        );
      if (l < 0) continue;
      const m = this.forms[l][s.char];
      this.stats.tris += m.count / 3;
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint32Array([s.id]));
      gl.vertexAttribIPointer(5, 1, gl.UNSIGNED_INT, 0, 0);
      this.pose(s.char);
      this.f("uSolo", s.rel[0], s.rel[1], s.rel[2], 1);
      this.f(
        "uSoloWear",
        s.char,
        s.tone,
        s.seed,
        s.char === ME ? 1 : s.thing ? -1 : 0,
      );
      this.f("uSoloYaw", s.yaw);
      this.f("uSoloUp", s.up?.[0] ?? 0, s.up?.[1] ?? 1, s.up?.[2] ?? 0);
      this.f("uFade", s.fade ?? 1);
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        m.count,
        gl.UNSIGNED_INT,
        m.at * 4,
        1,
      );
    }
  }
  private *post(v: View): Generator<void> {
    const gl = this.gl,
      S0 = this.sheet!,
      H = S0.hdr;
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, S0.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, H.f);
    gl.blitFramebuffer(
      0,
      0,
      this.w,
      this.ht,
      0,
      0,
      this.w,
      this.ht,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, S0.ms);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
      gl.COLOR_ATTACHMENT0,
      gl.DEPTH_ATTACHMENT,
    ]);
    /* a corner of each sheet is in use: this much of it, and never a pixel past the edge of that */
    type Part = Tex & { a: number; b: number };
    const part = (t: Tex, half: number): Part => ({
        ...t,
        a: Math.min(t.w, Math.max(1, this.w >> half)),
        b: Math.min(t.h, Math.max(1, this.ht >> half)),
      }),
      hdr = part(H, 0),
      chain = S0.chain.map((c, k) => part(c, k + 1)),
      ups = S0.ups.map((c, k) => part(c, k + 1));
    const from = (n: string, unit: number, t: Part) => {
        this.tex(n, unit, t.t);
        this.f(n + "At", t.a / t.w, t.b / t.h, 0.5 / t.w, 0.5 / t.h);
      },
      pass = (t: Part | null) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : (this.out?.f ?? null));
        gl.viewport(0, 0, t ? t.a : S0.w, t ? t.b : S0.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
    let src = hdr;
    this.use("down");
    chain.forEach((c, i) => {
      from("uT", 3, src);
      this.f("uFirst", i ? 0 : 1);
      pass(c);
      src = c;
    });
    yield;
    this.use("up");
    this.f("uMix", 0.56);
    for (let i = ups.length - 1; i >= 0; i--) {
      from("uT", 3, src);
      from("uS", 4, chain[i]);
      pass(ups[i]);
      src = ups[i];
    }
    yield;
    this.use("final");
    from("uT", 3, hdr);
    from("uBloom", 4, src);
    this.f("uExp", v.exposure);
    this.f("uCold", v.cold ?? 0);
    this.f("uTime", v.time);
    this.f("uBloomK", 0.105);
    this.f("uWasK", this.was && !this.out ? v.fade : 0);
    this.tex("uWas", 6, this.was && !this.out && v.fade > 0 ? this.was.t : H.t);
    this.f("uDusk", v.dusk);
    const q = this.myLight;
    this.f(
      "uMine",
      q?.x ?? 0,
      1 - (q?.y ?? 0),
      q ? BIG / q.d / Math.tan(v.fov / 2) / 3.6 : 0,
      1 / (v.day ?? 1),
    );
    this.f("uRes", this.w, this.ht);
    pass(null);
  }
  /** where a point (metres, from the middle of the planet) is on the screen, 0..1, and how far */
  where(p: number[]): { x: number; y: number; d: number } | null {
    const { p: c, X, Y, Z, tx, ty } = this.cam,
      r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    return this.whereRel(r, X, Y, Z, tx, ty);
  }
  whereRel(
    r: number[],
    X = this.cam.X,
    Y = this.cam.Y,
    Z = this.cam.Z,
    tx = this.cam.tx,
    ty = this.cam.ty,
  ) {
    const z = r[0] * Z[0] + r[1] * Z[1] + r[2] * Z[2];
    if (z < 0.05) return null;
    return {
      x: ((r[0] * X[0] + r[1] * X[1] + r[2] * X[2]) / z / tx) * 0.5 + 0.5,
      y: 0.5 - ((r[0] * Y[0] + r[1] * Y[1] + r[2] * Y[2]) / z / ty) * 0.5,
      d: Math.hypot(...r),
    };
  }
}
