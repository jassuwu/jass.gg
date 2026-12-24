/**
 * THE LIGHT (better-splitwise's receipt, the renderer).
 *
 * WebGL2, hand-written, no library. Four passes. The first looks at the
 * paper from the lamp and writes down what is in the way and how high it is
 * off the page. The next two paint the page: a shadow whose softness is that
 * height, so it tightens to a line where the paper touches. The last paints
 * the paper itself, per pixel: a coated side and a plain one, light coming
 * through from behind, print showing through when it curls over, the head's
 * banding, the pink of the end of the roll, torn edges with their fibres out,
 * and whatever the reader's warm finger has done to it.
 *
 * Nothing is drawn where there is no paper and no shadow, so the page stays
 * the page. The context is let go when the act ends.
 */
import { carded, linked, Lull, snug } from "@/scripts/gl-rig";
import { letGo } from "@/scripts/let-go";

import { DEPTH, type Sheet } from "./better-splitwise-paper";
import { HUES, LENGTH, PEOPLE, WIDTH } from "./better-splitwise-bill";

const CTL_W = 256;
const CTL_H = 16;
export const HEAT_W = 150;
export const HEAT_H = 320;
export const LANE = 256;

/** A css colour as light, written the way GLSL wants it. */
const glsl = (hex: string): string =>
  `vec3(${[1, 3, 5]
    .map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)
    .map((c) => c.toFixed(4))
    .join(",")})`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const SHEET_VS = `${COMMON}
layout(location=0) in vec2 a;
uniform sampler2D uCtl;
uniform int uBase;
uniform ivec2 uN;
uniform vec4 uRect;
uniform vec4 uView;
uniform vec3 uL;
uniform float uPad,uZoom;
uniform int uMode;
out vec3 vP; out vec3 vU; out vec3 vV; out vec2 vC;
vec3 g0(int i,int j){ int k=uBase+j*uN.x+i; return texelFetch(uCtl,ivec2(k%${CTL_W},k/${CTL_W}),0).xyz; }
vec3 g1(int i,int j){
  if(i<0) return 2.*g0(0,j)-g0(1,j);
  if(i>=uN.x) return 2.*g0(uN.x-1,j)-g0(uN.x-2,j);
  return g0(i,j);
}
vec3 g2(int i,int j){
  if(j<0) return 2.*g1(i,0)-g1(i,1);
  if(j>=uN.y) return 2.*g1(i,uN.y-1)-g1(i,uN.y-2);
  return g1(i,j);
}
vec4 b(float f){ float g=1.-f; return vec4(g*g*g,3.*f*f*f-6.*f*f+4.,-3.*f*f*f+3.*f*f+3.*f+1.,f*f*f)/6.; }
vec4 d(float f){ float g=1.-f; return vec4(-g*g,3.*f*f-4.*f,-3.*f*f+2.*f+1.,f*f)/2.; }
void main(){
  vec2 span=uRect.zw-uRect.xy;
  vC=uRect.xy-uPad+a*(span+2.*uPad);
  vec2 n=vec2(uN-1);
  vec2 t=(vC-uRect.xy)/span*n;
  vec2 tc=clamp(t,vec2(0),n);
  ivec2 c=ivec2(min(floor(tc),n-1.));
  vec2 f=tc-vec2(c);
  vec4 bx=b(f.x),by=b(f.y),dx=d(f.x),dy=d(f.y);
  vec3 P=vec3(0),U=vec3(0),V=vec3(0);
  for(int j=0;j<4;j++){
    vec3 r=vec3(0),s=vec3(0);
    for(int i=0;i<4;i++){ vec3 q=g2(c.x+i-1,c.y+j-1); r+=q*bx[i]; s+=q*dx[i]; }
    P+=r*by[j]; U+=s*by[j]; V+=r*dy[j];
  }
  P+=U*(t.x-tc.x)+V*(t.y-tc.y);
  vP=P; vU=U; vV=V;
  if(uMode==1){
    vec2 q=P.xy-uL.xy/uL.z*P.z;
    q=uView.zw+(q-uView.zw)*uZoom;
    gl_Position=vec4(q/uView.xy*vec2(2,-2)+vec2(-1,1),1.-2.*clamp(P.z/600.,0.,1.),1);
  } else {
    float w=(${DEPTH.toFixed(1)}-P.z)/${DEPTH.toFixed(1)};
    vec2 e=(uView.zw/uView.xy)*vec2(2,-2)+vec2(-1,1);
    vec2 q=(P.xy-uView.zw)*uZoom/uView.xy*vec2(2,-2);
    gl_Position=vec4(q+e*w,(-P.z/900.)*w,w);
  }
}`;

/* Shared by the paper's edge in every pass: where one sheet stops is exactly
   where its neighbour starts, because both ask the same function. */
