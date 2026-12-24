/**
 * THE LIGHT. Every shader the building needs, and the one idea they share:
 * the air. Haze has a colour and a thickness at each altitude, warm and
 * heavy where the billions are, dusk where YOU are, clear and cold above
 * the top 1%, and nearly nothing by the end. Every surface is seen through
 * whatever air lies between it and the lift, which is what makes a far
 * ledge far.
 *
 * Everything is placed relative to the camera before it reaches the GPU, so
 * a tower stretched to kilometres still sits still under the reader's feet.
 */

/* The site's lime, `--color-accent-mark`, in linear light. The product gives
   its accent to YOU and to the car. So does this, and to nothing else. */
const LIME = "vec3(.763, .965, .335)";
const LIME_SEEN = "vec3(.886, .985, .608)";

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const AIR = `
uniform float uQ;
uniform float uHaze;
vec3 air(float q){
  vec3 c = vec3(.34, .105, .016);
  c = mix(c, vec3(.46, .125, .035), smoothstep(.05, .17, q));
  c = mix(c, vec3(.20, .042, .165), smoothstep(.175, .25, q));
  c = mix(c, vec3(.010, .066, .30), smoothstep(.255, .34, q));
  c = mix(c, vec3(.003, .010, .062), smoothstep(.38, .60, q));
  c = mix(c, vec3(.0004, .0008, .0035), smoothstep(.62, .97, q));
  return c;
}
float thick(float q){
  float a = mix(.019, .010, smoothstep(.05, .25, q));
  a = mix(a, .0036, smoothstep(.24, .37, q));
  return mix(a, .0012, smoothstep(.38, .8, q));
}
/* rgb: light the air adds on the way; a: how much of the surface survives. */
vec4 haze(float d, float qf){
  vec3 c = vec3(0.);
  float T = 1.;
  for (int i = 0; i < 4; i++) {
    float q = mix(uQ, qf, (float(i) + .5) / 4.);
    float k = exp(-d * .25 * thick(q) * uHaze);
    c += T * (1. - k) * air(q);
    T *= k;
  }
  return vec4(c, T);
}
vec3 lamp(float q){
  vec3 c = mix(vec3(1., .50, .16), vec3(1., .66, .34), smoothstep(.08, .22, q));
  c = mix(c, vec3(.95, .82, .78), smoothstep(.24, .31, q));
  return mix(c, vec3(.42, .68, 1.), smoothstep(.31, .37, q)) + vec3(.22, .14, 0.) * smoothstep(.42, .62, q);
}
`;

const TONE = `
uniform float uExpose;
vec3 tone(vec3 c){
  /* A film curve: black stays black, and a bright lamp keeps its colour. */
  c = max(c * uExpose, 0.);
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  return pow(clamp(c, 0., 1.), vec3(1. / 2.2));
}
`;

/* At speed a picture keeps its colours and gives up its contrast: whatever is
   brighter than the light around it comes down to it, whatever is darker
   comes up, and a white shirt, a doorway and the gap between two floors go
   by as three colours at about one brightness. See CALM in the renderer. */
const EVEN = `
uniform float uCalm;
vec3 even(vec3 c, float near){
  float k = uCalm * near;
  float l = dot(pow(max(c, 0.), vec3(2.2)), vec3(.2126, .7152, .0722));
  float high = smoothstep(.36, .60, uQ);
  float at = mix(.062, .012, high);
  c = min(vec3(1.), c * pow(at / max(l, .0008), k / 2.2));
  /* And a little of the colour, or the deep oranges turn to signal red. */
  return mix(c, vec3(pow(at, 1. / 2.2)), k * .22 * (1. - high));
}
/* How tall a storey is on the picture, in pixels. */
float pitch(vec3 rel, float tall){ return tall * length(rel.xz) / dot(rel, rel); }
`;

const HASH = `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
`;

/* A negative number to a power is anything the card likes, usually not a
   number at all, so a square is a product and what a rounding error can take
   below zero is stopped there. */
const SKY = `
float sq(float x){ return x * x; }
vec3 sky(vec3 d, float q){
  float up = smoothstep(.42, .75, q);
  vec3 c = air(min(1., q + .1 + max(d.y, 0.) * .25)) * mix(1., .55, up);
  vec3 p = d * 95.;
  vec3 g = floor(p);
  float h = h31(g);
  vec3 f = fract(p) - .5 - (vec3(h31(g + 7.), h31(g + 19.), h31(g + 31.)) - .5) * .6;
  float r = dot(f, f);
  float s = step(.965, h) * exp(-r * 110.) * pow(max(0., h - .965) * 28.6, 4.) * 9.;
  vec3 p2 = d * 210.;
  vec3 g2 = floor(p2);
  float h2 = h31(g2);
  vec3 f2 = fract(p2) - .5;
  s += step(.972, h2) * exp(-dot(f2, f2) * 30.) * .5 * h31(g2 + 5.);
  float band = exp(-sq(dot(d, normalize(vec3(.5, .45, -.74))) * 3.4));
  c += up * (s * mix(vec3(.75, .85, 1.), vec3(1., .85, .7), h31(g + 3.)) * (1. + band)
     + band * vec3(.006, .009, .024));
  return c;
}
`;

