/**
 * THE LOOK OF THE SKILLS ROW. Words as cast glass.
 *
 * At rest a word is its own picture at its own pixels and nothing else, so
 * the first frame is the page. As it breaks loose it becomes a solid: a
 * block of coloured glass with the word printed on the front, seen through a
 * real perspective whose front plane is the page itself, which is what keeps
 * the type exactly 1:1 and sharp while everything behind it has depth.
 *
 * Glass is only ever a picture of what is behind it, so that is drawn first.
 *
 *   light   half-size, floating point. What each block lets through, thrown
 *           down and to the right of it: added to a dark page, multiplied
 *           out of a white one. It lands on the page and on the neighbours,
 *           which is how a red word tints a blue one.
 *   trail   quarter-size. The same light, left hanging where a block has just
 *           been going fast, and gone half a second later. A hundred words
 *           crossing a white page are a hundred flickers; with their colour
 *           still in the air between them they are one curtain coming down.
 *           Where two cross, the stronger wins, because red and green light
 *           averaged is mud.
 *   behind  the page, that light, any word still standing, and the back of
 *           every block with its word's shadow on it.
 *   front   each face bends the eye ray, splits it a little by colour, looks
 *           the result up in `behind`, and stains it by how much glass it
 *           crossed. Light goes in at the top left and gathers at the far
 *           edge, the way it does in anything cast.
 *
 * The type is painted last and never refracted. White type needs a face no
 * brighter than 18% to be read at 4.5:1 and dark type one no darker, so the
 * middle of a face is held to that and only its edges are let go.
 */
import { carded, coarser, fitting, Lull, snug } from "@/scripts/gl-rig";
import { letGo } from "@/scripts/let-go";

/** How long a block's light hangs in the air behind it, in seconds. */
export const TRAIL = 0.6;

const LIB = `
uniform vec2 uRes; uniform vec2 uEye; uniform float uFar; uniform vec2 uShake;
vec2 seen(vec2 p, float z){ return uEye + (p + uShake - uEye) * uFar / (uFar + z); }
vec4 place(vec2 p, float z){
  float k = (uFar + z) / uFar;
  vec2 q = seen(p, z);
  vec2 n = vec2(q.x / uRes.x * 2. - 1., 1. - q.y / uRes.y * 2.);
  return vec4(n * k, (z / 200. - .5) * k, k);
}`;

