/**
 * THE GLASS HALF OF LIQUID GLASS: real optics on a picture of the page.
 *
 * The npm package bends its backdrop with an SVG displacement map, which is
 * the thin-lens approximation its README writes down: shift each pixel along
 * the slope of the glass above it. Only Chromium will run that filter on what
 * is behind an element. This file keeps the idea and drops the approximation.
 * It has its own copy of the page (page-capture.ts), so it can send actual
 * rays through an actual thickness, in any browser with WebGL2.
 *
 * Five passes, all of them small:
 *
 *   1. FIELD. The body (liquid-glass-body.ts) as a signed distance: the arrow
 *      and the drop it melts into, blended, with nearby beads pulled in by a
 *      smooth minimum, which is what a neck looks like.
 *   2. MEMBRANE. How thick is a puddle of any shape? A soap film pinned to
 *      its outline and blown up from below solves  -laplace(u) = 1,  and the
 *      dome is its square root: exact for a circle (a perfect sphere), and
 *      creaseless for an arrow. Solved coarse to fine in about thirty
 *      tiny passes, with the outline cut to sub-cell accuracy so it never shimmers.
 *   3. SURFACE. That dome with its slope, on a map of the viewport.
 *   4. LIGHT. The caustic, by throwing the light: a mesh of rays per colour
 *      band goes down through the glass and lands on the page. Where the mesh
 *      bunches up it is bright, where it spreads it is dim, and a second copy
 *      that ignores the glass is subtracted, which is the shadow.
 *   5. LOOK. One ray per pixel per wavelength: in through the top, out through
 *      the belly or bounced off it, down to the page and whatever light landed
 *      there. Blue bends more than red, so every letter comes apart at the
 *      edge.
 *
 * Outside the glass the canvas is transparent and only carries light and
 * shade; the words there are always the real ones.
 */
import { pageColorSpace } from "../page-capture";
import {
  ARROW,
  MAX_BEADS,
  NODES,
  PUFF,
  type GlassBody,
} from "./liquid-glass-body";
import { carded, Lull } from "@/scripts/gl-rig";
import { letGo } from "@/scripts/let-go";

/** The membrane's own window, css px, and its finest grid. */
const WINDOW = 512;
const GRID = 256;
const LEVELS = [16, 32, 64, 128, 256];
const SWEEPS = [6, 6, 6, 8, 6];
const BEAD_RAYS = 26;
/** The most colour bands a caustic can be asked for. */
const MAX_BANDS = 12;

export interface Quality {
  /** Wavelengths per pixel. */
  spectrum: number;
  /** Colour bands in the caustic. */
  bands: number;
  /** Rays along one side of the caustic mesh. */
  rays: number;
  dpr: number;
}

export interface Look {
  dark: boolean;
  /** Refractive index at red, and how much more violet gets. */
  ior: number;
  spread: number;
  /** Dome height against a true sphere's. */
  fat: number;
  /** The underside, as a share of the dome. */
  belly: number;
  /** Air between the glass and the page: for the eye, and for the light. */
  lift: number;
  throw: number;
  /** Where the light is going, as a unit vector: down is negative z. */
  sun?: readonly [number, number, number];
  /** The window it comes in by, if that is on screen: left, top, wide, high. */
  pane?: readonly [number, number, number, number];
  /** How much of its colour is the lime it has drunk. */
  lime?: number;
  /** What is in the picture and not on the page: small, and on blank paper. */
  marks?: ReadonlyArray<{ x: number; y: number }>;
}

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/* Everything offscreen is y-down, row zero at the top, like the page. Only the
   last pass turns it over. */
const QUAD_VS = `${HEAD}
uniform vec4 uRect;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(mix(uRect.xy, uRect.zw, c) * 2.0 - 1.0, 0.0, 1.0);
}`;

const FIELD_FS = `${HEAD}
uniform vec2 uOrigin;
uniform float uCell;
uniform vec3 uNode[${NODES}];
uniform vec3 uBead[${MAX_BEADS}];
uniform int uBeads;
uniform vec3 uArrow;
uniform vec2 uLean;
uniform vec2 uLag;
uniform float uMelt;
uniform vec3 uSlosh;
uniform sampler2D uCoarse;
uniform int uFrom;
out vec2 o;

const vec2 A[${ARROW.length}] = vec2[](${ARROW.map(([x, y]) => `vec2(${x.toFixed(1)},${y.toFixed(1)})`).join(",")});

float smin(float a, float b, float k){
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float arrow(vec2 p){
  float d = 1e9, s = 1.0;
  for (int i = 0, j = ${ARROW.length - 1}; i < ${ARROW.length}; j = i, i++){
    vec2 e = A[j] - A[i], w = p - A[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= A[i].y, p.y < A[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
/* Two circles and the straight sides that touch both: no kink where the tail
   leaves the head. (Inigo Quilez's round cone, MIT.) */
float link(vec2 p, vec3 a, vec3 b){
  vec2 ba = b.xy - a.xy, pa = p - a.xy;
  float l2 = dot(ba, ba), rr = a.z - b.z, a2 = l2 - rr * rr;
  if (a2 <= 0.01) return rr > 0.0 ? length(pa) - a.z : length(p - b.xy) - b.z;
  float y = dot(pa, ba), z = y - l2;
  vec2 q = pa * l2 - ba * y;
  float x2 = dot(q, q), y2 = y * y * l2, z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) / l2 - b.z;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) / l2 - a.z;
  return (sqrt(x2 * a2 / l2) + y * rr) / l2 - a.z;
}
float field(vec2 p){
  vec2 q = p - uNode[0].xy;
  q = vec2(dot(q, uSlosh.yz), dot(q, vec2(-uSlosh.z, uSlosh.y)));
  q *= vec2(1.0 / (1.0 + uSlosh.x), 1.0 + uSlosh.x);
  q = uNode[0].xy + q.x * uSlosh.yz + q.y * vec2(-uSlosh.z, uSlosh.y);

  float drop = 1e9;
  for (int i = 1; i < ${NODES}; i++)
    drop = smin(drop, link(q, uNode[i - 1], uNode[i]), 5.0);

  float s = uArrow.z;
  vec2 r = q - uArrow.xy;
  for (int i = 0; i < 2; i++){
    float w = clamp(dot(r, r) / (900.0 * s * s), 0.0, 1.2);
    r = q - uArrow.xy - uLag * w;
  }
  r = vec2(dot(r, uLean), dot(r, vec2(-uLean.y, uLean.x)));
  float d = mix(arrow(r / s) * s - ${PUFF.toFixed(1)} * min(1.0, s / 3.0), drop, uMelt);

  for (int i = 0; i < uBeads; i++){
    vec3 b = uBead[i];
    d = smin(d, length(p - b.xy) - b.z, clamp(b.z * 1.3, 3.0, 22.0));
  }
  return d;
}
void main(){
  vec2 ij = gl_FragCoord.xy;
  float d = field(uOrigin + ij * uCell);
  float u = 0.0;
  if (uFrom > 0 && d < 0.0){
    vec2 g = ij * 0.5 - 0.5;
    ivec2 i = ivec2(floor(g));
    vec2 f = fract(g);
    ivec2 m = ivec2(uFrom - 1);
    float a = texelFetch(uCoarse, clamp(i, ivec2(0), m), 0).x;
    float b = texelFetch(uCoarse, clamp(i + ivec2(1, 0), ivec2(0), m), 0).x;
    float c = texelFetch(uCoarse, clamp(i + ivec2(0, 1), ivec2(0), m), 0).x;
    float e = texelFetch(uCoarse, clamp(i + 1, ivec2(0), m), 0).x;
    u = mix(mix(a, b, f.x), mix(c, e, f.x), f.y);
  }
  o = vec2(u, d);
}`;

