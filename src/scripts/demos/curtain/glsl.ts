/**
 * THE STAGE, AS LIGHT. Every performer is drawn by the same few lamps: a
 * follow spot that throws shadows and goes where the reader points, a row of
 * footlights along the lip, two gels behind, whatever the board in the pit
 * gives off, and the eye. `shade()` is the only place those are added up, so
 * a cat made of blocks and a till receipt stand in one room.
 *
 * World space: x across, y up, z towards the house. The lip of the stage is
 * z = 0, the floor is y = 0, and a cat is about a unit and a half tall. The
 * curtain alone lives in the camera's space, because flat, it has to land on
 * the page's own pixels.
 */
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;

/** Everything a pass needs to know, in one block: see `Frame` in stage.ts. */
const FRAME = `
layout(std140) uniform Frame {
  mat4 uVP; mat4 uSpotVP; mat4 uFootVP;
  vec4 uEye;     /* w: 1 in the mirror */
  vec4 uSpotP;   /* w: power */
  vec4 uSpotD;   /* w: cosine of the outer edge */
  vec4 uSpotC;   /* w: cosine of the inner edge */
  vec4 uGelP[2]; vec4 uGelD[2]; vec4 uGelC[2];
  vec4 uFoot;    /* w: half its length */
  vec4 uIris;    /* w: power */
  vec4 uPit;
  vec4 uMisc;    /* time, room, quilt wash, - */
};
const float PI = 3.14159265;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float cone(vec4 P, vec4 D, float inner, vec3 p){ return smoothstep(D.w, inner, dot(normalize(p - P.xyz), D.xyz)); }
/* A lit line along the lip, integrated: x is what lands, y is how much of it
   comes from behind the surface. */
vec2 line(vec3 P, vec3 N, float len){
  vec2 d = vec2(.10, .06) - P.yz;
  float r2 = dot(d, d) + .015, r = sqrt(r2);
  float a = -len - P.x, b = len - P.x;
  float w = (atan(b / r) - atan(a / r)) / r;
  float e = dot(N.yz, d) * w + N.x * .5 * log((b * b + r2) / (a * a + r2));
  return vec2(max(e, 0.), max(-e, 0.));
}
`;

const LAMPS = `
uniform sampler2DShadow uSpotMap;
uniform sampler2DShadow uFootMap;
const vec2 TAP[6] = vec2[6](vec2(.30,.05),vec2(-.52,.36),vec2(.02,-.72),vec2(.55,.78),vec2(-.88,-.42),vec2(.90,-.38));
float dark(sampler2DShadow map, mat4 m, vec3 p, vec2 r, float bias){
  if (uEye.w > .5) return 1.;  /* nobody checks a reflection for shadows */
  vec4 q = m * vec4(p, 1.);
  if (q.w <= 0.) return 1.;
  vec3 s = q.xyz / q.w * .5 + .5;
  if (any(lessThan(s, vec3(.002))) || any(greaterThan(s, vec3(.998)))) return 1.;
  s.z -= bias;
  float a = h21(gl_FragCoord.xy) * 6.283, c = cos(a), n = sin(a), o = 0.;
  for (int i = 0; i < 6; i++) o += texture(map, vec3(s.xy + mat2(c, n, -n, c) * TAP[i] * r, s.z));
  return o / 6.;
}
struct Mat { vec3 c; float rough; float metal; float sheen; float thru; float ao; };
vec3 ggx(vec3 N, vec3 V, vec3 L, vec3 f0, float r){
  float nl = dot(N, L); if (nl <= 0.) return vec3(0.);
  vec3 H = normalize(V + L);
  float a = r * r, nh = max(dot(N, H), 0.), nv = max(dot(N, V), .02), vh = max(dot(V, H), 0.);
  float d = nh * nh * (a * a - 1.) + 1., k = a * .5;
  return a * a / (PI * d * d) * .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k)) * (f0 + (1. - f0) * pow(1. - vh, 5.)) * nl;
}
vec3 one(vec3 P, vec3 N, vec3 V, Mat m, vec3 f0, vec3 L, vec3 c){
  float nl = dot(N, L), nv = max(dot(N, V), 0.);
  vec3 dif = m.c * (1. - m.metal);
  return c * (dif * max(nl, 0.) + dif * m.thru * max(-nl, 0.) + ggx(N, V, L, f0, m.rough) * m.ao
    + m.sheen * dif * pow(1. - nv, 3.) * (.35 + .65 * max(nl, 0.)));
}
vec3 shade(vec3 P, vec3 N, vec3 V, Mat m){
  vec3 f0 = mix(vec3(.04), m.c, m.metal), o = vec3(0.), dif = m.c * (1. - m.metal);
  float k = cone(uSpotP, uSpotD, uSpotC.w, P) * uSpotP.w;
  if (k > .001) o += one(P, N, V, m, f0, normalize(uSpotP.xyz - P), uSpotC.rgb * k * dark(uSpotMap, uSpotVP, P + N * .02, vec2(.0022), .0006));
  for (int i = 0; i < 2; i++) {
    float g = cone(uGelP[i], uGelD[i], uGelC[i].w, P);
    if (g > .001) o += one(P, N, V, m, f0, normalize(uGelP[i].xyz - P), uGelC[i].rgb * g);
  }
  if (P.z < .3) {
    vec2 e = line(P, N, uFoot.w);
    float s = dark(uFootMap, uFootVP, P + N * .02, vec2(.012, .004), .001);
    vec3 L = normalize(vec3(clamp(P.x, -uFoot.w, uFoot.w), .1, .06) - P);
    o += uFoot.rgb * s * (dif * (e.x + e.y * m.thru) + ggx(N, V, L, f0, max(m.rough, .3)) * .8 * m.ao
      + m.sheen * dif * pow(1. - max(dot(N, V), 0.), 3.) * .4);
  }
  vec3 d = uIris.xyz - P; float r2 = dot(d, d);
  o += one(P, N, V, m, f0, d / sqrt(r2), vec3(1., .10, .13) * uIris.w / (1. + r2 * .22));
  d = vec3(clamp(P.x, -2., 2.), -.1, .9) - P; r2 = dot(d, d);
  o += dif * uPit.rgb * max(dot(N, d) / sqrt(r2), 0.) / (.4 + r2);
  o += dif * uMisc.y * mix(vec3(.010, .010, .014), vec3(.020, .024, .036), N.y * .5 + .5) * m.ao;
  return o;
}
/* In the mirror, whatever is under the floor is not there. */
void under(vec3 P){ if (uEye.w > .5 && P.y < 0.) discard; }
`;

