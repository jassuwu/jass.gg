/**
 * THE SEWING of the quilt that hangs at the back. One pass paints it flat, into
 * textures: every day a patch cut from its own fabric, batting between the
 * seams, a running stitch along the grid, a sash between the bands with the
 * month names stitched into it, a bound edge and a sewn-in label. The stage
 * then only hangs it.
 *
 * Lengths are in patches: one day is 1 x 1.
 */
import type { Calendar } from "./days";

export interface Plan {
  /** Weeks per band, and bands. A year is 53 wide and 7 tall, which is a
   * scarf; it wraps like a line of text until it is a quilt. */
  cols: number;
  bands: number;
  border: number;
  sash: number;
  bind: number;
  /** Size in patches, and css px per patch. */
  u: number;
  v: number;
  unit: number;
  /** x, y, w, h of the label, in patches. */
  label: [number, number, number, number];
}

/** How far the label sits in from the piece it is sewn to, in patches. */
const TURN = 0.22;

export function plan(weeks: number, vw: number, vh: number): Plan {
  const border = 1;
  const sash = 0.86;
  let best: Plan | undefined;
  for (const bands of [2, 3, 4, 5]) {
    /* The end of the last band is for the label: five columns or more, or a
       phone cannot read it. */
    const cols = Math.ceil((weeks + 5) / bands);
    const room = cols * bands - weeks;
    const u = cols + border * 2;
    const v = bands * 7 + (bands - 1) * sash + border * 2;
    /* A phone has no room for margins, and the patches are the point. */
    const [mw, mh] = vw < 700 ? [0.88, 0.82] : [0.8, 0.75];
    const unit = Math.min((vw * mw) / u, (vh * mh) / v, 48);
    if (best && unit <= best.unit) continue;
    best = {
      cols,
      bands,
      border,
      sash,
      bind: 0.34,
      u,
      v,
      unit,
      label: [
        border + cols - room + TURN,
        border + (bands - 1) * (7 + sash) + TURN,
        room - TURN * 2,
        7 - TURN * 2,
      ],
    };
  }
  return best!;
}

/** The product's own warm thread, from its stylesheet: `--color-stitch`,
 * "the one non-green note that makes it a quilt". */
const THREAD = "#e8a87c";
/** Sash and border: a bottle green one step off the card's black. */
const GROUND = "#16241b";

const lin = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((c) =>
    Math.pow(c / 255, 2.2),
  ) as [number, number, number];
};