const STOREYS = `
uniform sampler2D uStoreys;
/* row 0: height above the camera, radius, centre x, height to the next one
   row 1: altitude 0..1, kind, the guess-to-YOU band, - */
vec4 storey(int s, int row){ return texelFetch(uStoreys, ivec2(s, row), 0); }
`;

/* ---- the building ---- */

export const LEDGE_VS = `${HEAD}
layout(location=0) in vec3 aV;
uniform mat4 uProj;
uniform mat3 uLook;
uniform vec2 uEye;
uniform float uDepth;
uniform ivec2 uOrder;
uniform float uFocal;
${STOREYS}
${AIR}${EVEN}
out vec3 vRel;
out float vPitch;
out vec2 vUv;
out vec4 vHaze;
out vec3 vN;
flat out vec4 vS;
flat out int vPart;
void main(){
  /* Nearest storey first, then outward both ways, so the ones behind are
     mostly hidden before anybody works out what colour they are. */
  int s = uOrder.x + (gl_InstanceID + 1) / 2 * ((gl_InstanceID & 1) * 2 - 1);
  s = (s + uOrder.y * 2) % uOrder.y;
  vec4 a = storey(s, 0);
  vec4 b = storey(s, 1);
  int part = int(aV.z + .5);
  float slab = min(.42, a.w * .3);
  float rail = min(1.08, a.w * .4);
  float r = a.y, y = a.x;
  float u = aV.y;
  float t = aV.x * 6.28318530718;
  vec2 dir = vec2(cos(t), sin(t));
  vN = vec3(0., 1., 0.);
  if (part == 0) { r += u * uDepth; }
  else if (part == 1) { r += uDepth; y += u * max(0., a.w - slab * .5); vN = vec3(-dir.x, 0., -dir.y); }
  else if (part == 2) { r += u * uDepth; y -= slab; vN = vec3(0., -1., 0.); }
  else if (part == 3) { y += mix(-slab, .1 * min(1., a.w), u); vN = vec3(-dir.x, 0., -dir.y); }
  else { r += .05; y += mix(.08 * min(1., a.w), rail, u); vN = vec3(-dir.x, 0., -dir.y); }
  vRel = vec3(a.z + r * dir.x - uEye.x, y, r * dir.y - uEye.y);
  vPitch = pitch(vRel, a.w) * uFocal;
  vUv = vec2(aV.x * 6.28318530718 * a.y, u);
  vS = vec4(b.x, b.y, a.w, a.y);
  vPart = part;
  vHaze = haze(length(vRel), b.x);
  gl_Position = uProj * vec4(uLook * vRel, 1.);
}`;

