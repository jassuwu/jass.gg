/**
 * THE CAMERA CREW. Takes a description of one instant (`View`) and draws it:
 * the building, everyone in it, the lift, the air, then the faults a real
 * camera would have. It keeps no clock and makes no decisions about the
 * ride, so any moment can be drawn on its own, exactly, in any order.
 *
 * WebGL2 with nothing optional: no float targets, no extensions beyond the
 * one that lets the context be handed back at the end.
 */
import { carded } from "@/scripts/gl-rig";
import { letGo } from "@/scripts/let-go";
import {
  ATRIUM,
  busiest,
  HEIGHT,
  height01,
  ringAngle,
  type Storey,
} from "./building";
import { body, crowd, FIGURE_FLOATS, hash, KIND, type Mesh } from "./people";
import * as S from "./shaders";

export interface View {
  /** Seconds, for swaying and flicker. */
  time: number;
  /** Where the lift is, as a fraction of the tower at the current axis. */
  at: number;
  /** Where the lift is on the log axis, for the air. */
  q: number;
  /** 0 the product's log axis, 1 a linear one. */
  k: number;
  /** The tower's height in metres right now. */
  height: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Vertical field of view, radians. */
  fov: number;
  /** The reader's head, relative to where it stands in the lift. */
  lean: [number, number, number];
  /** The lift's own shudder, metres. */
  shake: [number, number, number];
  /** Metres a second, up. */
  speed: number;
  /** `speed`, or however fast a turn of the head is, in the same metres. */
  hurry: number;
  /** How far bright and dark have closed in on each other, 0..1. */
  calm: number;
  haze: number;
  /** 1 when the foot of the shaft is open onto the page. */
  hole: number;
  /** 0..1, how far YOU's floor has lit. */
  you: number;
  /** 0..1, how far the people between the guess and YOU have lit. */
  gap: number;
  gapDim: number;
  /** 0..1, how far the one figure that explains the others is singled out. */
  one: number;
  expose: number;
  car: number;
  lime: number;
  kick: number;
  fade: number;
}

/** A texture of words, and where in it one line is. */
export interface Sign {
  tex: WebGLTexture;
  crop: [number, number, number, number];
  /** Centre, relative to the lift's eye point. */
  at: [number, number, number];
  /** Half extents, as vectors. */
  x: [number, number, number];
  y: [number, number, number];
  show: number;
  gain: number;
  /** Solid signs stand in the building. The rest are laid on the picture, in
      -1..1 across it, after the lens is done with everything else. */
  solid: boolean;
}

const FLAT4 = new Float32Array([
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);
const FLAT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** How high the reader's eyes are above the deck. */
export const EYE = 1.62;
const NEAR = 0.06;
const FAR = 9000;
const SEG = 144;
/** The shutter: how much of a second each frame smears. It stays open longer
    the faster we go, past a whole frame, so nothing at speed is ever seen
    twice in two places. */
const shutter = (speed: number): number =>
  1 / 90 + (1 / 40 - 1 / 90) * ramp(10, 50, Math.abs(speed));
/* From [0] to [1] metres a second the exposure grows to [2] seconds. That is
   several storeys long, so a doorway is not a light going on and off but a
   line of light with no end. See FLASHING in ride.ts. */
const TRAIL = [7, 34, 0.08] as const;
/** How much of the last picture is still there, `dt` seconds on. */
const kept = (v: View, dt: number): number => {
  const long = TRAIL[2] * ramp(TRAIL[0], TRAIL[1], v.hurry);
  return long > 0.004 && dt > 0 && dt < 0.1 ? Math.exp(-dt / long) : 0;
};
const ramp = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Which way from the lift the named ones stand, each alone on a floor. */
export const STAGE = 1.98;
/** They stand closer to the rail than the crowd does. */
const STAGE_BACK = 0.42;

interface Program {
  p: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
}

function tubeRing(
  out: number[],
  idx: number[],
  R: number,
  y: number,
  r: number,
  glow: number,
  seg = 48,
  sides = 6,
): void {
  const base = out.length / 7;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    for (let j = 0; j < sides; j++) {
      const b = (j / sides) * Math.PI * 2;
      const nr = Math.cos(b);
      const ny = Math.sin(b);
      out.push(
        Math.cos(a) * (R + nr * r),
        y + ny * r,
        Math.sin(a) * (R + nr * r),
        Math.cos(a) * nr,
        ny,
        Math.sin(a) * nr,
        glow,
      );
    }
  }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < sides; j++) {
      const p = base + i * sides + j;
      const q = base + i * sides + ((j + 1) % sides);
      idx.push(p, q, q + sides, p, q + sides, p + sides);
    }
}

