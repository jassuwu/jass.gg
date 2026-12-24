import type { Camera } from "../place/camera";
import { rngAt } from "../place/garden";
import { DUG_FN, HAZE_FN, HEAD, SKY_FN, THROUGH_FN, WIND_FN } from "./glsl";

/** Dug earth as a height map: crumbs of every size piled on each other. */
export const SOIL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
vec3 h3(vec2 p, float s) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973) + s);
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
float value(vec2 p, float n, float s) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  float a = h3(mod(i, n), s).x, b = h3(mod(i + vec2(1, 0), n), s).x;
  float c = h3(mod(i + vec2(0, 1), n), s).x, d = h3(mod(i + 1., n), s).x;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float lumps(vec2 u, float n, float s, float fill) {
  vec2 warp = vec2(value(u * n * 2., n * 2., s + .3), value(u * n * 2., n * 2., s + .6)) - .5;
  vec2 fine = vec2(value(u * n * 5., n * 5., s + .4), value(u * n * 5., n * 5., s + .7)) - .5;
  vec2 p = u * n + warp * .5 + fine * .22;
  vec2 i = floor(p), f = fract(p);
  float best = 0.;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y);
      vec3 r = h3(mod(i + g, n), s);
      if (r.z > fill) continue;
      float size = .3 + .42 * fract(r.z * 37.7);
      vec2 d = (g + .2 + .6 * r.xy - f) / size;
      float a = r.x * 6.28;
      d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
      d.x *= 1. + .5 * r.y;
      best = max(best, pow(max(0., 1. - dot(d, d)), .55) * size);
    }
  return best;
}
void main() {
  float h = value(vUv * 6., 6., .11) * .32 + value(vUv * 13., 13., .23) * .16;
  h += lumps(vUv, 9., .13, .55) * .55 + lumps(vUv, 21., .37, .7) * .3;
  h += lumps(vUv, 47., .59, .8) * .15 + lumps(vUv, 104., .83, .85) * .07;
  h += (value(vUv * 210., 210., .2) - .5) * .025;
  o = vec4(h);
}`;

/** Its height, slope both ways, and how open each spot is to the sky. */
export const SOIL_PACK_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uSource;
float at(vec2 d) { return textureLod(uSource, vUv + d / vec2(textureSize(uSource, 0)), 0.).r; }
void main() {
  float c = at(vec2(0.));
  float open = 0.;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.4, r = 3. + float(i) * 1.6;
    open += max(at(vec2(cos(a), sin(a)) * r) - c, 0.);
  }
  o = vec4(c, (at(vec2(1, 0)) - at(vec2(-1, 0))) * 4. + .5, (at(vec2(0, 1)) - at(vec2(0, -1))) * 4. + .5, exp(-open * .7));
}`;

export const SOIL_FN = /* glsl */ `
uniform sampler2D uSoil;
const float TILE = 3.4;    // patches to a repeat of the soil
/** How high its lumps stand. Seen from right over them they have to be lumps. */
float relief() { return .085 * mix(1., 1.6, among()); }
/** How lumpy: trodden paths, raked plots, forked ones. */
float lumpy(float bed, float heap, vec4 plot) {
  return mix(.42, mix(.4, .75 + .75 * plot.y, heap), bed);
}
/** Without the lumps. The fork leaves furrows, broken so they don't look combed. */
float shape(vec2 p, float crumb, out float bed, out float heap, out vec4 plot) {
  bed = inBed(p);
  plot = plotOf(floor(p));
  heap = plot.x < 0. ? 0. : heapAt(p, crumb);
  vec2 across = vec2(-sin(plot.z), cos(plot.z));
  float wob = textureLod(uNoise, p * .31, 0.).y;
  float rows = sin((dot(p, across) + wob * .3) * 27.) * .017 * plot.y * plot.y * step(.65, plot.y);
  return heap * (max(plot.x, 0.) + rows) - .045 * bed + rollAt(uNoise, p);
}
`;