export const LEDGE_FS = `${HEAD}
in vec3 vRel;
in float vPitch;
in vec2 vUv;
in vec4 vHaze;
in vec3 vN;
flat in vec4 vS;
flat in int vPart;
uniform float uTime;
uniform float uYou;
uniform float uCar;
uniform float uSpot;
uniform float uDpr;
${AIR}${TONE}${EVEN}${HASH}${SKY}
layout(location=0) out vec4 o;
const vec3 LIME = ${LIME};
const vec3 LIME_SEEN = ${LIME_SEEN};
void main(){
  float lime = 0.;
  float q = vS.x, kind = vS.y, u = vUv.y;
  float rich = smoothstep(.27, .40, q);
  vec3 L = lamp(q);
  float d = length(vRel);
  vec3 V = vRel / d;
  float far = fwidth(vUv.x);
  vec3 c = vec3(0.);
  float a = 1.;
  float car = uCar * max(0., dot(vN, -V)) / (1. + d * d * .035);
  /* Each storey burns its own amount of light; the poorest ones sag. */
  float cell = floor(q * 900. + .5);
  float burn = mix(.55 + .45 * h11(cell), 1., rich);
  burn *= 1. - .3 * (1. - smoothstep(.05, .16, q)) * (.5 + .5 * sin(uTime * 1.9 + cell * 3.1));
  /* Up where nobody is, a storey is a dark polished floor and one line of
     light. Down where everybody is, it is concrete and bare bulbs. */
  float high = smoothstep(.36, .60, q);
  if (vPart == 0) {
    vec3 base = mix(mix(vec3(.15, .115, .09), vec3(.17, .18, .21), rich), vec3(.012, .014, .02), high);
    c = base * (L * burn * (.45 + 1.1 * exp(-u * 2.2)) + car * vec3(1., .93, .82));
    c += L * burn * high * .16 * exp(-u * 9.);
    c += rich * L * .10 * pow(max(0., 1. - abs(V.y)), 4.);
    if (kind > 3.5) c += vec3(1., .96, .9) * 1.3 * exp(-sq((vUv.x - uSpot * vS.w) / 1.5)) * exp(-sq((u - .16) * 4.2));
  } else if (vPart == 1) {
    float w = mix(2.5, 5.2, rich);
    float x = vUv.x / w;
    float id = floor(x);
    float fx = abs(fract(x) - .5);
    float lit = h21(vec2(id, cell));
    float lit2 = h21(vec2(id + 31., cell));
    float soft = far / w + .004;
    vec3 base = mix(vec3(.11, .075, .05), vec3(.12, .135, .18), rich);
    /* In metres down from the ceiling: a storey can be a kilometre tall. */
    float under = (1. - u) * vS.z;
    c = base * L * burn * (.10 * (1. - high) + 1.9 * exp(-under * 1.05));
    /* Doorways. Some are open on a lit room, most are not. */
    float dw = mix(.13 + .10 * lit2, .30, rich), dh = mix(.56, .80, rich);
    float door = smoothstep(dw + soft, dw - soft, fx) * smoothstep(dh + .015, dh - .015, u);
    float open_ = smoothstep(.45, .75, lit);
    vec3 room = mix(L, mix(vec3(1., .30, .10), vec3(.35, .75, 1.), step(.5, lit2)), step(.88, lit) * (1. - rich));
    vec3 glow = room * (.03 + open_ * open_ * (1.1 + .9 * u / dh)) * (1. - .5 * fx / dw);
    glow *= mix(vec3(1.), vec3(.34, .44, .58), rich);
    c = mix(c, glow * burn, door * (1. - high));
    /* Above the money the back wall is glass and the sky comes in. */
    float glass = smoothstep(.40, .52, q);
    float mull = smoothstep(.487 - soft, .487 + soft, fx) + smoothstep(.16, .12, under);
    vec3 out_ = sky(V, q) + L * .03 * exp(-under * 1.7);
    c = mix(c, mix(out_, base * L * .05, min(1., mull)), glass);
    c += base * car * (1. - glass * .8);
  } else if (vPart == 2) {
    vec3 base = mix(vec3(.08, .06, .045), vec3(.07, .08, .10), rich) * (1. - .8 * high);
    c = base * (L * burn * .5 + car);
    float strip = smoothstep(.026, .016, abs(u - .11));
    c += L * burn * strip * 3.2;
  } else if (vPart == 3) {
    vec3 base = mix(vec3(.13, .10, .08), vec3(.15, .17, .21), rich) * (1. - .85 * high);
    c = base * (air(q) * 1.2 + car * 1.4 + L * .10);
    float line = smoothstep(.34, .18, u);
    float mark = step(.5, kind);
    c += L * burn * line * (.7 + mark * 1.6 + high * .7);
    if (kind > 1.5 && kind < 2.5) {
      float dash = smoothstep(.0, .06, .5 - abs(fract(vUv.x / 2.2) - .5) - .22);
      c = base * .5 + vec3(1., .93, .86) * 1.6 * dash;
    }
    lime = step(2.5, kind) * step(kind, 3.5) * (.25 + .75 * uYou);
  } else {
    float post = smoothstep(.028 + far, .02, abs(fract(vUv.x / 1.5) - .5) * 1.5);
    float top = smoothstep(.93, .945, u);
    float mid = smoothstep(.03, .02, abs(u - .5)) * (1. - rich);
    float pane = .05 + .10 * rich * pow(max(0., 1. - abs(dot(V, vN))), 3.);
    a = max(max(top, mid * .8), max(post * smoothstep(.25, .06, far), pane));
    vec3 base = mix(vec3(.16, .13, .11), vec3(.5, .55, .62), rich);
    c = base * (air(q) * .7 + L * .45 * burn + car * 2.);
    lime = step(2.5, kind) * step(kind, 3.5) * uYou * top;
  }
  if (kind > 2.5 && kind < 3.5 && vPart == 0) c += LIME * uYou * .30 * exp(-u * 8.);
  if (kind > 2.5 && kind < 3.5 && vPart == 2) c += LIME * uYou * .22 * exp(-u * 5.);
  /* Far storeys with nobody on them go dark, or a hundred rings of light a
     pixel apart would beat against each other and hide what is below. */
  c *= mix(1., .12 + .88 * exp(-max(0., d - 30.) / 70.), high);
  /* A storey only a few pixels tall is not lines any more, it is the tone
     its lines add up to. Drawn as lines it would beat against the screen. */
  vec3 mean = L * burn * mix(.12, .09, rich) * (1. - .93 * high);
  c = mix(mean, c, smoothstep(6., 22., vPitch));
  c = tone(c * vHaze.a + vHaze.rgb);
  c = even(c, smoothstep(8., 30., vPitch / uDpr));
  /* The accent goes on after the film curve, or it would burn out to white
     and stop being the accent. */
  c = mix(c, LIME_SEEN, lime * mix(.55, 1., vHaze.a));
  o = vec4(c, a);
}`;