function post(
  out: number[],
  idx: number[],
  x: number,
  z: number,
  y0: number,
  y1: number,
  r: number,
  glow = 0,
): void {
  const base = out.length / 7;
  const sides = 6;
  for (const y of [y0, y1])
    for (let j = 0; j < sides; j++) {
      const b = (j / sides) * Math.PI * 2;
      const c = Math.cos(b);
      const s = Math.sin(b);
      out.push(x + c * r, y, z + s * r, c, 0, s, glow);
    }
  for (let j = 0; j < sides; j++) {
    const p = base + j;
    const q = base + ((j + 1) % sides);
    idx.push(p, p + sides, q + sides, p, q + sides, q);
  }
}

/** A square bar between two points. */
function beam(
  out: number[],
  idx: number[],
  a: number[],
  b: number[],
  r: number,
): void {
  const base = out.length / 7;
  const d = [b[0] - a[0], 0, b[2] - a[2]];
  const l = Math.hypot(d[0], d[2]);
  const n = [-d[2] / l, 0, d[0] / l];
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    for (const p of [a, b])
      out.push(
        p[0] + n[0] * sx * r,
        p[1] + sy * r,
        p[2] + n[2] * sx * r,
        n[0] * sx * 0.7,
        sy * 0.7,
        n[2] * sx * 0.7,
        0,
      );
  for (let k = 0; k < 4; k++) {
    const p = base + k * 2;
    const q = base + ((k + 1) % 4) * 2;
    idx.push(p, p + 1, q + 1, p, q + 1, q);
  }
}

