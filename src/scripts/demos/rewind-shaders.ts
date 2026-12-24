/**
 * THE PAD, FOR THE CARD. Four programs, one idea each:
 *
 *   sheet  one page, bent round a cylinder that travels across it
 *   block  everything still underneath, seen from the side: one line a commit
 *   desk   what the pad lies on, and the shadow it throws
 *   lens   speed: the last frame kept a little, and smeared the way it moved
 *
 * Space is css pixels with the middle of the window at 0,0, y up and z toward
 * the reader. A sheet lying flat with the camera at home lands on exactly the
 * pixels the page had, which is what lets the live page be the top one.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;
`;

/** Where a point of a sheet goes when the roll has passed it. */
const BEND = `
uniform vec2 uDir;     // the way the roll travels, unit
uniform float uAt;     // how far along that it has got
uniform float uR;      // its radius
uniform float uOver;   // the angle the sheet lets go of the roll at
vec3 bend(vec2 p, out vec3 n) {
  float s = dot(p, uDir);
  float d = uAt - s;
  n = vec3(0.0, 0.0, 1.0);
  if (d <= 0.0) return vec3(p, 0.0);
  float a = min(d / uR, uOver);
  float rest = d - a * uR;
  float along = uAt - uR * sin(a) - rest * cos(a);
  float up = uR * (1.0 - cos(a)) + rest * sin(a);
  n = vec3(uDir * sin(a), cos(a));
  return vec3(p + uDir * (along - s), up);
}
`;

const SHEET_VS = `${HEAD}
in vec2 aAt;
uniform mat4 uView;
uniform vec2 uSize;
uniform float uZ;
uniform vec3 uFly;
${BEND}
out vec2 vP;
out vec3 vWorld;
out vec3 vN;
out float vS;
void main() {
  vP = (aAt - 0.5) * uSize;
  vec3 n;
  vec3 w = bend(vP, n) + vec3(0.0, 0.0, uZ) + uFly;
  vWorld = w;
  vN = n;
  vS = uAt - dot(vP, uDir);
  gl_Position = uView * vec4(w, 1.0);
}`;

/* The room: two long lamps overhead and a low one by the reader's hand. A
   sheet is judged by what it mirrors, because most of these pages are black
   and black has no other way to show that it bends. The three colours are read
   at three slightly different angles, so a lamp's edge comes apart the way it
   does in a thick sheet of glass. */
const ROOM = `
float strip(float v, float at, float half_, float soft) {
  return smoothstep(half_ + soft, half_, abs(v - at));
}
vec3 lamps(vec3 r) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float o = (float(i) - 1.0) * 0.045;
    float y = r.y + o;
    float x = r.x + o * 0.6;
    float key = strip(y + x * 0.22, 0.60, 0.085, 0.11);
    float low = strip(y - x * 0.30, -0.52, 0.030, 0.09);
    float side = strip(x + y * 0.15, -0.72, 0.05, 0.12);
    float sky = smoothstep(-0.2, 1.0, y) * 0.10;
    vec3 tint = key * vec3(1.35, 1.24, 1.08) + low * vec3(0.55, 0.95, 0.12) * 1.5 + side * vec3(0.16, 0.42, 1.15) * 1.2 + sky;
    c[i] = tint[i];
  }
  return c;
}
`;