const BOX_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aSize;
layout(location=2) in vec4 aTint; layout(location=3) in vec4 aTile;
${LIB}
flat out vec4 vSize; flat out vec4 vTint; flat out vec2 vRot; flat out vec3 vN;
flat out vec4 vTile; out vec2 vP; out float vZ; out vec2 vW;
const vec2 Q[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
void main(){
  int f = gl_VertexID / 6; vec2 q = Q[gl_VertexID % 6];
  vec2 he = aSize.xy; float D = aSize.z; vec2 p; float z; vec3 n;
  if (f == 0) { p = q * he; z = 0.; n = vec3(0,0,1); }
  else {
    z = (q.y * .5 + .5) * D;
    if (f == 1) { p = vec2(q.x * he.x, -he.y); n = vec3(0,-1,0); }
    else if (f == 2) { p = vec2(q.x * he.x, he.y); n = vec3(0,1,0); }
    else if (f == 3) { p = vec2(-he.x, q.x * he.y); n = vec3(-1,0,0); }
    else { p = vec2(he.x, q.x * he.y); n = vec3(1,0,0); }
  }
  vec2 w = aAt.xy + vec2(aAt.z * p.x - aAt.w * p.y, aAt.w * p.x + aAt.z * p.y);
  vSize = aSize; vTint = aTint; vRot = aAt.zw; vN = n; vTile = aTile;
  vP = p; vZ = z; vW = w;
  gl_Position = aSize.w < .004 ? vec4(2,2,2,1) : place(w, z);
}`;

/* What the front and the back of a block have in common. */
const GLASS = `
uniform float uDark; uniform vec3 uPage;
uniform sampler2D uAtlas; uniform vec2 uAtlasSize; uniform float uDpr;
flat in vec4 vSize; flat in vec4 vTint; flat in vec2 vRot; flat in vec4 vTile;
in vec2 vP; in vec2 vW;
const vec3 LUM = vec3(.2126, .7152, .0722);
vec2 rot(vec2 v){ return vec2(vRot.x*v.x - vRot.y*v.y, vRot.y*v.x + vRot.x*v.y); }
vec2 unrot(vec2 v){ return vec2(vRot.x*v.x + vRot.y*v.y, -vRot.y*v.x + vRot.x*v.y); }
float ink(vec2 p){
  vec2 uv = (vTile.xy + (p - vTile.zw) * uDpr) / uAtlasSize;
  vec2 e = 1.5 * uDpr / uAtlasSize;
  return (texture(uAtlas, uv).a * 2. + texture(uAtlas, uv + vec2(e.x,0)).a + texture(uAtlas, uv - vec2(e.x,0)).a
    + texture(uAtlas, uv + vec2(0,e.y)).a + texture(uAtlas, uv - vec2(0,e.y)).a) / 6.;
}
/* What is left of white after some thickness of this glass. */
vec3 stain(vec3 C, float thick){ return pow(clamp(C, .015, 1.), vec3(thick)); }
/* How far the light has come through the block to here, and how far it still
   has to go: x from the edge it entered by, y to the one it leaves by. */
vec2 crossed(vec2 p, vec2 he){
  vec2 l = unrot(normalize(vec2(.46, .89)));
  l = sign(l) * max(abs(l), vec2(1e-3));
  vec2 i = (sign(l) * he + p) / l, o = (sign(l) * he - p) / l;
  return max(vec2(min(i.x, i.y), min(o.x, o.y)), 0.);
}`;

/* The far side of a block, on its own plane, for the fronts to look at. */
const BACK_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aSize;
layout(location=2) in vec4 aTint; layout(location=3) in vec4 aTile;
${LIB}
flat out vec4 vSize; flat out vec4 vTint; flat out vec2 vRot; flat out vec4 vTile; out vec2 vP; out vec2 vW;
const vec2 Q[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
void main(){
  vec2 p = Q[gl_VertexID] * aSize.xy;
  vec2 w = aAt.xy + vec2(aAt.z * p.x - aAt.w * p.y, aAt.w * p.x + aAt.z * p.y);
  vSize = aSize; vTint = aTint; vRot = aAt.zw; vTile = aTile; vP = p; vW = w;
  gl_Position = place(w, aSize.z);
}`;
const BACK_F = `#version 300 es
precision highp float;
${GLASS}
out vec4 o;
void main(){
  vec2 he = vSize.xy; vec3 C = vTint.rgb; float own = vTint.a;
  vec2 q = he - abs(vP); float e = min(q.x, q.y);
  vec2 x = crossed(vP, he); float t = x.x / (x.x + x.y + .01);
  float line = exp(-e / 1.1);
  float shade = 1. - mix(.22, .72, uDark) * ink(vP + unrot(vec2(-2.5, -4.)));
  vec3 c;
  if (uDark > .5) {
    c = C * (.05 + .55 * t * t + 1.8 * exp(-x.y / 3.) + .6 * line) * shade + C * own * .8 * shade;
    c = 1. - exp(-c * 1.3);
  } else {
    c = stain(C, (.34 + .34 * (1. - t) + .8 * line) * (1. - .5 * own)) * shade;
    c = mix(c, stain(C, .12), .7 * exp(-x.y / 4.) * shade);
  }
  o = vec4(pow(max(c, 0.), vec3(1. / 2.2)), 1.) * vSize.w;
}`;

const BOX_F = `#version 300 es
precision highp float;
${LIB}
${GLASS}
flat in vec3 vN; in float vZ;
uniform vec3 uLamp; uniform vec3 uLampC; uniform sampler2D uBack; uniform sampler2D uLight;
out vec4 o;
vec2 uvOf(vec2 p, float z){ vec2 q = seen(p, z); return vec2(q.x / uRes.x, 1. - q.y / uRes.y); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
vec3 shed(vec2 p){ return texture(uLight, uvOf(p, 0.)).rgb; }
/* Three eyes a little apart: glass does not bend every colour the same. */
vec3 behind(vec2 p, vec2 split, float z){
  return lin(vec3(texture(uBack, uvOf(p - split, z)).r, texture(uBack, uvOf(p, z)).g, texture(uBack, uvOf(p + split, z)).b));
}
/* A window up and to the left, and a dim room. */
float room(vec3 r){
  float up = -r.y * .82 - r.x * .42;
  float pane = smoothstep(.30, .42, up) * (1. - smoothstep(.80, .92, up));
  return .05 + .25 * smoothstep(-.2, .9, up) + 1.5 * pane;
}
const vec3 L = vec3(-.42, -.72, .55);
void main(){
  vec2 he = vSize.xy; float D = vSize.z; float solid = vSize.w; vec3 C = vTint.rgb; float own = vTint.a;
  vec3 V = normalize(vec3(uEye - vW, uFar + vZ));
  vec3 col;
  vec2 toLamp = uLamp.xy - vW; float far = length(toLamp); toLamp /= max(far, 1.);
  vec3 lamp = uLampC * uLamp.z * (1. - own) / (1. + far * far / 14000.);
  if (vN.z > .5) {
    vec2 q = he - abs(vP); float e = min(q.x, q.y);
    vec2 lean = sign(vP) * exp(-q / 2.7) * 1.3;
    vec2 belly = vP / he; belly *= belly * belly * vec2(.10, .20);
    vec3 n = normalize(vec3(rot(lean + belly), 1.));
    vec3 T = refract(-V, n, .66);
    float len = D / max(-T.z, .3);
    vec2 at = vW + T.xy * len;
    vec2 loc = vP + unrot(T.xy) * len;
    vec2 over = abs(loc) - he;
    float wall = smoothstep(-.6, .6, max(over.x, over.y));
    /* A ray that meets a side from inside is mostly thrown back in. */
    vec2 fold = sign(loc) * (he - abs(he - abs(loc)));
    vec2 split = rot(lean) * 2.6 + T.xy * len * .11;
    vec3 thru = behind(at, split, D);
    vec3 back = behind(vW + rot(fold - vP), split, D);
    vec3 bg = mix(thru, mix(back, thru, mix(.30, .5, uDark)), wall);
    vec2 x = crossed(vP, he); float t = x.x / (x.x + x.y + .01);
    float glass = len / D * .5 + wall * .5 + (1. - exp(-x.x / 30.)) * .5;
    vec2 side = rot(lean);
    vec3 near = shed(vW + normalize(side + 1e-4) * 7.);
    float edge = exp(-e / 4.5);
    float rim = exp(-e / .8);
    float fres = .03 + .97 * pow(1. - clamp(dot(n, V), 0., 1.), 4.);
    float win = room(reflect(-V, n));
    float up = clamp(dot(normalize(side + vec2(0, -1e-3)), normalize(L.xy)), 0., 1.);
    if (uDark > .5) {
      col = bg * stain(C, .22 * glass) * 1.1;
      col += C * (.020 + .22 * t * t * t + 2.6 * exp(-x.y / 1.9));
      col += near * near * (C * .9 + .30) * edge * 2.2;
      col += C * own * (.62 + .5 * t);
      float face = .30 + 1.6 * edge * max(0., dot(normalize(side + 1e-4), toLamp));
      col += lamp * (C * 1.5 + .10) * face;
      col = 1. - exp(-col * 1.25);
    } else {
      col = bg * stain(C, (.10 * glass + .55 * exp(-e / 2.6)) * (1. - .55 * own));
      col = mix(col, stain(C, .10), .75 * exp(-x.y / 2.6) + .18 * t * t);
      col *= exp(-near * edge * .7);
    }
    /* The type has to be read: hold the middle, let the edges go, except
       where a letter reaches down into one. */
    float print = min(1., ink(vP) * 3.);
    float y = dot(col, LUM), inner = max(smoothstep(1.4, 5., e), print);
    if (uDark > .5 && own < .5) {
      float cap = mix(1.3, .175, inner);
      col *= min(1., (y < cap * .6 ? y : cap - cap * .4 * exp(-(y - cap * .6) / (cap * .4))) / max(y, 1e-4));
      /* Held down it goes grey before it goes dark, so its colour is put back
         at the same lightness. */
      col = max(vec3(0), mix(vec3(dot(col, LUM)), col, 1.45));
    } else {
      float need = .30 * inner;
      col += max(0., need - y) * (1. - col);
    }
    col += win * fres * mix(.6, 1.0, uDark) * (1. - .8 * print);
    col += (1. - print) * rim * up * mix(.55, .75, uDark) * mix(vec3(1), C, .25);
    col = mix(col, col * mix(.55, .35, uDark), rim * (1. - up) * .5);
  } else {
    vec3 n = vec3(rot(vN.xy), 0.);
    float nl = max(0., dot(n.xy, normalize(L.xy)));
    float dz = vZ / max(D, .01);
    vec2 bend = n.xy * (3. + 5. * dz) - V.xy * 6.;
    vec3 bg = behind(vW - bend, n.xy * 1.2, vZ);
    float front = exp(-vZ / .9), tail = exp(-(D - vZ) / 1.2);
    float fr = pow(1. - abs(dot(n, V)), 3.);
    vec3 near = shed(vW + n.xy * 6.);
    if (uDark > .5) {
      col = bg * stain(C, .25) * .7;
      col += C * (.10 + .80 * nl) * mix(.34, 1., dz * dz) + C * tail * (.5 + 1.0 * nl);
      col += near * near * (C * .8 + .30) * 1.2;
      col += C * own * (.75 - .3 * dz);
      col += lamp * (C * 1.6 + .12) * (.2 + 1.3 * max(0., dot(n.xy, toLamp)));
      col = 1. - exp(-col * 1.25);
      col += (vec3(.45) + C * .55) * front * (.25 + .75 * nl);
      col += vec3(.10) * fr * nl;
    } else {
      col = mix(bg, vec3(1), .25) * stain(C, (.22 + .55 * dz * dz + .30 * (1. - nl)) * (1. - .5 * own));
      col *= exp(-near * .45);
      col = mix(col, vec3(1), front * (.2 + .55 * nl));
      col *= stain(C, tail * .5);
      col += vec3(.18) * fr * nl;
    }
  }
  col = pow(clamp(col, 0., 1.), vec3(1. / 2.2));
  o = vec4(col * solid, solid);
}`;

/* The light, landing on the page. On a dark page it is added,
   with as much alpha as it has colour: added at none, the browser drops it,
   and the dark page never saw any of this. On a white one
   it is what is left after the glass took its share: written as paint, so
   that where nothing fell the canvas stays clear and the page shows. */
const POOL_V = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; vUv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const POOL_F = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uLight; uniform sampler2D uTrail; uniform float uDark; uniform vec3 uPage;
out vec4 o;
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))) - .5; }
void main(){
  vec4 s = texture(uTrail, vUv);
  float k = min(1., pow(s.a * 5., .25));
  vec3 l = texture(uLight, vUv).rgb * (1. - .75 * k) + s.rgb / max(s.a, 1e-7) * k;
  float any = step(.0015, max(l.r, max(l.g, l.b))), g = grain(gl_FragCoord.xy) / 255. * any;
  if (uDark > .5) { vec3 c = max(1. - exp(-l * 2.) + g, 0.); o = vec4(c, max(c.r, max(c.g, c.b))); return; }
  vec3 t = exp(-l) + g * any; float w = min(t.r, min(t.g, t.b));
  o = any * vec4(uPage * max(t - w, 0.), 1. - w);
}`;

const TEXT_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aTile;
layout(location=2) in vec4 aBox; layout(location=3) in vec4 aLook;
${LIB}
uniform vec2 uAtlasSize; uniform float uDpr;
out vec2 vUv; out float vX; flat out vec4 vLook; flat out float vOn;
const vec2 Q[6] = vec2[6](vec2(0,0),vec2(1,0),vec2(1,1),vec2(0,0),vec2(1,1),vec2(0,1));
void main(){
  vec2 q = Q[gl_VertexID]; vec2 p = aBox.xy + q * aTile.zw / uDpr;
  vec2 w = aAt.xy + vec2(aAt.z * p.x - aAt.w * p.y, aAt.w * p.x + aAt.z * p.y);
  vUv = (aTile.xy + q * aTile.zw) / uAtlasSize; vX = p.x; vLook = vec4(aLook.x, aBox.zw, aLook.y); vOn = aLook.z;
  gl_Position = place(w, 0.);
}`;
/* aLook: solid, alpha, dark ink. aBox.zw: the selected span, in the word's own x. */
const TEXT_F = `#version 300 es
precision highp float;
in vec2 vUv; in float vX; flat in vec4 vLook; flat in float vOn; uniform sampler2D uAtlas; uniform vec3 uInk; uniform vec3 uOn;
out vec4 o;
void main(){
  vec4 t = texture(uAtlas, vUv);
  vec4 c = mix(t, vec4(mix(uInk, uOn, vOn) * t.a, t.a), vLook.x);
  if (vX >= vLook.y && vX < vLook.z) c = vec4(uOn * t.a, t.a);
  o = c * vLook.w;
}`;

