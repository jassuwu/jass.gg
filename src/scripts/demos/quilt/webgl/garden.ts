import type { Bed } from "../bed";
import { project, type Camera } from "../place/camera";
import {
  FROM_ABOVE,
  GLOW,
  STRIDE,
  THREAD_HALF,
  block,
  layGarden,
  packBlocks,
  packPosts,
  packSigns,
  packSmall,
  showSigns,
  type Garden,
  type Seen,
  type Sign,
} from "../place/garden";
import { CUT, INK, ZINC, paintNow } from "../place/signs";
import { bind, type GL, type Program } from "./gl";
import {
  COVER_FN,
  DUG_FN,
  HAZE_FN,
  HEAD,
  SKY_FN,
  THROUGH_FN,
  WIND_FN,
} from "./glsl";
import { SOIL_FN } from "./ground";

/** What place/garden.ts puts round the grass, stood in this engine's light. */

const vec = (c: readonly number[]): string =>
  `vec3(${c.map((v) => v.toFixed(4)).join()})`;

const LIT = /* glsl */ `
/** Something that isn't a leaf, in what the grass has left of the sun. */
vec3 matter(vec3 alb, vec3 p, vec3 N, vec3 V, float open, float shine) {
  vec3 sun = uSunCol.rgb * through(tauAt(p.xz, p.y));
  float nl = max(0., dot(N, uSun.xyz));
  vec3 c = alb * (sun * nl + mix(uUnder.rgb, uOver.rgb, .5 + .5 * N.y) * open * 1.6);
  vec3 H = normalize(uSun.xyz + V);
  float f = .03 + .97 * pow(1. - max(0., dot(H, V)), 5.);
  return c + sun * nl * pow(max(0., dot(N, H)), 16.) * f * shine;
}
`;

/** Bricks, stones, clods, and the pegs the thread is tied to. */
export const BRICK_VS =
  HEAD +
  /* glsl */ `
layout(location = 0) in vec3 aCube;  // on the surface of a -1..1 cube
layout(location = 1) in vec4 aPlace; // xyz, turn
layout(location = 2) in vec4 aShape; // half size xyz, corner radius
layout(location = 3) in vec4 aPaint; // colour, seed
layout(location = 4) in vec4 aMore;  // tip, kind, a peg's lean
uniform sampler2D uNoise;
out vec3 vPos;
out vec3 vLocal;
out vec3 vN;
flat out vec4 vPaint;
flat out float vKind;
void main() {
  vec3 size = aShape.xyz;
  float r = aShape.w, seed = aPaint.w * 37.;
  bool found = aMore.y > 1.5; // nobody laid it, so it isn't in the graph
  vec3 p = aCube * size;
  vec3 core = clamp(p, -(size - r), size - r);
  vec3 n = normalize(p - core + 1e-5);
  float chip = textureLod(uNoise, p.xz * .9 + p.y * .7 + seed, 0.).y - .5;
  float dent = textureLod(uNoise, p.xz * 2.9 + p.y * 2. + seed, 0.).w - .5;
  p = core + n * (r + chip * (found ? r * .8 : .05) + dent * (found ? r * .5 : .02));
  if (found) p *= smoothstep(.8, .3, uBed.w);
  if (aMore.y > 3.5) p.xz += aMore.zw * (p.y + size.y);
  else p.y += p.x * aMore.x;
  float c = cos(aPlace.w), s = sin(aPlace.w);
  mat2 m = mat2(c, s, -s, c);
  p.xz = m * p.xz;
  n.xz = m * n.xz;
  vPos = p + aPlace.xyz;
  vPos.y += rollAt(uNoise, aPlace.xz);
  vLocal = p + seed;
  vN = n;
  vPaint = aPaint;
  vKind = aMore.y;
  gl_Position = uVP * vec4(vPos, 1.);
}`;

