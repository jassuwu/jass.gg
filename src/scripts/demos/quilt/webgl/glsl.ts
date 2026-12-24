/** Shader source shared by everything that stands in the same light. */

/** Floats in the Frame block: a matrix and thirty-two vectors. */
export const FRAME_FLOATS = 16 + 32 * 4;

export const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(std140) uniform Frame {
  mat4 uVP;
  vec4 uEye;      // xyz, seconds
  vec4 uSun;      // where the light comes from, w = it's the moon
  vec4 uSunAt;    // where it's drawn, w = how much night it is
  vec4 uSunCol;
  vec4 uDisc;
  vec4 uTop;
  vec4 uMid;
  vec4 uLow;
  vec4 uAway;
  vec4 uGlow;
  vec4 uOver;
  vec4 uUnder;
  vec4 uHaze;     // rgb, how thick the far air is
  vec4 uAir;      // ground mist, cloud, stars, 0
  vec4 uLife;     // dew, dust, fireflies, how tall days stand before their time
  vec4 uBed;      // weeks, how far a growing year has got, growth, how much it's the graph
  vec4 uLens;     // width, height, world size of a pixel at 1, focal length px
  vec4 uFocus;    // distance, strength, max blur px, nearest
  vec4 uWind;     // direction xz, strength, how far off a hand is seen from
  vec4 uField;    // canopy map: x0, z0, 1/w, 1/d
  vec4 uRight;    // w = how far the picture reaches, one patch out
  vec4 uUp;       // the same upwards
  vec4 uFwd;      // the way the camera faces, w = farthest
  vec4 uPoint;    // the day pointed at: week, weekday, how much
  vec4 uDye[3];   // rows: what a tint does to a leaf
  vec4 uLoam;     // and to the soil
  vec4 uPage;     // the dark round the graph
  vec4 uStand[3]; // is each account's grass standing, ten of them
};
const float PI = 3.14159265;
/** The way a spot on the picture looks. */
vec3 rayTo(vec2 uv) {
  vec2 q = uv * 2. - 1.;
  return normalize(uFwd.xyz + uRight.xyz * q.x * uRight.w + uUp.xyz * q.y * uUp.w);
}
float sat(float v) { return clamp(v, 0., 1.); }
float hash1(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
/** 1 down among the blades, 0 from anywhere you look down on them. */
float among() { return sat(1. - uWind.w * 3.); }
/** What to paint so that, seen from above, the last pass gives this back. */
vec3 shown(vec3 c) { return -log(1. - min(c, vec3(.98))) / 1.9; }
/** All the hour does to the graph is this. On a white page it's a bit deeper, or the empty days are gone. */
vec3 hourly() { return mix(vec3(1.), vec3(.74, .86, 1.), uSunAt.w) * (uPage.g > .3 ? .86 : 1.); }
/** How much it's the middle of the day: 0 while the sun is low, and at night. */
float noon() { return smoothstep(.2, .62, uSun.y) * (1. - uSun.w) * (1. - uSunAt.w) * (1. - uBed.w); }
vec3 dye(vec3 c) { return max(vec3(0.), vec3(dot(uDye[0].xyz, c), dot(uDye[1].xyz, c), dot(uDye[2].xyz, c))); }
/** Outside the bricks the field isn't quite level. */
float rollAt(sampler2D noise, vec2 p) {
  vec2 q = max(-p, p - vec2(uBed.x, 7.));
  return (textureLod(noise, p * .013, 0.).x - .5) * .3 * smoothstep(.5, 4., max(q.x, q.y)) * (1. - uBed.w);
}
/**
 * How far up a day is while a year is growing: it springs up when its turn
 * comes, goes a touch too far and settles. Later days start later in the week.
 */
float upAt(vec2 p, float late) {
  vec2 d = floor(p);
  if (uBed.y > 900. || d.x < 0. || d.y < 0. || d.x >= uBed.x || d.y > 6.) return 1.;
  float a = max(0., uBed.y - d.x - d.y / 7. - late);
  return mix(uLife.w, 1., 1. - exp(-1.6 * a) * cos(2.4 * a));
}
float standing(int account) { return uStand[account / 4][account % 4]; }
`;

/** place/hours.ts, line for line. */
export const SKY_FN = /* glsl */ `
vec3 airGlow(vec3 d) {
  float g = max(0., dot(d, uSunAt.xyz));
  return uGlow.rgb * (.16 * pow(g, 5.) + .3 * pow(g, 28.) + .55 * pow(g, 240.));
}
float facing(vec3 d) {
  float level = length(d.xz) * length(uSunAt.xz);
  return pow(max(0., dot(d.xz, uSunAt.xz) / max(level, 1e-6)), 5.);
}
vec3 skyBase(vec3 d) {
  float up = max(0., d.y), near = facing(d);
  vec3 low = mix(uAway.rgb, uLow.rgb, near);
  vec3 mid = mix(mix(uAway.rgb, uTop.rgb, .5), uMid.rgb, .25 + .75 * near);
  vec3 c = mix(mix(low, mid, 1. - exp(-up * 7.)), uTop.rgb, 1. - exp(-up * 2.1));
  return c + airGlow(d);
}
/** What distance looks like in that direction. */
vec3 fogColour(vec3 d) {
  float g = max(0., dot(d, uSunAt.xyz));
  return mix(uAway.rgb * .8, uHaze.rgb, facing(d)) + uGlow.rgb * (.05 * pow(g, 4.) + .13 * pow(g, 16.));
}
`;

/** How the ground is dug: place/garden.ts, `groundAt`. */
export const DUG_FN = /* glsl */ `
uniform sampler2D uPlots; // rise, rough, rake, dry
vec4 plotOf(vec2 cell) {
  if (cell.x < 0. || cell.y < 0. || cell.x >= uBed.x || cell.y > 6.) return vec4(-1., 0., 0., 0.);
  return texelFetch(uPlots, ivec2(int(cell.y), int(cell.x)), 0);
}
float inBed(vec2 p) {
  vec2 c = vec2(uBed.x, 7.) * .5;
  vec2 q = abs(p - c) - c;
  return smoothstep(.25, -.02, max(q.x, q.y));
}
/** How much of a heap p is on. "crumb" is the soil's own height there, 0 to 1. */
float heapAt(vec2 p, float crumb) {
  vec2 q = abs(p - floor(p) - .5) - .32;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .07 + (crumb - .5) * .11;
  return smoothstep(.085, -.075, d);
}
float groundAt(vec2 p) {
  return heapAt(p, .5) * max(0., plotOf(floor(p)).x) - .045 * inBed(p);
}
`;

/** How much light is left after the grass between here and the sun. */
export const THROUGH_FN = /* glsl */ `
uniform sampler2D uTau;
vec2 fieldUv(vec2 p) { return (p - uField.xy) * uField.zw; }
float tauAt(vec2 xz, float flatY) {
  vec2 uv = fieldUv(xz);
  // the map ends somewhere out in the field, and shouldn't be seen to
  vec2 e = smoothstep(vec2(0.), vec2(.05, .16), uv) * smoothstep(vec2(1.), vec2(.95, .84), uv);
  vec4 t = textureLod(uTau, uv, 0.) * e.x * e.y;
  float y = max(0., flatY / uBed.z);
  if (y < .2) return mix(t.x, t.y, y / .2);
  if (y < .45) return mix(t.y, t.z, (y - .2) / .25);
  if (y < .8) return mix(t.z, t.w, (y - .45) / .35);
  return t.w * sat(1. - (y - .8) / .5);
}
/** Leaves take blue first and then red, so deep shade is green. */
vec3 through(float tau) { return exp(-tau * vec3(1.25, .82, 1.9)); }
`;

export const WIND_FN = /* glsl */ `
uniform sampler2D uNoise;
/** Which way and how hard the air pushes at p. Gusts travel, blades don't. */
vec3 windAt(vec2 p, float seed) {
  float t = uEye.w;
  vec2 along = uWind.xy;
  float g = textureLod(uNoise, p * vec2(.021, .034) - along * t * .062, 0.).x;
  float gust = smoothstep(.46, .8, g);
  float eddy = textureLod(uNoise, p * .11 - along * t * .13 + .37, 0.).y - .5;
  float push = uWind.z * (.07 + 1.05 * gust + .5 * eddy);
  float tremble = sin(t * (6. + 5. * seed) + seed * 61. + dot(p, along) * 3.);
  vec2 w = along * (push + tremble * (.018 + .06 * gust) * uWind.z);
  w += vec2(-along.y, along.x) * (eddy * .5 + tremble * .02) * uWind.z;
  return vec3(w, gust);
}
/** From above: gusts going over, and now and then a slow bank of light. */
float passing(vec2 p, float gust) {
  float x = p.x + p.y * .6 - mod(uEye.w * 5.5, 110.) + 26.;
  // as much as there is wind, so it nearly holds still for whoever asked it to
  return 1. + min(1., uWind.z * 2.9) * (.12 * gust + .1 * exp(-x * x / 34.) - .035);
}
`;

/**
 * One blade's curve. It bends like something with a length: the angle grows
 * along it and the position is the integral, so nothing ever stretches.
 */
export const CURVE_FN = /* glsl */ `
uniform sampler2D uBlades;
uniform sampler2D uHand;
struct Blade {
  vec2 root; float h; float seed;
  vec2 lean; vec2 bend; float width;
  float hue; float kind; float type; float tone; float rank;
  float foot; float gust; vec2 push; float press; float stand; float up;
};
Blade fetchBlade(int id) {
  int w = 2046;
  ivec2 at = ivec2((id * 3) % w, (id * 3) / w);
  vec4 a = texelFetch(uBlades, at, 0);
  vec4 b = texelFetch(uBlades, at + ivec2(1, 0), 0);
  vec4 c = texelFetch(uBlades, at + ivec2(2, 0), 0);
  Blade o;
  o.root = a.xy; o.seed = a.w;
  o.type = floor(c.y / 16.);
  float rest = c.y - o.type * 16.;
  o.kind = floor(rest);
  o.foot = (rest - o.kind) * .5 - .045;
  if (o.type > 2.5) o.foot += rollAt(uNoise, a.xy);
  o.stand = o.type > 2.5 ? 1. : standing(int(o.kind));
  float away = distance(a.xy, uEye.xz);
  o.up = o.type > 2.5 ? 1. : upAt(a.xy, a.w * .35);
  o.h = a.z * uBed.z * mix(.7, 1., o.stand) * o.up;
  // nobody photographs a meadow with a blade against the lens
  o.h *= mix(1., smoothstep(.25, 1.1, away), step(uEye.y, 3.));
  vec2 f = vec2(cos(b.x), sin(b.x));
  o.width = b.w * sat(o.up * 5.); o.hue = c.x; o.tone = c.z; o.rank = c.w;
  vec3 w3 = windAt(a.xy, a.w);
  float lying = step(1.5, o.type) * step(o.type, 2.5);
  float give = lying > .5 ? 0. : (o.type > .5 ? .55 : .8);
  give *= mix(.75, 1.25, a.w) * mix(.35, 1., sat(uBed.z)) * (o.kind == 2. ? 1.15 : 1.);
  vec4 hand = textureLod(uHand, (a.xy - uField.xy) * uField.zw, 0.);
  // a stem has its head to carry, which gets there late and leaves late
  if (o.type > .5 && lying < .5) hand.xy = hand.xy * .85 - hand.zw * .035;
  o.lean = f * b.y;
  // seen from in between them, a blade that only bows is still in the way: it
  // has to go over from the foot
  o.lean += hand.xy * .38 * among() * (1. - .9 * lying);
  o.bend = f * b.z * mix(1.25, 1., sat(uBed.z)) + w3.xy * give + hand.xy * (1. - .9 * lying);
  // let down, it lies along the wind
  o.lean = mix(uWind.xy * (1.25 + .2 * a.w) + f * .25, o.lean, o.stand);
  o.bend *= mix(.3, 1., o.stand);
  o.gust = w3.z;
  if (uBed.w > 0. && o.type < 1.5) {
    // as the graph it's combed one way, and the tall days hang over their edge
    o.lean = mix(o.lean, uWind.xy * (.7 + .35 * a.w) + f * .45, uBed.w * .85);
    o.h *= 1. + .5 * uBed.w * sat(c.z * .3 - .2) * a.w;
  }
  o.push = hand.xy;
  o.press = length(hand.xy);
  return o;
}
vec3 heading(Blade b, float s) {
  vec2 v = b.lean + b.bend * s * sqrt(s);
  float l = length(v);
  float a = min(l, 2.5);
  vec2 d = l > 1e-4 ? v / l : vec2(1., 0.);
  return vec3(d.x * sin(a), cos(a), d.y * sin(a));
}
/** Simpson over the heading. Height is over the foot of the blade. */
vec3 along(Blade b, float s) {
  vec3 p = (heading(b, 0.) + 4. * heading(b, s * .5) + heading(b, s)) * (s * b.h / 6.);
  p.y = max(p.y, .004 + .01 * b.seed);
  return vec3(b.root.x, 0., b.root.y) + p;
}
`;

/** Thin things stay at least a pixel wide and pay for it in cover. */
export const COVER_FN = /* glsl */ `
float pixelAt(vec3 world) {
  return max(.02, dot(world - uEye.xyz, uFwd.xyz)) * uLens.z;
}
`;

/** Far air between here and the eye. Mist on the ground is its own thing. */
export const HAZE_FN = /* glsl */ `
vec4 haze(vec3 world) {
  vec3 v = world - uEye.xyz;
  float d = length(v);
  float far = 1. - exp(-pow(max(0., d - 9.) * .0085 * uHaze.w, 1.5));
  return vec4(fogColour(v / d), far * (1. - uBed.w));
}
`;
