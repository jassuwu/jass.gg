import {
  COVER_FN,
  CURVE_FN,
  HAZE_FN,
  HEAD,
  SKY_FN,
  THROUGH_FN,
  WIND_FN,
} from "./glsl";

/** How tall the height map's white is, in patches. */
export const CANOPY = 1.2;

/** A triangle bigger than the screen. */
export const FULL_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2. - 1., 1., 1.);
}`;

/** Tiling noise, baked once: two slow fields, crumbs of earth, fine grain. */
export const NOISE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
vec2 h2(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.xx + a.yz) * a.zy);
}
float grad(vec2 p, float n, float s) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define G(o) dot(normalize(h2(mod(i + o, n) + s) - .5), f - o)
  return mix(mix(G(vec2(0, 0)), G(vec2(1, 0)), u.x), mix(G(vec2(0, 1)), G(vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p, float n, float s) {
  float a = .5, v = 0.;
  for (int i = 0; i < 5; i++) {
    v += a * grad(p * n, n, s);
    n *= 2.;
    a *= .5;
    s += 17.;
  }
  return v * .9 + .5;
}
float cells(vec2 p, float n, float s) {
  p *= n;
  vec2 i = floor(p), f = fract(p);
  float d1 = 9., d2 = 9.;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y);
      vec2 r = g + h2(mod(i + g, n) + s) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else d2 = min(d2, d);
    }
  return clamp(sqrt(d2) - sqrt(d1), 0., 1.);
}
void main() {
  float crumbs = .55 * sqrt(cells(vUv, 14., 3.)) + .3 * sqrt(cells(vUv, 37., 9.)) + .15 * sqrt(cells(vUv, 83., 5.));
  o = vec4(fbm(vUv, 4., 1.), fbm(vUv, 5., 71.), crumbs, fbm(vUv, 24., 31.));
}`;

/**
 * Light through grass. For every spot on the ground, at four heights, how much
 * leaf stands between it and the sun. One small texture a frame, and every
 * shadow, beam and green glow in the picture reads from it.
 */
export const TAU_FS =
  HEAD +
  /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uCanopy;
