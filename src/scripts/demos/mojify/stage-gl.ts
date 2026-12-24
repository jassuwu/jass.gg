/**
 * THE STAGE'S SHADERS. Five small passes a frame, all but the last two on
 * textures no bigger than the grid of characters:
 *
 *   resolve  the source's cells become the stage's cells: the film is framed,
 *            the iris slides, the lids close, extra petals fall. Everything
 *            after this reads one texture.
 *   springs  offset and velocity per cell, pushed by the cursor and pulled
 *            home. This is what makes the text feel like leaves and not pixels.
 *   glow     the same cells, blurred. A cell texture already is a small
 *            picture of itself, so light in the dark costs nothing.
 *   ground   the dark, arriving as text: at its edge every cell climbs
 *            mojify's own density ramp until it is solid.
 *   glyphs   one quad per inked cell, and one per letter in flight, both cut
 *            from the same distance fields.
 *
 * Lengths are CSS pixels until the last line of a vertex shader, and rows run
 * downward everywhere, so nothing in here has to remember which way is up.
 */
import { linked } from "@/scripts/gl-rig";

/** Glyph slots across the field atlas, its slot size and its spread. */
const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define TAU 6.2831853
#define LUMA vec3(.2126, .7152, .0722)
float hash(vec2 p){
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

const FULL = /* glsl */ `${COMMON}
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

/* How dark it is at a point, 0 to 1: a front that runs out from where the
   reader pressed (speak) or fills the box from its row (whisper), and runs
   back. Shared by the ground, which draws it, and by the letters, which have
   to be readable on whatever is under them. */
const DARK = /* glsl */ `
uniform vec2 uView;
uniform vec4 uBox;      // the region that goes dark, x y w h
uniform vec4 uFront;    // origin x y, reach 0..1, band
uniform float uBoxed;
float darkAt(vec2 p, float n){
  float d;
  if(uBoxed > .5){
    vec2 q = p - uFront.xy;
    vec2 lo = uFront.xy - uBox.xy, hi = uBox.xy + uBox.zw - uFront.xy;
    vec2 e = vec2(q.x < 0. ? -q.x / max(lo.x, 1.) : q.x / max(hi.x, 1.),
                  q.y < 0. ? -q.y / max(lo.y, 1.) : q.y / max(hi.y, 1.));
    if(max(e.x, e.y) > 1.) return 0.;
    d = max(e.x * .55, e.y) * .8 + .2 * length(e) * .7;
  } else {
    vec2 far = max(uFront.xy - uBox.xy, uBox.xy + uBox.zw - uFront.xy);
    d = length(p - uFront.xy) / length(far);
  }
  float w = uFront.w;
  return clamp((uFront.z * (1. + w * 1.6) - d - (n - .5) * w * .6) / w, 0., 1.);
}
`;

/* Sampling the fields. A slot is 48 texels across 1.5 em with 8 of spread;
   \`px\` is device pixels per slot texel, which is what sets the edge. */
const FIELD = /* glsl */ `
uniform sampler2D uField;
vec2 slotUv(float slot, vec2 q){
  vec2 s = vec2(mod(slot, 16.), floor(slot / 16.));
  return (s * 48. + clamp(q * 48., .6, 47.4)) / vec2(textureSize(uField, 0));
}
float field(float slot, vec2 q){ return textureLod(uField, slotUv(slot, q), 0.).r; }
float ink(float f, float px, float bold){
  float w = .62 / (16. * max(px, .05));
  return smoothstep(.5 - w, .5 + w, f + bold);
}
`;

const RESOLVE = /* glsl */ `${COMMON}
uniform sampler2D uSource, uMask;
uniform ivec2 uOff;      // source cell under stage cell 0,0
uniform vec4 uGaze;      // iris offset in cells, lid, pupil
uniform float uEye, uFade, uSeed, uTime, uDim;
uniform vec2 uIris;
uniform int uPetals;
uniform vec4 uPa[12], uPb[12];
layout(location=0) out vec4 oCell;
layout(location=1) out vec4 oAux;
const float DISC = 39.5;
ivec2 size;
vec4 src(ivec2 q){
  if(any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))) return vec4(0.);
  return texelFetch(uSource, q, 0);
}
float lidded(ivec2 q){
  if(any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))) return 0.;
  return texelFetch(uMask, q, 0).r;
}
/* mojify's ramp and its contrast curve, from renderer.go. */
float ramp(vec3 c){
  float l = dot(c, vec3(.299, .587, .114));
  l = l < .5 ? .5 * pow(l * 2., 4.) : 1. - .5 * pow((1. - l) * 2., 4.);
  return floor(l * 9. + .5);
}
/* Its edge glyph for a given normal: | / - \\ are 10, 11, 12, 13. */
float edge(vec2 n){
  float a = degrees(atan(n.y, n.x));
  if(a < 0.) a += 180.;
  return a < 22.5 || a >= 157.5 ? 10. : a < 67.5 ? 11. : a < 112.5 ? 12. : 13.;
}
void main(){
  size = textureSize(uSource, 0);
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 q = c + uOff;
  vec4 cell = src(q);
  float iris = 0.;
  if(uEye > .5){
    vec4 m = any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))
      ? vec4(0.) : texelFetch(uMask, q, 0);
    if(m.r > 0.){
      vec2 p = vec2(q);
      float u = (m.r * 255. - 1.) / 254.;
      vec2 g = floor(uGaze.xy + .5);
      vec2 d = p - uIris - g;
      float r = length(d);
      if(r < DISC){
        iris = 1.;
        float rp = 16. * uGaze.w;
        float rs = r < rp ? r * 16. / rp
          : r < 32. ? 16. + (r - rp) * 16. / (32. - rp) : r;
        ivec2 s = ivec2(floor(uIris + d * rs / max(r, 1e-3) + .5));
        cell = lidded(s) > 0. ? src(s) : vec4(0.);
      } else {
        /* The white the iris used to cover: the film never shows it, so it
           is painted, in the colour of the corner the film does show. Looking
           hard to one side bares the other, and there the film's own corner is
           painted over with the rest: it was drawn to end at an iris that has
           gone, and its old edge would split the white in two. A petal going
           by in front stays in front. */
        float was = length(p - uIris);
        float side = p.x < uIris.x ? 1. : -1.;
        float lit = dot(cell.rgb, vec3(.3, .59, .11));
        float bare = was < DISC ? 1. : smoothstep(1.2, 4., g.x * side);
        if(was < DISC + 7. && lit < .5) bare = max(bare, smoothstep(1.5, 5., r - was));
        if(cell.a * 255. < 9.5 && was > DISC + 5. && cell.r > .5
          && cell.g < cell.r * .34 && cell.b > cell.g * 1.25) bare = 0.;
        if(bare > 0.){
          float off = r - DISC;
          /* The upper lid's shadow, deep on the long side of the eye, where
             the film keeps everything high up in the dark. */
          float k = smoothstep(0., 4.5, off)
            * (side > 0. ? smoothstep(.04, .55, u) : smoothstep(0., .3, u));
          /* In the left corner the film's white runs on below the lower lid's
             line, so there is nothing to shade until past it. */
          k *= mix(1., smoothstep(1., .88, u), side > 0. ? smoothstep(105., 117., p.x) : 1.);
          if(side > 0.) k *= smoothstep(87.5, 93., p.x + (u - .5) * 3.);
          vec3 w = side > 0. ? vec3(.98, .74, .69) : vec3(.92, .67, .61);
          w *= mix(vec3(1.), vec3(1., .84, .8), smoothstep(6., 22., off) * (side > 0. ? .4 : 1.));
          w *= mix(vec3(.36, .07, .1), vec3(1.), k);
          cell = vec4(mix(cell.rgb, w, bare),
            bare > .5 ? (k < .3 ? edge(d) : ramp(w)) / 255. : cell.a);
        }
      }
      float lid = uGaze.z;
      if(lid > .01){
        float at = lid * 1.02;
        float tall = 40.;
        float w = (u - at) * tall;
        if(w < 0.) cell = vec4(0.);
        if(abs(w + .6) < 1.1){
          float s = (mix(m.g, m.b, lid) * 255. - 128.) / 64.;
          cell = vec4(vec3(.62, .27, .3) * (.7 + .5 * hash(p))
            * mix(.55, 1., smoothstep(.06, .3, lid)),
            (s < -.35 ? 11. : s > .35 ? 13. : 12.) / 255.);
        }
        /* The lid's own shadow falls on what is still open. */
        else if(w < 5.) cell.rgb *= .45 + .11 * w;
      }
    }
    /* Everything that isn't the eye can leave: petals at the film's seam. */
    vec2 e = abs(vec2(q) - vec2(138., 69.)) - vec2(54., 34.);
    if(max(e.x, e.y) > 0. && hash(vec2(q) + uSeed) < uFade) cell = vec4(0.);
  }
  for(int i = 0; i < uPetals; i++){
    vec4 a = uPa[i], b = uPb[i];
    vec2 d = vec2(c) + .5 - a.xy;
    float R = b.x;
    if(dot(d, d) > R * R * 1.4) continue;
    float cs = cos(a.z), sn = sin(a.z);
    vec2 l = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
    vec2 n = vec2(l.x / (R * a.w * .78), l.y / R);
    /* Broad at one end, drawn in at the other. */
    n.x *= 1. + .28 * n.y;
    float r = length(n);
    if(r > 1.) continue;
    float in_ = (1. - r) * R * min(a.w, .8);
    vec2 g = vec2(n.x / (a.w * .78), n.y);
    g = vec2(cs * g.x - sn * g.y, sn * g.x + cs * g.y);
    vec3 col = vec3(1., .2, .285) * b.y;
    if(in_ < 2.1){
      col = mix(vec3(.17, .01, .03), vec3(.76, .23, .29), smoothstep(.1, 2., in_)) * b.y;
      cell = vec4(col, edge(g) / 255.);
    } else cell = vec4(col, 4. / 255.);
    iris = 0.;
  }
  cell.rgb *= uDim;
  /* One pixel per cell with r g b and its glyph; and, beside it, whether it
     rides with the iris, whose last fraction of a cell the glyphs carry. */
  oCell = cell.a * 255. < .5 ? vec4(0.) : cell;
  oAux = vec4(iris, 0., 0., 1.);
}`;

const SPRINGS = /* glsl */ `${COMMON}
uniform sampler2D uPrev;
uniform vec4 uPtr;       // x y vx vy, in cells and cells a second
uniform vec4 uBlast;     // x y strength radius
uniform float uDt, uTime, uPress;
out vec4 o;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(uPrev, 0) - 1;
  vec4 s = texelFetch(uPrev, c, 0);
  vec2 x = s.xy, v = s.zw;
  vec2 near = .25 * (texelFetch(uPrev, clamp(c + ivec2(1, 0), ivec2(0), hi), 0).xy
    + texelFetch(uPrev, clamp(c - ivec2(1, 0), ivec2(0), hi), 0).xy
    + texelFetch(uPrev, clamp(c + ivec2(0, 1), ivec2(0), hi), 0).xy
    + texelFetch(uPrev, clamp(c - ivec2(0, 1), ivec2(0), hi), 0).xy);
  float h = hash(vec2(c) + 7.);
  float h2 = hash(vec2(c) * 1.7 + 31.);
  /* Every leaf has its own stalk: no two come home at the same rate. None of
     them rings, though. A field of bright letters swinging twice a second is
     a field that flashes, so each goes out once and drifts back once. */
  float k = mix(30., 62., h);
  float damp = mix(13., 17., h2);
  vec2 a = -k * x - damp * v + 70. * (near - x);
  vec2 d = vec2(c) + .5 + x - uPtr.xy;
  float sp = length(uPtr.zw);
  float r2 = dot(d, d);
  /* And one that is already in the air gives the wind nothing to catch. A
     place that has been swept has to settle before it can be swept again,
     which is what holds it under the flash limit however fast the hand is.
     A hand at rest is the exception: it holds its own hole open. */
  float f = exp(-r2 / 62.) * (.45 + 1.1 * h);
  float slack = smoothstep(1.5, .4, length(x));
  float ang = (h2 - .5) * 2.4 + sin(uTime * 9. + h * TAU) * .6;
  vec2 wind = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * uPtr.zw;
  a += f * (slack * wind * 24. + d / (sqrt(r2) + .6)
    * (slack * min(sp, 160.) * 10. + 260. * uPress * exp(-sp * .04)));
  vec2 b = vec2(c) + .5 - uBlast.xy;
  float bl = length(b);
  a += uBlast.z * exp(-bl * bl / (uBlast.w * uBlast.w))
    * (b / (bl + 1.) + .8 * vec2(h - .5, h2 - .5)) * 60.;
  v += a * uDt;
  float vm = length(v);
  if(vm > 190.) v *= 190. / vm;
  x += v * uDt;
  o = vec4(clamp(x, -30., 30.), v);
}`;

const BLUR = /* glsl */ `${COMMON}
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform float uFirst;
out vec4 o;
void main(){
  vec2 size = vec2(textureSize(uFrom, 0));
  vec3 sum = vec3(0.);
  if(uFirst > .5){
    ivec2 b = ivec2(gl_FragCoord.xy) * 2;
    for(int j = 0; j < 2; j++) for(int i = 0; i < 2; i++){
      vec4 t = texelFetch(uFrom, min(b + ivec2(i, j), ivec2(size) - 1), 0);
      /* A sparse glyph lights less of its cell than a dense one. */
      float g = floor(t.a * 255. + .5);
      sum += t.rgb * t.rgb * (g > 9.5 ? .4 : .12 + .1 * g);
    }
    o = vec4(sum * .25, 1.);
    return;
  }
  vec2 p = gl_FragCoord.xy / size;
  float w = 0.;
  for(int i = -6; i <= 6; i++){
    float k = exp(-float(i * i) / 14.);
    sum += texture(uFrom, p + uStep * float(i) / size).rgb * k;
    w += k;
  }
  o = vec4(sum / w, 1.);
}`;

const GROUND = /* glsl */ `${COMMON}${DARK}${FIELD}
uniform sampler2D uGlowA, uGlowB;
uniform vec4 uGrid;      // origin x y, cell, dpr
uniform vec2 uCount;
uniform vec3 uGround;
uniform float uGlow, uTime, uLit;
uniform vec4 uLamp;      // cursor x y in px, its speed 0..1
out vec4 o;
void main(){
  vec2 p = vec2(gl_FragCoord.x, uView.y * uGrid.w - gl_FragCoord.y) / uGrid.w;
  vec2 g = (p - uGrid.xy) / uGrid.z;
  vec2 c = floor(g);
  vec2 mid = uGrid.xy + (c + .5) * uGrid.z;
  float n = hash(c + 3.);
  if(uBoxed > .5 && (any(lessThan(p, uBox.xy)) || any(greaterThan(p, uBox.xy + uBox.zw)))) discard;
  float k = darkAt(mid, n);
  if(k <= 0.) discard;
  float edge_ = k * (1. - k) * 4.;
  float slot = 1. + floor(k * 8.99);
  /* It climbs the ramp, and then the character itself swells until there is
     no gap left round it. Nothing here is a square but the last frame of it. */
  float swell = smoothstep(.3, .97, k);
  float cov = k >= .985 ? 1.
    : ink(field(slot, (g - c - .5) / 1.5 + .5), uGrid.z * uGrid.w * 1.5 / 48.,
        .04 + .5 * swell * swell);
  vec3 col = uGround;
  vec2 uv = g / uCount;
  vec3 glow = texture(uGlowA, uv).rgb * .6 + texture(uGlowB, uv).rgb * .85;
  /* In a box the light stops short of the walls, or it would show them. */
  vec2 wall = min(p - uBox.xy, uBox.xy + uBox.zw - p);
  float room = mix(1., smoothstep(0., 90., min(wall.x, wall.y)), uBoxed);
  col += glow * uGlow * room * smoothstep(.6, 1., k);
  vec2 l = (p - uLamp.xy) / uGrid.z;
  col += vec3(.5, .06, .09) * uLamp.z * exp(-dot(l, l) / 160.) * .28 * uLit;
  /* The front is hot: the characters it is made of glow as it passes. */
  vec3 hot = mix(vec3(1., .16, .2), vec3(1., .62, .42), n) * edge_;
  /* Half a step of noise, or eight bits of dark red show their stairs. */
  col += (hash(gl_FragCoord.xy) - .5) / 255.;
  o = vec4(col * cov + hot * cov * .75, cov);
}`;

/* The cells, once they have landed. */
const CELL_V = /* glsl */ `${COMMON}${DARK}
uniform sampler2D uCells, uAux, uSprings, uWhen;
uniform vec4 uGrid;
uniform ivec2 uCount;
uniform vec4 uPtr;
uniform vec2 uFrac;
uniform float uNow, uSpan, uHome, uTime, uHasSim, uSway;
uniform vec4 uLamp;
flat out float vSlot, vPx, vHalo;
flat out vec3 vCol;
flat out vec2 vSplit;
out vec2 vQ;
void main(){
  ivec2 c = ivec2(gl_InstanceID % uCount.x, gl_InstanceID / uCount.x);
  vec4 cell = texelFetch(uCells, c, 0);
  float slot = floor(cell.a * 255. + .5);
  float when = texelFetch(uWhen, c, 0).r * uSpan;
  float h = hash(vec2(c) + 7.);
  bool on = uHome > .5 ? uNow < when : uNow >= when;
  if(slot < .5 || !on){ gl_Position = vec4(2., 2., 2., 1.); return; }
  float iris = texelFetch(uAux, c, 0).r;
  vec2 at = vec2(c) + .5;
  vec4 s = vec4(0.);
  if(uHasSim > .5) s = texelFetch(uSprings, c, 0);
  else {
    vec2 d = at - uPtr.xy;
    float f = exp(-dot(d, d) / 62.) * (.45 + 1.1 * h);
    s.zw = f * uPtr.zw;
    s.xy = f * (uPtr.zw * .05 + d / (length(d) + .6) * min(length(uPtr.zw), 60.) * .06);
  }
  /* A breath of air between film frames. */
  vec2 sway = uSway * vec2(sin(uTime * 1.1 + at.y * .17 + at.x * .05),
    cos(uTime * .9 + at.x * .13)) * .1;
  vec2 off = s.xy + sway * (1. - iris) + uFrac * iris;
  float sp = length(s.zw);
  float away = length(s.xy);
  float lift = 1. + min(away * .07, .9) * (.4 + h);
  float turn = clamp(s.x * .1 + s.z * .004, -1.2, 1.2) * (h - .2) * 2.;
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 q = k - .5;
  float cs = cos(turn), sn = sin(turn);
  vec2 r = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) * 1.5 * lift;
  /* Smear along the way it is going. */
  if(sp > 6.){
    vec2 u = s.zw / sp;
    r += u * dot(r, u) * min(sp * .006, .7);
  }
  vec2 p = uGrid.xy + (at + off + r) * uGrid.z;
  gl_Position = vec4(p / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vQ = k;
  vSlot = slot;
  vPx = uGrid.z * uGrid.w * 1.5 * lift / 48.;
  float heat = (1. - exp(-sp * .022)) * mix(.3, 1., uLamp.w);
  vec2 l = at + off - (uLamp.xy - uGrid.xy) / uGrid.z;
  float lamp = exp(-dot(l, l) / 200.);
  vec3 col = cell.rgb;
  /* A letter that has just become part of the picture is still hot. */
  float age = uHome > .5 ? 9. : uNow - when;
  col += (cell.rgb * 1.2 + .18) * exp(-age * 7.) * step(age, 3.);
  /* Moving turns it hot. The colour goes up and the light does not: a gust
     that also brightened what it passed would be a flash. */
  vec3 ember = col * 1.7 + vec3(.38, .1, .08);
  ember *= sqrt(dot(col * col, LUMA) / max(dot(ember * ember, LUMA), 1e-4));
  col = mix(col, ember, heat * .85);
  col += cell.rgb * lamp * .18 * (1. - uLamp.z);
  vCol = col;
  vHalo = heat * .5 + lamp * uLamp.z * .3;
  vec2 dir = sp > .01 ? s.zw / sp : vec2(0.);
  vec2 local = vec2(cs * dir.x + sn * dir.y, -sn * dir.x + cs * dir.y);
  vSplit = local * min(sp * .0011, .1);
}`;

const CELL_F = /* glsl */ `${COMMON}${FIELD}
uniform float uBold, uGain;
flat in float vSlot, vPx, vHalo;
flat in vec3 vCol;
flat in vec2 vSplit;
in vec2 vQ;
out vec4 o;
void main(){
  float f = field(vSlot, vQ);
  vec3 cov;
  if(dot(vSplit, vSplit) > 1e-5){
    cov = vec3(ink(field(vSlot, vQ - vSplit), vPx, uBold), ink(f, vPx, uBold),
      ink(field(vSlot, vQ + vSplit), vPx, uBold));
  } else cov = vec3(ink(f, vPx, uBold));
  vec3 col = vCol * uGain * cov;
  float halo = pow(clamp(f * 1.7, 0., 1.), 3.) * vHalo;
  col += vCol * halo * .5;
  o = vec4(col, max(cov.r, max(cov.g, cov.b)));
}`;

/* The letters, between the page and the picture. */
const LETTER_V = /* glsl */ `${COMMON}${DARK}
layout(location=0) in vec4 aHome;   // ink centre x y, em, seed
layout(location=1) in vec4 aRas;    // raster centre u v, half extents, device px
layout(location=2) in vec4 aCol;    // colour, field slot
layout(location=3) in vec4 aTo;     // cell x y, start, span
layout(location=4) in vec4 aWay;    // turn, which copy, alpha, chroma
uniform sampler2D uCells, uAux, uSprings;
uniform vec4 uGrid;
uniform ivec2 uCount;
uniform vec3 uHub;                  // the eye's centre, and how far the view is
uniform vec2 uFrac;
uniform float uNow, uHome, uLight, uErase, uAll, uTime, uHasSim, uTilt;
uniform vec3 uPaper;
flat out vec4 vSlots;               // letter, stop on the way, cell, copy
flat out vec4 vCol;
flat out vec4 vMix;                 // raster→field, first turn, second turn, halo
flat out vec3 vPx;                  // field px, softness, raster scale
flat out vec4 vRas;
flat out vec2 vSplit;
out vec2 vQ;
float ease(float p){ return p * p * p * (p * (p * 6. - 15.) + 10.); }
void main(){
  gl_Position = vec4(2., 2., 2., 1.);
  float p = clamp((uNow - aTo.z) / aTo.w, 0., 1.);
  float seed = aHome.w;
  float n = fract(seed * 7.13);
  bool aloft = uHome > .5 ? p < 1. : p > 0.;
  bool landed = uHome > .5 ? p <= 0. : p >= 1.;   // the grid draws it
  bool first = aWay.y < .5;
  float homeDark = darkAt(aHome.xy, .5);
  /* On the page and in the light: that one is the page's own text. */
  if(!aloft && (!first || (homeDark <= 0. && uAll < .5))) return;
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  /* Its place on the page stays empty until it is back in it. */
  if(uErase > .5){
    if(!first || (!aloft && uAll < 1.5)) return;
    vec2 q = aHome.xy + (k * 2. - 1.) * (aRas.zw / uGrid.w + 1.);
    gl_Position = vec4(q / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
    return;
  }
  if(landed) return;
  /* 0 at the letter, 1 at the cell, whichever way it is travelling. */
  float t = uHome > .5 ? 1. - p : p;
  float e = uHome > .5 ? 1. - ease(p) : ease(pow(p, .92));
  float arc = sin(3.14159 * e);
  ivec2 c = ivec2(aTo.xy);
  vec4 cell = texelFetch(uCells, c, 0);
  float iris = texelFetch(uAux, c, 0).r;
  vec2 off = uFrac * iris;
  if(uHasSim > .5) off += texelFetch(uSprings, c, 0).xy;
  vec2 to = uGrid.xy + (aTo.xy + .5 + off) * uGrid.z;
  /* Round the eye: every letter is on an orbit whose plane tips toward the
     reader and lies flat again before it lands. */
  vec2 a = aHome.xy - uHub.xy, b = to - uHub.xy;
  float ra = length(a), rb = length(b);
  float ang = atan(a.y, a.x) + aWay.x * e;
  float rad = mix(ra, rb, e) * (1. + arc * (.1 + .55 * (seed - .5)));
  float tip = arc * uTilt * (.75 + .5 * n);
  vec3 at = vec3(cos(ang) * rad, sin(ang) * rad * cos(tip), sin(ang) * rad * sin(tip));
  at.xy += arc * uGrid.z * 3. * vec2(sin(uTime * 2.3 + seed * 40.), cos(uTime * 1.9 + seed * 61.));
  at.z += arc * uHub.z * (.34 * seed - .06);
  /* Loosening: a shiver before it goes. */
  float loose = smoothstep(0., .05, t) * smoothstep(.3, .06, t);
  at.xy += loose * vec2(sin(uTime * 31. + seed * 90.), cos(uTime * 27. + seed * 70.)) * 1.1;
  float view = uHub.z / max(uHub.z - at.z, uHub.z * .22);
  vec2 mid = uHub.xy + at.xy * view;
  if(!aloft) mid = aHome.xy;
  float em = mix(aHome.z, uGrid.z, smoothstep(.15, .95, e)) * (1. + .45 * arc)
    * (arc > 0. ? view : 1.);
  float turn = arc * (seed - .5) * 7.;
  float flip = mix(1., cos(arc * (n * 9.)), .75 * arc);
  flip = sign(flip) * max(abs(flip), .22);
  vec2 q = (k - .5) * 1.5 * em;
  q.x *= abs(flip);
  float cs = cos(turn), sn = sin(turn);
  vec2 pos = mid + vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
  gl_Position = vec4(pos / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vQ = k;

  float slot = floor(cell.a * 255. + .5);
  vSlots = vec4(aCol.a, 1. + floor(n * 8.99), slot, aWay.y);
  float turnA = smoothstep(.38, .62, e), turnB = smoothstep(.8, .97, e);
  float speed = arc * (.4 + .6 * seed);
  vMix = vec4(smoothstep(0., .035, t) * (1. - .0), turnA, turnB, speed * .75);

  /* Its own colour while it is the page's, readable on whatever is under it,
     then white-hot, then the film's. */
  float dark = darkAt(mid, .5);
  vec3 page = aCol.rgb;
  float top = max(page.r, max(page.g, page.b));
  vec3 lit = uLight > .5
    ? (aWay.w > .5 ? page / top : vec3(1.) - page * .55) : page;
  vec3 col = mix(page, lit, smoothstep(.25, .75, dark));
  vec3 want = slot > .5 ? cell.rgb * 1.05 : vec3(.35, .04, .07);
  /* In the air it takes light from the picture it is on its way to: the
     iris's red, the skin's peach, the blue in the lashes. */
  vec3 air = n < .5 ? mix(vec3(1., .2, .27), vec3(1., .62, .52), n * 2.)
    : mix(vec3(1., .86, .78), vec3(.5, .58, 1.), n * 2. - 1.);
  float bright = max(col.r, max(col.g, col.b));
  vec3 hot = mix(col, air * max(bright, .75) * 1.15, .72 * smoothstep(.0, .75, arc) * (1. - aWay.w))
    * (1. + .5 * arc * seed);
  /* White-hot is for the dark. Over a white page it would be invisible. */
  col = mix(mix(hot, col, uLight * (1. - dark)), want, smoothstep(.42, .92, e));
  /* Thousands of them cross every part of the picture in a second, and at full
     light that is a flicker. So they dim as they pick up speed, the way a
     moving light does on film. */
  float glare = dot(col * col, LUMA);
  col *= sqrt(min(1., mix(1., .25, smoothstep(0., .3, arc) * dark) / max(glare, 1e-4)));
  float show = aWay.z;
  /* Copies split off once it is moving and are taken back in before it lands. */
  if(!first) show *= smoothstep(.0, .12, e);
  if(slot < .5) show *= 1. - smoothstep(.7, 1., e);
  /* Close to the reader it goes soft, the way a near thing does. */
  float blur = max(0., view - 1.5) * .5 + max(0., .7 - view) * .6;
  show *= 1. / (1. + blur * 1.4);
  show *= smoothstep(4.2, 2.6, view);
  vCol = vec4(col, show);
  /* The faster it goes the further its colours come apart. */
  vec2 along = vec2(-at.y, at.x) / max(length(at.xy), 1.);
  vSplit = vec2(cs * along.x + sn * along.y, -sn * along.x + cs * along.y)
    * arc * (.028 + .05 * blur) * (.4 + seed);
  vPx = vec3(1.5 * em * uGrid.w / 48., blur, 1.5 * em * uGrid.w);
  vRas = aRas;
}`;

const LETTER_F = /* glsl */ `${COMMON}${FIELD}
uniform sampler2D uRaster;
uniform float uErase, uBold, uGain;
uniform vec3 uPaper;
flat in vec4 vSlots, vCol, vMix, vRas;
flat in vec3 vPx;
flat in vec2 vSplit;
in vec2 vQ;
out vec4 o;
float shape(vec2 q){
  float f = field(vSlots.x, q);
  if(vMix.y > 0.) f = mix(f, field(vSlots.y, q), vMix.y);
  if(vMix.z > 0. && vSlots.z > .5) f = mix(f, field(vSlots.z, q), vMix.z);
  return f;
}
void main(){
  if(uErase > .5){ o = vec4(uPaper, 1.); return; }
  float f = shape(vQ);
  float px = vPx.x / (1. + vPx.y * 5.);
  float bold = mix(0., uBold, vMix.z);
  vec3 cov = vec3(ink(f, px, bold));
  if(dot(vSplit, vSplit) > 1e-4){
    cov.r = ink(shape(vQ - vSplit), px, bold);
    cov.b = ink(shape(vQ + vSplit), px, bold);
  }
  if(vMix.x < 1.){
    vec2 d = (vQ - .5) * vPx.z;
    float r = 0.;
    if(all(lessThan(abs(d), vRas.zw)))
      r = texture(uRaster, (vRas.xy + d) / vec2(textureSize(uRaster, 0))).a;
    cov = mix(vec3(r), cov, vMix.x);
  }
  float halo = pow(clamp(f * 1.6, 0., 1.), 3.) * vMix.w;
  vec3 col = vCol.rgb * mix(1., uGain, vMix.z);
  o = vec4((col * cov + col * halo * .4) * vCol.a,
    max(cov.r, max(cov.g, cov.b)) * vCol.a);
}`;

export type Uniforms = Record<string, WebGLUniformLocation>;
export interface Program {
  p: WebGLProgram;
  u: Uniforms;
}

type Name = "resolve" | "springs" | "blur" | "ground" | "cells" | "letters";
export type Programs = Record<Name, Program>;

/**
 * Compile them all at once and look at none of them until they are wanted:
 * the browser compiles beside the page if it is left alone to. The call starts
 * it. `done` says whether they are, without waiting; `take` waits, and throws
 * what went wrong.
 */
export function programs(gl: WebGL2RenderingContext): {
  done(): boolean;
  take(): Programs;
} {
  gl.getExtension("KHR_parallel_shader_compile");
  const make = (v: string, f: string): WebGLProgram => {
    const p = gl.createProgram();
    for (const [kind, src] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    return p;
  };
  const made: Record<Name, WebGLProgram> = {
    resolve: make(FULL, RESOLVE),
    springs: make(FULL, SPRINGS),
    blur: make(FULL, BLUR),
    ground: make(FULL, GROUND),
    cells: make(CELL_V, CELL_F),
    letters: make(LETTER_V, LETTER_F),
  };
  const take = (): Programs => {
    const out = {} as Programs;
    for (const [name, p] of Object.entries(made)) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const logs = (gl.getAttachedShaders(p) ?? [])
          .map((s) => gl.getShaderInfoLog(s))
          .join("\n");
        throw new Error(`${name}: ${gl.getProgramInfoLog(p) ?? ""}\n${logs}`);
      }
      const u: Uniforms = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const name_ = gl.getActiveUniform(p, i)!.name;
        const at = gl.getUniformLocation(p, name_);
        if (at) u[name_.replace("[0]", "")] = at;
      }
      out[name as Name] = { p, u };
    }
    return out;
  };
  return { done: () => linked(gl, Object.values(made)), take };
}

export interface TextureKind {
  internal: number;
  format: number;
  type: number;
  smooth?: boolean;
}

export function texture(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  k: TextureKind,
  data: ArrayBufferView | null = null,
): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, k.internal, w, h, 0, k.format, k.type, data);
  const f = k.smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

export function target(
  gl: WebGL2RenderingContext,
  ...textures: WebGLTexture[]
): WebGLFramebuffer {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  textures.forEach((t, i) =>
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0 + i,
      gl.TEXTURE_2D,
      t,
      0,
    ),
  );
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  return f;
}
