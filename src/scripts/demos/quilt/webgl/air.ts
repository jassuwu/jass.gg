import { CURVE_FN, HEAD, SKY_FN, THROUGH_FN, WIND_FN } from "./glsl";

/** Things that aren't grass: the hand, dew, dust, fireflies, string and tags. */

/**
 * Down among the blades a hand isn't a spot on the ground. It's held out in
 * front of you, so it parts everything on the way to it and a bit beyond, or
 * you'd never see that it did anything. How firmly it has hold of p, and which
 * way that goes: out to both sides, and over, away from you.
 */
const PARTED = /* glsl */ `
float parted(vec2 p, vec4 palm, out vec2 aim) {
  vec2 v = p - uEye.xz, a = palm.xy - uEye.xz, b = palm.zw - uEye.xz;
  float far = length(b) + 1.1;
  a = normalize(a + 1e-5);
  b = normalize(b + 1e-5);
  vec2 right = vec2(-b.y, b.x);
  float deep = dot(v, b), was = dot(v, vec2(-a.y, a.x)), now = dot(v, right);
  // a quick one is somewhere else a frame later, and was everywhere in between
  float off = was * now < 0. ? 0. : min(abs(was), abs(now));
  float wide = .1 + .34 * uUp.w * deep;
  aim = b * .85 + right * clamp(now / wide * 2.5, -1., 1.) * 1.5;
  return deep < 0. ? 0. : (1. - smoothstep(.4, 1., off / wide)) * smoothstep(.1, .3, deep) * (1. - smoothstep(far - .7, far, deep));
}
`;

/**
 * Where a hand has been. A quick one is over a blade for a frame or two, which
 * is no time for a spring, so every spot it crossed remembers which way it was
 * laid and for how much longer.
 */
export const WAKE_FS =
  HEAD +
  PARTED +
  /* glsl */ `
in vec2 vUv;
out vec4 o; // the way it's laid, 1 when it's just happened down to 0, 0
uniform sampler2D uWake;
uniform vec4 uPalm;   // from xz, to xz
uniform vec4 uTouch;  // radius, is it moving, dt, 0
void main() {
  vec2 p = uField.xy + vUv / uField.zw;
  vec4 w = textureLod(uWake, vUv, 0.);
  // no two tufts take as long about it
  float slow = 1. + .22 * sin(p.x * 5.1 + 2. * sin(p.y * 3.7)) * sin(p.y * 6.3 + p.x);
  w.z = max(0., w.z - uTouch.z / (1.5 * slow));
  vec2 way = uPalm.zw - uPalm.xy;
  float len = length(way);
  if (uTouch.y > 0. && len > 1e-4) {
    vec2 on = way / len;
    vec2 d = p - uPalm.xy;
    float t = dot(d, on);
    float grip = 1. - smoothstep(.55, 1., distance(p, uPalm.xy + on * clamp(t, 0., len)) / uTouch.x);
    // along with the palm in the middle, and out to the sides of it
    vec2 laid = normalize(on * .75 + (d - on * t) / uTouch.x * 1.9) * 1.75;
    if (among() > 0.) {
      vec2 aim;
      grip = mix(grip, parted(p, uPalm, aim), among());
      vec2 over = normalize(uPalm.zw - uEye.xz);
      over += vec2(-over.y, over.x) * .6 * sin(p.x * 9.3 + 3. * sin(p.y * 7.1));
      laid = mix(laid, normalize(over) * 1.75, among());
    }
    w.xy = mix(w.xy, laid, smoothstep(-.12, .12, grip - w.z));
    w.z = max(w.z, grip);
  }
  o = vec4(w.xyz, 0.);
}`;

/**
 * The hand, as a field of springs. Each cell remembers how far the grass is
 * pushed over and how fast it's moving, so it comes back past upright and
 * shivers before it settles.
 */
export const HAND_FS =
  HEAD +
  PARTED +
  /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uState;