uniform sampler2D uHand;
uniform float uParted; // is a hand holding any of it open
void main() {
  vec2 p = uField.xy + vUv / uField.zw;
  vec2 way = normalize(uSun.xz);
  float climb = uSun.y / length(uSun.xz);
  vec4 y = vec4(0., .2, .45, .8) * uBed.z;
  vec4 tau = vec4(0.);
  float t = .02, dt = .055;
  for (int i = 0; i < 44; i++) {
    float at = t + dt * .5;
    vec2 uv = (p + way * at - uField.xy) * uField.zw;
    vec4 c = textureLod(uCanopy, uv, 0.);
    // where it's parted, the light comes through
    if (uParted > 0.) c.rg *= 1. - uParted * vec2(.55, .9) * smoothstep(.2, 1.4, length(textureLod(uHand, uv, 0.).xy));
    float up = upAt(p + way * at, .17);
    float h = c.r * ${CANOPY} * uBed.z * up;
    c.g *= sat(up * 5.);
    vec4 yy = y + at * climb;
    // tips are sparse, so the top of the canopy lets most of it through
    vec4 thick = 1. - smoothstep(vec4(h * .38), vec4(h * 1.05 + 1e-3), yy);
    tau += thick * c.g * dt;
    t += dt;
    dt *= 1.065;
  }
  o = tau * mix(3.3, 1.1, uBed.w);
}`;

export const SKY_FS =
  HEAD +
  SKY_FN +
  /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uNoise;
float ridge(float a, float n, float rough) {
  float v = textureLod(uNoise, vec2(a * n, n * .137), 0.).x - .5;
  v += rough * (textureLod(uNoise, vec2(a * n * 7., n * .61), 0.).w - .5);
  v += rough * .7 * (textureLod(uNoise, vec2(a * n * 31., n * .23), 0.).w - .5);
  return v;
}
void main() {
  vec3 d = rayTo(vUv);
  vec3 c = skyBase(d);
  float s = dot(d, uSunAt.xyz);

  // high thin cloud, lit from below when the sun is low
  if (d.y > .0) {
    vec2 p = d.xz / (d.y + .13);
    p = vec2(p.x * .05 + p.y * .02, p.y * .13) + uEye.w * vec2(.0006, .0002);
    float a = textureLod(uNoise, p, 0.).x * .65 + textureLod(uNoise, p * 3.1 + .2, 0.).y * .35;
    float streak = smoothstep(.45, .78, a) * smoothstep(.0, .16, d.y) * uAir.y;
    vec3 lit = mix(mix(uAway.rgb, uMid.rgb, facing(d)) * 1.3, mix(uAway.rgb, uLow.rgb, facing(d)) * .9 + uGlow.rgb * (.03 + .35 * pow(max(0., s), 6.)), .62);
    c = mix(c, lit, streak * .8);
  }

  // stars, and the moon with a face
  if (uAir.z > .01 && d.y > 0.) {
    vec3 k = d * 190.;
    vec2 g = vec2(atan(d.z, d.x) * 150., d.y * 190.);
    vec2 id = floor(g);
    float r = hash1(id * .731 + 3.1);
    vec2 f = fract(g) - .5 - (vec2(hash1(id + 1.7), hash1(id + 9.2)) - .5) * .7;
    float tw = .7 + .3 * sin(uEye.w * (1. + 3. * r) + r * 90.);
    float star = step(.9, r) * exp(-dot(f, f) * 70.) * pow(fract(r * 91.7), 3.) * 4.;
    float milk = smoothstep(.42, .75, textureLod(uNoise, vec2(d.x * .5 + d.y * .4, d.z * .3 - d.y * .7), 0.).x);
    c += (star * tw * vec3(.85, .92, 1.1) + milk * vec3(.008, .011, .022)) * uAir.z * smoothstep(.0, .2, d.y);
  }
  float edge = uSun.w > .5 ? .99985 : .99982;
  float disc = smoothstep(edge, mix(edge, 1., .35), s);
  vec3 face = uDisc.rgb * (uSun.w > .5 ? .7 + .5 * textureLod(uNoise, d.zy * 9., 0.).x : 1.);
  c = mix(c, face, disc);

  // woods, three deep, each paler than the one in front
  float a = atan(-d.z, -d.x);
  float e = d.y;
  float px = fwidth(e) * 1.2;
  for (int i = 0; i < 3 && e < .12 && uBed.w < 1.; i++) {
    float f = float(i);
    float top = .034 - .011 * f + ridge(a + f * 1.7, .21 + .16 * f, .28 + .2 * f) * (.05 - .008 * f);
    float in_ = 1. - smoothstep(top - px, top + px, e);
    vec3 wood = mix(fogColour(d), uOver.rgb * .07 + uUnder.rgb * .2, .16 + .2 * f);
    // the sun eats the edge of anything in front of it
    wood += airGlow(d) * (.42 - .1 * f);
    // mist pools at the foot of them
    wood = mix(wood, fogColour(d) * 1.05, sat(1. - (e + .012) / .034) * .8 * (.4 + .6 * uAir.x));
    c = mix(c, wood, in_ * (1. - uBed.w));
  }
  o = vec4(c, 1.);
}`;

