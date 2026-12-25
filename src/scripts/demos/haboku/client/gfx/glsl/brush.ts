import { HEAD } from "./common.ts";

/** Vertex layout documented in mesh.ts. */
export const BRUSH_VS =
  HEAD +
  `
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aSd;     // d, w, s, len
layout(location=2) in vec2 aLoad;   // load, s0 + seed
layout(location=3) in vec4 aColor;
layout(location=4) in vec4 aParam;  // fray, boil, kind*2+cap, tail fray
uniform vec3 uMx, uMy;              // world -> clip
uniform float uTime;
uniform vec3 uPaperRgb;
out vec4 vSd;
out vec2 vWorld;
out float vCap, vLoad;
flat out vec3 vAbs;
flat out vec4 vPar;                 // head fray, seed, frame, alpha
flat out vec2 vEnd;                 // tail fray, s0
flat out int vKind;

float hh(float n){ return fract(sin(n) * 43758.5453); }

void main(){
  vec2 p = aPos;
  int kc = int(aParam.z * 255. + .5);
  vKind = kc >> 1;
  vCap = float(kc & 1);
  float s0 = floor(aLoad.y), sd = fract(aLoad.y), seed = sd * 97.;
  float boil = aParam.y;
  float frame = boil > .001 ? mod(floor(uTime * 10. + sd * 7.), 64.) : 0.;
  vSd = aSd;
  if (boil > .001 && vKind < 2) {
    // the whole cross-section moves together, so the ribbon keeps its width
    float k = seed + frame * 3.17;
    float s = vKind == 0 ? aSd.z : 0.;
    float amp = boil * min(.5 + aSd.y * .07, 3.2);
    p += amp * vec2(sin(s * .045 + hh(k) * 6.28) + .6 * sin(s * .11 + hh(k + 1.) * 6.28),
                    sin(s * .05 + hh(k + 2.) * 6.28) + .6 * sin(s * .13 + hh(k + 3.) * 6.28));
  }
  vLoad = aLoad.x;
  vPar = vec4(aParam.x, seed, frame * min(1., boil * 2.), aColor.a);
  vEnd = vec2(aParam.w, s0);
  // density 1 lands exactly on the pigment's colour on our paper
  vAbs = max(-log(max(aColor.rgb, .012) / uPaperRgb), vec3(-.06));
  vWorld = p;
  vec3 h = vec3(p, 1.);
  gl_Position = vec4(dot(uMx, h), dot(uMy, h), 0., 1.);
}`;