const FRAG = `${HEAD}${FRAME}${LAMPS}
out vec4 o;
`;
const VERT = `${HEAD}${FRAME}`;

/** For a pass that only wants to know what is in the way of a lamp. */
export const NOTHING = `${HEAD}
void main(){}`;

/* ---- the house: floor, lip, wings ---- */

export const SET_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aU;
out vec3 vP, vN; flat out float vPart; out vec2 vU;
void main(){ vP = aP; vN = aN; vU = aU.xy; vPart = aU.z; gl_Position = uVP * vec4(aP, 1.); }`;
export const SET_F = `${FRAG}
in vec3 vP, vN; flat in float vPart; in vec2 vU;
uniform sampler2D uMirror; uniform vec2 uRes; uniform vec3 uCloth;
void main(){
  under(vP);
  vec3 V = normalize(uEye.xyz - vP), N = normalize(vN);
  if (vPart < .5) {
    /* The boards run down to the house. Old lacquer: every board is let in at
       a slightly different angle, so the room breaks at each join. */
    float w = .46, b = floor(vP.x / w + .5), f = fract(vP.x / w + .5);
    float r = h21(vec2(b, 3.)), end = fract(vP.z * .19 + r * 7.);
    float seam = smoothstep(.0, .022, f) * smoothstep(1., .978, f) * smoothstep(0., .004, end) * smoothstep(1., .996, end);
    float id = h21(vec2(b, floor(vP.z * .19 + r * 7.)));
    vec2 g = vec2(vP.x * 26. + id * 40., vP.z * 1.5);
    float grain = vn(g + 2.6 * vn(g * vec2(.12, .5))) * .6 + vn(g * vec2(3., 1.4)) * .4;
    vec3 wood = mix(vec3(.040, .017, .008), vec3(.135, .058, .024), grain * .75 + id * .35);
    wood *= .82 + .3 * vn(vP.xz * vec2(1.1, .6));
    float worn = vn(vP.xz * 2.3) * .5 + vn(vP.xz * 9.) * .3;
    N = normalize(vec3((id - .5) * .014 + (grain - .5) * .012, 1., (h21(vec2(id, b)) - .5) * .010));
    Mat m = Mat(wood * mix(.35, 1., seam), mix(.20, .34, worn), 0., 0., 0., seam);
    vec3 c = shade(vP, N, V, m);
    vec2 uv = gl_FragCoord.xy / uRes + N.xz * vec2(1.1, .8);
    float fr = .05 + .95 * pow(1. - max(dot(N, V), 0.), 4.2);
    float far = clamp(-vP.z * .12, 0., 1.);
    vec3 r0 = textureLod(uMirror, uv, .6).rgb, r1 = textureLod(uMirror, uv, 2.6 + worn).rgb, r2 = textureLod(uMirror, uv, 4.4).rgb;
    c += (r0 * .45 + r1 * .38 + r2 * .22) * fr * mix(.45, 1., seam) * 1.15;
    o = vec4(c, 1.); return;
  }
  if (vPart < 1.5) {
    /* The front of the stage, and the brass along its edge. */
    float brass = smoothstep(-.075, -.065, vP.y);
    float p = abs(fract(vP.x / 1.15) - .5) * 1.15;
    float groove = smoothstep(.0, .02, abs(p - .5)) * smoothstep(0., .02, abs(vP.y + .22));
    Mat m = Mat(mix(vec3(.030, .013, .007) * mix(.4, 1., groove), vec3(.95, .62, .26), brass), mix(.42, .24, brass), brass, 0., 0., 1.);
    o = vec4(shade(vP, N, V, m), 1.); return;
  }
  /* The wings: the page's own cloth, waiting. */
  float pile = vn(vU * vec2(90., 24.)) * .3 + .85;
  Mat m = Mat(uCloth * pile, .9, 0., 1.6, 0., vU.y);
  o = vec4(shade(vP, N, V, m), 1.);
}`;

/** The footlights: nine tin shells with their backs to the house. */
export const LAMP_V = `${VERT}
layout(location=0) in vec2 aQ;
uniform float uCount;
out vec2 vQ; flat out float vI;
void main(){
  vQ = aQ; vI = float(gl_InstanceID);
  float x = (vI + .5) / uCount * 2. - 1.;
  vec3 p = vec3(x * uFoot.w + aQ.x * .17, -.03 + (aQ.y * .5 + .5) * .24, .085);
  gl_Position = uVP * vec4(p, 1.);
}`;
export const LAMP_F = `${FRAG}
in vec2 vQ; flat in float vI;
void main(){
  /* A scallop: ribs that meet at the foot, a rolled rim with the light behind. */
  vec2 q = vec2(vQ.x, vQ.y * .5 + .5);
  float R = length(q * vec2(1., .98)), a = atan(q.x, q.y);
  if (R > 1. || uEye.w > .5) discard;
  float rib = cos(a * 11.);
  vec3 tin = vec3(.34, .25, .15) * (.10 + .16 * (rib * .5 + .5)) * mix(.4, 1., R);
  float rim = smoothstep(.90, .965, R);
  vec3 c = tin * (uPit.rgb * .9 + .25 * uFoot.rgb) + uFoot.rgb * (rim * 1.5 + smoothstep(.6, 1., R) * .14);
  o = vec4(c, 1.);
}`;

/* ---- the quilt ---- */

export const QUILT_V = `${VERT}
layout(location=0) in vec2 aQ;
uniform vec4 uHang;   /* middle x, bottom y, z, how far it still has to drop */
uniform vec2 uSize;
out vec3 vP, vN, vT; out vec2 vU;
vec3 at(vec2 q){
  vec2 p = q * uSize;
  float t = uMisc.x, sag = 1. - q.y;
  float f = sin(p.x * 1.35 + .5 * sin(p.y * .8)) * .10 + sin(p.x * 3.1 + 1.7 + p.y * .4) * .035 * sag;
  f += sin(t * .9 + p.x * .7) * .045 * sag * sag;
  /* Hung by its top edge on seven ties: the cloth dips between them. */
  float dip = .10 * pow(abs(sin(q.x * PI * 6.)), 1.4) * q.y * q.y * q.y;
  return vec3(uHang.x + p.x - uSize.x * .5, uHang.y + uHang.w + p.y - dip, uHang.z + f);
}
void main(){
  vec3 p = at(aQ), a = at(aQ + vec2(.004, 0.)), b = at(aQ + vec2(0., .004));
  vP = p; vT = normalize(a - p); vN = normalize(cross(a - p, b - p)); vU = vec2(aQ.x, 1. - aQ.y);
  gl_Position = uVP * vec4(p, 1.);
}`;
export const QUILT_F = `${FRAG}
in vec3 vP, vN, vT; in vec2 vU;
uniform sampler2D uCol, uNor; uniform vec2 uPatches; uniform float uLit;
void main(){
  under(vP);
  vec4 c = texture(uCol, vU), n = texture(uNor, vU);
  vec3 V = normalize(uEye.xyz - vP), N = normalize(vN), T = normalize(vT), B = cross(N, T);
  vec2 s = n.xy * 2. - 1.;
  vec3 M = normalize(T * s.x * 1.5 - B * s.y * 1.5 + N);
  Mat m = Mat(c.rgb * c.rgb * mix(.55, 1., n.a), .85, 0., .5 + c.a * 1.2, 0., n.a);
  vec3 k = shade(vP, M, V, m);
  /* Its own row of lamps at the foot. They come up a patch at a time, from
     the middle out, and each one comes up once. */
  vec2 cell = floor(vU * uPatches);
  vec2 d = (cell + .5) / uPatches - vec2(.5, 1.);
  float when = length(d * vec2(1.2, 1.)) * .62 + h21(cell + 5.) * .22;
  float on = smoothstep(when, when + .16, uLit);
  k *= mix(.05, .24, on);
  float up = max(vP.y, 0.);
  vec3 L = normalize(vec3(-.12, -.72, .68)), L2 = normalize(vec3(.35, .3, .85));
  k += c.rgb * c.rgb * n.a * on * uMisc.z * (vec3(1.36, 1.16, .86) * max(dot(M, L), 0.) * 1.5 / (1. + up * up * .30)
    + vec3(.5, .62, .9) * max(dot(M, L2), 0.) * .06);
  /* Whatever is looking down from up there keeps the dark round it. */
  vec2 r = (vP.xy - vec2(uIris.x, uEye.y + (uIris.y - uEye.y) * 1.11)) * vec2(.40, .62);
  k *= 1. - .86 * min(uIris.w * .67, 1.) * exp(-dot(r, r));
  o = vec4(k, 1.);
}`;

/* ---- onandemo's cat, in blocks ---- */

export const CAT_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec4 aI;   /* middle x, y, half depth, ink */
uniform mat4 uModel;
out vec3 vP, vN, vL; flat out float vInk; flat out vec2 vId;
void main(){
  vec3 q = vec3(aI.xy + aP.xy * .5, aP.z * aI.z) / 32.;
  vP = (uModel * vec4(q, 1.)).xyz; vN = mat3(uModel) * aN; vL = aP; vInk = aI.w; vId = aI.xy;
  gl_Position = uVP * vec4(vP, 1.);
}`;
export const CAT_F = `${FRAG}
in vec3 vP, vN, vL; flat in float vInk; flat in vec2 vId;
void main(){
  under(vP);
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP);
  /* A turned edge on every block, so each one catches the lamp by itself. */
  vec3 a = abs(vL); float two = max(min(a.x, a.y), min(max(a.x, a.y), a.z));
  float edge = smoothstep(.80, 1., two);
  float r = h21(vId);
  vec3 c = mix(vec3(.33, .30, .265) * (.84 + .28 * r), vec3(.010, .009, .011), vInk);
  Mat m = Mat(c * mix(1., .45, edge), mix(.52, .30, vInk), 0., .25, 0., 1.);
  o = vec4(shade(vP, normalize(N + (r - .5) * .05), V, m), 1.);
}`;

