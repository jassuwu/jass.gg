/**
 * THE SHEET, LIT. A photograph of the page (page-photo.ts) printed on the
 * soft body, seen through a real camera. At rest every pixel is the page's
 * own: the camera sits square on, the light adds nothing to flat paper, and
 * the sheet can come and go without anyone seeing it.
 *
 * The slope is where everything shows, so the slope gets the colour: a warm
 * gel rakes in from one side and an ultramarine one from the other, and the
 * highlight between them splits like light through a prism. A slap leaves
 * heat round the characters, drawn as a thermogram, which is what heat looks
 * like to an instrument. Ink the wave passes over glows and cools behind it.
 */
import { carded, coarser, Lull } from "@/scripts/gl-rig";
import { alike, develop, ink, type Plate } from "./page-photo";
import { MAX_WAVES, P, type Sheet } from "./ass-slap-body";
import { letGo } from "@/scripts/let-go";

/** Where the lens is. `square()` is the reader's own view. */
export interface Lens {
  /** What it looks at, css px on the page. */
  x: number;
  y: number;
  /** px from the page, and px of focal length. */
  dist: number;
  focal: number;
  tilt: number;
  yaw: number;
  /** 0..1 cinema: house lights down, raking light up. */
  cinema: number;
  /** 0..1, how far everything but the five characters has burnt out to bare
      paper: see `K` in ass-slap-act.ts. */
  bleach: number;
  /** 0..1, the same for the five characters, for the moment they jump. */
  blind: number;
  /** Bar height as a fraction of the frame. */
  bars: number;
  /** 0..1, how far the room has dimmed for a held press. */
  hush: number;
  /** 0..1, how steady the light is held, for a hand that will not stop. */
  calm: number;
  /** 0..1, how hot the held characters are. */
  charge: number;
}

export const FOCAL = 1150;
export const square = (w: number, h: number): Lens => ({
  x: w / 2,
  y: h / 2,
  dist: FOCAL,
  focal: FOCAL,
  tilt: 0,
  yaw: 0,
  cinema: 0,
  bleach: 0,
  blind: 0,
  bars: 0,
  hush: 0,
  calm: 0,
  charge: 0,
});

/**
 * FLASHES CAN HURT PEOPLE (friend.ts has the rule, WCAG 2.3.1 is the source).
 * A bright band crossing a page is a flash everywhere it passes, and a camera
 * moving over type is hundreds. Rings ask `mayFlash()`, three a second and no
 * more, and the close-up only moves while there is nothing to see. The rest is
 * a white page's problem, where a flash is any dip below nine tenths:
 *
 *   PAPER    what a white page keeps of its light once a ring is out past the
 *            first few characters. Nearer than that is too small to matter.
 *   SHOVE    how far a ring pushes black type about on white, against 1 on a
 *            dark page. Type jumping in and out of place counts as well.
 *   CALM     the same, once slaps come faster than three a second. By then the
 *            dent is blinking too, so its light is held steady with the rest.
 *   EMBER    how many times longer the ink stays hot, at that speed.
 *
 * Measured with .scratch/overnight/tools/flash.mjs. Measure again after any
 * change to the light, in both themes.
 */
export const LIGHT = { PAPER: 0.92, SHOVE: 0.3, CALM: 0.12, EMBER: 8 };

const FIELD = /* glsl */ `
uniform sampler2D uField;
uniform vec2 uO;
uniform float uS;
uniform float uCrease;
uniform float uFade;
uniform float uShove;
uniform float uEmber;
uniform int uN;
uniform vec4 uW0[${MAX_WAVES}];
uniform vec4 uW1[${MAX_WAVES}];
uniform vec4 uW2[${MAX_WAVES}];

/* Quadratic B-spline over nine nodes. His skin is bound the same way, for the
   same reason: bilinear shows every cell of the lattice as a box. */
void body(vec2 p, out vec4 f, out vec2 g) {
  f = vec4(0.0);
  g = vec2(0.0);
  vec2 q = (p - uO) / uS;
  ivec2 n = textureSize(uField, 0);
  if (q.x < 1.0 || q.y < 1.0 || q.x > float(n.x) - 2.0 || q.y > float(n.y) - 2.0) return;
  ivec2 b = ivec2(floor(q + 0.5));
  vec2 t = q - vec2(b);
  vec2 lo = 0.5 - t, hi = 0.5 + t;
  vec2 w[3];
  w[0] = 0.5 * lo * lo;
  w[1] = 0.75 - t * t;
  w[2] = 0.5 * hi * hi;
  vec2 d[3];
  d[0] = -lo;
  d[1] = -2.0 * t;
  d[2] = hi;
  for (int j = 0; j < 3; j++)
    for (int i = 0; i < 3; i++) {
      vec4 v = texelFetch(uField, b + ivec2(i - 1, j - 1), 0);
      f += v * w[i].x * w[j].y;
      g += v.z * vec2(d[i].x * w[j].y, w[i].x * d[j].y);
    }
  f *= uFade;
  g *= uFade / uS;
}

float across(vec2 p, float side, float r) {
  float over = smoothstep(0.0, 14.0 + r * 0.8, -(p.x - uCrease) * side);
  return 1.0 - over * 0.62 * (1.0 - smoothstep(20.0, 210.0, r));
}

/* The travelling bulge: paper piled up behind the front, a slighter dent
   ahead of it. */
float bulge(float r, vec4 w0, vec4 w1) {
  float u = (r - w0.z) / w1.y;
  float s = mix(1.0, 0.42, smoothstep(-0.9, 0.9, u));
  float far = max(r - w0.w, 0.0);
  /* It leaves low and stands up as it goes. */
  float rise = 0.24 + 0.76 * smoothstep(0.0, 110.0, w0.z - w0.w);
  return rise * -u * exp(-u * u) * 2.33 * s * w1.x * exp(-far / w1.z)
    * smoothstep(0.0, w0.w * 1.2, r);
}

/* Lift, slope, and how hot each front has left the ink behind it. */
float waves(vec2 p, inout vec3 d, inout vec2 g) {
  float burn = 0.0;
  for (int i = 0; i < uN; i++) {
    vec4 w0 = uW0[i], w1 = uW1[i];
    vec2 v = p - w0.xy;
    float r = max(length(v), 1e-3);
    float back = w0.z - r;
    if (back < -3.3 * w1.y) continue;
    if (back < 3.3 * w1.y) {
      vec2 dir = v / r;
      float k = across(p, w1.w, r);
      float a = bulge(r - 0.5, w0, w1) * k;
      float b = bulge(r + 0.5, w0, w1) * k;
      float z = 0.5 * (a + b);
      d += vec3(dir * z * 0.42, z) * uShove;
      g += dir * (b - a);
    }
    burn = max(burn, uW2[i].y * smoothstep(-0.5, 0.5, back / w1.y)
      * exp(-max(back, 0.0) / ((34.0 + 0.3 * w0.z) * uEmber) - max(r - w0.w, 0.0) / (w1.z * 1.4))
      * smoothstep(0.0, w0.w, r + 6.0));
  }
  return burn;
}
`;