uniform sampler2D uWake;
uniform vec4 uPalm;   // from xz, to xz
uniform vec4 uTouch;  // radius, how heavy it is, dt, 0
void main() {
  vec2 p = uField.xy + vUv / uField.zw;
  vec4 s = textureLod(uState, vUv, 0.);
  vec2 way = uPalm.zw - uPalm.xy;
  float len = dot(way, way);
  float t = len > 1e-6 ? clamp(dot(p - uPalm.xy, way) / len, 0., 1.) : 1.;
  vec2 d = p - (uPalm.xy + way * t);
  float r = length(d) / uTouch.x;
  float grip = uTouch.y * (1. - smoothstep(.35, 1., r));
  // away from the palm, and dragged along with it
  vec2 aim = normalize(d + 1e-4) * (1.75 - .5 * r) + way * min(3., .9 / max(.06, length(way)));
  if (among() > 0.) {
    vec2 out_;
    grip = mix(grip, uTouch.y * parted(p, uPalm, out_), among());
    aim = mix(aim, out_, among());
  }
  // flattened, it takes its time getting up. nearly there, it's a spring again
  float flat_ = smoothstep(.35, 1.25, length(s.xy));
  float k = mix(mix(78., 13., flat_), 620., grip), c = mix(mix(3., 7.5, flat_), 34., grip);
  vec2 to = aim * grip * step(.001, grip);
  // from further off a parting that closes behind the hand is never seen, so
  // there it stays down, eases up, and is let go of while it still has a spring
  vec4 w = textureLod(uWake, vUv, 0.);
  float held = uWind.w * smoothstep(.2, .3, w.z);
  // and from among them it closes slowly enough to look through
  held = max(held, among() * (1. - grip) * smoothstep(.02, .15, w.z));
  to = mix(to, w.xy * smoothstep(0., .72, w.z), held);
  k = mix(k, 800., held);
  c = mix(c, 50., held);
  vec2 a = (to - s.xy) * k - s.zw * c;
  s.zw += a * uTouch.z;
  s.xy += s.zw * uTouch.z;
  o = clamp(s, vec4(-2.6, -2.6, -40., -40.), vec4(2.6, 2.6, 40., 40.));
}`;

/** Dew: drops on the near blades, each one a lens with the meadow in it. */
export const DEW_VS =
  HEAD +
  THROUGH_FN +
  WIND_FN +
  CURVE_FN +
  /* glsl */ `
layout(location = 0) in uint aId;
uniform vec4 uLod;
out vec3 vPos;
flat out vec4 vDrop; // size in px, seed, light, cover
void main() {
  Blade b = fetchBlade(int(aId));
  float k = float(gl_VertexID);
  float r1 = fract(b.seed * 71.7 + k * .381);
  float r2 = fract(b.seed * 193.1 + k * .719);
  float r3 = fract(b.seed * 37.9 + k * .557);
  gl_Position = vec4(2., 2., 2., 1.);
  gl_PointSize = 1.;
  vPos = vec3(0.); vDrop = vec4(0.);
  if (r1 > uLife.x * (k < .5 ? .42 : .3) || b.type > 1.5 || b.up < .9) return;
  float s = k < .5 ? .985 : .3 + .65 * r2;
  vec3 p = along(b, s);
  vec3 T = heading(b, s);
  vec3 S = normalize(vec3(-b.lean.y, 0., b.lean.x) + 1e-4);
  // a fine wetness, and now and then a drop
  float size = mix(.0028, .0135, r3 * r3 * r3 * r3) * (k < .5 ? 1.2 : 1.) * mix(.6, 1., sat(b.width * 40.));
  // on the blade, and hanging off the tip
  p += k < .5 ? vec3(0., -size * .6, 0.) : normalize(cross(S, T)) * size * .7 + S * (r2 - .5) * b.width * .6;
  vec3 world = p + vec3(0., b.foot, 0.);
  float deep = dot(world - uEye.xyz, uFwd.xyz);
  if (deep < .2) return;
  float px = size / (deep * uLens.z) * 2.;
  float shown = max(px, 1.7);
  vDrop = vec4(shown, r2, exp(-tauAt(p.xz, p.y) * .9), min(1., px * px / (shown * shown) * 1.6));
  vPos = world - normalize(world - uEye.xyz) * size * .5;
  gl_PointSize = shown + 1.;
  gl_Position = uVP * vec4(vPos, 1.);
}`;

export const DEW_FS =
  HEAD +
  SKY_FN +
  /* glsl */ `