/* ---- the people ---- */

export const PEOPLE_VS = `${HEAD}
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in float aPart;
layout(location=3) in vec4 iA;
layout(location=4) in vec2 iB;
uniform mat4 uProj;
uniform mat3 uLook;
uniform vec2 uEye;
uniform float uTime;
uniform float uGap;
uniform float uGapDim;
uniform float uOne;
uniform float uFocal;
${STOREYS}
${AIR}${EVEN}
out vec3 vRel;
out float vPitch;
out vec3 vN;
out vec3 vCol;
out vec3 vHead;
out vec4 vHaze;
out vec3 vLit;
out float vFoot;
flat out int vPart;
float k1(float s, float m){ return fract(s * m + s * s * 17.31); }
void rx(inout vec3 p, inout vec3 n, vec3 o, float a){
  float c = cos(a), s = sin(a); vec3 q = p - o;
  p = o + vec3(q.x, c * q.y - s * q.z, s * q.y + c * q.z);
  n = vec3(n.x, c * n.y - s * n.z, s * n.y + c * n.z);
}
void ry(inout vec3 p, inout vec3 n, vec3 o, float a){
  float c = cos(a), s = sin(a); vec3 q = p - o;
  p = o + vec3(c * q.x + s * q.z, q.y, -s * q.x + c * q.z);
  n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
}
void rz(inout vec3 p, inout vec3 n, vec3 o, float a){
  float c = cos(a), s = sin(a); vec3 q = p - o;
  p = o + vec3(c * q.x - s * q.y, s * q.x + c * q.y, q.z);
  n = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z);
}
/* What eight billion people wear: marigold, brick, indigo, football-shirt
   blue, a lot of white, a lot of denim. No yellow-green: that hue is taken. */
const vec3 WEAR[18] = vec3[18](
  vec3(.80, .36, .03), vec3(.55, .06, .035), vec3(.24, .02, .05), vec3(.06, .05, .28),
  vec3(.03, .22, .24), vec3(.02, .13, .07), vec3(.10, .30, .62), vec3(.72, .15, .02),
  vec3(.68, .10, .24), vec3(.66, .58, .44), vec3(.78, .76, .72), vec3(.025, .028, .035),
  vec3(.05, .085, .19), vec3(.20, .07, .30), vec3(.40, .24, .12), vec3(.78, .76, .72),
  vec3(.02, .06, .34), vec3(.16, .17, .19));
vec3 cloth(float h, float g){ return WEAR[int(fract(h * 5.77 + g * 3.1) * 17.99)] * (.62 + .5 * g); }
void main(){
  int s = int(iA.x + .5);
  vec4 st = storey(s, 0);
  vec4 sb = storey(s, 1);
  float seed = iB.x;
  float one = step(2.5, iB.y);
  float famous = step(1.5, iB.y) - one;
  float q = sb.x;
  float tall = iA.w;
  int part = int(aPart + .5);
  float r1 = k1(seed, 37.7), r2 = k1(seed, 91.3), r3 = k1(seed, 53.9), r4 = k1(seed, 171.1), r5 = k1(seed, 29.3);

  vec2 dir = vec2(cos(iA.y), sin(iA.y));
  float r = st.y + iA.z;
  vec3 foot = vec3(st.z + r * dir.x - uEye.x, st.x, r * dir.y - uEye.y);

  /* They stand at the rail facing the void, give or take. */
  float face = atan(-dir.x, -dir.y) + (r1 - .5) * .9 * (1. - famous);
  float child = smoothstep(1.46, 1.3, tall);
  float build = mix(.90, 1.18, r2) * mix(1., .94, child);

  vec3 p = aP, n = aN;
  vHead = vec3(0.);
  bool head = part == 1 || part == 2;
  float robe = step(.66, r3);
  if (famous > .5) robe = 0.;

  if (part == 9) {
    float len = robe * mix(.62, 1.02, step(.4, r4));
    if (robe < .5) { p = vec3(0., .58, 0.); }
    else { p.y = .6 + (p.y - .6) * len; }
  }
  if (part == 2) {
    /* The hair is a cap: pull it off the face, and let some of it fall. */
    float front = smoothstep(.0, .022, p.z) * smoothstep(.984, .970, p.y);
    p = mix(p, vec3(p.x * .7, .93 + (p.y - .93) * .5, p.z * .3), front);
    float back = smoothstep(.03, -.02, p.z) * smoothstep(.955, .89, p.y);
    float fall = step(.52, r5) * mix(.05, .16, r1);
    p.y -= back * fall;
    p.z -= back * fall * .12;
  }
  if (head) {
    vHead = vec3(p.x / .056, (p.y - .93) / .075, (p.z - .008) / .065);
    vec3 o = vec3(0., .865, 0.);
    p = o + (p - o) * mix(1., 1.32, child);
  }

  /* Arms: on the rail, folded, hanging, or a phone held up at you. */
  float pose = r4;
  float up = 0., fore = 0., inw = 0.;
  float wave = 0.;
  if (pose < .42) { up = .62; fore = .95; inw = .12; }
  else if (pose < .58) { up = .38; fore = 1.75; inw = .75; }
  else if (pose < .68) { up = 1.45; fore = 1.0; inw = .25; }
  else if (pose < .72) { up = 2.7; fore = .25; inw = -.1; wave = .35; }
  else { up = .06; fore = .16; inw = -.04; }
  if (famous > .5) { up = .1; fore = .3; inw = -.05; wave = 0.; }
  bool aL = part == 3 || part == 4 || part == 11;
  bool aR = part == 5 || part == 6 || part == 12;
  if (aL || aR) {
    float side = aL ? -1. : 1.;
    /* A phone or a wave is one arm; the other one hangs. */
    if (pose >= .58 && pose < .72 && aL && famous < .5) { up = .1; fore = .2; inw = 0.; wave = 0.; }
    vec3 el = vec3(side * .136, .637, -.002), sh = vec3(side * .116, .79, -.002);
    if (part != 3 && part != 5) {
      rx(p, n, el, -fore);
      ry(p, n, el, -side * inw);
    }
    rx(p, n, sh, -up);
    rz(p, n, sh, side * (.03 + wave * (.6 + .5 * sin(uTime * 7. + seed * 40.))));
  }
  p.xz *= part == 1 || part == 2 || part == 10 ? 1. : build;

  /* Heads turn to keep the lift in sight. Not everybody looks. */
  float notice = step(.10, r2);
  if (head) {
    vec3 at = -(foot + vec3(0., tall * .93, 0.));
    float cf = cos(-face), sf = sin(-face);
    vec3 l = vec3(cf * at.x + sf * at.z, at.y, -sf * at.x + cf * at.z);
    float yaw = clamp(atan(l.x, l.z), -1.25, 1.25);
    float pit = clamp(atan(l.y, length(l.xz)), -.75, 1.2);
    yaw *= notice; pit = mix(-.5, pit, notice);
    vec3 o = vec3(0., .868, -.004);
    rx(p, n, o, -pit * .92);
    ry(p, n, o, yaw);
  }
  /* Weight shifting from foot to foot. */
  float sway = sin(uTime * (1. + r1) + seed * 60.) * .012 + sin(uTime * 2.3 + seed * 90.) * .005;
  p.x += sway * p.y * p.y;
  p.z += .03 * p.y * p.y * step(pose, .42);

  vec3 w = p * tall;
  vec3 dummy = vec3(0.);
  ry(w, n, dummy, face);
  vRel = foot + w;
  vPitch = pitch(vRel, st.w) * uFocal;
  vN = n;
  vFoot = p.y;

  vec3 skin = mix(vec3(.62, .36, .23), vec3(.085, .035, .018), pow(r5, .8));
  skin = mix(skin, vec3(.74, .47, .34), step(.86, r1));
  vec3 hair = mix(vec3(.012, .009, .008), vec3(.10, .045, .02), step(.8, r2));
  hair = mix(hair, vec3(.42, .40, .38), step(.92, r3));
  vec3 shirt = cloth(r1, r3);
  vec3 pants = mix(vec3(.035, .05, .11), vec3(.05, .045, .04), step(.5, r2));
  pants = mix(pants, cloth(r2, r4) * .7, step(.74, r1));
  /* Scarves, caps and headcloths take the hair's place on some. */
  float scarf = step(.80, fract(seed * 611.3));
  hair = mix(hair, cloth(r4, r5), scarf);
  if (famous > .5) { shirt = vec3(.80, .80, .82); pants = vec3(.70, .70, .74); hair = vec3(.03); }
  bool bare = part == 1 || part == 10 || part == 11 || part == 12 || ((part == 4 || part == 6) && r2 > .45 && famous < .5);
  vCol = bare ? skin : part == 2 ? hair : part == 7 ? pants : part == 8 ? vec3(.03) : part == 9 ? mix(cloth(r1 + .13, r4), shirt, .6) : shirt;

  vLit = lamp(q);
  float band = sb.z;
  /* The gap: every figure between the guess and YOU, lit; the rest wait. More
     light, never more white: they stay the people they were. */
  float g = step(.5, iB.y) * step(iB.y, 1.5) * uGap + one * uOne;
  vCol = mix(vCol, vCol * 1.25 + vec3(.012, .009, .006), g);
  vLit = mix(vLit, vLit * 1.1 + vec3(1.15, 1., .82), g);
  vLit *= 1. - max(uGapDim, uOne * .6) * (1. - min(1., g)) * .6;
  if (famous > .5) vLit = vec3(1.9, 1.85, 1.75);
  vPart = part;
  vHaze = haze(length(vRel), q);
  gl_Position = uProj * vec4(uLook * vRel, 1.);
}`;

