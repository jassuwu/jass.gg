/**
 * THE SHADERS. The air follows Hillaire, "A Scalable and Production Ready Sky
 * and Atmosphere Rendering Technique" (EGSR 2020): transmittance, multiple
 * scattering and sky-view tables, with ozone, which is what makes the blue
 * hour blue. Two lamps share one sky, the sun and the moon, so a moonlit
 * night is the same physics as noon at a four-hundred-thousandth of the
 * light. Written here from the paper's equations, no code vendored.
 *
 * One departure. The usual coefficients sample red at 680 nm, where ozone
 * absorbs almost nothing, so their twilight loses only green and goes violet.
 * What a screen means by red sits nearer 610 nm, on top of ozone's absorption
 * peak. With red moved most of the way there, dusk turns blue by itself.
 *
 * Distances are kilometres. Radiance is already multiplied by the exposure
 * when it is written, because half floats cannot hold both noon and midnight.
 */
export const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

export const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler3D;
#define PI 3.14159265
#define sat(x) clamp(x,0.,1.)
`;

/* ---- the medium ---- */

const AIR = `
const float RG=6360.,RT=6460.,H0=1131.3708;
const vec3 BR=vec3(6.7,13.558,33.1)*1e-3;
const float BM=4.6e-3;
const vec3 BO=vec3(2.2,1.88,.085)*1.2e-3;
void medium(float h,out vec3 sR,out float sM,out vec3 ext){
  sR=BR*exp(-h/8.);sM=BM*exp(-h/1.2);
  ext=sR+1.11*sM+BO*max(0.,1.-abs(h-25.)/15.);
}
float toTop(float r,float mu){return max(0.,-r*mu+sqrt(max(0.,r*r*(mu*mu-1.)+RT*RT)));}
float phR(float c){return .0596831*(1.+c*c);}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return .0795775*(1.-g*g)/(k*sqrt(k));}
`;

const TLUT = `
uniform sampler2D uT;
vec3 sunlight(float r,float mu){
  float rho=sqrt(max(0.,r*r-RG*RG)),d=toTop(r,mu),lo=RT-r,hi=rho+H0;
  vec2 uv=vec2((d-lo)/(hi-lo),rho/H0);
  float hz=-sqrt(max(0.,1.-RG*RG/(r*r)));
  return texture(uT,uv*vec2(255./256.,63./64.)+vec2(.5/256.,.5/64.)).rgb*smoothstep(-.006,.006,mu-hz);
}`;

const MLUT = `
uniform sampler2D uM;
vec3 bounced(float r,float mu){
  return texture(uM,vec2(.5+.5*sign(mu)*sqrt(abs(mu)),(r-RG)/(RT-RG))*(31./32.)+.5/32.).rgb;
}`;

export const TRANSMITTANCE =
  HEAD +
  AIR +
  `out vec4 o;
void main(){
  vec2 uv=(gl_FragCoord.xy-.5)/vec2(255.,63.);
  float rho=H0*uv.y,r=sqrt(rho*rho+RG*RG),lo=RT-r,hi=rho+H0,d=lo+uv.x*(hi-lo);
  float mu=d<=0.?1.:clamp((H0*H0-rho*rho-d*d)/(2.*r*d),-1.,1.);
  vec3 od=vec3(0.),sR,e;float sM;
  for(int i=0;i<40;i++){
    float t=(float(i)+.5)/40.*d,h=sqrt(r*r+t*t+2.*r*mu*t)-RG;
    medium(h,sR,sM,e);od+=e*d/40.;
  }
  o=vec4(exp(-od),1.);
}`;

export const MULTI =
  HEAD +
  AIR +
  TLUT +
  `out vec4 o;
void main(){
  vec2 uv=(gl_FragCoord.xy-.5)/31.;
  float q=uv.x*2.-1.,mu=sign(q)*q*q,r=RG+.01+uv.y*(RT-RG-.02);
  vec3 L=vec3(sqrt(max(0.,1.-mu*mu)),mu,0.),l2=vec3(0.),f=vec3(0.);
  for(int i=0;i<64;i++){
    float a=(float(i)+.5)/64.,y=1.-2.*a,s=sqrt(1.-y*y),p=2.399963*float(i);
    vec3 d=vec3(cos(p)*s,y,sin(p)*s);
    float disc=r*r*(y*y-1.)+RG*RG,tg=-r*y-sqrt(max(0.,disc));
    bool hit=disc>0.&&tg>0.;
    float tm=hit?tg:toTop(r,y),dt=tm/20.;
    vec3 T=vec3(1.),sR,e;float sM;
    for(int j=0;j<20;j++){
      vec3 P=vec3(0.,r,0.)+d*(float(j)+.3)*dt;float R=length(P);
      medium(R-RG,sR,sM,e);
      vec3 st=exp(-e*dt),S=(sR+sM),sc=T*(1.-st)/e;
      f+=S*sc/64.;
      l2+=S*sunlight(R,dot(P/R,L))*sc/(64.*4.*PI);
      T*=st;
    }
    if(hit){vec3 P=vec3(0.,r,0.)+d*tm;float m=dot(normalize(P),L);
      l2+=T*sunlight(RG+.01,m)*max(0.,m)*.3/PI/64.;}
  }
  o=vec4(l2/(1.-f),1.);
}`;

/* ---- the sky-view table: azimuth across, altitude (squared) up ---- */

export const SKYVIEW =
  HEAD +
  AIR +
  TLUT +
  MLUT +
  `uniform vec3 uSun,uMoon,uSunE,uMoonE;out vec4 o;