export const BRICK_FS =
  HEAD +
  SKY_FN +
  HAZE_FN +
  THROUGH_FN +
  LIT +
  /* glsl */ `
in vec3 vPos;
in vec3 vLocal;
in vec3 vN;
flat in vec4 vPaint;
flat in float vKind;
out vec4 o;
uniform sampler2D uNoise;
void main() {
  vec3 V = normalize(uEye.xyz - vPos);
  vec2 u = abs(vN.y) > .6 ? vLocal.xz : (abs(vN.x) > abs(vN.z) ? vLocal.zy : vLocal.xy);
  vec4 n1 = texture(uNoise, u * 1.3), n2 = texture(uNoise, u * 4.1 + .3), n3 = texture(uNoise, u * 2.3 + .7);
  vec3 N = normalize(vN + (n2.xyw - .5) * .5 + (n3.xyw - .5) * .5);
  float laid = step(vKind, 1.5), first = laid * step(.5, vKind);
  vec3 alb = vPaint.rgb * (1.1 + 1. * n1.y) * mix(vec3(1.), uLoam.rgb, .4);
  // pits and moss, small enough to be brick and not camouflage
  alb *= 1. - .5 * smoothstep(.56, .66, n3.w * .7 + n2.y * .3);
  float moss = smoothstep(.5, .66, n1.x * .55 + n2.w * .45) * smoothstep(.1, .9, vN.y);
  alb = mix(alb, dye(vec3(.03, .042, .014)), moss * mix(.12, mix(.65, .3, first), laid));
  float open = .3 + .7 * smoothstep(-.03, .13, vPos.y);
  vec3 c = matter(alb, vPos, N, V, open, .5);
  // against the sun a stone would be a hole, if it hadn't the sky along its edge
  c += (1. - laid) * skyBase(reflect(-V, N)) * (.015 + .2 * pow(1. - max(0., dot(N, V)), 4.)) * open;
  vec4 h = haze(vPos);
  c = mix(c, h.rgb, h.a);
  // from straight above they only say where a month starts
  vec3 quiet = mix(${vec(FROM_ABOVE.brick)}, ${vec(FROM_ABOVE.month)}, first);
  o = vec4(mix(c, uPage.rgb + quiet * (.4 + .5 * n1.y), uBed.w), 1.);
}`;

/** Signs: a zinc plate on a stake with the letters cut out, or only letters. */
export const SIGN_VS =
  HEAD +
  /* glsl */ `
layout(location = 0) in vec4 aPlace; // x z, plate wide and high
layout(location = 1) in vec4 aCell;  // its face in the atlas: u v wide high
layout(location = 2) in vec4 aStake; // ground to plate, turn, lean, seed
layout(location = 3) in vec4 aLook;  // along x z, loud, lying round the graph
layout(location = 4) in vec2 aShown; // how solid, how big
uniform sampler2D uNoise;
out vec2 vUv;
out vec3 vPos;
flat out vec4 vLook; // loud, lying, how solid, is it the stake
void main() {
  bool stake = gl_VertexID >= 6;
  int q = gl_VertexID % 6;
  vec2 c = vec2(q == 1 || q == 2 || q == 4 ? 1. : -1., q == 2 || q == 4 || q == 5 ? 1. : -1.);
  bool lying = aLook.w > .5;
  vec2 size = aPlace.zw * aShown.y;
  vec3 p = vec3(aPlace.x, lying ? .3 : rollAt(uNoise, aPlace.xy), aPlace.y);
  if (lying) {
    p.xz += aLook.xy * c.x * size.x * .5 + vec2(aLook.y, -aLook.x) * c.y * size.y * .5;
  } else {
    // facing you, give or take how it was pushed in
    float a = aStake.y;
    vec2 r0 = normalize(uRight.xz);
    vec2 r = vec2(r0.x * cos(a) - r0.y * sin(a), r0.x * sin(a) + r0.y * cos(a));
    vec2 away = vec2(r.y, -r.x);
    vec3 X = vec3(r.x, 0., r.y);
    vec3 Y = normalize(vec3(away.x * aStake.z, 1., away.y * aStake.z));
    float foot = aStake.x * aShown.y;
    p += stake
      ? X * c.x * .035 * size.y + Y * mix(-.1, foot + size.y * .06, c.y * .5 + .5)
      : X * c.x * size.x * .5 + Y * (foot + (c.y * .5 + .5) * size.y);
  }
  vPos = p;
  vLook = vec4(aLook.zw, aShown.x, stake ? 1. : 0.);
  vUv = stake ? c : aCell.xy + vec2(c.x * .5 + .5, .5 - c.y * .5) * aCell.zw;
  gl_Position = aShown.x < .01 || (lying && stake) ? vec4(2., 2., 2., 1.) : uVP * vec4(p, 1.);
}`;