/* One Jacobi sweep. Where a neighbour is outside, the outline crosses the gap
   somewhere, and theta is where: pinning the film there instead of at the
   neighbour's centre is the difference between a smooth rim and a staircase. */
const SWEEP_FS = `${HEAD}
uniform sampler2D uFilm;
uniform float uCell;
out vec2 o;
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(uFilm, 0) - 1;
  vec2 c = texelFetch(uFilm, at, 0).xy;
  if (c.y >= 0.0){ o = vec2(0.0, c.y); return; }
  float sum = uCell * uCell, den = 0.0;
  for (int i = 0; i < 4; i++){
    ivec2 d = i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1);
    vec2 n = texelFetch(uFilm, clamp(at + d, ivec2(0), top), 0).xy;
    if (n.y < 0.0){ sum += n.x; den += 1.0; }
    else den += 1.0 / clamp(c.y / (c.y - n.y), 0.08, 1.0);
  }
  o = vec2(sum / den, c.y);
}`;

/* Carry the slope a couple of cells past the outline, so interpolating across
   the rim has something true on both sides of it. */
const SPILL_FS = `${HEAD}
uniform sampler2D uFilm;
out vec2 o;
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(uFilm, 0) - 1;
  vec2 c = texelFetch(uFilm, at, 0).xy;
  if (c.y >= 0.0 && c.x == 0.0){
    float u = 0.0, d = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
      vec2 n = texelFetch(uFilm, clamp(at + ivec2(x, y), ivec2(0), top), 0).xy;
      if (n.x != 0.0){ u += abs(n.x); d += abs(n.y); }
    }
    if (d > 0.0) c.x = -c.y * u / d;
  }
  o = c;
}`;

const SURFACE_FS = `${HEAD}
uniform sampler2D uFilm;
uniform vec2 uOrigin;
uniform float uCell;
uniform float uDetail;
out vec4 o;
vec4 w4(float t){
  float t2 = t * t, t3 = t2 * t;
  return vec4(1.0 - 3.0 * t + 3.0 * t2 - t3, 4.0 - 6.0 * t2 + 3.0 * t3, 1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3, t3) / 6.0;
}
vec4 d4(float t){
  float t2 = t * t;
  return vec4(-1.0 + 2.0 * t - t2, -4.0 * t + 3.0 * t2, 1.0 + 2.0 * t - 3.0 * t2, t2) * 0.5;
}
void main(){
  vec2 g = (gl_FragCoord.xy / uDetail - uOrigin) / uCell - 0.5;
  ivec2 i = ivec2(floor(g));
  vec2 f = fract(g);
  ivec2 top = textureSize(uFilm, 0) - 1;
  vec4 wx = w4(f.x), wy = w4(f.y), dx = d4(f.x), dy = d4(f.y);
  vec2 v = vec2(0.0), s = vec2(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++){
    vec2 c = texelFetch(uFilm, clamp(i + ivec2(x - 1, y - 1), ivec2(0), top), 0).xy;
    v += c * wx[x] * wy[y];
    s += c.x * vec2(dx[x] * wy[y], wx[x] * dy[y]);
  }
  o = vec4(v.x, v.y, s / uCell);
}`;

/* A bead on its own is a circle, and a circle needs no solving. */
const BEAD_FS = `${HEAD}
uniform vec3 uBead;
uniform float uDetail;
out vec4 o;
void main(){
  vec2 q = gl_FragCoord.xy / uDetail - uBead.xy;
  float d = length(q) - uBead.z;
  if (d > 8.0) discard;
  o = vec4((uBead.z * uBead.z - dot(q, q)) * 0.25, d, -q * 0.5);
}`;