/* ---- better-splitwise's paper ---- */

export const PAPER_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU;
out vec3 vP, vN; out vec2 vU;
void main(){ vP = aP; vN = aN; vU = aU; gl_Position = uVP * vec4(aP, 1.); }`;
export const PAPER_F = `${FRAG}
in vec3 vP, vN; in vec2 vU;
uniform sampler2D uInk;
void main(){
  under(vP);
  vec3 V = normalize(uEye.xyz - vP), N = normalize(vN);
  bool back = dot(N, V) < 0.; if (back) N = -N;
  float ink = texture(uInk, vU).r * (back ? .22 : .94);
  vec3 c = mix(vec3(.46, .45, .43), vec3(.02, .02, .03), ink);
  Mat m = Mat(c, .55, 0., 0., .55, 1.);
  o = vec4(shade(vP, N, V, m), 1.);
}`;

/* ---- subway-cursors' money ---- */

export const COIN_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec4 aI; layout(location=3) in vec4 aQ;
out vec3 vP, vN, vT, vL;
vec3 turn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  vL = aP; vP = turn(aQ, aP * aI.w) + aI.xyz; vN = turn(aQ, aN); vT = turn(aQ, vec3(1, 0, 0));
  gl_Position = uVP * vec4(vP, 1.);
}`;
export const COIN_F = `${FRAG}
in vec3 vP, vN, vT, vL;
uniform sampler2D uAmp;
float amp(vec2 q){ q.x *= sign(vL.z); return textureLod(uAmp, q * .62 + .5, 1.5).r; }
void main(){
  under(vP);
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP), T = normalize(vT), B = cross(N, T);
  float R = length(vL.xy), face = step(.03, abs(vL.z)) * step(R, .97) * step(.8, abs(vL.z) / .11);
  vec2 q = vL.xy; float e = .035;
  float a = amp(q) * face, ring = smoothstep(.80, .84, R) * face;
  vec2 g = vec2(amp(q + vec2(e, 0)) - amp(q - vec2(e, 0)), amp(q + vec2(0, e)) - amp(q - vec2(0, e))) * face;
  g -= normalize(q + 1e-4) * (smoothstep(.78, .82, R) - smoothstep(.84, .88, R)) * .8 * face;
  N = normalize(N - T * g.x * 1.1 - B * g.y * 1.1 * sign(vL.z));
  float mill = face > .5 ? 1. : .7 + .3 * step(0., sin(atan(vL.y, vL.x) * 48.));
  Mat m = Mat(mix(vec3(1., .56, .11), vec3(1., .74, .30), max(a, ring)) * mill, .27, 1., 0., 0., 1.);
  vec3 c = shade(vP, N, V, m);
  /* Gold is mostly what it can see, and what it can see is the footlights. */
  vec3 r = reflect(-V, N);
  c += m.c * (uFoot.rgb * (.10 + .55 * smoothstep(.0, .8, r.z) * smoothstep(.6, -.2, abs(r.y))) + vec3(.02));
  o = vec4(c, 1.);
}`;

