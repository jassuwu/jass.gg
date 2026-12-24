/**
 * INK. The material the wordmark is written in, for the few seconds it is
 * wet. `ink-arrive.ts` uses a puddle of it under the signature on load;
 * `ink-pen.ts` floods the page with it when someone takes the pen. Neither
 * ever touches the document: this draws one transparent canvas over the page
 * and taking the canvas away IS the page coming back.
 *
 * WHAT IS SIMULATED, and what is only drawn to look it. A height-field solver
 * that was right about thin films would be slower and tamer than this, and
 * the site has already learned that lesson on the 404: rendering carries the
 * look. So the state is a handful of fields, each doing one honest job:
 *
 *   body    where there is ink at all. A phase field: its half-way contour is
 *           the edge of the puddle, and an Allen-Cahn step rounds that edge
 *           the way surface tension does, so strokes that touch grow a neck.
 *   volume  how much of it is still liquid. It levels, sags downhill, lifts
 *           the edge where there is too much of it, and evaporates. Height,
 *           gloss and refraction all come from here, which is why a stroke
 *           goes flat by itself as it dries.
 *   reach   how far the paper has drunk. A front that walks one cell a step
 *           and pays for every cell: dear in blank paper, where fibre noise
 *           makes it feather, cheap along printed letters, where it runs from
 *           word to word. That one cost is the whole of "the text drinks".
 *   damp    which letters are wet right now, and so shine and can be smeared.
 *   drift   where the paper's own print has been dragged to: a displacement
 *           map, advected by the pen's wake, so smeared words stay as sharp
 *           as the page was. Easing it to zero un-smears them exactly.
 *   flow    the wake: velocity, made divergence-free, so a drag curls.
 *
 * Drops are not in the grid. They are particles owned by the caller, drawn in
 * afresh each frame, because a bead that slides must not smear itself.
 *
 * COLOUR comes from the page's own tokens. Text under ink turns `on-accent`,
 * exactly as it does under `::selection`: lime with near-black type on it is
 * already this site's word for "the reader touched this".
 */
import { letGo } from "./let-go";

const VERT = `#version 300 es
in vec2 a;out vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0,1);}`;

/* Fields keep their first row at the top, like the page; the screen doesn't. */
const VERT_SCREEN = `#version 300 es
in vec2 a;out vec2 v;void main(){v=vec2(a.x,-a.y)*.5+.5;gl_Position=vec4(a,0,1);}`;

const HEAD = `#version 300 es
precision highp float;precision highp sampler2D;in vec2 v;out vec4 o;
`;

/* Cubic B-spline in four bilinear reads. The film lives on a one-pixel grid
   and is looked at through a two-pixel screen; bilinear alone facets every
   highlight along the grid. */
const CUBIC = `
vec4 cubic(sampler2D t,vec2 p){
  vec2 s=vec2(textureSize(t,0));p=p*s-.5;vec2 i=floor(p),f=p-i,f2=f*f,f3=f2*f;
  vec2 w0=(1.-3.*f+3.*f2-f3)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3;
  vec2 a=w0+w1,b=w2+w3,q=(i-.5+w1/a)/s,r=(i+1.5+w3/b)/s;
  return (texture(t,q)*a.x+texture(t,vec2(r.x,q.y))*b.x)*a.y
        +(texture(t,vec2(q.x,r.y))*a.x+texture(t,r)*b.x)*b.y;}
`;

