/**
 * body.ts: a person, in this evening. Where the light comes from is shaders.ts; what it lands on is here: woven
 * cloth, skin, hair and a face. And your own legs, which are denim and canvas and hang from the knee.
 */
import { HEAD, AIR, DATA, lin } from "./shaders";
import { ACCENTS, PAINTS } from "./wear";
import people from "./people.json";

/** how a corner is placed. `moves`: somebody who can look up and lift their light */
const FIGURE_V = (moves: boolean) =>
  HEAD +
  AIR +
  DATA +
  `
layout(location=0) in vec3 aPos; layout(location=1) in uvec2 aZ; layout(location=2) in vec2 aN; layout(location=3) in float aAo; layout(location=4) in vec4 aW; layout(location=5) in uint aId; layout(location=6) in vec2 aUv;
${moves ? "layout(location=7) in vec4 aM1; layout(location=8) in vec4 aM2; layout(location=9) in vec4 aM3; layout(location=10) in vec4 aT1; layout(location=11) in vec4 aT2; layout(location=12) in vec4 aT3; uniform vec2 uHello;" : ""}
uniform vec3 uHead, uChest, uArmR, uArmL, uAxR, uAxL; uniform vec4 uSwing; uniform float uSway, uLids, uHairs; uniform vec4 uWeaveT, uWeaveB, uWeaveO; uniform vec3 uTops, uAcc[${ACCENTS.length}];
uniform vec4 uSolo; /* xyz: where someone who isn't in the crowd is, from the eye; w: 1 */ uniform vec4 uSoloWear; uniform float uSoloYaw; uniform vec3 uSoloUp, uNeck; uniform vec4 uNod; /* the head of whoever was touched: what it turns on, round what and how far */
out vec4 vRel; out vec4 vN; out vec4 vP; out vec3 vUv; flat out vec4 vNb, vNd, vEm, vTop, vLeg, vWrap, vAcc, vSkin, vHair; flat out vec3 vUp;
vec3 spin(vec3 v, vec3 a, float t){ float c=cos(t), s=sin(t); return v*c+cross(a,v)*s+a*dot(a,v)*(1.-c); }
vec3 skinOf(float t){
  vec3 s[10] = vec3[10](${["#f3d2bb", "#ecc2a4", "#dfab88", "#cf956f", "#b97d58", "#a06845", "#865236", "#6b402b", "#533122", "#40251b"].map(lin).join(",")});
  int i = int(clamp(t,0.,8.99)); return mix(s[i],s[i+1],clamp(t-float(i),0.,1.)); }
/* 0 black, 1 brown, 2 greying, 3 white, 4 whatever goes with them */
vec3 hairOf(float kind, float h, float tone){
  if (kind < .5) return mix(${lin("#100c0c")}, ${lin("#251813")}, h); if (kind < 1.5) return mix(${lin("#1d1411")}, ${lin("#5e3d22")}, h*h); if (kind < 2.5) return mix(${lin("#56524f")}, ${lin("#a8a39c")}, h); if (kind < 3.5) return mix(${lin("#bdb8b1")}, ${lin("#e4e0da")}, h);
  float k = smoothstep(.35,1.,h)*smoothstep(6.,2.2,tone); return mix(${lin("#17100e")}, mix(${lin("#4a2f1d")}, ${lin("#a47a45")}, smoothstep(.55,1.,k)), min(1.,k*1.6)); }
float pick(vec4 w, float s, float n){ int i = int(h11(s*113.+n)*3.999); return w[i]; }
void main(){
  int id = int(aId); Fig f = figure(id); vec3 up, T, F, rel; bool solo = uSolo.w > .5, me = solo && uSoloWear.w > .5;
  if (solo) { f.yaw = uSoloYaw+uMet.y*f.met; f.mir = false; f.size = 1.; up = uSoloUp; rel = uSolo.xyz; f.k = uint(uSoloWear.x); f.tone = uSoloWear.y; f.nb = 0u; f.seed = uSoloWear.z; }
  else { up = normalize(f.pos); rel = f.pos - uCam; }
  frameOf(up, f.yaw, T, F);
  float t = uTime + f.seed*37.; vec3 p = aPos*${people.scale.toFixed(3)}, n = vec3(aN.x,1.-abs(aN.x)-abs(aN.y),aN.y); if (n.y<0.) n.xz = (1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.); n = normalize(n); float hw = aW.y, ahead = n.z, sky = aAo, own = aW.x;${
    moves
      ? `
  { // reading; then they have seen you; then the light goes up, round and not straight
    vec3 w = vec3(uHello.x, 4.*uHello.y*(1.-uHello.y), uHello.y*(2.*uHello.y-1.)); vec4 m = aM1*w.x+aM2*w.y+aM3*w.z, r = aT1*w.x+aT2*w.y+aT3*w.z; p += m.xyz*${people.scale.toFixed(3)}; own = max(0.,own+m.w); n = normalize(n+r.xyz*2.016); sky = clamp(sky+r.w,0.,1.); }`
      : ""
  }
  // their hands, at whatever they are doing
  float beat = t*6.2831853/uSwing.w, ar = uSwing.y*(sin(beat)+.35*sin(beat*2.+.6))*aW.z, bl = beat+(uSwing.z>.1?2.4:0.), al = uSwing.z*(sin(bl)+.35*sin(bl*2.+.6))*aW.w;
  if (me) { float kick = uTime*2.05, ease = .55+.45*sin(uTime*.31); ar = uSwing.y*(ease*sin(kick)+.25*sin(uTime*.47))*aW.z; al = uSwing.z*(ease*sin(kick-1.15)+.25*sin(uTime*.41+1.))*aW.w; } // your own feet swing from the knee, the left a moment after the right, and now and then nearly stop
  if (uSwing.w < 0.) { ar = beat*aW.z; al = beat*aW.w; } // what never stops: a wheel
  if (aW.z > 0.) { p = uArmR + spin(p-uArmR,uAxR,ar); n = spin(n,uAxR,ar); } if (aW.w > 0.) { p = uArmL + spin(p-uArmL,uAxL,al); n = spin(n,uAxL,al); }
  if (hw > 0.) { float hx = uSwing.x*(sin(t*.71)*.6+sin(t*.29+2.)*.5)*hw, hy = uSwing.x*1.3*sin(t*.37+f.seed*9.)*hw; p = uHead + spin(spin(p-uHead,vec3(1,0,0),hx),vec3(0,1,0),hy); n = spin(spin(n,vec3(1,0,0),hx),vec3(0,1,0),hy); }
  if (f.met > 0. && hw > 0.) { p = uNeck + spin(p-uNeck,uNod.xyz,uNod.w*f.met*hw); n = spin(n,uNod.xyz,uNod.w*f.met*hw); }
  // a breath, felt in the chest and carried a little by what's above it
  float br = sin(t*1.35+.35*sin(t*1.35)); vec3 cq = p-uChest; p += (n*.0042+vec3(0.,.0028,0.))*br*exp(-dot(cq,cq)/.05); p.y += .0022*br*hw;
  // nobody is holding them up, and it shows a very little
  float sw = .012*sin(t*.53)+uSway*.008*(sin(t*.93)+.5*sin(t*1.61)); p = spin(p-vec3(0,.6,0),vec3(0,0,1),sw)+vec3(0,.6,0); p.y += .012*sin(t*.81+2.);
  vP = vec4(me ? aPos*${people.scale.toFixed(3)} : p, f.seed);
  if (f.mir) { p.x = -p.x; n.x = -n.x; }
  p *= f.size; rel += T*p.x+up*p.y+F*p.z; vN.xyz = T*n.x+up*n.y+F*n.z; vN.w = sky; vUv = vec3(aUv*81.9175*(aZ.x==11u?.125:1.), float(aZ.y)*.01);
  float pose; vec4 lk = lampOf(f.k,pose); vec3 gl = glow(lk.w,f.seed)*alive(lk.w,f.seed,uTime)*(solo?1.:onNow(id)); if (!solo) { vec2 hd = held(f.pos,f.seed); gl *= 1.+.7*hd.x+.9*hd.y; } gl *= 1.+1.3*f.met;
  float sd = f.seed+float(id&255)*.37; vTop = vec4(f.top, pick(uWeaveT,sd,1.)); vLeg = vec4(f.leg, pick(uWeaveB,sd,2.)); vWrap = vec4(f.wrap, pick(uWeaveO,sd,3.)); vAcc = vec4(uAcc[f.acc], float(aZ.x)+(ahead < -.1 ? 32. : 0.)+(f.mir ? 64. : 0.)); vSkin = vec4(skinOf(f.tone), f.tone); vHair = vec4(hairOf(uHairs,f.hair,f.tone), uLids > .95 ? uLids : mix(uLids,min(uLids,.22),f.met)); vEm = vec4(gl, lk.w);
  vUp = up;
  float w4 = float((f.nb>>24)&15u)/15., dirn = float((f.nb>>28)&15u)/15., it = float((f.nb>>16)&255u)/255.; it = it*it*6.; if (solo) it = 0.;
  vec2 q = vec2(float(f.nb&255u), float((f.nb>>8)&255u))/127.5-1.; vec3 nd = vec3(q.x,1.-abs(q.x)-abs(q.y),q.y); if (nd.y<0.) nd.xz = (1.-abs(nd.zx))*sign(nd.xz);
  vNb = vec4(mix(vec3(.5,.7,1.),vec3(1.,.5,.19),w4)*it*uLit*(1.-.96*uCold), aZ.x==1u?uTops.x:aZ.x==2u?uTops.y:uTops.z); vNd = vec4(normalize(nd), dirn); vRel = vec4(rel, own*own*40.);
  vec4 o = uVP*vec4(rel,1.); o.z = logz(o.w); gl_Position = o;
}`;
export const BODY_V = FIGURE_V(false),
  HELLO_V = FIGURE_V(true);

