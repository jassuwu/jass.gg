/**
 * THE EDIT. Reads `cuts.ts`, asks the set for the takes a frame at a time, and
 * puts the film together on the card: where the camera stands, how one shot
 * becomes the next, and the hand. Sends each frame back raw.
 *
 *   edit.render({ name, from, to, w, h, tall, step })
 */
import { BEAT, CUTS, END, START, type Cut, type Stand } from "./cuts";

const KIND = {
  cut: 0,
  ring: 1,
  blade: 2,
  tear: 3,
  cover: 4,
  mosaic: 5,
  through: 6,
  whip: 7,
  ink: 8,
  flood: 9,
  wash: 10,
} as const;

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0,1); }`;

/* uv is top-down: the picture is drawn the way it is read back. */
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D P, N;
uniform vec4 camP, camP0, camN, camN0;   /* x, y, zoom, light, and a frame ago */
uniform float p, dp, t, aspect, angle, alphaN;
uniform vec2 c;
uniform int kind;

float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float h2(vec2 v){ return fract(sin(dot(v, vec2(127.1,311.7)))*43758.5453); }
float n2(vec2 v){ vec2 i=floor(v), f=fract(v); f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 v){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n2(v); v=v*2.03+7.1; a*=.5; } return s; }
float ease(float x){ x=clamp(x,0.,1.); return x*x*(3.-2.*x); }

vec4 lit(vec4 v, vec4 cam){ return vec4(v.rgb*cam.w, v.a); }
vec4 look(sampler2D s, vec4 cam, vec2 q){ return lit(texture(s, cam.xy+(q-.5)/cam.z), cam); }
/* the camera's own movement, as blur: only when it moves enough to need it */
vec4 seen(sampler2D s, vec4 cam, vec4 was, vec2 q){
  vec2 a = cam.xy+(q-.5)/cam.z, b = was.xy+(q-.5)/was.z;
  vec2 d = (b-a)*vec2(1920.,1080.)*.6;
  float far = length(d);
  if (far < 2.) return lit(texture(s, a), cam);
  int n = int(clamp(far*.6, 3., 14.));
  vec4 sum = vec4(0);
  float j = h2(q*913.7+t)-.5;
  for (int i=0;i<n;i++) sum += texture(s, mix(a, b, (float(i)+.5+j)/float(n)*.6));
  return lit(sum/float(n), cam);
}
/* what was see-through in the shot before lies on the page's own black */
vec4 prev(vec2 q){ vec4 v = seen(P, camP, camP0, q); return vec4(mix(vec3(.039), v.rgb, v.a), 1.); }
vec4 next(vec2 q){ return seen(N, camN, camN0, q); }
vec2 turn(vec2 v, float a){ float s=sin(a), k=cos(a); return vec2(k*v.x-s*v.y, s*v.x+k*v.y); }

void film(){
  vec2 q = uv;
  vec2 A = vec2(aspect, 1.);
  if (kind == 0) { o = vec4(next(q).rgb, 1); return; }

  if (kind == 1) {                                   /* a ring, going out */
    vec2 d = (q-c)*A; float l = length(d); vec2 dir = d/max(l,1e-4)/A;
    float wob = (fbm(vec2(atan(d.y,d.x)*2.5, t*2.))-.5)*.05;
    float r = pow(p, .8)*(length(A)*1.05)+wob, e = l-r, w = .1+.12*p;
    float lip = exp(-e*e/(w*w*.12));
    float bend = lip*.09*sign(e)*(1.-.5*p);
    vec3 a = vec3(prev(q-dir*bend*1.25).r, prev(q-dir*bend).g, prev(q-dir*bend*.75).b);
    vec3 b = vec3(next(q-dir*bend*.8).r, next(q-dir*bend).g, next(q-dir*bend*1.2).b);
    vec3 k = mix(b, a, smoothstep(-.012,.012,e));
    float rim = exp(-e*e/.0009);
    k += rim*mix(vec3(1.,.5,.12), vec3(.12,.25,1.), smoothstep(-.6,.6,d.x))*(1.-p*.7)*.2;
    k += exp(-pow(e+.05,2.)/.004)*vec3(.05,.12,.6)*(1.-p);
    o = vec4(k,1); return;
  }

  if (kind == 2) {                                   /* cut in two along a line */
    vec2 dir = vec2(cos(angle), sin(angle)), nor = vec2(-dir.y, dir.x);
    vec3 k = next(q).rgb*mix(.35,1.,ease(p*1.4));
    float open = p*p*1.5, slip = p*p*.55;
    for (int i=0;i<2;i++){
      float s = i==0 ? 1. : -1.;
      vec2 v = ((q-c)*A - nor*s*open*.62 - dir*s*slip);
      v = turn(v, -s*p*p*.16);
      float side = dot(v,nor)*s;
      vec2 u = v/A+c;
      bool in_ = all(greaterThan(u,vec2(-.6))) && all(lessThan(u,vec2(1.6)));
      if (side > 0. && in_) {
        k = prev(u).rgb*(1.-.35*p);
        k += exp(-side*side/.00004)*vec3(.85,.92,1.)*(1.-p*.8);
        k += exp(-side/.03)*vec3(.12,.16,1.)*.9*(1.-p);
      } else if (side > -.05) k *= mix(.55,1.,smoothstep(0.,-.05,side));
    }
    o = vec4(k,1); return;
  }

  if (kind == 3) {                                   /* torn off, like a receipt */
    vec3 k = next(q).rgb;
    vec2 dir = normalize(vec2(1.,.22)), nor = vec2(-dir.y, dir.x);
    float g = p*p;
    for (int i=0;i<2;i++){
      float s = i==0 ? 1. : -1.;
      vec2 off = i==0 ? vec2(.1*p, g*1.5) : vec2(-.12*p, -g*1.45);
      float rot = i==0 ? .5*g+.05*p : -.42*g-.03*p;
      vec2 piv = i==0 ? vec2(-.2*aspect,.3) : vec2(.3*aspect,-.35);
      vec2 v = turn((q-.5)*A-off-piv, -rot)+piv;
      float along = dot(v,dir);
      float edge = (fbm(vec2(along*9.,3.))-.5)*.12+(fbm(vec2(along*60.,9.))-.5)*.018;
      float side = (dot(v,nor)-edge)*s;
      vec2 u = v/A+.5;
      bool in_ = all(greaterThan(u,vec2(0.))) && all(lessThan(u,vec2(1.)));
      float fray = .012+.016*n2(vec2(along*34.,float(i)*5.));
      if (side > -fray && in_ && s>0.|| side > 0. && in_) {
        float body = smoothstep(0.,.0015,side);
        vec3 paper = vec3(.86,.85,.83)*(.78+.3*fbm(v*90.));
        k = mix(paper, prev(u).rgb, body);
      } else {
        float sh = smoothstep(.12,0.,-side)*(1.-p)*.55;
        k *= 1.-sh*step(-.2,min(u.x,min(u.y,min(1.-u.x,1.-u.y))));
      }
    }
    o = vec4(k,1); return;
  }

  if (kind == 4) {                                   /* thrown over it */
    vec4 n = look(N, camN, q);
    o = vec4(mix(prev(q).rgb, n.rgb, n.a), 1); return;
  }

  if (kind == 5) {                                   /* patches into characters */
    float up = sin(3.14159*clamp(p,0.,1.));
    float size = mix(1., 1./26., 1.-pow(1.-up,2.));
    vec2 g = vec2(aspect,1.)*mix(400., 26., 1.-pow(1.-up,3.));
    vec2 cell = floor(q*g), mid = (cell+.5)/g, f = fract(q*g)-.5;
    float flip = smoothstep(-.18,.18,(p-.5)*1.9-(h2(cell)-.5)*.62-(length((mid-.5)*A)-.5)*.35);
    float amt = smoothstep(.0,.35,up);
    vec2 at = mix(q, mid, amt);
    /* going down all the way: patches that dim, light up and dim again blink */
    vec3 a = prev(at).rgb*(1.-.5*smoothstep(0.,.4,p)), b = next(at).rgb;
    float sq = abs(cos(3.14159*flip));               /* each patch turns over */
    vec2 ff = f; ff.x /= max(sq,.05);
    float inside = step(max(abs(ff.x),abs(ff.y)), .5);
    vec3 k = mix(a,b,step(.5,flip));
    float seam = smoothstep(.5,.40,max(abs(ff.x),abs(ff.y)));
    k = mix(k, k*(.55+.45*seam)*mix(1.,1.18,1.-sq)*inside, amt);
    o = vec4(k,1); return;
  }

  if (kind == 6) {                                   /* through the middle of it */
    float e = p*p*(3.-2.*p);
    vec2 d = (q-c)*A; float l = length(d);
    float zp = exp(e*2.1), r = pow(p,2.2)*length(A)*1.05;
    vec3 a = vec3(0), b = vec3(0);
    float zn = mix(.62, 1., 1.-pow(1.-p,2.));
    for (int i=0;i<10;i++){
      float j = (float(i)+h2(q*771.+t))/10.;
      vec4 v = look(P, camP, c+(q-c)/(zp*(1.+j*.16*sin(3.1416*p))));
      a += mix(vec3(.039), v.rgb, v.a);
      b += look(N, camN, c+(q-c)/(zn*(1.+j*.12*(1.-p)))+(vec2(.5)-c)*(1.-zn)*0.).rgb;
    }
    a/=10.; b/=10.;
    float m = smoothstep(r+.02+.1*p, r-.02-.1*p, l);
    vec3 k = mix(a*(1.-.5*e), b, m*step(.001,p));
    k += exp(-pow((l-r)/(.03+.05*p),2.))*vec3(.3,.35,.5)*.35*(1.-p);
    o = vec4(k,1); return;
  }

  if (kind == 7) {                                   /* a whip of the head */
    vec2 dir = vec2(cos(angle), sin(angle));
    vec3 k = vec3(0);
    for (int i=0;i<18;i++){
      float j = (float(i)+h2(q*517.+t))/18.-.5;
      float x = clamp(p+j*dp*1.15,0.,1.);
      float e = x<.5 ? 8.*x*x*x*x : 1.-pow(-2.*x+2.,4.)*.5;
      vec2 v = q+dir*e;
      float over = dot(v-.5,dir)+.5;
      k += over > 1. ? look(N,camN,v-dir).rgb : look(P,camP,v).rgb;
    }
    o = vec4(k/18.,1); return;
  }

  if (kind == 8) {       /* painted over in wet lime, and then it runs off */
    float K = 3.;
    vec2 v = q; v.y += .12*(v.x-.5)+.03*sin(v.x*7.);
    float y = clamp(v.y,0.,.9999)*K, k_ = floor(y), f = fract(y);
    float x = mod(k_,2.)<.5 ? v.x : 1.-v.x;
    float ragged = (fbm(vec2(v.y*46., k_*7.+v.x*2.))-.5)*.22 + .12*(f-.5)*(f-.5)*-4.+.12;
    float T = (k_ + x + ragged*.5 + .1)/(K+.35);
    float wet = min(p/.5,1.)*1.16-T;
    vec3 a = prev(q).rgb, b = next(q).rgb, lime = vec3(.776,.969,.396);
    if (wet < 0.) { o = vec4(a*(1.-.3*smoothstep(-.03,0.,wet)),1); return; }
    float run = clamp((p-.46)/.54,0.,1.); run = run*run*(1.6-.6*run)*1.75;
    float drop = .32*fbm(vec2(q.x*7.,3.))+.16*n2(vec2(q.x*31.,1.))+.05*n2(vec2(q.x*90.,4.));
    float edge = q.y-(run-drop*(.4+run));          /* above it, the next one */
    float slide = run*.55;
    float bristle = fbm(vec2(v.x*3.+k_*9., v.y*150.));
    bristle = mix(bristle, fbm(vec2(q.x*70., q.y*2.-slide*3.)), smoothstep(0.,.2,run));
    float shine = pow(max(0.,1.-abs(f-.32-.05*sin(v.x*9.))*5.),3.)*.35*(1.-smoothstep(0.,.3,run))+(bristle-.5)*.25;
    shine += exp(-max(edge,0.)/.012)*.4*smoothstep(0.,.1,run);
    vec3 ink = lime*(.74+shine)+vec3(1.)*pow(max(0.,shine),2.)*.5;
    o = vec4(mix(b, ink, smoothstep(-.0015,.0015,edge)*step(.0001,1.75-run)),1); return;
  }

  float wave = .012*sin(q.x*9.+t*5.)+.008*sin(q.x*21.-t*8.)+.02*(fbm(vec2(q.x*3.+t*.7, t*.6))-.5);

  if (kind == 9) {                                   /* the water comes up */
    float lvl = mix(1.08, -.12, p*p*(3.-2.*p))+wave*(1.+2.*sin(3.14*p));
    float e = q.y-lvl;
    vec3 a = prev(q+vec2(0., .02*smoothstep(-.1,0.,e))).rgb;
    float depth = clamp(e,0.,1.);
    vec2 r = vec2(fbm(q*vec2(9.,14.)+vec2(0.,t*2.))-.5, fbm(q*vec2(11.,9.)-vec2(t*1.6,0.))-.5);
    vec3 b = next(q+r*.05*(1.-p)).rgb;
    vec3 under = mix(prev(q+r*.07).rgb*vec3(.18,.5,.62), b, smoothstep(.0,.55,p+depth*.5));
    vec3 k = mix(a, under, smoothstep(-.0015,.0015,e));
    k += (exp(-e*e/.00003)*.55+exp(-max(e,0.)/.02)*.22*step(0.,e))*vec3(.45,.85,1.)*(1.-smoothstep(.85,1.,p));
    o = vec4(k,1); return;
  }

  /* 10: it goes over your head, and then it is gone */
  {
    float up = ease(p/.42), down = ease((p-.5)/.5);
    float lvl = p<.5 ? mix(c.y,-.15,up) : mix(-.15,1.2,down);
    lvl += wave*(1.+1.5*sin(3.14*p));
    float e = q.y-lvl;
    vec2 r = vec2(fbm(q*vec2(5.,8.)+vec2(0.,t*.6))-.5, fbm(q*vec2(6.,5.)-vec2(t*.5,0.))-.5);
    /* the deep part of the last shot, over and over, is all the water there is */
    vec2 w = q+r*.05; w.y = .62+.36*abs(fract(w.y*.5+.25*p)*2.-1.);
    vec3 water = mix(look(P,camP,w).rgb, look(P,camP,q+r*.03).rgb, smoothstep(.12,0.,p));
    vec3 page = next(q+r*.16*(1.-down)*smoothstep(.35,0.,-e)).rgb;
    float thin = smoothstep(.35,.95,p);
    vec3 sea = mix(water, water*.75+page*.8, thin*.8);
    vec3 above = p<.5 ? prev(q).rgb : page;
    vec3 k = mix(above, sea, smoothstep(-.0015,.0015,e));
    k += (exp(-e*e/.00003)*.5+exp(-max(e,0.)/.02)*.2*step(0.,e))*vec3(.4,.8,.95)*smoothstep(1.,.9,p);
    o = vec4(k,1); return;
  }
}
/* a grain of one step in 255: these blacks would come apart in bands */
void main(){
  film();
  vec2 g = gl_FragCoord.xy+floor(t*60.)*vec2(17.3,31.7);
  o.rgb += (h2(g)+h2(g+91.7)-1.)*1.1/255.;
}`;

