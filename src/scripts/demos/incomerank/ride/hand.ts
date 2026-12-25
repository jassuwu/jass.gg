/**
 * hand.ts: your own hand, that comes up from the bottom of the picture with a light on a stick, and goes down again.
 * It is made in bake/me.ts and packed by bake/hand.ts. It hangs on the eye and not on the planet, so everything in
 * here is in metres to the right, up, and away from you. Its skin is only as light or dark as the evening makes it:
 * whoever is looking, it is theirs.
 */
import { AIR, HEAD, lin } from "./shaders";

/** the end of the stick, from the middle of the fist */
export const TIP = [-0.098, 0.168, 0.074];
/** how far under that the light hangs, and how big it is (its height, near enough) */
export const HANG = 0.076,
  BIG = 0.128;
/** the fist's own three ways: along the stick, to the right of it, and away from you */
const unit = (a: number[]) => {
    const l = Math.hypot(...a);
    return a.map((q) => q / l);
  },
  cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
const D = unit(TIP),
  B = unit([-D[0] * D[2], -D[1] * D[2], 1 - D[2] * D[2]]),
  R = cross(D, B);
/** so far to the right of the stick, along it, and in front of it */
export const inFist = (c: number, a: number, b: number) =>
  [0, 1, 2].map((i) => R[i] * c + D[i] * a + B[i] * b);
export const FIST = [R, D, B],
  WRIST = inFist(0.03, -0.074, -0.026),
  ELBOW = [0.13, -0.4, -0.13],
  DOWN = unit(ELBOW.map((q, i) => q - WRIST[i])),
  SIDE = unit(cross(DOWN, [0, 0, -1]));
/** the middle of the light, if `down` is down */
export const hangsAt = (down: number[]) =>
  TIP.map((q, i) => q + down[i] * HANG);
/** the stick leans over to the left, so that the light hangs beside it and not in front of it. More so on a phone, where it is held in the middle of the picture */
export const leans = (tx: number) => 0.2 + 0.2 * Math.max(0, 1 - tx / 0.6);
/** and a little behind it, so that it is the stick you see all of */
export const BEHIND = 0.05;
/** what a corner of it is made of: where, what of, how much sky it sees, which way it faces (folded into two), and how much of its light it gets */
export const CORNER = 12,
  SPAN = 0.55;

/** where the fist is, from the eye: `up` 0 is out of the picture and 1 is held up; `aside` 1 leaves the middle to whoever is in front of you, off to the right, and under them where the picture is narrow */
export function heldAt(
  tx: number,
  ty: number,
  up: number,
  time: number,
  aside = 0,
): number[] {
  const thin = Math.max(0, 1 - tx / 0.6),
    far = 0.5 + (0.13 + 0.14 * aside) * thin,
    k = 1 - up,
    to = (a: number, b: number) => a + (b - a) * aside;
  // down is under the picture, however tall the lens makes that
  const held = -ty * far * (0.57 + aside * (0.03 + 0.3 * thin)),
    gone = -ty * (far + 0.15) - 0.27;
  return [
    Math.min(to(0.225, 0.31), tx * far * to(0.62 + 0.24 * thin, 0.86)) +
      0.05 * k +
      0.0025 * Math.sin(time * 0.83),
    held + (gone - held) * k + 0.003 * Math.sin(time * 1.21 + 1),
    far - 0.03 * k,
  ];
}

