import { HEAD } from "./glsl";

/** Everything that happens after the light has left the grass. */

const IN = /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uColour;
uniform vec2 uTexel;
`;

const DEPTH = /* glsl */ `
uniform sampler2D uDepth;
/** Distance along the view axis, from the depth buffer. */
float depthAt(vec2 uv) {
  float z = textureLod(uDepth, uv, 0.).r;
  if (z >= .99999) return 1e4;
  float n = uFocus.w, f = uFwd.w;
  return 2. * n * f / (f + n - (z * 2. - 1.) * (f - n));
}
/** Blur radius in full-size pixels, negative in front of the focus. */
float blurAt(float d) {
  float c = uFocus.y * (d - uFocus.x) / d * uLens.w;
  return clamp(c, -uFocus.z, uFocus.z);
}
`;

/** Blur in full-size pixels at which a thing has gone soft: hardly, quite. */
const GONE = [0.8, 3.2] as const;

/**
 * How far off a thing is that's gone soft by this much, 0 to 1. `most` is the
 * blur, in pixels, of something infinitely far away.
 */
export function gone(most: number, focus: number, much: number): number {
  // smoothstep, backwards
  const t = 0.5 - Math.sin(Math.asin(1 - 2 * much) / 3);
  const blur = GONE[0] + (GONE[1] - GONE[0]) * t;
  return blur < most ? focus / (1 - blur / most) : Infinity;
}

/**
 * Sheets to hang across the picture, nearest first: how deep each one goes in
 * the depth buffer, and how far gone everything is from there on. Steps, but
 * enough of them that they don't show.
 */
export function sheets(
  most: number,
  focus: number,
  [near, far]: readonly [number, number],
  steps = 6,
): [depth: number, much: number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < steps; k++) {
    const at = gone(most, focus, (k + 0.5) / steps);
    if (at >= far) break;
    out.push([
      (far + near - (2 * far * near) / Math.max(near, at)) / (far - near),
      (k + 1) / steps,
    ]);
  }
  return out;
}

/**
 * One of those. Under the depth test it marks every sample behind it, so a
 * pixel that's half a blade and half the far field knows it's half gone.
 */
export const SHEET_VS = /* glsl */ `#version 300 es
uniform vec2 uSheet; // depth, how far gone what's behind it is
void main() {
  gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., uSheet.x, 1.);
}`;
export const SHEET_FS = /* glsl */ `#version 300 es
precision highp float;
uniform highp vec2 uSheet;
out vec4 o;
void main() { o = vec4(0., 0., 0., uSheet.y); }`;

/** Half size, with how blurred each pixel wants to be in alpha. */
export const HALF_FS =
  HEAD +
  IN +
  DEPTH +
  /* glsl */ `
void main() {
  vec3 c = vec3(0.);
  float w = 0., near = 1e4, far = -1e4, soft = 1e4;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(i & 1, i >> 1) - .5) * uTexel;
    vec3 s = textureLod(uColour, uv, 0.).rgb;
    float b = blurAt(depthAt(uv));
    // one hot pixel shouldn't flicker, but it should still make a disc
    float k = 1. / (1. + max(s.r, max(s.g, s.b)) * .12);
    c += s * k;
    w += k;
    near = min(near, b);
    far = max(far, b);
    if (b > 1.2) soft = min(soft, b);
  }
  // a thin thing that's a bit soft shares its pixels with a sky that's very
  // soft. blurred as much as that, it would have gaps in it, or beads on it
  if (soft < 1e4) far = soft;
  o = vec4(c / w, (near < -1.2 || -near > far ? near : far) * .5);
}`;

/** A lens opening, sampled. Things only spill where they are blurred enough. */
export const GATHER_FS =
  HEAD +
  IN +
  /* glsl */ `