const HS = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 box;
void main(){ uv = p*.5+.5; vec2 q = box.xy+uv*box.zw; gl_Position = vec4(q*2.-1.,0,1); }`;
const HF = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D s; uniform float a;
void main(){ o = texture(s,uv)*a; }`;

interface Take {
  w: number;
  h: number;
  scale: number;
  hand: [number, number, number][];
}

export interface Job {
  name: string;
  /** Beats. */
  from?: number;
  to?: number;
  w?: number;
  h?: number;
  tall?: boolean;
  /** Every nth frame, for a look. */
  step?: number;
}

const film = (window.film ?? (window.film = {})) as Record<string, unknown>;
declare global {
  interface Window {
    film?: Record<string, unknown>;
    edit?: { render(j: Job): Promise<void>; at: string };
  }
}
void film;

/** Where the camera stands, `b` beats into the shot. */
function stand(cam: Stand[] | undefined, b: number): Required<Stand> {
  const full = (s: Stand): Required<Stand> => ({ x: 0.5, y: 0.5, z: 1, ...s });
  if (!cam?.length) return full({ t: b });
  const i = cam.findIndex((s) => s.t > b);
  if (i === 0) return full(cam[0]);
  if (i < 0) return full(cam[cam.length - 1]);
  const [a, c] = [full(cam[i - 1]), full(cam[i])];
  const u = (b - a.t) / (c.t - a.t);
  const e = u * u * (3 - 2 * u);
  const mix = (m: number, n: number): number => m + (n - m) * e;
  return {
    t: b,
    x: mix(a.x, c.x),
    y: mix(a.y, c.y),
    z: Math.exp(mix(Math.log(a.z), Math.log(c.z))),
  };
}