void main(){
  vec2 uv=gl_FragCoord.xy/vec2(256.,128.);
  float az=(uv.x-.5)*2.*PI,v=max(0.,(gl_FragCoord.y-.5)/127.),al=v*v*PI*.5;
  vec3 d=vec3(sin(az)*cos(al),sin(al),-cos(az)*cos(al));
  float r=RG+.25,tm=toTop(r,d.y);
  float cs=dot(d,uSun),cm=dot(d,uMoon);
  /* Two lobes for haze: a broad one that fills the sky round the lamp and a
     tight one that is the glare itself. */
  float ms=mix(hg(cs,.72),hg(cs,.92),.22),mm=mix(hg(cm,.72),hg(cm,.92),.22);
  vec3 T=vec3(1.),L=vec3(0.),sR,e;float sM,t0=0.;
  for(int i=0;i<40;i++){
    float a=(float(i)+1.)/40.,t1=a*a*tm,dt=t1-t0,t=t0+dt*.4;t0=t1;
    vec3 P=vec3(0.,r,0.)+d*t;float R=length(P);vec3 up=P/R;
    medium(R-RG,sR,sM,e);
    vec3 S=uSunE*(sunlight(R,dot(up,uSun))*(sR*phR(cs)+sM*ms)+bounced(R,dot(up,uSun))*(sR+sM))
          +uMoonE*(sunlight(R,dot(up,uMoon))*(sR*phR(cm)+sM*mm)+bounced(R,dot(up,uMoon))*(sR+sM));
    vec3 st=exp(-e*dt);
    L+=T*S*(1.-st)/e;T*=st;
  }
  o=vec4(min(L,vec3(6e4)),1.);
}`;

/* ---- one tileable block of cloud noise ---- */

export const NOISE =
  HEAD +
  `uniform float uZ;out vec4 o;
uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
vec3 h3(ivec3 p,int f,uint s){p=((p%f)+f)%f;return vec3(pcg(uvec3(p)+uvec3(s,s*7u,s*13u)))/4294967295.;}
float worley(vec3 p,int f,uint s){
  p*=float(f);ivec3 i=ivec3(floor(p));vec3 q=fract(p);float m=1.;
  for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){
    ivec3 c=ivec3(x,y,z);vec3 d=vec3(c)+h3(i+c,f,s)-q;m=min(m,dot(d,d));}
  return 1.-sqrt(m);
}
float grad(ivec3 c,vec3 d,int f,uint s){return dot(h3(c,f,s)*2.-1.,d);}
float perlin(vec3 p,int f,uint s){
  p*=float(f);ivec3 i=ivec3(floor(p));vec3 q=fract(p),w=q*q*q*(q*(q*6.-15.)+10.);
  #define G(a,b,c) grad(i+ivec3(a,b,c),q-vec3(a,b,c),f,s)
  return mix(mix(mix(G(0,0,0),G(1,0,0),w.x),mix(G(0,1,0),G(1,1,0),w.x),w.y),
             mix(mix(G(0,0,1),G(1,0,1),w.x),mix(G(0,1,1),G(1,1,1),w.x),w.y),w.z);
}
float pf(vec3 p,int f,uint s){float a=.5,r=0.;for(int k=0;k<4;k++){r+=a*perlin(p,f,s);f*=2;a*=.5;}return sat(r*.95+.5);}
float wf(vec3 p,int f,uint s){return worley(p,f,s)*.625+worley(p,f*2,s)*.25+worley(p,f*4,s)*.125;}
void main(){
  vec3 p=vec3(gl_FragCoord.xy/64.,uZ);
  float w=wf(p,4,1u),b=pf(p,4,2u);
  o=vec4(sat((b-(w-1.))/(1.-(w-1.))),wf(p,5,3u),wf(p,9,4u),pf(p,3,5u));
}`;

/* ---- shared by every pass that looks out of the window ---- */

const VIEW = `
uniform vec3 uR,uU,uF;uniform vec2 uC;uniform float uFoc,uAsp;
vec3 ray(vec2 px){vec2 q=(px-uC)/(uFoc*vec2(uAsp,1.));return normalize(uF+uR*q.x+uU*q.y);}
`;
const SKYTEX = `
uniform sampler2D uSky;
vec3 sky(vec3 d){
  float v=sqrt(max(0.,asin(clamp(d.y,-1.,1.)))/(PI*.5));
  return texture(uSky,vec2(atan(d.x,-d.z)/(2.*PI)+.5,(v*127.+.5)/128.)).rgb;
}`;

/* ---- clouds: a lit slab at two kilometres, and ice at nine ---- */

export const CLOUDS =
  HEAD +
  AIR +
  TLUT +
  VIEW +
  SKYTEX +
  `uniform sampler3D uN;
