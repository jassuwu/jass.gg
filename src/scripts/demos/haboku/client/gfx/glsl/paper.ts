import { HASH, HEAD } from "./common.ts";

/** Paper map, covers the sheet once. R albedo, G tooth (height), B fibre conductance, A mottling. */
export const PAPER_FS =
  HEAD +
  HASH +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uNoise;
uniform vec2 uSheet; // world size
void main(){
  vec2 w = vUv * uSheet;
  float soft = texture(uNoise, w / 1500.).g * .6 + texture(uNoise, w.yx / 620. + .3).g * .4;
  float cloud = texture(uNoise, w / 260. + .17).g;
  float tooth = texture(uNoise, w / 170.).b * .5 + texture(uNoise, w.yx / 97. + .4).b * .3 + texture(uNoise, w / 420.).a * .2;
  // laid lines from the bamboo screen, and the wider chain lines
  float wob = (texture(uNoise, w / 900.).g - .5) * 7.;
  float laid = sin((w.y + wob) * 6.2831 / 5.2);
  float chain = smoothstep(.985, 1., cos((w.x + wob * 1.6) * 6.2831 / 118.));
  float alb = .5 + (cloud - .5) * .16 + (tooth - .5) * .15 + laid * .018 - chain * .05;
  float h = .5 + (tooth - .5) * 1.15 + laid * .035 + (cloud - .5) * .15;
  o = vec4(alb, h, .10 + .42 * texture(uNoise, w / 210. + .6).a, soft);
}`;

/** Long kozo fibres, drawn into the map as thin instanced curves. */
export const FIBRE_VS =
  HEAD +
  HASH +
  `
uniform vec2 uSheet;
uniform vec2 uKind; // 0 fine fibres, 1 long pale strands, 2 dark flecks ; seed
out float vD; flat out float vId; out float vT;
void main(){
  float id = float(gl_InstanceID) + uKind.y * 7919.;
  vec2 p0 = vec2(h1(id * 7. + 1.), h1(id * 7. + 2.)) * (uSheet + 80.) - 40.;
  float a = h1(id * 7. + 3.) * 6.2831;
  // the sheet is shaken mostly side to side, so fibres lean horizontal
  vec2 dir = normalize(vec2(cos(a), sin(a) * .62));
  float rl = h1(id * 7. + 4.), rb = h1(id * 7. + 5.) - .5, rc = h1(id * 7. + 6.) - .5;
  float len = uKind.x < .5 ? mix(14., 70., rl * rl) : uKind.x < 1.5 ? mix(60., 420., rl * rl * rl) : mix(3., 11., rl);
  float wr = h1(id * 7.);
  float wid = uKind.x < .5 ? .55 : uKind.x < 1.5 ? mix(.45, 1.7, wr * wr * wr) : mix(.6, 1.4, wr);
  int seg = gl_VertexID >> 1;
  float t = float(seg) / 15.;
  float curl = rb * 1.7, wig = rc * 1.5;
  // integrate the bending direction so fibres are smooth curves
  vec2 p = p0, d = dir; vec2 dd = dir;
  for (int i = 0; i < seg; i++) {
    float k = (curl + wig * sin(float(i) * .8 + rl * 6.)) / 15.;
    dd = mat2(cos(k), sin(k), -sin(k), cos(k)) * dd;
    p += dd * len / 15.;
  }
  float side = (gl_VertexID & 1) == 0 ? -1. : 1.;
  p += vec2(-dd.y, dd.x) * side * (wid + .4);
  vD = side; vId = id; vT = t;
  gl_Position = vec4(p / uSheet * 2. - 1., 0., 1.);
}`;

export const FIBRE_FS =
  HEAD +
  HASH +
  `
in float vD; flat in float vId; in float vT; out vec4 o;
uniform vec2 uKind;
void main(){
  float r = h1(vId * 3. + 9.);
  float a = smoothstep(1., .35, abs(vD)) * smoothstep(0., .12, vT) * smoothstep(1., .85, vT);
  if (uKind.x < .5) o = vec4(r < .6 ? .60 : .40, r < .6 ? .60 : .42, .95, .5), a *= .30 + .28 * r;
  else if (uKind.x < 1.5) o = r < .72 ? vec4(.78, .68, 1., .5) : vec4(.30, .38, .95, .5), a *= .22 + .50 * r * r;
  else o = vec4(.10, .42, .7, .5), a *= .25 + .55 * r;
  o.a = a;
}`;
