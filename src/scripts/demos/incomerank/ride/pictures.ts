/**
 * pictures.ts: everybody who is a little way off. Fifty pixels of somebody are worth a good likeness and two triangles, not
 * a hundred triangles of their own. So once the people are here, each kind of evening has its picture taken from every side,
 * on the visitor's own GPU, a few a frame. What is kept isn't colours: it is what of them is there, which way it faces, and how
 * much sky and lamp get to it, so every figure still wears its own clothes and is lit by the same evening as the bodies are.
 */
import { HEAD, AIR, DATA } from "./shaders";
import { BODY_F, BODY_V, HELLO_V as HELLO } from "./body";
import { CHILD, PEOPLE, SCALE } from "./cast";
import { ACCENTS, WEAVE } from "./wear";
import type { Unpacked } from "./unpack";

/* ── from which sides ── */
/** Rings of them, from straight above to straight below, in degrees. The ride looks down on people far more than up at them, so there are more above. One side at the top, four in the next ring, then eight, twelve, eight, four and one */
export const RINGS = [90, 64, 38, 12, -16, -50, -90];
const LAST = RINGS.length - 1,
  HALF = LAST / 2,
  each = (ring: number) => Math.min(ring, LAST - ring),
  FIRST = RINGS.map((_, r) => {
    let n = 0;
    for (let i = 0; i < r; i++) n += Math.max(1, 4 * each(i));
    return n;
  });