export const SIGN_FS =
  HEAD +
  SKY_FN +
  HAZE_FN +
  /* glsl */ `
in vec2 vUv;
in vec3 vPos;
flat in vec4 vLook;
out vec4 o;
uniform sampler2D uLetters; // letters, plate, the light along its top edge
uniform sampler2D uNoise;
void main() {
  float solid = vLook.z;
  vec4 h = haze(vPos);
  if (vLook.w > .5) {
    vec3 c = vec3(.05, .034, .022) * uOver.rgb + uSunCol.rgb * pow(abs(vUv.x), 3.) * .09;
    o = vec4(mix(c, h.rgb, h.a), 1.) * solid;
    return;
  }
  vec4 t = texture(uLetters, vUv);
  if (vLook.y > .5) {
    float a = t.r * solid;
    // on a pale page the ink is the dark thing
    bool pale = dot(uPage.rgb, vec3(.3333)) > .3;
    if (pale) a = min(solid, a * 1.7);
    vec3 ink = pale ? vec3(.02, .022, .027) : ${vec(INK)};
    o = vec4(ink * a, a);
    return;
  }
  // the light behind it is what you read, and a lamp's worth of that at night
  float lit = mix(1., .3, uSunAt.w);
  vec3 zinc = ${vec(ZINC)} * (.6 + texture(uNoise, vUv * 3.).y) * (1. + 2.4 * uOver.rgb);
  zinc += uSunCol.rgb * smoothstep(.35, 1., t.b) * .12;
  vec3 words = vLook.x > .5 ? ${vec(GLOW)} * mix(1., .5, uSunAt.w) : ${vec(CUT)} * lit;
  vec3 c = mix(mix(zinc, words, t.r), h.rgb, h.a * .4);
  float a = t.g * solid;
  if (a < .02) discard;
  o = vec4(c * a, a);
}`;

/** The orange thread along the longest streak, a segment to an instance. */
export const THREAD_VS =
  HEAD +
  COVER_FN +
  /* glsl */ `
layout(location = 0) in vec4 aFrom; // xyz, how far along
layout(location = 1) in vec4 aTo;
out vec2 vAt;
out vec3 vPos;
out float vCover;
void main() {
  float t = float(gl_VertexID >> 1), side = float(gl_VertexID & 1) * 2. - 1.;
  vec4 p = mix(aFrom, aTo, t);
  // it's laid as the days are
  p.x = min(p.x, uBed.y);
  vec3 S = normalize(cross(aTo.xyz - aFrom.xyz, uEye.xyz - p.xyz));
  float w = ${THREAD_HALF.toFixed(4)}, wide = max(w, pixelAt(p.xyz) * .8);
  vPos = p.xyz + S * side * wide;
  // a thread that would be thinner than a pixel is a fainter one
  vCover = max(.45, w / wide);
  vAt = vec2(p.w, side);
  gl_Position = uBed.w > .7 || aFrom.x > uBed.y ? vec4(2., 2., 2., 1.) : uVP * vec4(vPos, 1.);
}`;

export const THREAD_FS =
  HEAD +
  SKY_FN +
  HAZE_FN +
  THROUGH_FN +
  /* glsl */ `
in vec2 vAt;
in vec3 vPos;
in float vCover;
out vec4 o;
void main() {
  float ply = .72 + .28 * sin(vAt.x * 210. + vAt.y * 1.6);
  float round_ = .3 + .7 * sqrt(max(0., 1. - vAt.y * vAt.y));
  vec3 sun = uSunCol.rgb * through(tauAt(vPos.xz, vPos.y));
  // spun wool: it glows a bit, and it has to be findable after dark
  vec3 c = ${vec(GLOW)} * ply * round_ * (sun * .4 + uOver.rgb * 1.4 + .16);
  vec4 h = haze(vPos);
  o = vec4(mix(c, h.rgb, h.a), vCover);
}`;

