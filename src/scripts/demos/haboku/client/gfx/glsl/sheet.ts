/** Passes that work on the permanent sheet: stamping, bleeding, drying, washes. */
import { CATCH, HEAD } from "./common.ts";

/** Moves a freshly drawn stamp from the scratch buffer onto the sheet (or into the wet layer). */
export const TRANSFER_FS =
  HEAD +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc, uPaper, uNoise;
uniform float uShare, uAlpha, uInv, uSeal, uSeed, uSoak;
uniform vec2 uWorld;
float ring(float d){
  vec2 e = d / uWorld; vec2 k = e * .7071;
  return (texture(uSrc, vUv + vec2(e.x, 0.)).a + texture(uSrc, vUv - vec2(e.x, 0.)).a
        + texture(uSrc, vUv + vec2(0., e.y)).a + texture(uSrc, vUv - vec2(0., e.y)).a
        + texture(uSrc, vUv + k).a + texture(uSrc, vUv - k).a
        + texture(uSrc, vUv + vec2(k.x, -k.y)).a + texture(uSrc, vUv + vec2(-k.x, k.y)).a) * .125;
}
void main(){
  vec4 s = texture(uSrc, vUv);
  if (s.a <= 0.) discard;
  float k = uShare;
  if (uSeal > 0.) {
    // a carved stone never touches evenly: one corner presses harder, grit leaves pinholes
    vec2 w = vUv * uWorld + uSeed * 91.;
    float press = texture(uNoise, w / 420.).g * .75 + texture(uNoise, w / 120.).g * .45;
    float grit = texture(uNoise, w / 150.).b * .6 + texture(uPaper, vUv).g * .5;
    float t = smoothstep(.26, .56, press) * .55 + .62;
    float in1 = ring(1.6);
    k *= smoothstep(.0, .22, grit - (1. - t) * .95) * mix(.84, 1.06, press);
    // the paste is squeezed out towards every carved edge
    k *= 1. + .16 * (1. - in1);
    k = min(k, 1.12);
  } else {
    float n1 = ring(2.2), n2 = ring(6.);
    // drying line along the true outline of the whole stamp
    k *= 1. + .30 * smoothstep(.02, .45, 1. - n1) * (1. - uSoak * .7);
    // where it is wet the outline itself dissolves into the paper
    k *= 1. - uSoak * .62 * (1. - n2) ;
  }
  o = vec4(s.rgb * uInv * k, s.a * uAlpha * (uSeal > 0. ? min(k, 1.) : 1.));
}`;

/** An image's alpha as ink. Straight into the float sheet, so faint gradients do not band. */
export const IMAGE_FS =
  HEAD +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc, uPaper;
uniform vec3 uAbs;
uniform float uInv;
uniform vec4 uBox;
void main(){
  vec4 p = texture(uPaper, vUv);
  vec2 q = (vUv - uBox.xy) / uBox.zw, e = uBox.zw;
  float a = texture(uSrc, q).a;
  if (a <= .001) discard;
  // solid ink breaks up on the tooth, thin ink only granulates a little
  float g = p.g - .5;
  float d = a * (1. + g * mix(.30, .55, a));
  vec2 k = vec2(1.6 / 2400., 1.6 / 1350.) / e;
  float n = .25 * (texture(uSrc, q + vec2(k.x, 0.)).a + texture(uSrc, q - vec2(k.x, 0.)).a + texture(uSrc, q + vec2(0., k.y)).a + texture(uSrc, q - vec2(0., k.y)).a);
  d *= 1. + .5 * clamp(a - n, 0., .4);
  o = vec4(-log(mix(vec3(1.), exp(-uAbs * .97), min(d, .9995))) * uInv, a * a * .3);
}`;

const DEP = `
float dep(float w){ return mix(.075, .010, smoothstep(.0, .30, w)); }
/** Paper is sized unevenly: some patches drink, others hold. */
float thirst(vec4 p){ return p.b * mix(.40, 1.3, smoothstep(.36, .64, p.a)); }
/** Water a fibre keeps to itself. */
float hold(float k){ return .015 + .16 * (1. - min(k, 1.)) * (1. - min(k, 1.)); }
`;

