/**
 * THE LAMP. andrew-dictate has one thing on screen while you talk: a six
 * point glass tube with gold light in it (`HUDView.swift`, ADR 0042). This is
 * that tube. The wave is the app's own two sines and its envelope, the poses
 * are its ignite, burn and cool, the colours are its three golds, and the
 * layers are the ones `drawGlassTube` paints: smoke, halo, tan body, pale rim
 * along the top, shade along the bottom, a core that comes up with the voice.
 *
 * The app had to paint its glass by hand, because the real thing goes dim in
 * a window that is never the key one. A web page has no such trouble, so here
 * the tube is glass: it bends the page behind it, and splits it a little at
 * the edges. And because one distance field draws everything, the tube can do
 * what the app's own overlay does when it has something to say: swell, and
 * become the words.
 */
import { printInk, rgb, type Word } from "@/scripts/page-ink";
import { coarser, Lull, Pace, Rigs, type Rig } from "@/scripts/gl-rig";
import { RATE } from "./take";

/** The app's golds (`BrandUI.swift`). */
const GOLD = {
  pale: [249, 233, 168],
  mid: [229, 190, 98],
  deep: [158, 117, 39],
};
/** The same three by day. Gold is a dark thing with a light on it, and on
 * white paper there is no dark: it goes the colour of cardboard. In the row the
 * glass is honey, with the window behind it. At the foot of the window the lamp
 * does what a lit window does to a street at five o'clock: it brings the evening
 * with it (`Pose.dusk`), and the gold has something to be gold against. */
const HONEY = {
  pale: [255, 238, 150],
  mid: [255, 180, 22],
  deep: [196, 88, 4],
};

/** And in that evening: honey with a flame behind it. */
const AMBER = {
  pale: [255, 240, 158],
  mid: [255, 190, 48],
  deep: [226, 116, 8],
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A line of words cut as a distance field, to be drawn standing on the tube. */
export interface Cast {
  words: Array<{ a: number; b: number; at: number }>;
  /** Page x of its left edge, its size, and its baseline from the top. */
  x: number;
  w: number;
  h: number;
  base: number;
  size: number;
  /** When it sinks back into the tube. */
  until: number;
  pixels: Float32Array;
  pw: number;
  ph: number;
}

/** Seconds a line takes to go back into the tube. */
export const SINK = 0.14;
/** Texels of distance either side of an outline that a cast remembers. */
const REACH = 14;

/** One row or column of the exact distance transform (Felzenszwalb). */
function edt(f: Float32Array, n: number, d: Float32Array): void {
  const v = new Int32Array(n);
  const z = new Float32Array(n + 1);
  let k = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s: number;
    do {
      const p = v[k]!;
      s = (f[q]! + q * q - f[p]! - p * p) / (2 * q - 2 * p);
    } while (s <= z[k]! && --k > -1);
    v[++k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const p = v[k]!;
    d[q] = (q - p) * (q - p) + f[p]!;
  }
}

/** Set `line` in `font`, centred, and measure how far each texel is from ink. */
export function cast(
  line: Array<{ text: string; at: number }>,
  font: (px: number) => string,
  size: number,
  centre: number,
  until: number,
): Cast {
  const pen = document.createElement("canvas").getContext("2d", {
    willReadFrequently: true,
  })!;
  pen.font = font(size);
  const gap = pen.measureText(" ").width;
  const words: Cast["words"] = [];
  const pad = Math.ceil(REACH * 1.5);
  let x = pad;
  for (const { text, at } of line) {
    const w = pen.measureText(text).width;
    words.push({ a: x - gap / 2, b: x + w + gap / 2, at });
    x += w + gap;
  }
  /* Measured finer than it is drawn where the letters are small, coarser
     where they are not. */
  const k = Math.max(0.7, Math.min(2, 90 / size));
  const w = Math.ceil((x - gap + pad) * k);
  const h = Math.ceil((size * 1.25 + pad) * k);
  const base = size * 0.95;
  pen.canvas.width = w;
  pen.canvas.height = h;
  pen.scale(k, k);
  pen.font = font(size);
  line.forEach(({ text }, i) =>
    pen.fillText(text, words[i]!.a + gap / 2, base),
  );
  const ink = pen.getImageData(0, 0, w, h).data;

  const field = (inside: boolean): Float32Array => {
    const g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) {
      const a = ink[i * 4 + 3]! / 255;
      const c = inside ? 1 - a : a;
      /* The antialiased edge says where inside its texel the outline runs. */
      g[i] = c >= 1 ? 0 : c <= 0 ? 1e12 : Math.max(0, 0.5 - c) ** 2;
    }
    const col = new Float32Array(h);
    const cd = new Float32Array(h);
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) col[j] = g[j * w + i]!;
      edt(col, h, cd);
      for (let j = 0; j < h; j++) g[j * w + i] = cd[j]!;
    }
    const rd = new Float32Array(w);
    for (let j = 0; j < h; j++) {
      edt(g.slice(j * w, j * w + w), w, rd);
      g.set(rd, j * w);
    }
    return g;
  };
  const far = field(false);
  const deep = field(true);
  const pixels = new Float32Array(w * h);
  for (let i = 0; i < pixels.length; i++) {
    const d = (Math.sqrt(far[i]!) - Math.sqrt(deep[i]!)) / k;
    pixels[i] = Math.max(-REACH, Math.min(REACH, d));
  }
  /* Exact distances to a staircase are still a staircase. */
  for (const step of [1, w]) {
    far.set(pixels);
    for (let i = step; i < far.length - step; i++)
      pixels[i] = (far[i - step]! + 2 * far[i]! + far[i + step]!) / 4;
  }
  const left = centre - w / k / 2;
  for (const q of words) {
    q.a += left;
    q.b += left;
  }
  return {
    words,
    x: left,
    w: w / k,
    h: h / k,
    base,
    size,
    until,
    pixels,
    pw: w,
    ph: h,
  };
}