in vec3 vPos;
flat in vec4 vDrop;
out vec4 o;
uniform sampler2D uBefore; // the last frame, half size
/** What's out there that way: the picture itself where it can see it. */
vec3 around(vec3 d) {
  vec3 out_ = d.y > 0. ? skyBase(d) : mix(uLow.rgb * .3, uOver.rgb * vec3(.09, .17, .04), sat(-d.y * 5.));
  vec4 q = uVP * vec4(vPos + d * 2.2, 1.);
  if (q.w < .05) return out_;
  vec2 uv = q.xy / q.w * .5 + .5;
  vec2 e = smoothstep(vec2(0.), vec2(.12), uv) * (1. - smoothstep(vec2(.88), vec2(1.), uv));
  return mix(out_, textureLod(uBefore, uv, 0.).rgb, e.x * e.y);
}
void main() {
  vec2 q = (gl_PointCoord * 2. - 1.) * vec2(1., -1.) * (vDrop.x + 1.) / vDrop.x;
  float r2 = dot(q, q);
  float edge = 1. - smoothstep(1. - 2.6 / vDrop.x, 1., sqrt(r2));
  if (edge <= 0.) discard;
  vec3 I = normalize(vPos - uEye.xyz);
  float z = sqrt(max(0., 1. - r2));
  vec3 N = normalize(uRight.xyz * q.x + uUp.xyz * q.y - uFwd.xyz * z);
  // in through the front, across, and out of the back of a ball of water
  vec3 a = refract(I, N, 1. / 1.333);
  vec3 back = normalize(N - 2. * dot(N, a) * a);
  vec3 b = refract(a, -back, 1.333);
  if (dot(b, b) < .5) b = a;
  vec3 c = around(b) * .92;
  vec3 L = uSunAt.xyz;
  float lit = vDrop.z;
  float s = max(0., dot(b, L));
  c += uSunCol.rgb * lit * (pow(s, 90.) * 1.1 + pow(s, 900.) * 9.);
  float f = .02 + .98 * pow(1. - max(0., dot(-I, N)), 5.);
  vec3 r = reflect(I, N);
  c = mix(c, r.y > 0. ? skyBase(r) : uOver.rgb * .07, f);
  // it's water: at night, with next to nothing in it, it's still no black bead
  c = max(c, around(I) * .55);
  c += uSunCol.rgb * lit * pow(max(0., dot(r, L)), 500.) * 6.;
  // too small to be a lens: a spark that comes and goes as the blade moves
  float tiny = 1. - smoothstep(2.5, 6., vDrop.x);
  float spark = pow(.5 + .5 * sin(uEye.w * 2.1 + vDrop.y * 90. + vPos.x * 40.), 10.);
  // and most of them only ever faintly
  float luck = fract(vDrop.y * 57.3);
  luck = .06 + luck * luck * luck * luck;
  c = mix(c, uSunCol.rgb * lit * (.12 + 5. * spark * luck), tiny);
  // with nothing to shine it isn't there: it would only be a hole in the grass
  float shine = min(1., dot(c, vec3(4.)));
  o = vec4(c, edge * mix(vDrop.w * mix(.3, 1., min(1., luck * 2.)) * shine, 1., 1. - tiny));
}`;

const SPRITE = /* glsl */ `
uniform sampler2D uDepth;
float blurOf(float d) { return clamp(uFocus.y * (d - uFocus.x) / d * uLens.w, -uFocus.z, uFocus.z); }
/**
 * How much of a light there's something in front of, at a pixel. A sharp blade
 * cuts across the disc it's blurred into. One that's as blurred as the light is
 * covers all of the disc or none, so that's asked once, at the middle.
 */