const SHEET_FS = `${HEAD}
in vec2 vP;
in vec3 vWorld;
in vec3 vN;
in float vS;
out vec4 oCol;
uniform sampler2D uPage;             // a page kept whole: the live one, the first
uniform highp sampler2DArray uLines; // every line of text there has been
uniform highp usampler2D uWhere;     // for each row of each page, which line
uniform float uWhole;
uniform int uPageAt;
uniform sampler2D uGrain;
uniform vec2 uSize;
uniform vec3 uPic;      // css width of the page, its scale, rows a css px. A
                        // whole one: how much of it shows, across and down
uniform float uHas[16]; // which files are here, 0 .. 1
uniform float uNeg;     // printed from the negative
uniform vec3 uPaper;    // the page's own colour
uniform vec3 uPaperN;   // the same, before it was turned over
uniform vec3 uInkN;
uniform vec3 uInk;
uniform float uAge;
uniform float uSeed;
uniform float uOpen;    // 0 the camera is home and there is no light but the page's
uniform vec3 uEye;
uniform float uFast;    // 0 .. 1, and the lamps burn brighter for it: a blur is
                        // an average, and an average of light and dark is dim
uniform float uRush;    // 0 .. 1: sheets going by faster than about one a second.
                        // From there on nothing on them may flash, see main()
uniform float uGoing;   // 0 flat .. 1 in the air
uniform vec2 uUpDir;    // the sheet above: its roll
uniform float uUpAt;
uniform float uUpR;
uniform float uUpOn;
uniform float uR;
uniform float uFade;
${ROOM}

vec3 page(vec2 p) {
  /* Page space: from the middle across, from the top down. */
  float x = p.x / (uPic.x * uPic.y) + 0.5;
  float y = (uSize.y * 0.5 - p.y) / uPic.y;
  vec3 c = uPaper;
  if (uWhole > 0.5) {
    vec2 uv = 0.5 + vec2(p.x, -p.y) / uSize * uPic.xy;
    c = texture(uPage, uv).rgb;
    return mix(uPaper, c, uHas[0]);
  }
  float row = y * uPic.z;
  vec2 dx = dFdx(vec2(x, row));
  vec2 dy = dFdy(vec2(x, row));
  float rows = float(textureSize(uLines, 0).y);
  ivec2 at = ivec2(uPageAt, clamp(int(floor(row)), 0, textureSize(uWhere, 0).y - 1));
  uvec4 w = texelFetch(uWhere, at, 0);
  if (w.z > 0u && abs(x - 0.5) < 0.5) {
    float v = (float(w.y) + row - float(w.x)) / rows;
    int file = int(w.z) - 1;
    vec3 ink = textureGrad(uLines, vec3(x, v, float(file)), vec2(dx.x, dx.y / rows), vec2(dy.x, dy.y / rows)).rgb;
    c = mix(uPaperN, ink, uHas[file]);
  } else c = uPaperN;
  if (uNeg > 0.5) {
    /* The newer pages follow the reader's own light and dark, so one picture
       is both: a negative. Greys go to where they sit between paper and ink,
       and what colour is left over is the lime. */
    float l = dot(c, vec3(0.3, 0.6, 0.1));
    float lp = dot(uPaperN, vec3(0.3, 0.6, 0.1));
    float li = dot(uInkN, vec3(0.3, 0.6, 0.1));
    vec3 grey = mix(uPaper, uInk, clamp((l - lp) / (li - lp), 0.0, 1.0));
    float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    vec3 hue = mix(uPaper, vec3(0.33, 0.47, 0.05), clamp((l - lp) / (0.80 - lp), 0.0, 1.0));
    c = mix(grey, hue, smoothstep(0.08, 0.3, sat));
  }
  return c;
}

void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(uEye - vWorld);
  bool back = dot(n, V) < 0.0;
  if (back) n = -n;

  vec3 col = page(vP);
  float lum = dot(uPaper, vec3(0.3, 0.6, 0.1));
  /* A page of black words, a bare one, a page of black words: that blinks too.
     In a blur they are grey. */
  if (lum > 0.5) col = mix(col, uPaper, 0.36 * uRush);

  /* ---- what it has been through ---- */
  vec2 g = vP / 512.0 + vec2(uSeed * 0.37, uSeed * 0.71);
  vec4 fine = texture(uGrain, g * 1.9);
  vec4 wide = texture(uGrain, g * 0.31);
  vec2 edge = uSize * 0.5 - abs(vP);
  float rim = min(edge.x, edge.y);
  float rough = 0.0;
  if (uAge > 0.0) {
    float rub = 1.0 - smoothstep(0.0, 3.0 + 46.0 * uAge * wide.r * wide.r, rim + (fine.r - 0.5) * 16.0);
    float corner = 1.0 - smoothstep(20.0, 40.0 + 150.0 * uAge, edge.x + edge.y + (wide.g - 0.5) * 90.0);
    rub = max(rub, corner * smoothstep(0.35, 0.75, fine.g));
    /* Folded once and opened again, twice for the oldest. */
    float fold = 0.0;
    for (int i = 0; i < 2; i++) {
      float t = uSeed * 12.9 + float(i) * 2.4;
      vec2 across = vec2(cos(t), sin(t));
      float f = dot(vP, across) - (fract(t * 3.7) - 0.5) * uSize.y * 0.8 + (wide.b - 0.5) * 26.0;
      float on = smoothstep(0.35 + 0.3 * float(i), 0.75 + 0.2 * float(i), uAge);
      float line = exp(-abs(f) * 0.55) * smoothstep(0.25, 0.65, fine.b + 0.18);
      fold += line * on;
      n.xy += across * sign(f) * exp(-abs(f) * 0.022) * 0.07 * on * uOpen;
    }
    float dust = smoothstep(0.80, 0.90, fine.a) * smoothstep(0.35, 0.8, wide.a);
    float worn = clamp(rub * 0.9 + fold * 0.75 + dust * 0.35, 0.0, 1.0) * smoothstep(0.0, 0.5, uAge);
    vec3 fibre = mix(vec3(0.50, 0.47, 0.42), vec3(0.62, 0.53, 0.40), step(0.5, lum));
    vec3 aged = lum > 0.5
      ? col * mix(vec3(1.0), vec3(0.955, 0.895, 0.77), uAge * (0.75 + 0.5 * wide.r))
      : col * (1.0 - 0.10 * uAge) + vec3(0.050, 0.042, 0.032) * uAge * (0.5 + wide.g);
    col = mix(aged, fibre, worn * mix(0.55, 0.38, step(0.5, lum)));
    rough = worn + uAge * 0.25 * wide.b;
  }

  /* ---- the other side ---- */
  if (back) {
    vec3 stock = lum > 0.5 ? mix(vec3(0.90, 0.885, 0.85), vec3(0.975, 0.97, 0.955), uRush) : uPaper + vec3(0.055, 0.056, 0.062);
    float ink = lum > 0.5 ? 0.20 : 0.13;
    col = mix(stock, col, ink) + (fine.r - 0.5) * 0.018;
  }

  /* ---- light ---- */
  n = normalize(n);
  float k = uOpen;
  vec3 L = normalize(vec3(-0.30, 0.52, 0.80));
  float lit = 0.40 + 0.60 * max(dot(n, L), 0.0) / L.z;
  lit = mix(1.0, min(lit, 1.16), max(k, uGoing));
  /* FLASHES. Forty sheets go by, up to thirty a second, and a sheet that is
     lit on one side and grey on the other is a strobe. So as they speed up,
     white paper stops shading and only keeps its colours and its edges, and
     what shines on black paper is held under a tenth of white. Blue may go
     furthest, because the eye hardly counts it. */
  bool white = lum > 0.5;
  if (white) lit = mix(lit, 0.99 + 0.01 * min(lit, 1.0), uRush);
  vec3 r = reflect(-V, n);
  float grazing = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 4.0);
  float shine = mix(0.17, 0.95, grazing) * (1.0 - 0.75 * clamp(rough, 0.0, 1.0));
  shine *= lum > 0.5 ? 0.6 : 1.0 + 1.1 * uFast;
  vec3 lamp = lamps(r) * shine * max(k * 0.55, uGoing);
  vec3 spec = lamp;
  vec3 pearl = vec3(0.0);
  if (white) {
    /* White cannot get whiter: it takes the lamp's colour by losing the rest. */
    float top = max(lamp.r, max(lamp.g, lamp.b));
    pearl = (top - lamp) * vec3(1.5, 0.8, 1.9);
    float dim = dot(pearl, vec3(0.21, 0.71, 0.08));
    pearl *= min(1.0, mix(0.2, 0.05, uRush) / max(dim, 1e-3));
    spec *= 0.3 * (1.0 - uRush);
  } else {
    vec3 most = mix(vec3(1.4), vec3(0.52, 0.37, 1.0), uRush);
    spec = most * (1.0 - exp(-spec / most));
  }

  /* ---- shade: from the sheet above, and from its own roll ---- */
  float dark = 1.0;
  if (uUpOn > 0.0) {
    float e = uUpAt - dot(vP, uUpDir);
    float near_ = e - uUpR * 0.55;
    /* At speed a white sheet's shadow is a line and not a field. */
    float reach = white ? mix(1.0, 0.16, uRush) : 1.0;
    float weight = white ? 0.36 : 1.0;
    dark *= 1.0 - uUpOn * weight * (0.74 * exp(-max(near_, 0.0) / (uUpR * 0.42 * reach)) + 0.12 * (white ? 1.0 - uRush : 1.0) * exp(-max(near_, 0.0) / (uUpR * 1.6)));
  }
  if (vS < 0.0) dark *= 1.0 - uGoing * (white ? mix(0.22, 0.05, uRush) : 0.62) * exp(vS / (uR * 0.55));
  spec *= mix(dark, 1.0, 0.15);

  /* The cut edge catches the light. */
  float cut = (1.0 - smoothstep(0.0, 1.6, rim)) * max(k, uGoing);
  col = (col - pearl * col) * lit * dark + spec + cut * (white ? -0.16 : 0.16) * dark;
  oCol = vec4(col, uFade);
}`;