uniform vec3 uSun,uMoon,uSunE,uMoonE,uTown;
uniform vec4 uWx;   /* cover, thickness, ice, evolution */
uniform vec2 uWind;uniform float uSteps,uJit;
out vec4 o;
const float B=1.5;
float hit(float mu,float h){float r=RG+.25,R=RG+h;return -r*mu+sqrt(max(0.,r*r*(mu*mu-1.)+R*R));}
float dens(vec3 p,float h,float lod,bool fine){
  vec3 q=vec3(p.x+uWind.x,p.y,p.z+uWind.y);
  float big=textureLod(uN,vec3(q.x*.0137,.31+uWx.w*.02,q.z*.0137),0.).a;
  float C=sat(uWx.x+(big-.5)*1.5);
  float n=textureLod(uN,vec3(q.x*.17,q.y*.21+uWx.w*.11,q.z*.17),lod).r;
  float s=smoothstep(0.,.13,h)*smoothstep(1.,.25+.35*C,h);
  float d=sat((n*s-(1.-C))/max(.02,C));
  if(fine&&d>0.){
    float e=textureLod(uN,q*vec3(.83,.95,.83)+vec3(0.,uWx.w*.3,0.),lod).g*.65
           +textureLod(uN,q*vec3(2.1,2.3,2.1),lod).b*.35;
    d=sat((d-(1.-e)*.42*(1.-.5*h))/(1.-.42*(1.-e)));
  }
  return d*uWx.y;
}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
  vec3 d=ray(gl_FragCoord.xy);
  vec3 col=vec3(0.);float T=1.;
  if(d.y>.004){
    vec3 V=vec3(0.,RG+.25,0.);
    vec3 zen=sky(vec3(0.,1.,0.));
    vec3 ring=(sky(vec3(.94,.34,0.))+sky(vec3(-.94,.34,0.))+sky(vec3(0.,.34,.94))+sky(vec3(0.,.34,-.94)))*.25;
    vec3 here=sky(d);
    float t0=hit(d.y,B),top=B+1.9,t1=min(hit(d.y,top),t0+26.);
    if(uWx.x>.02&&t0<150.){
      /* Which lamp lights the slab. Near the hand-over both are weak against
         the sky, so the swap happens where nobody can see it. */
      vec3 M=normalize(V+d*t0);
      vec3 Es=uSunE*sunlight(RG+B+1.,dot(M,uSun)),Em=uMoonE*sunlight(RG+B+1.,dot(M,uMoon));
      float ls=dot(Es,vec3(.33)),lm=dot(Em,vec3(.33));
      bool day=ls>lm;vec3 L=day?uSun:uMoon,E=(day?Es:Em)*abs(ls-lm)/(ls+lm+1e-9);
      float c=dot(d,L);
      float ph=mix(hg(c,.78),hg(c,-.25),.35),ph2=mix(hg(c,.4),hg(c,-.12),.4),ph3=.0796;
      float n=uSteps,dt=(t1-t0)/n,t=t0+dt*fract(ign(gl_FragCoord.xy)+uJit);
      float lod=clamp(log2(t0*.11)*.75,0.,3.2);
      for(float i=0.;i<n;i++){
        vec3 P=V+d*t;float h=(length(P)-RG-B)/1.9;
        vec3 q=vec3(P.x,P.y-RG,P.z);
        float s=dens(q,h,lod,true);
        if(s>.001){
          float od=0.,l=.09;vec3 k=q;
          for(int j=0;j<5;j++){k+=L*l;float hh=(k.y+dot(k.xz,k.xz)/(2.*RG)-B)/1.9;
            if(hh>1.)break;od+=dens(k,hh,lod+.6,j<2)*l;l*=1.75;}
          /* Three octaves of scattering stand in for the light that has
             bounced around inside; the powder term keeps edges from chalking. */
          vec3 S=E*(ph*exp(-od)+.55*ph2*exp(-od*.35)+.32*ph3*exp(-od*.1))*2.6*(1.-.55*exp(-s*.55));
          S+=(zen*(.35+.65*h)+ring*.55)*.42+uTown*(1.-h)*.5;
          float st=exp(-s*dt);
          col+=T*S*(1.-st);T*=st;
          if(T<.015){T=0.;break;}
        }
        t+=dt;
      }
      float air=exp(-(t0+2.)/34.);
      col=mix(here*(1.-T),col,air);
    }
    /* The ice. It sits above everything, so it catches the first light and
       keeps the last. */
    float tc=hit(d.y,9.);vec3 P=V+d*tc;
    if(uWx.z>.01&&T>.01&&tc<330.){
      vec2 q=P.xz+uWind*2.2;
      q+=(textureLod(uN,vec3(q*.004,.2),0.).ga-.5)*26.;
      float w=textureLod(uN,vec3(q.x*.0045,.7+uWx.w*.01,q.y*.0021),0.).a;
      float a=textureLod(uN,vec3(q.x*.019,.1,q.y*.0062),0.).a*.6+textureLod(uN,vec3(q.x*.061,.5,q.y*.017),0.).a*.4;
      float k=smoothstep(.62-.32*uWx.z,.98,w*.62+a*.62)*uWx.z;
      vec3 up=normalize(P);
      vec3 E=uSunE*sunlight(RG+9.,dot(up,uSun))*(mix(hg(dot(d,uSun),.7),.0796,.5))
            +uMoonE*sunlight(RG+9.,dot(up,uMoon))*(mix(hg(dot(d,uMoon),.7),.0796,.5));
      float al=1.-exp(-k*1.5/max(.12,d.y+.05)*.32);
      vec3 S=E*2.1+zen*.5;
      S=mix(here,S,exp(-tc/150.));
      col+=T*S*al;T*=1.-al;
    }
  }
  o=vec4(col,T);
}`;

/* ---- the scene behind and in front of them ---- */

export const SCENE =
  HEAD +
  AIR +
  TLUT +
  VIEW +
  SKYTEX +
  `uniform sampler2D uCl,uFace;uniform sampler3D uN;uniform vec2 uSz;