const PLANT_LIGHT = /* glsl */ `
/** A leaf in the sun: some comes off it, more comes through it. */
vec3 leaf(vec3 refl, vec3 trans, vec3 N, vec3 T, vec3 V, vec3 sun, float ao, float gloss) {
  vec3 L = uSun.xyz;
  float nl = dot(N, L);
  float into = max(0., -dot(V, L));
  float fwd = .4 + .8 * into * into + 1.5 * pow(into, 10.);
  vec3 c = sun * refl * max(0., nl) * .95;
  c += sun * trans * (.16 + .84 * sat(-nl * 1.25)) * fwd * .62;
  // waxy: a long highlight across the blade, strong at a glancing angle
  vec3 H = normalize(L + V);
  float th = dot(T, H);
  float line = pow(max(0., 1. - th * th), 46.);
  float fr = .035 + .965 * pow(1. - max(0., dot(H, V)), 5.);
  c += sun * line * fr * gloss * (.25 + .75 * abs(nl));
  vec3 amb = mix(uUnder.rgb, uOver.rgb, .5 + .5 * N.y) * refl;
  amb += uOver.rgb * trans * .3;
  amb += fogColour(-V) * trans * .22;
  c += amb * ao;
  return c;
}
`;

const PLANT_COLOUR = /* glsl */ `
uniform vec3 uTint[10];
uniform vec3 uRamp[5];
uniform sampler2D uYear; // a column a week: frost, autumn
const vec3 REFL[5] = vec3[5](vec3(.02), vec3(.026, .062, .02), vec3(.034, .103, .023), vec3(.052, .155, .027), vec3(.082, .22, .034));
const vec3 TRAN[5] = vec3[5](vec3(.02), vec3(.045, .125, .011), vec3(.075, .215, .014), vec3(.14, .335, .017), vec3(.27, .49, .022));
vec2 yearAt(Blade b) {
  return texelFetch(uYear, ivec2(int(clamp(b.root.x, 0., uBed.x - 1.)), 0), 0).xy * (1. - uBed.w);
}
/**
 * Grass brushed one way is a mown stripe: laid flat it shows its pale shiny
 * side, unless it's laid towards you, and then it's all shade. 1 to -1, and
 * nothing at rest.
 */
float brushed(Blade b) {
  vec2 off = normalize(uFwd.xz + uUp.xz);
  float turn = min(1., dot(b.push, off) / max(1., b.press) * 1.25 + .3);
  // no two blades turn quite as far, or it would be paint
  return turn * smoothstep(.15, 1.1, b.press) * mix(.5, 1., uWind.w) * mix(.65, 1.25, fract(b.seed * 31.7));
}
void brush(Blade b, float s, inout vec3 refl, inout vec3 trans) {
  float turn = brushed(b), pale = max(0., turn) * mix(.65, 1.15, s);
  float lum = dot(refl, vec3(.21, .72, .07));
  // that side is as pale on a short day as on a tall one, and more silver than
  // green, most of all by the moon
  refl = mix(refl, vec3(lum) * vec3(1.2, 1.08, .78), pale * mix(.42, .75, uSunAt.w)) * mix(1., max(1.7, .34 / max(.02, lum)), pale);
  trans *= 1. + .75 * pale;
  float shade = exp2(2.2 * min(0., turn));
  refl *= shade;
  trans *= shade;
}
void greens(Blade b, float s, out vec3 refl, out vec3 trans, out vec3 graph) {
  int k = int(b.kind);
  float lv = clamp(b.tone, 1., 4.99);
  int i = int(lv);
  float f = (lv - float(i)) * .55;
  int j = min(4, i + 1);
  vec3 tint = uTint[k];
  refl = mix(REFL[i], REFL[j], f) * tint;
  trans = mix(TRAN[i], TRAN[j], f) * mix(vec3(1.), tint, .8);
  // no two alike: some bluer and older, some yellow with new growth
  refl *= mix(vec3(1.), b.hue > 0. ? vec3(1.42, 1.1, .7) : vec3(.72, .9, 1.2), abs(b.hue) * .75);
  trans *= mix(vec3(1.), b.hue > 0. ? vec3(1.3, 1.06, .8) : vec3(.72, .92, 1.1), abs(b.hue) * .75);
  float wild = step(2.5, b.type);
  float straw = b.type > 1.5 ? 1. : (b.type > .5 ? .38 : smoothstep(.86, 1., b.seed) * smoothstep(.55, 1., s) * .8);
  float lum = mix(mix(.35, 1., sat(b.tone * .25)), 1. + .4 * b.hue, wild);
  // fescue is the grey-blue one, as light as any other of its level
  if (k == 2 && b.type < 2.5) {
    refl = mix(refl, vec3(.55, .98, 1.5) * (dot(refl, vec3(.21, .72, .07)) + .01), .85);
    trans = mix(trans, vec3(.62, .98, 1.15) * dot(trans, vec3(.21, .72, .07)) * .8, .7);
  }
  refl = dye(refl);
  trans = dye(trans);
  // blood grass is green at the foot and red to the tip
  float red = k == 9 && b.type < 1.5 ? smoothstep(.12, .7, s + .2 * b.hue) : 0.;
  refl = mix(refl, vec3(.2, .02, .012) * lum, red);
  trans = mix(trans, vec3(.72, .05, .02) * lum, red);
  vec3 dry = mix(vec3(1.), min(uLoam.rgb, vec3(1.8)), wild);
  refl = mix(refl, vec3(.2, .145, .068) * lum * dry, straw);
  trans = mix(trans, vec3(.5, .32, .11) * lum * dry, straw);
  if (wild > .5) {
    vec3 green = dye(vec3(.1, .14, .042)) * (.6 + .5 * lum);
    refl = mix(refl, green, noon() * .6);
    trans = mix(trans, green * 1.6, noon() * .6);
  }
  float up = mix(.45, 1., b.stand);
  refl *= up;
  trans *= up;
  // the month it is shows at the tips, where it can't be taken for a level
  float turn = yearAt(b).y * smoothstep(.3, 1., s) * step(.45, fract(b.seed * 29.)) * .5;
  refl = mix(refl, vec3(refl.g * 1.15, refl.g * .72, refl.b), turn);
  trans = mix(trans, vec3(trans.g * 1.25, trans.g * .68, trans.b), turn);
  // as the graph, colour is the level's own and nothing else argues
  vec3 g = mix(uRamp[i], uRamp[j], f * .75) * (1. + b.hue * .1) * mix(vec3(1.), tint / dot(tint, vec3(.21, .72, .07)), .3);
  g *= (b.type > 1.5 ? .7 : 1.) * mix(.35, 1., b.stand);
  // what makes it grass leaves a day's average alone: dark at the foot and
  // light at the tip, and the side towards the sun ahead of the other
  if (uBed.w > 0. && b.type < 1.5) {
    float over_ = fract(b.seed * 23.7);
    g *= mix(.4, 1.45, s * (1.5 - .5 * s)) * mix(.55, 1.2, sqrt(over_));
    g *= 1. + .5 * dot(fract(b.root) - .5, normalize(uSun.xz)) * sat(b.tone * .3 - .1);
    g *= passing(b.root, b.gust);
    // where a hand has been there's shade between the blades until they're up
    g *= (1. - .4 * sat(b.press * .6)) * exp2(brushed(b));
  }
  float lit = b.type < 2.5 && distance(floor(b.root), uPoint.xy) < .5 ? uPoint.z : 0.;
  brush(b, s, refl, trans);
  refl *= 1. + lit * .9;
  trans *= 1. + lit * .7;
  graph = g * (1. + lit * .55) * hourly();
}
`;