/** Everything about one frame that is not the page. */
export interface Pose {
  /** Seconds on the song's clock; negative before it starts. */
  t: number;
  /** The tube: its two ends, its height on the page, and how thick. */
  a: number;
  b: number;
  y: number;
  r: number;
  amp: number;
  /** The app's pose: how hot, how present. */
  heat: number;
  alpha: number;
  /** The hot dot the lamp goes out by, wherever it has got to. */
  dot?: { x: number; y: number; k: number };
  /** 0..1: how much of the app's own words is left on the paper. */
  said: number;
  /** Seconds a sound takes from the middle of the tube to its ends. */
  lag: number;
  /** 0..1: how much of the page's own light goes down for it. */
  room: number;
  /** 0..1, by day: how much of the evening has come up from the foot of the
   * page. Left out, there is none and the paper stays white. */
  dusk?: number;
  caret?: { x: number; y: number; h: number; on: number };
}

/** The song along the tube, and the app's wave. Both shaders need it: the
 * vertex one works out where each word is riding, once a frame. */
const WAVE = `
uniform float T; uniform sampler2D lev; uniform vec4 tube; uniform vec4 pose; uniform vec4 more;
uniform vec4 word[8]; uniform int words;
#define PI 3.14159265
/* A quadratic spline through the samples, not a line between them: the wave is
   made of this, and glass shows every corner in it. */
vec3 level(float t){
  /* It starts from nothing: a front that arrives all at once is a cut in the
     tube, and a line up the page beside it. */
  float x=clamp(t*${RATE}.,1.,more.w-2.);
  float i=floor(x+.5), f=x-i;
  vec3 a=texelFetch(lev,ivec2(int(i)-1,0),0).rgb, b=texelFetch(lev,ivec2(int(i),0),0).rgb, c=texelFetch(lev,ivec2(int(i)+1,0),0).rgb;
  return (a*.5*(.5-f)*(.5-f)+b*(.75-f*f)+c*.5*(.5+f)*(.5+f))*smoothstep(0.,.14,t);
}
float along(float x){ return clamp((x-tube.x)/max(tube.y-tube.x,1.),0.,1.); }
vec3 heard(float u){ return level(T-abs(u-.5)*2.*more.x); }
/* the app's wave, word for word, at the app's size. A tube as wide as a window
   is heavier: it swings slower, leans on the voice more than it jumps to it,
   and has room for the drum on top */
float wave(float x){
  float u=along(x);
  float e=pow(max(sin(PI*u),0.),1.4);
  vec3 l=heard(u);
  float big=smoothstep(6.,14.,tube.w), t=T*mix(1.,.42,big);
  float a=mix(l.x,l.x*.3+l.z*.6,big);
  return more.y*e*pose.x*(a*(.68*sin(u*PI*4.4-t*8.2)+.32*sin(u*PI*8.2+t*5.1+1.3))+smoothstep(9.,20.,tube.w)*l.y*.12*sin(u*PI*13.-t*12.));
}`;