const BLOCK_VS = `${HEAD}
in vec2 aAt;
uniform mat4 uView;
uniform vec4 uA;   // one top corner, xy, and the other
uniform float uDeep;
uniform vec2 uSlew;
out vec2 vAt;
out vec3 vWorld;
void main() {
  vec2 p = mix(uA.xy, uA.zw, aAt.x);
  vWorld = vec3(p + uSlew * uDeep * aAt.y, -aAt.y * uDeep);
  vAt = vec2(aAt.x * length(uA.zw - uA.xy), aAt.y);
  gl_Position = uView * vec4(vWorld, 1.0);
}`;

const BLOCK_FS = `${HEAD}
in vec2 vAt;
in vec3 vWorld;
out vec4 oCol;
uniform sampler2D uBands;  // one texel a commit, newest first
uniform sampler2D uGrain;
uniform float uFrom;       // commits already turned
uniform float uCount;
uniform float uFace;
uniform float uLong;
void main() {
  float at = uFrom + vAt.y * (uCount - uFrom);
  float i = floor(at);
  float f = fract(at);
  float w = max(fwidth(at), 1e-4);
  float n = clamp(i, 0.0, uCount - 1.0);
  vec3 c = texelFetch(uBands, ivec2(int(n), 0), 0).rgb;
  vec4 g = texture(uGrain, vec2(vAt.x / 900.0, i * 0.137));
  /* Black paper is only black on its faces. Cut it and the core shows, no two
     reams the same, and the light runs along the whole side of the block. */
  float ream = fract(sin(n * 12.9898) * 43758.5);
  vec3 core = mix(vec3(0.30, 0.29, 0.28), vec3(0.52, 0.49, 0.44), ream * ream);
  float pale = step(0.5, dot(c, vec3(0.3, 0.6, 0.1)));
  c = mix(core, vec3(0.99, 0.98, 0.96) - 0.05 * ream, pale) + (g.r - 0.5) * mix(0.16, 0.05, pale);
  float gap = smoothstep(0.0, max(0.35, w), min(f, 1.0 - f) * 2.0);
  c *= mix(mix(0.22, 0.80, pale), 1.0, mix(gap, 0.62, clamp(w - 0.5, 0.0, 1.0)));
  float x = vAt.x / max(uLong, 1.0);
  for (int k = 0; k < 3; k++) {
    float at_ = 0.26 + 0.30 * vAt.y + (float(k) - 1.0) * 0.035;
    float lamp = exp(-pow((x - at_) / 0.13, 2.0));
    c[k] *= mix(0.62 + 1.5 * lamp, 0.94 + 0.08 * lamp, pale);
  }
  c *= mix(uFace, 1.0 - (1.0 - uFace) * 0.3, pale) * (1.0 - mix(0.45, 0.10, pale) * vAt.y);
  oCol = vec4(c, 1.0);
}`;