float hidden(vec2 at, float deep, bool middle) {
  float n = uFocus.w, f = uFwd.w, own = blurOf(deep), hid = 0.;
  for (int i = 0; i < 4; i++) {
    vec2 off = vec2(i & 1, i >> 1) * 2. - 1.;
    off = (off * 1.4 + vec2(-off.y, off.x) * .6) * (middle ? 2.5 : 1.);
    float z = textureLod(uDepth, (at + off) / uLens.xy, 0.).r;
    float d = 2. * n * f / (f + n - (z * 2. - 1.) * (f - n));
    float alike = abs(own) > .5 ? sat(blurOf(d) / own) : 0.;
    hid += (1. - smoothstep(-.02, .03 + deep * .01, d - deep)) * (middle ? alike : 1. - alike) * .25;
  }
  return hid;
}
/** What's left of one, seen past whatever is at its middle. */
float past(vec4 at, float deep) { return 1. - hidden((at.xy / at.w * .5 + .5) * uLens.xy, deep, true); }
/** And past whatever is at this pixel. They're drawn at half size. */
float behind(vec2 frag, float deep) { return 1. - hidden(frag * 2., deep, false); }
`;

/** Dust and pollen. Only there where the light is, which is the point of it. */
export const DUST_VS =
  HEAD +
  SPRITE +
  THROUGH_FN +
  WIND_FN +
  /* glsl */ `
uniform vec4 uBox; // middle xz, size, height
uniform float uBox2; // how bright
out vec3 vCol;
out float vDeep;
flat out float vSharp;
void main() {
  float i = float(gl_VertexID);
  vec3 h = fract(vec3(i * .7548776662, i * .5698402911, i * .4301597089) + vec3(.13, .57, .71));
  float r = fract(i * .6180339887);
  float t = uEye.w;
  vec3 box = vec3(uBox.z, uBox.w, uBox.z);
  vec3 drift = vec3(uWind.x * .16, .012, uWind.y * .16) * t * (.4 + r) / box;
  vec3 q = fract(h + drift);
  vec3 p = vec3(uBox.x, 0., uBox.y) + (q - vec3(.5, 0., .5)) * box;
  p += .06 * vec3(sin(t * .9 + r * 40.), sin(t * .7 + r * 70.), cos(t * .8 + r * 55.));
  vec3 fade3 = smoothstep(vec3(0.), vec3(.12), q) * (1. - smoothstep(vec3(.88), vec3(1.), q));
  vec3 world = p;
  vec3 v = world - uEye.xyz;
  vDeep = dot(v, uFwd.xyz);
  gl_Position = vec4(2., 2., 2., 1.);
  gl_PointSize = 1.;
  vCol = vec3(0.);
  vSharp = 1.;
  if (vDeep < .15) return;
  float luck = fract(r * 57.31);
  float size = .0016 + .0036 * r * r;
  float px = size / (vDeep * uLens.z);
  float blur = abs(blurOf(vDeep));
  float rad = (px + blur + .7) * .5;
  // a mote is only seen against the light, and there most of them only just
  float c = max(0., dot(normalize(v), uSunAt.xyz));
  vec3 lit = uSunCol.rgb * through(tauAt(p.xz, p.y)) * (.004 + .4 * pow(c, 90.) + 2.6 * pow(c, 400.));
  lit *= .12 + 2.6 * luck * luck * luck * luck;
  // and one right at the lens is a stain on it
  lit *= 1. - smoothstep(.006, .016, rad * 2. / uLens.y);
  vCol = lit * uLife.y * uBox2 * fade3.x * fade3.y * fade3.z * (1. - uBed.w)
    * min(1., 3. * (px * px + .3) / (4. * rad * rad));
  vSharp = 1. / max(1., rad);
  gl_PointSize = rad * 2. + 1.;
  gl_Position = uVP * vec4(world, 1.);
  vCol *= past(gl_Position, vDeep);
}`;

/** What a hand shakes out of the tall heads: it goes up a little and off downwind. */
export const SEED_VS =
  HEAD +
  SPRITE +
  THROUGH_FN +
  /* glsl */ `