/** One step of the wet layer. rgb pigment in suspension, a water. */
export const FLOW_FS =
  HEAD +
  DEP +
  `
in vec2 vUv; flat in float vFlag; out vec4 o;
uniform sampler2D uWet, uPaper;
uniform vec2 uTexel;
uniform float uDep;   // steps' worth of pigment a drying pass takes away
uniform float uEvap, uDiag;
void main(){
  if (vFlag > 1.5) { o = vec4(0.); return; }
  vec4 c = texture(uWet, vUv);
  float c0 = c.a;
  float kc = thirst(texture(uPaper, vUv)), hc = hold(kc);
  vec4 acc = vec4(0.);
  float dryN = 0.;
  // straight and diagonal neighbours take turns, which keeps puddles round at half the price
  vec2 ax = uDiag > .5 ? vec2(1., 1.) : vec2(1., 0.);
  float wt = uDiag > .5 ? .15 : .215;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + ax * uTexel;
    ax = vec2(-ax.y, ax.x);
    vec4 n = texture(uWet, uv);
    float kn = thirst(texture(uPaper, uv)), hn = hold(kn);
    float k = wt * smoothstep(.05, .95, min(kc, kn) * .5 + sqrt(kc * kn) * .5);
    float f = k * (max(n.a - hn, 0.) - max(c.a - hc, 0.));
    vec3 conc = f > 0. ? n.rgb / max(n.a, .03) : c.rgb / max(c.a, .03);
    // soot is heavier than water and lags behind the front
    acc += vec4(conc * f * .72, f);
    dryN += step(n.a, .02) * .25;
  }
  c += acc;
  // the rim of a puddle dries first, which pulls pigment outwards: tide lines
  c.a -= uEvap * (1. + dryN * 5.);
  if (c.a < .004) c.a = 0.;
  if (vFlag > .5) c.rgb *= pow(1. - dep(c0), uDep);
  o = max(c, vec4(0.));
}`;

/** Pigment that settles out of the wet layer into the paper. Added to the sheet. */
export const DRY_FS =
  HEAD +
  DEP +
  CATCH +
  `
in vec2 vUv; flat in float vFlag; out vec4 o;
uniform sampler2D uWet, uPaper;
uniform float uDep;
void main(){
  vec4 c = texture(uWet, vUv);
  float k = vFlag > 1.5 ? 1. : 1. - pow(1. - dep(c.a), uDep);
  vec4 p = texture(uPaper, vUv);
  o = vec4(c.rgb * k * cling(dot(c.rgb, vec3(.3333)), p), 0.);
}`;

/** Wash mask: plain geometry, winding number in r. */
export const MASK_VS =
  HEAD +
  `
layout(location=0) in vec3 aP; // world xy, weight
uniform vec3 uMx, uMy;
out float vW;
void main(){ vW = aP.z; vec3 h = vec3(aP.xy, 1.); gl_Position = vec4(dot(uMx, h), dot(uMy, h), 0., 1.); }`;
export const MASK_FS =
  HEAD +
  `
in float vW; out vec4 o;
uniform float uFill;
void main(){ float s = uFill > .5 ? (gl_FrontFacing ? 1. : -1.) : 1.; o = vec4(s * vW, 0., 0., 1.); }`;

export const BLUR_FS =
  HEAD +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uDir;
uniform float uFill;
float g(vec2 uv){ float v = texture(uSrc, uv).r; return uFill > .5 ? min(abs(v), 1.) : v; }
void main(){
  float s = g(vUv) * .2, t = .2;
  for (int i = 1; i <= 8; i++) {
    float x = float(i) / 8.;
    float w = .2 * exp(-x * x * 3.2);
    s += w * (g(vUv + uDir * x) + g(vUv - uDir * x)); t += 2. * w;
  }
  o = vec4(s / t, 0., 0., 1.);
}`;

export const WASH_FS =
  HEAD +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc, uPaper, uNoise;
uniform vec3 uAbs;
uniform float uInk, uSoft, uSeed, uWater;
uniform vec2 uWorld;
void main(){
  vec2 w = vUv * uWorld;
  vec2 so = vec2(uSeed * 3.1, uSeed * 7.7);
  vec2 wp = vec2(texture(uNoise, w / 520. + so).g, texture(uNoise, w / 520. + so + .37).g) - .5;
  float reach = mix(22., 130., uSoft);
  float m = texture(uSrc, vUv + (wp * reach) / uWorld).r;
  vec4 p = texture(uPaper, vUv);
  float n = texture(uNoise, w / 700. + so + wp * .25).g;
  float n2 = texture(uNoise, w / 210. + so * 1.3).g;
  float e = m + (n2 - .5) * .16 * (1. - uSoft * .5);
  float cut = mix(.38, .02, uSoft), wid = mix(.05, .95, uSoft);
  float body = smoothstep(cut, cut + wid, e);
  body = mix(body, body * body * (3. - 2. * body), uSoft);
  // the loaded brush follows the outline, water carries the middle: darker near the edge, pale inside
  float inner = smoothstep(cut + .1, 1., m);
  float rim = exp(-pow((e - cut - wid * .5) / (.05 + .05 * uSoft), 2.)) * (1. - uSoft) * .5;
  float d = body * (.62 + .62 * smoothstep(.2, .8, n)) * mix(1.12, .74, inner * (1. - uSoft * .6)) + rim * body;
  // granulation, and long pale back-runs where a wetter stroke pushed the pigment away
  d *= .86 + .28 * p.g;
  float run = texture(uNoise, w / 880. + so * .7 + wp * .12).a;
  d *= 1. - .30 * smoothstep(.72, .92, run) * (1. - uSoft * .5);
  d *= uInk;
  if (d + uWater * body < .002) discard;
  o = vec4(uAbs * d, uWater * body);
}`;