/* Slope, height and burn for the whole page, once a frame, a texel to every two px.
   Every pixel of the picture and every step of every shadow reads this back,
   so six waves cost the same as one. */
const BAKE_VERT = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const BAKE_FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec4 uRoom;
uniform vec2 uCells;
out vec4 o;
${FIELD}
void main() {
  vec2 p = uRoom.xy + gl_FragCoord.xy / uCells * uRoom.zw;
  vec4 f;
  vec2 g;
  body(p, f, g);
  vec3 d = f.xyz;
  float burn = waves(p, d, g);
  o = vec4(g, d.z, burn);
}`;

const VERT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aP;
uniform vec2 uView;
uniform vec3 uEye;
uniform mat3 uAxes;
uniform float uFocal;
out vec2 vRest;
out vec3 vPos;
${FIELD}
void main() {
  vec4 f;
  vec2 g;
  body(aP, f, g);
  vec3 d = f.xyz;
  waves(aP, d, g);
  vec3 P = vec3(aP, 0.0) + d;
  vec3 q = (P - uEye) * uAxes;
  vRest = aP;
  vPos = P;
  float far = 6000.0, near = 8.0;
  gl_Position = vec4(
    q.x * uFocal / (uView.x * 0.5),
    -q.y * uFocal / (uView.y * 0.5),
    (q.z * (far + near) - 2.0 * far * near) / (far - near),
    q.z
  );
}`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vRest;
in vec3 vPos;
out vec4 o;
uniform vec2 uView;
uniform float uDpr;
uniform vec2 uRes;
uniform vec3 uEye;
uniform mat3 uAxes;
uniform sampler2D uPage;
uniform sampler2D uMid;
uniform sampler2D uFine;
uniform sampler2D uFibre;
uniform sampler2D uBaked;
uniform vec4 uRoom;
uniform float uLite;
uniform vec4 uMidAt;
uniform vec4 uFineAt;
uniform vec3 uBg;
uniform float uInk;
uniform float uDark;
uniform float uCinema;
uniform float uHush;
uniform float uBleach;
uniform float uBlind;
uniform float uPaper;
uniform float uCalm;
uniform float uCharge;
uniform vec4 uRun;
uniform float uBars;
uniform vec3 uFocus;
uniform vec3 uKey;
uniform float uTime;
${FIELD}

float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334677u, 3812015801u);
  return float((q.x ^ q.y) * 1597334677u) / 4294967295.0;
}
float within(vec2 p, vec4 r) {
  vec2 a = smoothstep(r.xy, r.xy + 3.0, p) * (1.0 - smoothstep(r.xy + r.zw - 3.0, r.xy + r.zw, p));
  return a.x * a.y;
}

/* The page at a point, from whichever plate is sharp enough. One lookup,
   except across the seam between two plates. */
vec3 page(vec2 p, vec2 dx, vec2 dy, float fine) {
  float f = fine > 0.0 ? within(p, uFineAt) * fine : 0.0;
  float m = fine > 0.0 && f < 1.0 ? within(p, uMidAt) * fine : 0.0;
  vec3 c = vec3(0.0);
  if (f < 1.0 && m < 1.0) {
    vec2 uv = p / uView;
    vec2 q = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    c = mix(uBg, textureGrad(uPage, uv, dx / uView, dy / uView).rgb, q.x * q.y);
  }
  if (m > 0.0)
    c = mix(c, textureGrad(uMid, (p - uMidAt.xy) / uMidAt.zw, dx / uMidAt.zw, dy / uMidAt.zw).rgb, m);
  if (f > 0.0)
    c = mix(c, textureGrad(uFine, (p - uFineAt.xy) / uFineAt.zw, dx / uFineAt.zw, dy / uFineAt.zw).rgb, f);
  return c;
}

float cover(vec3 c) { return clamp(length(c - uBg) / uInk, 0.0, 1.0); }