/* ---- mojify's eye ---- */

export const EYE_V = `${VERT}
uniform sampler2D uCells;  /* top half: colour. bottom half: glyph, how far down the opening */
uniform mat4 uModel; uniform vec2 uGrid; uniform vec3 uGaze; uniform vec2 uIrisAt;
out vec2 vQ; flat out float vG; flat out vec3 vC;
void main(){
  ivec2 n = ivec2(uGrid), c = ivec2(gl_InstanceID % n.x, gl_InstanceID / n.x);
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 rgb = texelFetch(uCells, c, 0).rgb;
  vec4 d = texelFetch(uCells, c + ivec2(0, n.y), 0);
  float g = floor(d.r * 255. / 16. + .5), in_ = d.g * 255.;
  vec2 at = vec2(c) + .5, i = (at - uIrisAt) / vec2(29., 27.);
  float open = uGaze.z, lid = (1. - open) * 256.;
  bool gone = g < .5 || open < .02;
  if (in_ > .5) {
    if (dot(i, i) < 1.) {
      at += uGaze.xy;
      float now = texelFetch(uCells, clamp(ivec2(at), ivec2(0), n - 1) + ivec2(0, n.y), 0).g * 255.;
      gone = gone || now < .5 || now < lid;
    } else {
      vec2 j = i - uGaze.xy / vec2(29., 27.);
      gone = gone || dot(j, j) < 1.05 || in_ < lid;
    }
  } else gone = gone || h21(vec2(c)) > open * 1.4;
  vec2 p = vec2(at.x - uGrid.x * .5, uGrid.y * .5 - at.y);
  float turn = (h21(vec2(c) + 9.) - .5) * .12;
  vec2 q = (k - .5) * 1.32; q += vec2(-q.y, q.x) * turn;
  vec3 w = vec3(p + q, -dot(p, p) * .0085 + h21(vec2(c) + 3.) * .8 + sin(uMisc.x * 1.3 + p.x * .11) * .35);
  gl_Position = gone ? vec4(2., 2., 2., 1.) : uVP * uModel * vec4(w, 1.);
  vQ = k; vG = g; vC = rgb * rgb;
}`;
export const EYE_F = `${FRAG}
in vec2 vQ; flat in float vG; flat in vec3 vC;
uniform sampler2D uGlyphs; uniform float uGain;
void main(){
  float a = texture(uGlyphs, vec2((vG + vQ.x * .94 + .03) / 14., vQ.y)).r;
  if (a < .35) discard;
  o = vec4(vC * uGain, 1.);
}`;

/* ---- the f75, in the pit ---- */

export const CAP_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aH;
layout(location=3) in vec4 aI;   /* x, y, how far down, id */
layout(location=4) in vec3 aC;
uniform mat4 uModel; uniform float uHalf;
out vec3 vP, vN, vL; out float vH; flat out vec3 vC; flat out float vI;
void main(){
  vec3 b = vec3(aP.xy + aI.xy, aP.z + .3 - aI.z);
  vP = (uModel * vec4(b.x, b.z, -b.y, 1.)).xyz; vN = normalize(mat3(uModel) * vec3(aN.x, aN.z, -aN.y));
  vL = vec3(aP.xy, aN.y); vH = aH; vC = aC; vI = aI.w;
  gl_Position = uVP * vec4(vP, 1.);
}`;
export const CAP_F = `${FRAG}
in vec3 vP, vN, vL; in float vH; flat in vec3 vC; flat in float vI;
uniform sampler2D uLegend;
void main(){
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP);
  float side = smoothstep(1., .82, vH);
  Mat m = Mat(vec3(.020, .021, .026), .38, 0., 0., 0., mix(1., .5, side));
  vec3 c = shade(vP, N, V, m);
  c += vC * (side * (exp(-vH * 5.5) * 1.5 + .02) + (1. - side) * .035);
  /* The legend is a window in the front wall. */
  float front = smoothstep(-.4, -.8, vL.z);
  vec2 q = vec2(clamp(vL.x + .5, 0., 1.), 1. - clamp(vH * 1.04, 0., 1.));
  vec2 cell = vec2(mod(vI, 10.), floor(vI / 10.));
  float t = textureLod(uLegend, (cell + q * .96 + .02) / vec2(10., 8.), .8).r;
  c += t * front * step(abs(vL.x), .5) * step(vH, .95) * (vC * 2.4 + .05);
  o = vec4(c, 1.);
}`;
export const HULL_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aPart;
uniform mat4 uModel;
out vec3 vP, vN, vL; flat out float vPart;
void main(){
  vL = aP; vPart = aPart; vP = (uModel * vec4(aP.x, aP.z, -aP.y, 1.)).xyz;
  vN = normalize(mat3(uModel) * vec3(aN.x, aN.z, -aN.y));
  gl_Position = uVP * vec4(vP, 1.);
}`;
/** `holes` is the deck's openings, written out by pit.ts. */
export const hullF = (holes: string): string => `${FRAG}
in vec3 vP, vN, vL; flat in float vPart;
uniform sampler2D uGlow; uniform vec3 uTft;
float hole(vec2 p, vec4 b){ vec2 q = abs(p - (b.xz + b.yw) * .5) - (b.yw - b.xz) * .5; return max(q.x, q.y); }
float cut(vec2 p){ float d = 9.; ${holes} return d; }
void main(){
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP);
  vec2 g = vL.xy / vec2(18., 9.) + .5;
  vec3 c;
  if (vPart == 3.) c = textureLod(uGlow, g, 0.).rgb * 1.5;
  else {
    if (vPart == 0. && cut(vL.xy) < .016) discard;
    float knob = step(4.9, vPart), tft = step(3.9, vPart) * step(vPart, 4.1);
    Mat m = Mat(mix(vec3(.022, .023, .027), vec3(.7), knob), mix(.36, .22, knob), knob, 0., 0., 1.);
    c = shade(vP, N, V, m) + tft * uTft;
    c += textureLod(uGlow, g, 0.).rgb * (vPart == 1. ? .7 : vPart == 0. ? .05 * exp(-cut(vL.xy) * 5.) : .03);
  }
  o = vec4(c, 1.);
}`;