export const GROUND_VS =
  HEAD +
  DUG_FN +
  "uniform sampler2D uNoise;\n" +
  SOIL_FN +
  /* glsl */ `
layout(location = 0) in vec2 aXz;
layout(location = 1) in vec2 aCell; // which patch, when it's laid patch by patch
layout(location = 2) in vec3 aLump; // for a loose crumb lying there: out from its middle
uniform vec2 uFine; // points across a patch, how far off they go
uniform sampler2D uCanopy;
out vec3 vPos;
out vec3 vLump;
void main() {
  vec2 p = aXz + aCell;
  vLump = aLump;
  bool loose = aLump != vec3(0.);
  if (loose) {
    // the same handful on every patch, but not the same way round
    float turn = floor(hash1(aCell + .37) * 4.) * 1.5708;
    mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    p = aCell + .5 + m * (aXz - .5);
    vLump.xz = m * aLump.xz;
  }
  float d = distance(vec3(p.x, 0., p.y), uEye.xyz);
  float texels = float(textureSize(uSoil, 0).x) / TILE;
  float least = uFine.x > 0. ? log2(texels / uFine.x) : 1.5;
  float lod = clamp(log2(d * uLens.z * texels) + 1., least, 7.);
  float h = textureLod(uSoil, p / TILE, lod).r;
  float bed, heap;
  vec4 plot;
  float y = shape(p, textureLod(uSoil, p / TILE, 2.).r, bed, heap, plot);
  // past the bed the mesh is too coarse to carry lumps: they'd turn into waves
  vec2 past = max(vec2(-1.) - p, p - vec2(uBed.x + 1., 8.));
  float out_ = max(past.x, past.y);
  // roots hold it together: a lump would swallow a short day whole
  float grass = textureLod(uCanopy, (p - uField.xy) * uField.zw, 0.).g;
  float held = 1. - .6 * among() * grass;
  y += (h - .45) * relief() * lumpy(bed, heap, plot) * held * smoothstep(1.5, 0., out_);
  // where there's a finer one the coarse one gets out of its way
  if (uFine.x == 0.) y -= .3 * smoothstep(0., -.3, out_) * smoothstep(uFine.y, uFine.y - .3, d);
  vPos = vec3(p.x, y, p.y);
  // further off, right at the lens, and where there's grass on it they go under
  if (loose) vPos += vLump * bed * mix(.5, 1., heap) * sat(1. - grass * 1.5)
    * smoothstep(uFine.y, uFine.y * .85, d) * smoothstep(.2, .45, d / uFocus.x);
  gl_Position = uVP * vec4(vPos, 1.);
}`;