const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
`;

/* Stamps: tapered capsules, instanced. `m` is what the capsule leaves:
   body, volume, reach, damp. */
const STAMP_V = `#version 300 es
in vec2 a;in vec4 s;in vec4 m;in vec4 k;uniform vec2 size;
out vec2 p;flat out vec4 S,M,K;
void main(){S=s;M=m;K=k;float r=max(k.x,k.y)+k.z+2.;
  vec2 lo=min(s.xy,s.zw)-r,hi=max(s.xy,s.zw)+r;p=mix(lo,hi,a*.5+.5);
  gl_Position=vec4(p/size*2.-1.,0,1);}`;
const STAMP_F = `#version 300 es
precision highp float;in vec2 p;flat in vec4 S,M,K;out vec4 o;${NOISE}
void main(){vec2 d=S.zw-S.xy;float l=dot(d,d),t=l>0.?clamp(dot(p-S.xy,d)/l,0.,1.):0.;
  vec2 q=p-S.xy-d*t;float r=mix(K.x,K.y,t),e=length(q),w=max(K.z,.01);
  float b=smoothstep(r+w,r-w,e);
  ${/* a brush running out of ink splits into bristles along its travel */ ""}
  if(K.w>0.){vec2 n=l>0.?normalize(vec2(-d.y,d.x)):vec2(1,0);
    float across=dot(p,n)*.9,along=dot(p,vec2(n.y,-n.x))*.06;
    b*=smoothstep(K.w-.32,K.w+.08,vn(vec2(across,along)+7.)*.75+.35*b);}
  float dome=sqrt(clamp(1.-e*e/(r*r+.01),0.,1.));
  o=vec4(M.x*b,M.y*mix(b,dome,.55)*b,M.z*smoothstep(r+w,r,e),M.w*b);}`;

/* The pen's wake: velocity laid along a capsule. */
const PUSH_F = `#version 300 es
precision highp float;in vec2 p;flat in vec4 S,M,K;out vec4 o;
void main(){vec2 d=S.zw-S.xy;float l=dot(d,d),t=l>0.?clamp(dot(p-S.xy,d)/l,0.,1.):0.;
  float e=length(p-S.xy-d*t)/K.x;float g=exp(-e*e*1.6);o=vec4(M.xy*g,0,g);}`;

/* The sheet itself, laid once: grain in red, fibres in green. Fibres are thin
   ridges the ink can run along, lying every which way, so the bleed grows
   whiskers rather than a halo. */
const SHEET = `${HEAD}${NOISE}uniform vec2 size;
void main(){vec2 p=v*size;
  float grain=vn(p*.55)*.6+vn(p*vec2(.12,.5)+9.)*.4;
  float hair=max(1.-abs(2.*vn(p*vec2(.9,.34)+3.)-1.)*2.4,1.-abs(2.*vn(p*vec2(.3,.95)+17.)-1.)*2.4);
  o=vec4(grain,max(hair,0.),0,1);}`;

const FILM = `${HEAD}
uniform sampler2D F,U,T,D,S;uniform vec2 size,org;uniform vec4 well;uniform vec2 fall;uniform float dt,cell,lod,evap,bleed,run,sag,soak,shrink,thirst,grip;
void main(){
  vec2 px=cell/size,p=v*size;
  vec2 u=texture(U,v).xy*grip;
  vec2 b=v-u*dt/size;
  bool still=dot(u,u)<4.;
  vec4 f=still?texture(F,v):texture(F,b);
  vec4 n=texture(F,b-vec2(0,px.y)),s=texture(F,b+vec2(0,px.y)),
       w=texture(F,b-vec2(px.x,0)),e=texture(F,b+vec2(px.x,0)),
       nw=texture(F,b-px),se=texture(F,b+px),
       ne=texture(F,b+vec2(px.x,-px.y)),sw=texture(F,b+vec2(-px.x,px.y));
  ${/* dry, and nothing next to it: most of the page, most of the time */ ""}
  vec4 all=f+n+s+w+e+nw+ne+sw+se;
  if(all.r+all.g+all.b+all.a<.004){o=vec4(0);return;}
  vec2 paper=texture(S,v).xy;float grain=paper.x,hair=paper.y;
  ${/* body: curvature rounds it, volume pushes its edge out, paper pins it */ ""}
  float wet=smoothstep(.01,.12,max(f.g,max(max(n.g,s.g),max(w.g,e.g))));
  vec4 av=(2.*(n+s+w+e)+nw+ne+sw+se)/12.;
  float R=f.r;
  float lift=clamp((max(f.g,av.g)*4.-.9)*.32,0.,.36);
  ${/* the inkwell keeps its level: never dry, never more than it was */ ""}
  vec2 wq=step(well.xy,p)*step(p,well.zw);float inwell=wq.x*wq.y;lift*=1.-inwell;
  R+=max(wet,step(.001,shrink))*(.34*(av.r-R)+2.1*R*(1.-R)*(R-.5+lift*(.55+.9*grain)-shrink*(.7+.6*grain)));
  ${/* sag: what is too thick to hold slides, and leaves the paper wet above */ ""}
  vec4 up=texture(F,b-fall*px),dn=texture(F,b+fall*px);
  float g4=up.g*4.;
  R=max(R,mix(R,up.r,clamp(sag*(1.-.85*inwell)*g4*g4*(.4+1.2*grain),0.,.6)*wet));
  R=clamp(R,0.,1.);
  ${/* volume: levels inside the body, drifts down, dries */ ""}
  float open=smoothstep(.12,.45,R);
  float G=f.g+(av.g/max(av.r,.15)*f.r-f.g)*.22*open*wet;
  float down=smoothstep(.2,.55,dn.r);
  G+=run*(up.g*up.g*4.*open-f.g*f.g*4.*down);
  ${
    /* the inkwell never runs out, so whatever spills from it has to go off at
     the old rate or it spills for as long as the pen is out */ ""
  }
  vec2 sq=step(well.xy-30.,p)*step(p,well.zw+vec2(30,120));
  float air=mix(evap,max(evap,.024),sq.x*sq.y*step(1.,well.z));
  G=max(0.,G-dt*air*(.55+.9*grain)*(1.6-.6*smoothstep(.5,1.,R)));
  G=max(G,.2*inwell*smoothstep(.45,.8,R));
  G*=mix(.9,1.,smoothstep(.04,.3,R));
  ${/* reach: the front pays for every cell it takes */ ""}
  vec2 q=(p+texture(D,v).xy+org)/size;
  float ink=textureLod(T,q,lod+1.6).a;
  float road=smoothstep(.04,.2,ink)*thirst;
  float cost=mix(mix(.95,.17,smoothstep(.1,.9,hair))/bleed,.0062+.009*grain,road)*cell;
  float c2=cost*1.414;
  float near=max(max(max(n.b,s.b)-cost,max(w.b,e.b)-cost),max(max(nw.b,ne.b),max(sw.b,se.b))-c2);
  ${/* along a line of print it takes two cells at a stride */ ""}
  near=max(near,road*max(texture(F,b-vec2(2.*px.x,0)).b,texture(F,b+vec2(2.*px.x,0)).b)-2.*cost);
  float src=smoothstep(.5,.6,R)*smoothstep(.0,.05,G);
  float B=f.b;
  float want=max(near,src);
  float grow=max(0.,want-B);
  B+=grow*mix(.35,.62,road);
  B=max(0.,B-soak*dt);
  float A=max(f.a-dt*.34,smoothstep(.004,.03,grow)*road*smoothstep(.05,.3,B));
  o=vec4(R,G,B,A);}`;

const FLOW = `${HEAD}
uniform sampler2D U,F;uniform vec2 size;uniform float dt,drag;
void main(){vec2 u=texture(U,v).xy;u=texture(U,v-u*dt/size).xy;
  vec4 f=texture(F,v);float w=smoothstep(.02,.16,f.g+f.a*.4);
  o=vec4(u*exp(-dt*drag)*mix(.55,1.,w),0,1);}`;
const DIV = `${HEAD}uniform sampler2D U;uniform vec2 px;
void main(){o=vec4(.5*(texture(U,v+vec2(px.x,0)).x-texture(U,v-vec2(px.x,0)).x
  +texture(U,v+vec2(0,px.y)).y-texture(U,v-vec2(0,px.y)).y),0,0,1);}`;
const JACOBI = `${HEAD}uniform sampler2D P,Q;uniform vec2 px;
void main(){o=vec4((texture(P,v+vec2(px.x,0)).x+texture(P,v-vec2(px.x,0)).x
  +texture(P,v+vec2(0,px.y)).x+texture(P,v-vec2(0,px.y)).x-texture(Q,v).x)*.25,0,0,1);}`;
const GRAD = `${HEAD}uniform sampler2D U,P;uniform vec2 px;
void main(){o=vec4(texture(U,v).xy-.5*vec2(texture(P,v+vec2(px.x,0)).x-texture(P,v-vec2(px.x,0)).x,
  texture(P,v+vec2(0,px.y)).x-texture(P,v-vec2(0,px.y)).x),0,1);}`;

const DRIFT = `${HEAD}uniform sampler2D D,U,F;uniform vec2 size;uniform float dt,heal;
void main(){vec2 u=texture(U,v).xy;vec4 f=texture(F,v);
  u*=smoothstep(.02,.2,f.g+f.a+f.b*.25);
  vec2 d=texture(D,v-u*dt/size).xy-u*dt;d*=heal;
  o=vec4(clamp(d,-160.,160.),0,1);}`;

/* Beads: domes for whatever is rolling or in the air this frame. */
const BEAD_F = `#version 300 es
precision highp float;in vec2 p;flat in vec4 S,M,K;out vec4 o;
void main(){vec2 d=S.zw-S.xy;float l=dot(d,d),t=l>0.?clamp(dot(p-S.xy,d)/l,0.,1.):0.;
  float e=length(p-S.xy-d*t),r=mix(K.x,K.y,t);float b=smoothstep(r+K.z,r-K.z,e);
  o=vec4(b,M.y*sqrt(clamp(1.-e*e/(r*r*1.1),0.,1.)),0,0);}`;

/* The liquid, blurred by about a capillary length. The phase field knows only
   where the edge is, so on its own a puddle is a mesa; this is what makes it
   a dome, and the same blur is the shadow and the glow it throws. */
const HAZE = `${HEAD}uniform sampler2D F,B;uniform vec2 px;uniform float first;
vec2 at(vec2 q){if(first<.5)return texture(F,q).xy;
  vec4 f=texture(F,q),b=texture(B,q);
  float body=1.-(1.-smoothstep(.3,.7,f.r))*(1.-b.r);float vol=max(f.g*smoothstep(.3,.7,f.r),b.g)*4.;
  return vec2(body*smoothstep(0.,.35,vol),body*vol);}