const EDGE = `
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float vn(float x){ float i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(h1(i),h1(i+1.),f); }
float rag(float s,float k){ return (vn(s*.05+k)-.5)*5.4+(vn(s*.23+k*1.7)-.5)*2.6+(vn(s*.95+k*3.1)-.5)*1.3; }
uniform vec4 uRect,uKind,uSeed,uFront,uDir;
float saw(float s){ return abs(fract(s/5.)-.5)*5.; }
/* signed distance inside, and how torn, for each of the four edges */
void edges(vec2 c,out vec4 dist,out vec4 torn){
  vec4 along=vec4(c.y,c.x,c.y,c.x);
  vec4 raw=vec4(c.x-uRect.x,c.y-uRect.y,uRect.z-c.x,uRect.w-c.y);
  for(int e=0;e<4;e++){
    float sgn=e<2?1.:-1.;
    torn[e]=0.;
    if(uKind[e]>1.5){
      torn[e]=step(0.,(uFront[e]-along[e])*uDir[e]);
      raw[e]-=sgn*rag(along[e],uSeed[e]);
      if(torn[e]<.5) raw[e]+=e<2?.4:1.;
    } else if(uKind[e]>.5) raw[e]-=saw(along[e])*1.1;
  }
  dist=raw;
}`;

const SHADOW_FS = `${COMMON}
in vec3 vP; in vec3 vU; in vec3 vV; in vec2 vC;
uniform float uClip;
${EDGE}
out vec4 o;
void main(){
  vec4 d,t; edges(vC,d,t);
  if(min(min(d.x,d.y),min(d.z,d.w))<0.||vC.y<uClip) discard;
  o=vec4(1.,clamp(vP.z/300.,0.,1.),0.,1.);
}`;