/* Shared by the eye and the light: one ray, one wavelength. */
const OPTICS = `
uniform sampler2D uSurf;
uniform vec2 uView;
uniform float uFat;
uniform float uBelly;
vec4 surf(vec2 p){ return textureLod(uSurf, p / uView, 0.0); }
float dome(vec4 s){ return uFat * sqrt(max(4.0 * s.x, 0.0)); }
vec3 topside(vec4 s){
  return normalize(vec3(-2.0 * uFat * s.zw, sqrt(max(4.0 * s.x, 0.0)) + 1e-3));
}
vec3 underside(vec4 s){
  return normalize(vec3(2.0 * uBelly * uFat * s.zw, sqrt(max(4.0 * s.x, 0.0)) + 1e-3));
}
/* In at (p, dome) along I. Leaves the direction it comes out in and how much
   glass it went through; returns where it left. Up to one bounce: light that
   cannot get out through the belly goes round the rim instead, and that ring
   is most of what makes glass look like glass. */
vec3 through(vec2 p, vec4 s, vec3 I, float ior, out vec3 way, out float path){
  vec3 at = vec3(p, dome(s));
  vec3 d = refract(I, topside(s), 1.0 / ior);
  float t = (1.0 + uBelly) * at.z / max(-d.z, 0.08);
  vec4 q = s;
  for (int i = 0; i < 4; i++){
    q = surf(at.xy + d.xy * t);
    t = mix(t, (at.z + uBelly * dome(q)) / max(-d.z, 0.08), 0.85);
  }
  path = t;
  at += d * t;
  vec3 n = underside(q);
  way = refract(d, n, ior);
  if (dot(way, way) < 0.5){
    vec3 r = reflect(d, n);
    float hop = max(dome(q), 2.0) * 0.9 / max(abs(r.z), 0.35);
    at += r * hop;
    path += hop;
    vec4 e = surf(at.xy);
    vec3 m = topside(e);
    way = refract(r, -m, ior);
    if (dot(way, way) < 0.5) way = reflect(r, -m);
  }
  return at;
}`;

const LIGHT_VS = `${HEAD}
${OPTICS}
layout(location=0) in vec2 aCell;
uniform vec4 uBox[${MAX_BEADS + 1}];
uniform int uBands;
uniform vec3 uSun;
uniform float uThrow;
uniform float uIor;
uniform float uSpread;
uniform vec3 uBand[${MAX_BANDS}];
uniform vec3 uTint;
uniform float uRays;
uniform float uFling;
out vec2 vStraight;
out vec4 vLight;
out float vDry;
void main(){
  int box = gl_InstanceID / (uBands + 1);
  int band = gl_InstanceID % (uBands + 1);
  vec4 b = uBox[box];
  vec2 p = mix(b.xy, b.zw, aCell);
  vec4 s = surf(p);
  float cell = max(b.z - b.x, b.w - b.y) / uRays;
  /* The mesh is square and the glass is not. A vertex near the outline is
     pulled onto it, so the shadow has the glass's edge and not the grid's. */
  bool rim = abs(s.y) < cell * 0.8;
  if (rim){
    p += normalize(s.zw + 1e-5) * s.y;
    s = surf(p);
    s.x = 0.0;
  }
  vDry = !rim && s.x <= 0.0 ? 1.0 : 0.0;
  vec2 k = uSun.xy / -uSun.z;
  /* Where this ray was going before there was glass in the way. */
  vec2 land = p + k * (dome(s) + uThrow);
  vStraight = land;
  vLight = vec4(0.0, 0.0, 0.0, 1.0);
  if (band < uBands){
    vLight = vec4(uBand[band], 0.0);
    vec3 n = topside(s);
    float ior = uIor + uSpread * (float(band) + 0.5) / float(uBands);
    vec3 way; float path;
    vec3 at = through(p, s, uSun, ior, way, path);
    float down = max(-way.z, 0.0);
    vec2 hit = at.xy + way.xy * (at.z + uThrow) / max(down, 0.3);
    float facing = dot(-uSun, n);
    /* Facets turned away from the sun catch none of it. Neither, here, do the
       last few pixels of the rim: they fling light right across the page in
       single stray rays, and a mesh this coarse can only draw those as dotted
       lines. */
    vLight *= smoothstep(0.0, 0.12, facing) * smoothstep(0.08, 0.34, n.z)
      * (0.98 - 0.98 * pow(1.0 - clamp(facing, 0.0, 1.0), 5.0))
      * smoothstep(0.45, 0.72, down) * smoothstep(uFling, uFling * 0.5, length(hit - land));
    vLight.rgb *= exp(-uTint * path);
    land = rim ? land : hit;
    if (rim) vLight = vec4(0.0);
  }
  gl_Position = vec4(land / uView * 2.0 - 1.0, 0.0, 1.0);
}`;

/* How much light a landing triangle was carrying, over how much page it landed
   on. Both are areas, so nothing is made up: what the caustic gains is what
   the shadow is missing. The shadow is the straight copy, kept in alpha so it
   can be softened on its own, and only the side facing the sun casts it. */
const LIGHT_FS = `${HEAD}
in vec2 vStraight;
in vec4 vLight;
in float vDry;
uniform float uDetail;
out vec4 o;
void main(){
  if (vDry > 0.001) discard;
  vec2 a = dFdx(vStraight), b = dFdy(vStraight);
  float bunched = abs(a.x * b.y - a.y * b.x) * uDetail * uDetail;
  o = vec4(vLight.rgb * min(bunched, 40.0), vLight.a * float(gl_FrontFacing));
}`;