/** The lift: a glass deck, a rail and two hangers. Origin at its deck. */
function car(): Mesh {
  const v: number[] = [];
  const i: number[] = [];
  const R = 1.12;
  tubeRing(v, i, R, 1.06, 0.026, 0);
  tubeRing(v, i, R - 0.004, 1.022, 0.011, 1);
  tubeRing(v, i, R, 0.56, 0.012, 0);
  tubeRing(v, i, R + 0.045, 0, 0.032, 0);
  /* The rim is lit on the inside, so looking down there is a ring of the
     accent round the drop. */
  tubeRing(v, i, R - 0.004, 0.012, 0.012, 1);
  tubeRing(v, i, R + 0.08, -0.03, 0.01, 1);
  for (let k = 0; k < 14; k++) {
    const a = ((k + 0.5) / 14) * Math.PI * 2;
    post(v, i, Math.cos(a) * R, Math.sin(a) * R, 0, 1.05, 0.011);
  }
  /* The product calls it a glass car, so the deck is glass: a rim, two
     bearers, and otherwise nothing between the reader's feet and the drop. */
  for (const k of [-1, 1]) {
    const x = k * 0.62;
    const z = Math.sqrt(R * R - x * x);
    beam(v, i, [x, -0.03, -z], [x, -0.03, z], 0.007);
  }
  /* Hangers and the head beam, off to the sides of where the reader looks. */
  for (const [x, z] of [
    [-0.3, -1.08],
    [-1.1, -0.2],
  ]) {
    post(v, i, x, z, 0, 3.1, 0.026);
    post(v, i, x, z, 3.1, 1600, 0.016);
    post(v, i, x, z, -3000, 0, 0.01);
  }
  return { verts: new Float32Array(v), index: new Uint16Array(i) };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  /** Settles when it is safe to draw without a pause. */
  readonly built: Promise<void>;
  private gone = false;
  private readonly programs: WebGLProgram[] = [];
  private readonly storeys: Storey[];
  private readonly people: Float32Array;
  private readonly ledge: Program;
  private readonly folk: Program;
  private readonly lift: Program;
  private readonly spark: Program;
  private readonly back: Program;
  private readonly sign: Program;
  private readonly bloom: Program;
  private readonly finish: Program;
  private readonly show: Program;
  private readonly storeyTex: WebGLTexture;
  private readonly storeyData: Float32Array;
  private readonly quad: WebGLVertexArrayObject;
  private readonly ledgeVao: WebGLVertexArrayObject;
  private readonly ledgeCount: number;
  /** How much of it is solid; the balustrade is last, and see-through. */
  private readonly ledgeSolid: number = 0;
  private readonly carVao: WebGLVertexArrayObject;
  private readonly carCount: number;
  private readonly lods: {
    vao: WebGLVertexArrayObject;
    buf: WebGLBuffer;
    data: Float32Array;
    count: number;
    tris: number;
  }[] = [];
  private readonly sparkVao: WebGLVertexArrayObject;
  private readonly sparkBuf: WebGLBuffer;
  private readonly sparks = new Float32Array(8 * 900);
  private targets: WebGLFramebuffer[] = [];
  private textures: WebGLTexture[] = [];
  private samples: WebGLRenderbuffer[] = [];
  private pictures: WebGLTexture[] = [];
  private msaa!: WebGLFramebuffer;
  private flat!: WebGLFramebuffer;
  private scene!: WebGLTexture;
  private deep!: WebGLTexture;
  private glow: {
    fb: WebGLFramebuffer;
    tex: WebGLTexture;
    w: number;
    h: number;
  }[] = [];
  /** What has been exposed so far, and the picture made with it. */
  private past: { fb: WebGLFramebuffer; tex: WebGLTexture }[] = [];
  private shown!: WebGLTexture;
  private pastAt = -1;
  /** Backing pixels per CSS pixel. */
  dpr = 1;
  /** How light the reader's own page is, 0..1, where it shows through. */
  page = 0;
  /** The canvas, in backing pixels. Words are drawn at this size. */
  width = 0;
  height = 0;
  /** The scene's own buffers, which may be smaller. */
  private sw = 0;
  private sh = 0;
  /** Set for the dwell's window: how wide its soft edge is, per side. */
  soft: [number, number] | undefined;
  /** Where round the ring the famous stand, for the light over them. */
  spot = 0;
  /** Where in `people` the figure is that explains the others. */
  private readonly one: number;
  /** For whoever is counting. */
  stats = { figures: 0, triangles: 0 };
  readonly look = new Float32Array(9);
  /* How the head has turned since the last frame, so a turn smears too. */
  private readonly turn = new Float32Array(9);
  private readonly before = new Float32Array(9);
  private beforeAt = -1;
  private turned = false;
  readonly proj = new Float32Array(16);

  constructor(canvas: HTMLCanvasElement, storeys: Storey[]) {
    const gl = carded(canvas, {
      alpha: true,
      antialias: false,
      depth: false,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.canvas = canvas;
    this.storeys = storeys;
    /* Before anything links, or the first "are you done" stops the page. */
    gl.getExtension("KHR_parallel_shader_compile");
    this.ledge = this.program(S.LEDGE_VS, S.LEDGE_FS);
    this.folk = this.program(S.PEOPLE_VS, S.PEOPLE_FS);
    this.lift = this.program(S.CAR_VS, S.CAR_FS);
    this.spark = this.program(S.SPARK_VS, S.SPARK_FS);
    this.back = this.program(S.BACK_VS, S.BACK_FS);
    this.sign = this.program(S.SIGN_VS, S.SIGN_FS);
    this.bloom = this.program(S.BACK_VS, S.BLOOM_FS);
    this.finish = this.program(S.BACK_VS, S.FINISH_FS);
    this.show = this.program(S.BACK_VS, S.SHOW_FS);

    /* The crowd at a million each; then the famous, who are not. Each of
       those is one person, except BTS, who are seven. */
    const folk = crowd(storeys);
    const stars: number[] = [];
    storeys.forEach((s, k) => {
      if (s.floor?.kind !== "famous" && s.floor?.kind !== "peak") return;
      const n = s.floor.label === "BTS" ? 7 : 1;
      const at = ringAngle(k, STAGE, STAGE_BACK);
      this.spot = at;
      for (let i = 0; i < n; i++) {
        const side = ((i - (n - 1) / 2) * 0.72) / ATRIUM.radius(k);
        const back = STAGE_BACK + (n > 1 ? (i % 2) * 0.35 : 0);
        const tall = 1.74 + hash(k * 3.1 + i) * 0.1;
        stars.push(k, at + side, back, tall, hash(k + i * 0.7), KIND.famous);
      }
    });
    const all = new Float32Array(folk.length + stars.length);
    all.set(folk);
    all.set(stars, folk.length);
    this.people = all;
    const crowded = busiest(storeys);
    this.one = this.pick(storeys[crowded], crowded);
    all[this.one + 5] = KIND.one;

    /* One row per fact, one column per storey. */
    this.storeyData = new Float32Array(storeys.length * 8);
    this.storeyTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.storeyTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.quad = this.vao();
    this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.attrib(0, 2, 8, 0);

    /* The ledge: five strips swept round a circle. */
    const strip: number[] = [];
    const idx: number[] = [];
    for (let part = 0; part < 5; part++) {
      if (part === 4) this.ledgeSolid = idx.length;
      const base = strip.length / 3;
      for (let i = 0; i <= SEG; i++)
        for (const u of [0, 1]) strip.push(i / SEG, u, part);
      for (let i = 0; i < SEG; i++) {
        const p = base + i * 2;
        idx.push(p, p + 1, p + 3, p, p + 3, p + 2);
      }
    }
    this.ledgeCount = idx.length;
    this.ledgeVao = this.vao();
    this.buffer(new Float32Array(strip));
    this.attrib(0, 3, 12, 0);
    this.indices(new Uint16Array(idx));

    for (const detail of [3, 2, 1, 0] as const) {
      const m = body(detail);
      const vao = this.vao();
      this.buffer(m.verts);
      this.attrib(0, 3, 28, 0);
      this.attrib(1, 3, 28, 12);
      this.attrib(2, 1, 28, 24);
      this.indices(m.index);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const data = new Float32Array(all.length);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      this.attrib(3, 4, FIGURE_FLOATS * 4, 0, 1);
      this.attrib(4, 2, FIGURE_FLOATS * 4, 16, 1);
      this.lods.push({ vao, buf, data, count: 0, tris: m.index.length });
    }

    const c = car();
    this.carCount = c.index.length;
    this.carVao = this.vao();
    this.buffer(c.verts);
    this.attrib(0, 3, 28, 0);
    this.attrib(1, 3, 28, 12);
    this.attrib(2, 1, 28, 24);
    this.indices(c.index);

    this.sparkVao = this.vao();
    this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.attrib(0, 2, 8, 0);
    this.sparkBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.sparks.byteLength, gl.DYNAMIC_DRAW);
    this.attrib(1, 4, 32, 0, 1);
    this.attrib(2, 4, 32, 16, 1);
    gl.bindVertexArray(null);
    this.built = this.build();
  }

  /* ---- plumbing ---- */

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type);
      if (!s) throw new Error("shader");
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    this.programs.push(p);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      u: (name) => {
        let l = seen.get(name);
        if (l === undefined) {
          l = gl.getUniformLocation(p, name);
          seen.set(name, l);
        }
        return l;
      },
    };
  }

  /**
   * Wait for the shaders without holding the page up for them, then draw one
   * thumbnail nobody sees. A driver finishes its work on the first draw, not
   * at the link, and that would otherwise be the first second of the ride.
   */
  private async build(): Promise<void> {
    const gl = this.gl;
    const side = gl.getExtension("KHR_parallel_shader_compile");
    if (side)
      while (
        /* A lost context may never say it is done. */
        !gl.isContextLost() &&
        !this.programs.every(
          (p) =>
            gl.getProgramParameter(p, side.COMPLETION_STATUS_KHR) as boolean,
        )
      )
        await new Promise((done) => setTimeout(done, 12));
    /* Built is not the same as ready: asking makes the card put each one
       together there and then. One at a time, so the page gets a turn. */
    for (const p of this.programs) {
      if (this.gone) return;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(
          [
            gl.getProgramInfoLog(p),
            ...(gl.getAttachedShaders(p) ?? []).map((s) =>
              gl.getShaderInfoLog(s),
            ),
          ].join("\n"),
        );
      await new Promise((done) => setTimeout(done));
    }
    if (this.gone) return;
    this.resize(48, 48);
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const tex = this.picture(c);
    const crop: Sign["crop"] = [0, 0, 1, 1];
    const at: Sign["at"] = [0, 0, -1];
    const x: Sign["x"] = [0.1, 0, 0];
    const y: Sign["y"] = [0, 0.1, 0];
    const sign = { tex, crop, at, x, y, show: 1, gain: 1 };
    const view: View = {
      time: 0,
      at: 0.14,
      q: 0.14,
      k: 0,
      height: HEIGHT,
      yaw: 1.7,
      pitch: 0,
      roll: 0,
      fov: 1,
      lean: [0, 0, 0],
      shake: [0, 0, 0],
      speed: 50,
      hurry: 50,
      calm: 0,
      haze: 1,
      hole: 1,
      you: 0,
      gap: 0,
      gapDim: 0,
      one: 0,
      expose: 1,
      car: 1,
      lime: 1,
      kick: 1,
      fade: 1,
    };
    this.draw(view, [
      { ...sign, solid: true },
      { ...sign, solid: false },
    ]);
  }

  private vao(): WebGLVertexArrayObject {
    const v = this.gl.createVertexArray();
    this.gl.bindVertexArray(v);
    return v;
  }

  private buffer(data: Float32Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  private indices(data: Uint16Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  private attrib(
    at: number,
    size: number,
    stride: number,
    offset: number,
    divisor = 0,
  ): void {
    const gl = this.gl;
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
    if (divisor) gl.vertexAttribDivisor(at, divisor);
  }

  private texture(w: number, h: number, depth: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (depth) gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    else gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const f = depth ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.push(t);
    return t;
  }

  private framebuffer(): WebGLFramebuffer {
    const f = this.gl.createFramebuffer();
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, f);
    this.targets.push(f);
    return f;
  }

  /** Size the canvas. The scene follows when `quality` is next called. */
  resize(w: number, h: number): void {
    if (w === this.width && h === this.height) return;
    this.width = this.canvas.width = w;
    this.height = this.canvas.height = h;
    this.sw = this.sh = 0;
    this.quality(1);
  }

  /** Draw the scene at this fraction of the canvas's resolution. */
  quality(scale: number): void {
    const gl = this.gl;
    const w = Math.max(2, Math.round(this.width * scale));
    const h = Math.max(2, Math.round(this.height * scale));
    if (w === this.sw && h === this.sh) return;
    this.sw = w;
    this.sh = h;
    this.drop();
    this.msaa = this.framebuffer();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    for (const [slot, format] of [
      [gl.COLOR_ATTACHMENT0, gl.RGBA8],
      [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
    ]) {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, rb);
      this.samples.push(rb);
    }
    this.flat = this.framebuffer();
    this.scene = this.texture(w, h, false);
    this.deep = this.texture(w, h, true);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.scene,
      0,
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      this.deep,
      0,
    );
    this.glow = [];
    this.past = [];
    this.pastAt = -1;
    this.shown = this.texture(w, h, false);
    for (const k of [4, 4, 16, 16, 1, 1]) {
      const gw = Math.max(2, Math.round(w / k));
      const gh = Math.max(2, Math.round(h / k));
      const fb = this.framebuffer();
      const tex = this.texture(gw, gh, false);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );
      if (k > 1) {
        this.glow.push({ fb, tex, w: gw, h: gh });
        continue;
      }
      /* Two pictures at once: the one to show, and the one to remember. */
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this.shown,
        0,
      );
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT1,
        gl.TEXTURE_2D,
        tex,
        0,
      );
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      this.past.push({ fb, tex });
    }
  }

  private drop(): void {
    const gl = this.gl;
    for (const f of this.targets) gl.deleteFramebuffer(f);
    for (const t of this.textures) gl.deleteTexture(t);
    for (const s of this.samples) gl.deleteRenderbuffer(s);
    this.targets = [];
    this.textures = [];
    this.samples = [];
  }

  /** Words, or any other picture, for `Sign`. */
  picture(source: HTMLCanvasElement): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    this.pictures.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Let go of every picture so far. Whoever drew them is about to draw them
      again, at another size. */
  forget(): void {
    for (const t of this.pictures) this.gl.deleteTexture(t);
    this.pictures = [];
  }

  /* ---- where things are ---- */

  /** A storey's height above the lift's deck, in metres. */
  above(s: number, v: View): number {
    return (height01(this.storeys[s].daily, v.k) - v.at) * v.height;
  }

  /** Of the crowd on one storey, the grown-up at the rail nearest the stage. */
  private pick(s: Storey, k: number): number {
    const at = ringAngle(k, STAGE - 0.1, 0.4);
    let best = s.from * FIGURE_FLOATS;
    let near = Infinity;
    for (let i = s.from; i < s.to; i++) {
      const p = i * FIGURE_FLOATS;
      if (this.people[p + 3] < 1.6 || this.people[p + 2] > 0.7) continue;
      const a = this.people[p + 1] - at;
      const d = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      if (d < near) [near, best] = [d, p];
    }
    return best;
  }

  /** The top of that figure's head, relative to the reader's eye. */
  head(v: View): [number, number, number] {
    const p = this.people.subarray(this.one, this.one + FIGURE_FLOATS);
    const s = p[0];
    const r = ATRIUM.radius(s) + p[2];
    return [
      ATRIUM.centre(s) + r * Math.cos(p[1]) - v.lean[0],
      this.above(s, v) + p[3] * 1.04 - EYE - v.lean[1],
      r * Math.sin(p[1]) - v.lean[2],
    ];
  }

  /** Aim the camera; `project` and `draw` both use the result. */
  aim(v: View): void {
    /* Once a frame, however many times a frame it is called. */
    const dt = v.time - this.beforeAt;
    if (dt) {
      this.before.set(this.look);
      this.beforeAt = v.time;
      this.turned = dt > 0 && dt < 0.05;
    }
    const cy = Math.cos(v.yaw);
    const sy = Math.sin(v.yaw);
    const cp = Math.cos(v.pitch);
    const sp = Math.sin(v.pitch);
    const cr = Math.cos(v.roll);
    const sr = Math.sin(v.roll);
    /* Forward: yaw 0 looks along +x, across the atrium. */
    const f = [cy * cp, sp, sy * cp];
    const r0 = [-sy, 0, cy];
    const u0 = [-cy * sp, cp, -sy * sp];
    const r = r0.map((x, i) => x * cr + u0[i] * sr);
    const u = u0.map((x, i) => x * cr - r0[i] * sr);
    const m = this.look;
    for (let i = 0; i < 3; i++) {
      m[i * 3] = r[i];
      m[i * 3 + 1] = u[i];
      m[i * 3 + 2] = -f[i];
    }
    /* Only from one frame to the very next: a jump is not a turn. */
    const w = this.turned ? this.before : m;
    for (let col = 0; col < 3; col++)
      for (let row = 0; row < 3; row++)
        this.turn[col * 3 + row] =
          w[row] * m[col] + w[row + 3] * m[col + 3] + w[row + 6] * m[col + 6];
    const t = 1 / Math.tan(v.fov / 2);
    const a = this.width / this.height;
    const p = this.proj;
    p.fill(0);
    p[0] = t / a;
    p[5] = t;
    p[10] = (FAR + NEAR) / (NEAR - FAR);
    p[11] = -1;
    p[14] = (2 * FAR * NEAR) / (NEAR - FAR);
  }

  /** Where a point (relative to the eye) lands: x, y in -1..1 and distance. */
  project(x: number, y: number, z: number): [number, number, number] {
    const m = this.look;
    const vx = m[0] * x + m[3] * y + m[6] * z;
    const vy = m[1] * x + m[4] * y + m[7] * z;
    const vz = m[2] * x + m[5] * y + m[8] * z;
    return [(vx * this.proj[0]) / -vz, (vy * this.proj[5]) / -vz, -vz];
  }

  private common(p: Program, v: View): void {
    const gl = this.gl;
    gl.useProgram(p.p);
    gl.uniform1f(p.u("uFocal"), this.sh / (2 * Math.tan(v.fov / 2)));
    gl.uniform1f(p.u("uDpr"), (this.dpr * this.sh) / this.height);
    gl.uniform1f(p.u("uCalm"), v.calm);
    gl.uniformMatrix4fv(p.u("uProj"), false, this.proj);
    gl.uniformMatrix3fv(p.u("uLook"), false, this.look);
    gl.uniform1f(p.u("uQ"), v.q);
    gl.uniform1f(p.u("uHaze"), v.haze);
    gl.uniform1f(p.u("uExpose"), v.expose);
    gl.uniform1f(p.u("uTime"), v.time);
    gl.uniform1f(p.u("uCar"), v.car);
    gl.uniform1f(p.u("uYou"), v.you);
    gl.uniform2f(p.u("uEye"), v.lean[0], v.lean[2]);
    gl.uniform1i(p.u("uStoreys"), 0);
  }

  draw(v: View, signs: Sign[]): void {
    const gl = this.gl;
    const { storeys } = this;
    this.aim(v);
    const eye = EYE + v.lean[1];

    /* Every storey, relative to the reader's eye, on today's axis. */
    const d = this.storeyData;
    const n = storeys.length;
    const ys = storeys.map((_, s) => this.above(s, v) - eye);
    for (let s = 0; s < n; s++) {
      const o = s * 4;
      const st = storeys[s];
      d[o] = ys[s];
      d[o + 1] = ATRIUM.radius(s);
      d[o + 2] = ATRIUM.centre(s);
      d[o + 3] = s + 1 < n ? ys[s + 1] - ys[s] : 5;
      const k = st.floor?.kind;
      d[n * 4 + o] = st.q;
      d[n * 4 + o + 1] = st.guess
        ? 2
        : k === "you"
          ? 3
          : k === "famous"
            ? 4
            : k === "peak"
              ? 5
              : k
                ? 1
                : 0;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.storeyTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, n, 2, 0, gl.RGBA, gl.FLOAT, d);

    this.sort(v, d);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa);
    gl.viewport(0, 0, this.sw, this.sh);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    /* The lift first: it is in front of everything. */
    this.common(this.lift, v);
    gl.uniform3f(
      this.lift.u("uCarAt"),
      -v.lean[0] + v.shake[0],
      -eye + v.shake[1],
      -v.lean[2] + v.shake[2],
    );
    gl.uniform1f(this.lift.u("uLime"), v.lime);
    gl.bindVertexArray(this.carVao);
    gl.drawElements(gl.TRIANGLES, this.carCount, gl.UNSIGNED_SHORT, 0);

    this.common(this.folk, v);
    gl.uniform1f(this.folk.u("uGap"), v.gap);
    gl.uniform1f(this.folk.u("uGapDim"), v.gapDim);
    gl.uniform1f(this.folk.u("uOne"), v.one);
    this.stats = { figures: 0, triangles: 0 };
    for (const l of this.lods) {
      if (!l.count) continue;
      gl.bindVertexArray(l.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, l.buf);
      gl.bufferData(gl.ARRAY_BUFFER, l.data.byteLength, gl.DYNAMIC_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, l.data, 0, l.count * FIGURE_FLOATS);
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        l.tris,
        gl.UNSIGNED_SHORT,
        0,
        l.count,
      );
      this.stats.figures += l.count;
      this.stats.triangles += (l.count * l.tris) / 3;
    }

    this.common(this.ledge, v);
    const nearest = ys.reduce(
      (a, y, s) => (Math.abs(y) < Math.abs(ys[a]) ? s : a),
      0,
    );
    gl.uniform2i(this.ledge.u("uOrder"), nearest, n);
    gl.uniform1f(this.ledge.u("uDepth"), ATRIUM.depth);
    gl.uniform1f(this.ledge.u("uSpot"), this.spot);
    gl.bindVertexArray(this.ledgeVao);
    const solid = this.ledgeSolid;
    const short = gl.UNSIGNED_SHORT;
    gl.drawElementsInstanced(gl.TRIANGLES, solid, short, 0, n);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      this.ledgeCount - solid,
      short,
      solid * 2,
      n,
    );
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    /* What is behind all of it. */
    const tan = Math.tan(v.fov / 2);
    const lens: [number, number] = [(tan * this.width) / this.height, tan];
    this.common(this.back, v);
    gl.uniform2f(this.back.u("uLens"), lens[0], lens[1]);
    gl.uniform4f(
      this.back.u("uGround"),
      ys[0] - 0.4,
      d[2] - v.lean[0],
      -v.lean[2],
      d[1],
    );
    gl.uniform1f(this.back.u("uHole"), v.hole);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    /* Light with no body: added on top, hidden by whatever is nearer. */
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE);
    const count = this.litter(v, eye);
    this.common(this.spark, v);
    const smear = Math.min(9, Math.abs(v.speed) * shutter(v.speed) * 1.6);
    gl.uniform1f(this.spark.u("uStretch"), smear);
    gl.bindVertexArray(this.sparkVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sparks, 0, count * 8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.words(signs, v, true);

    /* Flatten the samples, then the light that leaks. */
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flat);
    const box = [0, 0, this.sw, this.sh] as const;
    gl.blitFramebuffer(...box, ...box, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.blitFramebuffer(...box, ...box, gl.DEPTH_BUFFER_BIT, gl.NEAREST);

    gl.bindVertexArray(this.quad);
    gl.useProgram(this.bloom.p);
    gl.uniform1i(this.bloom.u("uFrom"), 0);
    const [a, b, c, e] = this.glow;
    this.smear(this.scene, a, 1.4 / a.w, 0, 0.62);
    this.smear(a.tex, b, 0, 1.4 / b.h, 0);
    this.smear(b.tex, c, 1.6 / c.w, 0, 0);
    this.smear(c.tex, e, 0, 1.6 / e.h, 0);

    /* While the exposure is long the picture is made in a buffer of its own,
       out of the last one, and then shown. The first of them has no last. */
    const long = kept(v, 1 / 60) > 0;
    const keep = long ? kept(v, v.time - this.pastAt) : 0;
    this.pastAt = long ? v.time : -1;
    const [past, next] = this.past;
    if (long) this.past.reverse();
    gl.bindFramebuffer(gl.FRAMEBUFFER, long ? next.fb : null);
    if (long) gl.viewport(0, 0, this.sw, this.sh);
    else gl.viewport(0, 0, this.width, this.height);
    const f = this.finish;
    gl.useProgram(f.p);
    [this.scene, this.deep, b.tex, e.tex, past.tex].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.uniform1i(f.u("uScene"), 0);
    gl.uniform1i(f.u("uDeep"), 1);
    gl.uniform1i(f.u("uGlowA"), 2);
    gl.uniform1i(f.u("uGlowB"), 3);
    gl.uniform1i(f.u("uPast"), 4);
    gl.uniform1f(f.u("uKeep"), keep);
    gl.uniform1f(f.u("uTrail"), long ? 1 : 0);
    gl.uniform1f(f.u("uPage"), this.page);
    gl.uniform1f(f.u("uDpr"), (this.dpr * this.sh) / this.height);
    gl.uniformMatrix4fv(f.u("uProj"), false, this.proj);
    gl.uniformMatrix3fv(f.u("uLook"), false, this.look);
    gl.uniform2f(f.u("uLens"), lens[0], lens[1]);
    gl.uniform3f(f.u("uMove"), 0, v.speed * shutter(v.speed), 0);
    gl.uniformMatrix3fv(f.u("uTurn"), false, this.turn);
    this.edge(f, long ? 1 : v.fade, long ? undefined : this.soft);
    gl.uniform1f(f.u("uSeed"), (v.time * 60) % 64);
    gl.uniform1f(f.u("uKick"), v.kick);
    gl.uniform2f(f.u("uPx"), 1 / this.sw, 1 / this.sh);
    gl.uniform1f(f.u("uNear"), Math.max(2.6, eye + 1.4));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (long) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.show.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shown);
      gl.uniform1i(this.show.u("uScene"), 0);
      this.edge(this.show, v.fade, this.soft);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    /* Small print goes on last, untouched by any of that, so it is sharp. */
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    this.words(signs, v, false);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  private edge(p: Program, fade: number, soft = this.soft): void {
    const [x, y] = soft ?? [0, 0];
    this.gl.uniform4f(p.u("uWindow"), x, y, soft ? 1 : 0, 0);
    this.gl.uniform1f(p.u("uFade"), fade);
  }

  private smear(
    from: WebGLTexture,
    to: { fb: WebGLFramebuffer; w: number; h: number },
    x: number,
    y: number,
    cut: number,
  ): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
    gl.viewport(0, 0, to.w, to.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.uniform2f(this.bloom.u("uStep"), x, y);
    gl.uniform1f(this.bloom.u("uCut"), cut);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private words(signs: Sign[], v: View, solid: boolean): void {
    const gl = this.gl;
    const p = this.sign;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u("uProj"), false, solid ? this.proj : FLAT4);
    gl.uniformMatrix3fv(p.u("uLook"), false, solid ? this.look : FLAT3);
    gl.uniform1i(p.u("uInk"), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.quad);
    for (const s of signs) {
      if (s.solid !== solid || s.show <= 0.003) continue;
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.uniform3fv(p.u("uAt"), s.at);
      gl.uniform3fv(p.u("uX"), s.x);
      gl.uniform3fv(p.u("uY"), s.y);
      gl.uniform4fv(p.u("uCrop"), s.crop);
      gl.uniform1f(p.u("uShow"), s.show * v.fade);
      gl.uniform1f(p.u("uGain"), s.gain);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /**
   * Hand every figure to the right body. Near ones get faces and fingers,
   * far ones get sixty triangles, and none are left out for being far:
   * each stands for a stated number. Only those behind the camera or wholly
   * swallowed by haze are skipped, because nobody could see them anyway.
   */
  private sort(v: View, d: Float32Array): void {
    const all = this.people;
    const [hi, mid, lo, speck] = this.lods;
    hi.count = mid.count = lo.count = speck.count = 0;
    const m = this.look;
    const px = this.sh / (2 * Math.tan(v.fov / 2));
    const wide = Math.max(this.width / this.height, 1);
    const cone = Math.cos(
      Math.min(
        Math.PI * 0.95,
        Math.atan(Math.tan(v.fov / 2) * Math.hypot(wide, 1)) + 0.12,
      ),
    );
    for (let i = 0; i < all.length; i += FIGURE_FLOATS) {
      const o = all[i] * 4;
      const r = d[o + 1] + all[i + 2];
      const x = d[o + 2] + r * Math.cos(all[i + 1]) - v.lean[0];
      const z = r * Math.sin(all[i + 1]) - v.lean[2];
      const y = d[o] + all[i + 3] * 0.5;
      const dist = Math.hypot(x, y, z);
      const ahead = -(m[2] * x + m[5] * y + m[8] * z);
      if (dist > 5 && ahead < dist * cone) continue;
      const tall = (all[i + 3] * px) / dist;
      const l = tall > 150 ? hi : tall > 64 ? mid : tall > 24 ? lo : speck;
      const p = l.count++ * FIGURE_FLOATS;
      for (let j = 0; j < FIGURE_FLOATS; j++) l.data[p + j] = all[i + j];
    }
  }

  /**
   * Lamps up the guide rails, and dust. Both belong to the building, so the
   * lift goes past them, and at speed they turn into lines.
   */
  private litter(v: View, eye: number): number {
    const out = this.sparks;
    let n = 0;
    const put = (
      x: number,
      y: number,
      z: number,
      w: number,
      r: number,
      g: number,
      b: number,
      s: number,
    ): void => {
      out.set([x, y, z, w, r, g, b, s], n++ * 8);
    };
    const deck = v.at * v.height;
    const cold = Math.min(1, Math.max(0, (v.q - 0.24) / 0.14));
    /* The rails are on the building's clock, not the axis's: when the floors
       slide away they stay, and that is how the drop is measured. */
    const gap = 6;
    const first = Math.floor(deck / gap);
    for (const [x, z] of [
      [-2.6, -3.2],
      [-2.6, 3.2],
    ])
      for (let i = -70; i <= 70; i++) {
        const y = (first + i) * gap;
        if (y < 0 || y > v.height + 60) continue;
        const s = 1.7;
        put(
          x - v.lean[0],
          y - deck - eye,
          z - v.lean[2],
          0.05,
          s * (1 - cold * 0.3),
          s * (0.62 + cold * 0.26),
          s * (0.26 + cold * 0.74),
          0.5,
        );
      }
    /* On a straight scale everybody alive, and YOU, and Taylor Swift, are
       this: one light at the bottom, a few pixels across. */
    if (v.k > 0.02) {
      const s = Math.min(1, v.k * 2.2) * 2.4;
      const w = Math.max(24, v.height * 0.011);
      const x = ATRIUM.centre(14) - v.lean[0];
      put(x, 1 - deck - eye, -v.lean[2], w, s, s * 0.5, s * 0.16, 0);
      put(x, 1 - deck - eye, -v.lean[2], w * 5, s * 0.2, s * 0.06, s * 0.02, 0);
    }
    const motes = 420;
    const tall = 46;
    const dust = 1 - cold * 0.45;
    for (let i = 0; i < motes; i++) {
      const a = hash(i * 1.7) * Math.PI * 2;
      const r = 1.9 + hash(i * 2.3 + 1) * 15;
      const drift = v.time * (0.12 + hash(i * 4.1) * 0.2);
      let y = hash(i * 3.1 + 2) * tall - ((deck - drift) % tall);
      y = ((((y + tall / 2) % tall) + tall) % tall) - tall / 2;
      const s = dust * (0.18 + hash(i * 5.3) * 0.5);
      put(
        Math.cos(a) * r + Math.sin(v.time * 0.4 + i) * 0.2 - v.lean[0],
        y - eye,
        Math.sin(a) * r - v.lean[2],
        0.012 + hash(i * 6.7) * 0.014,
        s * (1 - cold * 0.4),
        s * (0.6 + cold * 0.15),
        s * (0.3 + cold * 0.7),
        0.35,
      );
    }
    return n;
  }

  /** Give the graphics card back, as soon as it has built what it was given.
      Any sooner and the page stands still while it does. */
  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.drop();
    const last = (): void => letGo(this.gl);
    this.built.then(last, last);
  }
}
