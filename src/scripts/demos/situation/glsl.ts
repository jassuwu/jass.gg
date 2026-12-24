/**
 * THE SHADERS OF THE ROOM. Five passes, in the order they run:
 *
 *   FEED    what every camera sees, one small tile each, on one sheet
 *   LIGHT   the wall flattened out, blurred: everything in the room is lit
 *           and mirrored from this, so no reflection is ever drawn twice
 *   ROOM    the sets, the desk, the chair, the floor, the glass
 *   BLOOM   down and up
 *   FILM    the last look
 *
 * A camera does not look at a picture of the page. It stands on it: the ink is
 * given a few pixels of height and the ray walks through it, so from the side
 * the words are a town and the pointer is somebody in the street.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const HASH = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;

/** The reader's pointer, as a distance. Page pixels, tip at the origin. */
const ARROW = `
const vec2 AR[7]=vec2[7](vec2(0.,0.),vec2(0.,17.),vec2(3.9,13.3),vec2(6.5,19.3),vec2(9.3,18.1),vec2(6.8,12.2),vec2(12.2,12.2));
float arrow(vec2 p){
  float d=dot(p-AR[0],p-AR[0]); float s=1.;
  for(int i=0,j=6;i<7;j=i,i++){
    vec2 e=AR[j]-AR[i], w=p-AR[i];
    vec2 b=w-e*clamp(dot(w,e)/dot(e,e),0.,1.);
    d=min(d,dot(b,b));
    bvec3 c=bvec3(p.y>=AR[i].y,p.y<AR[j].y,e.x*w.y>e.y*w.x);
    if(all(c)||all(not(c))) s=-s;
  }
  return s*sqrt(d);
}
`;

/** What the wall throws from `p` along `d`. */
const ENV = `
uniform sampler2D uWall;
uniform vec4 uCyl;
vec3 env(vec3 p,vec3 d,float lod){
  if(uCyl.x<.1) return vec3(0.);
  float a=dot(d.xz,d.xz)+1e-5, b=dot(p.xz,d.xz), c=dot(p.xz,p.xz)-uCyl.x*uCyl.x;
  float q=b*b-a*c; if(q<0.) return vec3(0.);
  vec3 h=p+d*((-b+sqrt(q))/a);
  vec2 uv=vec2(atan(h.x,-h.z)/(2.*uCyl.y)+.5,h.y/uCyl.z);
  vec2 g=vec2(.02+lod*.03);
  vec2 e=smoothstep(-g,g,uv)*smoothstep(-g,g,1.-uv);
  return textureLod(uWall,clamp(uv,0.,1.),lod).rgb*e.x*e.y;
}
`;

/* ---- what the cameras see ---- */

export const FEED_VS = `${HEAD}
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 aRect;
layout(location=2) in vec4 aPos;
layout(location=3) in vec4 aRight;
layout(location=4) in vec4 aUp;
layout(location=5) in vec4 aSus;
layout(location=6) in vec4 aBox;
layout(location=7) in vec4 aPal;
layout(location=8) in vec4 aMix;
out vec2 vQ;
flat out vec4 vPos,vRight,vUp,vSus,vBox,vPal,vMix;
flat out float vPx;
uniform vec2 uSheet;
void main(){
  vQ=aQ; vPos=aPos; vRight=aRight; vUp=aUp; vSus=aSus; vBox=aBox; vPal=aPal; vMix=aMix;
  vPx=2.*aPos.w/(aRect.w*uSheet.y);
  gl_Position=vec4((aRect.xy+(aQ*.5+.5)*aRect.zw)*2.-1.,0.,1.);
}`;