/** Everything the blade shader needs from the CPU besides Frame. */
export const BLADE_VS =
  HEAD +
  SKY_FN +
  THROUGH_FN +
  WIND_FN +
  CURVE_FN +
  COVER_FN +
  HAZE_FN +
  PLANT_COLOUR +
  /* glsl */ `
layout(location = 0) in uint aId;
uniform float uSegs;
uniform sampler2D uFlies;
uniform vec4 uLod; // near, far, fewest, how long the lens is
out vec3 vPos;
out vec3 vN;
out vec3 vT;
out vec3 vW;
out vec3 vUv;     // across, along, ao
out vec3 vRefl;
out vec3 vTran;
out vec3 vGraph;  // the level's own colour, for when it's the graph
out vec3 vSun;
out vec4 vFog;
out vec3 vFly;
out vec3 vCover;  // cover, gloss, cream stripes
void main() {
  Blade b = fetchBlade(int(aId));
  int row = gl_VertexID >> 1;
  float side = float(gl_VertexID & 1) * 2. - 1.;
  float s = min(1., float(row) / uSegs);
  if (row >= int(uSegs)) side = 0.;

  vec3 p = along(b, s);
  vec3 T = heading(b, s);
  vec2 f = normalize(b.lean + 1e-5);
  // flat side the way it leans, then it twists on the way up
  vec3 S = vec3(-f.y, 0., f.x);
  S = normalize(S - T * dot(S, T));
  vec3 F = cross(T, S);
  float tw = (b.seed - .5) * 1.5 + (fract(b.seed * 17.3) - .5) * 2.6 * s;
  tw *= 1. - uBed.w * .7;
  vec3 W = S * cos(tw) + F * sin(tw);
  vec3 N = cross(T, W);

  bool stands = b.type < 1.5 || b.type > 2.5;
  vec3 world = p + vec3(0., b.foot, 0.);
  // it comes up out of the ground, however the lumps lie
  if (row == 0 && stands) world -= T * .1;
  vec3 V = normalize(uEye.xyz - world);

  float away = distance(vec3(b.root.x, 0., b.root.y), uEye.xyz) * uLod.w;
  float keep = mix(1., uLod.z, smoothstep(uLod.x, uLod.y, away));
  float lod = b.type > .5 && b.type < 1.5 ? 1. : 1. - smoothstep(keep * .82, keep, b.rank);
  float w = b.width * .5 * mix(1., pow(1. / keep, .72), b.type > .5 && b.type < 1.5 ? .3 : 1.);
  float taper = b.type > .5 && b.type < 1.5
    ? 1. - .45 * s
    : mix(mix(.4, .62, uBed.w), 1., smoothstep(0., .28, s)) * pow(1. - pow(s, 2.4), .8);
  w *= taper * lod * mix(1., 2.3, uBed.w) * (b.type > 2.5 ? 1. - uBed.w : 1.);
  // edge-on blades turn a little so they never vanish
  vec3 A = normalize(cross(T, V));
  float face = abs(dot(W, A));
  W = normalize(W + A * sign(dot(W, A) + 1e-4) * (1. - face) * .35);
  float seen = max(.12, abs(dot(W, A)));
  float px = pixelAt(world);
  float least = px * .62 / seen;
  float wide = max(w, s > .97 ? 0. : least * step(1e-5, w));
  vCover.x = sat(w / max(wide, 1e-6) + .02) * step(1e-5, w);
  world += W * side * wide;

  greens(b, s, vRefl, vTran, vGraph);
  // the last bit before the ground is sheath, dull and splashed with earth
  float sheath = stands ? (1. - smoothstep(0., min(.17, b.h * .4), world.y - b.foot)) * (1. - uBed.w) : 0.;
  vRefl = mix(vRefl, vec3(.036, .027, .018) * min(uLoam.rgb, vec3(1.8)), sheath * .85);
  vTran = mix(vTran, vec3(.03, .02, .008), sheath * .92);
  float ty = tauAt(p.xz, p.y);
  // light and dark inside a tuft: streaks that run along the sun, not noise
  vec3 L = uSun.xyz;
  vec3 a1 = normalize(cross(L, vec3(0., 1., 0.)));
  vec3 a2 = cross(a1, L);
  vec2 q = vec2(dot(p, a1), dot(p, a2));
  float fleck = textureLod(uNoise, q * .9, 0.).w * .62 + textureLod(uNoise, q * 2.7 + .4, 0.).w * .38;
  fleck = smoothstep(.36, .62, fleck);
  ty = ty * mix(.3, 1.9, 1. - fleck) + (1. - fleck) * .5 * (1. - s * .6);
  // the field outside stands in its own shade, or it would outshine the year
  // but not at noon, when it would be black ticks on pale ground
  if (b.type > 2.5) ty = (.12 + (1. - fleck) * .8 + 1.1 * sat(1. - p.y / .12)) * (1. - .8 * noon());
  ty *= 1. - .8 * uBed.w;
  // laid flat, nothing stands between it and the light any more
  float pale = max(0., brushed(b));
  ty *= 1. - .85 * min(1., pale);
  vSun = uSunCol.rgb * through(ty);
  float deep = sat(p.y / (uBed.z * max(.1, b.up) * (.16 + .3 * b.tone)));
  float ao = mix(.07, 1., smoothstep(0., .95, deep));
  ao = mix(ao, .45 + .55 * ao, max(uBed.w, step(2.5, b.type) * noon()));
  ao = mix(ao * mix(1., .55, sat(b.press * .5) * (1. - s)), 1. + 3. * uSunAt.w, min(1., pale) * .85 * (1. - uBed.w));
  vec4 fly = textureLod(uFlies, fieldUv(p.xz), 0.);
  vFly = fly.rgb * (.25 + .75 * deep);
  vCover.y = (b.kind == 2. ? .55 : 1.) * (b.type > .5 ? .5 : 1.) * (1. - .9 * uBed.w) * (1. + b.gust * .7) * (1. + 1.6 * pale);
  vCover.z = b.kind == 7. && b.type < .5 ? 1. - .6 * uBed.w : 0.;
  // below nothing it's frost, most of it up at the tip
  if (vCover.z == 0.) vCover.z = -yearAt(b).x * (.25 + .75 * s) * (.4 + .6 * fract(b.seed * 43.));
  vUv = vec3(side, s, ao);
  vN = N; vT = T; vW = W;
  vPos = world;
  vFog = haze(world);
  gl_Position = uVP * vec4(world, 1.);
}`;

