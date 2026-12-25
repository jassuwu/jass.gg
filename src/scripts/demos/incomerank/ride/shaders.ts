/**
 * The light. One evening, shared by everything that is drawn: the sky's colours,
 * the haze that is made of them, and the warm lamps underneath.
 */
import { CHILD } from "./cast";
import { R } from "./seating";
export const lin = (h: string) => {
  const n = parseInt(h.slice(1), 16),
    f = (v: number) => {
      v /= 255;
      return (
        v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
      ).toFixed(5);
    };
  return `vec3(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
#define PI 3.14159265
const float R = ${R.toFixed(1)};
`;
export const AIR = `
uniform vec3 uCam;        // from the middle of the planet, metres
uniform vec3 uSun;        // where it went down
uniform float uHigh;      // how far above the grass the eye is
uniform float uDark;      // 0 on the ground, 1 where there is no air left
uniform float uThin;      // the sky's colours, squeezed toward the edge of the ball as it falls away
uniform float uDip;       // how far below level the edge of the ball is
uniform float uTime;
uniform float uLit;       // the lamps come on one by one
uniform float uCold;      // 1 once you have been shown where you are: the lamps are out and the light is cold
const vec3 KEY = vec3(.46,.72,-.52); // where the cold light comes from
float h11(float p){ p = fract(p*.1031); p *= p+33.33; return fract(p*(p+p)); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
uniform sampler2D uSkyT; // the whole sky, worked out once a picture: round from the sun, by up from the edge of the ball
vec3 skyLut(float az, float e){ return textureLod(uSkyT, vec2(az, sqrt(clamp(e/PI,0.,1.))), 0.).rgb; }
/* which way round from the sun; on the face of the ball it closes up smoothly instead of coming to a point */
float roundFrom(vec3 d){ float l = length(d.xz), w = d.y < 0. ? min(1., l/max(.05,cos(uDip))) : 1.; return dot(d.xz/max(l,1e-5), normalize(uSun.xz))*w*.5+.5; }
vec3 skyAt(vec3 d){ return skyLut(roundFrom(d), asin(clamp(d.y,-1.,1.)) + uDip); }
/* the same sky with the detail left out, for haze and for what falls on people. Looking down there is less lit air in the way, and more of the planet's own shade */
vec3 hazeAt(vec3 d){
  float e = asin(clamp(d.y,-1.,1.)) + uDip; vec3 c = skyLut(roundFrom(d), max(e,0.)+.05)*.92;
  return mix(c, mix(${lin("#46467f")}*.36, ${lin("#39424d")}*.10, uCold)*exp(-2.*uDark), smoothstep(.02,-.55,e)*.85);
}
const float HZ = 13.;
/* rgb: light the evening adds on the way; a: what is left of the thing itself */
vec4 haze(vec3 rel, float hf){
  float d = length(rel), h0 = max(uHigh,0.), h1 = max(hf,0.), dh = h1-h0;
  float m = abs(dh) < .05 ? exp(-h0/HZ) : HZ*(exp(-h0/HZ)-exp(-h1/HZ))/dh;
  float tau = d*(m*.0082 + .00022*exp(-min(h0,h1)/900.)) * (1.-uDark);
  tau += uCold*(1.-smoothstep(.15,.5,uDark))*max(0.,d-9.)*.011; // and away from you it's dark
  float T = exp(-tau);
  vec3 c = hazeAt(rel/d);
  // low down it is full of lamps
  c = mix(c, c*.6 + ${lin("#ff9d4d")}*.26*uLit, exp(-min(h0,h1)/5.)*.38*(1.-uCold));
  return vec4(c*(1.-T), T);
}
/* what a surface facing n gets from the whole sky */
vec3 domeK(vec3 n, vec3 up, float k){
  if (uCold > .5) { vec3 K = normalize(KEY); float l = max(0.,dot(n,K)); return (${lin("#5d6a7a")}*(.10+.10*dot(n,up)) + vec3(.80,.92,1.06)*(.92*l + .10*pow(max(0.,dot(n,K)*.5+.5),2.)))*k; } // one hard light, a long way up, and hardly anything in the shadows
  float u = dot(n,up), s = dot(n, normalize(uSun - up*dot(uSun,up)));
  vec3 top = ${lin("#6484d8")}*.40, warm = ${lin("#ff8a66")}*.58, cool = ${lin("#7f86c8")}*.24, below = ${lin("#4a5a52")}*.07;
  vec3 side = mix(cool, warm, smoothstep(-.6,1.,s));
  vec3 c = mix(side, top, smoothstep(-.1,1.,u)*.75); c = mix(c, below, smoothstep(.1,-1.,u)*.85);
  // it is a small planet: a street away, round toward the sun, it hasn't set yet
  float day = smoothstep(.04,.95,dot(up,uSun)); c += ${lin("#ffab66")}*1.5*day*max(0.,dot(n,normalize(uSun+up*.2)));
  return c*k*.62;
}
vec3 dome(vec3 n, vec3 up){ return domeK(n,up,exp(-3.*uDark)); }
float logz(float w){ return (2.*log2(max(1e-4,w+1.))/32. - 1.)*w; }
`;
export const DATA = `
uniform usampler2D uA, uB;
uniform mat4 uVP;       // turns camera-relative metres into the picture
uniform vec4 uLamp[64]; // where each of them keeps their light; w: which light it is, and ten for each of sitting, standing and lying
const uint CHILD = ${CHILD}u; // and up: somebody in the arms of somebody else, who has a light and no body of their own
uniform float uPx;      // pixels per metre at one metre
uniform vec2 uHold[8];  // lights held up: seconds since each went up, and since it came down (-1: still up)
uniform float uHoldAt;  // how high whoever started it hangs
uniform vec3 uAnswer;   // where on the grass you stand, and 1 when it is there that you hold it up, in front of somebody: then it is all of them who answer
uniform vec3 uMet;      // somebody who was touched: who, how far round they turn, how much of it they have done
struct Fig { vec3 pos; float income; uint k; bool mir; float size; float yaw; float seed; uint wear; vec3 top; vec3 leg; vec3 wrap; float tone; uint nb; float hair; int acc; float met; };
vec3 rgb8(uint c){ vec3 v = vec3(float((c>>24)&255u), float((c>>16)&255u), float((c>>8)&255u))/255.; return v*v*(v*.3+.7); }
Fig figure(int id){
  ivec2 t = ivec2(id & 1023, id >> 10); uvec4 a = texelFetch(uA,t,0), b = texelFetch(uB,t,0); Fig f;
  f.pos = uintBitsToFloat(a.xyz); f.nb = a.w; f.k = b.x & 63u; f.mir = (b.x & 64u) != 0u;
  f.size = .94 + float((b.x>>7)&15u)/15.*.11; f.yaw = float((b.x>>11)&4095u)/4095.*6.2831853; f.seed = float((b.x>>23)&127u)/127.;
  f.top = rgb8(b.y); f.tone = float(b.y & 255u)/28.; f.leg = rgb8(b.z); f.hair = float(b.z & 255u)/255.; f.wrap = rgb8(b.w); f.acc = int(b.w & 255u);
  int m = int(uMet.x); f.met = id == m || (f.k >= CHILD && id == m+1) ? uMet.z : 0.; f.yaw += uMet.y*f.met; return f;
}
vec4 lampOf(uint k, out float pose){ vec4 L = uLamp[k]; pose = floor(L.w*.1+.01); L.w -= pose*10.; return L; }
void frameOf(vec3 up, float yaw, out vec3 T, out vec3 F){
  vec3 t = normalize(cross(up, vec3(0,0,1))), f = cross(t, up); F = f*cos(yaw)+t*sin(yaw); T = t*cos(yaw)-f*sin(yaw);
}
/* what colour each kind of light is */
vec3 glow(float kind, float seed){
  vec3 c = vec3(1.,.50,.17);                       // lamp
  if (kind > .5) c = vec3(1.,.44,.11);             // candle
  if (kind > 1.5) c = vec3(1.,.66,.33);            // bulb
  if (kind > 2.5) c = vec3(.55,.74,1.);            // phone
  if (kind > 3.5) c = vec3(.42,.62,1.);            // tv
  if (kind > 4.5) c = vec3(1.,.40,.10);            // flame
  if (kind > 5.5) c = mix(vec3(1.,.47,.14), vec3(1.,.60,.24), seed); // paper lantern, never red
  if (kind < 2.5) c *= mix(vec3(1.05,.86,.72), vec3(.95,1.08,1.35), seed);
  return mix(c, vec3(.60,.74,.95)*(.05+.10*seed+.28*smoothstep(80.,400.,uHigh)), uCold);
}
/* each comes on when somebody gets round to it */
float onNow(int id){ float s = h11(float(id)*.731+.37)*.88; return smoothstep(s, s+.12, uLit); }
/* It runs from lamp to lamp: x, how far this one is held up; y, how lately it went. The ones near you answer at once and the far side of the world some seconds later */
vec2 held(vec3 p, float seed){
  if (uHold[0].x < 0.) return vec2(0.);
  float s = atan(length(p.xz), p.y)*R, dh = length(p)-R-uHoldAt, wait = .9*pow(length(vec2(s,min(abs(dh),400.)*.6))/9.+.02, .55) + seed*.35, all = uAnswer.z; vec2 o = vec2(0.);
  // from yours outwards, and up, and up: a second for every four times as high. And as long as it is up they breathe, all of them together, and that goes out from you too
  if (all > 0.) wait = .1 + .46*pow(length(p.xz/max(length(p.xz),1e-3)*s-uAnswer.xy)/3., .6) + .5*log2(1.+max(dh,0.)/2.5) + seed*.45;
  for (int i=0;i<8;i++) { if (uHold[i].x < 0.) break; float a = uHold[i].x-wait, b = uHold[i].y < 0. ? -1. : uHold[i].y-wait; float k = smoothstep(0.,.35,a)*(1.-smoothstep(0.,1.2,b)); o.x = max(o.x,k); o.y = max(o.y, step(0.,a)*exp(-max(a,0.)*mix(2.2,1.1,all))*smoothstep(0.,.12,a)*(1.+.7*all)+all*k*(.4+.55*smoothstep(1.2,3.,a)*pow(.5-.5*cos((a-1.2)*1.65),3.))); }
  return o;
}
float alive(float kind, float seed, float t){
  if (kind > 3.5 && kind < 4.5) { float b = floor(t*2.6+seed*40.), f = smoothstep(0.,.35,fract(t*2.6+seed*40.)); return mix(.72+.4*h11(b+seed*91.), .72+.4*h11(b+1.+seed*91.), f); }
  if ((kind > .5 && kind < 1.5) || kind > 4.5) return 1. + .10*sin(t*7.3+seed*50.) *sin(t*3.1+seed*17.) + .05*sin(t*13.7+seed*80.);
  return 1.;
}
`;
export const FULL =
  HEAD +
  `
out vec2 vUv; void main(){ vec2 p = vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUv = p*.5+.5; gl_Position = vec4(p,0,1); }`;
/** the same, behind everything */
export const FAR = FULL.replace("vec4(p,0,1)", "vec4(p,1,1)");

/** the evening sky itself, into a small table */
export const LUT_F =
  HEAD +
  AIR +
  `
vec3 band(float t, bool sunny){
  vec3 c;
  if (sunny) {
    c = mix(${lin("#ffbd6e")}*1.75, ${lin("#ff8648")}*1.12, smoothstep(0.,.035,t));
    c = mix(c, ${lin("#ec6a68")}*.66, smoothstep(.025,.085,t));
    c = mix(c, ${lin("#9a6398")}*.42, smoothstep(.075,.165,t));
    c = mix(c, ${lin("#435c9f")}*.35, smoothstep(.14,.28,t));
  } else {
    c = mix(${lin("#35487c")}*.50, ${lin("#5d62a0")}*.50, smoothstep(.01,.07,t));
    c = mix(c, ${lin("#a9759a")}*.46, smoothstep(.05,.14,t));
    c = mix(c, ${lin("#5a6bb0")}*.40, smoothstep(.12,.25,t));
    c = mix(c, ${lin("#335498")}*.34, smoothstep(.22,.45,t));
  }
  return mix(c, ${lin("#142c63")}*.34, smoothstep(.27,.85,t));
}
vec3 skyFull(vec3 d){
  if (uCold > .5) { float up = max(0., asin(clamp(d.y,-1.,1.))+uDip); return (${lin("#6d7f92")}*.17*exp(-up*9./uThin) + ${lin("#2a3440")}*.11*exp(-up*2.2) + ${lin("#0b0f16")}*.35)*(1.-smoothstep(.05,.9,uDark)); }
  float e = (asin(clamp(d.y,-1.,1.)) + uDip) / (PI*.5) / uThin;
  float t = clamp(e, 0., 1.);
  float az = dot(normalize(d.xz+1e-5), normalize(uSun.xz))*.5+.5;
  az = smoothstep(.12, 1., az);
  vec3 c = mix(band(t,false), band(t,true), az);
  // the last of it, where the sun was
  float g = max(0., dot(normalize(vec3(d.x, d.y + sin(uDip), d.z)), normalize(uSun)));
  c += ${lin("#ff9a3c")} * (pow(g, 40.)*.8 + pow(g, 8.)*.10) * (1.-uDark);
  // the colour goes as the air does, from the top down
  float gone = uDark * (1. + 1.4*t);
  c *= exp(-3.2*gone*gone - .9*uDark*t*3.);
  // and up where hardly anybody is, the last blue there is, a long way up from the edge of the ball
  float last = smoothstep(.24,.44,uDark)*(1.-smoothstep(.46,.56,uDark)*.75)*(1.-smoothstep(.54,.64,uDark)), up = max(0., e*uThin*PI*.5);
  c += last*(${lin("#2f56b8")}*.17*exp(-1.5*up) + ${lin("#e8794a")}*.10*exp(-5.5*up)*az);
  return c * (1. - smoothstep(.9, 1., uDark)) * .56; // it's late
}

in vec2 vUv; out vec4 o;
void main(){
  float e = vUv.y*vUv.y*PI - uDip, c = clamp(vUv.x*2.-1.,-1.,1.), s = sqrt(1.-c*c); vec2 a = normalize(uSun.xz), h = a*c + vec2(-a.y,a.x)*s; e = min(e, PI*.5);
  o = vec4(skyFull(vec3(h.x*cos(e), sin(e), h.y*cos(e))),1.);
}`;

export const SKY_F =
  HEAD +
  AIR +
  `
in vec2 vUv; out vec4 o; uniform vec3 uRx, uRy, uRz; uniform vec2 uTan;
uniform vec4 uMoon; // direction, sine of its angular radius
void main(){
  vec2 p = vUv*2.-1.; vec3 d = normalize(uRz + uRx*p.x*uTan.x + uRy*p.y*uTan.y);
  vec3 c = skyAt(d);
  // high thin cloud, lit from underneath by where the sun went
  float el = asin(d.y)+uDip; float fade = (1.-smoothstep(.06,.26,uDark))*smoothstep(.015,.10,el)*(1.-uCold);
  if (fade > .001) {
    vec2 q = d.xz/(max(d.y + sin(uDip)*.7,.0)+.13); float a = atan(uSun.x,uSun.z)+.5; q = mat2(cos(a),-sin(a),sin(a),cos(a))*q;
    float w = fbm(q*vec2(.55,1.9)+vec2(uTime*.004,0.)); float n = fbm(q*vec2(1.5,5.2)+w*1.9+vec2(uTime*.006,2.));
    float k = smoothstep(.44,.80,n*.62+w*.52)*fade*(1.-smoothstep(.5,1.35,el)*.75);
    float az = dot(normalize(d.xz), normalize(uSun.xz))*.5+.5;
    vec3 lit = mix(${lin("#a8749c")}*.55, ${lin("#ff7f5c")}*1.05, smoothstep(.35,1.,az)); lit = mix(lit, ${lin("#6d6cab")}*.42, smoothstep(.10,.5,el));
    c = mix(c, lit, k*.58);
  }
  if (uMoon.w > 0.) {
    float b = dot(d,uMoon.xyz), s2 = 1.-b*b, r2 = uMoon.w*uMoon.w;
    float px = fwidth(sqrt(max(s2,0.)))+1e-7, edge = smoothstep(px, -px, sqrt(max(s2,0.))-uMoon.w);
    if (b > 0. && edge > 0.) {
      vec3 n = normalize((d*(b - sqrt(max(r2-s2,0.))) - uMoon.xyz)/uMoon.w);
      vec3 U = normalize(cross(vec3(.2,1.,.1), uMoon.xyz)), W = cross(uMoon.xyz,U); vec2 q = vec2(dot(n,U),dot(n,W))*1.0;
      float sea = smoothstep(.46,.62,fbm(q*2.1+7.)), h = 0.; vec2 g = vec2(0.);
      for (int L=0; L<5; L++) { float f = 3.5*pow(2.05,float(L)); vec2 z = q*f+float(L)*17.; vec2 ip = floor(z);
        for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) { vec2 cc = ip+vec2(i,j); float hh = h21(cc+float(L)*3.1); if (hh<.45) continue; vec2 v = z-(cc+vec2(h21(cc+5.2),h21(cc+9.7))*.8+.1); float rr=.12+.3*h21(cc+2.2), l=length(v)/rr;
          float dp = l<1. ? l*1.5 : -2.2*exp(-(l-1.)*4.5)*step(l,2.2); g += normalize(v+1e-5)*dp*(.42/(1.+float(L)*.28)); } }
      vec3 bn = normalize(n + (U*g.x+W*g.y)*.5*smoothstep(0.,.35,uMoon.w*3.+.1)); float lit = max(0.,dot(bn,normalize(W*.45 - U*.9 - uMoon.xyz*.55)));
      vec3 al = mix(vec3(.30,.295,.29), vec3(.13,.135,.15), sea)*(.8+.4*fbm(q*11.));
      c = mix(c, al*(lit*2.0*vec3(1.,.97,.92)+.010), edge*smoothstep(.55,.95,uDark));
    }
  }
  o = vec4(c,1);
}`;

const GRASS = `
uniform sampler2D uPools; // lamplight on the grass round about, painted once
const float POOL = 56.;
vec3 grassCol(vec2 p, float fine){
  float a = fbm(p*.085), b = fbm(p*.42+9.), c = mix(.5, vn(p*7.), fine), d = mix(.5, vn(p*26.), fine*fine);
  vec3 g = mix(${lin("#31522f")}, ${lin("#5f7a38")}, smoothstep(.3,.7,a*.55+b*.45)); g = mix(g, ${lin("#8a8a4a")}, smoothstep(.55,.8,b)*.35);
  g = mix(g, vec3(dot(g,vec3(.3,.5,.2)))*vec3(.50,.56,.60), uCold*.86); return g*(.62+.5*c+.28*d);
}
vec3 pool(vec3 p, out float shade){
  vec2 u = p.xz/POOL*.5+.5; float in_ = p.y > 0. ? 1.-smoothstep(.84,.98,length(p.xz)/POOL) : 0.; in_ *= 1.-smoothstep(30.,95.,uHigh); // from high up where it was painted would show, as a patch
 
  vec4 t = texture(uPools,u); shade = mix(.72, exp(-t.a), in_);
  // beyond the painted part: the same light, on average, in the same sort of puddles
  vec3 q = normalize(p); vec2 w = abs(q.y)>.5 ? q.xz : abs(q.x)>.5 ? q.yz : q.xy; float n = vn(w*R*.42+11.), m = vn(w*R*.9);
  float wide = smoothstep(45.,170.,length(p-uCam)); vec3 far = vec3(1.,.47,.17)*mix(.10+.75*n*n*n+.35*m*m*m*m, .27, wide);
  return mix(far, t.rgb, in_)*mix(vec3(1.), vec3(.03,.045,.06), uCold);
}`;
export const GROUND_V =
  HEAD +
  AIR +
  `
uniform mat4 uVP; in vec2 aP; out vec3 vP; out vec3 vRel;
void main(){ float th = aP.x, a = aP.y; vec3 n = vec3(sin(th)*cos(a), cos(th), sin(th)*sin(a)); vP = n*R; vRel = vP - uCam; vec4 p = uVP*vec4(vRel,1.); p.z = logz(p.w); gl_Position = p; }`;
export const GROUND_F =
  HEAD +
  AIR +
  GRASS +
  `
in vec3 vP; in vec3 vRel; out vec4 o;
void main(){
  vec3 n = normalize(vP); float d = length(vRel), fine = 1.-smoothstep(10.,70.,d); float shade;
  vec2 w = abs(n.y)>.6 ? n.xz*R/n.y : abs(n.x)>.6 ? n.yz*R+300. : n.xy*R+700.;
  vec3 a = grassCol(w, fine), L = pool(vP, shade);
  float bump = mix(0., vn(w*9.)-.5, fine); vec3 nn = normalize(n + vec3(bump,0.,vn(w*9.+40.)-.5)*.5*fine);
  float up1 = smoothstep(120.,900.,uHigh); vec3 c = mix(a, vec3(.052,.066,.075), up1*.8)*(domeK(nn,n,mix(1.05,.9,uDark))*mix(shade,1.,up1) + L*2.3*uLit*mix(1.,.25,up1));
  // looking along it toward the light, grass glows at the tips
  float gr = pow(clamp(1.-dot(-vRel/d,n),0.,1.),4.)*(1.-uCold); c += a*skyLut(roundFrom(vRel/d),.05)*gr*.5*shade*(1.-uDark);
  vec4 z = haze(vRel, 0.); o = vec4(c*z.a+z.rgb, 1.);
}`;
export const POOL_V =
  HEAD +
  AIR +
  DATA +
  `
uniform int uFirst; flat out vec3 vC; flat out float vH; out vec2 vD;
void main(){
  Fig f = figure(gl_InstanceID + uFirst); vec3 up = normalize(f.pos), T, F; frameOf(up,f.yaw,T,F); float pose; vec4 L = lampOf(f.k,pose);
  vec3 l = f.pos + (T*(f.mir?-L.x:L.x)+up*L.y+F*L.z)*f.size; float h = max(.05,length(f.pos)-R);
  float hl = max(.12, length(l)-R); bool body = gl_VertexID >= 6; if (body) l = f.pos; else h = hl;
  vec2 q = vec2((gl_VertexID%6==1||gl_VertexID%6==2||gl_VertexID%6==4)?1.:-1., (gl_VertexID%6==2||gl_VertexID%6==4||gl_VertexID%6==5)?1.:-1.);
  float r = body ? .75+h*.9 : min(hl*4.+1.6, 11.); vD = q*r; vH = body ? -h : hl; vC = glow(L.w,f.seed)*(L.w>2.5&&L.w<4.5?.35:1.)*(f.k>=CHILD?.5:1.);
  vec2 g = l.xz/length(l)*R; bool ok = l.y>0. && length(g)<66. && (body ? h<2.6 : hl<13.); gl_Position = ok ? vec4((g+vD)/56.,0,1) : vec4(9,9,9,1);
}`;
export const POOL_F =
  HEAD +
  `
flat in vec3 vC; flat in float vH; in vec2 vD; out vec4 o;
void main(){ float r2 = dot(vD,vD);
  if (vH < 0.) { float h = -vH, r = .75+h*.9, k = max(0.,1.-sqrt(r2)/r); o = vec4(0,0,0, k*k*(3.-2.*k)*.75/(1.+h*1.7)); return; }
  float d2 = r2+vH*vH+.02, R0 = min(vH*4.+1.6, 11.), w = max(0.,1.-r2/(R0*R0)); o = vec4(vC*vH/(d2*sqrt(d2))*w*w*.30, 0); }`;

export const BLADE_V =
  HEAD +
  AIR +
  GRASS +
  `
uniform mat4 uVP; uniform vec4 uSlice; /* the first blade, how many to a slice, from how far to how far out */ uniform float uBend; out vec3 vRel; out vec3 vC;
void main(){
  int blade = gl_InstanceID + int(uSlice.x), per = int(uSlice.y); float id = float(blade) + (uSlice.z < 1. ? 0. : 40000.), in_ = pow(uSlice.z/21., 1.47), out_ = pow(uSlice.w/21., 1.47);
  // even over the slice, and thinner the further out
  float u = mix(in_, out_, (float(blade%per)+h11(id*1.13+.7))/float(per)), a = (float(blade/per)+h11(id*2.71+4.2))/48.*2.*PI, r = 21.*pow(u,.68)+.02; vec2 g = vec2(cos(a),sin(a))*r;
  float tuft = fbm(g*.6+3.), hgt = (.07+.17*h11(id*3.3)*smoothstep(.25,.7,tuft)+.05*tuft)*(1.-smoothstep(15.,21.,r)*.8), bend = h11(id*5.1)*2.*PI, lean = .25+.5*h11(id*7.7);
  float wind = sin(uTime*1.1+g.x*.35+g.y*.22)*.18+sin(uTime*2.3+g.x*1.1)*.07;
  int v = uBend < .5 && gl_VertexID == 2 ? 6 : gl_VertexID; float t = float(v/2)/3.; float side = (v&1)==0?-1.:1.; if (v==6) side=0.; float wd = (.0042+.0035*h11(id*9.1))*(1.-t*.85)*(1.+r*.07);
  vec2 dir = vec2(cos(bend),sin(bend)), perp = vec2(-dir.y,dir.x); vec3 b = vec3(g.x, sqrt(R*R-dot(g,g)), g.y); vec3 up = b/R;
  vec3 p = b + up*hgt*t*(1.-.25*lean*t) + vec3(dir.x,0,dir.y)*hgt*(lean+wind)*t*t + vec3(perp.x,0,perp.y)*side*wd;
  vRel = p-uCam; float sh; vec3 L = pool(b,sh); vec3 al = grassCol(g,1.)*mix(.75,2.1,t)*(.8+.5*h11(id*11.3));
  vec3 n = normalize(up*.9+vec3(dir.x,0.,dir.y)*.5*sign(h11(id*13.)-.5)); float d = length(vRel);
  float back = pow(max(0.,dot(normalize(vRel.xz),normalize(uSun.xz))),3.);
  vC = al*(dome(n,up)*mix(.45,1.1,t)*mix(sh,1.,t*.6) + L*mix(1.1,2.6,t)*uLit + ${lin("#ff8f5a")}*back*t*.34*(1.-uCold));
  vec4 z = haze(vRel,.1); vC = vC*z.a+z.rgb; vec4 q = uVP*vec4(vRel,1.); q.z = logz(q.w); gl_Position = q;
}`;
export const BLADE_F =
  HEAD + `in vec3 vRel; in vec3 vC; out vec4 o; void main(){ o = vec4(vC,1); }`;

/* ── too small for a body to be worth drawing whole, still somebody: a head, a back, a lap ── */
export const DOT_V =
  HEAD +
  AIR +
  DATA +
  `
uniform float uFrom; flat out vec3 vC; flat out vec4 vA; flat out vec3 vW; flat out float vK;
void main(){
  int id = gl_VertexID; Fig f = figure(id); vec3 up = normalize(f.pos), T, F, rel = f.pos-uCam; vec3 mid = rel+up*.55; vec4 p = uVP*vec4(mid,1.); float d = length(mid), px = uPx*1.25/d;
  float j = .85+.3*float((uint(id)*2654435769u)>>24)/255.;
  float pose; vec4 L = lampOf(f.k,pose); bool lying = pose>1.5, stand = pose>.5&&!lying;
  if (p.w<.1 || px>uFrom*j*1.15 || px<1.1 || f.k>=CHILD || abs(p.x)>p.w*1.1 || abs(p.y)>p.w*1.1 || dot(up,-rel) < -80.) { gl_Position = vec4(9,9,9,1); gl_PointSize=1.; return; }
  vec4 q = uVP*vec4(mid+up*.5,1.); vec2 s = (q.xy/q.w-p.xy/p.w); float asp = length(vec3(uVP[0][1],uVP[1][1],uVP[2][1]))/length(vec3(uVP[0][0],uVP[1][0],uVP[2][0])); s.x *= asp; float l = length(s); s = l>1e-6 ? s/l : vec2(0,1);
  float steep = abs(dot(up,normalize(rel))); // seen from above, a person is mostly shoulders and a lap
  frameOf(up,f.yaw,T,F); float lit = (L.w>2.5&&L.w<4.5)?.5:1.; vec2 hd = held(f.pos,f.seed); vec3 gl = glow(L.w,f.seed)*onNow(id)*(1.+.7*hd.x+.9*hd.y);
  vec3 sky = dome(normalize(up*(.35+steep)-normalize(rel)*.7),up)*.82, w = gl*lit*.62;
  vC = mix(f.top,f.leg,.3)*(sky+w); vW = vec3(.30,.16,.10)*(sky*1.2+w*1.4);
  if (lying) { vC = f.wrap*(sky+w*.7); }
  vec4 z = haze(rel, length(f.pos)-R); vC = vC*z.a+z.rgb; vW = vW*z.a+z.rgb; vA = vec4(s, steep, lying?2.:stand?1.:0.);
  p.z = logz(p.w); gl_Position = p; gl_PointSize = max(2.,px*(stand?1.5:1.15)); vK = smoothstep(1.1,2.4,px)*clamp((uFrom*j*1.15-px)/(uFrom*j*.15),0.,1.);
}`;
export const DOT_F =
  HEAD +
  `
flat in vec3 vC; flat in vec4 vA; flat in vec3 vW; flat in float vK; out vec4 o;
float el(vec2 p, vec2 c, vec2 r){ return length((p-c)/r); }
void main(){ vec2 g = (gl_PointCoord*2.-1.)*vec2(1,-1); vec2 p = vec2(g.x*vA.x*0.+dot(g,vec2(vA.y,-vA.x)), dot(g,vA.xy)); float st = vA.z, k = vA.w;
  float body = k>1.5 ? el(p,vec2(0,-.1),vec2(.95,mix(.26,.42,st))) : k>.5 ? el(p,vec2(0,-.18),vec2(.24,mix(.72,.28,st))) : min(el(p,vec2(0,-.02),vec2(.34,mix(.48,.32,st))), el(p,vec2(.12,-.45),vec2(.5,.26)));
  float head = k>1.5 ? el(p,vec2(-.72,.05),vec2(.2)) : el(p,vec2(0,mix(k>.5?.70:.62,.1,st)),vec2(.19,.22));
  float fw = fwidth(body)+.001, fh = fwidth(head)+.001; float a = max(smoothstep(1.+fw,1.-fw,body), smoothstep(1.+fh,1.-fh,head)); if (a*vK<.06) discard; o = vec4(mix(vC,vW,smoothstep(1.+fh,1.-fh,head)), a*vK); }`;

/* ── the light itself. It is there from the first frame, in somebody's hands, and it is what is left ── */
export const LIGHT_V =
  HEAD +
  AIR +
  DATA +
  `
uniform float uGain, uMin, uMaxPt, uStar; /* how many device pixels there are to one of an ordinary screen's */
uniform float uSharp; /* and how many of the ones being worked out: every size here is in those, so a light is as big on the screen whatever that is */
uniform int uFrom, uEvery; uniform float uBlend; uniform vec2 uKeep; flat out vec3 vC; flat out float vR;
void main(){
  /* from far away a run of them is drawn as every second, fourth or eighth one, each that much brighter. Whoever is about to be left out goes gently */
  int id = uFrom+gl_VertexID*uEvery; Fig f = figure(id); vec3 up = normalize(f.pos), T, F; frameOf(up,f.yaw,T,F); float pose; vec4 L = lampOf(f.k,pose); vec2 hd = held(f.pos,f.seed);
  vec3 rel = f.pos-uCam+(T*(f.mir?-L.x:L.x)+up*(L.y+(f.k>=CHILD?.03:0.)+.7*hd.x)+F*L.z)*f.size; vec4 p = uVP*vec4(rel,1.); float d = length(rel);
  // the ball is in the way of whoever is round the back of it
  vec3 dir = rel/d; float b = dot(-uCam,dir), c = dot(uCam,uCam)-(R-1.)*(R-1.), disc = b*b-c; bool hid = b>0. && disc>0. && b-sqrt(disc) < d-3.;
  hid = hid || (uHigh > 40000. && d < 4100.); // the last of them is drawn on their own, up close, and so is their light
  float high = length(f.pos)-R, alone = smoothstep(.04,.06,high/max(uHigh,1.)), part = float(uEvery)*((gl_VertexID&1)==0 ? 1.+uBlend : 1.-uBlend)*mix(1.,alone*uKeep.y+(1.-alone)*uKeep.x,step(.5,uKeep.x+uKeep.y));
  if (p.w<.05 || hid || part<=0. || abs(p.x)>p.w*1.3 || abs(p.y)>p.w*1.3) { gl_Position = vec4(9,9,9,1); gl_PointSize=1.; return; }
  float cool = L.w>2.5&&L.w<4.5 ? 1. : 0., world = mix(.30, L.w>3.5?.42:.2, cool)*(1.+.45*hd.x+.5*hd.y+.8*f.met); // how far its glow reaches, metres
  float want = world*2.*uPx/d, size = clamp(want, uMin, uMaxPt), gain = min(1., (want*want)/(size*size));
  float I = mix(.62,.44,cool)*(f.k>=CHILD?.6:1.)*alive(L.w,f.seed,uTime)*onNow(id), I0 = I;
  float far = smoothstep(150.,900.,uHigh), v = h11(float(id)*.377+.11); I *= mix(1., mix(.22+3.6*v*v*v*v*v, .82, smoothstep(1.,6.,float(uEvery)*(1.+uBlend))), far) * mix(1., 1.15-.75*smoothstep(-.1,.8,dot(up,uSun)), far);
  I = mix(I, I0*2.2, hd.x*.85) + I0*hd.y*3.2 + I0*f.met*1.6;
  I *= mix(1., min(1., .075*d/world), hd.x); // somebody right beside you lifts theirs without it being all you see
  vec4 z = haze(rel, length(f.pos)-R);
  // whoever is over you never gets too far away to be seen: they are what this sky has instead of stars, some brighter than others and none of them still
  float over = smoothstep(.75,1.15,high/max(uHigh,22.)), mag = h11(float(id)*.713+.2); mag *= mag*mag*mag;
  float deep = smoothstep(.12,.55,uDark), star = over*(mix(.24,.95,deep)+2.5*mag)*(1.+.32*sin(uTime*(1.3+2.7*f.seed)+float(id&63))*sin(uTime*.8+f.seed*50.)); float few = over*smoothstep(.3,.45,uDark); star *= 1.+.7*few; size = max(size, over*2.3*uStar*(mix(1.15,1.5,deep)+2.1*mag)*(1.+.35*few));
  vC = mix(glow(L.w,f.seed), vec3(1.,.86,.68), over*(1.-cool)*.25*mag)*I*max(z.a*mix(gain*uGain, 1., smoothstep(3.,14.,want)), star*mix(z.a,1.,.65)); vR = smoothstep(4.,16.,size/mix(uSharp,uStar,over));
  // under a pixel and a half there is nothing to be smaller with, so it is dimmer instead
  float drawn = max(size,1.5); vC *= part*(size/drawn)*(size/drawn); size = drawn;
  p.z = logz(max(p.w-.12,.02)); p.z = (2.*log2(max(1e-4,p.w*.985+1.))/32.-1.)*p.w; gl_Position = p; gl_PointSize = size;
}`;
export const LIGHT_F =
  HEAD +
  `
flat in vec3 vC; flat in float vR; out vec4 o;
void main(){ vec2 g = gl_PointCoord*2.-1.; float r = length(g); float a = max(0.,1.-r); float soft = a*a*(.55+.45*a) *.8 + pow(a,7.)*1.6; float tiny = exp(-r*r*3.2)*2.6*smoothstep(1.,.6,r); o = vec4(vC*mix(tiny,soft,vR),0); }`;

/* ── one lamp on its own: the guess, the names, and you ── */
export const FLARE_V =
  HEAD +
  AIR +
  `uniform mat4 uVP; uniform vec3 uAt; uniform float uSize; uniform vec2 uAsp; out vec2 vD; void main(){ vec2 q = vec2((gl_VertexID==1||gl_VertexID==2||gl_VertexID==4)?1.:-1., (gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)?1.:-1.); vD=q; vec4 p = uVP*vec4(uAt,1.); p.xy += q*uSize*uAsp*p.w; p.z = (2.*log2(max(1e-4,p.w*.98+1.))/32.-1.)*p.w; gl_Position=p; }`;
export const FLARE_F =
  HEAD +
  `in vec2 vD; out vec4 o; uniform vec3 uCol; void main(){ float r = length(vD), a = max(0.,1.-r); o = vec4(uCol*(a*a*a*(.35+.35*a)+pow(a,8.)*1.6+exp(-r*r*160.)*3.),0); }`;
/* a sky lantern: paper, fire at the bottom */
/** light on its way through the evening: a cone of it, seen from the side. It thins out as it gets wider, and there is a little dust in it */
export const BEAM_V =
  HEAD +
  AIR +
  `uniform mat4 uVP; uniform vec3 uAt, uTo; uniform vec4 uCone; /* how wide at first, by how many radians, metres, how bright */ out vec3 vQ;
void main(){ float s = float(gl_VertexID/2)/12.; s *= s; float e = (gl_VertexID&1)==0?-1.:1.; vec3 c = uAt+uTo*s*uCone.z, w = cross(uTo,normalize(c)); float l = length(w), r = uCone.x+tan(uCone.y*.5)*s*uCone.z; w = l < 1e-3 ? vec3(0.) : w/l; vQ = vec3(e, s*uCone.z, r/uCone.x*max(l,.12)); vec4 p = uVP*vec4(c+w*e*r,1.); p.z = logz(p.w); gl_Position = p; }`;
export const BEAM_F =
  HEAD +
  AIR +
  `in vec3 vQ; out vec4 o; uniform vec4 uCone; uniform vec3 uCol;
void main(){ float x = 1.-vQ.x*vQ.x, a = pow(max(0.,x),1.6)/vQ.z, f = 1.-smoothstep(.25,1.,vQ.y/uCone.z); vec2 q = vec2(vQ.x*3.*(1.+vQ.y), vQ.y*3.4-uTime*.21); vec2 i = floor(q), u = fract(q); u = u*u*(3.-2.*u); float d = mix(mix(h21(i),h21(i+vec2(1,0)),u.x),mix(h21(i+vec2(0,1)),h21(i+1.),u.x),u.y); o = vec4(uCol*uCone.w*a*f*(.8+.4*d),0.); }`;
export const PAPER_V =
  HEAD +
  AIR +
  `uniform mat4 uVP; uniform vec3 uAt; uniform float uSize; in vec2 aP; out vec3 vN; out vec3 vRel; out float vT;
void main(){ float t = aP.x, a = aP.y; float r = mix(.23,.36,smoothstep(0.,.75,t))*(t>.8?sqrt(max(0.,1.-pow((t-.8)/.2,2.)))*.96+.04*(1.-t)/.2:1.); r *= 1.+.018*cos(a*12.);
  float sw = .05*sin(uTime*.9); vec3 p = vec3(cos(a)*r + sw*(t-.5), t*.95-.45, sin(a)*r)*uSize; vN = normalize(vec3(cos(a),t>.8?(t-.8)*6.:-.15,sin(a))); vRel = uAt+p; vT = t; vec4 q = uVP*vec4(vRel,1.); q.z = logz(q.w); gl_Position = q; }`;
export const PAPER_F =
  HEAD +
  AIR +
  `in vec3 vN; in vec3 vRel; in float vT; out vec4 o; void main(){ vec3 V=-normalize(vRel); float f = abs(dot(normalize(vN),V)); vec3 c = mix(${lin("#ff4a30")}*4.2, ${lin("#df2f1b")}*1.25, smoothstep(0.,.95,vT)); c *= .55+.65*f; c += vec3(1.,.72,.4)*3.*exp(-vT*7.); c *= .93+.07*sin(uTime*8.)*sin(uTime*5.3); vec4 z = haze(vRel, uHigh); o = vec4(c*z.a+z.rgb,1.); }`;

/* ── the picture. When it is drawn smaller than its sheet, `At` says which corner is in use, and half a pixel of it ── */
const SEE = `vec4 see(sampler2D t, vec4 at, vec2 uv){ return texture(t, clamp(uv*at.xy, at.zw, at.xy-at.zw)); }
`;
export const DOWN_F =
  HEAD +
  SEE +
  `in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec4 uTAt; uniform float uFirst;
void main(){ vec3 s = vec3(0); float w = 0.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 k = vec2(i,j); vec3 c = see(uT,uTAt,vUv+k*uTAt.zw*2./uTAt.xy).rgb; float g = (2.-abs(k.x))*(2.-abs(k.y)); if (uFirst>.5) { c = min(c,vec3(24.)); g /= 1.+max(c.r,max(c.g,c.b))*.25; } s += c*g; w += g; } o = vec4(s/w,1); }`;
export const UP_F =
  HEAD +
  SEE +
  `in vec2 vUv; out vec4 o; uniform sampler2D uT, uS; uniform vec4 uTAt, uSAt; uniform float uMix;
void main(){ vec3 s = vec3(0); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ float g = (2.-abs(float(i)))*(2.-abs(float(j)))/16.; s += see(uT,uTAt,vUv+vec2(i,j)*uTAt.zw*2./uTAt.xy).rgb*g; } o = vec4(mix(see(uS,uSAt,vUv).rgb, s, uMix),1); }`;
/** the page's own paper, so nobody can see where one ends and the other starts */
const PAPER = "vec3(.95686,.94118,.90588)"; // #f4f0e7
export const FINAL_F =
  HEAD +
  SEE +
  `in vec2 vUv; out vec4 o; uniform sampler2D uT, uBloom; uniform vec4 uTAt, uBloomAt; uniform float uExp, uTime, uBloomK, uDusk, uWasK, uCold; uniform sampler2D uWas; uniform vec2 uRes; uniform vec4 uMine; // your own light: where, how big, and how it was before it got light
float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 tone(vec3 c){ // a shoulder that keeps its hue: bright amber goes to pale amber, never to yellow
  float p = max(c.r,max(c.g,c.b)); if (p<=1e-5) return c; float q = p<.62 ? p : .62+.38*(1.-exp(-(p-.62)/.62*1.05)); vec3 k = c/p; float w = smoothstep(1.2,9.,p)*.62; return mix(k,vec3(1.,.97,.9),w)*q; }
void main(){ vec3 c = see(uT,uTAt,vUv).rgb; vec3 b = see(uBloom,uBloomAt,vUv).rgb; c = mix(c,b,uBloomK); vec2 v = (vUv-.5)*vec2(min(1.35,uRes.x/uRes.y),1.05); c *= 1.-.42*smoothstep(.18,.95,dot(v,v)*1.55);
  float off = uMine.z > 0. ? length((vUv-uMine.xy)*vec2(uRes.x/uRes.y*1.14,1.))/uMine.z : 9.; vec2 q = (vUv-uMine.xy)*vec2(uRes.x/uRes.y,1.)/max(1e-4,uMine.z); float wide = mix(.49,.74,smoothstep(-1.,.4,q.y)), mine = uMine.z > 0. ? 1.-smoothstep(.94,1.05, q.y>.4 ? length(vec2(q.x/wide,(q.y-.4)/.62)) : max(abs(q.x)/wide,-q.y*1.05)) : 0.; // narrow at the bottom, as paper lanterns are, or there's a bit of the evening left around it
  c = tone(c*uExp*mix(1.,uMine.w,mine)); c = mix(vec3(dot(c,vec3(.2126,.7152,.0722))), c, mix(1.09, mix(.62, 1.15, smoothstep(.50,.78,(c.r-max(c.g,c.b))/max(c.r,1e-4))), uCold)); c = max(c,0.); c = mix(c*12.92, 1.055*pow(c,vec3(1./2.4))-.055, step(.0031308,c));
  float grain = (h(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.018*(1.-.6*c.g) + (h(gl_FragCoord.xy*1.7+9.)-.5)/255.;
  if (uDusk < 1.) { // the paper turns into the evening: first they are ink on it, then the colour comes up from the horizon
    float L = dot(c,vec3(.2126,.7152,.0722)), ink = smoothstep(.02,.42,uDusk), far = length((vUv-vec2(.5,.46))*vec2(.7,1.3)), k = smoothstep(far-.05, far+.45, (uDusk-.28)*2.1-.02);
    k = max(k, mine*smoothstep(.55,.82,c.r)*smoothstep(.03,.24,uDusk)); // red is you, and it's the last to go
    c = mix(${PAPER}*mix(vec3(1.), mix(vec3(.45,.38,.38), vec3(1.), smoothstep(.07,.5,L)), ink), c, k); c *= mix(vec3(1.), vec3(1.,.66,.55), exp(-max(0.,off-.9)*1.5)*(1.-k)*smoothstep(.03,.3,uDusk)); grain *= smoothstep(0.,.3,uDusk); }
  if (uWasK > 0.) c = mix(c, texture(uWas,vUv).rgb, uWasK);
  o = vec4(c+grain,1); }`;