async function render(j: Job): Promise<void> {
  const { name, tall = false, step = 1 } = j;
  const OW = j.w ?? (tall ? 1080 : 1920);
  const OH = j.h ?? (tall ? 1350 : 1080);
  const from = Math.round((j.from ?? START) * BEAT);
  const to = Math.round((j.to ?? END) * BEAT);
  const canvas = document.querySelector("canvas") as HTMLCanvasElement;
  canvas.width = OW;
  canvas.height = OH;
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  })!;
  const build = (vs: string, fs: string): WebGLProgram => {
    const p = gl.createProgram();
    for (const [k, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(k)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    return p;
  };
  const main = build(VS, FS);
  const arrow = build(HS, HF);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3, -1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  const texture = (): WebGLTexture => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT],
      [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const slots = [texture(), texture()];

  /* the hand: the system arrow, drawn large once */
  const pic = document.createElement("canvas");
  pic.width = pic.height = 256;
  const g = pic.getContext("2d")!;
  g.scale(9.6, 9.6);
  g.translate(2, 2);
  const arrowPath = new Path2D(
    "M1 1 L1 17.2 L4.9 13.6 L7.6 19.9 L10.6 18.6 L7.9 12.5 L13.1 12.1 Z",
  );
  g.shadowColor = "rgba(0,0,0,.55)";
  g.shadowBlur = 14;
  g.shadowOffsetY = 7;
  g.lineJoin = "round";
  g.lineWidth = 2.6;
  g.strokeStyle = "#fff";
  g.stroke(arrowPath);
  g.shadowColor = "transparent";
  g.fillStyle = "#0b0b0b";
  g.fill(arrowPath);
  const handTex = texture();
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );

  const takes = new Map<string, Take>();
  const file = (cut: Cut): string => cut.id + (tall ? "-tall" : "");
  for (const cut of CUTS) {
    const r = await fetch(`/__film/take/${file(cut)}.json?${Date.now()}`);
    if (r.ok) takes.set(cut.id, await r.json());
  }
  const small = OW < 1000 ? OW / 1920 : 1;
  const size = (cut: Cut): [number, number] => {
    const t = takes.get(cut.id)!;
    const k = small < 1 ? Math.min(1, (OW * 1.2) / t.w) : 1;
    return [Math.round((t.w * k) / 2) * 2, Math.round((t.h * k) / 2) * 2];
  };
  const grab = async (cut: Cut, i: number): Promise<Uint8Array | null> => {
    const [w, h] = size(cut);
    const lane = `${name}-${cut.id}`;
    const q = `take=${file(cut)}&i=${i}&w=${w}&h=${h}&lane=${lane}`;
    const r = await fetch(`/__film/still?${q}`);
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  };

  interface Side {
    cut: Cut;
    f: number;
  }
  const sides = (f: number): { n: Side; p?: Side; prog: number } => {
    const k = CUTS.findIndex((c) => f < c.beats[1] * BEAT);
    const at = k < 0 ? CUTS.length - 1 : k;
    const cut = CUTS[at];
    const start = cut.beats[0] * BEAT;
    const n = { cut, f: f - start };
    const J = cut.join;
    if (!J || J.kind === "cut" || !at) return { n, prog: 1 };
    const span = J.beats * BEAT;
    const before = CUTS[at - 1];
    if (n.f >= span && !cut.over) return { n, prog: 1 };
    return {
      n,
      p: { cut: before, f: f - before.beats[0] * BEAT },
      prog: Math.min(1, (n.f + 0.5) / span),
    };
  };
  const camera = (s: Side): [number, number, number, number] => {
    const own = tall && s.cut.tall?.cam;
    const { x, y, z } = stand(own || s.cut.cam, s.f / BEAT);
    const phase = (((s.f % BEAT) + BEAT) % BEAT) / BEAT;
    const kick = (s.cut.pump ?? 1) * 0.022 * Math.exp(-phase * 6);
    const near = (tall && !own ? 1 + (z - 1) * 0.35 : z) * (1 + kick);
    /* never so far to one side that it would see past the edge */
    const keep = (v: number): number =>
      Math.min(1 - 0.5 / near, Math.max(0.5 / near, v));
    return [keep(x), keep(y), near, light(s.cut, s.f / BEAT)];
  };
  const light = (cut: Cut, beat: number): number => {
    const l = cut.light ?? [[0, 1]];
    const i = l.findIndex(([b]) => b > beat);
    if (i <= 0) return i ? l[l.length - 1][1] : l[0][1];
    const [[b0, v0], [b1, v1]] = [l[i - 1], l[i]];
    const u = (beat - b0) / (b1 - b0);
    return v0 + (v1 - v0) * u * u * (3 - 2 * u);
  };
  const takeFrame = (s: Side): number => Math.max(0, Math.round(s.f));

  const u = new Map<string, WebGLUniformLocation | null>();
  const loc = (p: WebGLProgram, n: string): WebGLUniformLocation | null => {
    const k = (p === main ? "m" : "h") + n;
    if (!u.has(k)) u.set(k, gl.getUniformLocation(p, n));
    return u.get(k)!;
  };
  const held = [-1, -1] as [number | string, number | string];
  const load = async (slot: number, s: Side): Promise<void> => {
    const i = takeFrame(s);
    const key = `${s.cut.id}:${i}`;
    if (held[slot] === key) return;
    const px = await grab(s.cut, i);
    if (!px) return;
    const [w, h] = size(s.cut);
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, slots[slot]);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      px,
    );
    held[slot] = key;
  };

  const drawHand = (s: Side, a: number): void => {
    const t = takes.get(s.cut.id);
    const { cursor } = s.cut;
    if (typeof cursor === "number")
      a *= Math.max(0, Math.min(1, cursor + 0.4 - s.f / BEAT));
    if (!t || !cursor || a <= 0) return;
    const place = (f: number): [number, number, number] => {
      const h = t.hand[Math.min(t.hand.length - 1, takeFrame({ ...s, f }))];
      const [cx, cy, z] = camera({ ...s, f });
      return [
        ((h[0] * t.scale) / t.w - cx) * z + 0.5,
        ((h[1] * t.scale) / t.h - cy) * z + 0.5,
        /* it comes nearer with the page, but not as fast */
        z ** 0.7 * (h[2] ? 0.88 : 1),
      ];
    };
    const [x, y, z] = place(s.f);
    const [x0, y0] = place(Math.max(0, s.f - 0.5));
    const far = Math.hypot((x - x0) * OW, (y - y0) * OH);
    const n = Math.max(1, Math.min(48, Math.round(far / 2)));
    gl.useProgram(arrow);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, handTex);
    gl.uniform1i(loc(arrow, "s"), 2);
    /* 1.9 times the real one: this is watched on a phone */
    const css = OW / (t.w / t.scale);
    const px = 26.7 * css * z * 1.55;
    const [w, h] = [px / OW, px / OH];
    const ox = (3 / 26.7) * w;
    const oy = (3 / 26.7) * h;
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0 : i / (n - 1);
      const [hx, hy] = [x + (x0 - x) * k, y + (y0 - y) * k];
      gl.uniform4f(loc(arrow, "box"), hx - ox, hy - oy, w, h);
      gl.uniform1f(loc(arrow, "a"), n === 1 ? a : (a * 1.6) / n);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 24);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
  };

  let sent: Promise<unknown> = Promise.resolve();
  for (let f = from; f < to; f += step) {
    const { n, p, prog } = sides(f);
    await Promise.all([load(1, n), p && load(0, p)]);
    gl.viewport(0, 0, OW, OH);
    gl.useProgram(main);
    const J = n.cut.join;
    const kind = p && J ? KIND[J.kind] : 0;
    gl.uniform1i(loc(main, "P"), 0);
    gl.uniform1i(loc(main, "N"), 1);
    gl.uniform1i(loc(main, "kind"), kind);
    gl.uniform1f(loc(main, "p"), prog);
    gl.uniform1f(loc(main, "dp"), J ? 1 / (J.beats * BEAT) : 0);
    gl.uniform1f(loc(main, "t"), (f - n.cut.beats[0] * BEAT) / 60);
    gl.uniform1f(loc(main, "aspect"), OW / OH);
    gl.uniform1f(loc(main, "angle"), J?.a ?? 0);
    const c = { x: 0.5, y: 0.5, ...J, ...(tall ? n.cut.tall : {}) };
    gl.uniform2f(loc(main, "c"), c.x, c.y);
    gl.uniform4fv(loc(main, "camN"), camera(n));
    gl.uniform4fv(
      loc(main, "camN0"),
      camera({ ...n, f: Math.max(0, n.f - 1) }),
    );
    if (p) {
      gl.uniform4fv(loc(main, "camP"), camera(p));
      gl.uniform4fv(loc(main, "camP0"), camera({ ...p, f: p.f - 1 }));
    }
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (p && p.cut !== n.cut) drawHand(p, 1 - prog * 2.5);
    drawHand(n, p ? prog * 2 - 1 : 1);
    const px = new Uint8Array(OW * OH * 4);
    gl.readPixels(0, 0, OW, OH, gl.RGBA, gl.UNSIGNED_BYTE, px);
    await sent;
    const rate = step === 1 ? "" : `&rate=${60 / step}`;
    sent = fetch(`/__film/frame?take=${name}&w=${OW}&h=${OH}${rate}`, {
      method: "POST",
      body: new Blob([px]),
    });
    window.edit!.at = `${name} ${f}/${to}`;
  }
  await sent;
  await fetch(`/__film/cut?take=${name}`, { method: "POST" });
}

window.edit = {
  at: "",
  async render(j) {
    let line = `${j.name} done`;
    const t = performance.now();
    try {
      await render(j);
    } catch (e) {
      line = `${j.name} FAILED ${String((e as Error).stack ?? e).slice(0, 600)}`;
    }
    line += ` ${((performance.now() - t) / 1000).toFixed(1)}s`;
    window.edit!.at = line;
    await fetch(`/__film/file?name=${j.name}.done.txt`, {
      method: "POST",
      body: line,
    });
  },
};