export const PEOPLE_FS = `${HEAD}
in vec3 vRel;
in float vPitch;
in vec3 vN;
in vec3 vCol;
in vec3 vHead;
in vec4 vHaze;
in vec3 vLit;
in float vFoot;
flat in int vPart;
uniform float uCar;
uniform float uFace;
uniform float uQ;
uniform float uDpr;
${TONE}${EVEN}
layout(location=0) out vec4 o;
void main(){
  vec3 N = normalize(vN);
  float d = length(vRel);
  vec3 V = -vRel / d;
  vec3 col = vCol;
  if (vPart == 1) {
    /* A face: eyes, brows and a mouth, drawn only while they would be
       larger than a pixel. */
    vec3 h = vHead;
    float px = max(length(dFdx(h.xy)), length(dFdy(h.xy)));
    float show = smoothstep(.34, .12, px) * step(0., h.z);
    vec2 e = vec2(abs(h.x) - .40, h.y - .06);
    float eye = smoothstep(1.25, .8, length(e / vec2(.17, .085)));
    float iris = smoothstep(1.3, .8, length((e - vec2(0., .01)) / vec2(.085, .085)));
    float brow = smoothstep(1.2, .7, length((e - vec2(.02, .21)) / vec2(.21, .045)));
    float mouth = smoothstep(1.2, .6, length((h.xy - vec2(0., -.50)) / vec2(.25, .05)));
    float nose = smoothstep(1., .2, length((h.xy - vec2(.07, -.18)) / vec2(.10, .16)));
    col *= 1. - show * nose * .3;
    col = mix(col, vec3(.75), show * eye);
    col = mix(col, vec3(.01), show * iris);
    col = mix(col, vec3(.02), show * brow * .8);
    col = mix(col, col * vec3(.45, .22, .2), show * mouth);
  }
  float top = .5 + .5 * N.y;
  float rim = pow(clamp(1. - dot(N, V), 0., 1.), 2.6);
  float key = max(0., dot(N, normalize(vec3(V.x * .5, 1., V.z * .5))));
  vec3 c = col * vLit * (.10 + 1.15 * key * key + .12 * top);
  c += vLit * rim * .22 * (.3 + .7 * top);
  /* The lift carries its own lamp; faces catch it as it goes by. */
  float car = uCar / (1. + d * d * .028);
  c += col * vec3(1., .93, .82) * car * (max(0., dot(N, V)) * 1.5 + .1);
  c *= .45 + .55 * smoothstep(0., .22, vFoot);
  c = c * vHaze.a + vHaze.rgb;
  o = vec4(even(tone(c), smoothstep(8., 30., vPitch / uDpr)), 1.);
}`;