export const GROUND_FS =
  HEAD +
  SKY_FN +
  HAZE_FN +
  THROUGH_FN +
  DUG_FN +
  WIND_FN +
  SOIL_FN +
  /* glsl */ `
in vec3 vPos;
in vec3 vLump;
out vec4 o;
uniform sampler2D uCanopy;
uniform sampler2D uFlies;
uniform vec3 uRamp[5];
void main() {
  vec2 p = vPos.xz;
  vec3 V = uEye.xyz - vPos;
  float dist = length(V);
  V /= dist;
  float graph = uBed.w;
  vec4 t = texture(uSoil, p / TILE);
  // looked at along the ground every crumb is squashed into a line, and a slope
  // full of those looks combed. what's too thin to be a crumb is left out
  vec2 dx = dFdx(p), dy = dFdy(p);
  float most = max(dot(dx, dx), dot(dy, dy));
  float edgeOn = 1. - smoothstep(.08, .4, abs(dx.x * dy.y - dx.y * dy.x) / max(most, 1e-12));
  float crumbs = log2(max(1., sqrt(most) * float(textureSize(uSoil, 0).x) / TILE)) + .3 + 1.2 * edgeOn;
  if (among() > 0.) t = mix(t, textureLod(uSoil, p / TILE, crumbs), among());
  float crumb = textureLod(uSoil, p / TILE, 2.).r;
  float bed, heap, b2, h2;
  vec4 plot, p2;
  float h0 = shape(p, crumb, bed, heap, plot);
  float rough = lumpy(bed, heap, plot);
  vec2 slope = (t.yz - .5) / 8. * float(textureSize(uSoil, 0).x) / TILE * relief() * rough;
  if (dist < 60.) {
    const float E = .02;
    vec2 q = max(-p, p - vec2(uBed.x, 7.));
    // out on the field nothing's been dug, and that's most of what you see
    if (max(q.x, q.y) > .28) slope += (vec2(rollAt(uNoise, p + vec2(E, 0.)), rollAt(uNoise, p + vec2(0., E))) - h0) / E;
    else slope += vec2(shape(p + vec2(E, 0.), crumb, b2, h2, p2) - h0, shape(p + vec2(0., E), crumb, b2, h2, p2) - h0) / E;
  }
  // far off, a lump is smaller than a pixel and only its colour is left
  slope *= mix(1., .45, smoothstep(3., 16., dist));
  vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
  bool loose = dot(vLump, vLump) > 0.;
  if (loose) N = normalize(normalize(vLump) + N * .4 + vec3(-slope.x, 0., -slope.y) * .5);

  vec4 canopy = textureLod(uCanopy, fieldUv(p), 0.);
  float under = canopy.g * sat(upAt(p, .17) * 5.);
  float broad = texture(uNoise, p * .043).x;
  float grain = texture(uNoise, p * 1.7).w;
  float blot = texture(uNoise, p * .21).y;

  // damp loam, dried paler where it was turned longest ago, and trodden paths
  vec3 loam = mix(vec3(.058, .042, .031), vec3(.125, .09, .064), blot * .55 + t.r * .5) * mix(.75, 1.3, plot.w);
  vec3 path = mix(vec3(.034, .028, .025), vec3(.056, .045, .037), blot);
  vec3 soil = mix(path, loam, heap);
  // outside it's rough ground gone over for the winter
  vec3 yard = mix(vec3(.034, .032, .024), vec3(.062, .055, .036), smoothstep(.3, .75, blot * .5 + broad * .5));
  // by day there's green left in it, a tired one: the bed's is the green that
  // counts, and with the sun low it's all straw
  float day = noon();
  yard = mix(yard, dye(mix(vec3(.05, .072, .024), vec3(.088, .105, .038), broad)), day * .5);
  soil = mix(yard, soil, bed) * (.65 + .6 * grain) * uLoam.rgb;
  soil = mix(soil, dye(vec3(.012, .016, .007)), under * .8);

  float tau = tauAt(p, .02);
  // crumbs shade each other: a few steps over the height map to the light
  vec2 way = normalize(uSun.xz);
  float climb = uSun.y / length(uSun.xz);
  float lit = 1.;
  float j = hash1(gl_FragCoord.xy);
  if (dist < 26. && !loose)
    for (int i = 1; i <= 4; i++) {
      float r = (float(i) - .4 + j * .8) * .034 * (.5 + float(i) * .25);
      vec2 q = (p + way * r) / TILE;
      float h = among() > .5 ? textureLod(uSoil, q, crumbs).r : texture(uSoil, q).r;
      lit = min(lit, 1. - smoothstep(0., .016, (h - t.r) * relief() * rough - r * climb));
    }
  lit = mix(lit, 1., .5 * edgeOn * among());
  // the bricks throw a shadow too: up the line to the sun, is there one in the way
  vec2 reach = (vec2(uBed.x + .4, 7.4) - p) / min(way, vec2(-1e-3));
  vec2 inside = p.yx + way.yx * reach;
  if (reach.y > 0. && inside.y > -.4 && inside.y < uBed.x + .4) lit = min(lit, smoothstep(.09, .15, reach.y * climb + .02));
  if (reach.x > 0. && inside.x > -.4 && inside.x < 7.4) lit = min(lit, smoothstep(.09, .15, reach.x * climb + .02));
  // green light under the grass, but out on the field it's only shade
  vec3 past = mix(vec3(exp(-tau * 1.25)), through(tau), bed);
  vec3 sun = uSunCol.rgb * past * mix(.05, 1., lit);
  float nl = max(0., dot(N, uSun.xyz));
  float open = mix(.4, 1.15, t.a) * mix(1., .3, under);
  vec3 c = soil * (sun * nl * 1.25 + uOver.rgb * open * (.5 + .5 * N.y) * 1.5);

  // damp ground throws the low light back at you
  vec3 H = normalize(uSun.xyz + V);
  float f = .03 + .97 * pow(1. - max(0., dot(H, V)), 5.);
  float wet = mix(.16, .4 + .6 * smoothstep(.35, .7, broad), bed) * (1. + uLife.x * .6);
  c += sun * nl * pow(max(0., dot(N, H)), 18.) * f * .55 * wet * (1. - graph);

  // seen from down here, wet earth has some sky in it
  vec3 M = normalize(N + vec3(0., 1.6, 0.));
  float edge = pow(1. - max(0., dot(M, V)), 4.);
  // by day it's dried, or a blue sky would make tarmac of it
  float damp = 1. - .7 * noon() * among();
  c += skyBase(reflect(-V, M)) * edge * open * mix(.1, .3, bed) * damp * (1. - under) * (1. - graph);

  // last summer's turf, cut short. seen against the sun every stub is lit from
  // behind and lies along its own shadow
  if (bed < .99) {
    vec2 st = vec2(dot(p, vec2(-way.y, way.x)), dot(p, way));
    float stub = texture(uNoise, st * vec2(1.7, .31)).w * .55 + texture(uNoise, st * vec2(4.1, .83) + .3).w * .45;
    float thick = broad * .6 + texture(uNoise, p * .16 + .2).y * .4;
    float turf = (.4 + .6 * smoothstep(.36, .66, thick)) * smoothstep(.38, .7, stub) * (1. - bed);
    float into = max(0., -dot(V, uSun.xyz));
    vec3 straw = mix(vec3(.2, .15, .075), vec3(.25, .23, .12), broad) * min(uLoam.rgb, vec3(1.8));
    straw = mix(straw, dye(mix(vec3(.105, .14, .046), vec3(.19, .2, .078), broad)), day * mix(.55, 1., smoothstep(.35, .6, blot)));
    // close to, the stubs are really there and don't need drawing
    turf *= mix(.45, 1., smoothstep(6., 22., dist));
    c += sun * straw * turf * (.02 + .75 * into * into * into) * (1. - .6 * V.y);
    c += (uOver.rgb * .3 + sun * nl * mix(.35, .46, day)) * straw * turf;
  }

  c += soil * textureLod(uFlies, fieldUv(p), 0.).rgb * 3.2;

  // from straight above it's the graph: a square of dark on the dark
  if (graph > 0.) {
    int level = int(clamp(canopy.b * 5. / max(.2, canopy.a) + .3, 0., 4.));
    vec3 bare = shown(uRamp[0] * (1. + .3 * t.r) * hourly());
    vec3 flat_ = mix(uPage.rgb, bare, heap);
    // the thatch under a tuft is that day's own colour, so no soil shows through
    vec3 thatch = uRamp[level] * (.95 + .5 * grain) * hourly();
    if (under > .1) thatch *= passing(p, windAt(p, .5).z);
    flat_ = mix(flat_, shown(thatch), smoothstep(.25, .7, under));
    c = mix(c, flat_, graph);
  }

  if (distance(floor(p), uPoint.xy) < .5) c *= 1. + uPoint.z * heap * 1.2;

  vec4 h = haze(vPos);
  c = mix(c, h.rgb, h.a);
  // the page takes over past the edge of the picture
  float off = length(max(vec2(0.), max(-p, p - vec2(uBed.x, 7.))));
  c = mix(c, uPage.rgb, graph * smoothstep(0., .6, off));
  o = vec4(c, 1.);
}`;

