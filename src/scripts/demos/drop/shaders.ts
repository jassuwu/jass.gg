/**
 * A BED OF TYPE, UNDER ONE LAMP. What the page does with a thing you give it
 * is set it: a block for every patch of it, a letter of the page cut into the
 * top of each, and the block as high as that patch is near.
 *
 *   height   how high every block stands this moment, in one small texture.
 *            Everything that casts or catches a shadow reads it.
 *   ground   the paper. At the start it is the page, to the pixel.
 *   print    letters nobody has touched: the page's own pixels.
 *   shade    the shadow of every letter off the paper.
 *   block    the blocks.
 *   letter   the letters, as solid things. Each is a box, and inside it the
 *            ray looks for the letter's own outline, so the sides are real and
 *            the bevel is cut to the curve.
 *   blur     the shutter, open longer while they fly.
 *   out      the finished frame, with the edges already smoothed.
 *
 * One world: css pixels, y down like the page, z up off the paper. With the
 * camera straight above, a point on the paper is where the browser put it.
 * Light is added up in linear and written back in what the screen speaks.
 */

/** The highest a block can stand, in blocks. */
export const TALL = 16;

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define TALL ${TALL}.
uniform vec2 uView;
uniform mat3 uRot;
uniform vec2 uLens;       // how far the camera is, how far the world has sunk
uniform vec3 uCam;        // where the camera is, in the world
uniform vec4 uGrid;       // the bed: centre x y, z, the side of a block
uniform vec2 uTurn;       // its angle, as cos and sin
uniform ivec2 uCount;
uniform sampler2D uHigh;
uniform vec3 uLamp;
uniform vec4 uGlow;       // the lamp's colour, and how far it reaches
uniform vec2 uRoom;       // light without the lamp; how far the house is dimmed
uniform vec4 uAura;       // light the bed throws on the paper; is it a lamp itself
float hash(vec2 p){
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec4 project(vec3 p){
  vec3 v = uRot * (p - vec3(uView * .5, 0.));
  v.z -= uLens.y;
  return vec4(v.x * 2. / uView.x, -v.y * 2. / uView.y, -v.z / (2. * uLens.x),
    1. - v.z / uLens.x);
}
vec2 toBed(vec2 p){
  vec2 d = p - uGrid.xy;
  return vec2(uTurn.x * d.x + uTurn.y * d.y, uTurn.x * d.y - uTurn.y * d.x)
    / uGrid.w + .5 * vec2(uCount);
}
vec2 fromBed(vec2 c){
  vec2 d = (c - .5 * vec2(uCount)) * uGrid.w;
  return uGrid.xy + vec2(uTurn.x * d.x - uTurn.y * d.y, uTurn.y * d.x + uTurn.x * d.y);
}
float high(vec2 c){
  ivec2 i = ivec2(floor(c));
  if(any(lessThan(i, ivec2(0))) || any(greaterThanEqual(i, uCount))) return 0.;
  vec2 t = texelFetch(uHigh, i, 0).rg;
  return (t.r + t.g / 255.) * TALL;
}
vec3 lin(vec3 c){ return c * c; }
`;

/* What the light does. The bed is walked towards the lamp a dozen times, and
   whatever stands higher than the way there is in the way. */
const LIGHT = /* glsl */ `
float open_(vec3 p, float j){
  vec2 c = toBed(p.xy);
  float z = (p.z - uGrid.z) / uGrid.w;
  vec2 b = (vec2(uCount) + 40.) * .5;
  if(any(greaterThan(abs(c - .5 * vec2(uCount)), b))) return 1.;
  vec3 l = vec3(toBed(uLamp.xy), (uLamp.z - uGrid.z) / uGrid.w) - vec3(c, z);
  float len = length(l.xy);
  vec3 d = l / max(len, 1e-3);
  float far = min(len, 26.);
  float dark = 0.;
  for(int i = 0; i < 12; i++){
    float t = .3 + far * pow((float(i) + j) / 12., 1.6);
    float over = high(c + d.xy * t) - z - d.z * t;
    dark = max(dark, over * 1.5 / (.55 + t * .22));
  }
  return 1. - clamp(dark, 0., 1.);
}
float nook(vec3 p){
  vec2 c = toBed(p.xy);
  float z = (p.z - uGrid.z) / uGrid.w;
  float s = 0.;
  for(int i = 0; i < 8; i++){
    float a = float(i) * .7854 + .2;
    s += clamp(high(c + vec2(cos(a), sin(a)) * 1.05) - z, 0., 3.);
  }
  return 1. / (1. + s * .16);
}
vec3 lit(vec3 col, vec3 p, vec3 n, float shine, float way, float hole){
  vec3 l = uLamp - p;
  float d2 = dot(l, l);
  l *= inversesqrt(d2);
  float fall = 1. / (1. + d2 / (uGlow.a * uGlow.a));
  vec3 e = normalize(uCam - p);
  float face = max(dot(n, l), 0.);
  float glint = pow(max(dot(n, normalize(l + e)), 0.), 40.) * shine;
  /* A sky, so that what faces away from the lamp still has a shape. */
  float sky = .72 + .28 * n.z - .16 * n.y;
  return col * (uRoom.x * sky * hole + uGlow.rgb * face * fall * way)
    + uGlow.rgb * glint * fall * way;
}
/* Bright things round off instead of clipping, but only once the house lights
   are down: until then white is the page's own white. */
vec3 show(vec3 c){
  vec3 soft = mix(c, 1. - .3 * exp(-(c - .7) / .3), step(.7, c));
  return sqrt(clamp(mix(c, soft, uRoom.y), 0., 1.));
}
`;

/* The paper, wherever it is asked for: the ground, and any block the picture
   has not soaked into. `uPrint` is the page without its letters. */
const PAPER = /* glsl */ `
uniform sampler2D uPrint;
uniform vec3 uPaper, uStage;
vec3 paper(vec3 p, float way, float hole){
  vec3 page = all(greaterThanEqual(p.xy, vec2(0.))) && all(lessThan(p.xy, uView))
    ? texture(uPrint, p.xy / uView).rgb : uPaper;
  if(uRoom.y <= 0.) return lin(page);
  vec3 stage = lit(uStage, p, vec3(0., 0., 1.), 0., way, hole);
  return mix(lin(page), stage, uRoom.y);
}
`;

/* The letters' outlines, as distances. A slot is 48 texels across 1.5 em with
   8 of spread, so a whole step of the byte is half an em. */
const FIELD = /* glsl */ `
uniform sampler2D uField;
float field(float slot, vec2 q){
  vec2 s = vec2(mod(slot, 16.), floor(slot / 16.));
  return textureLod(uField, (s * 48. + clamp(q * 48., .6, 47.4))
    / vec2(textureSize(uField, 0)), 0.).r;
}
`;

/* A film may not brighten faster than `luma` lets it. */
const HELD = /* glsl */ `
uniform sampler2D uReel;
uniform float uMoves;
float held(sampler2D pic){
  if(uMoves < .5) return 1.;
  vec2 k = texelFetch(uReel, ivec2(0), 0).ba;
  float m = dot(lin(textureLod(pic, vec2(.5), 20.).rgb), vec3(.2126, .7152, .0722));
  return min(1., (k.x + k.y / 255. + .012) / max(m, .001));
}
`;

const QUAT = /* glsl */ `
vec3 spin(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

const FULL = /* glsl */ `#version 300 es
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

/* Two bytes of height. The relief is either worked out beforehand (a still) or
   read off the picture as it moves, eased so that nothing in it can snap. */
const HEIGHT_F = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uReliefA, uReliefB, uCells;
uniform vec2 uLift;       // relief height and the floor under it, in blocks
out vec4 o;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uCells, c, 0);   // spring, how far up, soaked, A or B
  vec2 a = texelFetch(uReliefA, c, 0).rg, b = texelFetch(uReliefB, c, 0).rg;
  float r = mix(a.r + a.g / 255., b.r + b.g / 255., s.a);
  float h = clamp((max((r * uLift.x + uLift.y) * s.g + s.r, 0.)) / ${TALL}., 0., .9999) * 255.;
  o = vec4(floor(h) / 255., fract(h), s.b, 1.);
}`;

/* What stands out in a film is what is bright in it. */
const LUMA_F = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uPic, uPrev;
uniform vec3 uKeep;       // how much of the last one stays; 1 once started;
                          // seconds since
out vec4 o;
vec3 lin(vec3 c){ return c * c; }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 n = vec2(textureSize(uPrev, 0));
  float lod = log2(float(textureSize(uPic, 0).x) / n.x);
  vec2 uv = (vec2(c) + .5) / n;
  vec4 p = textureLod(uPic, uv, max(lod, 0.));
  vec4 wide = textureLod(uPic, uv, max(lod, 0.) + 2.);
  float l = dot(p.rgb * .6 + wide.rgb * .4, vec3(.3, .59, .11));
  l = smoothstep(.02, .95, l) * p.a;
  vec4 was = texelFetch(uPrev, c, 0);
  /* How bright the whole of it is, let down at once and up more slowly. One
     that went dark all of a sudden may hardly come up again for a second and a
     half, so a film that strobes is held at the bottom of its strobe. */
  float m = dot(lin(textureLod(uPic, vec2(.5), 20.).rgb), vec3(.2126, .7152, .0722));
  vec2 k0 = texelFetch(uPrev, ivec2(0), 0).ba, k1 = texelFetch(uPrev, ivec2(1, 0), 0).ba;
  float s = k0.x + k0.y / 255., wary = k1.x + k1.y / 255.;
  wary = uKeep.y > .5 && m < s - .015 ? 1. : max(0., wary - uKeep.z / 1.5);
  s = uKeep.y < .5 || m < s ? m : s + (m - s) * (1. - exp(-uKeep.z / (wary > 0. ? 5. : .3)));
  /* What is held dark is held down too. */
  l *= min(1., (s + .012) / max(m, .001));
  l = mix(l, was.r + was.g / 255., uKeep.x * uKeep.y);
  vec2 h = clamp(vec2(l, c == ivec2(1, 0) ? wary : s), 0., .9999) * 255.;
  o = vec4(floor(h.x) / 255., fract(h.x), floor(h.y) / 255., fract(h.y));
}`;

const GROUND_V = /* glsl */ `${COMMON}
out vec2 vAt;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  /* Behind everything, so it is only worked out where it shows. */
  gl_Position = vec4(p * 2. - 1., .99999, 1.);
  vAt = p;
}`;
const GROUND_F = /* glsl */ `${COMMON}${LIGHT}${PAPER}
uniform vec4 uSlab;       // half size, how high it hangs, how dark it lies
in vec2 vAt;
out vec4 o;
void main(){
  vec2 s = vec2(vAt.x, 1. - vAt.y) * uView - uView * .5;
  /* Back along the ray to the paper. */
  vec3 d = transpose(uRot) * vec3(s, -uLens.x);
  float t = -uCam.z / min(d.z, -1e-3);
  vec3 p = uCam + d * t;
  p.z = 0.;
  float way = 1., hole = 1.;
  if(uRoom.y > 0. && uGrid.w > 0.){
    if(uGrid.z < 2.){ way = open_(p, hash(gl_FragCoord.xy) * .6); hole = nook(p); }
    /* And the shadow of the whole sheet, while it is still in the air. */
    if(uSlab.w > 0.){
      vec2 c = (toBed(p.xy) - .5 * vec2(uCount)) * uGrid.w;
      vec2 off = (p.xy - uLamp.xy) * uSlab.z / max(uLamp.z - uSlab.z, 40.);
      vec2 e = abs(c - off) - uSlab.xy;
      float soft = 5. + uSlab.z * .5;
      float k = 1. - smoothstep(-soft, soft, length(max(e, 0.)) + min(max(e.x, e.y), 0.));
      way *= 1. - k * uSlab.w;
      hole *= 1. - k * uSlab.w * .5;
    }
  }
  vec3 c = paper(p, way, hole);
  if(uAura.a > 0.){
    float d = length(p.xy - uGrid.xy) / (float(uCount.x) * uGrid.w * .5) - 1.;
    c += uAura.rgb * exp(-max(d, 0.) * 3.4) * hole;
  }
  /* Half a step of noise, or a pool of light on dark paper shows its rings. */
  c = show(c) + (hash(gl_FragCoord.xy) - .5) / 255. * uRoom.y;
  o = vec4(c, 1.);
}`;

/* ---- letters that are still print ---- */

const PRINT_V = /* glsl */ `${COMMON}
layout(location=0) in vec4 aAt;    // ink centre x y, how much of it shows
layout(location=1) in vec4 aRas;   // where its raster sits: centre, half size
layout(location=2) in vec4 aInk;
out vec2 vUv;
out vec3 vP;
flat out vec4 vInk;
uniform sampler2D uRaster;
uniform float uScale;
void main(){
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  if(aAt.z <= 0.){ gl_Position = vec4(2., 2., 2., 1.); return; }
  vP = vec3(aAt.xy + k * aRas.zw / uScale, 0.);
  vUv = (aRas.xy + k * aRas.zw) / vec2(textureSize(uRaster, 0));
  vInk = vec4(aInk.rgb, aInk.a * aAt.z);
  gl_Position = project(vP);
}`;
const PRINT_F = /* glsl */ `${COMMON}${LIGHT}
uniform sampler2D uRaster;
in vec2 vUv;
in vec3 vP;
flat in vec4 vInk;
out vec4 o;
void main(){
  float a = texture(uRaster, vUv).a * vInk.a;
  vec3 c = lin(vInk.rgb);
  c = mix(c, lit(c, vP, vec3(0., 0., 1.), 0., 1., 1.), uRoom.y);
  o = vec4(show(c), 1.) * a;
}`;

/* ---- letters that are things ---- */

const THING = /* glsl */ `
layout(location=0) in vec4 aPos;    // where its foot is, and its size
layout(location=1) in vec4 aSpin;
layout(location=2) in vec4 aCut;    // slot, how thick, how bold, how much is it the picture's
layout(location=3) in vec4 aInk;    // its own colour, how much it stands on the bed
layout(location=4) in vec4 aCell;   // block x y, half its width and height in em
`;

const LETTER_V = /* glsl */ `${COMMON}${QUAT}${LIGHT}${THING}
flat out vec4 vSpin, vCut, vInk, vSeat;
flat out vec2 vWay;
flat out vec3 vFoot, vEye;
out vec3 vL;
void main(){
  if(aPos.w <= 0.){ gl_Position = vec4(2., 2., 2., 1.); return; }
  int f = gl_VertexID / 6, v = gl_VertexID % 6;
  vec2 k;
  k = v == 0 ? vec2(0.) : v == 1 || v == 3 ? vec2(1., 0.) : v == 2 || v == 5 ? vec2(0., 1.) : vec2(1.);
  vec3 c = f == 0 ? vec3(k, 1.) : f == 1 ? vec3(k, 0.) : f == 2 ? vec3(k.x, 0., k.y)
    : f == 3 ? vec3(k.x, 1., k.y) : f == 4 ? vec3(0., k) : vec3(1., k);
  vec2 half_ = (aCell.zw + aCut.z * .5 + .03) * aPos.w;
  vFoot = aPos.xyz;
  if(aInk.w > 0.) vFoot.z += aInk.w * high(aCell.xy + .5) * uGrid.w;
  vL = vec3((c.xy * 2. - 1.) * half_, c.z * aCut.y);
  vSpin = aSpin;
  vCut = aCut;
  vInk = aInk;
  vSeat = vec4(aCell.xy + .5, aPos.w, 0.);
  vEye = spin(vec4(-aSpin.xyz, aSpin.w), uCam - vFoot);
  /* A side that looks away would only be walked through twice. */
  if(f == 0 ? vEye.z < aCut.y : f == 1 ? vEye.z > 0. : f == 2 ? vEye.y > -half_.y
    : f == 3 ? vEye.y < half_.y : f == 4 ? vEye.x > -half_.x : vEye.x < half_.x){
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  /* A letter is small enough to be in the shadow or out of it. */
  vWay = vec2(1.);
  if(aInk.w > .3){
    vec3 mid = vFoot + vec3(0., 0., aCut.y);
    vWay = mix(vec2(1.), vec2(open_(mid, .3), nook(mid)), aInk.w);
  }
  gl_Position = project(vFoot + spin(aSpin, vL));
}`;

const LETTER_F = /* glsl */ `${COMMON}${QUAT}${LIGHT}${FIELD}${HELD}
uniform sampler2D uPicA, uPicB, uCells;
uniform vec3 uPaper, uStage;
uniform float uUnder;     // how bright the bed is, all in all, next to its picture
uniform float uPx;
flat in vec4 vSpin, vCut, vInk, vSeat;
flat in vec3 vFoot, vEye;
flat in vec2 vWay;
in vec3 vL;
out vec4 o;
float away(vec2 p){
  return (.5 - vCut.z - field(vCut.x, p / (vSeat.z * 1.5) + .5)) * .5 * vSeat.z;
}
void main(){
  vec3 ray = normalize(vL - vEye), p = vL;
  float slide = max(length(ray.xy), 1e-4);
  float d = away(p.xy), near_ = d, a = 1.;
  bool face = d <= 0.;
  if(!face){
    bool hit = false;
    vec3 best = p;
    for(int i = 0; i < 12; i++){
      p += ray * (max(d, uPx * .3) / slide);
      if(p.z < 0. || p.z > vCut.y) break;
      d = away(p.xy);
      if(d < near_){ near_ = d; best = p; }
      if(d < uPx * .12){ hit = true; break; }
    }
    if(!hit){
      p = best;
      a = clamp(.5 - near_ / uPx, 0., 1.);
      if(a < .12) discard;
    }
  }
  float h = vSeat.z * .03;
  vec2 g = vec2(away(p.xy + vec2(h, 0.)) - away(p.xy - vec2(h, 0.)),
    away(p.xy + vec2(0., h)) - away(p.xy - vec2(0., h)));
  g /= max(length(g), 1e-4);
  vec3 n;
  if(face){
    float cut = smoothstep(-vSeat.z * .055, 0., d);
    float up = p.z > vCut.y * .5 ? 1. : -1.;
    n = normalize(vec3(g * cut * 1.15, up));
  } else n = vec3(g, 0.);
  n = spin(vSpin, n);
  vec3 w = vFoot + spin(vSpin, p);
  vec3 col = lin(vInk.rgb);
  if(vCut.w > 0.){
    vec2 uv = (vSeat.xy + p.xy / uGrid.w) / vec2(uCount);
    vec4 cell = texelFetch(uCells, ivec2(vSeat.xy), 0);
    vec4 pic = textureLod(uPicA, uv, .6);
    if(cell.a > 0.) pic = mix(pic, textureLod(uPicB, uv, .6), cell.a);
    vec3 c = lin(pic.rgb + uPaper * (1. - pic.a)) * held(uPicA);
    col = mix(col, c * 1.12 + .012, vCut.w);
  }
  float way = vWay.x, hole = vWay.y;
  /* The foot of a letter is darker than its shoulders. */
  if(!face) hole *= mix(.55, 1., clamp(p.z / max(vCut.y, .01), 0., 1.));
  vec3 c = lit(col, w, n, .35 + .25 * vCut.w, way, hole);
  c += col * uAura.a * .34 * vCut.w * uRoom.y;
  c = mix(col, c, uRoom.y);
  /* In the air it is glass: what is under it, bent by its bevel. It sets when it
     lands. A thousand bright letters tumbling over black would also be a
     thousand small flashes, and glass is as bright as what is behind it. */
  float air = uRoom.y * (1. - vInk.w) * smoothstep(0., .4, vCut.w);
  if(air > 0.){
    vec2 at = w.xy - n.xy * (6. + .12 * vFoot.z);
    vec2 uv = toBed(at) / vec2(uCount);
    vec3 back = uStage;
    if(uGrid.w > 0. && all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)))){
      vec4 pic = textureLod(uPicA, uv, 2.5);
      back = mix(back, lin(pic.rgb / max(pic.a, .01)) * held(uPicA) * uUnder, pic.a * texelFetch(uHigh, ivec2(uv * vec2(uCount)), 0).b);
    }
    back = lit(back, vec3(at, uGrid.z), vec3(0., 0., 1.), 0., 1., 1.);
    c = mix(c, back * 1.05 + .006, .93 * air);
  }
  o = vec4(show(c), a);
  vec4 q = project(w);
  gl_FragDepth = clamp(.5 * q.z / q.w + .5, 0., 1.);
}`;

/* The same letters, laid flat by the lamp. */
const SHADE_V = /* glsl */ `${COMMON}${QUAT}${THING}
out vec2 vQ;
flat out vec4 vCut;
void main(){
  gl_Position = vec4(2., 2., 2., 1.);
  if(aPos.w <= 0. || aInk.w > .97) return;
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 half_ = (aCell.zw + .22) * aPos.w;
  vec3 p = aPos.xyz + spin(aSpin, vec3(k * half_, aCut.y * .5));
  float gap = uLamp.z - p.z;
  if(gap < 20.) return;
  vec3 s = uLamp + (p - uLamp) * uLamp.z / gap;
  s.z = .0;
  float up = max(aPos.z, 0.);
  gl_Position = project(s) * gap / uLamp.z;
  gl_Position.z -= .0002 * gl_Position.w;
  vQ = k * half_ / (aPos.w * 1.5) + .5;
  vec2 far = (p.xy - uLamp.xy);
  float fall = 1. / (1. + dot(far, far) / (uGlow.a * uGlow.a));
  vCut = vec4(aCut.x, aCut.z, .03 + min(up / (uLamp.z + 1.), .6) * .4,
    (1. - aInk.w) * fall * smoothstep(0., 1.5, up + aCut.y * .5 + length(aSpin.xy) * 6.) / (1. + up * up * .004));
  if(vCut.w < .03) gl_Position = vec4(2., 2., 2., 1.);
}`;
const SHADE_F = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
${FIELD}
uniform float uDark;
in vec2 vQ;
flat in vec4 vCut;
out vec4 o;
void main(){
  float f = field(vCut.x, vQ) + vCut.y;
  float a = smoothstep(.5 - vCut.z, .5 + vCut.z, f) * vCut.w * uDark;
  o = vec4(0., 0., 0., a);
}`;