layout(location = 0) in vec4 aSeed; // where it came loose, and when
uniform float uNow;
out vec3 vCol;
out float vDeep;
flat out float vSharp;
void main() {
  float i = float(gl_VertexID);
  vec3 h = fract(vec3(i * .7548776662, i * .5698402911, i * .4301597089) + aSeed.w * 7.3);
  float age = uNow - aSeed.w, life = 1.3 + 1.5 * h.y;
  gl_Position = vec4(2., 2., 2., 1.);
  gl_PointSize = 1.;
  vCol = vec3(0.); vDeep = 1.; vSharp = 1.;
  if (age < 0. || age > life) return;
  float out_ = 1. - exp(-age * 3.);
  vec3 p = aSeed.xyz + vec3(h.x - .5, .15 + .45 * h.z, h.y - .5) * vec3(.9, 1., .9) * out_;
  p.xz += uWind.xy * age * (.25 + .5 * h.x);
  p += .05 * vec3(sin(age * 5. + h.x * 40.), sin(age * 3.7 + h.y * 40.) - 1.5 * age, cos(age * 4.3 + h.z * 40.));
  vec3 v = p - uEye.xyz;
  vDeep = dot(v, uFwd.xyz);
  if (vDeep < .15) return;
  float px = (.006 + .01 * h.z * h.z) / (vDeep * uLens.z);
  float blur = abs(blurOf(vDeep));
  float rad = (px + blur + .7) * .5;
  float c = max(0., dot(normalize(v), uSun.xyz));
  vec3 lit = uSunCol.rgb * through(tauAt(p.xz, p.y)) * (.35 + .5 * pow(c, 4.) + 1.4 * pow(c, 24.));
  // the lens doesn't get any on it
  lit *= 1. - smoothstep(.006, .016, rad * 2. / uLens.y);
  // only a few of them turn to the light as they go
  float turned = .5 + .5 * sin(age * (3. + 5. * h.x) + h.y * 40.);
  vCol = lit * uLife.y * mix(.3, 1., uWind.w) * (.1 + .8 * turned * turned * h.z * h.z) * smoothstep(0., .08, age) * (1. - smoothstep(.45, 1., age / life)) * (1. - uBed.w)
    * min(1., 3. * (px * px + .3) / (4. * rad * rad));
  vSharp = 1. / max(1., rad);
  gl_PointSize = rad * 2. + 1.;
  gl_Position = uVP * vec4(p, 1.);
  vCol *= past(gl_Position, vDeep);
}`;

export const DUST_FS =
  HEAD +
  SPRITE +
  /* glsl */ `
in vec3 vCol;
in float vDeep;
flat in float vSharp;
out vec4 o;
void main() {
  float r = length(gl_PointCoord * 2. - 1.);
  // out of focus it has no edge: a disc with one is a sticker
  float disc = mix(1.7 * pow(max(0., 1. - r * r), 1.7), 1. - smoothstep(1. - vSharp, 1., r), vSharp * vSharp);
  o = vec4(vCol * disc * behind(gl_FragCoord.xy, vDeep), 0.);
}`;

/**
 * Mist lying on the ground, marched through a few steps at a time. The grass
 * shades it, so the light comes through the gaps between tall days in shafts.
 */
export const MIST_FS =
  HEAD +
  SKY_FN +
  THROUGH_FN +
  /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uDepth;
uniform sampler2D uNoise;
void main() {
  vec3 d = rayTo(vUv);
  float z = textureLod(uDepth, vUv, 0.).r;
  float n = uFocus.w, f = uFwd.w;
  float end = z >= .99999 ? 170. : min(170., 2. * n * f / (f + n - (z * 2. - 1.) * (f - n)) / max(.2, dot(d, uFwd.xyz)));
  // from where the ray drops into the layer, not from the lens
  float high = 2.6;
  float t0 = .4;
  if (uEye.y > high && d.y < 0.) t0 = max(t0, (uEye.y - high) / -d.y);
  t0 = min(t0, end);
  float j = hash1(gl_FragCoord.xy * .713 + 2.3);
  vec3 sum = vec3(0.);
  float left = 1.;
  float c = max(0., dot(d, uSunAt.xyz));
  float phase = .1 + .5 * pow(c, 5.) + 1.5 * pow(c, 40.);
  vec3 shade = fogColour(d) * .9 + uOver.rgb * .17;
  const float N = 14.;
  for (float i = 0.; i < N; i++) {
    float a = (i + j) / N, b = (i + 1. + j) / N;
    float s = t0 + (end - t0) * a * a;
    float ds = (end - t0) * (b * b - a * a);
    vec3 p = uEye.xyz + d * s;
    float y = p.y;
    if (y > high || y < -.6) continue;
    vec2 w = p.xz * vec2(.031, .052) - uEye.w * vec2(.0052, .0018);
    float wisp = textureLod(uNoise, w, 0.).x * .7 + textureLod(uNoise, w * 3.7 + .31, 0.).y * .3;
    wisp = smoothstep(.36, .72, wisp);
    float thick = uAir.x * exp(-max(0., y) * 1.7) * (.12 + 1.5 * wisp) * .031;
    vec2 e = abs((p.xz - uField.xy) * uField.zw - .5);
    vec3 light = max(e.x, e.y) < .5 ? through(tauAt(p.xz, max(0., y)) * .8) : vec3(1.);
    vec3 lit = uSunCol.rgb * light * phase + shade;
    float keep = exp(-thick * ds);
    sum += lit * (1. - keep) * left;
    left *= keep;
  }
  o = vec4(sum, 1. - left) * (1. - uBed.w);
}`;