const DESK_VS = `${HEAD}
in vec2 aAt;
uniform mat4 uView;
uniform float uDeep;
uniform vec2 uSize;
out vec2 vP;
void main() {
  vP = (aAt - 0.5) * uSize * 9.0;
  gl_Position = uView * vec4(vP, -uDeep, 1.0);
}`;

const DESK_FS = `${HEAD}
in vec2 vP;
out vec4 oCol;
uniform vec2 uSize;
uniform vec3 uDesk;
uniform float uDeep;
uniform vec2 uSlew;
uniform sampler2D uGrain;
float box(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}
void main() {
  vec2 p = vP - uSlew * uDeep;
  float d = box(p - vec2(0.18, -0.30) * uDeep, uSize * 0.5);
  float touch = box(p, uSize * 0.5);
  float sh = 0.62 * exp(-max(d, 0.0) / (18.0 + uDeep * 0.7)) + 0.30 * exp(-max(touch, 0.0) / 14.0);
  float pool = exp(-dot(vP, vP) / (uSize.x * uSize.x * 0.9));
  float day = smoothstep(0.3, 0.8, uDesk.g);
  vec3 c = uDesk * mix(0.60 + 0.75 * pool, 1.0 + 0.06 * pool, day);
  /* What the lamps leave on the table, off to the upper left. */
  vec2 q = (vP + vec2(0.62, -0.42) * uSize) / uSize.x;
  float far = length(q * vec2(1.0, 1.5));
  for (int i = 0; i < 3; i++) c[i] += uDesk[i] * mix(0.9, 0.06, day) * exp(-pow(far / (0.42 + float(i) * 0.05), 2.0));
  c += (texture(uGrain, vP / 700.0).r - 0.5) * 0.016;
  /* In daylight the shadow is thin and warm. */
  vec3 fall = mix(vec3(sh), sh * vec3(0.24, 0.27, 0.34), day);
  oCol = vec4(c * (1.0 - clamp(fall, 0.0, 0.9)), 1.0);
}`;