/** your own two legs. Thread, two rows of it: round the opening of the shoes, down the seams, along the turned-up bottoms. And denim is paler where it rubs */
const YOU = `
  bool me = uSoloWear.w > .5; if (me) {
    a = z==7 ? ${lin("#df2f1b")} : z==4 ? ${lin("#f4eee2")} : z==8 ? ${lin("#dbe6f2")} : z==9 ? ${lin("#c9c5bb")} : z==1 ? ${lin("#93a7c2")} : ${lin("#33425c")}; skin = 0.; ao = clamp(vN.w,0.,1.); own = max(vRel.w,0.);
    vec3 q = L; float s = vUv.z, w = fwidth(s)*.8+.012, run = (q.z-q.y*.8)*(z==2?210.:270.), dash = mix(smoothstep(.10,.22,abs(fract(run)-.5)), .72, smoothstep(.25,.8,fwidth(run)));
    vec2 rows = z==7 ? vec2(.40,.84) : z==2 ? vec2(.93,.57) : vec2(1.62,1.62), l = 1.-smoothstep(vec2(.05),vec2(.05+w), abs(rows-s)); float k = max(l.x,l.y)*dash*min(1.,.11/w);
    if (z==2) { a *= mix(.72,1.30,smoothstep(.45,1.,ao)) * (.86+.28*vn3(q*vec3(38.,21.,38.))); a *= 1.+.16*(vn3(q*620.)-.5)*(1.-smoothstep(.3,1.2,fwidth(q.z)*620.)); a = mix(a, ${lin("#b98444")}, k*.8); }
    else if (z==1) { a *= .92+.16*vn3(q*90.); a = mix(a, ${lin("#b98444")}, k*.8); }
    else if (z==8) a *= .80+.32*smoothstep(.4,.95,ao);
    else if (z==7) { a *= .95+.10*vn3(q*vec3(300.))*(1.-smoothstep(.3,1.2,fwidth(q.z)*300.)); a = mix(a, ${lin("#ffe3d6")}, k*.8); }
  }`;