/* Linear luminance, near enough. */
float bright(vec3 c) { return dot(pow(max(c, 0.0), vec3(2.2)), vec3(0.2126, 0.7152, 0.0722)); }

/* Black body on black. */
vec3 hot(float h) {
  h = clamp(h, 0.0, 1.15);
  vec3 c = mix(vec3(0.0), vec3(0.12, 0.03, 0.5), smoothstep(0.0, 0.18, h));
  c = mix(c, vec3(0.8, 0.07, 0.06), smoothstep(0.16, 0.36, h));
  c = mix(c, vec3(1.0, 0.36, 0.02), smoothstep(0.32, 0.56, h));
  c = mix(c, vec3(1.0, 0.82, 0.2), smoothstep(0.62, 0.88, h));
  return mix(c, vec3(1.0, 0.98, 0.9), smoothstep(0.86, 1.1, h));
}
/* The same instrument on white: cold is paper, hot is ink. */
vec3 stain(float h) {
  h = clamp(h, 0.0, 1.15);
  vec3 c = mix(vec3(1.0), vec3(1.0, 0.93, 0.28), smoothstep(0.0, 0.24, h));
  c = mix(c, vec3(1.0, 0.55, 0.02), smoothstep(0.2, 0.46, h));
  c = mix(c, vec3(0.95, 0.05, 0.42), smoothstep(0.42, 0.72, h));
  return mix(c, vec3(0.28, 0.02, 0.62), smoothstep(0.7, 1.05, h));
}

vec4 baked(vec2 p) { return texture(uBaked, (p - uRoom.xy) / uRoom.zw); }