/** where you are for each of them, seen from the middle of them: their left, up, and ahead */
export const SIDES: number[][] = RINGS.flatMap((e, ring) =>
  Array.from({ length: Math.max(1, 4 * each(ring)) }, (_, k) => {
    const a = ((k / Math.max(1, each(ring))) * Math.PI) / 2,
      c = each(ring) ? Math.cos((e * Math.PI) / 180) : 1e-4,
      l = Math.hypot(c, Math.sin((e * Math.PI) / 180));
    return [
      (Math.sin(a) * c) / l,
      Math.sin((e * Math.PI) / 180) / l,
      (Math.cos(a) * c) / l,
    ];
  }),
);
/** right and up in the picture that is taken from there. The shader works out the same two */
export const flatOf = ([x, y, z]: number[]) => {
  const l = Math.hypot(x, z),
    X = [z / l, 0, -x / l];
  return { X, Y: [y * X[2], z * X[0] - x * X[2], -y * X[0]] };
};
/** the three sides nearest to a way of looking at somebody, and how much of each. It never jumps, however you go round them. The shader's is below, and this one is for the tests */
export function sidesOf(d: number[]): { who: number[]; much: number[] } {
  const e = (Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI;
  let j = 0;
  while (j < LAST - 1 && e < RINGS[j + 1]) j++;
  const r = j + (RINGS[j] - e) / (RINGS[j] - RINGS[j + 1]);
  let a = (Math.atan2(d[0], d[2]) / Math.PI) * 2;
  if (a < 0) a += 4;
  const q = Math.min(3, Math.floor(a)),
    low = r > HALF,
    s = low ? LAST - r : r,
    i = Math.min(HALF - 1, Math.floor(s)),
    f = s - i,
    along = s * (a - q),
    k = Math.min(i, Math.floor(along)),
    g = along - k;
  const at = (ring: number, n: number) =>
    FIRST[low ? LAST - ring : ring] + (ring ? (q * ring + n) % (4 * ring) : 0);
  return g <= f
    ? {
        who: [at(i, k), at(i + 1, k), at(i + 1, k + 1)],
        much: [1 - f, f - g, g],
      }
    : {
        who: [at(i, k), at(i, k + 1), at(i + 1, k + 1)],
        much: [1 - g, g - f, f],
      };
}

/* ── how big, and where they go ── */
/** pixels to a metre in the finest of them, and three smaller sizes after it, each half the one before */
export const FINEST = 56,
  SIZES = 4;
/** the most memory all of it may take. A phone has to manage too */
export const ROOM = 32 << 20;
/** the level of detail that sits for it: nobody could tell it from a finer one at this size, and it comes with the first file */
const SITTER = 2;
/** the paper each is taken on, before it is shrunk */
const PAPER = 512;

/** who is where: x y w h in pixels of the finest, and where the corner of that is, metres from the middle of them; and half of what they really take up of it */
export interface Plan {
  w: number;
  h: number;
  fine: number;
  cells: Int32Array;
  from: Float32Array;
  half: Float32Array;
  deep: Float32Array;
  bytes: number;
}
/** how far everybody reaches, seen from every side: left, down, away from you, and then right, up, and toward you. One kind of evening a step */
export const REACH = 6;
export function* reaches(
  u: Unpacked,
  kinds: number[],
  out: Float32Array,
): Generator<void> {
  const dv = new DataView(
      u.corners.buffer,
      u.corners.byteOffset,
      u.corners.byteLength,
    ),
    axes = SIDES.map(flatOf),
    N = SIDES.length;
  for (const k of kinds) {
    const l = u.levels.find((q) => q.who === k && q.level === SITTER)!,
      ids = new Set<number>();
    for (let i = l.at; i < l.at + l.count; i++) ids.add(u.index[i]);
    const y0 = PEOPLE[k].round.y,
      p = new Float32Array(ids.size * 3);
    let n = 0;
    for (const i of ids) {
      const o = i * u.stride;
      p[n++] = (dv.getInt16(o, true) / 32767) * SCALE;
      p[n++] = (dv.getInt16(o + 2, true) / 32767) * SCALE - y0;
      p[n++] = (dv.getInt16(o + 4, true) / 32767) * SCALE;
    }
    for (let s = 0; s < N; s++) {
      const { X, Y } = axes[s],
        Z = SIDES[s];
      let a = 9,
        b = 9,
        c = 9,
        d = -9,
        e = -9,
        f = -9;
      for (let i = 0; i < n; i += 3) {
        const x = p[i] * X[0] + p[i + 2] * X[2],
          y = p[i] * Y[0] + p[i + 1] * Y[1] + p[i + 2] * Y[2],
          z = p[i] * Z[0] + p[i + 1] * Z[1] + p[i + 2] * Z[2];
        if (x < a) a = x;
        if (x > d) d = x;
        if (y < b) b = y;
        if (y > e) e = y;
        if (z < c) c = z;
        if (z > f) f = z;
      }
      out.set([a, b, c, d, e, f], (k * N + s) * REACH);
    }
    yield;
  }
}
/** a place for each, tallest first, in rows. Everything starts and ends on an eighth pixel, so that it does in the smaller sizes too */
export function plan(
  kinds: number[],
  reach: Float32Array,
  widest: number,
  most = ROOM,
): Plan {
  const N = SIDES.length,
    w = Math.min(4096, widest),
    E = 1 << (SIZES - 1),
    all = kinds.flatMap((k) => SIDES.map((_, s) => k * N + s)),
    cells = new Int32Array((reach.length / REACH) * 4),
    from = new Float32Array((reach.length / REACH) * 2),
    deep = new Float32Array((reach.length / REACH) * 2),
    half = new Float32Array((reach.length / REACH) * 2);
  for (const c of all) {
    deep[c * 2] = reach[c * REACH + 2];
    deep[c * 2 + 1] = reach[c * REACH + 5];
  }
  for (let fine = FINEST; ; fine *= 0.97) {
    for (const c of all)
      for (let q = 0; q < 2; q++) {
        const a = reach[c * REACH + q],
          b = reach[c * REACH + 3 + q],
          n = Math.ceil(((b - a) * fine + 2) / E) * E;
        half[c * 2 + q] = (b - a) / 2;
        cells[c * 4 + 2 + q] = n;
        from[c * 2 + q] = (a + b) / 2 - n / 2 / fine;
      }
    all.sort((a, b) => cells[b * 4 + 3] - cells[a * 4 + 3]);
    let x = 0,
      y = 0,
      row = 0;
    for (const c of all) {
      if (x + cells[c * 4 + 2] > w) {
        x = 0;
        y += row;
        row = 0;
      }
      cells[c * 4] = x;
      cells[c * 4 + 1] = y;
      x += cells[c * 4 + 2];
      row = Math.max(row, cells[c * 4 + 3]);
    }
    const h = y + row;
    let bytes = (N + 2) * 64 * 16;
    for (let l = 0; l < SIZES; l++) bytes += (w >> l) * (h >> l) * 4;
    if (bytes <= most && h <= widest)
      return { w, h, fine, cells, from, half, deep, bytes };
  }
}

/* ── taking one ── */
const cut = (s: string, from: string, to: string) => {
  const a = s.indexOf(from),
    b = s.lastIndexOf(to);
  if (a < 0 || b < a)
    throw new Error(`body.ts has changed: ${a < 0 ? from : to}`);
  return s.slice(a, b);
};
const but = (s: string, ...l: [string, string][]) => {
  for (const [a, b] of l) {
    if (!s.includes(a)) throw new Error(`body.ts has changed: ${a}`);
    s = s.split(a).join(b);
  }
  return s;
};
/** cloth, faces and noise; and how light falls on somebody. Both are the bodies' own, word for word */
const STUFF = cut(BODY_F, "float h31(", "void main(){"),
  LIGHT = cut(
    BODY_F,
    // cut at code: the build takes notes and indents out of a shader
    "vec3 sky = dome(N,up)",
    "vec4 h = haze(rel,hf)",
  ),
  LOOKS = cut(BODY_V, "vec3 spin(", "void main(){");
/** what catches their edges is the sky behind them, which is the same for the whole of somebody this far off */
const GLOOM = but(LIGHT, [
  "hazeAt(normalize(reflect(-V,N)*vec3(1.,.4,1.)))",
  "vRim.rgb",
]);

export const SNAP_V =
  HEAD +
  `
layout(location=0) in vec3 aPos; layout(location=1) in uvec2 aZ; layout(location=2) in vec2 aN; layout(location=3) in float aAo; layout(location=4) in vec4 aW; layout(location=6) in vec2 aUv;
uniform vec3 uX, uY, uZ; uniform vec4 uCell; /* the near corner, metres; and how many of the picture's halves there are to one */ uniform vec2 uRound; /* the middle of them, and how far they reach */
out vec4 vN; out vec4 vUv; flat out int vPart;
void main(){
  vec3 p = aPos*${SCALE.toFixed(3)}-vec3(0,uRound.x,0), n = vec3(aN.x,1.-abs(aN.x)-abs(aN.y),aN.y); if (n.y<0.) n.xz = (1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.); n = normalize(n);
  vN = vec4(dot(n,uX),dot(n,uY),dot(n,uZ),aAo); vUv = vec4(aUv*81.9175*(aZ.x==11u?.125:1.), aW.x*aW.x*40., dot(p,uZ)/uRound.y); vPart = int(aZ.x);
  gl_Position = vec4((vec2(dot(p,uX),dot(p,uY))-uCell.xy)*uCell.zw-1., -vUv.w*.98, 1.);
}`;
/* what of them it is: 0 skin 1 top 2 legs 3 hair 4 paper 5 wood 6 a shade 7 dark things 8 what is over them 9 metal 10 the light itself 11 the hem of 2 12 anything else 13 the hem of 8 */
export const SNAP_F =
  HEAD +
  AIR +
  STUFF +
  `
in vec4 vN; in vec4 vUv; flat in int vPart; layout(location=0) out vec4 oA; layout(location=1) out vec4 oB;
void main(){
  vec3 N = normalize(vN.xyz); int z = vPart; float ao = clamp(vN.w,0.,1.), own = max(vUv.z,0.); bool cloth = z==1||z==2||z==8; if (N.z < 0.) N = N.z < -.3 ? -N : normalize(N-vec3(0,0,N.z*1.02));
  if (!gl_FrontFacing && cloth) { ao = max(ao*.8,.40)*.88; own *= .5; }
  if (z==11) { float k = dot(face(vec3(.5),vec3(.06),vUv.xy,.7,.2),vec3(.6,.3,.1))*2.; z = k < .42 ? 3 : 0; ao *= mix(.55,1.,clamp(k,0.,1.)); } // brows, eyes and a mouth: all that is left of a face from here
  else if (z==3) { float th = vUv.y>3.05 ? vUv.y-2.5 : vUv.y>1.9 ? smoothstep(2.94,2.998,vUv.y) : 0.; if (th>.5) { z = 0; ao *= .9; } }
  else if (vUv.y<.085 && z==2) z = 11; else if (vUv.y<.085 && z==8) z = 13; else if (z>12) z = 12;
  oA = vec4(N.xy*.5+.5, ao, sqrt(sqrt(min(own,10.)*.1))); oB = vec4(float(z)/255., vUv.w*.5+.5, 1., 1.);
}`;

/** shrunk to its place, and folded into 32 bits: how much of it is somebody 4, what of them 4, the sky 4, their lamp 5, how deep 5, which way it faces 5 and 5 */
export const PRESS_F =
  HEAD +
  `
uniform sampler2D uSnapA, uSnapB; uniform vec4 uTo; /* where its corner goes, and how many pixels of the paper there are to one here */ uniform vec2 uUsed; layout(location=0) out highp uint oPic;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
uint fold(float x, float most, float r){ return uint(clamp(floor(x*most+r),0.,most)); }
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy-uTo.xy); int n = int(uTo.z), s = max(1,(n+7)/8), all = 0; float got = 0., thin = 0., part[16]; for (int i=0;i<16;i++) part[i] = 0.; vec4 sum = vec4(0.); float deep = 0.;
  for (int j=s/2;j<n;j+=s) for (int i=s/2;i<n;i+=s) { all++; ivec2 q = at*n+ivec2(i,j); vec4 b = texelFetch(uSnapB,q,0); if (b.z<.5) continue; got += 1.; int of = int(b.x*255.+.5); part[of] += 1.; if (of == 7 || of == 9) thin += 1.; sum += texelFetch(uSnapA,q,0); deep += b.y; }
  if (got < .5) { // nobody is here, and how deep the nearest of them is says which way to look for them
    float w = 0.; for (int r=1;r<=3;r++) for (int k=0;k<8;k++) { float a = float(k)*.7854; vec2 q = (vec2(at)+.5+vec2(cos(a),sin(a))*float(r)*1.5)*float(n); if (any(lessThan(q,vec2(0)))||any(greaterThanEqual(q,uUsed))) continue; vec4 b = texelFetch(uSnapB,ivec2(q),0); if (b.z<.5) continue; float c = 1./float(r*r); w += c; deep += b.y*c; }
    oPic = fold(w>0.?deep/w:.5,31.,.5)<<10; return; }
  // a head and hands are what makes it somebody, so they count for a little more than their size
  part[0] *= 1.35; part[3] *= 1.2; part[10] *= 1.6; int what = 0; for (int i=1;i<16;i++) if (part[i] > part[what]) what = i;
  sum /= got; vec2 f = sum.xy*2.-1.; vec3 N = vec3(f, sqrt(max(.02,1.-dot(f,f)))); N /= abs(N.x)+abs(N.y)+N.z; vec2 e = vec2(N.x+N.y,N.x-N.y)*.5+.5; vec2 r = gl_FragCoord.xy;
  oPic = fold(clamp((got+thin*.8)/float(all),.07,1.),15.,.5)<<28 /* a wheel and a lamp's foot are thin, and somebody should still be sitting on something */ | uint(what)<<24 | fold(sum.z,15.,h21(r))<<20 | fold(sum.w,31.,h21(r+7.))<<15 | fold(deep/got,31.,.5)<<10 | fold(e.x,31.,h21(r+13.))<<5 | fold(e.y,31.,h21(r+29.));
}`;

/* ── and looking at it ── */
/** Two triangles, turned to you. Where the nearest side would have seen them is worked out for every pixel, so somebody turns when you go past and doesn't flip from one picture to another. All that is the same for the whole of somebody is worked out here, because there are a great many more pixels than corners */
/** the table: a row for each kind of evening, and after the last of them one with the sides in it and two with the dyes */
export const WIDE = SIDES.length + 2,
  LISTS = CHILD;
export const PICTURE_V =
  HEAD +
  AIR +
  DATA +
  `
layout(location=5) in uint aId; uniform highp usampler2D uCells; uniform float uFine, uOver; /* 0 for the picture everybody has, 1 for the one that goes over it while they turn */ uniform vec3 uSides[${SIDES.length}];
/* where on the picture; and where on them, metres */
out vec2 vAt; out vec3 vQ;
/* their clothes, and which side; where that is, and how deep it goes; how far along the picture one step of depth is; how much of it is there, steps of depth to a metre. The rest is the bodies' own */
flat out uvec4 vB; flat out uvec2 vBox; flat out vec2 vK; flat out vec4 vMix, vT, vUpS, vNb, vNd, vEm, vSkin, vHair, vAir, vRim;
${LOOKS}
const float RING[${RINGS.length}] = float[${RINGS.length}](${RINGS.map((e) => ((e * Math.PI) / 180).toFixed(5)).join(",")}); const int FIRST[${RINGS.length}] = int[${RINGS.length}](${FIRST.join(",")});
int side(int ring, int n, int q, bool low){ return FIRST[low ? ${LAST}-ring : ring] + (ring > 0 ? (q*ring+n)%(4*ring) : 0); }
void sides(vec3 d, out ivec3 who, out vec3 much){
  float e = asin(clamp(d.y,-1.,1.)); int j = 0; for (int i=1;i<${LAST};i++) if (e < RING[i]) j = i; float r = float(j)+(RING[j]-e)/(RING[j]-RING[j+1]), a = abs(d.x)+abs(d.z) < 1e-6 ? 0. : atan(d.x,d.z)/(PI*.5); if (a < 0.) a += 4.;
  int q = min(3,int(a)); bool low = r > ${HALF.toFixed(1)}; float s = low ? ${LAST.toFixed(1)}-r : r; int i = min(${HALF - 1},int(s)); float f = s-float(i), w = s*(a-float(q)); int k = min(i,int(w)); float g = w-float(k);
  if (g <= f) { who = ivec3(side(i,k,q,low),side(i+1,k,q,low),side(i+1,k+1,q,low)); much = vec3(1.-f,f-g,g); } else { who = ivec3(side(i,k,q,low),side(i,k+1,q,low),side(i+1,k+1,q,low)); much = vec3(1.-g,g-f,f); } }
vec4 four(uint c){ return vec4(uvec4(c>>24,c>>16,c>>8,c)&255u); }
void main(){
  int id = int(aId & 0xfffffu); float there = 1.-float(aId>>26)/63.; Fig f = figure(id); vec3 up = normalize(f.pos), T, F; frameOf(up,f.yaw,T,F); if (f.mir) T = -T;
  uvec4 k0 = texelFetch(uCells,ivec2(${SIDES.length},int(f.k)),0), k1 = texelFetch(uCells,ivec2(${SIDES.length + 1},int(f.k)),0); vec4 him = uintBitsToFloat(k0); // the middle of them, how far they reach, how they sway, what hair
  // they sway like the bodies do: nobody is holding them up
  float t = uTime+f.seed*37., sw = .012*sin(t*.53)+him.z*.008*(sin(t*.93)+.5*sin(t*1.61)), cs = cos(sw), sn = sin(sw); vec3 A = T*cs+up*sn, B = up*cs-T*sn;
  vec3 mid = f.pos-uCam+up*(.6+.012*sin(t*.81+2.))*f.size+B*(him.x-.6)*f.size, eye = vec3(dot(-mid,A),dot(-mid,B),dot(-mid,F))/f.size, d = normalize(eye); float far = length(eye), px = uPx/(far*f.size);
  ivec3 who; vec3 much; sides(d,who,much); if (much.y > much.x) { who = who.yxz; much = much.yxz; } if (much.z > much.x) { who = who.zyx; much = much.zyx; } if (much.z > much.y) { who = who.xzy; much = much.xzy; }
  /* One of them, or two on the way from one to the next. Which of the two goes over the other is always the same: it comes in over one that is all there, and that one only goes when nothing of it can be seen any more but its edges */
  float turn = .5*max(0.,1.-(much.x-much.y)/.12)*min(1.,(much.y-much.z)/.04), over = who.x > who.y ? 1.-turn : turn; bool two = turn > 0., first = !two || (uOver > .5) == (who.x > who.y); int j = first ? 0 : 1; there *= !two ? 1.-uOver : min(1.,2.*(uOver > .5 ? over : 1.-over));
  if (there <= 0.) { gl_Position = vec4(9,9,9,1); return; }
  /* They are inside what each side sees of them, so they are where all of those meet, seen from here */
  float fl = length(d.xz), small = floor(clamp(log2(uFine/px)+.15+.3*f.seed,0.,${(SIZES - 1).toFixed(1)})), fine = uFine/exp2(small); vec3 X = fl < 1e-4 ? vec3(1,0,0) : vec3(d.z,0.,-d.x)/fl, Y = cross(d,X); vec2 lo = vec2(-9.), hi = vec2(9.); uvec4 c[3];
  for (int i=0;i<3;i++) { vec3 V = uSides[who[i]], Xj = normalize(vec3(V.z,0.,-V.x)), Yj = cross(V,Xj); c[i] = texelFetch(uCells,ivec2(who[i],int(f.k)),0); vec2 a = (unpackUnorm2x16(c[i].z)*8.-4.)+vec2(c[i].y&1023u,(c[i].y>>10)&1023u)/uFine*.5, w = unpackUnorm2x16(c[i].w)*8.-4., z = (vec2((c[i].y>>20)&63u,c[i].y>>26)/63.*2.-1.)*him.y;
    vec3 m = Xj*a.x+Yj*a.y+V*(z.x+z.y)*.5; vec2 o = vec2(dot(m,X),dot(m,Y)), n = abs(vec2(dot(X,Xj),dot(Y,Xj)))*w.x+abs(vec2(dot(X,Yj),dot(Y,Yj)))*w.y+abs(vec2(dot(X,V),dot(Y,V)))*(z.y-z.x)*.5; lo = max(lo,o-n); hi = min(hi,o+n); }
  vec2 q0 = mix(lo-.5/px,hi+.5/px,vec2(gl_VertexID&1,gl_VertexID>>1)); vec3 Q = X*q0.x+Y*q0.y, rel = mid+(A*Q.x+B*Q.y+F*Q.z)*f.size; vec4 p = uVP*vec4(rel,1.); vQ = Q;
  /* What this pixel sees is somewhere on a line, and in the picture that is a line too: here is where it starts, and how far along it one step of depth is */
  { vec3 V = uSides[who[j]], Xj = normalize(vec3(V.z,0.,-V.x)), Yj = cross(V,Xj); vec2 k = vec2(dot(d,Xj),dot(d,Yj))/max(.2,dot(d,V)); vAt = (vec2(dot(Q,Xj),dot(Q,Yj))-k*(dot(Q,V)+him.y)-(unpackUnorm2x16(c[j].z)*8.-4.))*fine; vK = k*fine*him.y*2./31.; }
  vBox = uvec2((c[j].x&65535u)>>3 | (c[j].x>>19)<<9 | ((c[j].y>>3)&63u)<<19 | ((c[j].y>>13)&63u)<<25, c[j].y>>20);
  /* How far off is decided here, for all of them at once, so that whoever is behind somebody costs nothing. It is as far as their middle, only never under the ground they are on */
  float hit = dot(rel,up) < -1e-3 ? dot(f.pos-uCam+up*.05,up)/dot(rel,up) : 9., off = max(p.w*clamp(hit,0.,1.),p.w-2.5);
  if (p.w < .05) p = vec4(9,9,9,1); gl_Position = vec4(p.xy,logz(off)*p.w/max(off,1e-3),p.w);
  float pose; vec4 lk = lampOf(f.k,pose); vec2 hd = held(f.pos,f.seed); vec3 em = glow(lk.w,f.seed)*alive(lk.w,f.seed,uTime)*onNow(id)*(1.+.7*hd.x+.9*hd.y)*(1.+1.3*f.met), W = normalize(-mid); float sd = f.seed+float(id&255)*.37, pats = pick(four(k1.x),sd,1.)+64.*pick(four(k1.y),sd,2.)+4096.*pick(four(k1.z),sd,3.);
  uvec4 b4 = texelFetch(uB,ivec2(id&1023,id>>10),0); vB = uvec4(b4.yzw,uint(who[j])|uint(small)<<12|uint(pats)<<14); vMix = vec4(0.,there,31./(2.*him.y),W.x); vT = vec4(A,f.mir?-1.:1.); vUpS = vec4(up,f.seed); vEm = vec4(em,lk.w); vSkin = vec4(skinOf(f.tone),W.y); vRim = vec4(hazeAt(normalize(-W*vec3(1.,.4,1.))),W.z);
  vHair = vec4(hairOf(him.w,f.hair,f.tone), 0.);
  float w4 = float((f.nb>>24)&15u)/15., dirn = float((f.nb>>28)&15u)/15., it = float((f.nb>>16)&255u)/255.; it = it*it*6.; vec2 q = vec2(float(f.nb&255u),float((f.nb>>8)&255u))/127.5-1.; vec3 nd = vec3(q.x,1.-abs(q.x)-abs(q.y),q.y); if (nd.y<0.) nd.xz = (1.-abs(nd.zx))*sign(nd.xz);
  vNb = vec4(mix(vec3(.5,.7,1.),vec3(1.,.5,.19),w4)*it*uLit*(1.-.96*uCold), px); vNd = vec4(normalize(nd),dirn); vAir = haze(mid,max(0.,length(mid+uCam)-R));
}`;
export const PICTURE_F =
  HEAD +
  AIR +
  `uniform highp usampler2D uPics, uCells; uniform float uHard; /* the sides and the dyes come out of the table and not out of a list of uniforms: a browser on a Mac hands every pixel a copy of the whole list */
in highp vec2 vAt; in vec3 vQ; flat in uvec4 vB; flat in uvec2 vBox; flat in highp vec2 vK; flat in vec4 vMix, vT, vUpS, vNb, vNd, vEm, vSkin, vHair, vAir, vRim; layout(location=0) out vec4 o;
/* Cloth, from as far off as this: the same stripes, checks, dots and zigzags as the bodies wear, in as few words as they can be said. A browser gives every pixel room for the longest thing a shader could do, so the bodies' own weave would make all of this five times slower. What is too fine to see comes to one colour. \`px\`: pixels to a metre */
float band(float x, float duty, float wide){ return mix(clamp((duty-abs(fract(x)-.5)*2.)*wide*.5+.5,0.,1.),duty,clamp(2.2-wide*.6,0.,1.)); }
vec3 stuff(vec3 base, vec3 acc, float p, vec2 q, float s, float px){
  float k = mod(p,12.), z = .8+.5*h11(s*71.+3.); vec3 pale = mix(base,vec3(.84,.75,.57),.62), with = k==4.||k==8. ? pale : k==7. ? mix(acc,pale,.5) : k==3. ? base*.42 : acc; if (k < .5 || k > 8.5) return base;
  float per = k==1.?.034*z:k==2.?.075*z:k==3.?.082*z:k==6.?.15:k==7.?.07*z:k==8.?.017:.052*z; vec2 g = q/per; float wide = per*px, zig = abs(fract(g.x*.8)-.5)*1.8;
  if (k==4.||k==5.||k==8.) { g.x += .5*mod(floor(g.y),2.); return mix(base,with,.75*mix(.13,clamp((.22-length(fract(g)-.5))*wide+.5,0.,1.),clamp(wide*.6-1.2,0.,1.))); }
  float on = band(k==1.?g.x:k==7.?g.y+zig:g.y, k==1.?.28:k==2.?.42:k==3.?.44:k==6.?.36:.38, wide); if (k==3.) on += band(g.x,.44,wide); return mix(base,with,on*(k==3.?.4:k==6.?.45:k==7.?.66:.77)); }
vec3 rgb8(uint c){ vec3 v = vec3(uvec3(c>>24,c>>16,c>>8)&255u)/255.; return v*v*(v*.3+.7); }
uint pic(ivec2 from, ivec2 size, highp vec2 at, int small){ ivec2 e = ivec2(floor(at)); return any(lessThan(e,ivec2(0)))||any(greaterThanEqual(e,size)) ? 0u : texelFetch(uPics,from+e,small).x; }
float deepOf(uint q){ return float((q>>10)&31u); }
void main(){
  int small = int(vB.w>>12)&3, wide = min(small+1,3); bool air = false; ivec2 from = ivec2(vBox.x&511u,(vBox.x>>9)&1023u)<<3, size = ivec2((vBox.x>>19)&63u,vBox.x>>25)<<3;
  /* Where does this pixel's line meet them? Look how deep they are where it would if they were flat, go there, and look again. Three times is enough. To follow the line until it met something was no better to look at, and cost as much as all the rest of this */
  float met = float((vBox.y&63u)+(vBox.y>>6))*(15.5/63.), less = exp2(float(small-wide)); for (int i=0;i<3;i++) { uint q = texelFetch(uPics,(from>>wide)+clamp(ivec2(floor((vAt+vK*met)*less)),ivec2(0),(size>>wide)-1),wide).x; met = deepOf(q); air = air || q>>28 == 0u; } from = from>>small; size = size>>small;
  /* the four pixels of it round there, and how much of each */
  highp vec2 g = vAt+vK*met-.5, cell = floor(g); vec2 t = g-cell; uvec4 q4 = uvec4(pic(from,size,cell+vec2(.5),small),pic(from,size,cell+vec2(1.5,.5),small),pic(from,size,cell+vec2(.5,1.5),small),pic(from,size,cell+vec2(1.5),small)); vec4 w = vec4(q4>>28)*vec4((1.-t.x)*(1.-t.y),t.x*(1.-t.y),(1.-t.x)*t.y,t.x*t.y); float some = dot(w,vec4(1.)), px = vNb.w;
  float alpha = clamp((some/15.-.5)/clamp(${FINEST.toFixed(1)}/exp2(float(small))/px,.3,1.)+.5,0.,1.)*vMix.y; alpha = floor(alpha*4.+.5)*.25; /* a pixel is four small ones, so this is all it can be. Asked for anything in between, a GPU makes a chequerboard of it */ if (alpha < uHard || some <= 0.) discard; w /= some;
  if (air && abs(dot(w,vec4((q4>>10)&31u))-met) > .15*vMix.z) discard; // it went through air and never came to rest: nobody is there, only a look at some other part of them
  uvec4 part = (q4>>24)&15u; float ao = dot(w,vec4((q4>>20)&15u))/15., own = dot(w,vec4((q4>>15)&31u))/31.; own *= own; own *= own*10.; vec2 f = vec2(dot(w,vec4((q4>>5)&31u)),dot(w,vec4(q4&31u)))*(2./31.)-1.;
  vec3 to = uintBitsToFloat(texelFetch(uCells,ivec2(int(vB.w)&63,${LISTS}),0).xyz), X = normalize(vec3(to.z,0.,-to.x)), N = vec3(f.x+f.y,f.x-f.y,0.)*.5; N.z = 1.-abs(N.x)-abs(N.y); N = X*N.x+cross(to,X)*N.y+to*N.z;
  vec3 up = vUpS.xyz, F = cross(vT.xyz,up)*vT.w, V = vec3(vMix.w,vSkin.w,vRim.w), acc = uintBitsToFloat(texelFetch(uCells,ivec2(int(vB.z&255u)%${WIDE},${LISTS + 1}+int(vB.z&255u)/${WIDE}),0).xyz); float s = vUpS.w; N = normalize(vT.xyz*N.x+up*N.y+F*N.z);
  /* What of them it is, and in what colour. Only the cloth there is most of is woven, and the rest is its colour. The weaves are laid on from where on them this is: the thread is a guess, the colours are theirs */
  #define OF(n) dot(w,vec4(equal(part,uvec4(n))))
  float skin = OF(0u), top = OF(1u), hem = OF(11u), leg = OF(2u)+hem, hem2 = OF(13u), over = OF(8u)+hem2, hairy = OF(3u), lit = OF(10u), shine = OF(6u)+lit; bool cloth = top+leg+over > .5, hair = hairy > .5;
  vec3 a = vSkin.rgb*skin*mix(vec3(1.),vec3(1.12,.76,.68),.16*smoothstep(.75,.3,ao)) + hairy*vHair.rgb;
  if (top+leg+over > 0.) { bool isTop = top >= max(leg,over), isLeg = !isTop && leg >= over; vec3 S = vQ+vec3(dot(V,vT.xyz),dot(V,up),dot(V,F))*((met-15.5)/vMix.z); uint pat = vB.w>>14, how = isTop ? pat : isLeg ? pat>>6 : pat>>12, b = ((pat>>6)&63u)/12u, b2 = (pat>>12)/12u; vec3 c = stuff(rgb8(isTop ? vB.x : isLeg ? vB.y : vB.z),acc,float(how&63u),vec2(S.x+S.z*.5,S.y-S.z*.5),s+(isTop?1.:isLeg?2.:8.),px);
    a += (isTop ? top : isLeg ? leg : over)*c; if (!isTop && top > 0.) a += top*rgb8(vB.x); if (!isLeg && leg > 0.) a += leg*rgb8(vB.y); if ((isTop || isLeg) && over > 0.) a += over*rgb8(vB.z);
    float h1 = hem*(b==2u?.94:b==1u?.3:0.), h2 = hem2*(b2==2u?.94:b2==1u?.3:0.); a = mix(a,acc,h1+h2); }
  float rest = 1.-skin-top-leg-over-hairy-shine; if (rest > .01) a += OF(4u)*vec3(.694,.631,.509) + OF(5u)*vec3(.205,.072,.022) + OF(7u)*mix(vec3(.033,.020,.014),acc,.10) + OF(9u)*vec3(.102,.098,.089) + OF(12u)*mix(acc,rgb8(vB.z),h11(s*50.+5.));
  a /= max(1.-shine,.02); int z = hair ? 3 : 0; const int made = 0;
${GLOOM}
  if (shine > 0.) { float f = max(0.,dot(N,V)), lamp = lit/shine; vec3 al = vec3(.83,.66,.42), e = vEm.rgb*mix(3.5,9.,f*f); if (vEm.w<2.5||vEm.w>4.5) e = mix(e,vec3(1.,.86,.6)*7.*min(1.,vEm.r),.55); e = mix(vEm.rgb*(1.1+1.9*f*f),e,lamp)+al*sky*mix(1.1,.1,lamp)/max(.05,ao*mix(.75,1.,ao)); c = mix(c,e,shine); }
  o = vec4(c*vAir.a+vAir.rgb,alpha);
}`;

/* ── between a body and a picture ── the body goes in front of a picture that is all there, so nobody is ever half gone. Who, and how much of them is left, are one number: near.ts */
const fading = (v: string) =>
  but(
    v,
    ["flat out vec3 vUp;", "flat out vec3 vUp; flat out float vLeft;"],
    [
      "int id = int(aId);",
      "int id = int(aId & 0xfffffu); vLeft = 1.-float((aId>>20)&63u)/63.;",
    ],
    [
      "o.z = logz(o.w);",
      "o.z = vLeft < 1. ? logz(max(o.w-.6,.02))*o.w/max(o.w-.6,.02) : logz(o.w);",
    ],
  );
/** everybody, and the one who looks up when you have come down */
export const CROWD_V = fading(BODY_V),
  HELLO_V = fading(HELLO);
export const CROWD_F = but(
  BODY_F,
  ["flat in vec3 vUp;", "flat in vec3 vUp; flat in float vLeft;"],
  [
    "o = vec4(c*h.a+h.rgb,1.);",
    "o = vec4(c*h.a+h.rgb,floor(vLeft*4.+.5)*.25);",
  ],
);

/** what it borrows from the renderer: one shader at a time and what to tell it, and the bodies */
export interface Studio {
  gl: WebGL2RenderingContext;
  use(n: string): void;
  u(n: string): WebGLUniformLocation | null;
  f(n: string, ...v: number[]): void;
  tex(n: string, unit: number, t: WebGLTexture): void;
  forms: { vao: WebGLVertexArrayObject; at: number; count: number }[][];
}
/** how many are taken between two frames of the evening, and over how many frames everybody goes over to them */
const TAKES = 4,
  OVER = 50;
const POINTS = new Float32Array(SIDES.flat());

export class Pictures {
  /** 0 while there are none, and then up to 1 while the ones further off go over to them first */
  ripe = 0;
  plan: Plan | null = null;
  private pics: WebGLTexture | null = null;
  private cells: WebGLTexture | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private tried = false;
  constructor(
    private st: Studio,
    private kinds: number[],
  ) {}
  /** All of them, a few a step. A step that hands back true is as much as the GPU should be given before the next frame */
  *take(u: Unpacked): Generator<boolean> {
    const { gl, forms } = this.st,
      N = SIDES.length,
      kinds = this.kinds,
      reach = new Float32Array(64 * N * REACH);
    for (const _ of reaches(u, kinds, reach)) yield false;
    // a card that has just been taken away says nothing here, and then `plan` looked for a place narrow enough for ever, and the page with it
    const widest: number | null = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (!widest) return;
    const p = plan(kinds, reach, widest);
    yield false;
    const near = (t: WebGLTexture, how: number = gl.NEAREST) => {
        for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(
            gl.TEXTURE_2D,
            q,
            q === gl.TEXTURE_MIN_FILTER ? how : gl.NEAREST,
          );
        for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE);
        return t;
      },
      fresh = () => {
        const t = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, t);
        return t;
      };
    const pics = fresh();
    gl.texStorage2D(gl.TEXTURE_2D, SIZES, gl.R32UI, p.w, p.h);
    near(pics, gl.NEAREST_MIPMAP_NEAREST);
    if (this.cells) gl.deleteTexture(this.cells);
    this.cells = fresh();
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32UI,
      N + 2,
      64,
      0,
      gl.RGBA_INTEGER,
      gl.UNSIGNED_INT,
      this.table(p),
    );
    near(this.cells);
    yield true;
    /* the paper: what is there, twice over, and how deep */
    const A = fresh();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, PAPER, PAPER);
    near(A);
    const B = fresh();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, PAPER, PAPER);
    near(B);
    const D = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, D);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, PAPER, PAPER);
    const snap = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, snap);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      A,
      0,
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT1,
      gl.TEXTURE_2D,
      B,
      0,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      D,
    );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const press = Array.from({ length: SIZES }, (_, l) => {
        const f = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          pics,
          l,
        );
        return f;
      }),
      none = gl.createVertexArray()!;
    yield true;
    let taken = 0;
    for (const k of kinds)
      for (let s = 0; s < N; s++) {
        this.one(p, k, s, snap, press, none, A, B, forms[SITTER][k]);
        if (++taken % TAKES === 0) yield true;
      }
    for (const t of [A, B]) gl.deleteTexture(t);
    gl.deleteRenderbuffer(D);
    for (const f of [snap, ...press]) gl.deleteFramebuffer(f);
    this.vao ??= none;
    if (this.pics) gl.deleteTexture(this.pics);
    this.pics = pics;
    this.plan = p;
    for (let i = 1; i <= OVER; i++) {
      this.ripe = i / OVER;
      yield true;
    }
  }
  /** where each of them is, and at the end of every row what else there is to know about whoever it is */
  table(p: Plan): Uint32Array {
    const N = SIDES.length,
      t = new Uint32Array((N + 2) * 64 * 4),
      f = new Float32Array(t.buffer),
      HAIR = ["dark", "brown", "grey", "white", "any"],
      fold = (x: number) => Math.round((x / 8 + 0.5) * 65535),
      both = (x = 0, y = 0) => (fold(x) | (fold(y) << 16)) >>> 0,
      four = (l: number[]) =>
        ((l[0] << 24) | (l[1] << 16) | (l[2] << 8) | l[3]) >>> 0;
    for (const k of this.kinds) {
      for (let s = 0; s < N; s++) {
        const c = k * N + s,
          o = (k * (N + 2) + s) * 4;
        t[o] = p.cells[c * 4] | (p.cells[c * 4 + 1] << 16);
        const r = PEOPLE[k].round.r,
          six = (z: number, up: (x: number) => number) =>
            Math.max(0, Math.min(63, up(((z / r) * 0.5 + 0.5) * 63)));
        t[o + 1] =
          p.cells[c * 4 + 2] |
          (p.cells[c * 4 + 3] << 10) |
          (six(p.deep[c * 2], Math.floor) << 20) |
          (six(p.deep[c * 2 + 1], Math.ceil) << 26);
        t[o + 2] = both(p.from[c * 2], p.from[c * 2 + 1]);
        t[o + 3] = both(...p.half.subarray(c * 2, c * 2 + 2));
      }
      const { round, pivots, hair, wear } = PEOPLE[k],
        w = WEAVE[wear] ?? WEAVE.plain,
        o = (k * (N + 2) + N) * 4;
      f.set([round.y, round.r, pivots.sway, HAIR.indexOf(hair)], o);
      t.set(w.map(four), o + 4);
    }
    SIDES.forEach((q, i) => f.set(q, (LISTS * (N + 2) + i) * 4));
    ACCENTS.forEach((h, i) =>
      f.set(
        [0, 2, 4].map((k) => {
          const v = parseInt(h.slice(k, k + 2), 16) / 255;
          return v * v * (v * 0.3 + 0.7);
        }),
        ((LISTS + 1) * (N + 2) + i) * 4,
      ),
    );
    return t;
  }
  /** one side of one of them, first big, and then at each of the sizes it is kept in */
  private one(
    p: Plan,
    k: number,
    s: number,
    snap: WebGLFramebuffer,
    press: WebGLFramebuffer[],
    none: WebGLVertexArrayObject,
    A: WebGLTexture,
    B: WebGLTexture,
    m: { vao: WebGLVertexArrayObject; at: number; count: number },
  ) {
    const { gl } = this.st,
      c = k * SIDES.length + s,
      [x, y, w, h] = p.cells.subarray(c * 4, c * 4 + 4),
      big = Math.max(1, Math.min(4, Math.floor(PAPER / Math.max(w, h)))),
      { X, Y } = flatOf(SIDES[s]),
      Z = SIDES[s],
      { y: mid, r } = PEOPLE[k].round;
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, snap);
    gl.viewport(0, 0, w * big, h * big);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.st.use("snap");
    this.st.f("uX", X[0], X[1], X[2]);
    this.st.f("uY", Y[0], Y[1], Y[2]);
    this.st.f("uZ", Z[0], Z[1], Z[2]);
    this.st.f(
      "uCell",
      p.from[c * 2],
      p.from[c * 2 + 1],
      (2 * p.fine) / w,
      (2 * p.fine) / h,
    );
    this.st.f("uRound", mid, r);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, m.at * 4);
    gl.disable(gl.DEPTH_TEST);
    this.st.use("press");
    this.st.tex("uSnapA", 3, A);
    this.st.tex("uSnapB", 4, B);
    this.st.f("uUsed", w * big, h * big);
    gl.bindVertexArray(none);
    press.forEach((f, l) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.viewport(x >> l, y >> l, w >> l, h >> l);
      this.st.f("uTo", x >> l, y >> l, big << l, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.bindVertexArray(null);
  }
  /** Once, while there are none: the driver keeps some of its work for the first time a brush is used, and that shouldn't be in the middle of the evening. It paints nobody */
  try(ids: WebGLBuffer) {
    const { gl } = this.st;
    if (this.tried) return false;
    this.tried = true;
    if (this.plan) return false;
    this.vao ??= gl.createVertexArray();
    const blank = (inside: number, what: number, a: Uint32Array) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        inside,
        1,
        1,
        0,
        what,
        gl.UNSIGNED_INT,
        a,
      );
      for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, q, gl.NEAREST);
      return t;
    };
    this.pics = blank(gl.R32UI, gl.RED_INTEGER, new Uint32Array(1));
    this.cells = blank(gl.RGBA32UI, gl.RGBA_INTEGER, new Uint32Array(4));
    gl.bindBuffer(gl.ARRAY_BUFFER, ids);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint32Array([0xfc000000]));
    return true;
  }
  /** `n` of them, from the `from`th number in `ids`. The renderer has already told the shader about the air */
  draw(ids: WebGLBuffer, from: number, n: number, smooth: boolean) {
    const { gl } = this.st;
    if (!this.pics || !n) return;
    this.st.tex("uPics", 3, this.pics!);
    this.st.tex("uCells", 4, this.cells!);
    this.st.f("uFine", this.plan?.fine ?? 1);
    this.st.f("uHard", smooth ? 0.06 : 0.5);
    gl.uniform3fv(this.st.u("uSides[0]"), POINTS);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ids);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribIPointer(5, 1, gl.UNSIGNED_INT, 0, from * 4);
    gl.vertexAttribDivisor(5, 1);
    for (const over of [0, 1]) {
      this.st.f("uOver", over);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
  }
}
/** whoever in the crowd has a body of their own */
export const sitters = (ch: Uint8Array) => {
  const s = new Set<number>();
  for (let i = 0; i < ch.length; i++) if (ch[i] < CHILD) s.add(ch[i]);
  return [...s].sort((a, b) => a - b);
};