export const FEED_FS = `${HEAD}${HASH}${ARROW}
in vec2 vQ;
flat in vec4 vPos,vRight,vUp,vSus,vBox,vPal,vMix;
flat in float vPx;
out vec4 o;
uniform sampler2D uPage,uHeat,uTags,uClock,uFacts,uChair,uPrev;
uniform vec4 uPageSize;   /* w, h, texels per px, dark */
uniform vec4 uRegion;     /* the reader's window on the page: x y w h */
uniform vec3 uBg;
uniform float uT;
uniform vec4 uPath[24];
uniform vec4 uHand;       /* the pointer in the room, 0..1, and the room's aspect */

vec3 page(vec2 p,float lod){ return textureLod(uPage,p/uPageSize.xy,lod).rgb; }
float inkOf(vec3 c){ vec3 d=abs(c-uBg); return clamp(max(d.r,max(d.g,d.b))*1.45,0.,1.); }

struct Seen{ vec3 col; float ink,cur,heat,fast,dens,far,edge,lit; vec2 at; };

Seen look(vec3 ro,vec3 rd){
  Seen s; s.cur=0.; s.dens=0.; s.edge=0.; s.ink=0.; s.lit=0.; s.fast=0.; s.heat=0.; s.at=vec2(-1e4);
  const float H=8.;
  float down=max(-rd.z,.018);
  float t1=ro.z/down, t0=(ro.z-H)/down;
  float fog=smoothstep(2600.,500.,t1);
  float lod=max(log2(t1*vPx*uPageSize.z)-.35,0.);
  float j=hash(gl_FragCoord.xy+fract(uT)*61.);
  float k=1.; vec3 hp=ro+rd*t1; bool hit=false;
  for(int i=0;i<14;i++){
    float a=(float(i)+j)/14.;
    vec3 p=ro+rd*mix(t0,t1,a);
    float n=inkOf(page(p.xy,lod));
    s.dens+=n/14.;
    if(!hit&&n>.42){ hit=true; k=a; hp=p; }
  }
  vec2 at=hp.xy; s.at=at; s.far=t1;
  vec3 c=page(at+(hit&&k>.1?normalize(rd.xy+1e-4)*1.2:vec2(0.)),lod);
  s.ink=inkOf(c)*(hit?1.:.6);
  float face=hit?(k<.1?1.:mix(.62,.12,k)):1.;
  s.col=hit?c*(uPageSize.w>.5?face:1.)+(uPageSize.w>.5?vec3(0.):vec3(.34)*(1.-face)):c;
  s.ink*=face;
  /* light carried by whoever is out there */
  vec2 d=at-vSus.xy;
  s.lit=exp(-dot(d,d)/9500.)+.5*exp(-dot(d,d)/900.);
  vec2 h=texture(uHeat,at/uPageSize.xy).rg;
  s.heat=h.r; s.fast=h.g;
  float e=1.5/uPageSize.z*exp2(lod);
  s.edge=clamp((abs(inkOf(page(at+vec2(e,0.),lod))-inkOf(page(at-vec2(e,0.),lod)))+
    abs(inkOf(page(at+vec2(0.,e),lod))-inkOf(page(at-vec2(0.,e),lod))))*1.1,0.,1.);
  /* its shadow, then the pointer itself, which has a thickness */
  const float S=1.7;
  vec2 q=(ro+rd*t1).xy;
  float sh=arrow((q-vSus.xy-vec2(5.,11.))/S);
  s.col*=1.-.5*smoothstep(5.,-2.,sh)*fog;
  float top=vSus.z+7., low=vSus.z-1., t=(ro.z-top)/down, run=max(length(rd.xy),.02);
  for(int i=0;i<18&&t>0.;i++){
    vec3 p=ro+vec3(rd.xy,-down)*t; if(p.z<low) break;
    float a=arrow((p.xy-vSus.xy)/S)*S;
    if(a<.06){ s.cur=1.; bool up=i==0; float in1=smoothstep(-2.2,-2.9,a), k=(top-p.z)/8.;
      s.col=up?mix(vec3(1.),vec3(.03),in1):vec3(mix(.72,.3,k));
      s.ink=up?1.-in1*.9:mix(.56,.3,k); s.edge=up?1.-in1:.6; s.dens=max(s.dens,.75); s.at=vSus.xy; s.far=t; break; }
    t+=max(a,.12)/run;
  }
  s.col=mix(uBg,s.col,max(fog,s.cur)); s.ink*=fog; s.edge*=fog; s.dens*=fog; s.heat*=fog; s.fast*=fog;
  return s;
}

vec3 iron(float t){ t=clamp(t,0.,1.);
  vec3 c=mix(vec3(.012,.006,.05),vec3(.22,.02,.62),smoothstep(.04,.28,t));
  c=mix(c,vec3(.86,.05,.52),smoothstep(.24,.46,t));
  c=mix(c,vec3(1.,.42,.03),smoothstep(.44,.66,t));
  c=mix(c,vec3(1.,.86,.18),smoothstep(.64,.84,t));
  return mix(c,vec3(1.,1.,.94),smoothstep(.84,1.,t)); }
vec3 hue(float h){ return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.); }

vec3 grade(int m,Seen s,float g){
  if(m==1) return iron(.07+.3*s.ink+.62*s.heat+.5*s.fast+s.cur*(.46+.34*s.ink)+.16*s.lit);
  if(m==2){ float v=.05+s.ink*(.42+.8*s.lit)+s.cur*.55+.12*s.lit+(g-.5)*.12; return vec3(.10,1.,.26)*v+vec3(.75,.3,.6)*max(0.,v-.75); }
  if(m==3){ vec2 l=abs(fract(s.at/100.+.5)-.5)*100.; float w=max(1.,s.far*vPx*1.2);
    float grid=smoothstep(w*1.6,0.,min(l.x,l.y))*.4*smoothstep(1500.,300.,s.far);
    return vec3(.01,.03,.10)+vec3(.08,.72,1.)*(s.edge*1.1+grid)+vec3(1.,.25,.55)*s.cur; }
  if(m==4) return vec3(.03,.035,.05)+vec3(.30,.34,.42)*s.ink+vec3(1.,.13,.06)*pow(s.fast,.7)*1.15+vec3(1.)*s.cur*s.ink;
  if(m==5) return mix(vec3(.02,.04,.09),vec3(.78,.92,1.),clamp(s.dens*1.7+s.cur*.35,0.,1.))+.05*g;
  if(m==6) return vec3(1.,.55,.09)*(.05+s.ink*(.5+.7*s.lit)+s.cur*.5);
  if(m==7){ float r=length(s.at-vSus.xy); float band=.5+.5*cos(r*.16-uT*2.2);
    return hue(r*.0021-uT*.03)*(.12+.42*band*band+.9*s.ink)*exp(-r*.0016)+s.cur*.9; }
  return s.col*(uPageSize.w>.5?.95+.75*s.lit:.60+.12*s.lit)+s.cur*s.col*(uPageSize.w>.5?.2:.4);
}

/* the machine face, off the sheets drawn once by a 2d canvas */
float tag(sampler2D t,vec2 uv,vec2 at,vec2 size,float row,float rows){
  vec2 q=(uv-at)/size; if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.)))) return 0.;
  return texture(t,vec2(q.x,(row+1.-q.y)/rows)).r;
}
float corners(vec2 p,vec2 b,float w,float len){
  vec2 q=abs(p); float out1=max(q.x-b.x,q.y-b.y);
  float ring=smoothstep(w,w*.4,abs(out1+w));
  return ring*step(b.x*(1.-len),q.x+(q.y<b.y*(1.-len)?-9.:0.))*step(b.y*(1.-len),q.y);
}

void main(){
  vec2 q=vQ, uv=vQ*.5+.5; int src=int(vUp.w+.5), pal=int(vPal.x+.5);
  float asp=vRight.w, sync=vMix.x, sd=vMix.y;
  float g=hash(floor(gl_FragCoord.xy)+floor(uT*15.)*vec2(17.,31.));
  vec3 col=vec3(0.); Seen s;
  s.cur=0.; s.dens=0.; s.edge=0.; s.ink=0.; s.lit=.3; s.fast=0.; s.heat=0.; s.far=300.; s.at=vec2(0.);
  if(src==0){
    vec3 rd=normalize(-cross(vUp.xyz,vRight.xyz)+q.x*vPos.w*asp*vRight.xyz+q.y*vPos.w*vUp.xyz);
    s=look(vPos.xyz,rd);
    col=grade(pal,s,g);
    if(vMix.w>.5){ /* a replay: the way it went, in slow motion */
      vec2 p=(vPos.xyz+rd*(vPos.z-12.)/max(-rd.z,.018)).xy; float dd=1e5, w=vPos.z*vPx/max(-rd.z,.018);
      for(int i=0;i<23;i++){ vec2 a=uPath[i].xy,b=uPath[i+1].xy-a,c=p-a;
        dd=min(dd,length(c-b*clamp(dot(c,b)/(dot(b,b)+1e-3),0.,1.))); }
      col=mix(col,vec3(1.,.78,.1),smoothstep(3.5+w,1.5,dd)*.85*(1.-s.cur));
    }
  } else if(src==1||src==2){ /* the chair, from the front; and the set that has lost it */
    vec2 p=uv; float n0=0.;
    if(src==2){
      float bad=1.-sync;
      float roll=fract(uT*.11*(.4+bad)+sd)*step(.02,bad);
      float line=floor(uv.y*120.);
      p.y=fract(p.y+roll*smoothstep(0.,.7,bad));
      float tear=noise(vec2(line*.13,floor(uT*6.)*3.1))-.5;
      p.x+=tear*tear*sign(tear)*bad*1.6+bad*.08*sin(uv.y*9.+uT*1.3);
      n0=bad;
    }
    vec3 c=texture(uChair,p).rgb;
    float l=dot(c,vec3(.3,.6,.1));
    float e=clamp(length(vec2(dFdx(l),dFdy(l)))*4.,0.,1.);
    s.col=c; s.ink=clamp(l*1.25,0.,1.); s.heat=l*.8; s.edge=e; s.dens=l*.7; s.lit=.6; s.at=vSus.xy+(p-.5)*420.*vec2(asp,1.); s.fast=l*l;
    col=pal==0?c*1.15:grade(pal,s,g);
    if(n0>0.){
      float sn=hash(floor(vec2(uv.x*150.,uv.y*110.))+floor(uT*12.)*vec2(7.1,3.7));
      sn=mix(sn,noise(uv*vec2(40.,90.)+uT*vec2(3.,-9.)),.4);
      vec3 snow=vec3(.62,.70,.82)*(.10+.42*sn*sn);
      col=mix(col*(1.-.3*n0),snow,smoothstep(.0,.8,n0)*(.55+.45*smoothstep(.25,.6,noise(vec2(uv.y*7.+uT*.5,uT*.4+sd*9.)))));
    }
  } else if(src==3){ /* the camera that looks at the wall */
    vec2 p=q*1.06*vec2(asp/uHand.z,1.)*max(1.,uHand.z/asp)*.5+.5;
    vec3 c=any(greaterThan(abs(p-.5),vec2(.5)))?vec3(0.):texture(uPrev,p).rgb;
    c=pow(c/(1.+c*.6),vec3(.4545));
    vec2 m=(p-uHand.xy)*vec2(uHand.z,-1.)*330.; float a=arrow(m/1.25);
    c=mix(c,mix(vec3(1.),vec3(.03),smoothstep(-1.1,-1.8,a)),step(a,0.));
    col=pal==0?c:c*vec3(.8,1.,1.1);
  } else if(src==4){ /* the machine's own numbers */
    vec2 p=vec2(uv.x,1.-uv.y); p=(p+vec2(mod(sd,2.),floor(sd/2.)))*.5;
    col=texture(uFacts,p).rgb;
    col+=vec3(.01,.02,.035);
  } else if(src==5){ /* where the pointer has been, on a plan of the page */
    float k=uPageSize.y/uPageSize.x;
    vec2 p=(q*vec2(asp,-1.)*.54*max(k,1./asp)+vec2(.5,.5*k))*uPageSize.x;
    vec2 in1=step(vec2(0.),p)*step(p,uPageSize.xy); float on=in1.x*in1.y;
    float lod=log2(uPageSize.z*uPageSize.y/90.)-3.2;
    col=vec3(.02,.05,.03)+on*vec3(.03,.12,.07)*(.4+2.2*inkOf(page(p,lod)));
    vec2 w=abs(p-uRegion.xy-uRegion.zw*.5)-uRegion.zw*.5; float px=uPageSize.y/200.;
    col+=vec3(.1,.5,.3)*smoothstep(px*1.6,0.,abs(max(w.x,w.y)));
    float dd=1e5; for(int i=0;i<23;i++){ vec2 a=uPath[i].xy,b=uPath[i+1].xy-a,c=p-a;
      dd=min(dd,length(c-b*clamp(dot(c,b)/(dot(b,b)+1e-3),0.,1.))+float(23-i)*px*.05); }
    col+=vec3(.3,1.,.6)*smoothstep(px*2.6,0.,dd);
    float r=length(p-vSus.xy); col+=vec3(1.,.35,.15)*(smoothstep(px*4.,px*2.,r)+.5*smoothstep(px*2.,0.,abs(r-px*(8.+6.*fract(uT*.5)))));
  } else { /* the page as it stands: what the reader was looking at */
    vec2 p=uRegion.xy+vec2(uv.x,1.-uv.y)*uRegion.zw;
    vec2 g2=vec2(uRegion.z*vPx*.25*uPageSize.z);
    col=page(p,log2(max(g2.x,1.)));
    float a=arrow(p-vSus.xy); col=mix(col,mix(vec3(1.),vec3(.02),smoothstep(-1.,-1.6,a)),smoothstep(.5,-.5,a));
  }
  /* the box */
  if(vBox.w>.01&&src!=2){
    vec2 b=vec2(vBox.z/asp,vBox.z)*mix(2.1,1.,vBox.w); float w=.016;
    vec2 p=(q-vBox.xy)*vec2(asp,1.); b*=vec2(asp,1.);
    float c=corners(p,b,w,.42);
    vec3 ink=pal==4||pal==1?vec3(1.):vec3(1.,.16,.10);
    col=mix(col,ink,c*min(1.,vBox.w*1.3));
    float cross1=(smoothstep(.009,.004,abs(p.x))*step(b.y,abs(p.y))+smoothstep(.009,.004,abs(p.y))*step(b.x,abs(p.x)))*.22*smoothstep(.75,1.,vBox.w);
    col=mix(col,ink,cross1);
  }
  /* what it is called, and when this was */
  if(src!=4&&src!=6&&vMix.z>=0.){
    float a=tag(uTags,uv,vec2(.045,.862),vec2(1.0,.095)*vec2(1.25/asp*1.18,1.),vMix.z,40.);
    float b2=tag(uClock,uv,vec2(.045,.045),vec2(1.0,.095)*vec2(1.25/asp*1.18,1.),vPal.w>.5?1.:0.,4.);
    float c2=vBox.w>.6?tag(uClock,uv,vec2(.52,.045),vec2(1.0,.095)*vec2(1.25/asp*1.18,1.),2.,4.):0.;
    float n1=max(a,max(b2,c2));
    vec3 ink=pal==2?vec3(.7,1.,.75):pal==6?vec3(1.,.8,.4):vec3(1.);
    col=mix(col,ink,n1*.86*(src==2?sync:1.));
  }
  col+=(g-.5)*.035*(1.+col);
  col*=vPal.y;
  o=vec4(max(col,0.),1.);
}`;

