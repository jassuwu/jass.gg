/** Shared GLSL. Ink is stored as absorbance (optical density per channel): layers add, paper
 *  multiplies by exp(-A). That is what makes pigments mix like pigments. */

export const HEAD = `precision highp float;
precision highp int;
precision highp sampler2D;
`;

export const HASH = `
uint uh(uint n){ n = (n ^ 61u) ^ (n >> 16); n *= 9u; n ^= n >> 4; n *= 0x27d4eb2du; n ^= n >> 15; return n; }
float h1(float x){ return float(uh(uint(int(floor(x))))) / 4294967295.; }
float h2(vec2 p){ ivec2 i = ivec2(floor(p)); return float(uh(uint(i.x) + uh(uint(i.y)))) / 4294967295.; }
`;

/** Fullscreen triangle, no buffers. */
export const FULL_VS =
  HEAD +
  `
out vec2 vUv;
void main(){
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vUv = p * .5 + .5;
  gl_Position = vec4(p, 0., 1.);
}`;

/** Quads given as x0,y0,x1,y1 in sheet uv (plus one flag), instanced. */
export const RECT_VS =
  HEAD +
  `
layout(location=0) in vec4 aRect;
layout(location=1) in float aFlag;
out vec2 vUv;
flat out float vFlag;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = mix(aRect.xy, aRect.zw, c);
  vFlag = aFlag;
  gl_Position = vec4(vUv * 2. - 1., 0., 1.);
}`;

/** Tileable noise atlas: R bristle streaks (along u), G soft fbm, B fine grain, A ridged fbm. */
export const NOISE_FS =
  HEAD +
  HASH +
  `
in vec2 vUv; out vec4 o;
float hp(vec2 i, vec2 per, float sd){ i = mod(i, per); return h2(i + vec2(sd * 131., sd * 57.)); }
float vn(vec2 uv, vec2 per, float sd){
  vec2 x = uv * per, i = floor(x), f = fract(x);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hp(i, per, sd), hp(i + vec2(1,0), per, sd), f.x),
             mix(hp(i + vec2(0,1), per, sd), hp(i + vec2(1,1), per, sd), f.x), f.y);
}
float fbm(vec2 uv, vec2 per, float sd){
  float s = 0., a = .5;
  for (int i = 0; i < 6; i++) { s += a * vn(uv, per, sd + float(i)); per *= 2.; a *= .5; }
  return s / .984;
}
void main(){
  float b = .42 * vn(vUv, vec2(3, 40), 1.) + .33 * vn(vUv, vec2(6, 90), 2.) + .25 * vn(vUv, vec2(10, 200), 3.);
  b = clamp((b - .5) * 1.75 + .5, 0., 1.);
  float g = clamp((fbm(vUv, vec2(4), 11.) - .5) * 1.7 + .5, 0., 1.);
  float f = .5 * vn(vUv, vec2(90), 21.) + .5 * vn(vUv, vec2(210), 22.);
  f = clamp((f - .5) * 1.5 + .5, 0., 1.);
  float r = 0., a = .5; vec2 per = vec2(5);
  for (int i = 0; i < 5; i++) { r += a * (1. - abs(2. * vn(vUv, per, 31. + float(i)) - 1.)); per *= 2.; a *= .5; }
  o = vec4(b, g, f, clamp(r, 0., 1.));
}`;

/** Thin ink clings to single fibres and high spots instead of fading like an airbrush. p = paper map. */
export const CATCH = `
float cling(float amount, vec4 p){
  float f = p.b * .55 + p.g * .75;
  return mix(.66, 1.22, smoothstep(.35, .95, f)) * smoothstep(-.03, .14, amount + (f - .62) * .40);
}
`;