const FIGURE_F = (alone: boolean) =>
  HEAD +
  AIR +
  `
in vec4 vRel; in vec4 vN; in vec4 vP; in vec3 vUv; flat in vec4 vNb, vNd, vEm, vTop, vLeg, vWrap, vAcc, vSkin, vHair; flat in vec3 vUp; out vec4 o; uniform vec4 uSolo, uSoloWear; uniform float uFade;
float h31(vec3 p){ p = fract(p*.1031); p += dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0,1); return mix(mix(mix(h31(i),h31(i+e.yxx),f.x),mix(h31(i+e.xyx),h31(i+e.yyx),f.x),f.y),mix(mix(h31(i+e.xxy),h31(i+e.yxy),f.x),mix(h31(i+e.xyy),h31(i+e.yyy),f.x),f.y),f.z); }
float line(float x, float w){ float f = fwidth(x)+1e-5; return clamp((w-abs(x))/f+.5,0.,1.)*clamp(w*2./f,0.,1.); }
float stripe(float x, float duty){ float f = fwidth(x)+1e-5, a = abs(fract(x)-.5)*2.; return mix(clamp((duty-a)/(2.*f)+.5,0.,1.),duty,smoothstep(.35,.9,f)); }
/* cloth: u goes round from the middle of the front, v comes up from the hem, both in metres */
vec3 weave(vec3 base, vec3 acc, float pat, vec2 q, float top, float s, bool back){
  vec3 c = base; float p = floor(pat+.5), kind = mod(p,12.), z = .8+.5*h11(s*71.+3.); vec3 pale = mix(base,vec3(.84,.75,.57),.62), deep = base*.42;
  if (kind==1.) c = mix(base,acc,.75*stripe(q.x/(.034*z),.28));
  else if (kind==2.) c = mix(base,acc,.8*stripe(q.y/(.075*z),.42));
  else if (kind==3.) { vec2 g = q/(.082*z); c = mix(base,deep,.36*(stripe(g.x,.44)+stripe(g.y,.44))); c = mix(c,acc,.7*max(line(fract(g.x)-.5,.035),line(fract(g.y)-.5,.035))); }
  else if (kind==4.||kind==5.) { vec2 g = q/(.052*z); g.x += .5*mod(floor(g.y),2.); vec2 f = fract(g)-.5; float r = length(f), d = r-.2*(.72+.28*cos(atan(f.y,f.x)*5.)), w = fwidth(q.y/(.052*z))+1e-4, k = mix(clamp(.5-d/w,0.,1.),.13,smoothstep(.3,.8,w)); c = mix(base,kind==4.?pale:acc,.8*k); c = mix(c,base,.8*clamp(.5-(r-.06)/w,0.,1.)); }
  else if (kind==6.) { float r = stripe(q.y/.15,.36), zz = q.y/.05+abs(fract(q.x/.06)-.5)*2.; c = mix(base,acc,.85*stripe(zz,.4)*r); c = mix(c,pale,.85*line(fract(q.y/.15)-.5,.05)); }
  else if (kind==7.) { float zz = q.y/(.07*z)+abs(fract(q.x/(.09*z))-.5)*1.8; c = mix(base,mix(acc,pale,step(.5,fract(zz*.5))),.66*stripe(zz,.38)); }
  else if (kind==8.) { vec2 g = q/.017; float w = fwidth(g.x)+1e-4; c = mix(base,pale,.75*mix(clamp(.5-(length(fract(g)-.5)-.2)/w,0.,1.),.12,smoothstep(.3,.8,w))); }
  if (p>=12.) { float b = mod(floor(p/12.),4.), hem = q.y;
    if (b==1.) c = mix(c,acc,.9*(line(hem-.028,.02)+line(hem-.062,.004)));
    else if (b==2.) { c = mix(c,acc,.94*clamp((.085-hem)/(fwidth(hem)+1e-4),0.,1.)); c = mix(c,deep,.55*clamp((.085-hem)/.002,0.,1.)*line(hem-.045,.012*abs(fract(q.x/.03)-.5)*2.)); c = mix(c,pale,.6*line(hem-.09,.003)); }
    else if (b==3.&&top<5.&&!back) { float d = top-hem, x = abs(q.x); c = mix(c,acc,.9*line(x-.012,.004)*step(d,.26)); c = mix(c,acc,.9*line(d-.022+x*.12,.007)*step(x,.09)); c = mix(c,deep,.5*line(q.x,.0016)); } }
  return c;
}
/* what a thing is made of. Card is ribbed, wood has a grain, and nothing is quite clean */
vec3 paint(int m, vec3 q){
  const vec3 c[${Object.keys(PAINTS).length}] = vec3[${Object.keys(PAINTS).length}](${Object.values(
    PAINTS,
  )
    .map((h) => lin("#" + h))
    .join(",")}); vec3 a = c[clamp(m-1,0,${Object.keys(PAINTS).length - 1})];
  float g = m==1 ? .93+.10*stripe(q.x*150.,.5)*(1.-smoothstep(.2,.6,fwidth(q.x*150.))) : m==5 ? .86+.26*vn3(q*vec3(130.,5.,40.)) : m==6 ? .72+.55*vn3(q*vec3(70.,5.,40.)) : 1.; return a*g*(.93+.14*vn3(q*21.)); }
float ell(vec2 p, vec2 r){ float k = length(p/r); return (k-1.)*min(r.x,r.y); }
/* a face with nobody in particular in it */
vec3 face(vec3 c, vec3 hairc, vec2 u, float lids, float s){
  if (u.y<.08||u.y>.93) return c; vec2 p = vec2((u.x-.5)*2.2,(u.y-.5)*2.6), q = vec2(abs(p.x),p.y); float w = fwidth(p.y)+.004; vec3 red = c*vec3(1.16,.70,.62), dark = c*vec3(.42,.30,.28);
  vec2 e1 = (q-vec2(.44,-.33))/vec2(.23,.17), e2 = (p-vec2(0.,-.32))/vec2(.13,.11), e3 = (q-vec2(.33,.04))/vec2(.20,.10); c = mix(c,red,.34*exp(-dot(e1,e1))); c = mix(c,red,.28*exp(-dot(e2,e2))); c = mix(c,dark,.22*exp(-dot(e3,e3))); // cheeks, the end of the nose, the hollow of the eye
  float bx = (q.x-.13)/.42, by = .235+.055*sin(clamp(bx,0.,1.)*2.4)-.03*bx, bt = .032*smoothstep(-.08,.12,bx)*smoothstep(1.06,.45,bx); c = mix(c,mix(hairc,dark,.25+.5*smoothstep(.08,.5,hairc.r)),(.82-.42*smoothstep(.08,.5,hairc.r))*smoothstep(w,-w,abs(q.y-by)-bt)*step(.001,bt)); // brow: thick inside, gone by the temple
  // the eye: a lid that comes most of the way down, the lash line it ends in, and now and then a blink
  float t = uTime+s*41., b = fract(t/(3.1+s*2.6)); lids = mix(lids,1.,smoothstep(0.,.02,b)*smoothstep(.055,.035,b));
  vec2 e = q-vec2(.325,-.018); float ex = e.x/.165, arc = 1.-ex*ex, hi = .070*arc, lo = -.040*arc, cut = mix(hi,lo,lids), in1 = smoothstep(w,-w,e.y-cut)*smoothstep(w,-w,lo-e.y)*step(abs(ex),1.);
  vec3 eye = mix(mix(c*1.35,vec3(.71,.64,.54),mix(.20,.50,smoothstep(.06,.5,c.g))),mix(vec3(.004,.002,.0015),vec3(.022,.010,.005),h11(s*50.+8.)),smoothstep(w,-w,length(e-vec2(0.,-.002))-.052)); c = mix(c,eye,in1);
  c = mix(c,dark*.5,.92*smoothstep(w,-w,abs(e.y-cut)-.013*(.55+.45*ex))*smoothstep(1.12,.96,abs(ex))); c = mix(c,dark,.30*smoothstep(w,-w,abs(e.y-hi-.030)-.006)*smoothstep(1.,.7,abs(ex)));
  // mouth: a line, and a little more colour in the lips
  vec2 m = p-vec2(0.,-.655); float mw = .235, mx = m.x/mw, ml = .012*mx*mx-.004*cos(mx*6.), lip = max(smoothstep(w,-w,ell(m-vec2(0.,.026),vec2(mw*.92,.050))),smoothstep(w,-w,ell(m+vec2(0.,.034),vec2(mw*.80,.062)))); c = mix(c,c*vec3(.98,.60,.56),.62*lip); c = mix(c,dark*.8,.8*smoothstep(w,-w,abs(m.y-ml)-.009*(1.-.6*mx*mx))*smoothstep(1.03,.9,abs(mx)));
  return mix(c,dark,.55*smoothstep(w,-w,ell(q-vec2(.075,-.415),vec2(.036,.016))));
}
void main(){
  ${alone ? "if (uFade < 1. && uDark < .85 && h21(gl_FragCoord.xy) > uFade) discard; // against the grass they go speck by speck, and against the dark they only get darker" : ""}
  vec3 rel = vRel.xyz, up = vUp; float hf = ${alone ? "1e6" : "max(0.,length(rel+uCam)-R)"}, dist = length(rel), s = vP.w; vec3 N = normalize(vN.xyz), V = -rel/dist; float ao = clamp(vN.w,0.,1.), own = max(vRel.w,0.); int z = int(vAcc.w+.5); bool back = (z&32) != 0, turned = z > 63; z &= 31;
  bool inside = gl_FrontFacing == turned; if (dot(N,V) < 0.) N = dot(N,V) < -.3 ? -N : normalize(N-V*dot(N,V)*1.02);
  if (z==6||z==10) { // what shines: a shade is lit from behind, a flame or a screen is the light
    float f = max(0.,dot(N,V)); vec3 al = vec3(.83,.66,.42), c = z==10 ? vEm.rgb*mix(3.5,9.,f*f) : vEm.rgb*(1.1+1.9*f*f);
    if (z==10 && (vEm.w<2.5||vEm.w>4.5)) c = mix(c,vec3(1.,.86,.6)*7.*min(1.,vEm.r),.55); c += al*dome(N,up)*(z==10?.1:1.1);
    vec4 h = haze(rel,hf); o = vec4(c*h.a+h.rgb,1.); return; }
  float near = 1.-smoothstep(5.,12.,dist), skin = 0.; bool cloth = z==1||z==2||z==8, hair = z==3; vec3 a, L = vP.xyz;
  if (z==0||z==11) { skin = 1.; a = vSkin.rgb*(.95+.10*vn3(L*46.)); if (z==11) a = face(a,vHair.rgb,vUv.xy,vHair.w,s); else a = mix(a,a*vec3(1.12,.76,.68),.16*smoothstep(.75,.3,ao)); }
  else if (hair) { // hair thins out into skin at its edges; it doesn't stop like a hat
    float fw = smoothstep(1.4,.4,fwidth(vUv.x*110.)), st = mix(.5,vn3(vec3(vUv.x*110.,vUv.y*7.,s*9.)),fw), th = vUv.y>3.05 ? vUv.y-2.5 : vUv.y>1.9 ? smoothstep(2.94,2.998,vUv.y+(st-.5)*.05) : 0.; a = vHair.rgb*(vUv.y>3.05?1.:.72+.55*st); a = mix(a,vSkin.rgb*.86,th); skin = th; }
  else if (cloth) { vec4 b = z==1?vTop:z==2?vLeg:vWrap; a = weave(b.rgb,vAcc.rgb,b.w,vUv.xy,vNb.w,s+float(z),back); a *= .88+.24*(vn3(L*vec3(34.,21.,34.)+s)*.6+vn3(L*90.)*.4*near+.2*(1.-near)); if (inside) { a *= .7; ao = max(ao*.8,.40); own *= .5; } }
  else if (z==7) a = mix(${lin("#33271f")},vAcc.rgb,.10); else if (z==5) a = ${lin("#7a4a28")}*(.8+.5*vn3(L*vec3(18.,90.,18.))); else if (z==4) a = ${lin("#d9d0bd")}; else if (z==9) a = ${lin("#5a5854")}; else a = mix(vAcc.rgb,vWrap.rgb,h11(s*50.+5.));
  int made = z==12 ? int(vUv.z*25.+.5) : 0; if (made > 0) a = paint(made,L);
${alone ? YOU : ""}
  // the surface was made by hand
  if (near > 0.) { vec3 q = L; q.xz += (vn3(q*3.1)-.5)*.22; float hh = cloth ? (1.-abs(vn3(q*vec3(11.,4.2,11.))*2.-1.))*.0050+vn3(q*vec3(25.,12.,25.)+7.)*.0022 : vn3(L*70.)*.0004; hh *= near${alone ? "*(me ? z==2 ? .8 : .2 : 1.)" : ""}; vec3 dx = dFdx(rel), dy = dFdy(rel), r1 = cross(dy,N), r2 = cross(N,dx); float dt = dot(dx,r1); N = normalize(max(abs(dt),1e-12)*N-sign(dt)*(dFdx(hh)*r1+dFdy(hh)*r2)); }
  /* and from here it is air's evening: the whole sky */
  vec3 sky = dome(N,up)*ao*mix(.75,1.,ao);
  // the lamp they are sitting by. A screen is cold, but there's blood under skin
  bool cool = vEm.w>2.5&&vEm.w<4.5; vec3 warm = vEm.rgb*(cool?.62:1.)*own*.30;
  if (cool) warm = mix(warm,dot(warm,vec3(.34,.5,.16))*vec3(1.12,.99,.92),.45*skin);
  // light goes further into skin than into cloth, and most of it comes out red. And a face has to be found in the dark: the darker the skin, the more a small light is given to do
  float deep = 1.-smoothstep(.04,.30,vSkin.g); warm *= mix(vec3(1.),mix(vec3(1.25,.85,.7),vec3(1.),smoothstep(0.,2.2,own))*(1.+.9*deep),skin); warm *= 1.+.75*uDark;
${
  alone
    ? `  if (me) warm = (z==2 ? vec3(1.,.74,.54)*.40 : z==1 ? vec3(1.,.80,.62)*.55 : z==8 ? vec3(.92,.94,1.)*.80 : vec3(1.,.90,.78)*.85)*own*uLit; // the one light that is yours is just over your head