/* ---- the wall, flattened, as the room's only lamp ---- */

const INST = `
layout(location=2) in vec4 aX;
layout(location=3) in vec4 aY;
layout(location=4) in vec4 aZ;
layout(location=5) in vec4 aHalf;
layout(location=6) in vec4 aA;
layout(location=7) in vec4 aB;
layout(location=8) in vec4 aC;
`;

export const LIGHT_VS = `${HEAD}${INST}
layout(location=0) in vec2 aQ;
out vec2 vUv; flat out vec4 vB,vC,vA;
uniform vec4 uMap;
void main(){ vUv=aQ*.5+.5; vB=aB; vC=aC; vA=aA;
  vec2 w=aA.xy+vUv*aA.zw;
  vec2 p=vec2((w.x-.5)*uMap.x+.5,uMap.y+w.y*uMap.z);
  gl_Position=vec4(p*2.-1.,0.,1.); if(aC.w>1.5) gl_Position=vec4(2.,2.,2.,1.); }`;

export const LIGHT_FS = `${HEAD}
in vec2 vUv; flat in vec4 vB,vC,vA; out vec4 o;
uniform sampler2D uFeed,uMosaic; uniform float uGain;
void main(){
  vec3 c=textureLod(uFeed,vB.xy+vUv*vB.zw,2.5).rgb;
  c=mix(c,textureLod(uMosaic,vA.xy+vUv*vA.zw,2.).rgb,vC.z);
  o=vec4(pow(c,vec3(2.2))*uGain*smoothstep(.3,1.,vC.x),1.);
}`;