uniform vec3 uSun,uMoon,uMoonSun,uMoonN,uEcl,uSunE,uGlow,uTown;
uniform mat3 uTurn;
uniform float uRose,uSunR,uSunUp,uMoonR,uMoonB,uHalo,uShine,uDark,uDust,uFaceOn;
out vec4 o;
float vn(vec3 p,float f){return textureLod(uN,p*f,0.).a;}
void main(){
  vec3 d=ray(gl_FragCoord.xy);
  /* The clouds are marched small and dithered. Four taps take the comb out. */
  vec2 cu=gl_FragCoord.xy/uSz,ct=.8/vec2(textureSize(uCl,0));
  vec4 cl=(texture(uCl,cu+ct*vec2(1.,.4))+texture(uCl,cu+ct*vec2(-.4,1.))+texture(uCl,cu+ct*vec2(-1.,-.4))+texture(uCl,cu+ct*vec2(.4,-1.)))*.25;
  float al=asin(clamp(d.y,-1.,1.));
  vec3 T=sunlight(RG+.25,max(d.y,.0));
  vec3 S=sky(d),X=vec3(0.);
  /* Airglow, thicker toward the horizon because the layer is seen edge-on,
     and the town's own glow, which hugs the ground. */
  float z=max(d.y,0.);
  S+=uGlow/sqrt(1.-.965*(1.-z*z))*(.35+.65*smoothstep(0.,.3,z));
  S+=uTown*(exp(-z*7.5)*1.3+exp(-z*2.2)*.22);
  /* The purple light: a quarter of an hour after sunset, dust twenty
     kilometres up is still in the red of it. Easy to miss, never forgotten. */
  if(uRose>0.){float e=(degrees(al)-19.)/12.,q=dot(normalize(d.xz+1e-5),normalize(uSun.xz));
    S+=dot(S,vec3(.3,.5,.2))*vec3(1.25,.2,.62)*uRose*exp(-e*e)*pow(sat(q*.5+.5),5.);}
  if(uDark>0.){
    /* The Milky Way: galactic latitude and longitude, a bulge, and dust. */
    vec3 e=transpose(uTurn)*d;
    vec3 g=vec3(dot(e,vec3(-.05488,-.87344,-.48384)),dot(e,vec3(.49411,-.44483,.74698)),dot(e,vec3(-.86767,-.19808,.45598)));
    float b=g.z,core=pow(sat(g.x*.5+.5),3.);
    float w=mix(.085,.17,core);
    float n=vn(e,1.1)*.6+vn(e+.3,2.7)*.4;
    float band=exp(-b*b/(w*w))*(.35+1.25*core)*smoothstep(.15,.8,n+.22);
    float rift=exp(-pow((b-.012+(vn(e,.8)-.5)*.14)/.042,2.))*smoothstep(.38,.62,vn(e+.11,1.9)+.12)*smoothstep(.1,.75,core+.18);
    /* Star clouds and the gaps between them, and here and there the pink of a
       nebula. Without these the winter half is a smear of fog. */
    float knot=vn(e+.21,5.1)*.6+vn(e+.47,12.7)*.4;
    band*=.45+1.35*smoothstep(.34,.72,knot);
    vec3 hue=mix(vec3(.58,.75,1.16),vec3(1.32,.86,.5),core);
    hue=mix(hue,vec3(1.25,.48,.86),.85*smoothstep(.44,.7,vn(e+.63,2.3)));
    X+=hue*band*(1.-.82*rift)*uDark*.085;
    /* The false dawn: dust between the planets, lit by a sun that is still
       below the horizon. A cone that leans along the ecliptic. */
    float el=acos(clamp(dot(d,uSun),-1.,1.)),be=asin(clamp(dot(d,uEcl),-1.,1.));
    float wd=.13+.16*el;
    X+=vec3(1.,.93,.82)*exp(-be*be/(wd*wd))*pow(max(.35,el),-2.1)*smoothstep(2.2,.4,el)*uDust*.028;
  }
  /* The sun's disc. */
  float cs=dot(d,uSun);
  float rs=uSunR,as=acos(clamp(cs,-1.,1.)),k=as/rs;
  X+=uSunE*uSunUp*((1.-smoothstep(.8,1.12,k))*7.+exp(-k*1.15)*.5+exp(-k*.36)*.05);
  /* A lamp that bright spills in the eye and in the glass. */
  float am=acos(clamp(dot(d,uMoon),-1.,1.))/uMoonR;
  X+=vec3(.8,.9,1.)*uHalo*(.5*exp(-am*1.1)+.13*exp(-am*.34)+.035*exp(-am*.1));
  /* The moon's: a real sphere, lit from where the sun really is. */
  float cm=dot(d,uMoon);
  if(cm>.9){
    vec3 mx=normalize(cross(uMoon,uMoonN)),my=cross(mx,uMoon);
    vec2 p=vec2(dot(d,mx),dot(d,my))/sin(uMoonR);
    float r2=dot(p,p),aa=1.6/(uFoc*uMoonR);
    if(r2<1.+4.*aa){
      vec2 pc=p/max(1.,sqrt(r2)+1e-4);
      float zz=sqrt(max(0.,1.-dot(pc,pc)));
      vec3 n=mx*pc.x+my*pc.y-uMoon*zz;
      float alb=.8;
      if(uFaceOn>0.){
        vec2 t=vec2((pc.x*.5+.5),pc.y*-.5+.5);
        vec2 q=clamp(t,vec2(.012),vec2(.988));
        float lod=log2(192./max(8.,2.*uFoc*uMoonR));
        vec3 f=vec3(textureLod(uFace,vec2(q.x/3.,q.y),lod).r,textureLod(uFace,vec2((q.x+1.)/3.,q.y),lod).r,textureLod(uFace,vec2((q.x+2.)/3.,q.y),lod).r);
        alb=.28+.92*f.x*f.x;
        n=normalize(n-(mx*(f.y-.502)+my*(f.z-.502))*1.5*zz);
      }
      float li=dot(n,uMoonSun),vi=max(zz,.08);
      /* Lommel-Seeliger: dust does not darken at the limb the way a ball does,
         which is why the full moon looks like a flat disc. */
      float ls=max(0.,li)/(max(0.,li)+vi)*2.*smoothstep(-.02,.06,li);
      float edge=1.-smoothstep(1.-aa,1.+aa,sqrt(r2));
      vec3 c=vec3(1.,.965,.9)*alb*ls*uMoonB+vec3(.62,.78,1.)*alb*uShine*(.5+.5*zz);
      /* The disc also blocks what is behind it. */
      X=mix(X,c,edge);
    }
  }
  vec3 c=(S+X*T)*cl.a+cl.rgb;
  o=vec4(c,1.);
}`;

/* ---- stars, planets, and what crosses ---- */

export const STAR_V = `#version 300 es
precision highp float;
layout(location=0)in vec3 aP;layout(location=1)in vec4 aA; /* mag, r, g, b */
uniform mat3 uTurn;uniform vec3 uR,uU,uF;uniform vec2 uC,uSz;
uniform float uFoc,uAsp,uLim,uGain,uTime,uPx,uTwk,uWorld;uniform sampler2D uCl;
out vec3 vC;out float vS;
float h(float n){return fract(sin(n)*43758.5453);}
void main(){
  vec3 d=uWorld>.5?aP:uTurn*aP;
  float z=dot(d,uF);
  vec2 q=uC+uFoc*vec2(uAsp,1.)*vec2(dot(d,uR),dot(d,uU))/max(z,1e-3);
  gl_Position=vec4(q/uSz*2.-1.,0.,1.);gl_PointSize=1.;vC=vec3(0.);vS=1.;
  if(z<.05||d.y<.004||any(lessThan(q,vec2(-9.)))||any(greaterThan(q,uSz+9.))){gl_Position=vec4(3.,3.,0.,1.);return;}
  float air=1./(d.y+.15*pow(max(.1,degrees(asin(d.y))+3.885),-1.253));
  vec3 ext=exp(-vec3(.09,.15,.27)*min(air,14.)*.75);
  float m=aA.x+.2*(air-1.)*.75;
  float vis=smoothstep(uLim+.5,uLim-1.1,m);
  if(vis<=0.){gl_Position=vec4(3.,3.,0.,1.);return;}
  float s=float(gl_VertexID)*1.618+uWorld*77.;
  float amp=uTwk*min(.75,.075*pow(air,1.35))*(uWorld>.5?.25:1.);
  vec3 w=vec3(0.);
  for(int i=0;i<3;i++){float f=3.1+4.7*float(i)+2.*h(s+float(i));
    w+=vec3(sin(uTime*f+s*9.),sin(uTime*f+s*9.+.5*min(air,6.)*.3),sin(uTime*f+s*9.+1.*min(air,6.)*.3))*(.6-.13*float(i));}
  float I=pow(10.,-.4*(m-1.)*.62);
  vC=aA.yzw*ext*I*vis*uGain*max(vec3(.08),1.+amp*w)*textureLod(uCl,q/uSz,0.).a;
  float big=clamp(1.2-m*.3,0.,2.6);
  vS=uPx*(1.+big*.5);
  gl_PointSize=max(3.,vS*6.);
}`;

export const STAR_F =
  HEAD +
  `in vec3 vC;in float vS;out vec4 o;