`
    : ""
}${
    alone
      ? `  bool thing = uSoloWear.w < -.5; vec3 key = normalize(V+up*.9+cross(up,V)*.8); if (thing) warm += vec3(1.,.90,.78)*.62*pow(max(0.,dot(N,key)*.72+.28),1.5)*mix(.4,1.,ao)*uDark; // nobody is there to look at a thing by its own light, so there is a little more of it
`
      : ""
  }  // and everybody else's
  float nl = dot(N,vNd.xyz); vec3 nb = vNb.rgb*(mix(.5,max(0.,(nl+.35)/1.35),vNd.w*.8+.2))*mix(.45,1.,ao)*.95;
  // the sky behind them catches their edges
  float fr = pow(clamp(1.-dot(N,V),0.,1.),3.2); vec3 rim = hazeAt(normalize(reflect(-V,N)*vec3(1.,.4,1.)))*fr*ao*mix(hair?.30:.42,.38,skin)*(1.-uDark);
  vec3 E = sky+warm+nb; E *= mix(.62,1.,smoothstep(.35,1.,ao)); E /= 1.+mix(.62,.62-.48*deep,skin)*max(E.r,max(E.g,E.b)); // close to a lamp, cloth keeps its colour and its folds, and dark skin takes all the light there is
  vec3 c = a*E*1.2+rim*mix(vec3(1.),a*2.2,.5);
  if (made==9||made==11||made==7) { vec3 b = reflect(-V,N); float k = made==7 ? .10+.5*pow(clamp(1.-dot(N,V),0.,1.),4.) : .55; c = mix(c, (hazeAt(normalize(b+vec3(1e-3)))*.9+dome(b,up)*.5)*ao*(made==7?vec3(1.):a*1.25)+warm*a*.6, k); }
${alone ? "  if (made==9||made==11) c += a*pow(max(0.,dot(reflect(-V,N),key)),14.)*.9*uDark;\n" : ""}  if (!cloth) { vec3 Hh = normalize(V+normalize(uCold > .5 ? KEY : uSun+up*.5)); c += mix(${lin("#ffa67a")}, vec3(.6,.72,.85), uCold)*pow(max(0.,dot(N,Hh)),mix(42.,18.,skin))*mix(z==3?.07:.16,.10,skin)*ao*(1.-uDark); }
  c += a*vec3(.9,.25,.12)*fr*ao*.10*(1.-uDark)*skin*(1.-uCold);
  // out where there is no air there is the sun, and it is not warm
  float sn = max(0.,dot(N,normalize(uSun+up*.42)))*smoothstep(0.,.35,dot(N,V)); /* not on the last pixel of an edge, where it would only glitter */ c += a*sn*vec3(1.,.96,.92)*1.5*smoothstep(.80,1.,uDark)*smoothstep(.2,.8,ao);
  vec4 h = haze(rel,hf); o = vec4(c*h.a+h.rgb,1.);${alone ? " if (uFade < 1. && uDark >= .85) o.rgb *= uFade;" : ""}
}`;
/** the crowd; and people on their own, who can fade. A shader that might throw a pixel away has to be run for every one, even behind somebody, so the crowd's doesn't */
export const BODY_F = FIGURE_F(false),
  SOLO_F = FIGURE_F(true);