const SHEET_FS = `${COMMON}
in vec3 vP; in vec3 vU; in vec3 vV; in vec2 vC;
uniform sampler2D uInk,uHeat,uLane,uShadow,uNoise;
uniform vec4 uView;
uniform vec3 uL;
uniform float uClip,uScan,uScanOn,uDark,uFade,uZoom;
uniform vec3 uBarA,uBarB;
uniform vec2 uPush; /* where the last light is, and how much of it */
${EDGE}
out vec4 o;
const vec3 HUE[${PEOPLE.length + 1}]=vec3[](vec3(1),${PEOPLE.map((p) => glsl(p.hue)).join(",")});
float occl(vec2 q,float z,float r){
  float s=0.;
  for(int i=0;i<8;i++){
    float k=float(i); float a=k*2.39996+1.; float m=sqrt((k+.5)/8.)*r;
    vec4 t=textureLod(uShadow,(q+vec2(cos(a),sin(a))*m)/uView.xy*vec2(1,-1)+vec2(0,1),1.);
    float hz=t.g/max(t.r,.01)*300.;
    s+=t.r*smoothstep(5.,16.,hz-z);
  }
  return s/8.;
}
void main(){
  vec4 d,torn; edges(vC,d,torn);
  float aa=max(fwidth(vC.x),fwidth(vC.y))*.75;
  vec4 nz=texture(uNoise,vC/150.);
  vec4 fine=texture(uNoise,vC/41.+.37);
  /* fibres: the torn edge is not a line, it is a fringe */
  vec4 e=d+torn*((fine.a-.5)*2.6+(fine.b-.5)*1.2);
  float inside=min(min(e.x,e.y),min(e.z,e.w));
  float alpha=smoothstep(-aa,aa,inside);
  float clip=vC.y-uClip;
  alpha*=smoothstep(-aa,aa,clip);
  if(alpha<.02) discard;
  float rim=0.;
  for(int i=0;i<4;i++) rim=max(rim,torn[i]*(1.-smoothstep(.3,2.+2.6*vn(vC.x*.31+vC.y*.29+uSeed[i]),d[i])));

  vec3 U=normalize(vU),V=normalize(vV);
  vec3 N=normalize(cross(vU,vV));
  vec3 eye=normalize(vec3(uView.zw,${DEPTH.toFixed(1)})-vP);
  float face=sign(dot(N,eye)); if(face==0.) face=1.;
  bool back=face<0.;

  /* crumple, then grain: slopes, not bumps drawn on */
  vec2 sl=(nz.rg-.5)*.055+(texture(uNoise,vC/620.+.11).rg-.5)*.17;
  vec2 gr=(fine.rg-.5)*.035;
  vec3 Nb=normalize(N*1.-(U*(sl.x+gr.x)+V*(sl.y+gr.y))*.62);
  vec3 Nr=normalize(N*1.-(U*(sl.x+gr.x*2.)+V*(sl.y+gr.y*2.))*5.);
  vec3 F=Nb*face;

  /* print */
  vec2 iuv=vC/vec2(${WIDTH.toFixed(1)},${LENGTH.toFixed(3)});
  vec4 lane=texture(uLane,vec2(iuv.y,.5));
  vec2 ink2=back?textureLod(uInk,iuv,1.7).rg:texture(uInk,iuv,-.45).rg;
  float heads=.90+.10*sin(vC.y*5.2)*.5;
  float col=vC.x*1.92;
  float streak=1.-.55*smoothstep(.972,.99,h1(floor(col)+3.))*step(.25,vn(vC.y*.021+floor(col)));
  float band=.86+.14*vn(vC.y*.09+4.)+.10*(vn(vC.x*.035+9.)-.5);
  float drop=1.-.42*smoothstep(.60,.80,nz.b)*smoothstep(.35,.7,fine.b);
  float ink=ink2.r*heads*streak*band*drop;
  float burn=smoothstep(0.,.55,lane.g*1.5-(fine.b*.35+.12))*ink2.g*(.9+.1*fine.b);
  ink=max(min(ink*1.22,.96),burn);
  ink*=1.-rim;
  float heat=texture(uHeat,iuv).r;
  float speck=(fine.b-.5)*.34+(nz.b-.5)*.22;
  float scorch=smoothstep(.04,.92,heat+speck*smoothstep(0.,.25,heat)*(1.-heat*.6));

  /* the stock */
  vec3 stock=back?vec3(.875,.862,.83):vec3(.90,.892,.872);
  stock*=1.+(fine.b-.5)*.045+(nz.b-.5)*.05;
  stock=mix(stock,vec3(.975,.965,.94),rim);
  /* where the skin stops and the core starts there is a step, and it shades */
  stock*=1.-.20*rim*(1.-rim)*4.*.5;
  /* the end of the roll coming: dye off the core, in from the side, and it
     runs along the fibres as it goes */
  float near=1.-smoothstep(60.,520.,vC.y+30.*vn(vC.y*.03));
  float reach=(13.+27.*near+11.*(vn(vC.y*.045+20.)-.5)+5.*(vn(vC.y*.3)-.5))*smoothstep(0.,.30,near);
  float fromR=${WIDTH.toFixed(1)}-vC.x;
  float wick=(fine.a-.5)*7.+(nz.b-.5)*9.;
  float pink=(1.-smoothstep(reach*.35,reach+7.,fromR+wick))*smoothstep(.02,.35,near)*(1.-rim*.35);
  stock*=mix(vec3(1),vec3(1.,.075,.27),pink*(back?.62:.93)*(.80+.40*nz.b));

  /* whose it is: read by the scan, and gone over in their own highlighter. It
     runs dry along the stroke, and it is wet at the ends of one. */
  int whose=int(texelFetch(uInk,ivec2(iuv*vec2(textureSize(uInk,0))),0).b*${(255 / HUES).toFixed(1)}+.5);
  vec3 hue=HUE[whose];
  float felt=.80+.13*vn(vC.y*.55+vC.x*.012)+.12*(fine.b-.5);
  float wash=whose>0?smoothstep(.15,.95,lane.g*1.25-.2*vn(vC.x*.04+vC.y*.3))*felt*(1.-rim):0.;
  stock*=mix(vec3(1),hue,wash*(back?.45:.92));
  vec3 inkc=mix(vec3(.058,.047,.092),hue*hue*.16+.008,burn);
  float seen=back?.42:.97;
  vec3 alb=mix(stock,inkc,clamp(ink,0.,1.)*seen);
  /* heat: lilac, then violet, then ink, then nothing left to turn */
  vec3 sc=mix(vec3(.47,.33,.92),vec3(.17,.045,.66),smoothstep(.02,.36,scorch));
  sc=mix(sc,vec3(.040,.014,.23),smoothstep(.34,.70,scorch));
  sc=mix(sc,vec3(.012,.009,.032),smoothstep(.66,1.,scorch));
  alb=mix(alb,sc,smoothstep(0.,.42,scorch)*(back?.42:.98));

  /* the lamp */
  vec2 q=vP.xy-uL.xy/uL.z*vP.z;
  q=uView.zw+(q-uView.zw)*uZoom;
  float sh=1.-occl(q,vP.z,(5.+vP.z*.05)*uZoom)*.72;
  float nl=dot(F,uL);
  /* the lamp is a lamp, not the sun: it is up and to the left, and it runs out */
  vec2 far=(vP.xy-uView.zw*vec2(.72,.55))/uView.y;
  float pool=1.16/(1.+dot(far,far)*.62);
  float key=max(nl,0.)*sh*pool;
  float thru=max(-nl,0.)*.98+.02;
  vec3 warm=vec3(1.,.965,.905);
  float up=.5-.5*F.y;
  vec3 amb=mix(vec3(.135,.14,.17),vec3(.285,.30,.345),up)*(.78+.22*smoothstep(0.,40.,vP.z));
  float slotAO=uClip>-1.?mix(.42,1.,smoothstep(0.,15.,clip)):1.;
  vec3 lit=alb*(amb+warm*key*.93)*slotAO;
  lit+=mix(stock,stock*inkc*2.,ink*.7)*vec3(1.,.90,.74)*thru*(1.-scorch*.9)*.75*slotAO*step(.0,1.);
  /* the coated side has a skin on it */
  vec3 H=normalize(uL+eye);
  float nh=max(dot(F,H),0.);
  float gloss=back?.015:.055+.05*ink;
  lit+=warm*(pow(nh,26.)*gloss*2.2+pow(nh,160.)*gloss*1.4)*sh;
  /* burnt coating is a film, and a film has colours in it */
  vec3 film=.5+.5*cos(6.283*(vec3(.02,.36,.68)+nh*2.1+scorch*.9+nz.b*.6));
  lit+=film*film*scorch*pow(nh,9.)*(back?.0:.17)*sh;
  float graze=pow(1.-max(dot(F,eye),0.),4.);
  lit+=vec3(.55,.6,.7)*graze*.10;

  /* the scanner: a lamp the width of the roll, a finger off the paper. It
     rakes every crease, soaks through the stock, and lights whatever curls
     up towards it. The room goes down a little so it can. */
  float dv=vC.y-uScan;
  if(uScanOn>0.){
    vec3 lime=vec3(.40,1.,.045);
    vec3 bar=mix(uBarA,uBarB,clamp(vC.x/${WIDTH.toFixed(1)},0.,1.))+vec3(0,0,12);
    vec2 L=bar.yz-vP.yz;
    vec3 S=normalize(vec3(0.,L));
    float fall=1./(1.+dot(L,L)*.0009);
    float rake=max(dot(Nr*face,S),0.);
    float core=exp(-dv*dv*.20);
    float soak=exp(-abs(dv)*.024)*(.30+.55*nz.b+.45*fine.b);
    lit*=1.-.62*uScanOn*exp(-abs(dv)*.0055);
    lit+=(alb*lime*rake*fall*2.1+mix(stock,stock*inkc,ink*.85)*lime*soak*.70+vec3(.86,1.,.52)*core*1.1)*uScanOn;
  }
  /* pushed: the word's own light, coming up the table from under it */
  if(uPush.y>0.){
    vec3 teal=vec3(.0,.60,.355);
    float dy=uPush.x-vP.y;
    float rake=max(dot(Nr*face,normalize(vec3(0.,dy,34.+abs(dy)*.5))),0.);
    lit*=1.-.88*uPush.y*exp(-dy*dy*.00004);
    lit+=teal*(alb*rake*1.15/(1.+dy*dy*.00006)+alb*exp(-dy*dy*.0004)*.45)*uPush.y;
  }
  /* what has been read stays lit a moment, the way a line stays on paper */
  lit=mix(lit,lit*vec3(.80,1.06,.42)+vec3(.03,.07,.0),lane.r);

  /* a shoulder, so the brightest paper is still paper and never the page */
  lit*=mix(1.13,.95,uDark);
  lit=mix(lit,.70+.25*(1.-exp(-(lit-.70)/.25)),step(.70,lit));
  vec3 c=pow(clamp(lit,0.,1.),vec3(1./2.2));
  c+=(h1(dot(gl_FragCoord.xy,vec2(.129,.782)))-.5)/255.;
  o=vec4(c*alpha,alpha)*uFade;
}`;