void main() {
  float fy = gl_FragCoord.y / uRes.y;
  if (min(fy, 1.0 - fy) < uBars) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec2 p = vRest;
  vec2 dx = dFdx(p), dy = dFdy(p);
  vec2 g;
  float z, burn, warmth;
  if (uCinema > 0.0) {
    /* This close, a texel to every two px is a visible facet. */
    vec4 f;
    body(p, f, g);
    vec3 d = f.xyz;
    burn = waves(p, d, g);
    z = d.z;
    warmth = f.w;
  } else {
    vec4 b = baked(p);
    g = b.xy;
    z = b.z;
    burn = b.w;
    vec2 q = (p - uO) / uS + 0.5, n = vec2(textureSize(uField, 0));
    vec2 in_ = step(vec2(1.0), q) * step(q, n - 1.0);
    warmth = texture(uField, q / n).w * in_.x * in_.y * uFade;
  }
  burn += warmth * 0.8;
  /* A held press works the five characters until they glow. */
  if (uCharge > 0.0) {
    vec2 q = abs(p - uRun.xy) - uRun.zw;
    burn += uCharge * (1.0 - smoothstep(-1.0, 1.5, max(q.x, q.y)));
  }
  burn = clamp(burn, 0.0, 1.2);

  /* Most of the page is not doing anything, and costs one lookup. */
  if (uCinema + uHush == 0.0 && burn < 0.003 && dot(g, g) < 1e-8) {
    o = vec4(page(p, dx, dy, 0.0), 1.0);
    return;
  }

  /* How near the ink is. Paper only holds the heat the ink next to it throws,
     so a hot patch is always the shape of the characters. Left to fill the
     palm print it was a red disc on a dome, and that is not on this page. */
  float halo = 0.0;
  if (burn > 0.004) {
    vec2 uv = p / uView;
    halo = cover(textureLod(uPage, uv, log2(uDpr) + 1.6).rgb) * 0.65
      + cover(textureLod(uPage, uv, log2(uDpr) + 3.2).rgb) * 0.9;
  }
  float heat = warmth * smoothstep(0.03, 0.42, halo);

  float grain = max(length(dx), length(dy)) * uDpr;
  float fine = 1.0 - smoothstep(0.86, 0.98, grain);
  vec3 toEye = uEye - vPos;
  float depth = dot(-toEye, uAxes[2]);
  vec3 V = normalize(toEye);

  vec2 smooth_ = g;

  /* The close-up: fibre in the paper, and ink pressed into it. */
  float near = uLite > 0.5 ? 0.0 : uCinema * (1.0 - smoothstep(0.35, 0.7, grain));
  if (near > 0.0) {
    g += (texture(uFibre, p / 40.0).rg - 0.5) * (uDark > 0.5 ? 0.13 : 0.12) * near;
    float k = 0.18;
    float c = cover(page(p, dx, dy, fine));
    float r = cover(page(p + vec2(k, 0.0), dx, dy, fine));
    float b = cover(page(p + vec2(0.0, k), dx, dy, fine));
    g -= vec2(r - c, b - c) * 0.8 * near;
  }

  /* The page under a clear skin: a slope bends what is below it, and bends
     blue further than red. */
  vec2 bend = -g * mix(3.4, 0.8, uCinema);
  float blur = uLite > 0.5 ? 0.0 : uCinema * abs(depth - uFocus.z) / depth * 46.0;
  vec3 col;
  if (blur > 0.6) {
    float s = 1.0 + blur * 0.55;
    vec2 bx = dx * s, by = dy * s;
    col = vec3(0.0);
    float turn = hash(gl_FragCoord.xy) * 6.283;
    for (int i = 0; i < 6; i++) {
      float a = turn + float(i) * 2.39996;
      float r = sqrt((float(i) + 0.5) / 6.0) * blur;
      col += page(p + bend + dx * cos(a) * r + dy * sin(a) * r, bx, by, 0.0);
    }
    col /= 6.0;
    if (blur < 2.6 && fine > 0.0)
      col = mix(page(p + bend, dx, dy, fine), col, smoothstep(0.6, 2.6, blur));
  } else if (dot(bend, bend) < 4e-4) {
    col = page(p, dx, dy, fine);
  } else {
    col.r = page(p + bend * 0.72, dx, dy, fine).r;
    col.g = page(p + bend, dx, dy, fine).g;
    col.b = page(p + bend * 1.3, dx, dy, fine).b;
  }
  if (uBleach > 0.0) {
    vec2 q = abs(p - uRun.xy) - uRun.zw;
    col = mix(col, uBg, uBleach * mix(uBlind, 1.0, smoothstep(-1.0, 1.0, max(q.x, q.y))));
  }
  float inked = cover(col);

  vec3 N = normalize(vec3(-g, 1.0));
  float lean = dot(N, uKey) / uKey.z - 1.0;
  float lit = 1.0 - exp(-max(lean, 0.0) * 1.5);
  float lost = 1.0 - exp(-max(-lean, 0.0) * 1.7);
  float steep = 1.0 - N.z;
  vec3 H = normalize(uKey + V);
  float flatH = pow(max(H.z, 0.0), 70.0);
  float gloss = max(0.0, pow(max(dot(N, H), 0.0), 70.0) - flatH);

  /* The highlight, taken apart: each colour at its own slope. */
  vec3 at = vec3(0.30, 0.42, 0.56);
  vec3 prism = exp(-pow((vec3(lean) - at) / 0.115, vec3(2.0)));
  prism *= smoothstep(0.10, 0.3, lean);

  float shade = 1.0;
  if (uCinema > 0.01 && uLite < 0.5) {
    float z0 = z + 0.5;
    vec2 dir = uKey.xy / length(uKey.xy);
    float rise = uKey.z / length(uKey.xy);
    float s = 2.0 + hash(gl_FragCoord.xy + 3.0) * 1.5;
    float dark = 0.0;
    for (int i = 0; i < 11; i++) {
      float over = baked(p + dir * s).z - (z0 + rise * s);
      dark = max(dark, over / (1.5 + s * 0.09));
      s = s * 1.4 + 1.2;
    }
    shade = 1.0 - clamp(dark, 0.0, 1.0) * uCinema;
  }

  /* Sodium, not sunlight: let any blue into this and the lit bank goes tan. */
  vec3 warm = vec3(1.0, 0.5, 0.0);
  vec3 cool = vec3(0.16, 0.26, 1.0);
  float pit = smoothstep(0.0, 30.0, -z);
  vec3 flat_ = col;

  if (uDark > 0.5) {
    vec3 paint = warm * pow(lit, 1.25) * 0.62 * shade
      + cool * pow(lost, 1.2) * 0.6
      + prism * 0.3 * shade
      + vec3(1.0, 0.94, 0.86) * gloss * 0.8 * shade;
    vec3 glow = hot(heat * 0.95);
    /* A white highlight on red paper is pink. On hot paper it stays gold. */
    paint *= mix(vec3(1.0), vec3(1.0, 0.5, 0.07), smoothstep(0.02, 0.2, heat) * (1.0 - lost));
    paint *= 1.0 - 0.42 * uCalm * (1.0 - uCinema);
    col += paint * (1.0 - 0.35 * inked);
    col *= 1.0 - 0.45 * pit * (1.0 - lit) * (1.0 - inked);
    /* Violet heat under a gold lamp would be pink too. */
    glow *= mix(vec3(1.0), vec3(1.0, 0.9, 0.1), lit);
    col += glow * (0.85 - 0.35 * lost) * (1.0 - inked);
  } else {
    vec3 tint = mix(vec3(1.0), vec3(0.3, 0.38, 1.0), lost * 0.94);
    tint *= mix(vec3(1.0), vec3(1.0, 0.84, 0.3), lit * 0.8);
    tint *= mix(vec3(1.0), vec3(0.6, 0.58, 0.86), pit * 0.6);
    /* On white the green of a prism is a highlighter pen. It goes by way of gold. */
    vec3 glass = vec3(max(prism.r, prism.g * 0.95), prism.gb);
    tint *= mix(vec3(1.0), 0.3 + 0.9 * glass, clamp(prism.r + prism.g + prism.b, 0.0, 1.0) * 0.55);
    /* Heat is its own light: yellow times a blue shadow would be mud. */
    float self = smoothstep(0.02, 0.3, heat);
    tint = mix(tint, vec3(0.35 + 0.65 * dot(tint, vec3(0.3, 0.5, 0.2))), self * 0.85);
    col *= tint * stain(heat * 0.92);
    col = mix(col, vec3(1.0), gloss * 0.85 * shade);
  }

  /* Far from the hit a white page is only tinted, never darkened. */
  if (uDark < 0.5 && uCinema < 1.0) {
    float was = bright(flat_), floor_ = was * mix(uPaper, 0.93, uCalm), is = bright(col);
    float far = max(uCalm, smoothstep(40.0, 80.0, length(p - vec2(uCrease, uRun.y)))) * (1.0 - uCinema);
    if (is < floor_) col = mix(col, flat_, clamp((floor_ - is) / max(was - is, 1e-3), 0.0, 1.0) * far);
  }

  if (uBleach > 0.0) col = mix(col, flat_, uBleach);

  /* The bare page with only its ink lit, for the sun to fall on. */
  vec3 lamped = flat_;
  float glow_ = 0.0;

  /* Hot ink, and the light it throws on the paper round it. */
  if (burn > 0.004) {
    /* Quick to glow, slow to go dark. */
    float b = pow(min(burn, 1.0), 0.65);
    if (uDark > 0.5) {
      vec3 h = hot(0.42 + 0.48 * b);
      /* White to orange goes by way of gold. The straight line is peach. */
      float k = smoothstep(0.03, 0.6, b);
      vec3 ember = mix(vec3(0.95, 0.72, 0.1), h * 1.15 + 0.06, smoothstep(0.25, 0.95, k));
      col = mix(col, ember, inked * k);
      col += h * halo * b * 0.6 * (1.0 - inked) * (1.0 - 0.7 * uBleach);
    } else {
      /* Black ink cools through violet, not through brown. */
      vec3 h = mix(vec3(0.3, 0.0, 0.62), vec3(0.95, 0.0, 0.34), smoothstep(0.12, 0.42, b));
      h = mix(h, vec3(1.0, 0.3, 0.0), smoothstep(0.42, 0.85, b) * (1.0 - 0.4 * uCalm));
      float k = inked * smoothstep(0.03, 0.5, b);
      vec3 near_ = mix(vec3(1.0), vec3(1.0, 0.72, 0.36), min(halo * b * 0.9, 1.0) * (1.0 - inked) * (1.0 - 0.7 * uBleach));
      col = mix(col, h, k) * near_;
      lamped = mix(lamped, h, k);
      glow_ = min(halo * b * 0.9, 1.0) * (1.0 - inked) * (1.0 - 0.7 * uBleach);
    }
  }

  /* House lights down, one raking lamp up. */
  if (uCinema > 0.0) {
    float away = length(p - uFocus.xy);
    float pool = exp(-pow(away / 150.0, 2.0)) * 0.75 + exp(-away / 190.0) * 0.4;
    float nd = max(dot(N, uKey), 0.0) * shade;
    vec3 lamp = vec3(1.0, 0.93, 0.82);
    vec3 shot;
    if (uDark > 0.5) {
      float broad = pow(max(dot(N, H), 0.0), 9.0) * shade;
      shot = col * (0.25 + 0.4 * inked * pool + pool * (0.35 + 0.8 * shade))
        + (lamp * mix(vec3(1.0), vec3(1.0, 0.55, 0.0), lit) * broad * 0.2 + vec3(0.10, 0.12, 0.24) * nd * 0.5) * pool * (1.0 - 0.6 * inked) * (1.0 - uBleach);
    } else {
      /* Low sun across a white sheet. The paper stays bright and only the
         colour of the light turns. It turns the way glass splits it: white
         goes to gold by way of yellow, and to blue by way of ice. The colour
         follows the shape of the sheet; the grain only roughens it, or it
         tears the bands into a heat map. */
      vec3 S = normalize(vec3(-smooth_, 1.0));
      float rise = dot(S, uKey) / uKey.z - 1.0;
      float day = 1.0 - exp(-max(rise, 0.0) * 1.5);
      float dim = 1.0 - exp(-max(-rise, 0.0) * 1.7);
      vec3 sun = vec3(0.975, 0.98, 1.0);
      sun = mix(sun, vec3(1.0, 0.98, 0.78), smoothstep(0.02, 0.26, day));
      sun = mix(sun, vec3(1.0, 0.9, 0.36), smoothstep(0.2, 0.62, day));
      sun = mix(sun, vec3(1.0, 0.8, 0.16), smoothstep(0.6, 0.95, day));
      sun = mix(sun, vec3(0.84, 0.95, 1.0), smoothstep(0.02, 0.34, dim));
      sun = mix(sun, vec3(0.56, 0.75, 1.0), smoothstep(0.3, 0.72, dim));
      /* The sky still reaches into the dent, more on one wall than the other. */
      float sky = dot(S, normalize(vec3(-uKey.xy, 0.5)));
      vec3 deep = mix(vec3(0.52, 0.72, 1.0), vec3(0.24, 0.42, 0.98), smoothstep(0.45, 1.0, sky));
      sun = mix(sun, deep, smoothstep(0.55, 1.0, dim));
      sun *= mix(vec3(0.7, 0.81, 1.0), vec3(1.0), shade);
      sun *= clamp(1.0 + (lean - rise) * 0.42, 0.8, 1.12);
      sun = mix(sun, vec3(1.0), clamp(gloss * 1.6, 0.0, 1.0) * shade);
      sun *= mix(vec3(1.0), vec3(0.8, 0.88, 1.0), smoothstep(0.4, 1.0, length(gl_FragCoord.xy / uRes - 0.5) * 1.35));
      sun = mix(sun, vec3(1.0), uBleach);
      /* The type's own light covers the sun's. Multiplied, gold on blue is
         olive. */
      sun = mix(sun, stain(heat * 0.92), smoothstep(0.02, 0.3, heat) * 0.9);
      sun = mix(sun, vec3(1.0, 0.86, 0.36), glow_ * 0.85);
      shot = lamped * sun;
    }
    if (uDark > 0.5)
      shot *= 1.0 - 0.5 * smoothstep(0.45, 1.05, length(gl_FragCoord.xy / uRes - 0.5) * 1.35);
    col = mix(col, shot, uCinema);
  }

  /* The room holds its breath while a press is held. */
  if (uHush > 0.0) {
    float away = length((p - uFocus.xy) * vec2(1.0, 1.25));
    float dim = uHush * smoothstep(26.0, 420.0, away);
    /* A dark room goes darker. A white page only goes cool: grey is dead. */
    col *= mix(vec3(1.0), uDark > 0.5 ? vec3(0.34, 0.35, 0.4) : vec3(0.82, 0.87, 1.0), dim);
  }

  float moved = clamp(length(col - flat_) * 20.0, 0.0, 1.0);
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0 * moved;
  o = vec4(col, 1.0);
}`;

const parse = (css: string): [number, number, number] => {
  const g = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = css;
  g.fillRect(0, 0, 1, 1);
  const [r, b, c] = g.getImageData(0, 0, 1, 1).data;
  return [r / 255, b / 255, c / 255];
};

/** Lines close together under the glyphs, wide apart out in the margins. */
function lines(centre: number, from: number, to: number): number[] {
  const out = [centre];
  for (const dir of [-1, 1]) {
    let at = centre;
    let step = 2;
    while (dir < 0 ? at > from : at < to) {
      if (Math.abs(at - centre) > 70) step = Math.min(step * 1.06, 40);
      at += dir * step;
      out.push(at);
    }
  }
  return out.sort((a, b) => a - b);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly lull: Lull;
  private readonly prog: WebGLProgram;
  private readonly baker: WebGLProgram;
  private readonly parts: WebGLShader[] = [];
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  /** What gets baked: the page, and a margin the tilted lens can see into. */
  private room: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private cells: [number, number] = [1, 1];
  private baked: WebGLFramebuffer | null = null;
  private bakedIn: WebGLTexture | null = null;
  private count = 0;
  private plate?: Plate;
  private sheet?: Sheet;
  private dpr = 1;
  private detailed = false;
  private none: Rect = { x: -1e5, y: -1e5, w: 1, h: 1 };
  private midAt = this.none;
  private fineAt = this.none;
  private bg: [number, number, number] = [0, 0, 0];
  private inkSpan = 1;
  dark = true;
  private shove = 1;
  private ember = 1;
  private started = false;
  /** Drop the costly half of the close-up, for a machine that is behind. */
  lite = false;
  /** 1..0 over the last quarter second, so the end lands on the page exactly. */
  fade = 1;
  lost = false;

  /** Throws where WebGL2 is missing; the caller keeps the sound. Compiling
      only starts here: see `ready()`. */
  constructor() {
    const c = (this.canvas = document.createElement("canvas"));
    c.setAttribute("aria-hidden", "true");
    c.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50";
    const gl = carded(c, { alpha: false, antialias: false, depth: true });
    if (!gl?.getExtension("EXT_color_buffer_float"))
      throw new Error("no webgl2 with float targets");
    this.gl = gl;
    this.lull = new Lull(gl);
    c.addEventListener("webglcontextlost", () => (this.lost = true));
    /* Before anything links, or the first "are you done" stops the page. */
    gl.getExtension("KHR_parallel_shader_compile");
    this.prog = this.compile(VERT, FRAG);
    this.baker = this.compile(BAKE_VERT, BAKE_FRAG);
  }

  private compile(vert: string, frag: string): WebGLProgram {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      this.parts.push(s);
    }
    gl.bindAttribLocation(p, 0, "aP");
    gl.linkProgram(p);
    return p;
  }

  /** Resolves when the shaders have compiled, off the main thread where the
      browser can. False means this machine cannot draw the sheet. */
  async ready(): Promise<boolean> {
    const { gl } = this;
    const both = [this.prog, this.baker];
    const ext = gl.getExtension("KHR_parallel_shader_compile");
    if (ext)
      while (
        !this.lost &&
        !both.every((p) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))
      )
        await new Promise((r) => setTimeout(r, 8));
    if (this.lost) return false;
    if (this.started) return true;
    if (!both.every((p) => gl.getProgramParameter(p, gl.LINK_STATUS))) {
      if (import.meta.env.DEV)
        console.warn(
          ...this.parts.map((s) => gl.getShaderInfoLog(s)),
          ...both.map((p) => gl.getProgramInfoLog(p)),
        );
      return false;
    }
    this.started = true;
    this.begin();
    return true;
  }

  private begin(): void {
    const { gl, prog: p } = this;
    gl.useProgram(p);
    const slot = (unit: number): WebGLTexture => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      return t;
    };
    /* The last one is what the baker draws into. */
    ["uField", "uPage", "uMid", "uFine", "uFibre", "uBaked"].forEach((n, i) => {
      this.bakedIn = slot(i);
      gl.uniform1i(this.u(n), i);
    });
    this.baked = gl.createFramebuffer();
    this.weave();
  }

  private u(name: string, p = this.prog): WebGLUniformLocation | null {
    const key = p === this.prog ? name : "bake " + name;
    let l = this.at.get(key);
    if (l === undefined) {
      l = this.gl.getUniformLocation(p, name);
      this.at.set(key, l);
    }
    return l;
  }

  /** Paper tooth, as slopes: three octaves that tile, baked once. */
  private weave(): void {
    const { gl } = this;
    const N = 256;
    const h = new Float32Array(N * N);
    for (const [cells, amp] of [
      [28, 1],
      [70, 0.5],
      [128, 0.28],
    ]) {
      const g = Float32Array.from({ length: cells * cells }, Math.random);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const u = (x / N) * cells;
          const v = (y / N) * cells;
          const i = Math.floor(u);
          const j = Math.floor(v);
          const a = (u - i) ** 2 * (3 - 2 * (u - i));
          const b = (v - j) ** 2 * (3 - 2 * (v - j));
          const at = (p: number, q: number): number =>
            g[(q % cells) * cells + (p % cells)];
          h[y * N + x] +=
            amp *
            ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
              (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
        }
    }
    const px = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c = h[y * N + x];
        const o = (y * N + x) * 4;
        px[o] = 128 + (h[y * N + ((x + 1) % N)] - c) * 300;
        px[o + 1] = 128 + (h[((y + 1) % N) * N + x] - c) * 300;
      }
    gl.activeTexture(gl.TEXTURE4);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      N,
      N,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      px,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
  }

  /** Print the page on the sheet. */
  load(plate: Plate, sheet: Sheet): void {
    const { gl } = this;
    this.plate = plate;
    this.sheet = sheet;
    this.dpr = Math.min(devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(plate.w * this.dpr);
    this.canvas.height = Math.round(plate.h * this.dpr);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.bg = parse(plate.background);
    this.dark = this.bg[0] + this.bg[1] + this.bg[2] < 1.5;
    const fg = parse(getComputedStyle(document.body).color);
    this.inkSpan =
      0.62 *
      Math.hypot(...this.bg.map((v, i) => v - fg[i])); /* muted ink counts */

    this.print("page", develop(plate, this.dpr));
    const g = sheet.glyphs;
    this.fineAt = this.zoom("fine", {
      x: g.x - g.rx - 5,
      y: g.y - g.ry - 5,
      w: g.rx * 2 + 10,
      h: g.ry * 2 + 10,
    });

    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      sheet.nx,
      sheet.ny,
      0,
      gl.RGBA,
      gl.FLOAT,
      sheet.field,
    );

    const m = 160;
    this.room = { x: -m, y: -m, w: plate.w + m * 2, h: plate.h + m * 2 };
    this.cells = [Math.ceil(this.room.w / 2), Math.ceil(this.room.h / 2)];
    gl.activeTexture(gl.TEXTURE5);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      ...this.cells,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.baked);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.bakedIn,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const xs = lines(g.crease, -900, plate.w + 900);
    const ys = lines(g.y, -900, plate.h + 500);
    const v = new Float32Array(xs.length * ys.length * 2);
    let o = 0;
    for (const y of ys)
      for (const x of xs) {
        v[o++] = x;
        v[o++] = y;
      }
    const idx = new Uint32Array((xs.length - 1) * (ys.length - 1) * 6);
    o = 0;
    for (let j = 0; j < ys.length - 1; j++)
      for (let i = 0; i < xs.length - 1; i++) {
        const a = j * xs.length + i;
        const c = a + xs.length;
        idx.set([a, a + 1, c, c, a + 1, c + 1], o);
        o += 6;
      }
    this.count = idx.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  /** This card can't keep up: fewer pixels, off the same print. */
  coarser(): void {
    const { canvas, gl, plate } = this;
    if (!plate) return;
    const now = canvas.width / plate.w;
    const k = coarser(now);
    /* Nothing left to give, and a canvas told its own size starts over. */
    if (k > now * 0.99) return;
    this.lull.first(() => {
      canvas.width = Math.round(plate.w * k);
      canvas.height = Math.round(plate.h * k);
      gl.viewport(0, 0, canvas.width, canvas.height);
    });
  }

  /** The page may have changed under the sheet: a hover faded, an aside
      arrived. Printing is three big uploads, so only if it did. */
  reprint(plate: Plate): void {
    if (this.plate && alike(this.plate, plate)) return;
    this.plate = plate;
    this.print("page", develop(plate, this.dpr));
    this.zoom("fine", this.fineAt);
    if (this.detailed) this.zoom("mid", this.midAt);
  }

  /** The lines round the glyphs, sharp enough for the close-up. */
  detail(): void {
    if (this.detailed || !this.sheet) return;
    this.detailed = true;
    const g = this.sheet.glyphs;
    this.midAt = this.zoom("mid", {
      x: g.x - 170,
      y: g.y - 130,
      w: 340,
      h: 200,
    });
  }

  private print(which: "page" | "mid" | "fine", c: HTMLCanvasElement): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + { page: 1, mid: 2, fine: 3 }[which]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext && which !== "page")
      gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    c.width = c.height = 0;
  }

  /** Set part of the page again at the size the close-up needs. */
  private zoom(which: "mid" | "fine", r: Rect): Rect {
    const p = this.plate!;
    const k = Math.min(2048 / r.w, 26);
    const c = document.createElement("canvas");
    c.width = Math.round(r.w * k);
    c.height = Math.round(r.h * k);
    const g = c.getContext("2d", { alpha: false })!;
    g.fillStyle = p.background;
    g.fillRect(0, 0, c.width, c.height);
    g.scale(c.width / r.w, c.height / r.h);
    g.translate(-r.x, -r.y);
    ink(g, {
      words: p.words.filter(
        (w) =>
          w.x < r.x + r.w &&
          w.x + w.w > r.x &&
          w.top < r.y + r.h &&
          w.top + w.h > r.y,
      ),
      marks: p.marks,
      pictures: p.pictures,
    });
    this.print(which, c);
    return r;
  }

  /** What both passes need to know about the sheet. */
  private shape(sheet: Sheet, p: WebGLProgram): void {
    const { gl } = this;
    const u = (n: string): WebGLUniformLocation | null => this.u(n, p);
    gl.uniform2f(u("uO"), sheet.ox, sheet.oy);
    gl.uniform1f(u("uS"), sheet.s);
    gl.uniform1f(u("uCrease"), sheet.glyphs.crease);
    gl.uniform1f(u("uFade"), this.fade);
    gl.uniform1f(u("uShove"), this.shove);
    gl.uniform1f(u("uEmber"), this.ember);
    const w = sheet.waves;
    gl.uniform1i(u("uN"), w.length);
    if (w.length) {
      const a = new Float32Array(w.length * 4);
      const b = new Float32Array(w.length * 4);
      const c = new Float32Array(w.length * 4);
      w.forEach((v, i) => {
        a.set([v.x, v.y, v.front, v.start], i * 4);
        const amp = this.fade * v.amp * Math.exp(-v.age * P.waveDecay);
        b.set([amp, v.width, v.reach, v.side], i * 4);
        c.set(
          [v.age, this.fade * v.heat * Math.exp(-v.age * 1.1), 0, 0],
          i * 4,
        );
      });
      gl.uniform4fv(u("uW0"), a);
      gl.uniform4fv(u("uW1"), b);
      gl.uniform4fv(u("uW2"), c);
    }
  }

  private bake(sheet: Sheet): void {
    const { gl, baker, room, cells } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.baked);
    gl.viewport(0, 0, ...cells);
    gl.useProgram(baker);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform1i(this.u("uField", baker), 0);
    gl.uniform4f(this.u("uRoom", baker), room.x, room.y, room.w, room.h);
    gl.uniform2f(this.u("uCells", baker), ...cells);
    this.shape(sheet, baker);
    /* The target may not also be bound to be read. */
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, this.bakedIn);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog);
  }

  draw(lens: Lens, time: number): void {
    const { gl, sheet, plate } = this;
    if (!sheet || !plate || this.lost || this.lull.on) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      sheet.nx,
      sheet.ny,
      gl.RGBA,
      gl.FLOAT,
      sheet.field,
    );
    this.shove = this.dark
      ? 1
      : LIGHT.SHOVE + (LIGHT.CALM - LIGHT.SHOVE) * lens.calm;
    /* Hammered ink has no time to cool. Going cold and hot again between hits
       is what flickers on a narrow page, where most of what is there is ink. */
    this.ember = this.dark ? 1 : 1 + LIGHT.EMBER * lens.calm;
    this.bake(sheet);

    const st = Math.sin(lens.tilt);
    const ct = Math.cos(lens.tilt);
    const sy = Math.sin(lens.yaw);
    const cy = Math.cos(lens.yaw);
    gl.uniform2f(this.u("uView"), plate.w, plate.h);
    gl.uniform1f(this.u("uDpr"), this.dpr);
    gl.uniform2f(this.u("uRes"), this.canvas.width, this.canvas.height);
    gl.uniform3f(
      this.u("uEye"),
      lens.x + lens.dist * st * sy,
      lens.y + lens.dist * st * cy,
      lens.dist * ct,
    );
    /* Columns: right, down, forward. */
    gl.uniformMatrix3fv(this.u("uAxes"), false, [
      cy,
      -sy,
      0,
      sy * ct,
      cy * ct,
      -st,
      -st * sy,
      -st * cy,
      -ct,
    ]);
    gl.uniform1f(this.u("uFocal"), lens.focal);
    this.shape(sheet, this.prog);
    const rect = (n: string, r: Rect): void =>
      gl.uniform4f(this.u(n), r.x, r.y, r.w, r.h);
    rect("uRoom", this.room);
    rect("uMidAt", this.midAt);
    rect("uFineAt", this.fineAt);
    gl.uniform3f(this.u("uBg"), ...this.bg);
    gl.uniform1f(this.u("uInk"), this.inkSpan);
    gl.uniform1f(this.u("uDark"), this.dark ? 1 : 0);
    gl.uniform1f(this.u("uCinema"), lens.cinema);
    gl.uniform1f(this.u("uHush"), lens.hush);
    gl.uniform1f(this.u("uBleach"), lens.bleach);
    gl.uniform1f(this.u("uBlind"), lens.blind);
    gl.uniform1f(this.u("uPaper"), LIGHT.PAPER);
    gl.uniform1f(this.u("uCalm"), lens.calm);
    gl.uniform1f(this.u("uCharge"), lens.charge);
    const run = sheet.glyphs;
    gl.uniform4f(this.u("uRun"), run.x, run.y, run.rx + 1.5, run.ry + 3);
    gl.uniform1f(this.u("uBars"), lens.bars);
    gl.uniform1f(this.u("uLite"), this.lite ? 1 : 0);
    gl.uniform3f(
      this.u("uFocus"),
      lens.cinema > 0 ? lens.x : sheet.glyphs.x,
      lens.cinema > 0 ? lens.y : sheet.glyphs.y,
      lens.dist,
    );
    /* A lamp up and to the left; in the close-up it drops to graze the paper
       from the far side, so the bulge throws its shadow at the lens. */
    const k = lens.cinema;
    const kx = -0.72 + (-Math.sign(lens.yaw || 1) * 0.86 + 0.72) * k;
    const ky = -0.5 + (-0.42 + 0.5) * k;
    const kz = 0.62 + (0.3 - 0.62) * k;
    const kl = Math.hypot(kx, ky, kz);
    gl.uniform3f(this.u("uKey"), kx / kl, ky / kl, kz / kl);
    gl.uniform1f(this.u("uTime"), (time * 60) % 97);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
  }

  dispose(): void {
    this.lost = true;
    this.canvas.remove();
    this.plate = undefined;
    this.sheet = undefined;
    letGo(this.gl);
  }
}