/* ---- the names, cast in glass ---- */

export const GLASS_V = `${VERT}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec4 aI;    /* middle, and the yaw */
layout(location=3) in vec4 aH;    /* half sizes, and the roll */
layout(location=4) in vec4 aU;    /* its word on the sheet: x0 y0 x1 y1 */
layout(location=5) in vec4 aT;    /* tint, and how lit from inside */
out vec3 vP, vN, vL; flat out vec3 vH; flat out vec4 vU, vT; flat out vec4 vR;
mat3 pose(vec2 a){ float c = cos(a.x), s = sin(a.x), k = cos(a.y), n = sin(a.y);
  return mat3(c, 0., -s, 0., 1., 0., s, 0., c) * mat3(k, n, 0., -n, k, 0., 0., 0., 1.); }
void main(){
  mat3 m = pose(vec2(aI.w, aH.w));
  vL = aP * aH.xyz; vP = m * vL + aI.xyz; vN = aN; vH = aH.xyz; vU = aU; vT = aT; vR = vec4(aI.w, aH.w, 0., 0.);
  gl_Position = uVP * vec4(vP, 1.);
}`;
export const GLASS_F = `${FRAG}
in vec3 vP, vN, vL; flat in vec3 vH; flat in vec4 vU, vT; flat in vec4 vR;
uniform sampler2D uBehind, uWords; uniform vec2 uRes; uniform float uPlain;
mat3 pose(vec2 a){ float c = cos(a.x), s = sin(a.x), k = cos(a.y), n = sin(a.y);
  return mat3(c, 0., -s, 0., 1., 0., s, 0., c) * mat3(k, n, 0., -n, k, 0., 0., 0., 1.); }
float word(vec2 p, float lod){
  vec2 q = p / vH.xy * .5 + .5;
  if (any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) return 0.;
  return textureLod(uWords, mix(vU.xy, vU.zw, vec2(q.x, 1. - q.y)), lod).r;
}
void main(){
  under(vP);
  mat3 R = pose(vR.xy);
  vec3 V = normalize(uEye.xyz - vP), e = vH - abs(vL);
  /* Cast, not cut: every edge is round, and a round edge is a lens. */
  vec3 bend = sign(vL) * exp(-e / .032) * (1. - abs(vN)) * 1.25;
  bend += (vn(vL.xy * 5. + vU.xy * 90.) - .5) * vec3(.05, .05, 0.);
  vec3 N = normalize(R * (vN + bend));
  vec3 T = refract(-V, N, .68), v = transpose(R) * -V, tl = transpose(R) * T;
  float len = vH.z * 2. / max(abs(tl.z), .35);
  Mat clear = Mat(vec3(0.), .13, 0., 0., 0., 1.);
  vec3 c;
  vec3 stain = pow(vT.rgb, vec3(.5 + len * 1.1));
  if (uPlain > .5) c = vT.rgb * .12;
  else {
    vec4 a = uVP * vec4(vP + T * len, 1.);
    vec2 uv = a.xy / a.w * .5 + .5, d = (uv - gl_FragCoord.xy / uRes) * .10;
    c = vec3(textureLod(uBehind, uv - d, 1.2).r, textureLod(uBehind, uv, 1.2).g, textureLod(uBehind, uv + d, 1.2).b);
    /* Thick glass: what is bright behind it does not drown the word. */
    c *= stain / (1. + 1.3 * max(c.r, max(c.g, c.b)));
  }
  c += shade(vP, N, V, clear);
  /* The gels come in at the back and pile up where the block ends. */
  float rim = exp(-min(min(e.x + step(.5, abs(vN.x)), e.y + step(.5, abs(vN.y))), 9.) / .045);
  for (int i = 0; i < 2; i++) {
    vec3 L = normalize(uGelP[i].xyz - vP);
    c += vT.rgb * uGelC[i].rgb * cone(uGelP[i], uGelD[i], uGelC[i].w, vP) * (.025 + .16 * rim * (.4 + .6 * max(dot(N, L), 0.)) + .10 * pow(max(dot(-V, L), 0.), 3.));
  }
  c += vT.rgb * uFoot.rgb * line(vP, vec3(0., -.5, .86), uFoot.w).x * (.02 + .16 * rim);
  float fr = pow(1. - max(dot(N, V), 0.), 4.);
  c += (uFoot.rgb * .10 + .015) * fr;
  /* The word is inside, half way through, frosted. */
  if (vN.z > .5) {
    vec2 p = vL.xy + tl.xy / max(-tl.z, .3) * vH.z * .7;
    float w = word(p, .0), soft = word(p + vec2(-.012, .016), 2.5);
    /* With every light up the glass filled with its own colour, and the word
       went pale in it. So the face keeps a ceiling and the word a deeper edge. */
    c *= (1. - .88 * soft * (1. - w)) / (1. + 1.1 * max(c.r, max(c.g, c.b)));
    Mat frost = Mat(vec3(.92), .8, 0., 0., .7, 1.);
    c = mix(c, shade(vP - R * vec3(0., 0., vH.z), R * vec3(0., .1, .99), V, frost) * mix(vec3(1.), vT.rgb, .12) * .7 + (vT.w + .5) * mix(vec3(1.), vT.rgb, .16), w * .96);
  }
  o = vec4(c, 1.);
}`;