void main(){
  vec2 p=(gl_PointCoord-.5)*max(3.,vS*6.);float r=length(p)/vS;
  o=vec4(vC*(exp(-r*r*2.4)*1.5+.05*exp(-r*1.7)*smoothstep(3.,2.,r)),0.);
}`;

/* ---- the town, in front of all of it ---- */

export const TOWN =
  HEAD +
  AIR +
  TLUT +
  VIEW +
  SKYTEX +
  `uniform vec3 uSun,uMoon,uSunE,uMoonE,uLamp;uniform vec2 uSz;
uniform float uHome,uHomeOn,uNight,uLate,uPx,uTime,uYaw;
uniform vec4 uMet;uniform float uMetI;uniform vec4 uJet;uniform vec4 uTrail;
out vec4 o;
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h1(i),h1(i+1.),f);}
/* One rank of buildings. x and y in degrees. Returns coverage; fills in the
   lit windows and which face of the block this is. Roofs carry what roofs
   carry: a stair head, a water tank on legs, a mast. */
float rank(float x,float y,float w,float lo,float hi,float seed,float px,out vec3 lamp,out float side){
  float near=smoothstep(.3,.1,px);
  lamp=vec3(0.);side=0.;float c=0.;
  float i0=floor(x/w);
  for(float k=-1.;k<2.;k++){
    float i=i0+k,a=h1(i+seed),b=h1(i*1.7+seed+9.),e=h1(i*3.1+seed+2.),W=w*(.5+.62*b),x0=(i+.5)*w+(a-.5)*w*.6;
    float H=mix(lo,hi,a*a*a*.7+.3*b),u=(x-x0)/W,v=y-H;
    float s=smoothstep(.5+px/W,.5-px/W,abs(u))*smoothstep(px,-px,v);
    /* A setback on the taller ones, so they are not all shoeboxes. */
    if(a>.55)s=max(s,smoothstep(.29+px/W,.29-px/W,abs(u+.12*(e-.5)))*smoothstep(px,-px,v-.42-.5*b));
    float rx=(u-(e-.5)*.5)*W,hw=min(.5,W*.12);
    if(e<.4)s=max(s,smoothstep(hw+px,hw-px,abs(rx))*smoothstep(.36+px,.36-px,v));
    else if(e<.75&&near>0.){
      s=max(s,smoothstep(.2+px,.2-px,abs(rx))*smoothstep(.5+px,.5-px,v)*smoothstep(.18-px,.18+px,v)*near);
      s=max(s,smoothstep(px,0.,abs(abs(rx)-.14)-.01)*step(v,.24)*step(0.,v)*near);}
    if(b>.6)s=max(s,smoothstep(px*.8,0.,abs((u+.3)*W))*step(v,.55+.9*e)*.75*near*step(0.,v));
    if(s>c){
      c=s;side=step(u,.1-.4*e);
      vec2 cell=mix(vec2(.8,.8),vec2(.34+.2*b,.42+.12*a),near);
      vec2 q=vec2((x-x0+W*.5)/cell.x,(-v-.16)/cell.y),id=floor(q);q=fract(q);
      vec2 key=id+vec2(i*17.+seed,seed);
      float r=h2(key),r2=h2(key+3.3),w0=.22+.16*r2;
      float win=smoothstep(w0-px/cell.x,w0+px/cell.x,q.x)*smoothstep(.78+px/cell.x,.78-px/cell.x,q.x)
               *smoothstep(.24-px/cell.y,.24+px/cell.y,q.y)*smoothstep(.74+px/cell.y,.74-px/cell.y,q.y)
               *step(0.,id.y)*step(abs(u),.46)*step(.3,h1(id.x*5.3+i));
      /* Fewer as it gets late. A stairwell stays on all night. Some of it is
         a kitchen, some of it is a television. */
      float on=step(r,uLate*(.35+1.1*h1(i*7.7+seed)))+step(.93,h1(id.x*2.9+i*3.+seed))*.5;
      vec3 t=r2<.16?vec3(.62,.8,1.15):r2<.4?vec3(1.05,.92,.72):vec3(1.,.66,.3);
      lamp=t*win*min(1.,on)*(.3+.9*r2*r2);
    }
  }
  return c;
}
/* A line of trees: big masses, then leaves. */
float trees(float x,float seed){
  float m=n1(x*.21+seed);
  return m*m*1.9+n1(x*.9+seed)*.55+n1(x*3.1)*.22+n1(x*9.)*.11+n1(x*27.)*.05;
}
float seg(vec2 p,vec2 a,vec2 b,out float t){vec2 q=b-a;t=clamp(dot(p-a,q)/max(1e-3,dot(q,q)),0.,1.);return length(p-a-q*t);}
void main(){
  vec3 d=ray(gl_FragCoord.xy);
  /* Drawn on the picture plane, not on the sphere: this lens is wide and tips
     up, and in it every wall would lean. So the town gets a shift lens. */
  float cp=length(uF.xz);
  vec2 sc=(gl_FragCoord.xy-uC)/(uFoc*vec2(uAsp,1.));
  float x=uYaw+57.3*sc.x*cp,y=57.3*(sc.y*cp+uF.y)*cp;
  float px=57.3/uFoc*.75;
  vec3 col=vec3(0.);float A=0.;
  /* What crosses: a meteor, an aeroplane and its trail. Pure light. */
  if(uMetI>0.){float t,l=seg(gl_FragCoord.xy,uMet.xy,uMet.zw,t);
    col+=vec3(.8,.95,1.)*uMetI*exp(-l*l/(uPx*uPx*(.5+.9*t*t)))*t*t*1.6;}
  if(uJet.z>0.){float l=length(gl_FragCoord.xy-uJet.xy);
    col+=mix(vec3(1.),vec3(1.,.12,.06),uJet.w)*uJet.z*exp(-l*l/(uPx*uPx*1.1));}
  if(uTrail.z>0.){float t,l=seg(gl_FragCoord.xy,uTrail.xy,uJet.xy,t);
    float a=exp(-l*l/(uPx*uPx*(.4+3.*(1.-t))))*t*uTrail.z;col+=uTrail.w*vec3(1.)*a;A=a*.3;}
  vec3 hz=sky(normalize(vec3(d.x,.03,d.z)))+uLamp*uNight*.05;
  hz/=1.+.9*dot(hz,vec3(.33));
  /* Air that is lit gold and seen dark goes to rose, not to mustard. */
  hz*=mix(vec3(1.),vec3(1.02,.7,.95),clamp((hz.r-hz.b)/max(hz.r,1e-4),0.,1.));
  vec3 uAmb=sky(vec3(0.,1.,0.))*.4+(sky(vec3(.94,.34,0.))+sky(vec3(-.94,.34,0.))+sky(vec3(0.,.34,.94))+sky(vec3(0.,.34,-.94)))*.15+uLamp*uNight*.012;
  vec3 ks=uSunE*sunlight(RG+.2,uSun.y)/PI,km=uMoonE*sunlight(RG+.2,uMoon.y)/PI;
  bool day=ks.r>km.r;vec3 uKey=day?ks:km,kD=day?uSun:uMoon;
  vec3 kd=normalize(vec3(kD.x,0.,kD.z));
  vec2 dn=normalize(d.xz),rt=vec2(-dn.y,dn.x);
  float back=dot(dn,kd.xz),lr=dot(rt,kd.xz);
  /* Mist lies in the streets: everything is hazier at its feet. */
  float low=exp(-max(0.,y+1.2)/1.1);
  vec3 dark=vec3(.055,.06,.07)*uAmb;
  /* The hills. */
  float hh=.35+n1(x*.11+3.)*1.7+n1(x*.31)*.55+n1(x*1.3)*.13+n1(x*7.)*.03;
  float a=smoothstep(hh+px,hh-px,y);
  if(a>0.){vec3 c=mix(uAmb*.14,hz,.6+.25*low);col=mix(col,c,a);A=max(A,a);}
  /* Three ranks of town, each nearer, darker and less made of air, with trees
     between them. */
  vec3 lamp;float side;
  for(int k=0;k<3;k++){
    float f=float(k);
    vec3 sz=k==0?vec3(1.1,.25,2.1):k==1?vec3(2.1,-.3,2.):vec3(4.6,-1.9,.75);
    a=rank(x+f*31.7,y,sz.x,sz.y,sz.z,f*41.+5.,px,lamp,side);
    if(a>0.){
      float face=side>.5?max(0.,-lr):max(0.,lr);
      vec3 paint=mix(vec3(.5,.46,.41),vec3(.3,.3,.33),h1(floor((x+f*31.7)/sz.x)+f));
      vec3 c=paint*(uAmb*(.3+.12*side)+uKey*(face*.7+max(0.,-back)*.7));
      c=mix(c,hz,(k==0?.42:k==1?.2:.05)+(k==0?.3:k==1?.26:.12)*low);
      c+=uLamp*lamp*uNight*(k==2?.95:k==1?.8:.5);
      col=mix(col,c,a);A=max(A,a);
    }
    float th=k==0?trees(x,11.)*.55-.15:k==1?trees(x*.8,37.)*.62-.75:trees(x*.6,3.)*.8-2.;
    a=smoothstep(th+px,th-px,y);
    if(a>0.){vec3 g=vec3(.13,.17,.09)*(uAmb*.55+uKey*(.25*max(0.,-back)+.12))+dark*.3;
      g=mix(g,hz,(k==0?.36:k==1?.16:.03)+(k==0?.3:k==1?.22:.08)*low);
      col=mix(col,g,a);A=max(A,a);}
  }
  /* The house across the way. One window, and it goes dark at 9:15. */
  float hx=x-uHome;hx-=360.*floor(hx/360.+.5);
  float roof=2.35-abs(hx)*.5;
  a=smoothstep(2.35+px,2.35-px,abs(hx))*smoothstep(roof+px,roof-px,y);
  a=max(a,smoothstep(2.05+px,2.05-px,abs(hx))*smoothstep(1.3+px,1.3-px,y));
  a=max(a,smoothstep(.2+px,.2-px,abs(hx-1.1))*smoothstep(2.5+px,2.5-px,y)*step(1.,y));
  if(a>0.){
    vec3 c=mix(vec3(.24,.22,.21)*(uAmb*.4+uKey*(max(0.,-back)*.6+max(0.,lr)*.2)),hz,.03+.06*low);
    c*=1.-.35*smoothstep(roof-.12,roof-.02,y);
    vec2 w=abs(vec2(hx+.45,y-.35))-vec2(.42,.5);
    float in_=smoothstep(px,-px,max(w.x,w.y));
    float bar=smoothstep(px*.3,px*1.1,min(abs(hx+.45),abs(y-.45)));
    c=mix(c,uLamp*vec3(1.05,.8,.5)*1.25*uHomeOn+hz*.1*(1.-uHomeOn),in_*mix(1.,bar,.7*smoothstep(.3,.1,px)));
    col=mix(col,c,a);A=max(A,a);
  }
  float th=trees(x*.7,71.)*.72-2.35;
  a=smoothstep(th+px,th-px,y);
  col=mix(col,vec3(.09,.12,.07)*(uAmb*.5+uKey*.12)+hz*.005,a);A=max(A,a);
  o=vec4(col,A);
}`;

/* ---- bloom ---- */

export const DOWN =
  HEAD +
  `uniform sampler2D uA;uniform vec2 uSz;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uSz,p=.5/uSz;
  vec3 c=texture(uA,u).rgb*4.;
  for(int i=0;i<4;i++)c+=texture(uA,u+p*vec2(i%2==0?-1.:1.,i<2?-1.:1.)*1.0).rgb;
  o=vec4(min(c/8.,vec3(400.)),1.);}`;
export const UP =
  HEAD +
  `uniform sampler2D uA;uniform vec2 uSz;uniform float uK;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uSz,p=1./uSz;vec3 c=vec3(0.);
  for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)c+=texture(uA,u+p*vec2(x,y)).rgb*float((2-abs(x))*(2-abs(y)));
  o=vec4(c/16.*uK,1.);}`;

/* ---- the window itself, and its light on the page ---- */

export const GLASS =
  HEAD +
  `uniform sampler2D uS,uB,uLow;uniform float uLevels,uSpillK,uSqueeze;