uniform float uTaps;
void main() {
  vec4 mid = textureLod(uColour, vUv, 0.);
  float most = uFocus.z * .5;
  vec4 bg = vec4(mid.rgb, 1.) * .5;
  vec4 fg = vec4(0.);
  float spin = hash1(gl_FragCoord.xy * .37) * 6.28;
  for (float i = 0.; i < uTaps; i++) {
    float r = sqrt((i + .5) / uTaps);
    float a = i * 2.39996323 + spin * .12;
    // seven blades in the aperture, barely
    float hep = 1. - .05 * cos(7. * a);
    vec2 off = vec2(cos(a), sin(a)) * r * most * hep;
    vec4 s = textureLod(uColour, vUv + off * uTexel, 0.);
    float dist = r * most;
    float bk = max(min(mid.a, s.a), 0.);
    float bw = sat((bk - dist + 1.) * .8);
    // a disc is a touch brighter at its rim
    bw *= .85 + .35 * smoothstep(.6, 1., dist / max(1., bk));
    float fw = sat((-s.a - dist + 1.) * .8) * step(.6, -s.a);
    bg += vec4(s.rgb, 1.) * bw;
    fg += vec4(s.rgb, 1.) * fw;
  }
  bg.rgb /= bg.a;
  fg.rgb /= max(fg.a, 1e-4);
  float front = sat(fg.a * 2.2 / uTaps * 1.6);
  // how far what's behind has gone is for the last pass to say, at full size
  o = vec4(mix(bg.rgb, fg.rgb, front), front);
}`;

export const TENT_FS =
  HEAD +
  IN +
  /* glsl */ `
void main() {
  vec2 d = uTexel * .75;
  o = .25 * (textureLod(uColour, vUv + d, 0.) + textureLod(uColour, vUv - d, 0.)
    + textureLod(uColour, vUv + vec2(d.x, -d.y), 0.) + textureLod(uColour, vUv + vec2(-d.x, d.y), 0.));
}`;

/** Bloom goes down in thirteen taps and comes back up in nine. */
export const DOWN_FS =
  HEAD +
  IN +
  /* glsl */ `
uniform sampler2D uAdd;
uniform float uFirst;
vec3 tap(vec2 uv) {
  vec3 c = textureLod(uColour, uv, 0.).rgb;
  if (uFirst > .5) {
    c += textureLod(uAdd, uv, 0.).rgb;
    float l = max(c.r, max(c.g, c.b));
    // only what's brighter than paper glows
    c *= smoothstep(.7, 3.2, l) / (1. + l * .06);
  }
  return c;
}
void main() {
  vec2 t = uTexel;
  vec3 a = tap(vUv) * .125;
  a += (tap(vUv + t * vec2(-2, -2)) + tap(vUv + t * vec2(2, -2)) + tap(vUv + t * vec2(-2, 2)) + tap(vUv + t * vec2(2, 2))) * .03125;
  a += (tap(vUv + t * vec2(0, -2)) + tap(vUv + t * vec2(-2, 0)) + tap(vUv + t * vec2(2, 0)) + tap(vUv + t * vec2(0, 2))) * .0625;
  a += (tap(vUv + t * vec2(-1, -1)) + tap(vUv + t * vec2(1, -1)) + tap(vUv + t * vec2(-1, 1)) + tap(vUv + t * vec2(1, 1))) * .125;
  o = vec4(a, 1.);
}`;

export const UP_FS =
  HEAD +
  IN +
  /* glsl */ `
void main() {
  vec2 t = uTexel;
  vec3 a = textureLod(uColour, vUv, 0.).rgb * .25;
  a += (textureLod(uColour, vUv + t * vec2(-1, 0), 0.).rgb + textureLod(uColour, vUv + t * vec2(1, 0), 0.).rgb
    + textureLod(uColour, vUv + t * vec2(0, -1), 0.).rgb + textureLod(uColour, vUv + t * vec2(0, 1), 0.).rgb) * .125;
  a += (textureLod(uColour, vUv + t * vec2(-1, -1), 0.).rgb + textureLod(uColour, vUv + t * vec2(1, -1), 0.).rgb
    + textureLod(uColour, vUv + t * vec2(-1, 1), 0.).rgb + textureLod(uColour, vUv + t, 0.).rgb) * .0625;
  o = vec4(a, 1.);
}`;

/** Beams: the bright sky, cut out by the grass, smeared away from the sun. */
export const RAYS_FS =
  HEAD +
  IN +
  /* glsl */ `
