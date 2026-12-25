/** Final pass: light on paper through ink. */
import { CATCH, HASH, HEAD } from "./common.ts";

export const COMPOSITE_FS =
  HEAD +
  HASH +
  CATCH +
  `
in vec2 vUv; out vec4 o;
uniform sampler2D uPaper, uNoise, uFixed, uWet, uCel, uPage;
uniform vec3 uWx, uWy;     // uv -> world
uniform vec4 uSheet;       // x, y, w, h
uniform vec2 uRes;         // pixels
uniform float uPx;         // world units per pixel
uniform vec3 uPaperRgb;
uniform vec2 uTone;        // dark, warm
uniform vec4 uImpact;      // kind 0 none 1 invert 2 red 3 flash, age 0..1, lines, frame
uniform vec2 uFocus;       // px
uniform vec4 uSoak;        // reach, words left, words risen, on
uniform vec2 uFrom;        // world
uniform vec4 uWindow;      // world
uniform float uWetOn, uInv;  // uInv: undo the 8-bit absorbance scale

float edgeDist(vec2 w){
  vec2 q = abs(w - uSheet.xy - uSheet.zw * .5) - uSheet.zw * .5;
  return -(min(max(q.x, q.y), 0.) + length(max(q, 0.)));
}

/** Torn rim: slow wander, then small bites, then single fibres. */
float torn(vec2 w, float ed){
  if (ed > 60.) return ed;
  float a = textureLod(uNoise, w / 2100. + .13, 0.).g - .5, b = textureLod(uNoise, w / 640. + .41, 0.).g - .5, c = textureLod(uNoise, w / 173., 0.).b - .5;
  float f = texture(uPaper, (w - uSheet.xy) / uSheet.zw).b - .35;
  return ed - 7. + a * 22. + b * 13. + c * 3.6 + f * 4.;
}

vec3 desk(vec2 w){
  float f = texture(uNoise, w / 230.).b, g = texture(uNoise, w / 900.).g;
  float h = texture(uNoise, w.yx * vec2(1. / 160., 1. / 620.)).r;
  return vec3(.118, .108, .102) * (.72 + .34 * f + .3 * g + .16 * h);
}

/** Bare paper at sheet position w. */
vec3 paper(vec2 w, vec4 p, float fine){
  vec2 e = vec2(1.1) / uSheet.zw;
  float rel = p.g - texture(uPaper, (w - uSheet.xy) / uSheet.zw + e).g;
  vec3 c = uPaperRgb;
  c *= 1. + (p.r - .5) * .20 + rel * .065 + fine * .026;
  c *= mix(vec3(1.), vec3(1.012, .992, .955), (p.a - .5) * 1.6);
  c *= mix(vec3(1.), vec3(.50, .52, .57), uTone.x);
  c *= mix(vec3(1.), vec3(1.03, .955, .84), uTone.y);
  return c;
}

float focus(vec2 px, float fr, float strength){
  vec2 p = px - uFocus;
  float r = length(p) / uRes.y, a = atan(p.y, p.x) / 6.2831853 + .5;
  float far = 0.;
  for (int j = 0; j < 3; j++) {
    float fj = float(j), N = j == 0 ? 46. : j == 1 ? 97. : 171.;
    float x = a * N + h1(fr * 13. + fj) * N;
    float id = mod(floor(x), N), f = fract(x) - .5;
    float r1 = h1(id * 3. + fr * 101. + fj * 1009.), r2 = h1(id * 3. + 1. + fr * 101. + fj * 1009.), r3 = h1(id * 3. + 2. + fr * 57. + fj * 77.);
    if (r1 > .62) continue;
    float r0 = mix(.62, .27, strength * (.3 + .7 * r2 * r2)) + fj * .02;
    float wid = (.10 + .38 * r3) * smoothstep(r0, r0 + .55, r);
    float aa = N / (6.2831853 * r * uRes.y);
    float l = smoothstep(aa, -aa, abs(f - (r2 - .5) * .1) - wid) * step(r0, r);
    float br = texture(uNoise, vec2(r * .55 + r2, id * .137 + f * .16)).r;
    l *= smoothstep(-.008, .008, br - .30 + (r - r0) * 1.4);
    far = max(far, l);
  }
  return far * smoothstep(0., .15, strength);
}

/** How far behind the wet edge this spot is. Paper drinks along its fibres, so the edge wanders and has hairs. */
float behind(vec2 w, vec4 p){
  vec2 d = w - uFrom;
  float r = length(d), a = textureLod(uNoise, w / 1500. + .27, 0.).g - .5, b = textureLod(uNoise, w / 430. + .61, 0.).g - .5, c = textureLod(uNoise, w / 120., 0.).b - .5;
  return uSoak.x - r + min(1., r / 260.) * (a * 250. + b * 120.) + c * 30. + (p.b - .35) * 50.;
}

void main(){
  vec2 world = vec2(dot(uWx, vec3(vUv, 1.)), dot(uWy, vec3(vUv, 1.)));
  vec2 w = world, cuv = vUv;
  vec2 suv = (w - uSheet.xy) / uSheet.zw;
  vec4 p = texture(uPaper, suv);
  vec4 f = texture(uFixed, suv), cel = texture(uCel, cuv);
  // the wet layer is coarse; reading it through the fibres hides that
  vec4 wet = vec4(0.), grain = texture(uNoise, w / 61.);
  if (uWetOn > .5) wet = textureLod(uWet, suv + (grain.ba - .5) * vec2(5., 7.) / uSheet.zw, 0.);

  f.rgb *= uInv; wet.rgb *= uInv; cel.rgb *= uInv;

  // deckle: the sheet was torn, not cut
  float ed = edgeDist(w);
  float tear = torn(w, ed);
  float on = smoothstep(-uPx, uPx, tear);

  vec3 sheetA = f.rgb;
  if (uWetOn > .5) sheetA += wet.rgb * 1.12 * cling(dot(wet.rgb, vec3(.3333)), p);
  // pigment settles into the tooth
  sheetA *= 1. + (p.g - .5) * .5 * exp(-dot(sheetA, vec3(.45)));
  // black is as black as soot gets: a stain under solid ink must not show through
  sheetA = min(sheetA, 2.6 + (sheetA - 2.6) * .3) * exp(-1.15 * max(dot(cel.rgb, vec3(.3333)) - .25, 0.));
  // the page this sheet is lying on: its words are wet where the edge has just passed, and then they sink
  float dry = 1e6;
  if (uSoak.x < 1e5) dry = behind(w, p);
  if (dry < 0.) { o = vec4(0.); return; }
  if (uSoak.w > .5) {
    vec2 q = (w - uWindow.xy) / uWindow.zw;
    if (q.x > 0. && q.y > 0. && q.x < 1. && q.y < 1.) {
      float old = smoothstep(60., 900., dry) * (1. - uSoak.z);
      float word = textureLod(uPage, q + (grain.ba - .5) * vec2(3.) * old / uWindow.zw, old * 1.6).a;
      sheetA += vec3(2.35, 2.42, 2.5) * word * mix(1., uSoak.y, old) * (.75 + .5 * p.r);
    }
  }
  vec3 A = sheetA * (1. - cel.a) + cel.rgb;
  vec3 col = paper(w, p, grain.b - .5);
  vec3 bare = col;

  if (uImpact.x < .5) {
    col *= exp(-A);
    // carbon ink is not a hole: it keeps a little sheen of its own
    col += vec3(.020, .018, .017) * (1. - exp(-dot(A, vec3(.5))));
  } else {
    float dc = dot(cel.rgb, vec3(.3333)), ds = dot(sheetA, vec3(.3333)) * (1. - cel.a);
    float fl = uImpact.z > 0. ? focus(vUv * uRes, uImpact.w, uImpact.z) : 0.;
    if (uImpact.x < 1.5) {
      float ink = 1. - exp(-2.2 * (dc + ds * .55));
      ink = max(smoothstep(.16, .66, ink), fl);
      vec3 black = vec3(.030, .026, .027) * (.7 + .9 * p.r) + max(p.b - .8, 0.) * .05;
      col = mix(black, vec3(.985, .972, .94) * (.94 + .12 * p.r), ink);
    } else if (uImpact.x < 2.5) {
      float ink = 1. - exp(-2.4 * (dc + ds * .5));
      ink = max(smoothstep(.12, .7, ink), fl);
      vec3 red = vec3(.80, .155, .075) * (.86 + .28 * p.r);
      col = mix(red, vec3(.055, .03, .03), ink);
    } else {
      float k = 1. - uImpact.y;
      float ink = 1. - exp(-A.g * mix(1., .55, k));
      vec3 hot = mix(bare, vec3(1.0, .992, .97), k);
      col = mix(hot, col * exp(-A), smoothstep(.45 * k, .45 * k + .5, ink));
      col = mix(col, vec3(.09, .075, .07), fl * k);
    }
  }

  // thin fibres at the torn rim, sheet shading towards its border
  col *= 1. - .10 * smoothstep(150., 0., ed) - .10 * smoothstep(16., 0., tear);

  if (on < 1.) {
    vec3 under = desk(world) * (1. - .7 * smoothstep(-34., 8., edgeDist(w + vec2(-4., -9.))));
    col = mix(under, col, on);
  }


  vec2 q = vUv - .5; q.x *= .9;
  float vig = smoothstep(.36, .82, length(q));
  col *= 1. - vig * (uImpact.x > .5 && uImpact.x < 1.5 ? .0 : .20) * smoothstep(0., 700., dry);
  // break up banding
  col += (h2(gl_FragCoord.xy) - .5) / 255.;
  // the tide mark, and the damp just behind it
  col *= 1. - .34 * exp(-dry * dry / 90.) - .13 * smoothstep(240., 0., dry);
  float rim = smoothstep(0., 12., dry);
  o = vec4(col * rim, rim);
}`;