/* ---- the lift, its cables, and everything it leaves in the air ---- */

export const CAR_VS = `${HEAD}
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in float aGlow;
uniform mat4 uProj;
uniform mat3 uLook;
uniform vec3 uCarAt;
out vec3 vRel;
out vec3 vN;
out float vGlow;
void main(){
  vRel = aP + uCarAt;
  vN = aN;
  vGlow = aGlow;
  gl_Position = uProj * vec4(uLook * vRel, 1.);
}`;

export const CAR_FS = `${HEAD}
in vec3 vRel;
in vec3 vN;
in float vGlow;
uniform float uLime;
${AIR}${TONE}
layout(location=0) out vec4 o;
void main(){
  vec3 N = normalize(vN);
  vec3 V = -normalize(vRel);
  float rim = pow(max(0., 1. - abs(dot(N, V))), 3.);
  vec3 sky = air(uQ) * 1.4 + lamp(uQ) * .08;
  vec3 c = vec3(.055, .058, .065) * (sky * (.7 + .5 * N.y) * 3. + max(0., dot(N, V)) * .5) + sky * rim * .8;
  o = vec4(mix(tone(c), ${LIME_SEEN} * uLime, step(.5, vGlow)), 1.);
}`;

/* Lamps on the guide rails and motes in the air, one quad each, stretched
   along the ride by how fast it is going. */
export const SPARK_VS = `${HEAD}
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 iP;
layout(location=2) in vec4 iC;
uniform mat4 uProj;
uniform mat3 uLook;
uniform float uStretch;
${AIR}
out vec2 vQ;
out vec3 vC;
void main(){
  vec3 c = iP.xyz;
  float d = length(c);
  vec3 up = vec3(0., 1., 0.);
  vec3 side = normalize(cross(up, c) + vec3(1e-4, 0., 0.));
  float w = max(iP.w, d * .0011);
  vec3 lift = abs(c.y) / d > .985 ? normalize(cross(side, c)) * w : up * (w + uStretch * .5);
  vec3 p = c + side * aQ.x * w + lift * aQ.y;
  vQ = aQ;
  float thin = iP.w / w;
  vC = iC.rgb * thin / (1. + uStretch * iC.a) * exp(-d * thick(uQ) * uHaze * 1.2);
  gl_Position = uProj * vec4(uLook * p, 1.);
}`;