/* ---- dust, and the one tear ---- */

export const DUST_V = `${VERT}
layout(location=0) in vec4 aI;
uniform vec4 uPuff;  /* where the curtain came down: z, how hard, how long ago, size of a pixel */
out vec3 vC;
void main(){
  float t = uMisc.x;
  vec3 p = vec3(aI.x * 6.5, fract(aI.y + t * .006 * (.5 + aI.w)) * 6.2, mix(-6., 3.4, aI.z));
  p.x += sin(t * .21 + aI.w * 40.) * .5; p.z += cos(t * .17 + aI.y * 30.) * .4;
  vec3 c = uSpotC.rgb * cone(uSpotP, uSpotD, uSpotC.w, p) * uSpotP.w * .8;
  for (int i = 0; i < 2; i++) c += uGelC[i].rgb * cone(uGelP[i], uGelD[i], uGelC[i].w, p) * .8;
  c += uFoot.rgb * line(p, vec3(0., -.7, .7), uFoot.w).x * .25;
  float tw = .5 + .5 * sin(t * (1. + aI.w * 2.) + aI.x * 90.);
  vC = c * (.25 + .75 * tw) * .5;
  gl_Position = uVP * vec4(p, 1.);
  gl_PointSize = clamp(uPuff.w * (.012 + .016 * aI.w * aI.w) / gl_Position.w, 1.2, 9.);
}`;
export const DUST_F = `${HEAD}
in vec3 vC; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5) * 2.; o = vec4(vC * pow(max(1. - r, 0.), 1.5), 0.); }`;

export const TEAR_V = `${VERT}
layout(location=0) in vec2 aQ;
uniform vec4 uTear;   /* where, and how big */
uniform float uLong;
uniform vec3 uRight;
out vec2 vQ; out vec3 vP;
void main(){
  vQ = aQ;
  vP = uTear.xyz + uRight * aQ.x * uTear.w + vec3(0., 1., 0.) * aQ.y * uTear.w * uLong;
  gl_Position = uVP * vec4(vP, 1.);
}`;
export const TEAR_F = `${FRAG}
in vec2 vQ; in vec3 vP;
uniform sampler2D uBehind; uniform vec2 uRes;
void main(){
  /* Round below, drawn out above. */
  float y = vQ.y, w = y < -.2 ? sqrt(max(0., 1. - pow((y + .2) / .8, 2.))) : pow(max(0., 1. - (y + .2) / 1.2), 1.25);
  float x = vQ.x / max(w * .82, 1e-3);
  if (abs(x) > 1. || uEye.w > .5) discard;
  vec3 V = normalize(uEye.xyz - vP);
  vec3 N = normalize(vec3(x, -(y + .2) * .9, sqrt(max(0., 1. - x * x))));
  vec2 uv = gl_FragCoord.xy / uRes - N.xy * vec2(.035, .05);
  vec3 c = textureLod(uBehind, uv, 1.).rgb * vec3(.75, .9, 1.05);
  c += shade(vP, N, V, Mat(vec3(.02), .10, 0., 0., 0., 1.));
  c += vec3(.55, .75, 1.) * pow(1. - N.z, 3.) * .5 + vec3(1.6) * smoothstep(.93, .97, dot(N, normalize(vec3(-.45, .5, .74))));
  o = vec4(c, 1.);
}`;

/* ---- the page, as a curtain ---- */