export const HAND_V =
  HEAD +
  AIR +
  `uniform mat4 uVP; uniform vec3 uAt, uX, uY, uZ; uniform float uTilt; in vec3 aPos; in uvec2 aZ; in vec2 aN; in float aLamp;
out vec3 vL, vRel, vN; out float vLamp, vAo; flat out uint vZ;
void main(){
  vec3 p = aPos*${SPAN.toFixed(2)}, n = vec3(aN.x,1.-abs(aN.x)-abs(aN.y),aN.y); if (n.y<0.) n.xz = (1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.); n = normalize(n);
  vL = p; vZ = aZ.x; vAo = float(aZ.y)/255.; vLamp = aLamp*aLamp*40.;
  float c = cos(uTilt), s = sin(uTilt); vec3 e = vec3(.13,-.4,-.13); p -= e; p.yz = vec2(p.y*c-p.z*s, p.y*s+p.z*c); p += e; n.yz = vec2(n.y*c-n.z*s, n.y*s+n.z*c);
  vRel = uAt+uX*p.x+uY*p.y+uZ*p.z; vN = uX*n.x+uY*n.y+uZ*n.z; vec4 q = uVP*vec4(vRel,1.); q.z = logz(q.w); gl_Position = q;
}`;
export const HAND_F =
  HEAD +
  AIR +
  `in vec3 vL, vRel, vN; in float vLamp, vAo; flat in uint vZ; out vec4 o; uniform vec3 uWrist, uDown, uSide; uniform float uGlow;
float h31(vec3 p){ p = fract(p*.1031); p += dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0,1); return mix(mix(mix(h31(i),h31(i+e.yxx),f.x),mix(h31(i+e.xyx),h31(i+e.yyx),f.x),f.y),mix(mix(h31(i+e.xxy),h31(i+e.yxy),f.x),mix(h31(i+e.xyy),h31(i+e.yyy),f.x),f.y),f.z); }
void main(){
  vec3 N = normalize(vN), V = -normalize(vRel), up = normalize(uCam); if (dot(N,V) < 0.) N = normalize(N-V*dot(N,V)*1.02); float ao = clamp(vAo,0.,1.), lamp = vLamp*uGlow; int z = int(vZ);
  vec3 a = vec3(.20,.17,.155), red = ${lin("#ff5a34")}, lit; float hh = 0.;
  if (z==1||z==8) { // knitted: rows of little vs, and at the edge ribs, two of them up and two of them down
    vec3 q = vL-uWrist, w = cross(uDown,uSide); float s = dot(q,uDown), g = atan(dot(q,uSide),dot(q,w))/6.2831853, row = s*(z==8?300.:255.), col = g*(z==8?52.:58.), x = abs(fract(col)-.5)*2.;
    float v = abs(fract(row+x*.85)-.5)*2., aa = clamp(1.6-fwidth(row+x*.85)*1.7,0.,1.)*clamp(1.6-fwidth(col)*2.2,0.,1.), st = smoothstep(.05,.8,v)*smoothstep(1.,.72,x);
    a = ${lin("#e4d8c0")}*(.86+.2*vn3(vL*vec3(70.,60.,70.))); a *= mix(.80,mix(.52,1.08,st),aa); a *= .94+.12*(vn3(vL*900.)-.5)*aa; hh = st*.0011*aa; if (!gl_FrontFacing && ao < .3) a *= .6; }
  else if (z==5) a = ${lin("#8a5a34")}*(.75+.5*vn3(vL*vec3(500.,60.,500.)));
  if (hh > 0.) { vec3 dx = dFdx(vRel), dy = dFdy(vRel), r1 = cross(dy,N), r2 = cross(N,dx); float dt = dot(dx,r1); N = normalize(max(abs(dt),1e-12)*N-sign(dt)*(dFdx(hh)*r1+dFdy(hh)*r2)); lamp *= .7+.55*max(0.,dot(N,normalize(vN)))-.2; }
  lit = dome(N,up)*ao*(.4+.6*ao)*1.05;
  vec3 c = a*lit; float f = pow(1.-max(0.,dot(N,V)),3.);
  // everybody else's lamps are on it too, or the red one and the blue of the sky make a rubber glove of it
  if (z==0||z==4) { c = mix(vec3(dot(c,vec3(.3,.55,.15))),c,.45)*vec3(1.25,.98,.80) + vec3(.40,.215,.125)*vec3(1.,.60,.33)*.20*uLit*ao*(.55+.45*dot(N,up)); red = mix(red, ${lin("#ff9a5e")}, .5); vec3 sk = z==4 ? vec3(.62,.44,.38) : vec3(.50,.30,.24)*(.92+.16*vn3(vL*220.)); c += sk*red*(lamp*.085+.10*uGlow*exp(-lamp*.5)*ao*ao*vec3(1.,.25,.1)) + red*f*lamp*.02; if (z==4) c += red*.05*lamp*pow(max(0.,dot(N,V)),24.); }
  else c += a*red*lamp*(z==5?.09:.075);
  o = vec4(c,1.);
}`;