export const SPARK_FS = `${HEAD}
in vec2 vQ;
in vec3 vC;
layout(location=0) out vec4 o;
void main(){
  float a = exp(-vQ.x * vQ.x * 3.5) * smoothstep(1., .5, abs(vQ.y));
  o = vec4(vC * a, 0.);
}`;

/* ---- behind everything ---- */

export const BACK_VS = `${HEAD}
layout(location=0) in vec2 aQ;
out vec2 vQ;
void main(){ vQ = aQ; gl_Position = vec4(aQ, .99999, 1.); }`;

export const BACK_FS = `${HEAD}
in vec2 vQ;
uniform mat3 uLook;
uniform vec2 uLens;
uniform vec4 uGround;
uniform float uHole;
${AIR}${TONE}${HASH}${SKY}
layout(location=0) out vec4 o;
void main(){
  vec3 d = normalize(transpose(uLook) * vec3(vQ * uLens, -1.));
  vec3 c = d.y > 0. ? sky(d, uQ) : air(max(0., uQ - .06));
  float a = 1.;
  if (d.y > 0.) { vec4 h = haze(60., min(1., uQ + .12)); c = c * h.a + h.rgb; }
  /* The ground. It is the page: a round hole at the foot of the shaft with
     the reader's own page in it, seen through whatever haze is between. */
  float t = uGround.x / d.y;
  if (d.y < 0. && t > 0.) {
    vec2 at = d.xz * t - uGround.yz;
    float r = length(at);
    float edge = fwidth(r) * 1.5;
    vec4 h = haze(t, 0.);
    float in_ = smoothstep(uGround.w + edge, uGround.w - edge, r);
    vec3 floor_ = vec3(.10, .055, .025) + lamp(0.) * .25 * exp(-max(0., r - uGround.w) * .3);
    c = floor_ * h.a + h.rgb;
    a = 1. - in_ * h.a * uHole;
    c = mix(c, h.rgb, in_ * uHole);
  }
  o = vec4(tone(c), a);
}`;

/* ---- signs: words standing in the building ---- */

export const SIGN_VS = `${HEAD}
layout(location=0) in vec2 aQ;
uniform mat4 uProj;
uniform mat3 uLook;
uniform vec3 uAt;
uniform vec3 uX;
uniform vec3 uY;
uniform vec4 uCrop;
out vec2 vT;
void main(){
  vec3 p = uAt + uX * aQ.x + uY * aQ.y;
  vT = mix(uCrop.xy, uCrop.zw, vec2(aQ.x * .5 + .5, .5 - aQ.y * .5));
  gl_Position = uProj * vec4(uLook * p, 1.);
}`;

export const SIGN_FS = `${HEAD}
in vec2 vT;
uniform sampler2D uInk;
uniform float uShow;
uniform float uGain;
layout(location=0) out vec4 o;
void main(){
  vec4 t = texture(uInk, vT);
  o = vec4(t.rgb * uGain, t.a) * uShow;
}`;

/* ---- the camera's own faults ---- */

export const BLOOM_FS = `${HEAD}
in vec2 vQ;
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform float uCut;
layout(location=0) out vec4 o;
void main(){
  vec2 uv = vQ * .5 + .5;
  vec3 c = vec3(0.);
  float w = 0.;
  for (int i = -4; i <= 4; i++) {
    float g = exp(-float(i * i) * .11);
    vec3 s = texture(uFrom, uv + uStep * float(i)).rgb;
    float l = max(s.r, max(s.g, s.b));
    if (uCut > 0.) s *= smoothstep(uCut, 1., l);
    c += s * g; w += g;
  }
  o = vec4(c / w, 1.);
}`;

/* The dwell's window has no edge: it thins out into the page. */
const EDGE = `
uniform vec4 uWindow;
float edge(vec2 q){
  vec2 m = smoothstep(vec2(1.), 1. - uWindow.xy, abs(q));
  return uWindow.z > .5 ? smoothstep(0., 1., m.x * m.y) : 1.;
}
`;