const QUAD = `#version 300 es
layout(location=0) in vec2 a; out vec2 vUv;
void main(){ vUv = a; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;

const FABRIC = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
layout(location=0) out vec4 oCol;
layout(location=1) out vec4 oHgt;
uniform vec2 uSize;
uniform vec4 uGrid;   /* cols, bands, border, sash */
uniform float uBind, uThreads, uPx;
uniform vec4 uLabel;
uniform vec3 uRamp[5];
uniform vec3 uThread, uGround;
uniform sampler2D uCells, uText;

float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ float n = h1(p); return vec2(n, h1(p + n + 7.1)); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vn(p)*.5 + vn(p*2.03+3.1)*.3 + vn(p*4.1+9.7)*.2; }

/* Over, under. Returns the thread's height; w says whether warp is on top. */
float weave(vec2 q, out float warp){
  vec2 c = floor(q), f = fract(q) - .5;
  warp = mod(c.x + c.y, 2.);
  float a = warp > .5 ? f.x : f.y, b = warp > .5 ? f.y : f.x;
  return sqrt(max(0., 1. - 3.4*a*a)) * (1. - 1.5*b*b);
}
float twill(vec2 q, out float warp){
  vec2 c = floor(q), f = fract(q) - .5;
  warp = step(mod(c.x + c.y, 4.), 1.5);
  float a = warp > .5 ? f.x : f.y;
  return sqrt(max(0., 1. - 3.2*a*a)) * (.8 + .2*warp);
}

struct Cloth { vec3 c; float h; float sheen; };

/* One fabric, cut to a patch. p in patches, turned; g its ground, d a deeper
   and l a lighter yarn. The kinds are what a scrap bag actually holds. */
Cloth cut(int kind, vec2 p, vec2 seed, vec3 g, vec3 d, vec3 l){
  float w, h; vec2 q = p * uThreads;
  float aa = uPx;
  Cloth o; o.sheen = .35;
  float slub = vn(vec2(q.x*.12 + seed.x*40., q.y*1.0)) * .5 + vn(vec2(q.x*1.0, q.y*.12 + seed.y*40.)) * .5;
  if (kind == 1) {            /* gingham */
    h = weave(q, w);
    vec2 s = smoothstep(-aa*5., aa*5., abs(fract(p*2.5 + .25) - .5) - .25);
    float k = (s.x + s.y) * .5;
    o.c = mix(l, d, k) * (w > .5 ? 1.05 : .95);
  } else if (kind == 2) {     /* ticking */
    h = weave(q, w);
    float t = fract(p.x*4.);
    float s = 1. - smoothstep(.1, .1 + aa*8., abs(t-.5)) + .8*(1. - smoothstep(.025, .025 + aa*8., abs(abs(t-.5)-.2)));
    o.c = mix(g, l, clamp(s, 0., 1.));
  } else if (kind == 3) {     /* pin dots, staggered */
    h = weave(q, w);
    vec2 c = p*3.5; c.x += .5*mod(floor(c.y), 2.);
    float r = length(fract(c) - .5);
    float s = 1. - smoothstep(.19, .19 + aa*7., r);
    o.c = mix(g, l, s); h += s*.35;
  } else if (kind == 4) {     /* corduroy */
    float t = abs(fract(p.x*7.) - .5) * 2.;
    float r = sqrt(max(0., 1. - t*t));
    h = r*3.2 + .4*vn(q*vec2(1.6,.8));
    o.c = mix(d*.55, g*1.12, r); o.sheen = .8;
  } else if (kind == 5) {     /* twill, denim's cousin */
    h = twill(q, w);
    o.c = mix(mix(g, l, .38), g, w);
  } else if (kind == 6) {     /* calico: small flowers, no two alike */
    h = weave(q, w);
    o.c = g;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = p*2.4 + seed*9., ce = floor(c) + vec2(i, j), r = h2(ce + seed*31.);
      vec2 v = c - ce - .5 - (r - .5)*.55;
      float a = atan(v.y, v.x) + r.x*6.28, R = length(v), k = aa*3.;
      float petal = .25*(.62 + .38*abs(cos(a*2.5)));
      float s = 1. - smoothstep(petal - k, petal + k, R);
      o.c = mix(o.c, mix(l, d, step(.78, r.y)), s);
      o.c = mix(o.c, r.x > .5 ? d*.7 : uThread, 1. - smoothstep(.055 - k, .055 + k, R));
      vec2 lv = v - .34*vec2(cos(r.x*20.), sin(r.x*20.));
      o.c = mix(o.c, mix(g, d, .8), 1. - smoothstep(.06 - k, .06 + k, length(lv*vec2(1., 1.8))));
    }
  } else if (kind == 7) {     /* flannel plaid */
    h = twill(q, w) + .5*vn(q*1.7);
    vec2 t = fract(p*1.5 + .25);
    vec2 s = 1. - smoothstep(.17, .17 + aa*4., abs(t - .5));
    vec2 n = 1. - smoothstep(.018, .018 + aa*4., abs(abs(t - .5) - .32));
    o.c = mix(g, d, (s.x + s.y)*(w > .5 ? .5 : .38));
    o.c = mix(o.c, l, max(n.x, n.y)*(w > .5 ? .75 : .5));
    o.sheen = .6;
  } else if (kind == 8) {     /* sateen */
    h = .8 + .2*weave(q*vec2(1.,.5), w);
    o.c = g*1.04; o.sheen = 1.;
  } else {                    /* plain cotton */
    h = weave(q, w);
    o.c = g * (w > .5 ? 1.05 : .95);
  }
  o.c *= .86 + .28*slub;
  o.c *= mix(.72, 1.08, clamp(h, 0., 1.));
  o.h = h;
  return o;
}

/* A running stitch: capsules of twisted thread along s, at distance d. */
vec2 stitch(float s, float d, float len, float gap, float r){
  float P = len + gap, a = (fract(s/P) - .5)*P;
  float x = max(abs(a) - len*.5 + r, 0.);
  float D = length(vec2(x, d)) / r;
  float m = 1. - smoothstep(1. - uPx/r, 1. + uPx/r, D);
  float twist = .72 + .28*sin((a + d*1.4)/r*2.6);
  return vec2(m, sqrt(max(0., 1. - D*D)) * twist);
}
float puff(float d){ float k = 1. - min(d/.5, 1.); return 1. - pow(k, 2.3); }

void main(){
  vec2 P = vUv * uSize, U = uSize;
  float B = uGrid.z, S = uGrid.w;
  float e = min(min(P.x, P.y), min(U.x - P.x, U.y - P.y));
  float cx = P.x - B, yy = P.y - B, bh = 7. + S;
  float band = clamp(floor(yy/bh), 0., uGrid.y - 1.), ry = yy - band*bh;
  bool days = cx >= 0. && cx < uGrid.x && ry >= 0. && ry < 7.;
  vec4 D;            /* distance to the four sides of this piece: l r t b */
  vec2 id = vec2(floor(cx), band*7. + floor(ry));
  int level = 9; vec2 seed = vec2(.3, .7);
  bool pieced = false;
  float tw = uLabel.z + ${(TURN * 2).toFixed(2)};
  bool tail = days && band > uGrid.y - 1.5 && cx > uGrid.x - tw;
  if (tail) {
    /* The end of the last band is one plain piece, and carries the label. */
    D = vec4(cx - uGrid.x + tw, uGrid.x - cx, ry, 7. - ry);
    id = vec2(-7., 1.);
  } else if (days) {
    vec2 f = vec2(fract(cx), fract(ry));
    D = vec4(f.x, 1. - f.x, f.y, 1. - f.y);
    vec4 c = texelFetch(uCells, ivec2(id), 0);
    level = int(c.r*255. + .5); seed = c.gb;
    pieced = true;
  } else if (cx < 0. || cx >= uGrid.x) {
    float x = cx < 0. ? P.x - uBind : U.x - uBind - P.x;
    D = vec4(x, B - uBind - x, P.y - uBind, U.y - uBind - P.y);
    id = vec2(-3., cx < 0. ? 1. : 2.);
  } else {
    float t = ry < 0. ? P.y - uBind : ry - 7.;
    float H = ry < 0. ? B - uBind : (band > uGrid.y - 1.5 ? B - uBind : S);
    D = vec4(cx, uGrid.x - cx, t, H - t);
    id = vec2(-5., band + step(0., ry));
  }
  vec2 lab = P - uLabel.xy;
  bool inLab = lab.x > 0. && lab.y > 0. && lab.x < uLabel.z && lab.y < uLabel.w;

  float dm = min(min(D.x, D.y), min(D.z, D.w));
  float pil = puff(D.x)*puff(D.y)*puff(D.z)*puff(D.w);
  pil = pow(max(pil, 0.), .8);

  vec3 col; float sheen; float hgt; float ao;
  vec2 turn = seed.x > .5 ? P.yx : P;
  Cloth o;
  if (level < 5) {
    vec3 g = uRamp[level], d, l;
    float t = seed.y;
    if (level == 0) {
      g = mix(vec3(.026,.030,.032), vec3(.056,.054,.050), t);
      float hue = fract(seed.x*3.7 + t);
      g *= hue < .34 ? vec3(.72,.98,1.42) : hue < .6 ? vec3(1.18,1.,.80) : hue < .85 ? vec3(.80,1.14,.92) : vec3(1.12,.92,1.10);
      d = g*.45; l = mix(g*2.6, uRamp[1], .35);
    } else {
      g *= mix(vec3(.80,1.,1.22), vec3(1.12,1.,.74), t);
      g *= .9 + .22*fract(t*7.3);
      d = mix(g*.42, uRamp[max(level-2,0)], .2);
      l = mix(g*1.35, vec3(.95,.93,.78), level == 4 ? .55 : .34);
    }
    int k = int(fract(seed.x*13.7 + seed.y*5.1)*8.);
    int kind = level == 0 ? ivec4(5,0,4,5)[k/2] : level == 1 ? ivec4(4,1,6,7)[k/2]
      : level == 2 ? ivec4(6,3,1,5)[k/2] : level == 3 ? ivec4(3,2,6,0)[k/2] : ivec4(8,3,1,6)[k/2];
    if (level == 0 && k == 6) kind = 3;
    if (level == 0 && k == 3) kind = 7;
    if (level == 2 && k == 7) kind = 4;
    o = cut(kind, turn, seed, g, d, l);
  } else {
    o = cut(0, P, vec2(.4,.6), uGround*1.15, uGround*.5, uGround*2.);
  }
  col = o.c; sheen = o.sheen;

  /* Batting, and what a wash does to it: cloth gathers between stitches. */
  float n = fbm(P*2.2 + id*3.7);
  hgt = .23*pil*(.82 + .36*n) + .004*o.h;
  vec4 w = exp(-D*D*46.);
  float run = 6.5;
  hgt += .022*( w.x*(vn(vec2(P.y*run, id.x*7.)) - .5) + w.y*(vn(vec2(P.y*run, id.x*7. + 7.)) - .5)
              + w.z*(vn(vec2(P.x*run, id.y*7. + 3.)) - .5) + w.w*(vn(vec2(P.x*run, id.y*7. + 10.)) - .5) );
  float crease = abs(vn(P*1.7 + 11.) - .5) + .6*abs(vn(P*3.9 - 4.) - .5);
  hgt += .016*smoothstep(0., .22, crease)*pil;
  ao = mix(.34, 1., smoothstep(0., .13, dm)) * mix(.9, 1., pil);

  /* The running stitch, just inside every seam. */
  vec2 st = vec2(0.);
  float off = .1, sl = .13, sg = .07, sr = .026;
  if (pieced) {
    vec2 a = stitch(P.y, D.x - off, sl, sg, sr), b = stitch(P.y + .1, D.y - off, sl, sg, sr);
    vec2 c = stitch(P.x, D.z - off, sl, sg, sr), f = stitch(P.x + .1, D.w - off, sl, sg, sr);
    float in_ = step(off - .03, dm);
    st = max(max(a, b), max(c, f)) * in_;
    float q = min(min(abs(D.x-off), abs(D.y-off)), min(abs(D.z-off), abs(D.w-off)));
    hgt -= .012*exp(-q*q*900.) * in_;
  }
  if (st.x > .01) {
    vec3 tc = level > 4 ? uThread*.8 : uThread;
    col = mix(col, tc*(.55 + .6*st.y), st.x);
    hgt += .02*st.y*st.x; ao = mix(ao, 1., st.x);
    sheen = mix(sheen, .7, st.x);
  }

  /* The label: linen, turned under, whipped down on all four sides. */
  if (inLab) {
    vec4 L = vec4(lab.x, uLabel.z - lab.x, lab.y, uLabel.w - lab.y);
    float lm = min(min(L.x, L.y), min(L.z, L.w));
    float wv, h = weave(P*uThreads*.8, wv);
    vec3 linen = vec3(.80,.73,.58)*(.8 + .3*vn(vec2(P.x*3., P.y*uThreads)))*(.86+.2*h);
    col = linen; sheen = .3;
    hgt = .085 + .05*smoothstep(0., .09, lm) - .02*exp(-pow((lm-.13)*22., 2.)) + .005*h + .01*n;
    ao = mix(.5, 1., smoothstep(0., .07, lm));
    float s = (L.x < L.y ? L.x : L.y) < (L.z < L.w ? L.z : L.w) ? P.y : P.x;
    vec2 k = stitch(s, lm - .13, .1, .06, .022);
    col = mix(col, uRamp[1]*(.5 + .6*k.y), k.x); hgt += .016*k.y*k.x;
  } else {
    vec2 g = max(max(uLabel.xy - P, P - uLabel.xy - uLabel.zw), 0.);
    ao *= mix(.55, 1., smoothstep(0., .12, length(g)));
  }

  /* Everything written on it is embroidered: satin stitch, over the pile. */
  vec4 t = texture(uText, vec2(vUv.x, vUv.y));
  float m = max(t.r, t.g);
  float sat = .5 + .5*sin((P.x*1.2 + P.y*.7)*uThreads*2.6);
  vec3 tc = t.r > t.g ? uThread*1.02 : uRamp[1]*.42;
  col = mix(col, tc*(.6 + .5*sat), smoothstep(.3, .62, m));
  hgt += smoothstep(.12, .85, m)*(.018 + .006*sat);
  sheen = mix(sheen, .9, m);

  /* The binding: a strip folded over the raw edge, round like piping. */
  if (e < uBind) {
    float t = e/uBind, wv;
    bool side = min(P.x, U.x - P.x) < min(P.y, U.y - P.y);
    vec2 q = side ? P : P.yx;
    float h = weave(vec2(q.x + q.y, q.x - q.y)*uThreads*.75, wv);
    vec3 g = uThread*vec3(1.04,.9,.82);
    col = g*(.82 + .22*h)*(.92 + .16*vn(q*vec2(9., 2.)));
    hgt = .13*sqrt(max(0., 1. - pow(abs(t*2. - 1.), 2.4))) + .003*h
        + .012*(vn(vec2(q.y*5., side ? 1. : 2.)) - .5)*t;
    ao = mix(.45, 1., smoothstep(0., .22, 1. - t)); sheen = .5;
  } else {
    vec2 k = stitch(P.x + P.y, e - uBind - .05, .06, .1, .02);
    col = mix(col, uThread*(.6 + .5*k.y), k.x); hgt += .012*k.y*k.x;
    ao *= mix(.5, 1., smoothstep(0., .1, e - uBind));
  }

  hgt = clamp(hgt/.35, 0., .9999);
  float hi = floor(hgt*255.)/255., lo = fract(hgt*255.);
  oCol = vec4(sqrt(clamp(col, 0., 1.)), sheen);
  oHgt = vec4(hi, lo, clamp(ao, 0., 1.), 1.);
}`;