/** Points on a grid and the triangles between them. */
interface Mesh {
  points: Float32Array;
  index: Uint32Array;
}

/** One patch of it, for laying near the eye, where a lump has to be a lump. */
export function patchMesh(per: number): Mesh {
  const line = Array.from({ length: per + 1 }, (_, i) => i / per);
  return grid(line, line);
}

/**
 * What the fork left loose on one patch. As a pattern on the soil it's no good:
 * seen along the ground a pattern is squashed into stripes. These stand up and
 * hide each other. Each point is where its crumb lies and how far out it is.
 */
export function crumbMesh(n: number): Mesh {
  const r = rngAt(9, 0);
  const points: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < n; k++) {
    const [x, z, turn, long] = [r(), r(), r() * Math.PI, 1 + r() * 0.6];
    const size = 0.013 + 0.034 * r() ** 3;
    const round = size > 0.027 ? 12 : 6;
    const down = round / 3 + 1;
    const base = points.length / 5;
    for (let j = 0; j <= down; j++) {
      // from the top to a bit below the middle, the rest is in the ground
      const tilt = (j / down) * 1.9;
      const out = Array.from(
        { length: j ? round : 1 },
        () => 0.78 + r() * 0.44,
      );
      for (let i = 0; i <= round; i++) {
        const far = size * out[i % out.length];
        const a = (i / round) * Math.PI * 2;
        const u = Math.sin(tilt) * Math.cos(a) * far * long;
        const v = Math.sin(tilt) * Math.sin(a) * far;
        points.push(
          x,
          z,
          u * Math.cos(turn) - v * Math.sin(turn),
          Math.cos(tilt) * far * 0.85,
          u * Math.sin(turn) + v * Math.cos(turn),
        );
        if (j === down || i === round) continue;
        const at = base + j * (round + 1) + i;
        const under = at + round + 1;
        index.push(at, under, at + 1, at + 1, under, under + 1);
      }
    }
  }
  return { points: new Float32Array(points), index: new Uint32Array(index) };
}