/* ---- the blocks ---- */

const BLOCK_V = /* glsl */ `${COMMON}${LIGHT}
uniform sampler2D uCells;
uniform float uSnug;      // how much of its place a block fills
flat out ivec2 vI;
flat out vec3 vN;
flat out vec2 vTop;       // its height, how much picture is in it
out vec3 vP;
out vec3 vQ;
out float vHole;
void main(){
  ivec2 c = ivec2(gl_InstanceID % uCount.x, gl_InstanceID / uCount.x);
  vec4 t = texelFetch(uHigh, c, 0);
  if(t.b < .004){ gl_Position = vec4(2., 2., 2., 1.); return; }
  float h = (t.r + t.g / 255.) * TALL;
  int f = gl_VertexID / 6, v = gl_VertexID % 6;
  vec2 k = v == 0 ? vec2(0.) : v == 1 || v == 3 ? vec2(1., 0.) : v == 2 || v == 5 ? vec2(0., 1.) : vec2(1.);
  vec3 b = f == 0 ? vec3(k, 1.) : f == 1 ? vec3(k.x, 0., k.y)
    : f == 2 ? vec3(k.x, 1., k.y) : f == 3 ? vec3(0., k) : vec3(1., k);
  vN = f == 0 ? vec3(0., 0., 1.) : f == 1 ? vec3(0., -1., 0.) : f == 2 ? vec3(0., 1., 0.)
    : f == 3 ? vec3(-1., 0., 0.) : vec3(1., 0., 0.);
  vQ = vec3((b.xy - .5) * uSnug, b.z * h);
  vP = vec3(fromBed(vec2(c) + .5 + vQ.xy), uGrid.z + vQ.z * uGrid.w + .02);
  vI = c;
  vTop = vec2(h, t.b);
  if(f > 0){
    vec2 eye = toBed(uCam.xy) - vec2(c) - .5;
    if(h < .02 || dot(eye, vN.xy) < .5 * uSnug){ gl_Position = vec4(2., 2., 2., 1.); return; }
  }
  vHole = nook(vP);
  gl_Position = project(vP);
}`;
const BLOCK_F = /* glsl */ `${COMMON}${LIGHT}${PAPER}${HELD}
uniform sampler2D uPicA, uPicB, uCells;
uniform vec2 uFace;       // how dark the block is under its letter; its bevel
flat in ivec2 vI;
flat in vec3 vN;
flat in vec2 vTop;
in vec3 vP;
in vec3 vQ;
in float vHole;
out vec4 o;
void main(){
  vec2 at = vec2(vI) + .5;
  vec2 uv = (at + vQ.xy) / vec2(uCount);
  float ab = texelFetch(uCells, vI, 0).a;
  vec4 pic = vN.z > .5 ? texture(uPicA, uv) : textureLod(uPicA, uv, 3.);
  if(ab > 0.) pic = mix(pic, vN.z > .5 ? texture(uPicB, uv) : textureLod(uPicB, uv, 3.), ab);
  vec3 col = lin(pic.rgb + uPaper * (1. - pic.a)) * held(uPicA);
  float way = open_(vP, hash(gl_FragCoord.xy) * .6), hole = vHole;
  vec3 n = vN;
  if(n.z > .5){
    /* No two were cast quite level, so no two catch the lamp together. */
    vec2 tip = (vec2(hash(at + 3.), hash(at + 11.)) - .5) * .16;
    vec2 run = vec2(high(at + vec2(1., 0.)) - high(at - vec2(1., 0.)),
      high(at + vec2(0., 1.)) - high(at - vec2(0., 1.)));
    vec2 e = abs(vQ.xy) * 2.;
    vec2 cut = smoothstep(vec2(.8), vec2(.98), e) * sign(vQ.xy);
    n = normalize(vec3((tip - clamp(run * .2, -.7, .7) + cut * .9) * uFace.y, 1.));
    col *= mix(1., uFace.x, uFace.y);
  } else {
    float deep = clamp((vTop.x - vQ.z) / 5., 0., 1.);
    col *= mix(.8, .3, deep);
  }
  vec3 c = lit(col, vP, n, .16 * uFace.y, way, hole);
  c += col * uAura.a * .34;
  /* A sheet that has only just arrived is a photograph, lit as one. */
  c = mix(col, c, uRoom.y);
  if(vTop.y < 1.) c = mix(paper(vec3(vP.xy, 0.), way, hole), c, vTop.y);
  o = vec4(show(c), 1.);
}`;

/* A slow shutter, for while the letters are in the air: what was there a tenth
   of a second ago is still partly there. They leave trails, and nothing that
   goes by can flicker. */
const BLUR_F = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uFrom, uOld;
uniform float uStay;
out vec4 o;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 a = texelFetch(uFrom, c, 0).rgb, b = texelFetch(uOld, c, 0).rgb;
  o = vec4(sqrt(mix(a * a, b * b, uStay)), 1.);
}`;

const OUT_F = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uFrom;
out vec4 o;
void main(){ o = vec4(texelFetch(uFrom, ivec2(gl_FragCoord.xy), 0).rgb, 1.); }`;

export const SOURCES = {
  height: [FULL, HEIGHT_F],
  luma: [FULL, LUMA_F],
  ground: [GROUND_V, GROUND_F],
  print: [PRINT_V, PRINT_F],
  shade: [SHADE_V, SHADE_F],
  block: [BLOCK_V, BLOCK_F],
  letter: [LETTER_V, LETTER_F],
  blur: [FULL, BLUR_F],
  out: [FULL, OUT_F],
} as const satisfies Record<string, readonly [string, string]>;