void main(){vec2 s=at(v)*.2042;
  s+=(at(v+px*1.4)+at(v-px*1.4))*.1520;
  s+=(at(v+px*3.3)+at(v-px*3.3))*.1640;s+=(at(v+px*5.2)+at(v-px*5.2))*.0660;s+=(at(v+px*7.1)+at(v-px*7.1))*.0159;
  o=vec4(s,0,0);}`;

/* Height at screen resolution, so the lighting pass can read neighbours. */
const RELIEF = `${HEAD}${CUBIC}
uniform sampler2D F,B,T,D,Z;uniform vec2 size,org;uniform float lod,fade,gloss;
void main(){vec4 f=cubic(F,v);vec4 b=cubic(B,v);
  if(f.r+f.a+b.r<.003){o=vec4(0);return;}
  ${/* the front of the film sits on its own grid; the eye should not */ ""}
  vec2 c=1.25/vec2(textureSize(F,0));
  f.r=mix(f.r,.25*(texture(F,v+vec2(c.x,0)).r+texture(F,v-vec2(c.x,0)).r+texture(F,v+vec2(0,c.y)).r+texture(F,v-vec2(0,c.y)).r),.7);
  float body=1.-(1.-f.r)*(1.-b.r);
  float w=clamp(fwidth(body)*.95,.012,.49);
  float edge=smoothstep(.5-w,.5+w,body)*(1.-fade);
  float vol=max(f.g*4.*smoothstep(.3,.7,f.r),b.g*4.);
  float t=clamp((body-.5)*2.6,0.,1.);
  float dome=sqrt(1.-(1.-t)*(1.-t));
  float liquid=smoothstep(.0,.35,vol);
  vec2 z=cubic(Z,v).xy;
  float H=(dome*(liquid*.9+min(vol,3.)*.5)+z.x*3.2+z.y*2.1)*step(.001,edge)*smoothstep(.5-w,.5+w,body)*liquid;
  vec2 q=(v*size+cubic(D,v).xy+org)/size;
  float damp=clamp(f.a,0.,1.)*gloss*(1.-edge)*(1.-fade);
  float g=textureLod(T,q,lod+.35).a*.5+textureLod(T,q,lod+1.1).a*.5;
  H+=damp*g*2.1;
  o=vec4(H,edge,vol,damp*g);}`;

const SHADE = `${HEAD}${CUBIC}
uniform sampler2D H,F,T,D,Z;uniform vec2 size,org,dpx,lamp;uniform vec4 well;uniform float dark,fade,ratio,tint;
uniform vec3 paper,mark,accent,onink;
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
${
  /* What the ink reflects: a dark room, one tall sash window, and a strip of
   light low on the far side. Two panes and not four, because four of them on
   a slant is a logo. Square, like everything here. */ ""
}
float pane(vec2 r,vec2 c,vec2 h,float s){vec2 d=abs(r-c)-h;return smoothstep(s,-s,max(d.x,d.y));}
float relief(vec2 q){return texture(H,q).x;}
void main(){
  vec4 h=texture(H,v);vec4 f=cubic(F,v);vec2 d=cubic(D,v).xy;vec2 p=v*size;
  vec2 z=cubic(Z,v+lamp*4./size).xy,z2=cubic(Z,v+lamp*8./size).xy;
  if(h.x+h.y+h.w+f.b+z.x+z2.x+dot(d,d)<.002){o=vec4(0);return;}
  vec2 e=dpx*1.5;
  vec2 g=vec2(relief(v+vec2(e.x,0))-relief(v-vec2(e.x,0)),relief(v+vec2(0,e.y))-relief(v-vec2(0,e.y)))*ratio/3.;
  float edge=h.y,vol=h.z,wetg=h.w;
  float liquid=smoothstep(.02,.3,vol);
  vec3 N=normalize(vec3(-g*.8,1.));
  vec2 l2=normalize(lamp);
  float slope=dot(N.xy,l2);
  vec3 lime=lin(mark),ink=lin(accent),pap=lin(paper);

  ${/* print, seen through the ink: bent, and split a little by colour */ ""}
  vec2 bend=-N.xy*(1.+.75*min(h.x,9.))*edge*liquid;
  vec2 q=p+d+org;
  vec4 t=texture(T,(q+bend)/size);
  float tr=texture(T,(q+bend*1.18)/size).a,tb=texture(T,(q+bend*.82)/size).a;
  ${/* the paper's own print, stained as far as the ink has walked */ ""}
  float far=smoothstep(.02,.22,f.b)*(1.-fade);
  vec3 print=t.a>.001?lin(t.rgb/t.a):vec3(0);
  print=mix(print,ink,far);
  float moved=smoothstep(.15,.6,length(d));
  ${/* bleed in the bare paper: a flat stain, feathered by the fibres */ ""}
  float stain=smoothstep(.3,1.,f.b);
  ${
    /* not around letters: there the ink went into the print, not the sheet. Nor
     in the inkwell, which is letters being dragged about: where they had been,
     the stain came up as a box. */ ""
  }
  vec2 wq=smoothstep(well.xy-6.,well.xy+6.,p)*smoothstep(well.zw+6.,well.zw-6.,p);
  stain*=stain*tint*(1.-edge)*(1.-fade)*(1.-wq.x*wq.y)*(1.-smoothstep(.01,.12,textureLod(T,q/size,2.6).a));
  vec3 page=mix(pap,mix(lime,ink,.25*(1.-dark)),stain*mix(.6,.55,dark));
  vec3 col=mix(page,print,t.a);
  float cover=max(max(moved,smoothstep(0.,.1,stain)),far*step(.004,t.a));
  cover=max(cover,smoothstep(0.,.05,wetg));

  ${
    /* the film itself. The side that faces the lamp reads deep, the light it
     took in comes out of the far side brighter than the colour it went in. */ ""
  }
  vec3 abyss=lin(vec3(.30,.47,.03));
  float deep=1.-exp(-h.x*.16);
  float shade_=clamp(smoothstep(-.15,.75,slope)*.95+deep*.12-.02,0.,1.);
  vec3 body=mix(lime,abyss,shade_);
  body=mix(body,lime*vec3(1.18,1.05,.85),smoothstep(.05,.6,-slope)*.9);
  body+=vec3(.9,1.,.55)*pow(smoothstep(.25,.95,-slope),2.)*.55;
  vec3 flat_=mix(ink,lime,dark);
  float rim=1.-smoothstep(.5,.9,f.r);
  flat_=mix(flat_,mix(flat_*.7,ink*.62,dark),rim*mix(.5,.3,dark));
  body=mix(flat_,body,liquid);
  ${
    /* type under ink: the selection's own colour, fringed where it bends. The
     name is not type under ink, it IS the ink, so it only deepens. */ ""
  }
  float own=t.a>.02?smoothstep(.14,.04,distance(t.rgb/t.a,accent)):0.;
  body=mix(lin(onink),body,vec3(1.)-vec3(tr,t.a,tb)*.94*(1.-own));
  body=mix(body,ink,own*t.a*mix(.3,.0,dark)*(1.-.6*liquid));

  ${/* gloss */ ""}
  vec3 R=vec3(2.*N.z*N.xy,2.*N.z*N.z-1.);
  vec2 rr=R.xy/(1.+max(R.z,-.3));
  vec2 L=lamp*.42;
  float win=pane(rr,L,vec2(.13,.2),.035);
  win*=1.-.7*pane(rr,L+vec2(0,.075),vec2(1.,.014),.012);
  float strip=pane(rr,-L*1.35,vec2(.6,.05),.06)*.3;
  float fres=pow(1.-N.z,2.5);
  float spec=win*1.1+strip+fres*.3;
  ${
    /* and the skin on it, thin enough to split light: rose, gold and blue on
     the slopes, by how steep and how thick, gone where it lies level */ ""
  }
  vec3 skin=.5+.5*cos(6.283*(h.x*.22+(1.-N.z)*1.5+slope*.35+vec3(.0,.36,.66)));
  float sheen=smoothstep(.015,.3,1.-N.z)*(1.-win);
  body=mix(body,body*mix(.45,.2,dark)+skin*skin*vec3(1.,.7,1.15)*mix(1.,1.6,dark),sheen*mix(.7,.9,dark));
  col=mix(col,body,edge)+spec*liquid*edge;

  ${/* a wet letter: the same light on a much smaller bead */ ""}
  float wg=smoothstep(.02,.35,wetg);
  vec3 gl=mix(print,mix(abyss,ink*.55,1.-dark),clamp(slope*1.5,0.,.85));
  gl=mix(gl,lime*1.1,smoothstep(.1,.7,-slope)*mix(.35,.8,dark));
  col=mix(col,mix(page,gl+spec*mix(.45,1.2,dark),t.a),wg*(1.-edge));
  cover=max(cover,edge);

  ${
    /* what it throws on the paper: a shadow, and inside the shadow the light
     that came through */ ""
  }
  float sh=clamp(z.x*.7+z.y*.25,0.,1.)*(1.-edge)*(1.-fade);
  float glow=clamp(z2.x*.35+z2.y*.45,0.,1.)*(1.-edge)*(1.-fade);
  vec3 shc=mix(enc(ink*.35),vec3(0),dark),gwc=enc(lime);
  float sa=sh*mix(.30,.0,dark),ga=glow*mix(.75,.30,dark);
  vec3 under=mix(shc,gwc,ga/max(ga+sa,.001));float ua=clamp(sa+ga,0.,1.);
  vec3 c=mix(enc(col),under,ua*(1.-edge)*(1.-t.a*.7)*step(.01,cover));
  float a=cover,ub=ua*(1.-a);
  o=vec4(c*a+under*ub,a+ub);}`;

type Uniforms = Record<string, WebGLUniformLocation>;
interface Program {
  p: WebGLProgram;
  u: Uniforms;
}
interface Target {
  t: WebGLTexture;
  f: WebGLFramebuffer;
  w: number;
  h: number;
}
interface Pair {
  a: Target;
  b: Target;
}

/** Floats per stamp: the capsule, what it leaves, and its shape. */
const STRIDE = 12;
const MAX_STAMPS = 1024;

export interface InkOptions {
  /** CSS pixels the canvas covers. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel to render at. */
  ratio: number;
  /** CSS pixels per simulation cell. */
  cell: number;
  /** The page, photographed at `ratio`, covering exactly this canvas. */
  page: HTMLCanvasElement;
  colors: InkColors;
}

export type RGB = [number, number, number];
export interface InkColors {
  dark: boolean;
  paper: RGB;
  mark: RGB;
  accent: RGB;
  onAccent: RGB;
}

export interface Capsule {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r0: number;
  r1: number;
}

/** The knobs a caller may turn while it runs. */
export interface InkTune {
  /** Volume lost per second, in quarter-units. */
  evaporate: number;
  /** How far bare paper wicks; 1 is a few pixels. */
  bleed: number;
  /** How readily volume runs downhill, and how much the edge follows. */
  run: number;
  sag: number;
  /** Which way is down, and how steeply: a unit vector on an upright page. */
  fall: [number, number];
  /** How hard the edge retreats as the ink goes off. 0 leaves it where it is. */
  shrink: number;
  /** How much printed letters drink; 0 keeps the ink to itself. */
  thirst: number;
  /** How much of the wake moves the ink itself, as against the print. */
  grip: number;
  /** Reach lost per second, for ink that must leave nothing. */
  soak: number;
  /** A box, x0 y0 x1 y1, in which the ink stays exactly as wet as it is. */
  well: [number, number, number, number];
  /** 0 is present, 1 is gone. Every natural exit walks this up. */
  fade: number;
  /** Per-step survival of the smear; 1 keeps it, less heals it. */
  heal: number;
  /** Strength of the stain in bare paper. */
  tint: number;
  /** Shine on damp letters. */
  gloss: number;
  /** Velocity damping per second. */
  drag: number;
}

export interface Ink {
  canvas: HTMLCanvasElement;
  tune: InkTune;
  /** Lay ink. `max` stamps never double up along a stroke; `add` ones do. */
  stamp(
    c: Capsule,
    leave: { body: number; volume: number; reach: number; damp: number },
    shape?: { soft?: number; bristle?: number; add?: boolean },
  ): void;
  /** Drag the liquid along a capsule at a velocity, in CSS px/s. */
  push(c: Capsule, vx: number, vy: number): void;
  /** One bead for this frame only. */
  bead(c: Capsule, volume: number): void;
  step(dt: number): void;
  /** Light it, inside `view` only when given: y0 and y1 in CSS px. */
  draw(view?: [number, number]): void;
  /** Halve the pixels lit. For a GPU that is not keeping up. */
  soften(): void;
  /** Limit work to a CSS-pixel box; everything outside is known dry. */
  region(x0: number, y0: number, x1: number, y1: number): void;
  dispose(): void;
}

const sources = {
  stamp: [STAMP_V, STAMP_F],
  push: [STAMP_V, PUSH_F],
  bead: [STAMP_V, BEAD_F],
  sheet: [VERT, SHEET],
  film: [VERT, FILM],
  flow: [VERT, FLOW],
  div: [VERT, DIV],
  jacobi: [VERT, JACOBI],
  grad: [VERT, GRAD],
  drift: [VERT, DRIFT],
  haze: [VERT, HAZE],
  relief: [VERT, RELIEF],
  shade: [VERT_SCREEN, SHADE],
} as const;
type Name = keyof typeof sources;
/** What only ink that gets pushed about has any use for. */
const WAKE: Name[] = ["push", "bead", "flow", "div", "jacobi", "grad", "drift"];

/** Ink mixed and not yet poured: a context with its shaders built. */
export interface Pot {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  prog: Record<Name, Program>;
  stirs: boolean;
  /** Pour it away. */
  lose(): void;
}

/** How long, in ms, a driver may take over the shaders. */
const LIMIT = 15e3;

/**
 * Mix the ink: the slow half, and the half that needs to know nothing about
 * the page, so it can start on a hint. Resolves to nothing where it cannot
 * run: no WebGL2, no half-float targets, a lost context. Every caller treats
 * that as "the plain page, then", which is the page anyway.
 *
 * Ink that only has to lie there and dry skips half the shaders (`stirs`
 * false), and is ready in half the time.
 */
export async function mix(stirs: boolean): Promise<Pot | undefined> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    /* No card: the name signs itself, dry. */
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return;
  const lose = (): void => letGo(gl);
  if (
    !gl.getExtension("EXT_color_buffer_half_float") &&
    !gl.getExtension("EXT_color_buffer_float")
  ) {
    lose();
    return;
  }

  /* ---- programs, compiled off the main thread where the browser can ---- */

  const make = (vs: string, fs: string): WebGLProgram => {
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    ["a", "s", "m", "k"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    return p;
  };
  const names = (Object.keys(sources) as Name[]).filter(
    (n) => stirs || !WAKE.includes(n),
  );
  /* Asked for before anything is linked: afterwards, Chrome stops the page on
     the first "are you done" to find out. */
  const par = gl.getExtension("KHR_parallel_shader_compile");
  const raw = new Map<Name, WebGLProgram>();
  for (const n of names) raw.set(n, make(sources[n][0], sources[n][1]));
  gl.flush();

  /* Every question put to the driver is a round trip to another process, and
     when that process is busy the page stands still for the answer. So there
     are few of them, with a breath between, and none until the answers should
     be free: on load, the pen is drawing the name on this same thread. The
     last program in is asked whether it is done, on behalf of all of them. A
     driver that has said nothing for LIMIT is not going to. */
  const breath = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const asked = performance.now();
  const last = raw.get(names[names.length - 1]!)!;
  do {
    if (performance.now() - asked > LIMIT) {
      lose();
      return;
    }
    await breath(8);
  } while (
    par &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(last, par.COMPLETION_STATUS_KHR)
  );
  const prog = {} as Record<Name, Program>;
  for (const [n, p] of raw) {
    await breath(0);
    /* Every program here has uniforms, so none means it did not link, and one
       round trip to the driver answers both questions. */
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    if (!count) {
      if (import.meta.env.DEV && !gl.isContextLost())
        console.warn(
          "ink:",
          n,
          gl.getProgramInfoLog(p),
          ...(gl.getAttachedShaders(p) ?? []).map((s) =>
            gl.getShaderInfoLog(s),
          ),
        );
      lose();
      return;
    }
    const u: Uniforms = {};
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i)!;
      u[info.name] = gl.getUniformLocation(p, info.name)!;
    }
    prog[n] = { p, u };
  }

  return { canvas, gl, prog, stirs, lose };
}

/** Pour it over a page. */
export function pour(pot: Pot, o: InkOptions): Ink | undefined {
  const { canvas, gl, prog, stirs, lose } = pot;
  canvas.width = Math.round(o.width * o.ratio);
  canvas.height = Math.round(o.height * o.ratio);

  /* ---- fields ---- */

  const target = (w: number, h: number, fmt: number): Target => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, val] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, val);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      0,
    );
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  };
  const pair = (w: number, h: number, fmt: number): Pair => ({
    a: target(w, h, fmt),
    b: target(w, h, fmt),
  });
  const swap = (p: Pair): void => {
    [p.a, p.b] = [p.b, p.a];
  };

  const sw = Math.ceil(o.width / o.cell);
  const sh = Math.ceil(o.height / o.cell);
  const film = pair(sw, sh, gl.RGBA16F);
  const drift = stirs ? pair(sw, sh, gl.RG16F) : pair(1, 1, gl.RG16F);
  const beads = target(sw, sh, gl.RGBA16F);
  /* The wake is smooth; half the cells carry it. */
  const fw = Math.ceil(sw / 2);
  const fh = Math.ceil(sh / 2);
  const [uw, uh] = stirs ? [fw, fh] : [1, 1];
  const flow = pair(uw, uh, gl.RGBA16F);
  const press = pair(uw, uh, gl.R16F);
  const div = target(uw, uh, gl.R16F);
  const haze = pair(fw, fh, gl.RG16F);
  const paper = target(sw, sh, gl.RG8);
  let relief = target(canvas.width, canvas.height, gl.RGBA16F);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    lose();
    return;
  }

  const page = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, page);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.page);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  /* ---- geometry ---- */

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const full = gl.createVertexArray();
  gl.bindVertexArray(full);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const many = gl.createVertexArray();
  gl.bindVertexArray(many);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const inst = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  gl.bufferData(gl.ARRAY_BUFFER, MAX_STAMPS * STRIDE * 4, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i + 1);
    gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    gl.vertexAttribDivisor(i + 1, 1);
  }

  const queue = () => ({ d: new Float32Array(MAX_STAMPS * STRIDE), n: 0 });
  const lay = queue();
  const add = queue();
  const shove = queue();
  const drops = queue();
  const put = (
    q: ReturnType<typeof queue>,
    c: Capsule,
    m: [number, number, number, number],
    soft: number,
    bristle: number,
  ): void => {
    if (q.n >= MAX_STAMPS) return;
    q.d.set(
      [c.x0, c.y0, c.x1, c.y1, ...m, c.r0, c.r1, soft, bristle],
      q.n * STRIDE,
    );
    q.n++;
  };

  /* ---- running a pass ---- */

  let box: [number, number, number, number] = [0, 0, o.width, o.height];
  const into = (t: Target | null, fresh = false): void => {
    const w = t ? t.w : canvas.width;
    const h = t ? t.h : canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    gl.viewport(0, 0, w, h);
    const kx = w / o.width;
    const ky = h / o.height;
    const x = Math.floor(box[0] * kx);
    const y = Math.floor(box[1] * ky);
    const x1 = Math.ceil(box[2] * kx);
    const y1 = Math.ceil(box[3] * ky);
    /* Everything is stored top row first; only the screen is upside down. */
    gl.scissor(x, t ? y : h - y1, Math.max(0, x1 - x), Math.max(0, y1 - y));
    if (fresh) gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const use = (n: Name): Program => {
    gl.useProgram(prog[n].p);
    return prog[n];
  };
  const bind = (p: Program, tex: Record<string, WebGLTexture>): void => {
    let i = 0;
    for (const [k, t] of Object.entries(tex)) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (p.u[k]) gl.uniform1i(p.u[k], i);
      i++;
    }
  };
  const pass = (): void => {
    gl.bindVertexArray(full);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const flush = (n: Name, q: ReturnType<typeof queue>): void => {
    const p = use(n);
    gl.uniform2f(p.u.size!, o.width, o.height);
    gl.bindVertexArray(many);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, q.d, 0, q.n * STRIDE);
    gl.enable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.n);
    gl.disable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    q.n = 0;
  };

  gl.enable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);

  const tune: InkTune = {
    evaporate: 0.024,
    bleed: 1,
    run: 0.05,
    sag: 0.1,
    shrink: 0,
    thirst: 1,
    grip: 1,
    fall: [0, 1],
    well: [0, 0, 0, 0],
    soak: 0,
    fade: 0,
    heal: 1,
    tint: 1,
    gloss: 1,
    drag: 5,
  };
  const lod = Math.max(0, Math.log2(o.cell * o.ratio));
  const c = o.colors;
  {
    const p = use("sheet");
    into(paper);
    gl.uniform2f(p.u.size!, o.width, o.height);
    pass();
  }
  /* The wake is worth solving only while something is moving. */
  let stir = 0;

  const settle = (): void => {
    const px = [1 / fw, 1 / fh] as const;
    let p = use("div");
    into(div);
    bind(p, { U: flow.a.t });
    gl.uniform2f(p.u.px!, ...px);
    pass();
    p = use("jacobi");
    gl.uniform2f(p.u.px!, ...px);
    for (let i = 0; i < 14; i++) {
      into(press.b);
      bind(p, { P: press.a.t, Q: div.t });
      pass();
      swap(press);
    }
    p = use("grad");
    into(flow.b);
    bind(p, { U: flow.a.t, P: press.a.t });
    gl.uniform2f(p.u.px!, ...px);
    pass();
    swap(flow);
  };

  return {
    canvas,
    tune,
    stamp(cap, l, s = {}) {
      put(
        s.add ? add : lay,
        cap,
        [l.body, l.volume / 4, l.reach, l.damp],
        s.soft ?? 1.5,
        s.bristle ?? 0,
      );
    },
    push(cap, vx, vy) {
      put(shove, cap, [vx, vy, 0, 0], 0, 0);
    },
    bead(cap, volume) {
      put(drops, cap, [1, volume / 4, 0, 0], Math.min(1.6, cap.r0), 0);
    },
    region(x0, y0, x1, y1) {
      box = [
        Math.max(0, x0),
        Math.max(0, y0),
        Math.min(o.width, x1),
        Math.min(o.height, y1),
      ];
    },
    step(dt) {
      if (lay.n) {
        into(film.a);
        gl.blendEquation(gl.MAX);
        gl.blendFunc(gl.ONE, gl.ONE);
        flush("stamp", lay);
      }
      if (add.n) {
        into(film.a);
        /* screen: two half-full puddles make a fuller one, never past full */
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        flush("stamp", add);
      }
      if (shove.n) {
        into(flow.a);
        /* toward the pen's velocity, not on top of it: a slow second pass
           over the same ink must not double its speed */
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        flush("push", shove);
        stir = 1;
      }
      if (stir > 0.004) {
        settle();
        const p = use("flow");
        into(flow.b);
        bind(p, { U: flow.a.t, F: film.a.t });
        gl.uniform2f(p.u.size!, o.width, o.height);
        gl.uniform1f(p.u.dt!, dt);
        gl.uniform1f(p.u.drag!, tune.drag);
        pass();
        swap(flow);
        stir *= Math.exp(-dt * tune.drag);
        if (stir <= 0.004) {
          for (const t of [flow.a, flow.b, press.a, press.b]) into(t, true);
        }
      }
      if (stirs && (stir > 0 || tune.heal < 1)) {
        const p = use("drift");
        into(drift.b);
        bind(p, { D: drift.a.t, U: flow.a.t, F: film.a.t });
        gl.uniform2f(p.u.size!, o.width, o.height);
        gl.uniform1f(p.u.dt!, dt);
        gl.uniform1f(p.u.heal!, tune.heal);
        pass();
        swap(drift);
      }
      const p = use("film");
      into(film.b);
      bind(p, {
        F: film.a.t,
        U: flow.a.t,
        T: page,
        D: drift.a.t,
        S: paper.t,
      });
      gl.uniform2f(p.u.size!, o.width, o.height);
      gl.uniform2f(p.u.org!, 0, 0);
      gl.uniform1f(p.u.dt!, dt);
      gl.uniform1f(p.u.cell!, o.cell);
      gl.uniform1f(p.u.lod!, lod);
      gl.uniform1f(p.u.evap!, tune.evaporate);
      gl.uniform1f(p.u.bleed!, tune.bleed);
      const steep = Math.min(1.6, Math.hypot(...tune.fall));
      gl.uniform2f(
        p.u.fall!,
        tune.fall[0] / (steep || 1),
        tune.fall[1] / (steep || 1),
      );
      gl.uniform1f(p.u.run!, tune.run * steep);
      gl.uniform1f(p.u.sag!, tune.sag * steep);
      gl.uniform1f(p.u.soak!, tune.soak);
      gl.uniform4f(p.u.well!, ...tune.well);
      gl.uniform1f(p.u.grip!, tune.grip);
      gl.uniform1f(p.u.shrink!, tune.shrink);
      gl.uniform1f(p.u.thirst!, tune.thirst);
      pass();
      swap(film);
    },
    soften() {
      canvas.width = Math.round(canvas.width * 0.72);
      canvas.height = Math.round(canvas.height * 0.72);
      gl.deleteTexture(relief.t);
      gl.deleteFramebuffer(relief.f);
      into(null);
      relief = target(canvas.width, canvas.height, gl.RGBA16F);
    },
    draw(view) {
      const whole = box;
      if (view)
        box = [
          box[0],
          Math.min(Math.max(box[1], view[0]), box[3]),
          box[2],
          Math.max(Math.min(box[3], view[1]), box[1]),
        ];
      into(beads, true);
      if (drops.n) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        flush("bead", drops);
      }
      let p = use("haze");
      for (const first of [1, 0]) {
        into(haze.b);
        bind(p, { F: first ? film.a.t : haze.a.t, B: beads.t });
        const r = 1 / o.cell;
        gl.uniform2f(p.u.px!, first ? r / sw : 0, first ? 0 : r / sh);
        gl.uniform1f(p.u.first!, first);
        pass();
        swap(haze);
      }
      p = use("relief");
      into(relief);
      bind(p, {
        F: film.a.t,
        B: beads.t,
        T: page,
        D: drift.a.t,
        Z: haze.a.t,
      });
      gl.uniform2f(p.u.size!, o.width, o.height);
      gl.uniform2f(p.u.org!, 0, 0);
      gl.uniform1f(p.u.lod!, Math.max(0, Math.log2(o.ratio)));
      gl.uniform1f(p.u.fade!, tune.fade);
      gl.uniform1f(p.u.gloss!, tune.gloss);
      pass();

      p = use("shade");
      into(null, true);
      bind(p, {
        H: relief.t,
        F: film.a.t,
        T: page,
        D: drift.a.t,
        Z: haze.a.t,
      });
      gl.uniform2f(p.u.size!, o.width, o.height);
      gl.uniform2f(p.u.org!, 0, 0);
      gl.uniform2f(p.u.dpx!, 1 / canvas.width, 1 / canvas.height);
      gl.uniform1f(p.u.ratio!, canvas.width / o.width);
      gl.uniform1f(p.u.dark!, c.dark ? 1 : 0);
      gl.uniform1f(p.u.fade!, tune.fade);
      gl.uniform1f(p.u.tint!, tune.tint);
      gl.uniform4f(p.u.well!, ...tune.well);
      gl.uniform2f(p.u.lamp!, -0.62, -0.78);
      gl.uniform3f(p.u.paper!, ...c.paper);
      gl.uniform3f(p.u.mark!, ...c.mark);
      gl.uniform3f(p.u.accent!, ...c.accent);
      gl.uniform3f(p.u.onink!, ...c.onAccent);
      pass();
      box = whole;
    },
    dispose() {
      lose();
      canvas.remove();
    },
  };
}