/** Leaves in autumn, petals in spring, lying where the wind left them. */
export const FALLEN_VS =
  HEAD +
  WIND_FN +
  DUG_FN +
  SOIL_FN +
  /* glsl */ `
layout(location = 0) in vec4 aPlace; // xz, turn, size
layout(location = 1) in vec4 aPaint; // colour, seed
layout(location = 2) in vec4 aMore;  // tall, curl, kind
out vec3 vPos;
out vec3 vN;
flat out vec4 vPaint;
out vec3 vAt;
void main() {
  float t = float(gl_VertexID >> 1) / 5., side = float(gl_VertexID & 1) * 2. - 1.;
  float petal = aMore.z;
  float wide = mix(.31, .4 * sqrt(max(0., 1. - pow(t * 2. - 1., 2.))), petal);
  vec2 l = vec2(side * wide, t - .5);
  float c = cos(aPlace.z), s = sin(aPlace.z);
  // edges come up as they dry, and a gust gets under them
  float up = (l.x * l.x * 1.7 + l.y * l.y * .9) * aMore.y;
  // down among them, one that's hardly past the lens would only be a slab
  float size = aPlace.w * mix(smoothstep(.55, .85, distance(aPlace.xy, uEye.xz) / uFocus.x), 1., uWind.w);
  // and too far off to have a shape, it would only be an orange dash
  float seen = aPlace.w / (distance(vec3(aPlace.x, 0., aPlace.y), uEye.xyz) * 2. * uUp.w);
  size *= smoothstep(1., 1.4, seen / mix(.014, .006, petal));
  up += windAt(aPlace.xy, aPaint.w).z * .16 * (l.y + .5) * fract(aPaint.w * 7.);
  vec2 at = aPlace.xy + mat2(c, s, -s, c) * l * size * upAt(aPlace.xy, 0.);
  float bed, heap;
  vec4 plot;
  float crumb = textureLod(uSoil, aPlace.xy / TILE, 3.).r;
  float y = shape(aPlace.xy, crumb, bed, heap, plot) + (crumb - .2) * relief() * lumpy(bed, heap, plot);
  vPos = vec3(at.x, y + .018 + up * size, at.y);
  vec2 lean = mat2(c, s, -s, c) * vec2(-l.x * 3.4, -l.y * 1.8) * aMore.y;
  vN = normalize(vec3(lean.x, 1., lean.y));
  vPaint = aPaint;
  vAt = vec3(side, t, petal);
  gl_Position = uBed.w > .9 ? vec4(2., 2., 2., 1.) : uVP * vec4(vPos, 1.);
}`;

export const FALLEN_FS =
  HEAD +
  SKY_FN +
  HAZE_FN +
  THROUGH_FN +
  LIT +
  /* glsl */ `
in vec3 vPos;
in vec3 vN;
flat in vec4 vPaint;
in vec3 vAt; // across, along, is it a petal
out vec4 o;
void main() {
  vec3 V = normalize(uEye.xyz - vPos), N = normalize(vN);
  vec3 alb = vPaint.rgb;
  float cover = 1.;
  if (vAt.z < .5) {
    // a stalk, then widest a third of the way up, and out to a point
    float k = sat((vAt.y - .2) / .8), x = abs(vAt.x);
    float edge = pow(sin(PI * pow(k, .7)), .9) * (1. + .05 * sin(k * 70.));
    edge = max(edge, .09 * step(vAt.y, .3)) - x;
    cover = sat(edge / max(1e-4, fwidth(edge)) + .5);
    // the midrib and the veins off it, where there are pixels for them
    float near = 1. - smoothstep(.04, .16, fwidth(vAt.y));
    float vein = smoothstep(.6, .95, sin((k * 8. - x * 1.6) * 2. * PI)) * near * .3;
    alb *= .72 + .5 * smoothstep(.16, .02, x) * step(.02, k) + vein;
    // it goes brown from the edge in
    alb = mix(alb, vec3(.06, .034, .018), .65 * smoothstep(.3, 0., edge) * step(.02, k));
  }
  vec3 c = matter(alb, vPos, N, V, .8, .3);
  vec4 h = haze(vPos);
  o = vec4(mix(c, h.rgb, h.a), cover);
}`;

// ---- the buffers ----

/** One shape of window's signs: which words stand where. */
interface Signs {
  list: Sign[];
  vao: WebGLVertexArrayObject;
  shownBuffer: WebGLBuffer;
  letters: WebGLTexture;
  /** What showSigns said last, and what that has eased to. */
  shown?: Float32Array;
  solid: Float32Array;
}

export interface Things {
  /**
   * Decides which signs are worth showing from here, fading by `dt`. The ones
   * that brag wait until a growing year has got to them, at week `front`.
   */
  look(
    camera: Camera,
    width: number,
    height: number,
    dt: number | null,
    front: number,
  ): void;
  bricks(p: Program): void;
  thread(p: Program): void;
  fallen(p: Program): void;
  signs(p: Program): void;
}