/**
 * The patches that get the finer mesh: the ones down in front of you, when
 * you're down there. `reach` is how far off they go.
 */
export function patchesNear(
  { eye, fwd, tanX }: Pick<Camera, "eye" | "fwd" | "tanX">,
  weeks: number,
  reach: number,
): [week: number, weekday: number][] {
  const out: [number, number][] = [];
  const flat = Math.sqrt(reach * reach - eye[1] * eye[1]);
  if (!(flat > 0)) return out;
  const long = Math.hypot(fwd[0], fwd[2]) || 1;
  const [fx, fz] = [fwd[0] / long, fwd[2] / long];
  const wide = Math.hypot(1, tanX);
  const over = (v: number) => Math.max(0, Math.abs(v) - 0.5);
  for (let x = Math.floor(eye[0] - flat); x <= eye[0] + flat; x++)
    for (let z = Math.floor(eye[2] - flat); z <= eye[2] + flat; z++) {
      if (x < -1 || z < -1 || x > weeks || z > 7) continue;
      const dx = x + 0.5 - eye[0];
      const dz = z + 0.5 - eye[2];
      if (Math.hypot(over(dx), over(dz)) > flat) continue;
      const deep = dx * fx + dz * fz;
      // 0.71 is a patch from its middle to a corner
      if (deep < -0.71) continue;
      if (Math.abs(dx * fz - dz * fx) > deep * tanX + 0.71 * wide) continue;
      out.push([x, z]);
    }
  return out;
}

/**
 * The mesh the ground is pressed into: fine across the bed, where the heaps and
 * the lumps are, and stretched out from there to the horizon.
 */
export function groundMesh(weeks: number, per: number): Mesh {
  const line = (from: number, to: number): number[] => {
    const out: number[] = [];
    const n = Math.round((to - from) * per);
    for (let i = 14; i > 0; i--) out.push(from - 0.25 * (1.62 ** i - 1));
    for (let i = 0; i <= n; i++) out.push(from + ((to - from) * i) / n);
    for (let i = 1; i <= 14; i++) out.push(to + 0.25 * (1.62 ** i - 1));
    return out;
  };
  return grid(line(-1, weeks + 1), line(-1, 8));
}

function grid(xs: number[], zs: number[]): Mesh {
  const points = new Float32Array(xs.length * zs.length * 2);
  zs.forEach((z, j) =>
    xs.forEach((x, i) => points.set([x, z], (j * xs.length + i) * 2)),
  );
  const index = new Uint32Array((xs.length - 1) * (zs.length - 1) * 6);
  let k = 0;
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < xs.length - 1; i++) {
      const a = j * xs.length + i;
      const b = a + xs.length;
      index.set([a, b, a + 1, a + 1, b, b + 1], k);
      k += 6;
    }
  return { points, index };
}
