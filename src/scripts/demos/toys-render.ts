/**
 * THE XYLOPHONE'S PAINT. One WebGL2 canvas over the page, transparent except
 * where a letter is flying or a line is ringing.
 *
 * A letter is not a mesh. It is a distance field cut from the site's own mono
 * face and extruded in the fragment shader, which gives a solid block with true
 * chamfers, any amount of thickness, and one quad to draw. A ringing line is a
 * photograph of its own words (page-photo) printed on a slab, both bent along
 * the same curve.
 *
 * Everything is seen from a little above and to the right, in parallel, so a
 * bar has a top to land on and every block shows two of its sides.
 */
import { carded, coarser, fitting, Lull } from "@/scripts/gl-rig";
import { develop, ink as print, type Plate } from "./page-photo";
import {
  bend,
  type Bar,
  type Body,
  type Shape,
  type World,
} from "./toys-physics";
import { letGo } from "@/scripts/let-go";

/** Texels per em, and the em square each glyph is cut from. */
const EM = 140;
const N = 236;
/** Strips a bar is bent with. */
const STRIPS = 40;

export interface Glyph extends Shape {
  field: Float32Array;
}

/* ---- cutting the letters ---- */

/** Felzenszwalb's distance transform, one row at a time. */
function edt(f: Float64Array, w: number, h: number): void {
  const n = Math.max(w, h);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const line = new Float64Array(n);
  const pass = (at: number, stride: number, len: number): void => {
    for (let q = 0; q < len; q++) line[q] = f[at + q * stride];
    let k = 0;
    v[0] = 0;
    z[0] = -1e20;
    z[1] = 1e20;
    for (let q = 1; q < len; q++) {
      let s = 0;
      do {
        const r = v[k];
        s = (line[q] - line[r] + q * q - r * r) / (q - r) / 2;
      } while (s <= z[k] && --k > -1);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = 1e20;
    }
    for (let q = 0, i = 0; q < len; q++) {
      while (z[i + 1] < q) i++;
      f[at + q * stride] = line[v[i]] + (q - v[i]) ** 2;
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
}

/**
 * A glyph as a solid: distance field, weight, balance and corners, all read off
 * one raster. The stroke makes it chunky, and its mitres keep the corners.
 */
export function cut(ch: string, family: string): Glyph {
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.font = `400 ${EM}px ${family}`;
  g.lineJoin = "miter";
  g.miterLimit = 3;
  g.lineWidth = EM * 0.07;
  /* The glyph is drawn twice: once to weigh it, once centred on its weight. */
  let ox = N / 2 - g.measureText(ch).width / 2;
  let oy = N * 0.68;
  let area = 0;
  let k2 = 0;
  let px: Uint8ClampedArray = new Uint8ClampedArray(0);
  let cx = 0;
  let cy = 0;
  for (let turn = 0; turn < 2; turn++) {
    g.clearRect(0, 0, N, N);
    g.fillText(ch, ox, oy);
    g.strokeText(ch, ox, oy);
    px = g.getImageData(0, 0, N, N).data;
    let m = 0;
    let mx = 0;
    let my = 0;
    let mr = 0;
    for (let i = 0; i < N * N; i++) {
      const a = px[i * 4 + 3] / 255;
      const x = (i % N) + 0.5;
      const y = ((i / N) | 0) + 0.5;
      m += a;
      mx += a * x;
      my += a * y;
      mr += a * ((x - N / 2) ** 2 + (y - N / 2) ** 2);
    }
    cx = (mx / m - ox) / EM;
    cy = (my / m - oy) / EM;
    area = m / EM / EM;
    k2 = mr / m / EM / EM;
    ox += N / 2 - mx / m;
    oy += N / 2 - my / m;
  }

  const out = new Float64Array(N * N);
  const inn = new Float64Array(N * N);
  const pts: [number, number][] = [];
  for (let i = 0; i < N * N; i++) {
    const a = px[i * 4 + 3] / 255;
    out[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
    inn[i] = a <= 0 ? 0 : a >= 1 ? 1e20 : Math.max(0, a - 0.5) ** 2;
    if (a > 0.5)
      pts.push([
        ((i % N) + 0.5 - N / 2) / EM,
        (((i / N) | 0) + 0.5 - N / 2) / EM,
      ]);
  }
  edt(out, N, N);
  edt(inn, N, N);
  const field = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++)
    field[i] = (Math.sqrt(out[i]) - Math.sqrt(inn[i])) / EM;

  /* The raster's stairs are a hair's breadth, but a glancing light finds them
     on every diagonal. One soft pass, and the walls are planed flat. */
  for (const step of [1, N]) {
    const was = field.slice();
    for (let i = 2 * step; i < N * N - 2 * step; i++)
      field[i] =
        (was[i - 2 * step] +
          was[i + 2 * step] +
          4 * (was[i - step] + was[i + step]) +
          6 * was[i]) /
        16;
  }

  const hull = wrap(pts);
  let r = 0;
  for (let i = 0; i < hull.length; i += 2)
    r += Math.hypot(hull[i], hull[i + 1]) / (hull.length / 2);
  return { cx, cy, hull, area, k2, r: r * 0.94, field };
}

/** Convex hull (Andrew), thinned to corners at least 0.05em apart. */
function wrap(p: [number, number][]): Float32Array {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (q: [number, number][]): [number, number][] => {
    const h: [number, number][] = [];
    for (const c of q) {
      while (h.length > 1) {
        const a = h[h.length - 2];
        const b = h[h.length - 1];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0)
          break;
        h.pop();
      }
      h.push(c);
    }
    h.pop();
    return h;
  };
  const all = [...half(p), ...half([...p].reverse())];
  const kept: number[] = [];
  let last: [number, number] = [9, 9];
  for (const c of all)
    if (Math.hypot(c[0] - last[0], c[1] - last[1]) > 0.05) {
      kept.push(...c);
      last = c;
    }
  return new Float32Array(kept);
}

/* ---- shaders ---- */

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform vec2 uView;
`;

/* How much ink is at a point of the page, from a print of the words alone. */
const WORDS = `
uniform sampler2D uInk;
uniform float uPole, uFar;
float words(vec2 p) {
  return clamp((texture(uInk, p / uView).r - uPole) / (uFar - uPole), 0., 1.);
}`;

const VERT = `${HEAD}
in vec2 aPos;
in vec3 aRest;
out vec3 vRest;
void main() {
  vRest = aRest;
  gl_Position = vec4(aPos / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

/* The letters. aRest.xy is the em offset from the centre of mass. */
const LETTER = `${HEAD}
in vec3 vRest;
out vec4 o;
uniform sampler2DArray uField;
uniform float uLayer, uPx, uGrow, uShade;
uniform mat3 uTurn;
uniform vec3 uColor, uType;
const vec2 K = vec2(-.24, .44);
const float Z = .62;
float glyph(vec2 p) {
  vec2 q = p * ${(EM / N).toFixed(5)} + .5;
  /* Thin on the page, chunky in the hand. */
  return texture(uField, vec3(q, uLayer)).r + .035 * (1. - uGrow);
}
float T;
float solid(vec3 p) {
  float d = glyph(p.xy);
  float e = abs(p.z) - T;
  float c = .042 * uGrow;
  return max(max(d, e), (d + e + c) * .7071);
}
void main() {
  if (uShade > 0.) {
    vec2 p = (transpose(uTurn) * vec3(vRest.xy, 0.)).xy;
    float d = glyph(p);
    o = vec4(0., 0., 0., (1. - smoothstep(-.1, .16, d)) * uShade);
    return;
  }
  T = .005 + .145 * uGrow;
  mat3 inv = transpose(uTurn);
  vec3 ro = inv * vec3(vRest.xy - K * Z, Z);
  vec3 rw = normalize(vec3(K, -1.));
  vec3 rd = inv * rw;
  float t = 0., best = 9., bt = 0.;
  for (int i = 0; i < 40; i++) {
    float d = solid(ro + rd * t);
    if (d < best) { best = d; bt = t; }
    if (d < .0012 || t > 1.7) break;
    t += d * .9;
  }
  float a = clamp(1. - best * uPx, 0., 1.);
  if (a <= 0.) discard;
  vec3 p = ro + rd * bt;
  vec2 h = vec2(.006, 0.);
  vec3 n = vec3(
    solid(p + h.xyy) - solid(p - h.xyy),
    solid(p + h.yxy) - solid(p - h.yxy),
    solid(p + h.yyx) - solid(p - h.yyx));
  n = normalize(uTurn * n);
  vec3 L = normalize(vec3(-.35, -.6, .85));
  float dif = max(dot(n, L), 0.);
  float sky = .5 - .5 * n.y;
  /* Enamel: the colour is deep where it turns from the light, never grey. */
  vec3 deep = uColor * uColor * .42;
  vec3 c = mix(deep, uColor, clamp(.08 + .84 * dif + .32 * sky, 0., 1.));
  c = mix(c, vec3(1.), .34 * max(-n.y, 0.));
  /* A window's worth of light, reflected. It slides as the block turns. */
  vec3 r = reflect(rw, n);
  r.xy += p.xy * .35;
  float win = smoothstep(.02, .1, r.x + .62) * smoothstep(.02, .1, -.12 - r.x)
            * smoothstep(.02, .1, -.18 - r.y) * smoothstep(.02, .1, r.y + .86);
  c += win * .34 * smoothstep(.1, .6, r.z);
  c += pow(max(dot(normalize(L - rw), n), 0.), 40.) * .4;
  c = mix(uType, c, smoothstep(0., .45, uGrow));
  o = vec4(min(c, 1.) * a, a);
}`;

/* The page round about, lit by whatever is lit. aRest.xy is css px. Two passes:
   colour on the words, then a breath of it in the air between them. */
const GLOW = `${HEAD}
${WORDS}
in vec3 vRest;
out vec4 o;
uniform vec4 uBox;
uniform vec3 uColor;
uniform float uReach, uAmt, uAir;
void main() {
  vec2 p = vRest.xy;
  vec2 d = max(max(uBox.xy - p, p - uBox.zw), 0.);
  float f = max(0., 1. - length(d) / uReach);
  f = f * f * uAmt;
  float a = uAir > 0. ? f * uAir : words(p) * min(1., f * 1.5);
  o = vec4(uColor * a, a);
}`;

/* A line of text as a bar. aRest is the resting css position, plus the face:
   0 the front, 1 the top, 2 the end, 3 the blank paper behind. */
const BAR = `${HEAD}
${WORDS}
in vec3 vRest;
out vec4 o;
uniform sampler2D uPhoto;
uniform vec3 uColor, uText, uPaper, uDark;
uniform vec4 uSpan;
uniform vec4 uBlow;
void main() {
  vec2 p = vRest.xy;
  float face = vRest.z;
  if (face > 2.5) { o = vec4(uPaper, 1.); return; }
  float heat = uBlow.x, age = uBlow.y, hx = uBlow.z;
  float lit = smoothstep(uSpan.x - .7, uSpan.x + .7, p.x)
            * (1. - smoothstep(uSpan.y - .7, uSpan.y + .7, p.x));
  float away = abs(p.x - hx);
  float edge = min(p.x - uSpan.x, uSpan.y - p.x);
  float hot = exp(-age * 9.) * (exp(-away * away / 3200.) + .55 * exp(-max(edge, 0.) / 26.));
  if (face > .5) {
    float k = face > 1.5 ? .34 : 1.;
    vec3 c = face > 1.5 ? uColor * uColor * .5 : mix(uColor, vec3(1.), .42);
    c = mix(c, vec3(1.), hot * .6 * k);
    o = vec4(c, 1.) * lit;
    return;
  }
  float v = (p.y - uSpan.z) / max(uSpan.w - uSpan.z, .01);
  vec3 c = uColor * mix(1.04, .84, v);
  /* The same window as the letters have, along the whole bar. */
  float sheen = exp(-pow((v - .22) / .12, 2.)) * .16;
  c += sheen;
  c *= 1. - .35 * smoothstep(.93, 1., v);
  c = mix(c, vec3(1.), clamp(hot, 0., 1.) * .75);
  float cool = lit * smoothstep(.015, .16, heat);
  float ink = words(p);
  /* At rest the words are the photograph, to the last grey pixel, so that
     putting the bar down and showing the page again is no change at all. */
  vec3 rest = max(texture(uPhoto, p / uView).rgb - uPaper * (1. - ink), 0.);
  vec3 word = mix(rest, uText * ink, cool);
  float on = lit * step(uSpan.z - .75, p.y) * step(p.y, uSpan.w)
           * step(.8, uSpan.w - uSpan.z);
  o = mix(vec4(word, ink), vec4(mix(c, uDark, ink), 1.), on);
}`;

/* ---- colour ---- */

/** A child's xylophone: one colour a note, seven of them, round and round. The
    second of each pair is that colour dark enough to be text on white. */
const PAINT = [
  [0xff4a3d, 0xcf2a1e],
  [0xff8c1a, 0xb85200],
  [0xffd31a, 0x8a6700],
  [0x35d068, 0x14803a],
  [0x14c8c8, 0x007c84],
  [0x3d8bff, 0x1a5fe0],
  [0xb06bff, 0x8233d6],
];
/** Counted so that red is C5, where the heading's own lick begins. */
const RED = 5;

type RGB = [number, number, number];
const rgb = (n: number): RGB => [
  (n >> 16) / 255,
  ((n >> 8) & 255) / 255,
  (n & 255) / 255,
];

const colourOf = (note: number): number => (note - RED + 7 * 9) % 7;
/** Whether two notes wear the same paint. */
export const alike = (a: number, b: number): boolean =>
  colourOf(a) === colourOf(b);

export function paintOf(note: number, dark: boolean): [RGB, RGB] {
  const p = PAINT[colourOf(note)];
  return [rgb(p[0]), rgb(dark ? p[0] : p[1])];
}

/** Any css colour, as the browser itself reads it. Kept off the GPU, because
    fetching one pixel back from there can cost a dozen frames. */
export function parse(css: string): RGB {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = css;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
}

/* ---- the painter ---- */

type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation> };
const DONE = 0x91b1; /* COMPLETION_STATUS_KHR */

export interface Look {
  /** Paint, and the same paint as text. */
  solid: RGB;
  text: RGB;
}

export class Painter {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private lull: Lull;
  private letter: Program;
  private glow: Program;
  private bar: Program;
  private vbo: WebGLBuffer;
  private buf = new Float32Array(STRIPS * 6 * 5 * 4 + 64);
  private n = 0;
  private dpr = Math.min(3, devicePixelRatio);
  private paper: RGB = [0, 0, 0];
  private dark = true;
  private prints: WebGLTexture[] = [];
  private linked = false;

  static open(): Painter | null {
    const canvas = document.createElement("canvas");
    const gl = carded(canvas, {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
    });
    return gl && new Painter(canvas, gl);
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.lull = new Lull(gl);
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none;touch-action:none";
    /* Before anything links, or the first "are you done" stops the page. */
    gl.getExtension("KHR_parallel_shader_compile");
    this.letter = this.build(LETTER);
    this.glow = this.build(GLOW);
    this.bar = this.build(BAR);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.buf.byteLength, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* Nothing here asks how the compile went. Asking is what makes a browser
     stop and wait for it, and there is a hand about to move. */
  private build(frag: string): Program {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [kind, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "aPos");
    gl.bindAttribLocation(p, 1, "aRest");
    gl.linkProgram(p);
    return { p, u: {} };
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  /** Whether load() can run without making anyone wait. */
  get ready(): boolean {
    return this.linked;
  }

  /** Called again and again until it says yes. Then one throwaway triangle
      through each program, because a driver finishes compiling on first use. */
  prime(): boolean {
    const gl = this.gl;
    const all = [this.letter, this.glow, this.bar];
    if (
      gl.getExtension("KHR_parallel_shader_compile") &&
      !all.every(({ p }) => gl.getProgramParameter(p, DONE))
    )
      return false;
    if (!this.link()) return true;
    this.size(document.documentElement.clientWidth, innerHeight);
    for (const { p } of all) {
      gl.useProgram(p);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return true;
  }

  /** False if this machine can't draw it, and the label stays a label. */
  private link(): boolean {
    const gl = this.gl;
    if (this.lost) return false;
    if (this.linked) return true;
    for (const { p, u } of [this.letter, this.glow, this.bar]) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return false;
      const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(p, i)!.name;
        u[name] = gl.getUniformLocation(p, name)!;
      }
    }
    return (this.linked = true);
  }

  /** The page's words and the four blocks, onto the GPU. */
  load(plate: Plate, glyphs: Glyph[], paper: RGB, dark: boolean): boolean {
    const gl = this.gl;
    if (!this.link()) return false;
    this.paper = paper;
    this.dark = dark;
    this.size(plate.w, plate.h);

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    /* Two prints: the page as it is, and its words alone, in the ink furthest
       from the paper. Both opaque, because a browser sets type thinner on a
       see-through canvas than it does on the page. */
    const words = document.createElement("canvas");
    words.width = this.canvas.width;
    words.height = this.canvas.height;
    const g = words.getContext("2d", { alpha: false })!;
    g.scale(this.dpr, this.dpr);
    g.fillStyle = plate.background;
    g.fillRect(0, 0, plate.w, plate.h);
    print(g, plate, dark ? "#fff" : "#000");
    const prints = [
      [gl.RGBA, gl.RGBA, develop({ ...plate, selected: [] }, this.dpr)],
      [gl.R8, gl.RED, words],
    ] as const;
    for (const [i, [store, format, image]] of prints.entries()) {
      gl.activeTexture(gl.TEXTURE0 + i * 2);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, store, format, gl.UNSIGNED_BYTE, image);
      this.smooth(gl.TEXTURE_2D);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.print());
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16F, N, N, glyphs.length);
    for (const [i, g] of glyphs.entries())
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        i,
        N,
        N,
        1,
        gl.RED,
        gl.FLOAT,
        g.field,
      );
    this.smooth(gl.TEXTURE_2D_ARRAY);

    for (const { p, u } of [this.letter, this.glow, this.bar]) {
      gl.useProgram(p);
      gl.uniform2f(u.uView, plate.w, plate.h);
      if (u.uPhoto) gl.uniform1i(u.uPhoto, 0);
      if (u.uInk) gl.uniform1i(u.uInk, 2);
      if (u.uPole) gl.uniform1f(u.uPole, paper[0]);
      if (u.uFar) gl.uniform1f(u.uFar, dark ? 1 : 0);
      if (u.uField) gl.uniform1i(u.uField, 1);
    }
    return true;
  }

  /** Giving a canvas its size is the slowest thing here, so only when needed. */
  private size(w: number, h: number): void {
    const { canvas, gl } = this;
    this.dpr = fitting(w, h);
    const [x, y] = [Math.round(w * this.dpr), Math.round(h * this.dpr)];
    if (canvas.width !== x) canvas.width = x;
    if (canvas.height !== y) canvas.height = y;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    gl.viewport(0, 0, x, y);
  }

  /** This card can't keep up: fewer pixels, off the same prints. */
  coarser(): void {
    const { canvas, gl } = this;
    const k = coarser(this.dpr) / this.dpr;
    /* Nothing left to give, and a canvas told its own size starts over. */
    if (k > 0.99) return;
    this.lull.first(() => {
      this.dpr *= k;
      canvas.width = Math.round(canvas.width * k);
      canvas.height = Math.round(canvas.height * k);
      gl.viewport(0, 0, canvas.width, canvas.height);
    });
  }

  private print(): WebGLTexture {
    const t = this.gl.createTexture();
    this.prints.push(t);
    return t;
  }

  private smooth(target: number): void {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private vert(x: number, y: number, a: number, b: number, c: number): void {
    const f = this.buf;
    let i = this.n;
    f[i++] = x;
    f[i++] = y;
    f[i++] = a;
    f[i++] = b;
    f[i++] = c;
    this.n = i;
  }

  /** Two triangles from corners given as [x, y, a, b, c]. */
  private quad(...q: [number, number, number, number, number][]): void {
    for (const k of [0, 1, 2, 2, 1, 3]) this.vert(...q[k]);
  }

  private flush(): void {
    const gl = this.gl;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.buf, 0, this.n);
    gl.drawArrays(gl.TRIANGLES, 0, this.n / 5);
    this.n = 0;
  }

  draw(world: World, looks: Look[], barLooks: Look[], ink: RGB): void {
    if (this.lull.on) return;
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const out = world.bodies.filter((b) => b.mode !== "home");

    /* 1. light on the page's own words */
    this.lights(world, out, looks, barLooks, false);
    /* 2. blank paper where a line is ringing, and light in the air above */
    gl.useProgram(this.bar.p);
    gl.uniform3fv(this.bar.u.uPaper, this.paper);
    gl.uniform3f(this.bar.u.uDark, 0.05, 0.05, 0.06);
    for (const b of world.bars) {
      if (!b.heat) continue;
      const x0 = Math.floor(b.x0) - 1;
      const x1 = Math.ceil(b.x1) + 1;
      const t = Math.floor(b.y) - 1;
      const d = Math.ceil(b.bottom) + 1;
      this.quad(
        [x0, t, 0, 0, 3],
        [x1, t, 0, 0, 3],
        [x0, d, 0, 0, 3],
        [x1, d, 0, 0, 3],
      );
      this.flush();
    }
    this.lights(world, out, looks, barLooks, true);
    gl.useProgram(this.bar.p);
    world.bars.forEach((b, i) => {
      if (b.heat) this.slab(b, barLooks[i]);
    });

    /* 3. the letters: every shadow first, so none falls on a neighbour's face */
    gl.useProgram(this.letter.p);
    for (const b of out) this.block(b, world, looks[b.i], ink, true);
    for (const b of out) this.block(b, world, looks[b.i], ink, false);
  }

  private lights(
    world: World,
    out: Body[],
    looks: Look[],
    barLooks: Look[],
    air: boolean,
  ): void {
    const u = this.glow.u;
    const gl = this.gl;
    gl.useProgram(this.glow.p);
    gl.uniform1f(u.uAir, air ? (this.dark ? 0.17 : 0.13) : 0);
    const lamp = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      reach: number,
      amt: number,
      look: Look,
    ): void => {
      if (amt < 0.01) return;
      gl.uniform4f(u.uBox, x0, y0, x1, y1);
      gl.uniform1f(u.uReach, reach);
      gl.uniform1f(u.uAmt, amt);
      gl.uniform3fv(u.uColor, air ? look.solid : look.text);
      const [l, r, t, b] = [x0 - reach, x1 + reach, y0 - reach, y1 + reach];
      this.quad(
        [l, t, l, t, 0],
        [r, t, r, t, 0],
        [l, b, l, b, 0],
        [r, b, r, b, 0],
      );
      this.flush();
    };
    world.bars.forEach((b, i) => {
      if (b.heat > 0.05)
        lamp(b.lo, b.y, b.hi, b.bottom, 70, 0.85 * b.heat ** 1.5, barLooks[i]);
    });
    for (const b of out)
      lamp(b.x, b.y, b.x, b.y, 130, 0.75 * clamp(b.grow), looks[b.i]);
  }

  private slab(b: Bar, look: Look): void {
    const gl = this.gl;
    const u = this.bar.u;
    gl.uniform3fv(u.uColor, look.solid);
    gl.uniform3fv(u.uText, look.text);
    /* The bar goes down as its note does: it sinks to its own foot, at full
       colour to the last, and leaves the words warm. A fade would drag every
       one of these colours through mud. */
    const rise = smooth(0.05, 0.3, b.heat);
    const top = b.bottom - (b.bottom - b.y) * rise;
    gl.uniform4f(u.uSpan, b.lo, b.hi, top, b.bottom);
    gl.uniform4f(u.uBlow, b.heat, b.age, b.hitX, 0);
    /* The front, then the top and the end over its edge, all along the bend. */
    const t = Math.floor(b.y) - 1;
    const d = Math.ceil(b.bottom) + 1;
    const L = b.x0 - 7;
    const R = b.x1 + 7;
    const up = 5 * rise;
    const out = 2.7 * rise;
    const w: number[] = [];
    const at: number[] = [];
    for (let i = 0; i <= STRIPS; i++) {
      at.push(L + ((R - L) * i) / STRIPS);
      w.push(bend(b, at[i]));
    }
    for (let i = 0; i < STRIPS; i++) {
      const [a, c] = [at[i], at[i + 1]];
      const [p, q] = [w[i], w[i + 1]];
      this.quad(
        [a, t + p, a, t, 0],
        [c, t + q, c, t, 0],
        [a, d + p, a, d, 0],
        [c, d + q, c, d, 0],
      );
    }
    this.flush();
    if (up < 0.5) return;
    for (let i = 0; i < STRIPS; i++) {
      const [a, c] = [at[i], at[i + 1]];
      const [p, q] = [w[i], w[i + 1]];
      this.quad(
        [a + out, top - up + p, a, top, 1],
        [c + out, top - up + q, c, top, 1],
        [a, top + p, a, top, 1],
        [c, top + q, c, top, 1],
      );
    }
    const e = w[STRIPS];
    this.quad(
      [R, top + e, R, top, 2],
      [R + out, top - up + e, R, top, 2],
      [R, b.bottom + e, R, top, 2],
      [R + out, b.bottom - up + e, R, top, 2],
    );
    this.flush();
  }

  private block(b: Body, w: World, look: Look, ink: RGB, shade: boolean): void {
    const gl = this.gl;
    const u = this.letter.u;
    const s = w.size(b);
    const grow = clamp(b.grow);
    if (shade && grow < 0.05) return;
    const [ca, sa] = [Math.cos(b.a), Math.sin(b.a)];
    const [cx, sx] = [Math.cos(b.tx), Math.sin(b.tx)];
    const [cy, sy] = [Math.cos(b.ty), Math.sin(b.ty)];
    /* Lean about y, then x, then turn in the page. Column major. */
    const m = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
    const turn = [];
    for (let k = 0; k < 9; k += 3)
      turn.push(ca * m[k] - sa * m[k + 1], sa * m[k] + ca * m[k + 1], m[k + 2]);
    gl.uniformMatrix3fv(u.uTurn, false, turn);
    gl.uniform1f(u.uLayer, b.i);
    gl.uniform1f(u.uPx, s * this.dpr);
    gl.uniform1f(u.uGrow, grow);
    gl.uniform1f(u.uShade, shade ? (this.dark ? 0.55 : 0.26) * grow : 0);
    gl.uniform3fv(u.uColor, look.solid);
    gl.uniform3fv(u.uType, ink);
    const q = 0.84;
    const x = b.x + (shade ? 0.17 * s : 0);
    const y = b.y + (shade ? 0.2 * s : 0);
    const r = q * s;
    this.quad(
      [x - r, y - r, -q, -q, 0],
      [x + r, y - r, q, -q, 0],
      [x - r, y + r, -q, q, 0],
      [x + r, y + r, q, q, 0],
    );
    this.flush();
  }

  /** Off the page, and the photographs with it. The context stays warm. */
  rest(): void {
    this.canvas.remove();
    for (const t of this.prints.splice(0)) this.gl.deleteTexture(t);
  }

  close(): void {
    this.rest();
    letGo(this.gl);
  }
}

const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