/* ---- the room ---- */

export const BOX_VS = `${HEAD}${INST}
layout(location=0) in vec3 aS;
layout(location=1) in vec3 aN;
uniform mat4 uVP;
out vec3 vP,vN,vL,vLN; flat out vec4 vHalf,vA,vB,vC;
void main(){
  vec3 p=aS*(aHalf.xyz-aHalf.w)+aN*aHalf.w, n=aN;
  if(aA.w>=1.){ float b=aC.y; p.z+=b*p.x*p.x; n=normalize(n-vec3(2.*b*p.x*n.z,0.,0.)); }
  vL=p; vLN=n; vHalf=aHalf; vA=aA; vB=aB; vC=aC;
  vP=vec3(dot(aX.xyz,p)+aX.w,dot(aY.xyz,p)+aY.w,dot(aZ.xyz,p)+aZ.w);
  vN=vec3(dot(aX.xyz,n),dot(aY.xyz,n),dot(aZ.xyz,n));
  gl_Position=uVP*vec4(vP,1.);
}`;

const LIT = `
uniform vec3 uEye; uniform float uFace,uDusk; uniform vec3 uMood; uniform vec4 uSeat;
vec3 lit(vec3 p,vec3 n,vec3 alb,float gloss){
  vec3 v=normalize(p-uEye), r=reflect(v,n);
  /* what comes back off the walls nobody can see */
  vec3 all=textureLod(uWall,vec2(.5,.45),7.).rgb*(.62+.25*n.y);
  vec3 d=all+2.4*(env(p,n,5.6)*.75+env(p,normalize(n+vec3(0.,.35,0.)),6.2)*.35+env(p,normalize(n+vec3(0.,0.,-1.2)),5.2)*.35);
  float f=pow(1.-max(dot(-v,n),0.),4.);
  vec3 s=env(p,r,mix(5.,1.2,gloss))*(mix(.12,.42,gloss)+f*mix(.6,1.2,gloss));
  /* the light of whatever screen the reader is really sitting at */
  vec3 k=uEye+vec3(-1.6,1.2,0.)-p; float kd=max(dot(normalize(k),n),0.), lamp=smoothstep(11.5,6.,length(k));
  vec3 h=normalize(normalize(k)-v); float ks=pow(max(dot(n,h),0.),mix(12.,90.,gloss))*gloss;
  return (alb*(d+uMood*.5*(.5+.5*n.y)+vec3(.92,.96,1.)*kd*uFace*lamp*1.1)+s+vec3(.92,.96,1.)*ks*uFace*lamp*.8)*(1.-.94*uDusk);
}
`;