const look = (n: number): string => `${HEAD}
${OPTICS}
uniform sampler2D uPage;
uniform sampler2D uLight;
uniform float uDpr;
uniform float uLift;
uniform float uIor;
uniform float uSpread;
uniform vec3 uTint;
uniform vec3 uGlow;
uniform float uDark;
uniform float uLime;
uniform vec3 uMark[3];
uniform float uTime;
uniform vec2 uGaze;
uniform vec3 uSun;
uniform vec4 uPane;
out vec4 o;

vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 enc(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

/* Light over one keeps its hue. White paper cannot get brighter, so a
   coloured excess has to be shown by what is missing from the others. */
vec3 tone(vec3 c){
  float m = max(c.r, max(c.g, c.b));
  return m > 1.0 ? mix(min(c, 1.0), c / m, 0.82) : c;
}
/* White paper shows clear glass as grey, and grey is all it shows. So by day
   the glass is dichroic: a film that lets one colour through here and another
   an inch away, drifting, and stains the paper under it with the same ones. */
vec3 dye(vec2 p, float k){
  vec3 film = 0.5 + 0.5 * cos(6.28318 * (k + p.x * 0.0052 + p.y * 0.0067 - uTime * 0.05 + vec3(0.0, 0.33, 0.67)));
  return mix(film, vec3(0.66, 1.0, 0.1), uLime);
}
vec3 shadow(vec2 p, float a){
  return clamp(a, 0.0, 1.0) * mix(0.1 + 0.5 * (1.0 - dye(p - vec2(24.0, 30.0), 0.0)), vec3(0.1), uDark);
}
/* By night there is no paper to stain and no shadow to see: a black page only
   shows what is thrown at it. So what lands there is the light itself, wide
   and soft, round the bright threads it was focused into. */
vec3 stain(vec2 p, float soft){
  vec2 q = p / uView, e = exp2(soft) * 0.6 / uView;
  vec3 a = (textureLod(uLight, q + e, soft).rgb + textureLod(uLight, q - e, soft).rgb
    + textureLod(uLight, q + e * vec2(1.0, -1.0), soft).rgb + textureLod(uLight, q + e * vec2(-1.0, 1.0), soft).rgb) * 0.25;
  return uDark * 0.055 * min(a, 2.0);
}
vec3 fall(vec2 p, float away){
  vec2 q = p / uView, e = 1.0 / uView;
  /* The further light is thrown the softer it lands. It also has to be: out
     there the mesh is stretched into threads thinner than a pixel, and drawn
     sharp they come out as dotted lines. */
  float soft = (mix(2.7, 1.5, uDark) * smoothstep(9.0, 60.0, away) + 0.4 * uDark);
  e *= exp2(soft);
  vec3 l = textureLod(uLight, q, soft).rgb * 0.4;
  l += textureLod(uLight, q + e * vec2(1.0, 0.4), soft).rgb * 0.15;
  l += textureLod(uLight, q + e * vec2(-1.0, -0.4), soft).rgb * 0.15;
  l += textureLod(uLight, q + e * vec2(-0.4, 1.0), soft).rgb * 0.15;
  l += textureLod(uLight, q + e * vec2(0.4, -1.0), soft).rgb * 0.15;
  e = 1.0 / uView;
  /* The sun is not a point, so the shadow has a soft edge and the bright
     parts have a little air around them. */
  e *= 3.0;
  vec4 far = (textureLod(uLight, q + e, 2.4) + textureLod(uLight, q - e, 2.4)
    + textureLod(uLight, q + e * vec2(1.0, -1.0), 2.4) + textureLod(uLight, q + e * vec2(-1.0, 1.0), 2.4)) * 0.25;
  vec3 wide = textureLod(uLight, q, 4.2).rgb;
  vec3 shade = shadow(p, far.a);
  return max(vec3(0.0), 1.0 - shade + (l * 0.86 + far.rgb * 0.1 + wide * 0.12) * mix(0.62, 1.3, uDark));
}
/* The same, asked for once per wavelength, where the glass blurs it anyway. */
vec3 fallen(vec2 p){
  vec2 q = p / uView;
  vec4 l = textureLod(uLight, q, 0.8), far = textureLod(uLight, q, 3.0);
  vec3 shade = shadow(p, far.a);
  return max(vec3(0.0), 1.0 - shade + (l.rgb * 0.92 + far.rgb * 0.16) * mix(0.62, 1.3, uDark));
}
/* On a black page it is only the gathered light that shows. Counting the thin
   light between the threads as well is what fog looks like. */
vec3 lit(vec3 paper, vec3 l){
  vec3 x = max(l - 1.0, 0.0);
  return paper * l + uGlow * x * x / (x + 0.55) * 1.25;
}

/* The room the glass is standing in. A window up and to the left, a long lamp
   on the right, and coloured walls that only show where the glass turns away
   from you. */
float pane(vec2 p, vec2 c, vec2 h, float soft){
  vec2 d = abs(p - c) - h;
  return smoothstep(soft, -soft, max(d.x, d.y));
}
vec3 room(vec3 d){
  float up = clamp(d.z, 0.0, 1.0);
  float side = 1.0 - up;
  float a = atan(d.y, d.x);
  vec3 wall = 0.5 + 0.5 * cos(a + vec3(0.2, 2.1, 4.4));
  wall = mix(vec3(0.85), wall * wall * 1.7, 0.9);
  vec3 c = mix(vec3(0.05, 0.055, 0.07), wall * mix(0.7, 1.05, uDark), smoothstep(0.25, 0.95, side));
  vec2 q = d.xy / max(d.z, 0.12) - uGaze;
  if (uDark > 0.5){
    /* By night the one bright thing is the window the light comes in by, so
       that is what shines in the glass, on the side it is really on. */
    vec2 to = -normalize(uSun.xy);
    vec2 f = vec2(dot(q, vec2(-to.y, to.x)), dot(q, to) - 0.86);
    /* And it is that window, moon and all, off the same picture of the page. */
    float w = pane(f, vec2(0.0), vec2(0.36, 0.25), 0.02);
    vec2 at = vec2(0.5) + vec2(-f.x / 0.72, f.y / 0.5);
    vec3 sky = uPane.z > 0.0
      ? textureLod(uPage, (uPane.xy + clamp(at, 0.02, 0.98) * uPane.zw) / uView, 1.0).rgb * 95.0
      : vec3(9.0, 12.0, 19.0) * (0.3 + 0.7 * (1.0 - at.y));
    c += w * min(sky, vec3(40.0));
    return c;
  }
  float win = pane(q, vec2(-0.62, -0.78), vec2(0.3, 0.25), 0.03);
  win *= 1.0 - 0.75 * pane(q, vec2(-0.62, -0.78), vec2(0.016, 0.4), 0.012);
  win *= 1.0 - 0.75 * pane(q, vec2(-0.62, -0.78), vec2(0.5, 0.014), 0.012);
  c += win * vec3(5.2, 5.0, 4.7);
  c += pane(q, vec2(1.5, 0.75), vec2(0.07, 0.95), 0.06) * vec3(1.6, 2.1, 2.9);
  return c;
}
vec3 spectrum(float t){
  vec3 x = (vec3(t) - vec3(0.1, 0.5, 0.9)) / vec3(0.3, 0.24, 0.3);
  return exp(-x * x);
}
/* The page as it is without the glass. What is hidden is only in the picture,
   so there it is the paper to either side, whichever has no word on it. */
vec3 plain(vec2 p, vec3 bare){
  for (int i = 0; i < 3; i++){
    if (uMark[i].z < 0.5 || distance(p, uMark[i].xy) > 18.0) continue;
    vec3 a = textureLod(uPage, vec2(uMark[i].x - 18.0, p.y) / uView, 0.0).rgb;
    vec3 b = textureLod(uPage, vec2(uMark[i].x + 18.0, p.y) / uView, 0.0).rgb;
    return mix(max(a, b), min(a, b), uDark);
  }
  return bare;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x / uDpr, uView.y - gl_FragCoord.y / uDpr);
  vec4 s = surf(p);
  float cover = clamp(0.5 - s.y * uDpr * 0.9, 0.0, 1.0);

  /* Outside: whatever the light did to the page, written as something to
     multiply the real page by and something to add to it. */
  vec3 bare = textureLod(uPage, p / uView, 0.0).rgb;
  vec3 l = fall(p, s.y);
  vec3 dyed = stain(p, 4.2);
  /* The light it throws picks out what is hidden before the glass gets there. */
  vec3 real = plain(p, bare);
  vec3 off = abs(l - 1.0);
  float hint = min(0.55, max(dyed.r, max(dyed.g, dyed.b)) * 7.0 + max(off.r, max(off.g, off.b)) * 0.6);
  vec3 seen = enc(real);
  vec3 want = enc(tone(lit(mix(real, bare, hint), l) + dyed));
  vec3 ratio = want / max(seen, vec3(1.0 / 255.0));
  float keep = clamp(min(ratio.r, min(ratio.g, ratio.b)), 0.0, 1.0);
  /* Never more colour than alpha. Light added at no alpha is a thing the maths
     allows and the browser throws away, and on a black page that was all of it. */
  vec3 gain = (want - seen) / max(1.0 - seen, vec3(1.0 / 255.0));
  float held = clamp(max(1.0 - keep, max(gain.r, max(gain.g, gain.b))), 0.0, 1.0);
  vec4 around = vec4(max(want - seen * (1.0 - held), 0.0), held);
  if (all(lessThan(abs(l - 1.0) + dyed * 9.0, vec3(0.004)))) around = vec4(0.0);

  /* How fast the page rushes past under this pixel, asked once, of the middle
     of the spectrum, so shrunken text blurs instead of sparkling. */
  vec3 way; float path;
  vec3 at = through(p, s, vec3(0.0, 0.0, -1.0), uIor + uSpread * 0.5, way, path);
  vec2 mid = at.xy + way.xy * (at.z + uLift) / max(-way.z, 0.16);
  vec2 gx = dFdx(mid), gy = dFdy(mid);
  float lod = clamp(log2(max(length(gx), length(gy)) * uDpr) - 0.4, 0.0, 5.0);

  if (cover <= 0.0){ o = around; return; }

  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0), all_ = vec3(0.0);
  for (int i = 0; i < ${n}; i++){
    float t = (float(i) + grain) / float(${n});
    vec3 w = spectrum(t);
    at = through(p, s, vec3(0.0, 0.0, -1.0), uIor + uSpread * t, way, path);
    float down = -way.z;
    vec2 hit = at.xy + way.xy * (at.z + uLift) / max(down, 0.16);
    vec3 c = room(vec3(way.xy, abs(way.z)));
    if (down > 0.05){
      vec3 under = lit(textureLod(uPage, hit / uView, lod).rgb, fallen(hit)) + stain(hit, 3.0);
      c = mix(c, under, smoothstep(0.05, 0.3, down));
    }
    sum += w * c * exp(-uTint * path);
    all_ += w;
  }
  vec3 inside = sum / all_;

  vec3 n = topside(s);
  float face = clamp(n.z, 0.0, 1.0);
  inside *= mix(vec3(1.0), 0.3 + 0.7 * dye(p, 0.7 * (1.0 - face)),
    (1.0 - uDark) * mix(0.42, 0.85, smoothstep(0.0, 0.55, 1.0 - face)));
  /* What it has drunk is lit from in there, and thickest in the middle. */
  inside += uDark * uLime * vec3(0.06, 0.125, 0.002) * (0.35 + 0.65 * face);
  /* Light that comes in by the near side gathers along the far one, and comes
     apart on the way. This is the edge that glows. */
  float far = dot(normalize(s.zw + 1e-5), -normalize(uSun.xy));
  float brink = pow(1.0 - face, 2.6);
  inside += uDark * brink * (smoothstep(0.1, 1.0, far) * 1.5 + 0.16)
    * (0.35 + 0.65 * spectrum(clamp(1.15 - (1.0 - face) * 1.1, 0.0, 1.0)) * 1.8);
  float fres = 0.035 + 0.965 * pow(1.0 - face, 5.0);
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  vec2 low = p + r.xy * (dome(s) + uLift) / max(-r.z, 0.25);
  vec3 mirror = mix(lit(textureLod(uPage, low / uView, 1.5).rgb, fallen(low)),
    room(vec3(r.xy, max(r.z, 0.0))), smoothstep(-0.45, 0.1, r.z));
  /* A film a few hundred nanometres thick, thinner where the glass is
     steeper. It only tints what is already being reflected. */
  float film = mix(1.6, 4.4, face) + 0.35 * sin(p.x * 0.013 + uTime) * cos(p.y * 0.017);
  vec3 oil = 0.5 + 0.5 * cos(6.28318 * (film * vec3(1.0, 1.18, 1.42)));
  mirror *= mix(vec3(1.0), oil * 1.7, 0.55);
  inside = mix(inside, mirror, clamp(fres * 1.25, 0.0, 1.0));

  vec3 glass = enc(tone(inside)) + (grain - 0.5) / 255.0;
  o = mix(around, vec4(glass, 1.0), cover);
}`;