export const FINISH_FS = `${HEAD}
in vec2 vQ;
uniform sampler2D uScene;
uniform sampler2D uDeep;
uniform sampler2D uGlowA;
uniform sampler2D uGlowB;
uniform mat4 uProj;
uniform mat3 uLook;
uniform vec2 uLens;
uniform vec3 uMove;
uniform mat3 uTurn;
uniform vec2 uPx;
${EDGE}
uniform float uSeed;
uniform float uKick;
uniform float uFade;
uniform float uNear;
uniform sampler2D uPast;
uniform float uKeep;
uniform float uTrail;
uniform float uPage;
uniform float uDpr;
layout(location=0) out vec4 o;
layout(location=1) out vec4 oPast;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float glare(vec3 c){ return dot(c * c, vec3(.2126, .7152, .0722)); }
/* From where it was to where it is, in the units of the texture. */
vec2 path(vec3 was){
  if (was.z > -.2) return vec2(0.);
  vec2 b = (vQ + was.xy / (was.z * uLens)) * .5;
  float l = length(b);
  return b * min(l, .24) / max(l, 1e-5);
}
void main(){
  vec2 uv = vQ * .5 + .5;
  float z = texture(uDeep, uv).r * 2. - 1.;
  float dist = uProj[3][2] / (z + uProj[2][2]);
  /* Smear each point along the path it took across the frame while the
     shutter was open. The lift moved with us, so only a turn of the head
     smears that; and then it smears over what is behind it, as it would. */
  vec3 ray = vec3(vQ * uLens, -1.) * dist;
  vec2 spin = path(uTurn * ray);
  vec2 blur = dist > uNear ? path(uTurn * (ray + uLook * uMove)) : spin;
  bool turning = dot(spin, spin) > .25 * dot(blur, blur);
  float j = ign(gl_FragCoord.xy + uSeed * 5.588);
  vec4 c = vec4(0.);
  float n = 0.;
  float hull = (uProj[3][2] / uNear - uProj[2][2]) * .5 + .5;
  vec2 ca = vQ * dot(vQ, vQ) * uKick * .006;
  /* Most of the picture is standing still most of the time. */
  float smear = length(blur / uPx);
  float here = glare(texture(uScene, uv).rgb);
  int taps = smear < .7 && uKick < .01 ? 1 : smear < 14. ? 5 : smear < 60. ? 9 : 14;
  for (int i = 0; i < taps; i++) {
    vec2 at = taps == 1 ? uv : uv - blur * ((float(i) + j) / float(taps) - .5);
    /* What is behind the lift must not borrow its colour. */
    vec4 s = texture(uScene, at);
    if (taps > 1 && dist > uNear && texture(uDeep, at).r < hull && (!turning || glare(s.rgb) < here)) continue;
    n += 1.;
    if (uKick > .01 && dist > uNear) { s.r = texture(uScene, at + ca).r; s.b = texture(uScene, at - ca).b; }
    /* Light adds up as light, not as numbers in a file: a lamp among dark
       samples stays a lamp, and draws a line. */
    c += vec4(s.rgb * s.rgb, s.a);
  }
  c = n > 0. ? c / n : texture(uScene, uv);
  if (n > 0.) c.rgb = sqrt(c.rgb);
  vec3 glow = texture(uGlowA, uv).rgb * .55 + texture(uGlowB, uv).rgb * .60;
  c.rgb = 1. - (1. - min(c.rgb, 1.)) * (1. - min(glow, 1.) * .8);
  float v = 1. - .34 * dot(vQ, vQ) * .5;
  c.rgb *= v;
  c.rgb += (j - .5) * (3.2 / 255.) * c.a;
  /* A long exposure: what was here a moment ago is still partly here. The
     lift never is. It rides with the camera, so it leaves no trail; what is
     remembered in its place is whatever is right beside it, or it would leave
     a hole in the light as it moved off. */
  oPast = vec4(0.);
  if (uTrail > .5) {
    vec4 now = c;
    vec2 from = uv;
    if (dist <= uNear)
      for (int i = 0; i < 24; i++) {
        float a = float(i) * 2.39996;
        vec2 to = uv + vec2(cos(a), sin(a)) * uPx * uDpr * (4. + 2.2 * float(i));
        if (texture(uDeep, to).r > hull) { from = to; now = texture(uScene, to); break; }
      }
    vec4 p = texture(uPast, from);
    oPast = vec4(sqrt(mix(now.rgb * now.rgb, p.rgb * p.rgb, uKeep)), mix(now.a, p.a, uKeep));
    if (dist > uNear) c = oPast;
    /* Over a white page the lift would be black bars swinging across a light.
       It starts as an outline on the page and darkens as the page goes. */
    float dark = glare(oPast.rgb + (1. - oPast.a) * uPage) - glare(c.rgb + (1. - c.a) * uPage);
    if (dist <= uNear && dark > .08) c = mix(oPast, c, .08 / dark);
  }
  o = c * edge(vQ) * uFade;
}`;

/* A picture that was kept for the next one, put on the page. */
export const SHOW_FS = `${HEAD}
in vec2 vQ;
uniform sampler2D uScene;
uniform float uFade;
${EDGE}
layout(location=0) out vec4 o;
void main(){ o = texture(uScene, vQ * .5 + .5) * edge(vQ) * uFade; }`;