uniform sampler2D uDepth;
uniform vec4 uTowards; // sun on screen, step share, 1 on the first pass
void main() {
  vec2 d = (uTowards.xy - vUv) * uTowards.z;
  vec3 sum = vec3(0.);
  float w = 0.;
  float j = hash1(gl_FragCoord.xy * .71) * .8;
  for (int i = 0; i < 14; i++) {
    float k = (float(i) + j) / 14.;
    vec2 uv = vUv + d * k;
    vec3 c = textureLod(uColour, uv, 0.).rgb;
    if (uTowards.w > .5) {
      float open = step(.99999, textureLod(uDepth, uv, 0.).r);
      vec2 a = (uv - uTowards.xy) * vec2(uLens.x / uLens.y, 1.);
      c = min(c, vec3(14.)) * open * exp(-dot(a, a) * 7.);
    }
    float f = 1. - k * .55;
    sum += c * f;
    w += f;
  }
  o = vec4(sum / w, 1.);
}`;

export const FINISH_FS =
  HEAD +
  IN +
  /* glsl */ `
uniform sampler2D uSoft;
uniform sampler2D uBloom;
uniform sampler2D uRays;
uniform sampler2D uDust;
uniform sampler2D uMist;
uniform vec4 uGrade; // bloom, rays, grain, vignette
uniform float uOpen; // is there a lens at all
/** Hill's fit of the film curve: rolls bright green to yellow to white. */
vec3 film(vec3 c) {
  c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c;
  c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .432951) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
}
vec3 srgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
void main() {
  vec4 all = textureLod(uColour, vUv, 0.); // a: how much of it is out of focus
  vec3 c = all.rgb;
  vec4 soft = textureLod(uSoft, vUv, 0.);
  if (uOpen > 0.) {
    // a pixel can be part blade or hair and part what's far behind. only the far
    // part is swapped for the soft picture, and what that part was is told from
    // next door, where there's least in front of it
    vec4 bare = all;
    for (int i = 0; i < 4; i++) {
      vec4 by = textureLod(uColour, vUv + vec2(i < 2, i > 1) * (float(i & 1) * 2. - 1.) * uTexel, 0.);
      if (by.a > bare.a) bare = by;
    }
    vec3 back = mix(c, bare.rgb, smoothstep(0., .2, bare.a - all.a));
    // it can be brighter next door than it was here, and taking away more light
    // than there is leaves a black speck
    back = min(back, c / max(all.a, .01));
    c += all.a * (soft.rgb - back);
    c = mix(c, soft.rgb, sat(soft.a));
  }
  vec4 mist = textureLod(uMist, vUv, 0.);
  c = c * (1. - mist.a) + mist.rgb;
  c += textureLod(uDust, vUv, 0.).rgb;
  float graph = uBed.w;
  c += textureLod(uBloom, vUv, 0.).rgb * uGrade.x * (1. - graph);
  c += textureLod(uRays, vUv, 0.).rgb * uGrade.y * (1. - graph);
  vec2 q = vUv - .5;
  float v = 1. - uGrade.w * smoothstep(.25, .95, length(q * vec2(1.05, 1.15)) * 1.3) * (1. - graph);
  c *= v;
  vec3 f = film(c * 1.35);
  // a print, not a scan: a little more black and a little more light
  f = mix(f, f * f * (3. - 2. * f), .38 * (1. - graph));
  // shade goes a little blue, light a little gold
  float l = dot(f, vec3(.25, .65, .1));
  f = mix(f, f * mix(vec3(.86, .98, 1.16), vec3(1.035, 1.0, .95), smoothstep(.0, .5, l)), .7);
  // film has no pure green in its shadows
  f = mix(vec3(l) * vec3(1.02, 1., .94), f, mix(.72, .93, smoothstep(.0, .4, l)));
  f = mix(f, 1. - exp(-c * 1.9), graph);
  o = vec4(srgb(f), 1.);
  float g = hash1(gl_FragCoord.xy * .013 + fract(uEye.w * 7.13)) + hash1(gl_FragCoord.yx * .017 + fract(uEye.w * 3.7)) - 1.;
  o.rgb += g * uGrade.z * (1. - .6 * l) + (hash1(gl_FragCoord.xy * .031) - .5) / 255.;
}`;