export function things(gl: GL, bed: Bed, garden: Garden): Things {
  const rows = (
    vao: WebGLVertexArrayObject,
    first: number,
    size: number,
    data: Float32Array,
    each: number,
  ): WebGLBuffer => {
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let i = 0; i * size < each; i++) {
      gl.enableVertexAttribArray(first + i);
      gl.vertexAttribPointer(
        first + i,
        size,
        gl.FLOAT,
        false,
        each * 4,
        i * size * 4,
      );
      gl.vertexAttribDivisor(first + i, 1);
    }
    return buffer;
  };

  const box = block(6);
  const brickVao = gl.createVertexArray();
  gl.bindVertexArray(brickVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, box.points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, box.index, gl.STATIC_DRAW);
  // a peg is a thin wooden block
  const posts = packPosts(garden.posts);
  const wood: number[] = [];
  for (let i = 0; i < posts.length; i += STRIDE.post) {
    const [x, z, tall, seed, leanX, leanZ] = posts.subarray(i, i + 6);
    wood.push(x, tall / 2 - 0.02, z, seed * 6, 0.017, tall / 2, 0.017, 0.006);
    wood.push(0.11, 0.075, 0.045, seed, 0, 4, leanX, leanZ);
  }
  const blocks = new Float32Array([...packBlocks(garden.blocks), ...wood]);
  rows(brickVao, 1, 4, blocks, STRIDE.block);

  const line = garden.thread;
  const spans = Math.max(0, line.length / 4 - 1);
  const threadVao = gl.createVertexArray();
  const ends = new Float32Array(spans * 8);
  for (let i = 0; i < spans; i++)
    ends.set(line.subarray(i * 4, i * 4 + 8), i * 8);
  rows(threadVao, 0, 4, ends, 8);

  const lying = garden.small.filter((s) => !s.tall);
  const fallenVao = gl.createVertexArray();
  rows(fallenVao, 0, 4, packSmall(lying), STRIDE.small);

  /** The words stand differently round an upright window. */
  const sets = new Map<boolean, Signs>();
  const signsFor = (tall: boolean): Signs => {
    const had = sets.get(tall);
    if (had) return had;
    const { signs: list } = layGarden(bed, { tall });
    const atlas = paintNow(list);
    const letters = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, letters);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      atlas.canvas,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    const vao = gl.createVertexArray();
    rows(vao, 0, 4, packSigns(list, atlas), STRIDE.sign);
    const solid = new Float32Array(list.length * 2);
    const shownBuffer = rows(vao, 4, 2, solid, 2);
    const set = { list, vao, shownBuffer, letters, solid };
    sets.set(tall, set);
    return set;
  };
  let now: Signs | null = null;

  return {
    look(camera, width, height, dt, front) {
      // Lying flat they go by which way up the graph is, standing by the window.
      now = signsFor(
        camera.above > 0.5
          ? Math.abs(camera.right[2]) > 0.5
          : width / height < 0.9,
      );
      const see = (x: number, y: number, z: number): Seen | null => {
        const [u, v, deep] = project(camera, [x, y, z]);
        if (deep < 0.1) return null;
        const { eye } = camera;
        return {
          x: u * width,
          y: v * height,
          scale: height / (2 * camera.tanY * deep),
          far: Math.hypot(x - eye[0], y - eye[1], z - eye[2]),
        };
      };
      const k = !now.shown || dt === null ? 1 : 1 - Math.exp(-dt * 12);
      const { solid } = now;
      const shown = showSigns(now.list, camera.above, see, now.shown);
      for (let i = 0; i < shown.length; i += 2) {
        const { kind, x } = now.list[i / 2];
        const early =
          front < x + 1 &&
          (kind === "best" || kind === "streak" || kind === "date");
        solid[i] += ((early ? 0 : shown[i]) - solid[i]) * k;
        solid[i + 1] = shown[i + 1];
      }
      now.shown = shown;
      gl.bindBuffer(gl.ARRAY_BUFFER, now.shownBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, solid);
    },
    bricks(p) {
      p.use();
      gl.bindVertexArray(brickVao);
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        box.index.length,
        gl.UNSIGNED_SHORT,
        0,
        blocks.length / STRIDE.block,
      );
    },
    thread(p) {
      if (!spans) return;
      p.use();
      gl.bindVertexArray(threadVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, spans);
    },
    fallen(p) {
      if (!lying.length) return;
      p.use();
      gl.bindVertexArray(fallenVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 12, lying.length);
    },
    signs(p) {
      if (!now?.list.length) return;
      p.use();
      bind(gl, p, "uLetters", 7, now.letters);
      gl.bindVertexArray(now.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, now.list.length);
    },
  };
}