const V = `#version 300 es
precision highp float; precision highp sampler2D;
${WAVE}
layout(location=0) in vec2 q; flat out vec3 ride[8];
void main(){
  gl_Position=vec4(q*2.-1.,0.,1.);
  for(int i=0;i<8;i++){
    vec4 w=word[i];
    float a=wave(w.x), b=wave(w.y), c=wave((w.x+w.y)*.5);
    /* a plank on a wave: level with its two ends, lifted clear of the crest */
    ride[i]=vec3(a,b,min(0.,c-(a+b)*.5));
  }
}`;

const F = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 o;
uniform vec4 box; uniform vec2 res; uniform float dark; uniform vec3 bg;
uniform sampler2D ink; uniform sampler2D said; uniform sampler2D sdf;
uniform vec3 spot; uniform vec4 caret; uniform float caretOn;
uniform vec4 lineA; uniform vec4 lineB; uniform float hold;
uniform vec4 land[20]; uniform int lands;
uniform vec3 pale; uniform vec3 mid; uniform vec3 deep; uniform vec2 dusk;
flat in vec3 ride[8];
${WAVE}
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }

float fresh=0., soft=1.;
float glyphs(vec2 p,float bed){
  if(words==0) return 1e3;
  int k=-1;
  for(int i=0;i<words;i++) if(p.x>=word[i].x&&p.x<word[i].y){ k=i; break; }
  if(k<0||word[k].z<.02) return 1e3;
  float up=word[k].z; fresh=word[k].w;
  float w=tube.z+mix(ride[k].x,ride[k].y,(p.x-word[k].x)/(word[k].y-word[k].x))+ride[k].z;
  /* It comes up out of the glass whole, and overshoots by stretching. */
  float y=(p.y-w-(1.-min(up,1.))*lineA.w)/max(up,1.);
  vec2 uv=vec2(p.x-lineA.x,y+lineA.w-lineB.x)/vec2(lineA.y,lineA.z);
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) return 1e3;
  float d=texture(sdf,uv).r;
  /* its glow is gone before the room it was given is */
  vec2 in_=min(vec2(p.x-word[k].x,uv.y*lineA.z),vec2(word[k].y-p.x,(1.-uv.y)*lineA.z));
  soft=smoothstep(0.,8.,min(in_.x,in_.y));
  if(d>${REACH}.-.3) return 1e3;
  /* swollen while it is still liquid, itself once it has set */
  return max(d-lineB.y*(1.+2.*max(0.,1.-up)),p.y-bed);
}
/* x is the glass, y the tube alone, z the words alone */
vec3 map(vec2 p){
  float w=wave(p.x);
  float cx=clamp(p.x,tube.x,tube.y);
  float s=(wave(cx+1.)-wave(cx-1.))*.5;
  vec2 q=vec2(p.x-cx,p.y-tube.z-w);
  float d=(abs(p.x-cx)>.001?length(q):abs(q.y)/sqrt(1.+s*s))-tube.w*(1.+.3*heard(along(p.x)).y);
  /* Measuring straight up to a steep wave is wrong from far off, and shows as
     streaks in the glow. From there it is a straight tube. */
  d=mix(d,length(vec2(p.x-cx,p.y-tube.z))-tube.w,smoothstep(0.,more.y*2.+tube.w,d));
  float g=glyphs(p,tube.z+w);
  return vec3(g<900.?smin(d,g,lineB.z):d,d,g);
}
/* The evening, from the lamp up: ember where the light is, then plum, violet,
   ultramarine, and the last of the day at the top of the window. x is how far
   up it a place is, 0 at the lamp and 1 where nothing has changed yet. */