uniform vec4 uRect;      /* the opening on this canvas: x, y, w, h, y up */
uniform float uDpr,uScale,uOpen,uDarkRoom,uNight,uRain,uTime;
uniform vec2 uEye,uCanvas;uniform vec4 uPool;uniform vec3 uPoolC;
out vec4 o;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 h32(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
/* A filmic curve per channel, then a little of the colour it took handed back. */
/* air: how much of this is sky: the squeeze is for the sky's sake, and what
   stands in front of it is meant to stay a silhouette. */
vec3 tone(vec3 c,float air){
  c=max(c,0.);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l)*vec3(.4,.8,1.8),c,1.-.62*uNight*exp(-l*2.6));
  c*=pow(max(l,2e-4)/.11,-uSqueeze*mix(.3,1.,air));
  /* Vibrance: what is already coloured gets more so, greys are left alone. */
  float hi=max(c.r,max(c.g,c.b)),lo=min(c.r,min(c.g,c.b));
  c=max(vec3(0.),mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.22+.2*(hi-lo)/max(hi,1e-5)));
  vec3 t=1.-exp(-c*1.05);
  float m=max(c.r,max(c.g,c.b));
  vec3 k=c/max(m,1e-5)*(1.-exp(-m*1.05));
  t=mix(t,k,.55);
  return pow(t,vec3(1./2.2));
}
/* Rain on the pane: beads that sit, and drops that gather and run. Returns a
   bend for the light and how clear the glass has been wiped. */