export const BLADE_FS =
  HEAD +
  SKY_FN +
  PLANT_LIGHT +
  /* glsl */ `
in vec3 vPos;
in vec3 vN;
in vec3 vT;
in vec3 vW;
in vec3 vUv;
in vec3 vRefl;
in vec3 vTran;
in vec3 vGraph;
in vec3 vSun;
in vec4 vFog;
in vec3 vFly;
in vec3 vCover;
out vec4 o;
void main() {
  float x = vUv.x;
  vec3 V = normalize(uEye.xyz - vPos);
  vec3 T = normalize(vT), W = normalize(vW), N = normalize(vN);
  if (dot(N, V) < 0.) N = -N;
  // folded down the middle, so the two halves take the light differently
  float fold = smoothstep(-.3, .3, x) * 2. - 1.;
  N = normalize(N + W * (fold * .34 + x * .22));
  // veins, only where there are pixels for them
  float near = 1. - smoothstep(.12, .4, fwidth(x));
  float vein = .5 + .5 * sin(x * 13. + vUv.y * 2.);
  float rib = exp(-x * x * 46.);
  vec3 tr = vTran * (1. - near * (.2 * (1. - vein) * (1. - rib) + .42 * rib));
  vec3 rf = vRefl * (1. + near * .5 * rib);
  // ribbon grass: a cream edge and a line or two inside it
  float cream = max(0., vCover.z) * max(smoothstep(.55, .8, abs(x)), .85 * smoothstep(.72, .95, vein) * near);
  float level = dot(vRefl, vec3(.3, .6, .1)) * 4.;
  rf = mix(rf, vec3(.62, .6, .4) * level, cream);
  tr = mix(tr, vec3(.8, .72, .4) * level, cream);
  // frost grows on edges first
  float ice = max(0., -vCover.z) * smoothstep(.1, .95, abs(x) + .55 * vUv.y * vUv.y);
  rf = mix(rf, vec3(.5, .57, .64), ice * .8);
  tr = mix(tr, vec3(.4, .45, .48), ice * .7);
  vec3 c = leaf(rf, tr, N, T, V, vSun, vUv.z, vCover.y * (1. - ice));
  c += (rf * 2.2 + tr * .7) * vFly;
  c = mix(c, vFog.rgb, vFog.a);
  // from above nothing argues with the level, not even the light: only one half
  // of a blade is a bit darker than the other
  if (uBed.w > 0.) c = mix(c, shown(vGraph * (1. + .16 * x)) + rf * vFly, uBed.w * uBed.w);
  o = vec4(c, vCover.x);
}`;