export const BOX_FS = `${HEAD}${HASH}${ENV}${LIT}
in vec3 vP,vN,vL,vLN; flat in vec4 vHalf,vA,vB,vC; out vec4 o;
uniform sampler2D uFeed,uMosaic;
uniform float uGain;
void main(){
  vec3 n=normalize(vN); float mat=floor(vA.w+.001), pw=fract(vA.w+.001)*1.02;
  if(mat>1.5){ o=vec4(vA.rgb*vC.z,1.); return; }
  if(mat>.5){ o=vec4(lit(vP,n,vA.rgb,vC.x),1.); return; }
  /* a casing: a moulded front with a lip that runs down to the glass */
  vec2 q=vL.xy/vHalf.xy, c=(q-vC.xy)/vC.zw; vec2 hs=vC.zw*vHalf.xy;
  vec2 dd=(abs(c)-1.)*hs; float d=length(max(dd,0.))+min(max(dd.x,dd.y),0.);
  float front=smoothstep(.6,.95,vLN.z);
  float lip=smoothstep(.16,.0,d)*front;
  vec2 dir=normalize(max(abs(c)*hs-hs+.05,1e-3))*sign(c);
  vec3 nl=n; vec3 alb=vA.rgb;
  float speck=noise(vL.xy*90.)*.06; alb*=1.+speck;
  float h=vHalf.w; float side=1.-front;
  /* a panel of knobs where the casing leaves room for one */
  float glow=0.; vec3 led=vec3(0.);
  if(front>.5&&d>.12){
    vec2 room=vec2(vC.x<-.02?1.:0.,vC.y>.02?1.:0.);
    if(room.x+room.y>0.){
      vec2 b=room.x>0.?vec2((vL.x-(vC.x+vC.z)*vHalf.x)/((1.-vC.x-vC.z)*vHalf.x)*2.-1.,q.y):vec2(q.x,(vL.y+vHalf.y)/((1.+vC.y-vC.w)*vHalf.y)*2.-1.);
      vec2 u=room.x>0.?vec2(vL.x-(vC.x+vC.z+1.)*.5*vHalf.x,vL.y):vec2(vL.x,vL.y+vHalf.y*(1.-(1.+vC.y-vC.w)*.5));
      float R=(room.x>0.?(1.-vC.x-vC.z)*vHalf.x:(1.+vC.y-vC.w)*vHalf.y)*.24;
      for(int i=0;i<2;i++){ vec2 at=room.x>0.?vec2(0.,(.55-float(i)*.42)*vHalf.y):vec2((.45+float(i)*.28)*vHalf.x,0.);
        vec2 k=u-at; float r=length(k); float rim=smoothstep(R,R*.86,r);
        alb=mix(alb,vec3(.03)+.05*step(abs(k.x*.6+k.y*.8),R*.14)*vec3(4.),rim); nl=normalize(mix(nl,n+vec3(k/R*.8,0.)*smoothstep(R*.5,R,r)*rim,1.)); }
      vec2 gr=room.x>0.?u-vec2(0.,-.52*vHalf.y):u+vec2(.4*vHalf.x,0.); vec2 ge=room.x>0.?vec2(R*1.3,.32*vHalf.y):vec2(.42*vHalf.x,R*.7);
      if(all(lessThan(abs(gr),ge))) alb*=.25+.75*step(.5,fract((room.x>0.?gr.y:gr.x)*22.));
      vec2 le=room.x>0.?vec2(0.,.86*vHalf.y):vec2(.92*vHalf.x,0.);
      led=mix(vec3(1.,.05,.02),vec3(.1,1.,.25),step(.5,pw))*smoothstep(.034,.016,length(u-le))*2.4;
    }
  }
  /* its own picture, on its own plastic */
  vec2 e=clamp(c,-.94,.94)*.5+.5;
  vec3 pict=textureLod(uFeed,vB.xy+e*vB.zw,3.6).rgb; pict=pow(pict,vec3(2.2));
  float fall=exp(-max(d,0.)*9.)*front;
  vec3 own=pict*uGain*pw*(lip*.75*(.4+.6*smoothstep(-.02,.12,d))+fall*.55);
  vec3 col=lit(vP,nl,alb,.25)*mix(1.,.55,lip)+(alb*1.6+.05)*own+led;
  col*=mix(1.,.25,smoothstep(.03,-.02,d)*front);
  o=vec4(col,1.);
}`;