float high(vec2 p){
  float up=(tube.z-p.y)/max(tube.z-box.y,1.);
  /* it comes up like a tide, and the middle of it first */
  float u=(p.x-box.x)/box.z-.5;
  /* and the paper is white again before the sheet ends, or its edge is a line */
  float lip=.2*(1.-smoothstep(0.,90.,p.y-box.y));
  return max(up,-up*.55)+(1.-dusk.x)*1.15+u*u*.22*dusk.x+lip;
}
vec3 sky(float h){
  vec3 c=mix(vec3(.155,.035,.17),vec3(.10,.055,.27),smoothstep(0.,.16,h));
  c=mix(c,vec3(.09,.10,.44),smoothstep(.12,.36,h));
  c=mix(c,vec3(.17,.27,.78),smoothstep(.32,.56,h));
  c=mix(c,vec3(.42,.55,.96),smoothstep(.52,.72,h));
  c=mix(c,vec3(.80,.80,1.),smoothstep(.68,.86,h));
  c=mix(c,vec3(1.,.95,.93),smoothstep(.82,.95,h));
  return mix(c,vec3(1.),smoothstep(.93,1.12,h));
}
vec3 page(vec2 p){
  vec2 uv=(p-box.xy)/box.zw;
  vec4 i=texture(ink,uv);
  vec3 c=bg*(1.-i.a)+i.rgb;
  if(dusk.y>0.){
    float h=high(p);
    vec3 s=bg*sky(h);
    /* Ink on a dark page is chalk. It turns over where the paper is halfway,
       and quickly, so there is no line of it that is neither. */
    float night=1.-smoothstep(.603,.609,h);
    vec3 pen=i.rgb/max(i.a,.001);
    pen=mix(pen*mix(.4,1.,smoothstep(.66,1.1,h)),vec3(1.)-pen*.36,night);
    c=mix(s,pen,i.a);
  }
  return c;
}

float bump(float x,float at){ x=(x-at)/.34; return exp(-x*x); }