export const CURTAIN_V = `${HEAD}
layout(location=0) in vec2 aQ;
uniform mat4 uP;
uniform vec4 uC;   /* the frame's half width and half height out there, how far, time */
uniform vec4 uK;   /* folds, how many, sway, how hard it landed */
uniform vec2 uUp;  /* how far up, how far up at the edges */
uniform vec4 uCalm; /* where the name goes: middle, reach, how smooth it hangs there */
out vec3 vV, vN; out vec2 vU; out float vD;
vec3 at(vec2 q){
  float s = q.x, v = q.y, f = uK.x, n = uK.y, t = uC.w;
  float edge = s * s;
  float up = mix(uUp.x, uUp.y, smoothstep(0., 1.15, abs(s) + .07 * sin(s * 9.)));
  float a = s * n * 3.14159 + .7 * sin(s * 2.7 + 1.) + f * .5 * sin(v * 2.3 + s * 4.) + uK.z * .5 * sin(t * 1.7 + v * 3. - s * 5.);
  vec2 c = (q - uCalm.xy) / uCalm.z; f *= 1. - uCalm.w * exp(-dot(c, c) * dot(c, c));
  float big = .8 + .32 * sin(s * n * 1.13 + 2.) + .15 * sin(s * n * .37);
  float A = f * big * (.62 + .55 * v) * uC.x / n * .62;
  float z = cos(a) * A;
  float x = s * uC.x * mix(1., .845, uK.x) - sin(2. * a) * f * uC.x / n * .15;
  float y = uC.y * (1. - 2. * v);
  /* Going up it is hauled, and the hem swings behind. */
  float lag = up * (1. - up) * 4.;
  y += up * uC.y * 2.5 + lag * (.05 * sin(s * n * 1.57)) * v;
  z += lag * v * v * .35 + uK.z * .05 * sin(t * 2.3 + s * 3.) * v * v;
  /* Coming down it arrives, and buckles where it stands. */
  float low = smoothstep(.55, 1., v);
  z += uK.w * low * .26 * sin(v * 23. + s * 6.) + uK.w * .10 * sin(s * 11. + v * 5.);
  y += uK.w * low * .10 * (1. + sin(s * 17.));
  return vec3(x, y, z - uC.z);
}
void main(){
  vec3 p = at(aQ), a = at(aQ + vec2(.0025, 0.)), b = at(aQ + vec2(0., .004));
  vV = p; vN = cross(b - p, a - p); vU = vec2(aQ.x * .5 + .5, aQ.y);
  float n = uK.y, s = aQ.x, v = aQ.y;
  vD = cos(s * n * 3.14159 + .7 * sin(s * 2.7 + 1.) + uK.x * .5 * sin(v * 2.3 + s * 4.) + uK.z * .5 * sin(uC.w * 1.7 + v * 3. - s * 5.));
  gl_Position = uP * vec4(p, 1.);
}`;
export const CURTAIN_F = `${HEAD}
in vec3 vV, vN; in vec2 vU; in float vD;
uniform vec4 uC, uK;
uniform sampler2D uPage, uBare, uName;
uniform vec3 uPaper;     /* the page's own background, linear */
uniform vec4 uHouse;     /* house lights, footlights, how dark the page is, how much the words give way */
uniform vec4 uSpot;      /* middle x y, radius, power */
uniform vec4 uSig;       /* where the name is on the page: x y w h, 0..1 */
uniform vec4 uPen;       /* how much is written, how wet, whether the name is ours to draw, fade */
uniform vec3 uLime;
out vec4 o;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
/* What the pen has put down here: rg are coverage and when. */
vec2 gx, gy;
float wrote(vec2 q){ vec2 t = textureGrad(uName, q, gx, gy).rg; return t.r * smoothstep(t.g - .004, t.g + .02, uPen.x); }
void main(){
  float f = uK.x;
  bool cloth = vU.x < 0. || vU.x > 1. || vU.y > 1. || vU.y < 0.;
  vec3 page = cloth ? uPaper : mix(texture(uPage, vU), texture(uBare, vU), uPen.z).rgb;
  /* Signed across the middle of the page, the name needs the words to step back. */
  page = mix(page, uPaper, uHouse.w * smoothstep(1.02, .82, length(vV.xy - uSpot.xy) / uSpot.z) * min(uSpot.w * 1.3, 1.) * .88);
  vec3 N = normalize(vN); if (N.z < 0.) N = -N;
  vec3 V = normalize(-vV);
  float pile = vn(vU * uC.xy * 420. / max(uC.y, 1.)) - .5;
  vec3 M = normalize(N + vec3(pile, vn(vU * 700.) - .5, 0.) * mix(.09, .20, uHouse.z) * f);
  /* Deep in a fold there is no light but what comes down it. */
  float ao = mix(1., mix(.10, 1., pow(clamp(vD * .5 + .5, 0., 1.), .85)), f);
  float nv = clamp(dot(M, V), 0., 1.);
  /* The ink, while there is any: a raised wet line that takes the lamp. */
  float ink = 0.; vec3 I = N;
  vec2 q = (vU - uSig.xy) / uSig.zw; gx = dFdx(q); gy = dFdy(q);
  if (uPen.z > 0.) {
    if (all(greaterThan(q, vec2(0.))) && all(lessThan(q, vec2(1.)))) {
      vec2 e = vec2(.006, .012);
      ink = wrote(q);
      I = normalize(N + vec3(wrote(q - vec2(e.x, 0.)) - wrote(q + vec2(e.x, 0.)), wrote(q + vec2(0., e.y)) - wrote(q - vec2(0., e.y)), 0.) * .8 * uPen.y);
      ink *= uPen.w * uPen.z;
    }
  }
  vec3 c = mix(page, uLime, ink);
  /* House lights: overhead and from the front, so that flat is exactly 1. */
  float over = mix(1., (.30 + .85 * max(dot(M, normalize(vec3(-.25, .42, .87))), 0.)) * ao, f);
  vec3 lit = c * uHouse.x * over;
  /* The cloth itself, once the house is down: a nap that only shows edge on. */
  vec3 dye = mix(c, max(c, vec3(.058, .046, .050)), f * uHouse.z);
  vec3 nap = mix(vec3(.20, .125, .115), vec3(.75, .70, .62), 1. - uHouse.z);
  float low = -uC.y * 1.18 - vV.y; vec2 d = vec2(low, .85 - (vV.z + uC.z));
  float r = length(d) + .02;
  float e = max(dot(M.yz, d) / r, 0.) * (1.9 / (r + .15));
  float graze = pow(clamp(1. - nv, 0., 1.), 2.2);
  vec3 warm = vec3(1.30, .74, .34) * uHouse.y;
  lit += warm * ao * (dye * e + nap * f * graze * (.25 + 1.1 / (r * r + .5)) * .55);
  /* A cold one from high on the other side, or the top half is only black. */
  lit += vec3(.26, .36, .72) * uHouse.y * ao * f * (dye * max(dot(M, normalize(vec3(.86, .28, .42))), 0.) * 1.5 + nap * graze * .22) * smoothstep(-1.1, 1., vV.y / uC.y);
  /* The follow spot. */
  if (uSpot.w > .001) {
    float rr = length(vV.xy - uSpot.xy), k = smoothstep(uSpot.z, uSpot.z * .90, rr) * uSpot.w * (1.25 - .75 * rr * rr / (uSpot.z * uSpot.z));
    vec3 L = normalize(vec3(-.35, .55, 1.));
    float sh = mix(1., (.35 + .65 * ao), f);
    lit += vec3(1.5, 1.4, 1.22) * mix(.62, mix(1., .6, ink), uHouse.z) * k * sh * (dye * (.25 + .85 * max(dot(M, L), 0.)) + nap * f * graze * .35);
    vec3 H = normalize(L + V);
    lit += ink * uPen.y * k * mix(.45, 1., uHouse.z) * (vec3(1.) * pow(max(dot(I, H), 0.), 90.) * 1.6 + uLime * .22);
    /* What it spills. */
    lit += dye * vec3(1., .94, .82) * uSpot.w * .16 * exp(-max(rr - uSpot.z, 0.) * 2.2 / uC.y);
  }
  /* The hem is turned up twice and weighted. */
  float hem = smoothstep(1.045, 1.047, vU.y);
  lit *= 1. - f * .5 * hem;
  /* No alpha: it is in front of whatever happens to the picture. */
  o = vec4(lit, 0.);
}`;

/* ---- the air, and the glass at the front ---- */