export const BRUSH_FS =
  HEAD +
  `
in vec4 vSd;
in vec2 vWorld;
in float vCap, vLoad;
flat in vec3 vAbs;
flat in vec4 vPar;
flat in vec2 vEnd;
flat in int vKind;
uniform sampler2D uNoise, uPaper;
uniform vec4 uSheet;     // x, y, 1/w, 1/h
uniform float uPx;       // world units per pixel
uniform float uOpaque;   // 1: write coverage to alpha
uniform float uScale;    // absorbance scale of the target
uniform float uTimeS;
out vec4 o;

const float GROW = 1.35, PAD = 1.5;

void emit(float cov, float dens){
  cov = clamp(cov, 0., 1.) * vPar.w;
  if (cov < .004) discard;
  // coverage blends light, not density; otherwise thin edges look bold and jagged
  vec3 a = uOpaque > .5 ? vAbs * dens : -log(mix(vec3(1.), exp(-vAbs * dens), min(cov, .9995)));
  o = uOpaque > .5 ? vec4(a * cov, cov) : vec4(a, 0.);
  o.rgb *= uScale;
#ifdef SCRATCH
  o.a = cov;
#endif
}

/** How much grain a brush with load q leaves out. q < 0: bristles are off the paper. */
float bite(float q){ return q > 0. ? .66 - .60 * pow(min(q, 1.1), 1.35) : .66 - .7 * q; }

void ribbon(){
  float w = max(vSd.y, .05), s = vSd.z, head = s - vEnd.y, tail = vSd.w - s;
  float v = vSd.x / w, seed = vPar.y, sd = fract(seed * 7.31), fr = vPar.z;
  float c = vCap * (w * GROW + PAD) / w;
  vec2 so = vec2(seed * 3.7, seed * 1.3) + fr * vec2(.37, .61);

  // the first touch is a pressed tuft, not a semicircle: blunt, and slanted one way or the other
  float rr;
  if (head < 0. || tail < 0.) {
    float k = head < 0. ? (sd - .5) * .9 : (sd - .5) * -.7;
    float e = 1. + k * v - (head < 0. ? .12 : .0);
    vec2 q = abs(vec2(v, c / max(e, .3)));
    q *= sqrt(q);
    rr = pow(q.x * sqrt(q.x) * 1. + q.y * sqrt(q.y), .4444);
  } else {
    vec2 q = abs(vec2(v, c));
    rr = c > 0. ? pow(pow(q.x, 2.4) + pow(q.y, 2.4), .4167) : q.x;
  }

  // one lookup each: outline noise, bristles, slow drift, paper
  vec4 en4 = texture(uNoise, vec2(s / 760., (v < 0. ? .21 : .63) + seed * .17 + s * .00031) + so * .02);
  float en = en4.g - .5, ef = en4.b - .5;
  if ((1. - rr) * w + abs(en) * (w * .30 + .8) + w * .05 + 1.2 < -uPx) discard;
  // the slow drift keeps very long strokes from repeating themselves
  float bv = v * (.034 + w * .0085) + seed * .71 + s * .00013;
  vec4 br4 = texture(uNoise, vec2(s / 760. + so.x * .13, bv));
  float br = br4.r, clump = br4.g;
  float lo = texture(uNoise, vec2(s / 300. + so.x * .02, seed * .37 + v * (.04 + w * .0012))).g;
  float tooth = texture(uPaper, (vWorld - uSheet.xy) * uSheet.zw).g;

  // ink left in the brush here; one side of the tuft always runs dry first
  float q = vLoad, dry0 = 1. - min(vLoad, 1.);
  q -= dry0 * (.5 + .5 * v * sign(sd - .5)) * .22;
  q += .18 * exp(-max(head, 0.) / (w * 1.3 + 1.)) * smoothstep(.25, .6, vLoad) * (1. - vPar.x);
  q += (lo - .5) * .34 * (.15 + dry0) + (clump - .5) * .5 * dry0;
  float fl = w * (1.4 + 4.2 * vEnd.x), ft = clamp(1. - tail / fl, 0., 1.3);
  q -= ft * ft * .95 * vEnd.x;
  float fh = w * (1. + 3. * vPar.x), hf = clamp(1. - head / fh, 0., 1.3);
  q -= hf * hf * .95 * vPar.x;
  float dry = clamp(1. - q, 0., 1.);

  // outline
  float edge = (1. - rr) * w + en * (w * (.17 + .13 * dry) + .8) + ef * (w * .05 * dry + .5) + (tooth - .5) * (.5 + 1.2 * dry);
  float aa = max(uPx * .75, .02);
  float cov = smoothstep(-aa, aa, edge);

  // dry brush: bristles lose contact, the tooth of the paper catches what is left
  float grain = br * .74 + tooth * .40 - .07 + (clump - .5) * .12 * dry;
  float th = bite(q), soft = .07 + min(uPx, 2.) * .035;
  cov *= smoothstep(th - soft, th + soft, grain);

  // split tail: every lock of bristles lifts off at its own length
  if (vEnd.x > .01 && tail < fl) {
    float lock = textureLod(uNoise, vec2(seed * .43, bv * .8), 1.).r;
    float lift = (lock * .7 + br * .3 - .2) * fl * 1.05 * vEnd.x;
    cov *= smoothstep(-aa, w * .16 * vEnd.x + aa, tail - lift + w * (.95 - .75 * vEnd.x));
  }
  if (vPar.x > .01 && head < fh) {
    float lock = textureLod(uNoise, vec2(seed * .29, bv * .8), 1.).r;
    float lift = (lock * .6 + br * .4 - .2) * fh * vPar.x;
    cov *= smoothstep(-aa, w * .16 * vPar.x + aa, head - lift + w * (.95 - .75 * vPar.x));
  }

  // pigment gathers at the rim, at the first touch and where the brush stops
#ifdef SCRATCH
  float rim = 0.;
#else
  // not on the round joints inside a stroke: their outline lies within the ink
  float rim = c > 0. && head >= 0. && tail >= 0. ? 0. : exp(-max(edge, 0.) / (w * .07 + .8));
#endif
  float pool = exp(-head * head / (w * w * 1.6 + 2.)) + .7 * exp(-tail * tail / (w * w * 1.2 + 2.)) * (1. - vEnd.x);
  float dens = .80 + .14 * min(vLoad, 1.) + rim * .16 * min(vLoad, 1.) + pool * .12
             + (lo - .5) * .34 + (br - .5) * .16 + (tooth - .5) * .22;
  dens *= mix(.70, 1., smoothstep(-.1, .55, q));
  emit(cov, dens);
}

void blot(){
  float r = max(vSd.y, .05), L = max(vSd.w, 1.), rough = vPar.x, seed = vPar.y;
  vec2 lp = vec2(vSd.z, vSd.x), p = lp;
  if (p.x < 0. && L > 1.) {
    // drag a concave tail out behind the drop
    float t = min(-p.x / L, 1.);
    p.y /= max(mix(1., pow(1. - t * t, 1. + 1.6 * min(L - 1., 1.6)), clamp((L - 1.) * 2., 0., 1.)), .02);
    p.x = p.x / L;
  }
  float rr = length(p);
  vec2 dir = p / max(rr, 1e-4);
  vec2 so = vec2(seed * 2.3, seed * 5.1) + vPar.z * vec2(.31, .17);
  float n1 = texture(uNoise, dir * .075 + so).g - .5;
  float n2 = texture(uNoise, dir * .21 + so * 1.7).g - .5;
  float sp = texture(uNoise, dir * .13 + so * .7).a;
  float tooth = texture(uPaper, (vWorld - uSheet.xy) * uSheet.zw).g;
  float R = 1. + rough * (n1 * .75 + n2 * .22 + max(rough - .6, 0.) * pow(sp, 6.) * 1.1);
  float edge = (R - rr) * r + (tooth - .5) * min(1.1, r * .12);
  float aa = max(uPx * .75, .02);
  float cov = smoothstep(-aa, aa, edge);
  // loaded dabs are solid; a dry one shows the arc the tuft was twisted through
  float ta = seed * 3.9; vec2 pv = lp - 2.1 * vec2(cos(ta), sin(ta));
  float br = texture(uNoise, vec2(dot(lp, vec2(-sin(ta), cos(ta))) * r / 500. + seed, length(pv) * (.05 + r * .009) + seed * .3)).r;
  float th = bite(vLoad), soft = .07 + min(uPx, 2.) * .035;
  cov *= smoothstep(th - soft, th + soft, br * .74 + tooth * .4 - .07);
  float mott = texture(uNoise, vWorld / 260.).g;
#ifdef SCRATCH
  float rim = 0.;
#else
  // ink in the air has not pooled yet, and rims would make a cluster read as scales
  float rim = exp(-max(edge, 0.) / (r * .06 + .8)) * (1. - smoothstep(1.15, 1.5, L));
#endif
#ifdef SCRATCH
  float base = 1.;
#else
  float base = .84;
#endif
  emit(cov, base + .10 * vLoad + rim * .16 + (mott - .5) * .42 + (tooth - .5) * .22);
}

/** Face of a carved stone: a square with worn corners and chipped sides. */
void slab(){
  float r = vSd.y; vec2 p = vec2(vSd.z, vSd.x), so = vec2(vPar.y * 2.3, vPar.y * 5.1);
  float rad = .07 + .09 * fract(vPar.y * 3.3);
  vec2 q = abs(p) - 1. + rad;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - rad;
  float wave = texture(uNoise, p * .11 + so).g - .5, fine = texture(uNoise, p * .42 + so).g - .5;
  float chip = smoothstep(.60, .80, texture(uNoise, p * .27 + so * 1.9).g) * .11 + smoothstep(.66, .8, texture(uNoise, p * .7 + so * .3).g) * .06;
  float edge = (-d + wave * .06 + fine * .03 - chip * smoothstep(-.34, 0., d)) * r;
  float aa = max(uPx * .75, .02);
  emit(smoothstep(-aa, aa, edge), 1.);
}

void sea(){
  // d is depth below the surface. Broad flat washes laid side to side, darker with depth, and one
  // loaded line for the surface itself.
  float d = vSd.x, x = vSd.z;
  float fr = vPar.z;
  float n = texture(uNoise, vec2(x / 420. + fr * .013, .2)).g - .5;
  float tooth = texture(uPaper, (vWorld - uSheet.xy) * uSheet.zw).g;
  float edge = d + n * 7.;
  float aa = max(uPx * .75, .02);
  float cov = smoothstep(-aa, aa, edge);
  float y = vWorld.y;
  float drift = floor(uTimeS * 10.) * .1;
  float w1 = texture(uNoise, vec2(x / 1500. + drift * .012, y / 190.)).r;
  float w2 = texture(uNoise, vec2(x / 900. - drift * .02, y / 420. + .3)).g;
  // surface: one long pull of a half-loaded brush
  float br = texture(uNoise, vec2(x / 820. - drift * .01, d / 90. + .1)).r;
  float n2 = texture(uNoise, vec2(x / 260. - drift * .02, .77)).g;
  float thick = 1.6 + 7.5 * n2 * n2;
  float line = smoothstep(thick + 1., thick - 1., edge) * smoothstep(.16, .30, br * .7 + tooth * .4 + n2 * .25 - .12);
  // ripples: short strokes that echo the surface and give up
  float rip = 0.;
  for (int i = 0; i < 3; i++) {
    float fi = float(i), at = 15. + fi * fi * 9. + fi * 13.;
    vec4 g = texture(uNoise, vec2(x / (520. + fi * 170.) + fi * .37 - drift * (.012 + fi * .006), .31 + fi * .21));
    float gate = smoothstep(.52, .66, g.g);
    float th = 2.4 * gate * (1. - fi * .15);
    rip = max(rip, gate * smoothstep(th + 1., th - .6, abs(edge - at - (g.r - .5) * 6.)) * smoothstep(.2, .4, br + tooth * .3));
  }
  float gap = smoothstep(46., 5., edge) * (1. - line);
  float body = mix(.42, 1.08, smoothstep(0., 280., d)) + (w2 - .5) * .5;
  float streak = smoothstep(.34, .60, w1 * .8 + tooth * .25 + d * .0007);
  body *= mix(.50, 1., streak);
  body *= 1. - gap * .72;
  float dens = max(max(body, rip * .8), line * (1. + .3 * (tooth - .5)));
  cov = cov * vPar.w;
  if (cov < .004) discard;
  vec3 a = -log(mix(vec3(1.), exp(-vAbs * dens), min(cov, .9995)));
  o = vec4(a * uScale, 0.);
}

void main(){
  if (vKind == 0) ribbon();
  else if (vKind == 1) blot();
  else if (vKind == 2) sea();
  else slab();
}`;