const PAGE_VS = `${COMMON}
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

/* The shadow, worked out at one sample a css pixel: it is the soft thing in
   the picture, and four times the pixels bought nothing but heat. */
const SOFT_FS = `${COMMON}
uniform sampler2D uShadow;
uniform vec4 uView;
uniform float uDark;
out vec4 o;
vec4 map(vec2 p,float l){ return textureLod(uShadow,p/uView.xy*vec2(1,-1)+vec2(0,1),l); }
void main(){
  vec2 p=vec2(gl_FragCoord.x,uView.y-gl_FragCoord.y);
  float hs=0.,hw=0.;
  /* Wide and coarse: each look has to overlap the next, or the far edge of a
     high piece's shadow comes in steps. */
  for(int i=0;i<14;i++){
    float k=float(i),a=k*2.39996,m=sqrt((k+.5)/14.)*72.;
    vec4 t=map(p+vec2(cos(a),sin(a))*m,4.);
    hs+=t.g; hw+=t.r;
  }
  if(hw<.0004){ o=vec4(0); return; }
  float z=hs/hw*300.;
  float r=1.2+z*.30;
  float l=clamp(log2(r*.35),0.,4.);
  float sh=0.;
  for(int i=0;i<20;i++){
    float k=float(i),a=k*2.39996+.5,m=sqrt((k+.5)/20.)*r;
    sh+=map(p+vec2(cos(a),sin(a))*m,l).r;
  }
  sh=sh/20.*mix(.50,.30,smoothstep(0.,160.,z));
  /* the room's light, taken away right under the sheet */
  sh+=map(p+vec2(0,-3),4.).r*.13*(1.-smoothstep(0.,60.,z));
  sh*=smoothstep(.0004,.154,hw);
  o=vec4(clamp(sh*mix(1.,1.5,uDark),0.,.86),0.,0.,1.);
}`;

const PAGE_FS = `${COMMON}
uniform sampler2D uSoft;
uniform vec4 uView,uSlit;
uniform vec4 uGlow; /* x, y, half width, amount */
uniform vec3 uTeal; /* y, amount, half the window */
uniform float uTilt;
uniform float uDpr,uDark,uOpen,uFade;
out vec4 o;
void main(){
  vec2 p=vec2(gl_FragCoord.x,uView.y*uDpr-gl_FragCoord.y)/uDpr;
  float sh=texture(uSoft,p/uView.xy*vec2(1,-1)+vec2(0,1)).r;
  vec3 shc=mix(vec3(.10,.09,.16),vec3(0),uDark);
  vec4 c=vec4(shc*sh,sh);
  /* the slot: a slit in the page, just under the row's own line */
  if(uOpen>0.){
    vec2 h=vec2(uSlit.z*.5+3.,1.5*uOpen);
    vec2 q=abs(p-vec2(uSlit.x+uSlit.z*.5,uSlit.y-.4))-h;
    float s=length(max(q,0.))+min(max(q.x,q.y),0.);
    float in_=1.-smoothstep(-.5,.5,s);
    float lip=smoothstep(1.7,.4,abs(s-.6))*step(0.,p.y-uSlit.y)*uOpen;
    vec3 dark=mix(vec3(.12,.12,.13),vec3(.0),uDark);
    c=mix(c,vec4(dark,1.),in_*uOpen);
    float la=lip*mix(.16,.34,uDark);
    c=mix(c,vec4(mix(vec3(.45),vec3(.62),uDark),1.),la*(1.-in_));
  }
  /* what came through the paper, or past it, and landed on the page */
  if(uGlow.w>0.){
    vec2 q=p-uGlow.xy; q.y-=clamp(q.x,-uGlow.z,uGlow.z)*uTilt;
    float x=max(abs(q.x)-uGlow.z*.86,0.);
    float g=exp(-(x*x*.00007+q.y*q.y*.0004))*.46+exp(-(x*x*.0013+q.y*q.y*.005))*.34+exp(-(x*x*.018+q.y*q.y*.06))*.5;
    float k=g*uGlow.w;
    if(uDark>.5) c.rgb+=vec3(.60,.96,.20)*k;
    else c=mix(c,vec4(.72,1.,.30,1.),clamp(k*.95,0.,1.));
  }
  if(uTeal.y>0.){
    vec2 q=(p-vec2(uTeal.z,uTeal.x))/vec2(uTeal.z*.9,120.);
    float k=exp(-dot(q,q))*uTeal.y;
    if(uDark>.5) c.rgb+=vec3(.11,.76,.62)*k*.42;
    else c=mix(c,vec4(.11,.76,.62,1.),clamp(k*.34,0.,1.));
  }
  /* light with less alpha than colour never reaches the page */
  c.a=max(c.a,max(c.r,max(c.g,c.b)));
  o=min(c,1.)*uFade;
}`;

/* Tileable: slope x, slope y, mottle, fibre. Baked once on the GPU. */
const NOISE_FS = `${COMMON}
out vec4 o;
float h(vec2 p,float n){ p=mod(p,n); return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float v(vec2 p,float n){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h(i,n),h(i+vec2(1,0),n),f.x),mix(h(i+vec2(0,1),n),h(i+vec2(1,1),n),f.x),f.y); }
float cr(vec2 p,float n){ return 1.-abs(2.*v(p,n)-1.); }
float H(vec2 u){
  float a=v(u*5.,5.)*.5+v(u*11.+3.,11.)*.24+v(u*27.+7.,27.)*.10;
  float r=pow(cr(u*4.+1.7,4.),7.)*.17+pow(cr(u*7.+9.1,7.),9.)*.15;
  return a+r+v(u*61.,61.)*.05+v(u*127.,127.)*.028;
}
void main(){
  vec2 u=gl_FragCoord.xy/512.; float e=1./512.;
  float x=(H(u+vec2(e,0))-H(u-vec2(e,0)))/(2.*e),y=(H(u+vec2(0,e))-H(u-vec2(0,e)))/(2.*e);
  float m=v(u*9.,9.)*.35+v(u*38.,38.)*.3+v(u*150.,150.)*.35;
  float f=v(vec2(u.x*170.+v(u*13.,13.)*6.,u.y*60.),1e4)*.5+v(vec2(u.x*70.,u.y*210.),1e4)*.5;
  o=vec4(clamp(vec2(x,y)*.12+.5,0.,1.),m,f);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  id: WebGLProgram;
  u: Uniforms;
}