export const GLASS_VS = `${HEAD}${INST}
layout(location=0) in vec2 aQ;
uniform mat4 uVP; uniform vec3 uEye; uniform float uFlat;
out vec3 vP,vN; out vec2 vQ; out vec3 vV; flat out vec4 vA,vB,vC,vHalf;
void main(){
  float bulge=aHalf.w*(aC.w>.5&&aC.w<1.5?1.-uFlat:1.);
  float r=dot(aQ*vec2(1.,.8),aQ*vec2(1.,.8))/1.64;
  vec3 p=vec3(aQ*aHalf.xy,aHalf.z+bulge*(1.-r));
  vec3 n=normalize(vec3(aQ.x/aHalf.x,aQ.y*.64/aHalf.y,1.64/(2.*bulge+1e-3)));
  vQ=aQ; vA=aA; vB=aB; vC=aC; vHalf=aHalf;
  vP=vec3(dot(aX.xyz,p)+aX.w,dot(aY.xyz,p)+aY.w,dot(aZ.xyz,p)+aZ.w);
  vN=vec3(dot(aX.xyz,n),dot(aY.xyz,n),dot(aZ.xyz,n));
  vec3 v=uEye-vP; vV=vec3(aX.x*v.x+aY.x*v.y+aZ.x*v.z,aX.y*v.x+aY.y*v.y+aZ.y*v.z,aX.z*v.x+aY.z*v.y+aZ.z*v.z);
  gl_Position=uVP*vec4(vP,1.);
}`;