const LENS_VS = `${HEAD}
in vec2 aAt;
out vec2 vUv;
void main() {
  vUv = aAt;
  gl_Position = vec4(aAt * 2.0 - 1.0, 0.0, 1.0);
}`;

const LENS_FS = `${HEAD}
in vec2 vUv;
out vec4 oCol;
uniform sampler2D uNow;
uniform sampler2D uWas;
uniform vec2 uPart;    // how much of each of them is picture: see Frame
uniform vec2 uWasPart;
uniform vec2 uSmear;   // uv, the way things are going
uniform float uKeep;
uniform float uSeed;
float hash(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)) + uSeed));
}
vec3 look(sampler2D pic, vec2 uv, vec2 part) {
  vec2 px = 0.5 / vec2(textureSize(pic, 0));
  return texture(pic, clamp(uv * part, px, part - px)).rgb;
}
void main() {
  vec3 c;
  if (dot(uSmear, uSmear) < 1e-7) c = look(uNow, vUv, uPart);
  else {
    float j = hash(gl_FragCoord.xy) - 0.5;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 12; i++) sum += look(uNow, vUv + uSmear * ((float(i) + j) / 11.0 - 0.5), uPart);
    c = sum / 12.0;
  }
  if (uKeep > 0.0) c = mix(c, look(uWas, vUv, uWasPart), uKeep);
  oCol = vec4(c, 1.0);
}`;

const COPY_FS = `${HEAD}
in vec2 vUv;
out vec4 oCol;
uniform sampler2D uNow;
uniform vec2 uPart;
void main() {
  vec2 px = 0.5 / vec2(textureSize(uNow, 0));
  oCol = vec4(texture(uNow, clamp(vUv * uPart, px, uPart - px)).rgb, 1.0);
}`;

export const SOURCES = {
  sheet: [SHEET_VS, SHEET_FS],
  block: [BLOCK_VS, BLOCK_FS],
  desk: [DESK_VS, DESK_FS],
  lens: [LENS_VS, LENS_FS],
  copy: [LENS_VS, COPY_FS],
} as const;