/** Fireflies: where they are comes from the CPU, because the grass needs it. */
export const FLY_VS =
  HEAD +
  SPRITE +
  /* glsl */ `
layout(location = 0) in vec4 aFly; // xyz over the ground, how lit
out float vLit;
out float vDeep;
flat out vec2 vSize;
void main() {
  vec3 world = aFly.xyz;
  vDeep = dot(world - uEye.xyz, uFwd.xyz);
  gl_Position = vec4(2., 2., 2., 1.);
  gl_PointSize = 1.;
  vLit = 0.;
  vSize = vec2(1.);
  if (vDeep < .2 || aFly.w <= 0.) return;
  float core = .016 / (vDeep * uLens.z) * .5;
  float blur = abs(blurOf(vDeep)) * .5;
  // this is drawn at half size, where two bright pixels make a square
  float rad = max(1.5, core + blur + .8);
  float halo = rad + min(80., .2 / (vDeep * uLens.z) * .5) + 5.;
  vSize = vec2(rad / halo, rad);
  vLit = aFly.w * uLife.z * (1. - uBed.w * .7) * min(1.1, 5. / (rad * rad) + .22);
  gl_PointSize = halo * 2.;
  gl_Position = uVP * vec4(world, 1.);
  vLit *= past(gl_Position, vDeep);
}`;

export const FLY_FS =
  HEAD +
  SPRITE +
  /* glsl */ `
in float vLit;
in float vDeep;
flat in vec2 vSize;
out vec4 o;
void main() {
  float r = length(gl_PointCoord * 2. - 1.);
  // far off it's a glow with no edge. near by it's wider, and still has no hard edge
  float soft = vSize.x * mix(.95, .6, smoothstep(2.5, 7., vSize.y));
  float disc = 1. - smoothstep(vSize.x - soft, vSize.x + soft, r);
  disc *= disc;
  float halo = pow(max(0., 1. - r), 3.) * .07;
  o = vec4((disc * vec3(3.4, 3.1, .75) + halo * vec3(1.1, 1.05, .22)) * vLit * behind(gl_FragCoord.xy, vDeep), 0.);
}`;

/** The same fireflies seen by the ground: a small map of what they light. */
export const POOL_VS =
  HEAD +
  /* glsl */ `
layout(location = 0) in vec4 aFly;
uniform float uPer;
out float vLit;
void main() {
  vec2 uv = (aFly.xz - uField.xy) * uField.zw;
  vLit = aFly.w * uLife.z;
  gl_PointSize = 2.6 * uPer;
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
}`;

export const POOL_FS =
  HEAD +
  /* glsl */ `
in float vLit;
out vec4 o;
void main() {
  float r = length(gl_PointCoord * 2. - 1.);
  float f = max(0., 1. - r);
  o = vec4(vec3(1., .92, .2) * vLit * (f * f * .3 + f * f * f * f * .75), 1.);
}`;