export const GLASS_FS = `${HEAD}${HASH}${ARROW}${ENV}
in vec3 vP,vN,vV; in vec2 vQ; flat in vec4 vA,vB,vC,vHalf; out vec4 o;
uniform sampler2D uFeed,uMosaic,uHero,uPage;
uniform vec4 uPageSize,uRegion,uMe; uniform vec3 uEye; uniform float uGain,uT,uFlat,uRush;
/* vC: power, seed, share of the big picture, 0 a tile / 1 the page / 2 the one in hand */
vec3 pic(vec2 uv,float bias){
  if(vC.w>1.5) return texture(uHero,uv,bias).rgb;
  vec2 pad=vec2(.004);
  return texture(uFeed,vB.xy+clamp(uv,pad,1.-pad)*vB.zw,bias).rgb;
}
void main(){
  float page=vC.w>.5&&vC.w<1.5?1.:0.;
  vec2 q=vQ*(1.+.035*vQ.yx*vQ.yx*(1.-uFlat*page));
  vec2 px=vHalf.xy; float rad=.13*min(px.x,px.y)*(1.-uFlat*page);
  vec2 dd=abs(q)*px-px+rad; float d=length(max(dd,0.))+min(max(dd.x,dd.y),0.)-rad;
  if(d>.012) discard;
  vec3 v=normalize(vV), n=normalize(vN);
  /* the picture is behind a finger of glass */
  vec2 at=q-v.xy/max(v.z,.35)*.045/px*(1.-uFlat*page);
  float pw=vC.x;
  vec2 open=vec2(smoothstep(0.,.35,pw),smoothstep(.3,.85,pw)*.996+.004);
  vec2 z=at/open; float seen=step(abs(z.x),1.)*step(abs(z.y),1.);
  vec2 uv=z*.5+.5;
  float ca=.0016+.004*dot(q,q)*.5;
  vec3 c=vec3(pic(uv+vec2(ca,0.),0.).r,pic(uv,0.).g,pic(uv-vec2(ca,0.),0.).b);
  vec3 halo=pic(uv,4.);
  if(page>.5){
    vec2 p=uRegion.xy+vec2(uv.x,1.-uv.y)*uRegion.zw;
    vec3 k=vec3(0.);
    if(uRush<.002) k=texture(uPage,p/uPageSize.xy,-.4).rgb;
    else{ /* the shutter: what goes past goes past as streaks, not as lines */
      vec2 way=(p-uRegion.xy-uRegion.zw*.5)*uRush;
      float soft=max(log2(length(way)/13./fwidth(p.x)),-.4);
      for(int i=0;i<14;i++) k+=texture(uPage,(p+way*(float(i)/13.-.5))/uPageSize.xy,soft).rgb/14.;
    }
    float a=arrow(p-uMe.xy), w=fwidth(p.x);
    k=mix(k,mix(vec3(1.),vec3(.02),smoothstep(-1.,-1.-w,a)),smoothstep(w*.5,-w*.5,a)*uMe.w);
    c=k*(uPageSize.w>.5?1.:mix(.62,1.,uFlat));
  }
  vec2 mu=vA.xy+uv*vA.zw;
  c=mix(c,texture(uMosaic,mu).rgb,vC.z);
  c=pow(c,vec3(2.2)); halo=pow(halo,vec3(2.2));
  float N=vHalf.y>1.4?200.:110.; N=vC.w>1.5?240.:N;
  float fw=fwidth(uv.y*N), k=smoothstep(.55,.2,fw)*(1.-uFlat*page);
  c*=1.+k*(.42*cos(6.2832*uv.y*N)-.08);
  float M=N*1.33; float fx=fwidth(uv.x*M); float kx=smoothstep(.4,.12,fx)*(1.-uFlat*page);
  c*=1.+kx*.5*cos(6.2832*(uv.x*M+vec3(0.,.333,.667)));
  c+=halo*(uPageSize.w>.5?.22:.07)*(1.-uFlat*page);
  c*=1.+.05*sin(6.2832*(uv.y*.8-uT*.09+vC.y))*(1.-uFlat*page);
  c*=1.-.42*smoothstep(.55,1.45,length(q))*(1.-uFlat*page);
  float line=smoothstep(.9,.35,pw)*smoothstep(0.,.2,pw)*pow(1.-open.y,3.);
  c=c*seen*smoothstep(.3,1.,pw)+vec3(.75,.88,1.)*line*seen*.55;
  c*=uGain;
  c*=smoothstep(.0,-.03,d+.004)*(1.-uFlat*page)+uFlat*page;
  vec3 vw=normalize(vP-uEye), r=reflect(vw,n);
  float f=.035+.55*pow(1.-max(dot(-vw,n),0.),4.);
  vec3 gl1=env(vP+n*.1,r,2.6)*f+vec3(.006,.008,.009);
  gl1+=vec3(.5,.6,.7)*.05*smoothstep(.985,1.,dot(n,normalize(vec3(-.12,.42,.9))));
  o=vec4(c+gl1*(1.-uFlat*page),1.);
}`;

export const ARROW_VS = `${HEAD}
layout(location=0) in vec3 aS;
layout(location=1) in vec3 aN;
uniform mat4 uVP,uM; out vec3 vP,vN; out vec2 vL; out float vF,vFront;
void main(){ vec4 p=uM*vec4(aS,1.); vP=p.xyz; vN=mat3(uM)*aN; vL=vec2(aS.x,-aS.y); vF=abs(aN.z); vFront=step(0.,aN.z); gl_Position=uVP*p; }`;

export const ARROW_FS = `${HEAD}${ARROW}${ENV}${LIT}
in vec3 vP,vN; in vec2 vL; in float vF,vFront; out vec4 o;
void main(){
  float a=arrow(vL); float w=fwidth(a);
  float dark=smoothstep(-1.3,-1.3-w-.05,a)*step(.8,vF)*vFront;
  vec3 n=normalize(vN);
  vec3 c=lit(vP,n,mix(vec3(.86),vec3(.012,.012,.015),dark),mix(.35,.85,dark));
  o=vec4(c,1.);
}`;

export const FLOOR_VS = `${HEAD}
layout(location=0) in vec2 aQ; uniform mat4 uVP; out vec3 vP;
void main(){ vP=vec3(aQ.x*26.,0.,aQ.y*22.-2.); gl_Position=uVP*vec4(vP,1.); }`;