/* Height to normal, once, at full size, so minification has something to
   average. b keeps the height for the pillows, a the crease shade. */
const NORMAL = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uHgt; uniform float uPx;
ivec2 Z;
float H(ivec2 p){ vec4 t = texelFetch(uHgt, clamp(p, ivec2(0), Z - 1), 0); return (t.r + t.g/255.)*.35; }
void main(){
  Z = textureSize(uHgt, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  float dx = (H(p + ivec2(1,0)) - H(p - ivec2(1,0)))*2. + H(p + ivec2(1,1)) - H(p + ivec2(-1,1)) + H(p + ivec2(1,-1)) - H(p + ivec2(-1,-1));
  float dy = (H(p + ivec2(0,1)) - H(p - ivec2(0,1)))*2. + H(p + ivec2(1,1)) - H(p + ivec2(1,-1)) + H(p + ivec2(-1,1)) - H(p + ivec2(-1,-1));
  vec2 s = clamp(vec2(dx, dy)/(8.*uPx), -2.5, 2.5);
  vec3 n = normalize(vec3(-s, 1.));
  vec4 t = texelFetch(uHgt, p, 0);
  o = vec4(n.xy*.5 + .5, H(p)/.35, t.b);
}`;

/** The loom's two passes, for the rig to build along with the rest. */
export const PASSES: Record<string, readonly [string, string]> = {
  sew: [QUAD, FABRIC],
  norm: [QUAD, NORMAL],
};

function uniforms(
  gl: WebGL2RenderingContext,
  p: WebGLProgram,
): (name: string) => WebGLUniformLocation | null {
  const at = new Map<string, WebGLUniformLocation | null>();
  const use = (name: string): WebGLUniformLocation | null => {
    if (name === "") {
      gl.useProgram(p);
      return null;
    }
    if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name));
    return at.get(name)!;
  };
  return use;
}

/** A small stable hash: the same day is always cut from the same bolt. */
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
};

/** Where a week sits on the quilt, in patches. */
const place = (pl: Plan, week: number): [number, number] => [
  pl.border + (week % pl.cols),
  pl.border + Math.floor(week / pl.cols) * (7 + pl.sash),
];

/** Month names and the label, drawn flat; the shader does the embroidery. */
function lettering(c: HTMLCanvasElement, pl: Plan, cal: Calendar): void {
  const g = c.getContext("2d")!;
  const k = c.width / pl.u;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  const { machine, hand } = faces();
  g.lineJoin = "round";
  /* The machine face at one weight, thickened by its own thread. */
  const text = (s: string, x: number, y: number, size: number): void => {
    g.lineWidth = size * 0.05;
    g.fillText(s, x, y);
    g.strokeText(s, x, y);
  };
  g.fillStyle = g.strokeStyle = "#f00";
  g.font = `${0.54 * k}px ${machine}`;
  g.textBaseline = "middle";
  for (const m of cal.months) {
    const [x, y] = place(pl, m.week);
    if (m.week % pl.cols > pl.cols - 1.4) continue;
    /* The first band's names sit on the border, which the binding eats. */
    const mid = y - (y > pl.border + 0.1 ? pl.sash : pl.border - pl.bind) / 2;
    text(m.text, (x + 0.08) * k, mid * k, 0.54 * k);
  }

  const [lx, ly, lw, lh] = pl.label;
  g.fillStyle = g.strokeStyle = "#0f0";
  g.textBaseline = "alphabetic";
  const x = lx + 0.3;
  const room = (lw - 0.6) * k;
  const fit = (lines: string[], face: string, most: number): number => {
    g.font = `100px ${face}`;
    const wide = Math.max(1, ...lines.map((l) => g.measureText(l).width));
    return Math.min(most * k, (room / wide) * 100);
  };
  const lines = cal.facts.flatMap((f) =>
    /* "3,388 contributions" is wider than a label; "17-day streak" is not. */
    f.length > 14 ? wrap(f, 14) : [f],
  );
  /* As large as the label allows, up to what is comfortable to read. */
  const small = fit(
    ["contributions.", ...lines],
    machine,
    Math.min(0.54, 13 / pl.unit),
  );
  const print = (lines.length * small * 1.5) / k;
  const names = cal.names.map((n, i) => (i ? `+ ${n}` : n));
  const size = fit(
    names,
    hand,
    Math.min(1, 25 / pl.unit, (lh - 1 - print) / (names.length * 1.12 || 1)),
  );
  g.font = `${size}px ${hand}`;
  let y = ly + 0.42;
  for (const n of names) {
    y += (size * 1.12) / k;
    g.fillText(n, x * k, y * k);
  }
  g.font = `${small}px ${machine}`;
  let at = ly + lh - 0.42 - ((lines.length - 1) * small * 1.5) / k;
  for (const l of lines) {
    text(l, x * k, at * k, small);
    at += (small * 1.5) / k;
  }
}

const wrap = (s: string, most: number): string[] => {
  const out: string[] = [];
  for (const w of s.split(" ")) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + w.length < most)
      out[out.length - 1] = `${last} ${w}`;
    else out.push(w);
  }
  return out;
};

const faces = (): { machine: string; hand: string } => {
  const css = getComputedStyle(document.documentElement);
  return {
    machine: css.getPropertyValue("--font-ioskeley") || "monospace",
    hand: css.getPropertyValue("--font-excalifont") || "cursive",
  };
};

/** The two faces the quilt is lettered in, both already on the page. */
export async function letters(): Promise<void> {
  const { machine, hand } = faces();
  await Promise.all([
    document.fonts.load(`16px ${machine}`),
    document.fonts.load(`16px ${hand}`),
  ]).catch(() => {});
}

export class Loom {
  private readonly sew;
  private readonly norm;
  private readonly text: HTMLCanvasElement;
  private readonly textTex: WebGLTexture;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    progs: Record<string, WebGLProgram>,
    private readonly quad: () => void,
  ) {
    this.sew = uniforms(gl, progs.sew!);
    this.norm = uniforms(gl, progs.norm!);
    this.text = document.createElement("canvas");
    this.textTex = gl.createTexture();
  }

  /** Its colour, and which way it faces. */
  weave(
    pl: Plan,
    cal: Calendar,
    density: number,
  ): [WebGLTexture, WebGLTexture] {
    const { gl } = this;
    const max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, 4096);
    const per = Math.min(density * pl.unit, max / Math.max(pl.u, pl.v));
    const w = Math.round(pl.u * per);
    const h = Math.round(pl.v * per);

    this.text.width = w;
    this.text.height = h;
    lettering(this.text, pl, cal);
    gl.bindTexture(gl.TEXTURE_2D, this.textTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.text,
    );
    linear(gl, false);

    const rows = pl.bands * 7;
    const cells = new Uint8Array(pl.cols * rows * 4).fill(9);
    for (const d of cal.days) {
      const at =
        ((Math.floor(d.week / pl.cols) * 7 + d.dow) * pl.cols +
          (d.week % pl.cols)) *
        4;
      if (at >= cells.length) continue;
      const s = hash(d.date);
      cells[at] = d.level;
      cells[at + 1] = s & 255;
      cells[at + 2] = (s >> 8) & 255;
    }
    const cellTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      pl.cols,
      rows,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      cells,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    const fbo = gl.createFramebuffer();
    const make = (mips: boolean): WebGLTexture => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      const lv = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
      gl.texStorage2D(gl.TEXTURE_2D, lv, gl.RGBA8, w, h);
      return t;
    };
    const col = make(true);
    const hgt = make(false);
    const nor = make(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const c0 = gl.COLOR_ATTACHMENT0;
    const c1 = gl.COLOR_ATTACHMENT1;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, c0, gl.TEXTURE_2D, col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, c1, gl.TEXTURE_2D, hgt, 0);
    gl.drawBuffers([c0, c1]);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const s = this.sew;
    s("");
    gl.uniform2f(s("uSize"), pl.u, pl.v);
    gl.uniform4f(s("uGrid"), pl.cols, pl.bands, pl.border, pl.sash);
    gl.uniform1f(s("uBind"), pl.bind);
    gl.uniform1f(s("uPx"), pl.u / w);
    /* A thread is about 2.7 css px whatever the patch is: finer than that
         and a screen cannot hold it. */
    gl.uniform1f(s("uThreads"), Math.round(pl.unit / 2.7));
    gl.uniform4f(s("uLabel"), ...pl.label);
    gl.uniform3fv(s("uRamp"), cal.ramp.flatMap(lin));
    gl.uniform3f(s("uThread"), ...lin(THREAD));
    gl.uniform3f(s("uGround"), ...lin(GROUND));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.textTex);
    gl.uniform1i(s("uCells"), 0);
    gl.uniform1i(s("uText"), 1);
    this.quad();

    gl.framebufferTexture2D(gl.FRAMEBUFFER, c0, gl.TEXTURE_2D, nor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, c1, gl.TEXTURE_2D, null, 0);
    gl.drawBuffers([c0]);
    const n = this.norm;
    n("");
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, hgt);
    gl.uniform1i(n("uHgt"), 0);
    gl.uniform1f(n("uPx"), pl.u / w);
    this.quad();
    gl.deleteTexture(hgt);
    for (const t of [col, nor]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.generateMipmap(gl.TEXTURE_2D);
      linear(gl, true);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(cellTex);
    return [col, nor];
  }
}

function linear(gl: WebGL2RenderingContext, mips: boolean): void {
  const T = gl.TEXTURE_2D;
  gl.texParameteri(
    T,
    gl.TEXTURE_MIN_FILTER,
    mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const af = mips && gl.getExtension("EXT_texture_filter_anisotropic");
  if (af) gl.texParameterf(T, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
}