const SOFT_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aSize; layout(location=2) in vec4 aCol;
${LIB}
out vec2 vP; flat out vec4 vSize; flat out vec4 vCol;
const vec2 Q[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
void main(){
  vec2 p = Q[gl_VertexID] * (aSize.xy + aSize.z * 2.6);
  vec2 w = aAt.xy + vec2(aAt.z * p.x - aAt.w * p.y, aAt.w * p.x + aAt.z * p.y);
  vP = p; vSize = aSize; vCol = aCol; gl_Position = place(w, 0.);
}`;
/* A box blurred by a gaussian, in closed form. aSize: half extents, sigma,
   how much of it is light (added) rather than paint. */
const BLUR = `
in vec2 vP; flat in vec4 vSize; flat in vec4 vCol; out vec4 o;
vec2 erf2(vec2 x){ vec2 s = sign(x), a = abs(x); x = 1. + (.278393 + (.230389 + .078108 * a * a) * a) * a; x *= x; return s - s / (x * x); }
float blur(){
  if (vSize.z <= .01) return 1.;
  vec2 a = erf2((vP + vSize.xy) / (vSize.z * 1.4142)) - erf2((vP - vSize.xy) / (vSize.z * 1.4142));
  return a.x * a.y * .25;
}`;
const SOFT_F = `#version 300 es
precision highp float;
${BLUR}
void main(){
  float al = vCol.a * blur();
  vec3 c = vCol.rgb * al;
  o = vec4(c, al * (1. - vSize.w) + max(c.r, max(c.g, c.b)) * vSize.w);
}`;

/* One place a block has been. aSize: half extents, when, how strongly. It
   spreads as it goes. Weighed by its fourth power, a sum is nearly a
   maximum, and the colour that comes with it is nearly the winner's. */
const TRAIL_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aSize; layout(location=2) in vec4 aCol;
${LIB}
uniform float uNow;
out vec2 vP; flat out vec4 vSize; flat out vec4 vCol;
const vec2 Q[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
void main(){
  float age = (uNow - aSize.z) / ${TRAIL.toFixed(2)};
  float blur = mix(7., 18., age);
  vec2 p = Q[gl_VertexID] * (aSize.xy + blur * 2.6);
  vec2 w = aAt.xy + vec2(aAt.z * p.x - aAt.w * p.y, aAt.w * p.x + aAt.z * p.y);
  vP = p; vSize = vec4(aSize.xy, blur, 1.); vCol = vec4(aCol.rgb, aSize.w * (1. - smoothstep(.1, 1., age)));
  gl_Position = age >= 1. ? vec4(2,2,2,1) : place(w, 0.);
}`;
const TRAIL_F = `#version 300 es
precision highp float;
${BLUR}
void main(){ float k = vCol.a * blur(); k *= k; k *= k * .2; o = vec4(vCol.rgb * k, k); }`;

export const BOX = 16;
export const TEXT = 16;
export const SOFT = 12;

/** A growable stream of instances. */
export class Stream {
  data: Float32Array;
  n = 0;
  constructor(
    readonly stride: number,
    cap: number,
  ) {
    this.data = new Float32Array(stride * cap);
  }
  clear(): void {
    this.n = 0;
  }
  push(...v: number[]): void {
    const at = this.n * this.stride;
    if (at + this.stride > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data.set(v, at);
    this.n++;
  }
}

export interface Frame {
  /** What each block lets through: light on dark, what it keeps on white. */
  under: Stream;
  /** Where the fast ones have been: a ring, aged by the shader. */
  trail: Stream;
  now: number;
  marks: Stream;
  boxes: Stream;
  /** Words still on the page: a block falling past bends them. */
  flat: Stream;
  text: Stream;
  over: Stream;
  top: Stream;
  lamp: [number, number, number];
  shake: [number, number];
}

export interface View {
  /** False if the card was given a rest and this one was left out. */
  draw(f: Frame): boolean;
  size(w: number, h: number, dpr: number): void;
  /** This card can't keep up: fewer pixels, off the same atlas. */
  coarser(): void;
  drop(): void;
}

const SOURCES = {
  box: [BOX_V, BOX_F],
  text: [TEXT_V, TEXT_F],
  softp: [SOFT_V, SOFT_F],
  rear: [BACK_V, BACK_F],
  pool: [POOL_V, POOL_F],
  tail: [TRAIL_V, TRAIL_F],
} as const;

/** A context with its shaders built. */
export interface Kiln {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  progs: Record<keyof typeof SOURCES, WebGLProgram>;
  /** Without it the light comes in 256 steps, and a wide glow shows them. */
  fine: boolean;
}

/** A busy card can be done and not get round to saying so for seconds. After
 * this long, ask. */
const PATIENCE_MS = 900;

/** As sharp as the screen, up to where nobody can tell. */
export const sharp = (): number => Math.min(devicePixelRatio || 1, 3);

/**
 * Light it. Every question put to the card is answered in its own time, and
 * the page stands still until it is: on a busy laptop the dozen this needs
 * came to well over a second. So the shaders build on the driver's thread
 * while the page carries on, and it has a turn between one question and the
 * next. A reader who has left by then never sees it.
 * Undefined means it was called off, null that this browser can't.
 */
export async function light(
  wanted: () => boolean,
): Promise<Kiln | null | undefined> {
  const canvas = document.createElement("canvas");
  /* Its size first: changing it later is another long question. */
  const d = fitting(innerWidth, innerHeight);
  snug(canvas, innerWidth * d, innerHeight * d);
  const gl = carded(canvas, {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: true,
    preserveDrawingBuffer: import.meta.env.DEV,
  });
  if (!gl) return null;
  const turn = async (): Promise<boolean> => {
    await new Promise((r) => setTimeout(r, 8));
    return wanted();
  };
  let lit = false;
  try {
    if (!(await turn())) return undefined;
    /* Asked for before anything is linked, or it cannot answer for it. */
    const later = gl.getExtension("KHR_parallel_shader_compile");
    if (!(await turn())) return undefined;
    const fine = !!gl.getExtension("EXT_color_buffer_float");

    const build = ([v, f]: readonly [string, string]): WebGLProgram => {
      const p = gl.createProgram();
      for (const [type, src] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ] as const) {
        const s = gl.createShader(type);
        if (!s) continue;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
        gl.deleteShader(s);
      }
      gl.linkProgram(p);
      return p;
    };
    const progs = {
      box: build(SOURCES.box),
      text: build(SOURCES.text),
      softp: build(SOURCES.softp),
      rear: build(SOURCES.rear),
      pool: build(SOURCES.pool),
      tail: build(SOURCES.tail),
    };
    /* Nothing else sends it: this canvas is not on the page yet. */
    gl.flush();
    const by = performance.now() + PATIENCE_MS;
    const all = Object.values(progs);
    const built = (): boolean =>
      !later ||
      gl.isContextLost() ||
      performance.now() > by ||
      all.every((p) => gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR));
    do if (!(await turn())) return undefined;
    while (!built());
    for (const p of all) {
      if (gl.getProgramParameter(p, gl.LINK_STATUS)) continue;
      if (import.meta.env.DEV)
        console.error(
          gl.getProgramInfoLog(p),
          gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)),
        );
      return null;
    }
    lit = true;
    return { canvas, gl, progs, fine };
  } finally {
    if (!lit) letGo(gl);
  }
}

