/**
 * tail.ts: the last ten thousand people, one light each. Down among everybody one figure is ten thousand of them, and the
 * last figure of all is these. They are too far from each other to be one of anything: the first of them hangs at about
 * 34 km and the last at more than a million. So from high enough up that figure is let go of, and they are drawn instead,
 * every one as high as they really are, as far as the curve and the lists know. Which bit of the planet each is over is ours
 * to pick, like everybody's: over the side you go up from. Nothing here is downloaded, it is worked out.
 */
import { below, incomeAt } from "../lib/crowd";
import { MEET, NAMES } from "./path";
import { AIR, HEAD } from "./shaders";
import { ASIDE, BEYOND, R, world } from "./world";

/** this many people, and none of them twice. It is as many as the last figure stands for */
export const LASTS = 10_000;
/** the ones you go past close enough to see: who has a name, and then a few who haven't. They come first, and each can be turned down while they are drawn some other way */
export const KNOWN = NAMES.length + MEET.length;

export interface Tail {
  /** x y z from the middle of the planet, metres, and a number between 0 and 1 that is theirs */
  at: Float32Array;
  /** how high each of them hangs */
  high: Float64Array;
}

/** how many people hang higher than this, going by the curve */
export const over = (m: number) =>
  world.worldPopulation * (1 - below(world.cdfNom, m));
/** how high the k-th from the top hangs */
const kth = (k: number) =>
  incomeAt(world.cdfNom, 1 - (k - 0.5) / world.worldPopulation);

export function tail(seed = 11): Tail {
  let s = seed;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const at = new Float32Array(LASTS * 4),
    high = new Float64Array(LASTS);
  let n = 0;
  const put = (h: number, x: number, y: number, z: number) => {
    at.set([x * (R + h), y * (R + h), z * (R + h), rnd()], n * 4);
    high[n++] = h;
  };
  /* somebody with a name is one of them, and so is whoever you meet: they have somebody's place on the curve, and nobody else has it */
  const known = [...NAMES, ...MEET].map((q) => q.daily),
    taken = new Set<number>();
  for (const h of [...known].sort((a, b) => b - a)) {
    let k = Math.max(1, Math.round(over(h) + 0.5));
    while (taken.has(k)) k++;
    taken.add(k);
  }
  for (const h of known) {
    const a = ASIDE / (R + h);
    put(h, Math.sin(BEYOND) * a, Math.sqrt(1 - a * a), Math.cos(BEYOND) * a);
  }
  for (let k = 1; n < LASTS; k++) {
    if (taken.has(k)) continue;
    // six in ten of them are over you, like everybody who hangs too high for company, and the rest are over anywhere
    const wide = rnd() < 0.6 ? 0.36 : 2,
      y = 1 - wide * rnd(),
      r = Math.sqrt(1 - y * y),
      a = rnd() * 2 * Math.PI;
    put(kth(k), r * Math.sin(a), y, r * Math.cos(a));
  }
  return { at, high };
}

/* ── how one of them looks ──
 * From kilometres away a lamp is nothing at all. They are drawn like stars are, no smaller than can be seen, and the nearer they
 * are for how high up you both are the bigger. While you move, each is drawn from where it was to where it is, like it would be to an eye. */
export const TAIL_V =
  HEAD +
  AIR +
  `
uniform mat4 uVP; uniform vec2 uHalf; uniform float uStar, uShow, uRise; uniform float uKnown[${KNOWN}]; uniform vec2 uCall; /* seconds since you held your light up to all of them, and since you let it down; -1 for not */
in vec4 aAt; out vec2 vQ; flat out vec3 vC; flat out vec2 vS;
void main(){
  int id = gl_InstanceID; vec3 rel = aAt.xyz-uCam; float d = length(rel), high = length(aAt.xyz)-R, seed = aAt.w, keep = id < ${KNOWN} ? uKnown[id] : 1.;
  vec4 p = uVP*vec4(rel,1.), q = uVP*vec4(rel+vec3(0.,uRise,0.),1.);
  gl_Position = vec4(9.,9.,9.,1.); vQ = vec2(0.); vC = vec3(0.); vS = vec2(1.,0.);
  if (p.w <= 0. || keep*uShow <= 0.) return;
  vec2 a = p.xy/p.w*uHalf, b = q.w > .02*p.w ? q.xy/q.w*uHalf : a, way = b-a; float l = length(way); way = l > .01 ? way/l : vec2(1.,0.); l = min(l, uHalf.y*.42);
  float by = high/d, mag = h11(float(id)*.713+.2), grow = min(by*.16, 7.); mag *= mag*mag;
  // nobody far below you is a star any more. They are part of the light that is everyone
  float below = min(1., pow(by*1.6, 2.4)), size = uStar*(1.7+2.6*mag+1.5*grow), glow1 = ((.3+1.7*mag)*(.75+.5*min(by,2.5))+1.5*min(grow,3.))*(1.+.28*sin(uTime*(1.3+2.7*seed)+float(id&63))*(1.-min(1.,l/12.)));
  vec3 c = seed > .94 ? vec3(.55,.74,1.) : mix(vec3(1.,.47,.15), vec3(1.,.68,.38), fract(seed*7.3)); c = mix(c, vec3(.74,.85,1.)*mix(.75,1.15,fract(seed*7.3)), uCold);
  // from the grass you only see them when they answer. They are the last to
  if (uCall.x >= 0.) { float w = .3+.5*log2(1.+high/2.5)+seed*1.6, a = uCall.x-w, on = smoothstep(0.,.5,a)*(1.-smoothstep(0.,1.5,uCall.y < 0. ? -1. : uCall.y-w)); glow1 = (.5+1.9*mag)*on*(.8+2.6*exp(-max(a,0.)*1.2)+.5*smoothstep(1.2,3.,a)*pow(.5-.5*cos((a-1.2)*1.65),3.)); size *= .9+.8*exp(-max(a,0.)*1.5); below = 1.; vec4 z = haze(rel, high); glow1 *= mix(z.a,1.,.7)*smoothstep(-.02,.12,normalize(rel).y); }
  if (glow1*below*keep*uShow < .004) return;
  // it is brightest where it is, and what it leaves behind it fades
  vC = c*glow1*below*keep*uShow/(1.+.2*l/size); vS = vec2(size, l);
  int k = gl_VertexID; vec2 e = vec2(k==1||k==2||k==4 ? 1. : 0., k==2||k==4||k==5 ? 1. : -1.);
  vQ = vec2(e.x > .5 ? l+size : -size, e.y*size); vec2 at = a+way*vQ.x+vec2(-way.y,way.x)*vQ.y;
  if (abs(a.x) > uHalf.x*1.5 || abs(a.y) > uHalf.y*1.5) return;
  gl_Position = vec4(at/uHalf*p.w, logz(p.w), p.w);
}`;
export const TAIL_F =
  HEAD +
  `in vec2 vQ; flat in vec3 vC; flat in vec2 vS; out vec4 o;
void main(){ float r = length(vec2(vQ.x-clamp(vQ.x,0.,vS.y), vQ.y))/vS.x, a = max(0.,1.-r), soft = a*a*(.4+.5*a)+pow(a,7.)*2.2, tiny = exp(-r*r*3.2)*2.4*smoothstep(1.,.6,r); o = vec4(vC*mix(tiny,soft,smoothstep(3.,8.,vS.x))*mix(1.,.06,vS.y > .5 ? smoothstep(-.15,1.,vQ.x/vS.y) : 0.),0.); }`;