export interface Scene {
  sheets: readonly Sheet[];
  /** The reader steps back when the table gets bigger than the window. */
  zoom: number;
  /** Paper above this line is still in the printer. */
  clip: number;
  main: Sheet | undefined;
  slit: { x: number; y: number; w: number; open: number };
  /** The lamp's two ends, on the paper. */
  scan: { v: number; on: number; a: number[]; b: number[] };
  /** The last light: where it has got to, on the page and on the paper. */
  push: { y: number; world: number; on: number };
  fade: number;
}

export class Light {
  readonly gl: WebGL2RenderingContext;
  readonly lull: Lull;
  private sheet: Program;
  private shadow: Program;
  private page: Program;
  private soft: Program;
  private quad: { vao: WebGLVertexArrayObject; n: number };
  private tile: { vao: WebGLVertexArrayObject; n: number };
  private none: WebGLVertexArrayObject;
  private grain: Program;
  private ctl: WebGLTexture;
  private ink: WebGLTexture;
  private heat: WebGLTexture;
  private lane: WebGLTexture;
  private noise: WebGLTexture;
  private map: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private blur: WebGLTexture;
  private blurTo: WebGLFramebuffer;
  private rb: WebGLRenderbuffer;
  private readonly data = new Float32Array(CTL_W * CTL_H * 4);
  private w = 0;
  private h = 0;
  private cx = 0;
  private cy = 0;
  private mw = 1;
  private mh = 1;
  private readonly order: Sheet[] = [];
  private readonly base = new Map<Sheet, number>();
  private readonly lamp: [number, number, number];
  private readonly deep: boolean;
  dark = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = carded(canvas, {
      alpha: true,
      /* The shader softens every edge the paper has. This is for where the
         sheet turns away and has no edge: about a millisecond, and worth it. */
      antialias: true,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.lull = new Lull(gl);
    /* Before anything links, or the first "are you done" stops the page. */
    gl.getExtension("KHR_parallel_shader_compile");
    this.deep = gl.getExtension("EXT_color_buffer_float") !== null;
    const l = [-0.42, -0.62, 0.86] as const;
    const m = Math.hypot(...l);
    this.lamp = [l[0] / m, l[1] / m, l[2] / m];
    this.sheet = this.program(SHEET_VS, SHEET_FS);
    this.shadow = this.program(SHEET_VS, SHADOW_FS);
    this.page = this.program(PAGE_VS, PAGE_FS);
    this.soft = this.program(PAGE_VS, SOFT_FS);
    this.grain = this.program(PAGE_VS, NOISE_FS);
    this.quad = this.mesh(26, 120);
    this.tile = this.mesh(16, 14);
    this.none = this.must(gl.createVertexArray());

    this.ctl = this.texture(gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      CTL_W,
      CTL_H,
      0,
      gl.RGBA,
      gl.FLOAT,
      null,
    );
    this.heat = this.texture(gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      HEAT_W,
      HEAT_H,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      new Uint8Array(HEAT_W * HEAT_H),
    );
    this.lane = this.texture(gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      LANE,
      1,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      new Uint8Array(LANE * 2),
    );
    this.ink = this.texture(
      gl.LINEAR_MIPMAP_LINEAR,
      gl.LINEAR,
      gl.CLAMP_TO_EDGE,
    );
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso)
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.noise = this.texture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
    this.map = this.texture(
      gl.LINEAR_MIPMAP_LINEAR,
      gl.LINEAR,
      gl.CLAMP_TO_EDGE,
    );
    this.fbo = this.must(gl.createFramebuffer());
    this.blur = this.texture(gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.blurTo = this.must(gl.createFramebuffer());
    this.rb = this.must(gl.createRenderbuffer());
  }

  private must<T>(x: T | null): T {
    if (!x) throw new Error("webgl2 said no");
    return x;
  }

  /** Asks the driver for a program and does not wait: `ready` does. */
  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const id = this.must(gl.createProgram());
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = this.must(gl.createShader(type));
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(id, s);
      if (import.meta.env.DEV && !gl.getShaderParameter(s, gl.COMPILE_STATUS))
        console.error(gl.getShaderInfoLog(s));
      gl.deleteShader(s);
    }
    gl.linkProgram(id);
    return { id, u: {} };
  }

  /** The page keeps moving while the driver builds. Throws if one won't. */
  async ready(): Promise<void> {
    const gl = this.gl;
    const all = [this.sheet, this.shadow, this.page, this.soft, this.grain];
    const ids = all.map((p) => p.id);
    while (!linked(gl, ids)) await new Promise((r) => setTimeout(r, 8));
    for (const { id, u } of all) {
      if (!gl.getProgramParameter(id, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(id) ?? "link");
      const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(id, i);
        if (a) u[a.name] = gl.getUniformLocation(id, a.name);
      }
    }
    this.bake();
  }

  private mesh(
    nx: number,
    ny: number,
  ): { vao: WebGLVertexArrayObject; n: number } {
    const gl = this.gl;
    const v = new Float32Array((nx + 1) * (ny + 1) * 2);
    let k = 0;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        v[k++] = i / nx;
        v[k++] = j / ny;
      }
    const ix = new Uint16Array(nx * ny * 6);
    k = 0;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        for (const o of [a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1])
          ix[k++] = o;
      }
    const vao = this.must(gl.createVertexArray());
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, n: ix.length };
  }

  private texture(min: number, mag: number, wrap: number): WebGLTexture {
    const gl = this.gl;
    const t = this.must(gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  private bake(): void {
    const gl = this.gl;
    const t = this.noise;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      512,
      512,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      0,
    );
    gl.viewport(0, 0, 512, 512);
    gl.disable(gl.BLEND);
    gl.useProgram(this.grain.id);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteProgram(this.grain.id);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  setInk(c: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.ink);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  setHeat(d: Uint8Array): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.heat);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      HEAT_W,
      HEAT_H,
      gl.RED,
      gl.UNSIGNED_BYTE,
      d,
    );
  }

  setLane(d: Uint8Array): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.lane);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      LANE,
      1,
      gl.RG,
      gl.UNSIGNED_BYTE,
      d,
    );
  }

  size(w: number, h: number, dpr: number, cx: number, cy: number): void {
    const gl = this.gl;
    this.w = w;
    this.h = h;
    this.cx = cx;
    this.cy = cy;
    snug(this.canvas, w * dpr, h * dpr);
    const k = Math.min(0.5, 900 / Math.max(w, h));
    this.mw = Math.max(16, Math.round(w * k));
    this.mh = Math.max(16, Math.round(h * k));
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    /* Half floats: at a shadow's far edge, height times cover is less than one
       step of a byte, and a softness worked out from that comes in blocks. */
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      this.deep ? gl.RGBA16F : gl.RGBA8,
      this.mw,
      this.mh,
      0,
      gl.RGBA,
      this.deep ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb);
    gl.renderbufferStorage(
      gl.RENDERBUFFER,
      gl.DEPTH_COMPONENT16,
      this.mw,
      this.mh,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.map,
      0,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      this.rb,
    );
    gl.bindTexture(gl.TEXTURE_2D, this.blur);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      w,
      h,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.blur,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private bind(p: Program, unit: number, t: WebGLTexture, name: string): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(p.u[name] ?? null, unit);
  }

  private each(p: Program, sc: Scene): void {
    const gl = this.gl;
    for (const s of this.order) {
      const m = s.nv > 14 ? this.quad : this.tile;
      gl.bindVertexArray(m.vao);
      gl.uniform1i(p.u.uBase ?? null, this.base.get(s) ?? 0);
      gl.uniform2i(p.u.uN ?? null, s.nu, s.nv);
      gl.uniform4fv(p.u.uRect ?? null, s.rect);
      gl.uniform4fv(p.u.uKind ?? null, s.kind);
      gl.uniform4fv(p.u.uSeed ?? null, s.seed);
      gl.uniform4fv(p.u.uFront ?? null, s.front);
      gl.uniform4fv(p.u.uDir ?? null, s.dir);
      gl.uniform1f(p.u.uPad ?? null, 5.5);
      gl.uniform1f(p.u.uClip ?? null, s === sc.main ? sc.clip : -1e4);
      gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
    }
  }

  draw(sc: Scene): void {
    const gl = this.gl;
    if (gl.isContextLost() || this.lull.on) return;
    let at = 0;
    this.order.length = 0;
    this.base.clear();
    /* Only the part of the page a shadow could reach gets the shadow pass. */
    const zoom = sc.zoom;
    let l = sc.slit.x - 24;
    let r = sc.slit.x + sc.slit.w + 24;
    let t = sc.slit.y - 60;
    let b = sc.slit.y + 60;
    for (const s of sc.sheets) {
      const n = s.nu * s.nv;
      if (at + n > CTL_W * CTL_H) break;
      this.base.set(s, at);
      for (let i = 0; i < n; i++) {
        const o = (at + i) * 4;
        this.data[o] = s.p[i * 3]!;
        this.data[o + 1] = s.p[i * 3 + 1]!;
        this.data[o + 2] = s.p[i * 3 + 2]!;
        const z = s.p[i * 3 + 2]!;
        const x = this.cx + (s.p[i * 3]! - this.cx) * zoom;
        const y = this.cy + (s.p[i * 3 + 1]! - this.cy) * zoom;
        l = Math.min(l, x - 50 - z * 0.2);
        r = Math.max(r, x + 50 + z);
        t = Math.min(t, y - 50 - z * 0.2);
        b = Math.max(b, y + 50 + z);
      }
      at += n;
      this.order.push(s);
    }
    this.order.sort((a, b) => a.meanZ - b.meanZ);
    const { a: A, b: B, on } = sc.scan;
    const px = (p: number[]): number =>
      this.cx + (((p[0] ?? 0) - this.cx) * DEPTH) / (DEPTH - (p[2] ?? 0));
    const py = (p: number[]): number =>
      this.cy + (((p[1] ?? 0) - this.cy) * DEPTH) / (DEPTH - (p[2] ?? 0));
    const x0 = px(A);
    const x1 = px(B);
    const y0 = py(A);
    const y1 = py(B);
    if (on > 0) {
      l = Math.min(l, x0 - 250);
      r = Math.max(r, x1 + 250);
      t = Math.min(t, y0 - 130, y1 - 130);
      b = Math.max(b, y0 + 130, y1 + 130);
    }
    if (sc.push.on > 0) {
      l = 0;
      r = this.w;
      t = Math.min(t, sc.push.y - 240);
      b = Math.max(b, sc.push.y + 240);
    }
    const rows = Math.max(1, Math.ceil(at / CTL_W));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.ctl);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      CTL_W,
      rows,
      gl.RGBA,
      gl.FLOAT,
      this.data,
    );

    /* from the lamp */
    const [lx, ly, lz] = this.lamp;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.mw, this.mh);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.shadow.id);
    this.bind(this.shadow, 0, this.ctl, "uCtl");
    gl.uniform4f(this.shadow.u.uView ?? null, this.w, this.h, this.cx, this.cy);
    gl.uniform3f(this.shadow.u.uL ?? null, lx, ly, lz);
    gl.uniform1i(this.shadow.u.uMode ?? null, 1);
    gl.uniform1f(this.shadow.u.uZoom ?? null, zoom);
    this.each(this.shadow, sc);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.generateMipmap(gl.TEXTURE_2D);

    /* what that does to the page */
    const x = Math.max(0, Math.floor(l));
    const y = Math.max(0, Math.floor(this.h - b));
    const cut = (k: number): void => {
      gl.scissor(
        Math.floor(x * k),
        Math.floor(y * k),
        Math.max(0, Math.ceil((r - x) * k)),
        Math.max(0, Math.ceil((this.h - t - y) * k)),
      );
    };
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    cut(1);
    const f = this.soft;
    gl.useProgram(f.id);
    this.bind(f, 1, this.map, "uShadow");
    gl.uniform4f(f.u.uView ?? null, this.w, this.h, this.cx, this.cy);
    gl.uniform1f(f.u.uDark ?? null, this.dark ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    /* the page */
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.page.id);
    const p = this.page;
    this.bind(p, 6, this.blur, "uSoft");
    gl.uniform4f(p.u.uView ?? null, this.w, this.h, this.cx, this.cy);
    gl.uniform4f(p.u.uSlit ?? null, sc.slit.x, sc.slit.y, sc.slit.w, 0);
    gl.uniform1f(p.u.uOpen ?? null, sc.slit.open);
    gl.uniform4f(
      p.u.uGlow ?? null,
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (x1 - x0) / 2,
      on,
    );
    gl.uniform1f(p.u.uTilt ?? null, (y1 - y0) / (x1 - x0 || 1));
    gl.uniform3f(p.u.uTeal ?? null, sc.push.y, sc.push.on, this.w / 2);
    gl.uniform1f(p.u.uDpr ?? null, this.canvas.height / this.h);
    gl.uniform1f(p.u.uDark ?? null, this.dark ? 1 : 0);
    gl.uniform1f(p.u.uFade ?? null, sc.fade);
    gl.enable(gl.SCISSOR_TEST);
    cut(this.canvas.height / this.h);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);

    /* the paper */
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const s = this.sheet;
    gl.useProgram(s.id);
    this.bind(s, 0, this.ctl, "uCtl");
    this.bind(s, 1, this.map, "uShadow");
    this.bind(s, 2, this.ink, "uInk");
    this.bind(s, 3, this.heat, "uHeat");
    this.bind(s, 4, this.lane, "uLane");
    this.bind(s, 5, this.noise, "uNoise");
    gl.uniform4f(s.u.uView ?? null, this.w, this.h, this.cx, this.cy);
    gl.uniform3f(s.u.uL ?? null, lx, ly, lz);
    gl.uniform1i(s.u.uMode ?? null, 0);
    gl.uniform1f(s.u.uZoom ?? null, zoom);
    gl.uniform1f(s.u.uScan ?? null, sc.scan.v);
    gl.uniform1f(s.u.uScanOn ?? null, on);
    gl.uniform3fv(s.u.uBarA ?? null, A);
    gl.uniform3fv(s.u.uBarB ?? null, B);
    gl.uniform2f(s.u.uPush ?? null, sc.push.world, sc.push.on);
    gl.uniform1f(s.u.uDark ?? null, this.dark ? 1 : 0);
    gl.uniform1f(s.u.uFade ?? null, sc.fade);
    this.each(s, sc);
  }

  free(): void {
    letGo(this.gl);
  }
}