/** Awns, seeds and petals: little strips riding on a stem's curve. */
export const PART_VS =
  HEAD +
  SKY_FN +
  THROUGH_FN +
  WIND_FN +
  CURVE_FN +
  COVER_FN +
  HAZE_FN +
  PLANT_COLOUR +
  /* glsl */ `
layout(location = 0) in uint aId;
uniform sampler2D uParts;
uniform vec3 uOff[16];     // each paint, by the light that comes off it
uniform vec3 uThrough[16]; // and the light that comes through
uniform sampler2D uFlies;
uniform vec4 uLod;
uniform float uRows; // more of them when you're close
uniform vec2 uSoft;  // how far off is out of focus, 1 for the ones beyond that
out vec3 vPos;
out vec3 vN;
out vec3 vT;
out vec3 vW;
out vec3 vUv;
out vec3 vRefl;
out vec3 vTran;
out vec3 vGraph;  // the level's own colour, for when it's the graph
out vec3 vSun;
out vec4 vFog;
out vec3 vFly;
out vec3 vCover;
void main() {
  int w = 2046;
  int i = int(aId) * 2;
  vec4 a = texelFetch(uParts, ivec2(i % w, i / w), 0);
  vec4 q = texelFetch(uParts, ivec2(i % w + 1, i / w), 0);
  Blade b = fetchBlade(int(a.x));
  int what = int(q.z + .5);
  int cls = what % 16, paint = what / 16;
  bool hair = cls == 0, locket = cls == 3, bowl = cls == 4, leaflet = cls == 5;
  bool flat_ = cls == 2 || bowl || leaflet;
  int row = gl_VertexID >> 1;
  float side = float(gl_VertexID & 1) * 2. - 1.;
  float t = float(row) / uRows;

  vec3 at = along(b, a.y);
  // the sharp ones and the soft ones are drawn apart
  if ((dot(at + vec3(0., b.foot, 0.) - uEye.xyz, uFwd.xyz) > uSoft.x) != (uSoft.y > .5)) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  vec3 up = heading(b, a.y);
  vec3 X = normalize(cross(up, vec3(.31, .2, .93)));
  vec3 Z = cross(X, up);
  vec3 outw = X * cos(a.z) + Z * sin(a.z);
  float tilt = a.w;
  // awns stream in a gust, lockets hang and shake
  float shake = sin(uEye.w * (7. + 6. * q.w) + q.w * 40.) * uWind.z;
  tilt += shake * (locket ? .3 : .035) * (.3 + b.gust);
  if (locket) up = vec3(0., -1., 0.);
  vec3 D = normalize(up * cos(tilt) + outw * sin(tilt));
  D = normalize(D + vec3(uWind.x, 0., uWind.y) * b.gust * (hair ? .3 : 0.) * uWind.z);
  // petals cup, awns curve away
  float cup = bowl ? -.42 : (hair ? .28 : (leaflet ? .2 : 0.));
  vec3 D2 = normalize(D + outw * cup * t);
  // from above, here and there a head catches the light and keeps its own colour
  float glint = flat_ ? 0. : smoothstep(.45, .5, fract(b.seed * 57.3)) * sat(b.tone * .6 - .8);
  float len = q.x * mix(uBed.z, 1., flat_ ? .35 : 0.) * b.up * (1. + 1.3 * glint * uBed.w);
  vec3 p = at + (D + D2) * .5 * len * t;
  vec3 T = D2;
  vec3 W = normalize(cross(T, outw) + 1e-4);
  vec3 N = cross(T, W);

  vec3 world = p + vec3(0., b.foot, 0.);
  vec3 V = normalize(uEye.xyz - world);
  float away = distance(vec3(b.root.x, 0., b.root.y), uEye.xyz) * uLod.w;
  float keep = mix(1., uLod.z, smoothstep(uLod.x, uLod.y, away));
  float half_ = q.y * .5 * pow(1. / keep, flat_ ? .25 : .7) * mix(1., uBed.z, .5);
  float shape = hair ? 1. - .8 * t
    : bowl ? pow(sin(PI * min(.985, .08 + .74 * pow(t, .8))), .7) * 1.7
    : leaflet ? pow(max(0., sin(PI * min(.97, .06 + .86 * t))), .55)
    : pow(max(0., sin(PI * (.06 + .9 * t))), .8);
  half_ *= shape * min(1., b.up * 1.6);
  vec3 A = normalize(cross(T, V));
  // hairs and seeds are round, so they always face you
  if (!flat_) W = A * sign(dot(W, A) + 1e-4);
  float px = pixelAt(world);
  // one that's far out of focus starts out about as wide as it'll end up. as a
  // hard bright line it would show through every half-covered pixel before it
  float deep = max(.05, dot(world - uEye.xyz, uFwd.xyz));
  float blur = clamp(uFocus.y * (deep - uFocus.x) / deep * uLens.w, 0., uFocus.z);
  float wide = max(half_, px * mix(.6, max(1.3, blur * .5), uSoft.y));
  vCover.x = sat(half_ / wide) * (hair ? .95 : 1.);
  world += W * side * wide;

  float lum = mix(.45, 1., sat(b.tone * .25)) * mix(.75, 1.2, q.w);
  vec3 refl = uOff[paint] * lum, tran = uThrough[paint] * lum;
  // petals are thicker where they start
  if (bowl) tran *= mix(.25, 1., smoothstep(0., .22, t));
  if (leaflet) {
    vec3 _;
    greens(b, .5, refl, tran, _);
    // the pale chevron every clover leaf has
    float mark = smoothstep(.09, .0, abs(t - .55 + .2 * abs(side)));
    refl += mark * .06 * lum;
    tran *= .8;
  }
  if (!leaflet) brush(b, 1., refl, tran);
  float up_ = mix(.45, 1., b.stand);
  int level = int(clamp(b.tone, 1., 4.));
  vec3 g = uRamp[level] * (bowl ? vec3(1.) : vec3(1.15, 1.05, 1.));
  if (bowl) g = mix(g, uOff[paint] * 1.2, .5);
  g *= passing(b.root, b.gust);
  vRefl = refl * up_;
  vTran = tran * up_;
  // as bright as its day and a bit, or gold on purple would pass for a level up
  float bright = dot(g, vec3(.21, .72, .07));
  vGraph = mix(g, vec3(1., .63, .15) * bright * (1.45 + .6 * b.gust), glint) * up_ * hourly();
  if (distance(floor(b.root), uPoint.xy) < .5) { vRefl *= 1. + uPoint.z * .6; vTran *= 1. + uPoint.z * .5; vGraph *= 1. + uPoint.z * .55; }

  float ty = tauAt(p.xz, p.y);
  vSun = uSunCol.rgb * through(ty * .8);
  vCover.z = 0.;
  vFly = textureLod(uFlies, fieldUv(p.xz), 0.).rgb;
  vCover.y = hair ? .7 : (flat_ ? .25 : .5);
  vUv = vec3(side, t, 1.);
  vN = N; vT = T; vW = W;
  vPos = world;
  vFog = haze(world);
  gl_Position = uVP * vec4(world, 1.);
}`;