void main(){
  vec2 p=box.xy+vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/res*box.zw;
  float px=box.z/res.x;
  vec3 m=map(p);
  float d=m.x, glow=soft;
  float u=along(p.x);
  vec3 l=heard(u);
  float near=level(T).z;
  float b=pose.x*(.3+.7*l.z);
  float on=pose.y;
  float R=tube.w;
  /* whether the lamp has a dark to shine in: at night, or in its own evening */
  bool night=dark>.5||dusk.y>0.;

  /* ---- the page, in the lamp's light ---- */
  vec3 base=page(p);
  float ends=max(max(tube.x-p.x,p.x-tube.y),0.);
  float away=length(vec2(ends,p.y-tube.z));
  /* its light has to be gone before the sheet is: the edge of the sheet is
     the edge of nothing */
  float rim=min(p.y-box.y,more.z>0.?1e3:min(box.y+box.w-p.y,min(p.x-box.x,box.x+box.z-p.x)));
  float in_=smoothstep(0.,more.z>0.?70.:64.,rim);
  float room=in_*on*pose.x*(.35+.9*near);
  float spill=room/(1.+pow(away/(R*9.+34.),2.))*exp(-away/(R*26.+60.));
  float halo=in_*on*b*(exp(-max(m.y,0.)/(R*.5+3.))*.55+exp(-max(m.y,0.)/(R*2.+10.))*.36);
  halo+=in_*on*b*.5*pow(1.-clamp(m.z/${REACH}.,0.,1.),2.)*step(m.z,900.)*glow*(1.-halo);

  /* what the app has put in the row, hot from the lamp and cooling to ink */
  vec2 uv=(p-box.xy)/box.zw;
  vec4 s=texture(said,uv);
  float heat=0., show=0.;
  for(int i=0;i<lands;i++){
    vec4 r=land[i];
    if(p.x>=r.x&&p.x<r.y&&abs(p.y-r.z)<15.&&T>=r.w){ show=1.; heat=.4+.6*exp(-(T-r.w)*2.); break; }
  }
  if(show>0.){
    vec3 hot=mix(s.rgb,(night&&(dark>.5||high(p)<.606)?mix(pale,vec3(1.),.4*heat):mix(deep,vec3(.25,.16,0.),.35))*s.a,heat);
    base=mix(base,base*(1.-s.a)+hot,pose.w);
  }
  if(caretOn>0.&&abs(p.x-caret.x)<.9&&p.y>caret.y&&p.y<caret.y+caret.z) base=mix(base,night&&(dark>.5||high(p)<.606)?pale:deep,caretOn);

  /* The page stands back from whatever is being said in front of it. */
  if(words>0){
    vec2 q=abs(p-vec2(lineA.x+lineA.y*.5,tube.z-lineA.w*.5))-vec2(lineA.y*.5-12.,lineA.w*.55);
    float hush=(1.-smoothstep(0.,16.,max(q.x,q.y)))*hold;
    base=mix(base,dusk.y>0.?bg*sky(high(p)):bg,.985*hush);
  }

  vec3 c;
  if(dark>.5){
    float lum=dot(base,vec3(.33));
    c=base*(1.-.45*more.z*in_)+mid*halo+deep*vec3(1.15,.92,.7)*spill*.19;
    c+=base*mid*spill*2.2*smoothstep(.045,.22,lum);
  } else if(dusk.y>0.){
    /* Light on the evening, not on the paper. It keeps to the lamp: the letters
       stand in the violet above it, and that is what makes them gold. */
    c=base+(mid*halo*.95+vec3(1.,.30,.10)*spill*.30)*dusk.x;
    /* What a rod of glass throws on a table is a rainbow, following the rod. */
    float v=(p.y-tube.z-wave(p.x))/R-1.;
    vec3 band=vec3(bump(v,.62),bump(v,.98),bump(v,1.34))+vec3(.55,0.,.30)*bump(v,1.72);
    band=mix(band,vec3(dot(band,vec3(.33))),.08)*vec3(1.,.72,1.05);
    c+=band*on*dusk.x*(.34+.5*l.z)*exp(-ends/R)*smoothstep(0.,.10,u)*smoothstep(1.,.90,u);
    /* and a line of sun where it comes to a point */
    c+=vec3(1.,.86,.5)*bump(v*2.2,.62)*on*dusk.x*(.25+.4*b)*exp(-ends/R);
  } else {
    /* on white it is a stain, and the smoke is what holds its edge */
    float smoke=on*exp(-pow(max(map(p-vec2(0.,R*.9)).y+R*.4,0.)/(R*1.1+6.),2.))*.30;
    vec3 stain=mix(vec3(1.),pale,clamp(spill*1.1,0.,1.))*mix(vec3(1.),mix(mid,pale,.3),clamp(halo*1.05,0.,.92));
    /* and what a jar of honey throws on a table is not grey */
    c=base*stain*(1.-smoke*vec3(.35,.95,1.7));
    /* with a bright line in it, where the rod has gathered the light */
    float v=(p.y-tube.z-wave(p.x))/R-1.72;
    c=mix(c,vec3(1.,.985,.78),on*(.25+.45*b)*exp(-v*v*16.)*exp(-ends/R));
  }

  /* ---- the glass ---- */
  float cover=smoothstep(px*.75,-px*.75,d)*on;
  if(cover>0.){
    /* which way the glass faces: four more looks at it, so only where it is */
    vec2 g=vec2(map(p+vec2(.6,0.)).x-map(p-vec2(.6,0.)).x,map(p+vec2(0.,.6)).x-map(p-vec2(0.,.6)).x);
    vec2 n=g/max(length(g),1e-4);
    /* a letter is a thinner rod than the tube it came out of */
    float word_=m.z<900.?smoothstep(-5.,5.,m.y-m.z):0.;
    float rod=mix(R,lineB.w,word_);
    float e=clamp(-d/rod,0.,1.);
    float side=1.-e;
    float h=sqrt(max(0.,1.-side*side));
    vec3 N=normalize(vec3(n*side,h+.08));
    float lit=clamp(b,0.,1.);
    /* by day it is lit before it is sung to, or it is a brown stick */
    float hear=dusk.y>0.?max(l.z,.4):l.z;
    if(dusk.y>0.) lit=max(lit,.66*min(pose.x,1.));
    /* what is behind it, turned over at the edges and split a little */
    vec2 bend=-n*pow(side,1.7)*rod*1.7;
    vec3 thru=vec3(page(p+bend*.84).r,page(p+bend).g,page(p+bend*1.18).b);
    vec3 q;
    if(night){
      /* against an evening the glass is amber all through, or the violet behind
         it turns the gold to flesh */
      if(dusk.y>0.) thru=mix(thru,vec3(dot(thru,vec3(.33)))*mid*1.2,.75*dusk.x);
      q=thru*mix(vec3(1.),pale,.55)+deep*vec3(1.1,.9,.6)*(.12+.12*h);
      q+=mix(deep,mid,.6)*vec3(1.06,.93,.72)*lit*h*(.32+.34*hear);
    } else {
      q=thru*mix(vec3(1.),mix(mid,pale,.3),.62+.38*lit);
      q=mix(q,mid*vec3(1.02,.93,.72),.10+.16*h*lit);
    }
    /* light pools at the far side of a rod, opposite where it enters */
    q=mix(q,mix(deep*.55,mid,.35*lit),smoothstep(.25,1.,n.y*side)*.62);
    q+=pale*pow(max(-n.y*side,0.),3.)*(.22+.3*lit);
    /* the filament: thin when it is quiet, white when it is not */
    float core=exp(-side*side*mix(13.,dusk.y>0.?5.5:3.6,hear))*mix(1.,.62,word_);
    q=mix(q,mix(mix(deep*1.3,mid,smoothstep(0.,.45,hear)),pale,smoothstep(.35,.85,hear)),core*(.42+.55*hear)*lit);
    q=mix(q,vec3(1.,.985,.93),pow(core,2.5)*smoothstep(.45,1.,hear)*lit);
    vec3 L=normalize(vec3(-.35,-.8,.62));
    q+=vec3(1.,.97,.86)*pow(max(dot(N,L),0.),46.)*.8;
    q=mix(q,night?pale:deep*.8,pow(side,6.)*(night?.34:.6));
    /* a letter is too thin to see through, so it is full of light instead:
       white as it comes out, gold as it sets */
    vec3 gold=mix(mix(deep,mid,.45+.55*e),pale,smoothstep(.25,.95,e)*.55+.25*max(-n.y,0.));
    if(!night) gold=mix(mix(deep,mid,.3+.6*e),pale,smoothstep(.45,1.,e)*.5+.3*max(-n.y,0.));
    gold=mix(gold,night?vec3(1.,.985,.93):pale,fresh*(night?.35+.65*e:.75*e));
    gold+=vec3(1.,.97,.86)*pow(max(dot(N,L),0.),30.)*.45;
    q=mix(q,gold,word_);
    /* the joint, where a letter is still running into the tube */
    float weld=exp(-pow(max(m.y,m.z)/(lineB.w*.9+1.),2.))*(1.-smoothstep(3.,9.,abs(m.y-m.z)))*step(m.z,900.);
    q=mix(q,mix(pale,vec3(1.,.985,.93),.4*hear),weld*.85);
    c=mix(c,q,cover);
  }

  /* ---- off ---- */
  if(spot.z>0.){
    float r=length(p-spot.xy);
    float k=spot.z, H=(R*1.6+8.)*(1.+1.4*k), C=R*.35+1.2+.8*k;
    float gl=in_*k*(exp(-r*r/(H*H))*.8+exp(-r/(H*2.2))*.4);
    vec3 stain=c*mix(vec3(1.),mix(mid,pale,.3),clamp(gl,0.,.9));
    float sun=dark>.5?0.:dusk.y>0.?smoothstep(.45,.95,high(p)):1.;
    c=mix(c+mid*gl,stain,sun);
    c=mix(c,vec3(1.,.98,.9),exp(-pow(r/C,4.))*min(k*1.4,1.));
  }
  float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  o=vec4(c+grain/255.*step(.002,halo+spill+dusk.y),1.);
}`;

export const rigs = new Rigs({ lamp: [V, F] });

export class Lamp {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private readonly prog: WebGLProgram;
  private readonly dark: number;
  private readonly casts = new Map<Cast, WebGLTexture>();
  private readonly sharp: number;
  private readonly pace = new Pace();
  private readonly lull: Lull;
  private scale = 1;

  constructor(
    rig: Rig,
    private readonly box: Box,
    page: Word[],
    paper: string,
    private readonly loud: Float32Array,
    evening: boolean,
  ) {
    const { canvas, gl } = rig;
    this.canvas = canvas;
    this.gl = gl;
    this.lull = new Lull(gl);
    this.prog = rig.progs.lamp!;
    gl.useProgram(this.prog);

    /* The print has to be the screen's own sharpness: it is the page. */
    const s = Math.min(
      devicePixelRatio || 1,
      Math.sqrt(7e6 / (box.w * box.h)),
      (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) / Math.max(box.w, box.h),
    );
    canvas.style.cssText = `display:block;width:${box.w}px;height:${box.h}px`;
    this.size(s);

    this.sharp = s;
    for (const i of [0, 1]) {
      gl.activeTexture(gl.TEXTURE0 + i);
      this.texture(gl.LINEAR);
    }
    this.print(0, page);
    this.print(1, []);
    gl.activeTexture(gl.TEXTURE2);
    this.texture(gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      loud.length / 4,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      loud,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const bg = rgb(paper);
    this.dark = bg[1] < 0.5 ? 1 : 0;
    const u = (n: string): WebGLUniformLocation | null => this.u(n);
    ["ink", "said", "lev", "sdf"].forEach((n, i) => gl.uniform1i(u(n), i));
    gl.uniform4f(u("box"), box.x, box.y, box.w, box.h);
    gl.uniform3fv(u("bg"), bg);
    gl.uniform1f(u("dark"), this.dark);
    const glass = this.dark ? GOLD : evening ? AMBER : HONEY;
    for (const [k, v] of Object.entries(glass))
      gl.uniform3fv(
        u(k),
        v.map((x) => x / 255),
      );

    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private size(scale: number): void {
    const { gl, canvas, box } = this;
    this.scale = scale;
    canvas.width = Math.round(box.w * scale);
    canvas.height = Math.round(box.h * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(this.u("res"), canvas.width, canvas.height);
  }

  private u(n: string): WebGLUniformLocation | null {
    if (!this.at.has(n))
      this.at.set(n, this.gl.getUniformLocation(this.prog, n));
    return this.at.get(n)!;
  }

  private texture(filter: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, filter],
      [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  /** Set the paper: 0 is the page itself, 1 what the app has typed on it.
   * `pushed` is how far down that has moved the end of the page. */
  print(sheet: 0 | 1, words: Word[], pushed = 0): void {
    const { gl } = this;
    const c = printInk(
      words,
      this.box,
      words.length ? this.sharp : 0.01,
      sheet ? undefined : pushed,
    );
    gl.activeTexture(gl.TEXTURE0 + sheet);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    c.width = 0;
  }

  /** When each of the app's words was typed, for the heat still in it. */
  lands(list: Array<{ word: Word; at: number }>): void {
    const { gl } = this;
    const d = new Float32Array(20 * 4);
    list
      .slice(0, 20)
      .forEach(({ word: w, at }, i) =>
        d.set([w.x - 2, w.x + w.w + 2, w.y + w.h / 2, at], i * 4),
      );
    gl.uniform4fv(this.u("land"), d);
    gl.uniform1i(this.u("lands"), Math.min(20, list.length));
  }

  draw(p: Pose, line?: Cast): void {
    const { gl } = this;
    if (this.pace.late() && coarser(this.scale) < this.scale)
      this.lull.first(() => this.size(coarser(this.scale)));
    if (this.lull.on) return;
    const u = (n: string): WebGLUniformLocation | null => this.u(n);
    gl.uniform1f(u("T"), p.t);
    gl.uniform4f(u("tube"), p.a, p.b, p.y, p.r);
    gl.uniform4f(u("pose"), p.heat, p.alpha, 0, p.said);
    gl.uniform3f(u("spot"), p.dot?.x ?? 0, p.dot?.y ?? 0, p.dot?.k ?? 0);
    gl.uniform4f(u("more"), p.lag, p.amp, p.room, this.loud.length / 4);
    const c = p.caret;
    gl.uniform4f(u("caret"), c?.x ?? 0, c?.y ?? 0, c?.h ?? 0, 0);
    gl.uniform1f(u("caretOn"), c?.on ?? 0);
    const dusk = this.dark ? 0 : (p.dusk ?? 0);
    gl.uniform2f(u("dusk"), dusk, dusk > 0 ? 1 : 0);

    const rise = new Float32Array(32);
    let hold = 0;
    line?.words.slice(0, 8).forEach((w, i) => {
      const up = p.t - w.at;
      /* Up fast, a little past, and settle: glass that was just liquid. */
      const grow =
        up < 0 ? 0 : 1 - Math.exp(-up * 11) * Math.cos(up * 17) * 1.0;
      const left = p.t - line.until;
      const sink = left < 0 ? 1 : Math.max(0, 1 - left / SINK);
      const r = Math.max(0, grow) * sink * (2 - sink);
      hold = Math.max(hold, Math.min(1, r));
      rise.set([w.a, w.b, r, Math.exp(-Math.max(0, up) * 1.7) * 0.7], i * 4);
    });
    gl.uniform1i(u("words"), line ? Math.min(8, line.words.length) : 0);
    gl.uniform4fv(u("word"), rise);
    gl.uniform1f(u("hold"), hold);
    if (line) {
      gl.activeTexture(gl.TEXTURE3);
      const had = this.casts.get(line);
      if (had) gl.bindTexture(gl.TEXTURE_2D, had);
      else {
        this.casts.set(line, this.texture(gl.LINEAR));
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R16F,
          line.pw,
          line.ph,
          0,
          gl.RED,
          gl.FLOAT,
          line.pixels,
        );
      }
      gl.uniform4f(u("lineA"), line.x, line.w, line.h, line.base);
      /* Standing on the tube, not in it, and the smaller they are the more it
         matters; and a hairline serif is no kind of glass, so every stroke is a
         little fatter than it was cut. */
      gl.uniform4f(
        u("lineB"),
        -p.r * Math.max(0.72, Math.min(1.15, 1.6 - line.size * 0.0065)),
        line.size * 0.012 + 0.4,
        Math.min(REACH - 2, p.r * 0.6 + 1),
        line.size * 0.055 + 1,
      );
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