interface Program {
  p: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}
interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

export interface Lens {
  /** A new picture of the page: opaque, viewport-sized. */
  page: (picture: HTMLCanvasElement) => void;
  size: (w: number, h: number) => void;
  look: Look;
  /** One frame. Scroll is subtracted here; everything above is in document
   *  coordinates. */
  draw: (body: GlassBody, sx: number, sy: number, time: number) => void;
  /** For a new size while it is being drawn. */
  lull: Lull;
  /** Resolves when the GPU has caught up with everything asked so far. */
  settled: () => Promise<void>;
  /** The GPU can be taken away at any moment, and is, from idle tabs. */
  lost: () => boolean;
  dispose: () => void;
}

/**
 * Null when this browser cannot do it, and the caller does without.
 *
 * It is a promise because of the compiler. Seven programs keep a driver busy
 * for a while the first time a machine meets them, and the obvious way to
 * ask "did that work?" stops the page until the answer is yes. So the page is
 * never made to wait: the question asked is "are you finished?", now and then.
 */
export async function createLens(
  canvas: HTMLCanvasElement,
  q: Quality,
  settings: Look,
): Promise<Lens | null> {
  const gl = carded(canvas, {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return null;
  const full = gl.getExtension("EXT_color_buffer_float");
  if (!full && !gl.getExtension("EXT_color_buffer_half_float")) {
    letGo(gl);
    return null;
  }
  const space = pageColorSpace();
  if ("drawingBufferColorSpace" in gl) gl.drawingBufferColorSpace = space;
  if ("unpackColorSpace" in gl) gl.unpackColorSpace = space;

  const programs: WebGLProgram[] = [];
  let broken = false;
  const build = (vs: string, fs: string): Program => {
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type);
      if (!s) {
        broken = true;
        continue;
      }
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    programs.push(p);
    const where = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      at: (name) => {
        let l = where.get(name);
        if (l === undefined)
          where.set(name, (l = gl.getUniformLocation(p, name)));
        return l;
      },
    };
  };
  /* Before anything links, or the first "are you done" stops the page. */
  const patient = gl.getExtension("KHR_parallel_shader_compile");
  const field = build(QUAD_VS, FIELD_FS);
  const sweep = build(QUAD_VS, SWEEP_FS);
  const spill = build(QUAD_VS, SPILL_FS);
  const surface = build(QUAD_VS, SURFACE_FS);
  const bead = build(QUAD_VS, BEAD_FS);
  const light = build(LIGHT_VS, LIGHT_FS);
  const eye = build(QUAD_VS, look(q.spectrum));
  gl.flush();
  const beat = (): Promise<void> => new Promise((ok) => setTimeout(ok, 8));
  for (const p of programs) {
    /* Without the extension there is only the blunt question, so at least it
       is asked one program at a time with room to breathe between. */
    if (!patient) await beat();
    else
      while (
        !gl.isContextLost() &&
        !gl.getProgramParameter(p, patient.COMPLETION_STATUS_KHR)
      )
        await beat();
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      broken = true;
      if (import.meta.env.DEV)
        for (const s of gl.getAttachedShaders(p) ?? [])
          console.error(gl.getShaderInfoLog(s), gl.getProgramInfoLog(p));
    }
    /* The first question about a program's inputs is a round trip, and asked
       mid-frame it waits behind everything drawn so far. Ask while it is
       quiet. */
    gl.getUniformLocation(p, "uView");
  }
  if (broken) {
    letGo(gl);
    return null;
  }

  const textures: WebGLTexture[] = [];
  const texture = (filter: number): WebGLTexture => {
    const t = gl.createTexture();
    textures.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (
    w: number,
    h: number,
    format: number,
    filter: number,
    levels = 1,
  ): Target => {
    const tex = texture(filter);
    if (levels > 1)
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    return { tex, fbo };
  };
  const film = LEVELS.map((n) => {
    const f = full ? gl.RG32F : gl.RG16F;
    return [target(n, n, f, gl.NEAREST), target(n, n, f, gl.NEAREST)];
  });

  /* The caustic's two meshes: a fine one for the body, a small one for beads. */
  const mesh = (n: number): { vao: WebGLVertexArrayObject; count: number } => {
    const v = new Float32Array((n + 1) * (n + 1) * 2);
    for (let y = 0, i = 0; y <= n; y++)
      for (let x = 0; x <= n; x++) {
        v[i++] = x / n;
        v[i++] = y / n;
      }
    const e = new Uint16Array(n * n * 6);
    for (let y = 0, i = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = y * (n + 1) + x;
        e.set([a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1], i);
        i += 6;
      }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, e, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: e.length };
  };
  const bodyMesh = mesh(q.rays);
  const beadMesh = mesh(BEAD_RAYS);
  const bare = gl.createVertexArray();

  /* The caustic's palette: the same curves the eye uses, scaled so the bands
     add up to white and clear glass casts no colour of its own. */
  const bands = new Float32Array(MAX_BANDS * 3);
  {
    const sum = [0, 0, 0];
    for (let i = 0; i < q.bands; i++) {
      const t = (i + 0.5) / q.bands;
      [0.1, 0.5, 0.9].forEach((c, k) => {
        const w = Math.exp(-(((t - c) / (k === 1 ? 0.24 : 0.3)) ** 2));
        bands[i * 3 + k] = w;
        sum[k] += w;
      });
    }
    for (let i = 0; i < q.bands * 3; i++) bands[i] /= sum[i % 3];
  }

  let vw = 1;
  let vh = 1;
  let dpr = 1;
  /** Texels per css px on the surface and light maps. */
  const DETAIL = 1;
  let surf: Target | undefined;
  let fell: Target | undefined;
  let paper: WebGLTexture | undefined;
  const drop = (t?: Target): void => {
    if (!t) return;
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  };

  const size = (w: number, h: number): void => {
    dpr = Math.min(devicePixelRatio || 1, q.dpr);
    vw = Math.max(1, w);
    vh = Math.max(1, h);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    drop(surf);
    drop(fell);
    const [sw, sh] = [Math.ceil(vw * DETAIL), Math.ceil(vh * DETAIL)];
    surf = target(sw, sh, gl.RGBA16F, gl.LINEAR);
    const levels = Math.min(6, Math.floor(Math.log2(Math.max(sw, sh))) + 1);
    fell = target(sw, sh, gl.RGBA16F, gl.LINEAR, levels);
  };

  const page = (picture: HTMLCanvasElement): void => {
    if (paper) gl.deleteTexture(paper);
    paper = texture(gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.SRGB8_ALPHA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      picture,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  const bind = (unit: number, tex: WebGLTexture): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  };
  const quad = (p: Program, a = 0, b = 0, c = 1, d = 1): void => {
    gl.uniform4f(p.at("uRect"), a, b, c, d);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const nodes = new Float32Array(NODES * 3);
  const near = new Float32Array(MAX_BEADS * 3);
  const boxes = new Float32Array((MAX_BEADS + 1) * 4);

  const draw = (
    body: GlassBody,
    sx: number,
    sy: number,
    time: number,
  ): void => {
    if (!surf || !fell || !paper) return;
    const L = lens.look;
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(bare);

    /* --- where everything is --- */
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const reach = (x: number, y: number, r: number): void => {
      x0 = Math.min(x0, x - r);
      y0 = Math.min(y0, y - r);
      x1 = Math.max(x1, x + r);
      y1 = Math.max(y1, y + r);
    };
    let mx = 0;
    let my = 0;
    const [hx, hy] = body.hang;
    for (let i = 0; i < NODES; i++) {
      nodes[i * 3] = body.x[i] + hx - sx;
      nodes[i * 3 + 1] = body.y[i] + hy - sy;
      nodes[i * 3 + 2] = body.radius[i];
      mx += body.x[i] / NODES;
      my += body.y[i] / NODES;
      reach(nodes[i * 3], nodes[i * 3 + 1], body.radius[i] * 1.35 + 8);
    }
    const tx = body.x[0];
    const ty = body.y[0];
    const k = body.scale;
    if (body.melt < 0.98)
      for (const [ax, ay] of ARROW)
        reach(tx - sx + ax * k, ty - sy + ay * k, 26);
    /* A slosh stretches everything away from the head. */
    const sway = Math.abs(body.slosh) * Math.max(x1 - x0, y1 - y0);
    x0 -= sway;
    y0 -= sway;
    x1 += sway;
    y1 += sway;
    const cell = WINDOW / GRID;
    const snap = (v: number): number => Math.round(v / 32) * 32;
    const ox = snap((x0 + x1) / 2) - WINDOW / 2;
    const oy = snap((y0 + y1) / 2) - WINDOW / 2;
    const alone: [number, number, number][] = [];
    let n = 0;
    for (const b of body.beads) {
      const bx = b.x - sx;
      const by = b.y - sy;
      const m = b.r + 14;
      if (
        bx - m > ox &&
        bx + m < ox + WINDOW &&
        by - m > oy &&
        by + m < oy + WINDOW
      ) {
        near.set([bx, by, b.r], n++ * 3);
        reach(bx, by, m);
      } else if (bx > -80 && by > -80 && bx < vw + 80 && by < vh + 80)
        alone.push([bx, by, b.r]);
    }
    x0 = Math.max(x0, ox);
    y0 = Math.max(y0, oy);
    x1 = Math.min(x1, ox + WINDOW);
    y1 = Math.min(y1, oy + WINDOW);

    /* --- 1 and 2: the outline, and the film blown up from it --- */
    const lag = [mx - body.x[0], my - body.y[0]];
    LEVELS.forEach((g, i) => {
      gl.viewport(0, 0, g, g);
      const c = WINDOW / g;
      let [front, back] = film[i];
      gl.useProgram(field.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, front.fbo);
      gl.uniform2f(field.at("uOrigin"), ox, oy);
      gl.uniform1f(field.at("uCell"), c);
      gl.uniform3fv(field.at("uNode[0]"), nodes);
      gl.uniform3fv(field.at("uBead[0]"), near);
      gl.uniform1i(field.at("uBeads"), n);
      gl.uniform3f(field.at("uArrow"), tx - sx, ty - sy, Math.max(0.2, k));
      gl.uniform2f(field.at("uLean"), Math.cos(body.lean), Math.sin(body.lean));
      gl.uniform2f(field.at("uLag"), lag[0] * 1.5, lag[1] * 1.5);
      gl.uniform1f(field.at("uMelt"), body.melt);
      gl.uniform3f(
        field.at("uSlosh"),
        body.slosh,
        Math.cos(body.sloshAngle),
        Math.sin(body.sloshAngle),
      );
      gl.uniform1i(field.at("uFrom"), i ? LEVELS[i - 1] : 0);
      bind(0, film[Math.max(0, i - 1)][i ? 0 : 1].tex);
      gl.uniform1i(field.at("uCoarse"), 0);
      quad(field);
      gl.useProgram(sweep.p);
      gl.uniform1f(sweep.at("uCell"), c);
      gl.uniform1i(sweep.at("uFilm"), 0);
      /* An even number of sweeps, so the answer ends where it began. */
      for (let s = 0; s < SWEEPS[i]; s++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, back.fbo);
        /* Nothing in there is worth fetching back before it is painted over. */
        gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]);
        bind(0, front.tex);
        quad(sweep);
        [front, back] = [back, front];
      }
    });
    {
      let [front, back] = film[LEVELS.length - 1];
      gl.useProgram(spill.p);
      gl.uniform1i(spill.at("uFilm"), 0);
      for (let i = 0; i < 2; i++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, back.fbo);
        bind(0, front.tex);
        quad(spill);
        [front, back] = [back, front];
      }
    }

    /* --- 3: the surface, on the viewport's own map --- */
    gl.bindFramebuffer(gl.FRAMEBUFFER, surf.fbo);
    gl.viewport(0, 0, Math.ceil(vw * DETAIL), Math.ceil(vh * DETAIL));
    gl.clearColor(0, 500, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(surface.p);
    bind(0, film[LEVELS.length - 1][0].tex);
    gl.uniform1i(surface.at("uFilm"), 0);
    gl.uniform2f(surface.at("uOrigin"), ox, oy);
    gl.uniform1f(surface.at("uCell"), cell);
    gl.uniform1f(surface.at("uDetail"), DETAIL);
    quad(surface, x0 / vw, y0 / vh, x1 / vw, y1 / vh);
    gl.useProgram(bead.p);
    gl.uniform1f(bead.at("uDetail"), DETAIL);
    for (const [bx, by, r] of alone) {
      gl.uniform3f(bead.at("uBead"), bx, by, r);
      const m = r + 9;
      quad(bead, (bx - m) / vw, (by - m) / vh, (bx + m) / vw, (by + m) / vh);
    }

    /* --- 4: the light --- */
    const sun = L.sun ?? [0.4, 0.5, -0.768];
    const fat = L.fat * (1 + body.heave * 0.9);
    const optics = (p: Program): void => {
      bind(0, surf!.tex);
      gl.uniform1i(p.at("uSurf"), 0);
      gl.uniform2f(p.at("uView"), vw, vh);
      gl.uniform1f(p.at("uFat"), fat);
      gl.uniform1f(p.at("uBelly"), L.belly);
      gl.uniform1f(p.at("uIor"), L.ior);
      gl.uniform1f(p.at("uSpread"), L.spread);
      if (L.dark) gl.uniform3f(p.at("uTint"), 0.0011, 0.0006, 0.0004);
      else gl.uniform3f(p.at("uTint"), 0.0024, 0.0009, 0.0006);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, fell.fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(light.p);
    optics(light);
    gl.uniform1i(light.at("uBands"), q.bands);
    gl.uniform3fv(light.at("uBand[0]"), bands);
    gl.uniform3f(light.at("uSun"), sun[0], sun[1], sun[2]);
    gl.uniform1f(light.at("uFling"), L.dark ? 260 : 165);
    if (L.dark) gl.uniform1f(light.at("uSpread"), L.spread * 3);
    gl.uniform1f(light.at("uThrow"), L.dark ? L.throw * 1.7 : L.throw);
    gl.uniform1f(light.at("uDetail"), DETAIL);
    boxes.set([x0, y0, x1, y1]);
    gl.uniform4fv(light.at("uBox[0]"), boxes);
    gl.uniform1f(light.at("uRays"), q.rays);
    gl.bindVertexArray(bodyMesh.vao);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      bodyMesh.count,
      gl.UNSIGNED_SHORT,
      0,
      q.bands + 1,
    );
    if (alone.length) {
      alone.forEach(([bx, by, r], i) => {
        const m = r + 3;
        boxes.set([bx - m, by - m, bx + m, by + m], i * 4);
        reach(bx, by, m);
      });
      gl.uniform4fv(light.at("uBox[0]"), boxes);
      gl.uniform1f(light.at("uRays"), BEAD_RAYS);
      gl.bindVertexArray(beadMesh.vao);
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        beadMesh.count,
        gl.UNSIGNED_SHORT,
        0,
        alone.length * (q.bands + 1),
      );
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(bare);
    bind(2, fell.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    /* --- 5: the look, only where there is anything to see --- */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(eye.p);
    optics(eye);
    bind(1, paper);
    bind(2, fell.tex);
    gl.uniform1i(eye.at("uPage"), 1);
    gl.uniform1i(eye.at("uLight"), 2);
    gl.uniform1f(eye.at("uDpr"), dpr);
    gl.uniform1f(eye.at("uLift"), L.lift);
    gl.uniform1f(eye.at("uDark"), L.dark ? 1 : 0);
    gl.uniform1f(eye.at("uLime"), L.lime ?? 0);
    const hid = new Float32Array(9);
    for (const [i, m] of (L.marks ?? []).slice(0, 3).entries())
      hid.set([m.x - sx, m.y - sy, 1], i * 3);
    gl.uniform3fv(eye.at("uMark"), hid);
    gl.uniform1f(eye.at("uTime"), time);
    gl.uniform3f(eye.at("uSun"), sun[0], sun[1], sun[2]);
    const [px, py, pw, ph] = L.pane ?? [0, 0, 0, 0];
    gl.uniform4f(eye.at("uPane"), px, py, pw, ph);
    if (L.dark) gl.uniform3f(eye.at("uGlow"), 0.34, 0.34, 0.37);
    else gl.uniform3f(eye.at("uGlow"), 0, 0, 0);
    /* The room stays put while the glass crosses it. */
    gl.uniform2f(
      eye.at("uGaze"),
      ((mx - sx) / vw - 0.5) * -0.5,
      ((my - sy) / vh - 0.5) * -0.4,
    );
    /* Light goes one way, so the picture only has to be long on that side. */
    const S = 260;
    const [w, n_, e, s_] = [-sun[0], -sun[1], sun[0], sun[1]].map((v) =>
      Math.min(S, 60 + Math.max(0, v) * 500),
    );
    quad(
      eye,
      Math.max(0, (x0 - w) / vw),
      1 - Math.min(1, (y1 + s_) / vh),
      Math.min(1, (x1 + e) / vw),
      1 - Math.max(0, (y0 - n_) / vh),
    );
  };

  const lens: Lens = {
    page,
    size,
    look: settings,
    draw,
    lull: new Lull(gl),
    settled: async () => {
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      /* A driver may sit on a fence for ever, so nobody waits for ever: the
         worst that being early costs is one slow frame. */
      const enough = performance.now() + 350;
      while (
        fence &&
        performance.now() < enough &&
        gl.clientWaitSync(fence, gl.SYNC_FLUSH_COMMANDS_BIT, 0) ===
          gl.TIMEOUT_EXPIRED
      )
        await beat();
      gl.deleteSync(fence);
    },
    lost: () => gl.isContextLost(),
    dispose: () => {
      /* The context goes, and every texture, buffer and program with it. */
      canvas.width = canvas.height = 1;
      letGo(gl);
    },
  };
  return lens;
}