export const TRI_V = `${HEAD}
out vec2 uv;
void main(){ uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;

export const AIR_F = `${HEAD}${FRAME}
uniform sampler2D uDepth; uniform sampler2DShadow uSpotMap; uniform mat4 uInv;
in vec2 uv; out vec4 o;
void main(){
  vec4 a = uInv * vec4(uv * 2. - 1., -1., 1.), b = uInv * vec4(uv * 2. - 1., texture(uDepth, uv).r * 2. - 1., 1.);
  vec3 ro = a.xyz / a.w, d = b.xyz / b.w - ro;
  float far = min(length(d), 22.); d = normalize(d);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  const int N = 18;
  float dt = far / float(N);
  vec3 s = vec3(0.);
  for (int i = 0; i < N; i++) {
    vec3 p = ro + d * dt * (float(i) + j);
    float t = uMisc.x;
    /* Smoke, slowly. */
    float n = .55 + .30 * sin(p.x * 1.1 + t * .23 + 1.7 * sin(p.y * .9 - t * .11)) * sin(p.z * .9 - t * .17) + .15 * sin(p.y * 3.1 + p.x * 2.3 + t * .4);
    float k = cone(uSpotP, uSpotD, uSpotC.w, p) * uSpotP.w;
    if (k > .001) {
      vec4 q = uSpotVP * vec4(p, 1.); vec3 m = q.xyz / q.w * .5 + .5;
      s += uSpotC.rgb * k * texture(uSpotMap, vec3(m.xy, m.z - .001)) * n * .55;
    }
    for (int g = 0; g < 2; g++) {
      vec3 l = p - uGelP[g].xyz; float r = dot(l, l);
      s += uGelC[g].rgb * cone(uGelP[g], uGelD[g], uGelC[g].w, p) * n * 9. / (3. + r) * .9;
    }
    vec2 l = vec2(p.y - .15, p.z - .05);
    s += uFoot.rgb * smoothstep(uFoot.w + .8, uFoot.w - .4, abs(p.x)) * .06 / (.10 + dot(l, l) * 1.5) * step(-.05, p.y);
    vec3 r = p - uIris.xyz;
    s += vec3(1., .07, .10) * uIris.w * .10 / (.5 + dot(r, r));
  }
  o = vec4(s * dt * .036, 1.);
}`;

/* The march is coarse and grainy, and grain in smoke looks like cloth. One wide
   look at it, at its own size, costs a twenty-fifth of doing it at the end. */
export const SOFT_F = `${HEAD}
uniform sampler2D uT; uniform vec2 uPx; in vec2 uv; out vec4 o;
void main(){ vec3 c = vec3(0.); for (int i = 0; i < 16; i++) c += texture(uT, uv + uPx * (vec2(i & 3, i >> 2) * 1.34 - 2.)).rgb; o = vec4(c * .0625, 1.); }`;

export const DOWN_F = `${HEAD}
uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst; in vec2 uv; out vec4 o;
vec3 s(vec2 d){ vec3 c = min(texture(uT, uv + d * uPx).rgb, 40.); return mix(c, c * smoothstep(.5, 1.8, max(c.r, max(c.g, c.b))) / (1. + max(c.r, max(c.g, c.b)) * .10), uFirst); }
void main(){ o = vec4((s(vec2(0)) * 4. + s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1))) / 8., 1.); }`;
export const UP_F = `${HEAD}
uniform sampler2D uT; uniform vec2 uPx; uniform float uK; in vec2 uv; out vec4 o;
void main(){
  vec3 c = (texture(uT, uv + vec2(-1,-1) * uPx).rgb + texture(uT, uv + vec2(1,-1) * uPx).rgb + texture(uT, uv + vec2(-1,1) * uPx).rgb + texture(uT, uv + vec2(1,1) * uPx).rgb) * 2.;
  c += texture(uT, uv + vec2(-2,0) * uPx).rgb + texture(uT, uv + vec2(2,0) * uPx).rgb + texture(uT, uv + vec2(0,-2) * uPx).rgb + texture(uT, uv + vec2(0,2) * uPx).rgb;
  o = vec4(c / 12. * uK, 1.);
}`;

export const LAST_F = `${HEAD}
uniform sampler2D uScene, uBloom, uAir; uniform vec2 uView;
uniform vec4 uFilm;   /* how much of a film it is, bloom, air, seed */
uniform vec4 uCut;    /* a point on his line, and its normal, in heights */
uniform vec4 uBlade;  /* how far along, how bright, how far apart, how cold */
in vec2 uv; out vec4 o;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 film(vec3 c){
  float m = max(c.r, max(c.g, c.b));
  c = mix(c, vec3(m), smoothstep(1.2, 9., m) * .55);
  return clamp(c * (c * 2.51 + .03) / (c * (c * 2.43 + .59) + .14), 0., 1.);
}
void main(){
  vec2 p = uv, a = vec2(uView.x / uView.y, 1.);
  float side = dot(p * a - uCut.xy, uCut.zw);
  float cloth = 0.;
  if (uBlade.w > 0.) {
    /* The picture is in two halves. The cloth coming down is not in it. */
    cloth = 1. - texture(uScene, uv).a;
    vec2 z = uv + sign(side) * vec2(uCut.w, -uCut.z) / a * uBlade.z;
    if (cloth < .5 && texture(uScene, z).a > .5) p = z;
  }
  vec3 c = texture(uScene, p).rgb;
  float k = uFilm.x;
  if (k > 0.) {
    c += texture(uAir, p).rgb * uFilm.z + texture(uBloom, p).rgb * uFilm.y;
    vec2 q = uv - .5;
    c = mix(c, film(c * 1.08) * (1. - dot(q, q) * .42 * k), k);
    float g = dot(c, vec3(.2126, .7152, .0722));
    c = mix(c, vec3(g) * vec3(.62, .74, 1.) * .74, uBlade.w * .62 * (1. - cloth));
  }
  if (uBlade.y > 0.) {
    /* Thin, thickest where it started, and gone at the far end. */
    float s = dot(p * a - uCut.xy, vec2(-uCut.w, uCut.z)), w = (1. - s * .45) * .0016;
    float b = smoothstep(uBlade.x, uBlade.x - .03, s) * step(-.02, s);
    c += b * uBlade.y * (1. - cloth) * (smoothstep(w, w * .3, abs(side)) * vec3(1.1, 1.15, 1.25) + .055 * exp(-abs(side) * 90.) * vec3(.5, .7, 1.));
  }
  c = max(c, 0.);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (h21(gl_FragCoord.xy + uFilm.w) - .5) / 160. * k;
  o = vec4(c, 1.);
}`;