export function view(
  kiln: Kiln,
  atlas: HTMLCanvasElement,
  dpr: number,
  o: {
    dark: boolean;
    ink: number[];
    on: number[];
    lamp: number[];
    page: number[];
  },
): View {
  const { canvas, gl, fine } = kiln;
  const lull = new Lull(gl);
  const { box, text, softp, rear, pool, tail } = kiln.progs;

  const smooth = (unit: number): WebGLTexture => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  smooth(0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  const behind = smooth(1);
  const light = smooth(2);
  const trail = smooth(3);
  const intoBehind = gl.createFramebuffer();
  const intoLight = gl.createFramebuffer();
  const intoTrail = gl.createFramebuffer();
  let lw = 1;
  let lh = 1;
  let tw = 1;
  let th = 1;

  const buf = gl.createBuffer();
  const vao = (stride: number): WebGLVertexArrayObject => {
    const a = gl.createVertexArray();
    gl.bindVertexArray(a);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < stride / 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    return a;
  };
  const wide = vao(16);
  const slim = vao(12);
  let w = 1;
  let h = 1;

  const u = (p: WebGLProgram, n: string): WebGLUniformLocation | null =>
    gl.getUniformLocation(p, n);
  const locs = new Map<
    WebGLProgram,
    Record<string, WebGLUniformLocation | null>
  >();
  for (const p of [box, text, softp, rear, pool, tail]) {
    const r: Record<string, WebGLUniformLocation | null> = {};
    for (const n of [
      "uRes",
      "uEye",
      "uFar",
      "uShake",
      "uDark",
      "uLamp",
      "uLampC",
      "uAtlasSize",
      "uDpr",
      "uInk",
      "uOn",
      "uPage",
      "uAtlas",
      "uBack",
      "uLight",
      "uTrail",
      "uNow",
    ])
      r[n] = u(p, n);
    locs.set(p, r);
  }
  const use = (p: WebGLProgram, f: Frame): void => {
    gl.useProgram(p);
    const l = locs.get(p) ?? {};
    gl.uniform2f(l.uRes, w, h);
    gl.uniform2f(l.uEye, w / 2, h * 0.3);
    gl.uniform1f(l.uFar, 760);
    gl.uniform2f(l.uShake, f.shake[0], f.shake[1]);
    gl.uniform1f(l.uDark, o.dark ? 1 : 0);
    gl.uniform3f(l.uLamp, ...f.lamp);
    gl.uniform3f(l.uLampC, o.lamp[0], o.lamp[1], o.lamp[2]);
    gl.uniform2f(l.uAtlasSize, atlas.width, atlas.height);
    gl.uniform1f(l.uDpr, dpr);
    gl.uniform3f(l.uInk, o.ink[0], o.ink[1], o.ink[2]);
    gl.uniform3f(l.uOn, o.on[0], o.on[1], o.on[2]);
    gl.uniform3f(l.uPage, o.page[0], o.page[1], o.page[2]);
    gl.uniform1i(l.uAtlas, 0);
    gl.uniform1i(l.uBack, 1);
    gl.uniform1i(l.uLight, 2);
    gl.uniform1i(l.uTrail, 3);
    gl.uniform1f(l.uNow, f.now);
  };
  const run = (
    p: WebGLProgram,
    s: Stream,
    f: Frame,
    verts: number,
    depth: boolean,
  ): void => {
    if (!s.n) return;
    use(p, f);
    gl.bindVertexArray(s.stride === 16 ? wide : slim);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      s.data.subarray(0, s.n * s.stride),
      gl.STREAM_DRAW,
    );
    if (depth) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, verts, s.n);
  };

  const wash = (f: Frame): void => {
    use(pool, f);
    gl.bindVertexArray(slim);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const into = (b: WebGLFramebuffer | null, x: number, y: number): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, b);
    gl.viewport(0, 0, x, y);
  };

  return {
    size(cw, ch, d) {
      w = cw;
      h = ch;
      const [x, y] = [Math.round(cw * d), Math.round(ch * d)];
      if (canvas.width !== x) canvas.width = x;
      if (canvas.height !== y) canvas.height = y;
      lw = Math.ceil(cw / 2);
      lh = Math.ceil(ch / 2);
      tw = Math.ceil(cw / 4);
      th = Math.ceil(ch / 4);
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        canvas.width,
        canvas.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      const deep = fine ? gl.RGBA16F : gl.RGBA8;
      gl.activeTexture(gl.TEXTURE2);
      gl.texStorage2D(gl.TEXTURE_2D, 1, deep, lw, lh);
      gl.activeTexture(gl.TEXTURE3);
      gl.texStorage2D(gl.TEXTURE_2D, 1, deep, tw, th);
      for (const [b, t] of [
        [intoBehind, behind],
        [intoLight, light],
        [intoTrail, trail],
      ] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          t,
          0,
        );
      }
      into(null, canvas.width, canvas.height);
    },
    coarser() {
      const now = canvas.width / w;
      const k = coarser(now);
      /* Nothing left to give, and a canvas told its own size starts over. */
      if (k > now * 0.99) return;
      lull.first(() => {
        canvas.width = Math.round(w * k);
        canvas.height = Math.round(h * k);
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          canvas.width,
          canvas.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
        into(null, canvas.width, canvas.height);
      });
    },
    draw(f) {
      if (lull.on) return false;
      const glass = f.boxes.n > 0;
      gl.enable(gl.BLEND);
      if (glass) {
        into(intoLight, lw, lh);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendFunc(gl.ONE, gl.ONE);
        run(softp, f.under, f, 6, false);
        into(intoTrail, tw, th);
        gl.clear(gl.COLOR_BUFFER_BIT);
        run(tail, f.trail, f, 6, false);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        into(intoBehind, canvas.width, canvas.height);
        gl.clearColor(o.page[0], o.page[1], o.page[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        wash(f);
        run(text, f.flat, f, 6, false);
        run(rear, f.boxes, f, 6, false);
        into(null, canvas.width, canvas.height);
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (glass) wash(f);
      run(softp, f.marks, f, 6, false);
      run(text, f.flat, f, 6, false);
      run(box, f.boxes, f, 30, true);
      run(text, f.text, f, 6, false);
      run(softp, f.over, f, 6, false);
      run(text, f.top, f, 6, false);
      return true;
    },
    drop() {
      letGo(gl);
    },
  };
}