vec3 rain(vec2 p){
  vec2 n=vec2(0.);float clear=0.;
  for(int L=0;L<2;L++){
    float s=L==0?7.:12.;vec2 g=p/s;vec2 i=floor(g);
    for(int x=-1;x<2;x++)for(int y=-1;y<2;y++){
      vec2 c=i+vec2(x,y);vec3 r=h32(c+float(L)*17.);
      float life=fract(r.z+uTime*(.02+.05*r.x));
      float R=(.12+.3*r.x*r.y)*smoothstep(0.,.25,life)*smoothstep(1.,.92,life)*step(r.z,uRain);
      vec2 q=g-c-.2-.6*r.xy;q.y*=.82;
      float l=length(q);if(l<R){float k=l/R;n+=q/R*k*(1.-.25*k)*3.6*s*.35;clear=max(clear,smoothstep(1.,.7,k));}
    }
  }
  float w=15.;float c=floor(p.x/w);vec3 r=h32(vec2(c,3.));
  float sp=.35+.7*r.x,run=uTime*sp*.22+r.y*9.,ph=fract(run),H=170.;
  float yy=H*(1.-ph*ph*(3.-2.*ph)*1.25)-30.;
  float wob=sin(p.y*.09+r.z*40.)*2.2+sin(p.y*.031+r.x*9.)*2.;
  float x=p.x-(c+.3+.4*r.z)*w-wob;
  if(r.z<uRain*.85){
    vec2 q=vec2(x,(p.y-yy)*.62);float R=2.+1.5*r.y,l=length(q);
    if(l<R){n+=q/R*4.6;clear=1.;}
    float tr=smoothstep(1.7,.9,abs(x))*step(yy,p.y)*smoothstep(130.,0.,p.y-yy);
    n.x+=x*tr*1.1;clear=max(clear,tr*.8);
  }
  return vec3(n,clear);
}
vec3 low(vec2 u){return textureLod(uLow,u,0.).rgb;}
float box(vec2 p,vec2 a,vec2 b,float s){vec2 q=smoothstep(a-s,a+s,p)*smoothstep(b+s,b-s,p);return q.x*q.y;}
void main(){
  vec2 P=gl_FragCoord.xy;
  vec2 q=(P-uRect.xy)/uDpr;              /* css px from the opening's corner */
  vec2 W=uRect.zw/uDpr;float S=uScale;
  vec3 c=vec3(0.);float A=0.;
  float lip=5.*S,sill=5.*S,bn=.18/(1.-pow(.82,uLevels));
  bool in_=q.x>0.&&q.y>0.&&q.x<W.x&&q.y<W.y;
  if(in_){
    /* The wall has thickness. The far edge of the hole shifts against the
       near one as the eye moves, which is the whole of the depth. */
    float d=4.*S;vec2 e=uEye*2.6*S;
    vec2 a=vec2(d,d*.2)+max(e,-vec2(d,d*.2)*.9),b=W-vec2(d)+min(e,vec2(d)*.9);
    vec2 g=(q-a)/(b-a);
    bool pane=g.x>0.&&g.x<1.&&g.y>0.&&g.y<1.;
    vec3 soft=low((P-uRect.xy)/uRect.zw);
    if(pane){
      vec2 off=vec2(0.);float wipe=1.,mist=0.;
      if(uRain>0.&&uOpen<.99){vec3 r=rain(q/S);off=-r.xy*S*uDpr*(1.-uOpen);wipe=r.z;mist=(1.-wipe)*.55*uRain*(1.-uOpen);}
      vec2 u=clamp((P+off-uRect.xy)/uRect.zw,.002,.998);
      vec4 s4=textureLod(uS,u,0.);vec3 s=s4.rgb,bl=textureLod(uB,u,0.).rgb*bn;
      c=mix(s,bl*.92,mist)+bl*mix(.03,.085,s4.a);
      /* Glass: two faint slabs of room light lying across it. */
      float sh=q.x*.9+q.y-W.y*.75-uEye.x*7.;
      float sheen=(smoothstep(0.,2.,sh)*smoothstep(W.x*.2,W.x*.2-2.,sh)+.55*smoothstep(W.x*.27,W.x*.27+2.,sh)*smoothstep(W.x*.34,W.x*.34-2.,sh))*(1.-uOpen);
      c=tone(c,s4.a)+sheen*(uDarkRoom>.5?.012:.03+.02*uNight);
      /* The sashes: two leaves, a bar across each, hung at the sides. They
         swing out of the way as the window opens. */
      float th=uOpen*1.5,cw=cos(th),sw=sin(th);
      vec2 G=b-a;float half_=G.x*.5;
      float xh=min(q.x-a.x,b.x-q.x),u1=xh/max(.5,half_*cw);
      float bar=1.45*S,tb=2.1*S;
      if(u1<1.){
        float v=(q.y-a.y)/G.y;v=(v-.5)/(1.-.5*sw*u1)+.5;
        float vy=v*G.y,m=0.;
        m=max(m,smoothstep(.6/uDpr,-.6/uDpr,xh-tb*max(cw,.4)));
        m=max(m,smoothstep(.6/uDpr,-.6/uDpr,(1.-u1)*half_*cw-bar*max(cw,.4)));
        m=max(m,smoothstep(.6/uDpr,-.6/uDpr,vy-tb));m=max(m,smoothstep(.6/uDpr,-.6/uDpr,G.y-vy-tb));
        m=max(m,smoothstep(.6/uDpr,-.6/uDpr,abs(vy-G.y*.5)-bar*.8));
        m*=step(0.,v)*step(v,1.);
        vec3 paint=uDarkRoom>.5?vec3(.10):vec3(.93);
        vec3 lit=tone(soft,1.)*(uDarkRoom>.5?.34:.1);
        c=mix(c,paint*(uDarkRoom>.5?1.:1.-.1*uNight)+lit,m*(1.-smoothstep(.75,1.,uOpen)));
      }
    }else{
      /* The reveal: each face is lit by the sky on the other side. */
      float L=q.x-a.x,R=b.x-q.x,U=b.y-q.y,Dn=q.y-a.y;
      float m=min(min(L,R),min(U,Dn));
      vec2 fr=m==L?vec2(.85,.5):m==R?vec2(.15,.5):m==U?vec2(.5,.25):vec2(.5,.7);
      float base=m==Dn?1.:m==U?.62:.8;
      vec3 l=tone(low(fr)*1.15,1.);
      vec3 wall=uDarkRoom>.5?vec3(.055):vec3(.86);
      c=uDarkRoom>.5?wall*base+l*base*.42:wall*base*mix(vec3(1.),l*.75+.35,.55-.25*uNight)+.04;
    }
    A=1.;
  }else{
    /* The sill: a ledge that catches what comes in. */
    vec2 s0=vec2(-lip,-sill),s1=vec2(W.x+lip,0.);
    float k=box(q,s0,s1,.35/uDpr*2.);
    vec3 l=tone(low(vec2(clamp(q.x/W.x,0.,1.),.35))*1.2,1.);
    float top=smoothstep(-1.4*S,-1.*S,q.y);
    vec3 st=uDarkRoom>.5?vec3(.085)+l*mix(.1,.5,top):mix(vec3(.80),vec3(.97),top)*mix(vec3(1.),l*.6+.45,.3+.2*top);
    /* Everything below is light on the page, or the lack of it. */
    float below=-q.y-sill;
    vec3 add=vec3(0.),mul=vec3(1.);
    if(below>0.){
      /* Where on the pane did the light reaching this spot come through? */
      float D=below/uPool.z;                      /* distance out from the wall */
      vec2 t=vec2(q.x+uPool.x*D,uPool.w+uPool.y*D);
      float pen=.6+D*.055;
      float dd=4.*S;
      float m=box(t,vec2(dd),W-dd,pen);
      float gap=abs(t.x-W.x*.5),bar=smoothstep(1.2-pen,1.2+pen,gap)*smoothstep(1.-pen,1.+pen,abs(t.y-W.y*.5));
      m*=mix(1.,bar,.85);
      float fall=exp(-D*.006);
      vec2 c0=vec2(q.x-W.x*.5,below+W.y*.45);
      float amb=W.x*W.y/(W.x*W.y+dot(c0,c0)*1.9)*smoothstep(0.,14.,below+4.);
      vec3 sp=tone(low(vec2(.5,.45)),1.)*uSpillK;
      vec3 pool=uPoolC*m*fall,spill=sp*amb;
      add=pool+spill;
      float pk=max(uPoolC.r,max(uPoolC.g,uPoolC.b));vec3 pt=uPoolC/max(1e-4,pk);
      float sh=box(vec2(q.x,below),vec2(-lip-1.,-2.),vec2(W.x+lip+1.,3.5),2.5);
      /* White paper cannot be lit any brighter, so on paper the light is what
         the shade around it is not. */
      float k_=sat(pk*3.6),near=sat(amb*1.7);
      vec3 shade=mix(vec3(1.),vec3(.915,.93,.965),near*k_);
      shade*=mix(vec3(1.),.74+.26*sp/max(1e-4,max(sp.r,max(sp.g,sp.b))),amb*.5*(1.-k_)*sat(max(sp.r,sp.b)*9.));
      mul=mix(shade,mix(vec3(1.),pt,.42),m*fall*k_);
      mul*=1.-.13*sh*(1.-uOpen);
      add*=1.-.8*sh;
    }
    vec2 rim=P/uDpr;
    float f=(1.-smoothstep(0.,.5,uOpen))*smoothstep(0.,46.,rim.x)*smoothstep(0.,90.,uCanvas.x-rim.x)*smoothstep(0.,40.,rim.y);
    if(uDarkRoom>.5){
      add=min(add*f,vec3(.26));
      c=add;A=max(add.r,max(add.g,add.b));
    }else{
      mul=mix(vec3(1.),mul,f);
      float lo=min(mul.r,min(mul.g,mul.b));A=1.-lo;c=mul-lo;
    }
    c=mix(c,st,k);A=mix(A,1.,k);
  }
  float n=h2(P+fract(uTime)*61.)+h2(P*1.7+9.+fract(uTime)*37.)-1.;
  if(A>0.)c+=n/255.*A;
  o=vec4(clamp(c,0.,1.),A);
  o.rgb=min(o.rgb,vec3(A));
}`;