export const FLOOR_FS = `${HEAD}${HASH}${ENV}
in vec3 vP; out vec4 o;
uniform vec3 uEye; uniform vec3 uMood; uniform vec4 uDesk,uSeat;
float block(vec3 p,vec3 d,vec3 c,vec3 h,float soft){
  vec3 a=(c-h-p)/d,b=(c+h-p)/d; vec3 lo=min(a,b),hi=max(a,b);
  float t0=max(max(lo.x,lo.y),max(lo.z,0.)),t1=min(hi.x,min(hi.y,hi.z));
  return smoothstep(0.,soft,t1-t0);
}
void main(){
  vec3 v=normalize(vP-uEye);
  vec2 t=vP.xz/1.9; vec2 cell=floor(t), f=abs(fract(t)-.5);
  float seam=smoothstep(.488,.497,max(f.x,f.y));
  float wear=noise(vP.xz*.9)*.6+noise(vP.xz*3.7)*.4;
  vec3 n=normalize(vec3((noise(vP.xz*2.3)-.5)*.03+(hash(cell)-.5)*.022,1.,(noise(vP.xz*2.3+9.)-.5)*.03+(hash(cell+7.)-.5)*.022));
  vec3 r=reflect(v,n); r.y=max(r.y,.01);
  vec3 s=vec3(0.); float rough=.05+.10*wear;
  for(int i=0;i<6;i++){ float k=(float(i)+hash(gl_FragCoord.xy))/6.-.5;
    vec3 d=normalize(r+vec3(0.,k*rough*3.2,0.)); d.y=max(d.y,.008);
    float bl=1.-.92*max(block(vP,d,vec3(0.,uDesk.x*.5,uDesk.y),vec3(uDesk.z,uDesk.x*.52,uDesk.w),.5),block(vP,d,vec3(uSeat.x,2.,uSeat.z),vec3(.95,1.6,.5),.6));
    s+=env(vP,d,1.6+2.2*wear+1.5*abs(k))*bl; }
  s/=6.;
  float fr=.62+1.9*pow(1.-max(dot(-v,n),0.),3.);
  vec3 dif=env(vP,vec3(0.,.55,-.83),6.)*.12+uMood*.05;
  float sh=smoothstep(.4,2.4,length((vP.xz-uSeat.xz)*vec2(1.,1.2)));
  vec3 c=s*fr*(1.-.75*seam)*(.82+.3*wear)+dif*mix(.4,1.,sh);
  c*=smoothstep(26.,9.,length(vP.xz));
  o=vec4(c,1.);
}`;

/* ---- the last look ---- */

export const SCREEN_VS = `${HEAD}
layout(location=0) in vec2 aQ; out vec2 vUv;
void main(){ vUv=aQ*.5+.5; gl_Position=vec4(aQ,0.,1.); }`;

export const DOWN_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main(){
  vec3 c=texture(uTex,vUv).rgb*.25;
  for(int i=0;i<4;i++){ vec2 d=vec2(i<2?-1.:1.,(i&1)==0?-1.:1.);
    c+=texture(uTex,vUv+d*uPx).rgb*.1875; }
  o=vec4(min(c,vec3(24.)),1.);
}`;

export const UP_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uK;
void main(){
  vec3 c=texture(uTex,vUv).rgb*4.;
  c+=(texture(uTex,vUv+uPx*vec2(1.,0.)).rgb+texture(uTex,vUv-uPx*vec2(1.,0.)).rgb+texture(uTex,vUv+uPx*vec2(0.,1.)).rgb+texture(uTex,vUv-uPx*vec2(0.,1.)).rgb)*2.;
  c+=texture(uTex,vUv+uPx).rgb+texture(uTex,vUv-uPx).rgb+texture(uTex,vUv+uPx*vec2(1.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(-1.,1.)).rgb;
  o=vec4(c/16.*uK,1.);
}`;

export const FILM_FS = `${HEAD}${HASH}
in vec2 vUv; out vec4 o;
uniform sampler2D uTex,uGlow,uPage; uniform vec4 uPageSize,uView; uniform float uReal,uT,uFilm,uSpill;
vec3 film(vec3 x){ x*=.82; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 c=vUv-.5;
  vec3 a=texture(uTex,vUv).rgb;
  a.r=texture(uTex,vUv+c*.0011*uFilm).r; a.b=texture(uTex,vUv-c*.0011*uFilm).b;
  vec3 g=texture(uGlow,vUv).rgb;
  vec2 rim=smoothstep(.5,.22,abs(c));
  vec3 x=a+g*(.16*uFilm+uSpill*rim.x*rim.y);
  x*=1.-.55*uFilm*smoothstep(.35,1.05,length(c*vec2(1.15,1.)));
  x=mix(clamp(x,0.,1.),film(x),uFilm);
  x=pow(x,vec3(1./2.2));
  x+=(hash(gl_FragCoord.xy+floor(uT*12.)*vec2(3.,7.))-.5)*(.012*uFilm+.003);
  if(uReal>0.){
    vec3 p=texture(uPage,(uView.xy+vec2(vUv.x,1.-vUv.y)*uView.zw)/uPageSize.xy).rgb;
    x=mix(x,p,uReal);
  }
  o=vec4(x,1.);
}`;
