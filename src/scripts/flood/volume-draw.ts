/**
 * THE FLOOD, volume engine, the look.
 *
 * The camera is far away and a little above, so the slab is drawn with a
 * shear: the page plane stays 1:1 with the DOM and the surface of the water
 * shows as a band you look down onto. A march through the density field finds
 * the surface, its slope and how much water the ray crosses; anything too thin
 * for that field arrives as drops in a second, sharper layer. The composite
 * then bends the page through both.
 */
import { COMMON } from "./volume-sim";

export const MESH_X = 320;
export const MESH_Z = 120;

const HEAD = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> u: U;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full(@builtin(vertex_index) i: u32) -> VO {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return VO(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
const ISO = 0.42;
`;

/* ---- the march ---- */

export const MARCH = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var vol: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
struct Out { @location(0) a: vec4f, @location(1) b: vec4f }
@group(0) @binding(3) var<storage, read> occ: array<vec2f>;

fn at(p: vec3f) -> vec4f {
  let s = u.size.z * 0.5;
  return textureSampleLevel(vol, smp, vec3f(p.x, u.size.y - p.y, p.z) / (vec3f(u.vdim.xyz) * s), 0.0);
}
@fragment fn march(v: VO) -> Out {
  let s = v.uv * u.size.xy;
  let D = u.size.w;
  var n = select(i32(u.vdim.z), i32(u.vdim.z) / 2, u.drain.w > 1.5);
  let dz = D / f32(n);
  let e = u.size.z * 0.5;
  let at_ = min(vec2u(vec2f(s.x, max(u.size.y - s.y, 0.0)) / e), u.vdim.xy - 1u);
  let o_ = occ[at_.x + u.vdim.x * at_.y];
  let dry = o_.y < 0.3;
  let full = o_.x > 0.86;
  if (dry || full) { n = -1; }
  var prev = 0.0;
  var top = 0.0;
  var hit = -1.0;
  var front = 0.0;
  var thick = 0.0;
  var flow = vec3f(0);
  for (var i = 0; i <= n; i++) {
    let z = D - dz * f32(i);
    let k = at(vec3f(s.x, s.y - (z - u.cam.y) * u.cam.x, z));
    let r = k.x;
    top = max(top, r);
    if (i == 0) { front = r; }
    if (hit < 0.0 && r > ISO) {
      hit = z;
      if (i > 0) { hit = z + dz * (r - ISO) / max(r - prev, 1e-4); }
      flow = k.yzw;
    }
    thick += smoothstep(ISO - 0.12, ISO + 0.2, r) * select(dz, dz * 0.5, i == 0 || i == n);
    prev = r;
  }
  if (full) {
    top = 1.0; front = 1.0; thick = D; hit = D;
    flow = at(vec3f(s.x, s.y - (D - u.cam.y) * u.cam.x, D)).yzw;
  }
  let w = max(fwidth(top) * 0.8, 0.006);
  let cov = smoothstep(ISO - w, ISO + w, top);
  let p = vec3f(s.x, s.y - (hit - u.cam.y) * u.cam.x, hit);
  /* slope of the field, then flat where it is pressed against the glass */
  var g = vec3f(0.0, 0.0, -1.0);
  if (cov > 0.0 && !full) {
    g = vec3f(
      at(p + vec3f(e, 0.0, 0.0)).x - at(p - vec3f(e, 0.0, 0.0)).x,
      at(p + vec3f(0.0, e, 0.0)).x - at(p - vec3f(0.0, e, 0.0)).x,
      at(p + vec3f(0.0, 0.0, e)).x - at(p - vec3f(0.0, 0.0, e)).x);
  }
  var nn = -g / max(length(g), 0.02);
  let glass = smoothstep(ISO, ISO + 0.16, front);
  nn = normalize(mix(nn, vec3f(0.0, 0.0, 1.0), glass) + vec3f(0.0, 0.0, 1e-3));
  var o: Out;
  o.a = vec4f(nn.x, nn.y, thick, cov);
  o.b = vec4f(front, max(hit, 0.0), flow.x, -flow.y);
  return o;
}`;

/* ---- caustics: the skin of ripples, thrown down onto the page ---- */

export const CAUSTIC = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var rip: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
struct CO { @builtin(position) pos: vec4f, @location(0) was: vec2f }
@vertex fn throw_(@builtin(vertex_index) i: u32) -> CO {
  let c = vec2f(f32(i % ${MESH_X + 1}u) / ${MESH_X}.0, f32(i / ${MESH_X + 1}u) / ${MESH_Z}.0);
  let was = (c * 1.12 - 0.06) * u.size.xy;
  let g = textureSampleLevel(rip, smp, was * vec2f(1.0, 0.85) / u.rip.xy, 0.0).xy;
  /* a shallow pool is all near the surface: focus it sooner */
  let path = mix(84.0, 34.0, smoothstep(60.0, 300.0, u.cam.w)) + min(max(was.y, 0.0), 420.0) * 0.29;
  var dev = -g * path * 1.5;
  dev *= min(1.0, 110.0 / max(length(dev), 1e-3));
  let now = (was + dev) / u.size.xy;
  return CO(vec4f(now.x * 2.0 - 1.0, 1.0 - now.y * 2.0, 0.0, 1.0), was);
}
@fragment fn light(v: CO) -> @location(0) vec4f {
  /* same light through a smaller patch is brighter */
  let a = dpdx(v.was); let b = dpdy(v.was);
  let k = abs(a.x * b.y - a.y * b.x) * u.cam.z * u.cam.z;
  return vec4f(min(k, 9.0), 0.0, 0.0, 1.0);
}`;

/** The mesh leaves steps in the light and folds flicker: a small blur melts
 * the one, and easing it in over a few frames the other. However wild the
 * surface, a large part of the page never strobes. */
export const MELT = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var net: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var rip: texture_2d<f32>;
@fragment fn melt(v: VO) -> @location(0) vec4f {
  let d = v.uv.y * u.size.y;
  let k = (1.2 + 0.0016 * d) / u.size.xy;
  var s = 0.28 * textureSampleLevel(net, smp, v.uv, 0.0).r;
  s += 0.18 * (textureSampleLevel(net, smp, v.uv + k * vec2f(1.0, 0.4), 0.0).r + textureSampleLevel(net, smp, v.uv - k * vec2f(1.0, 0.4), 0.0).r
             + textureSampleLevel(net, smp, v.uv + k * vec2f(-0.4, 1.0), 0.0).r + textureSampleLevel(net, smp, v.uv + k * vec2f(0.4, -1.0), 0.0).r);
  /* where the skin is being pounded the light takes longer to follow */
  let at = v.uv * u.size.xy * vec2f(1.0, 0.85) / u.rip.xy;
  var busy = 0.0;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 2.4;
    busy += textureSampleLevel(rip, smp, at + vec2f(cos(a), sin(a)) * (12.0 + 9.0 * f32(i)) / u.rip.xy, 0.0).w * 0.125;
  }
  let slow = mix(1.0, 0.06, smoothstep(0.08, 0.35, busy));
  return vec4f(s, 0.0, 0.0, 1.0 - exp(-u.time.w * slow / 0.05));
}`;

/** Shafts: that light seen on its way down through the water. */
export const SHAFT = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var net: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn shaft(v: VO) -> @location(0) vec4f {
  let p = v.uv * u.size.xy;
  var ray = 0.0;
  for (var i = 0; i < 9; i++) {
    let di = (f32(i) + 0.5) / 9.0 * min(p.y, 460.0);
    ray += textureSampleLevel(net, smp, vec2f(p.x - (p.y - di) * 0.42, 40.0 + di * 0.25) / u.size.xy, 0.0).r;
  }
  return vec4f(ray / 9.0, 0.0, 0.0, 1.0);
}`;

/** The same light out of focus: what the shafts and the halos are made of. */
export const HAZE = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var net: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn haze(v: VO) -> @location(0) vec4f {
  var s = 0.0;
  var ww = 0.0;
  for (var j = -3; j <= 3; j++) { for (var i = -3; i <= 3; i++) {
    let o = vec2f(f32(i), f32(j));
    let w = exp(-dot(o, o) * 0.16);
    s += w * textureSampleLevel(net, smp, v.uv + o * 2.6 / u.size.xy, 0.0).r;
    ww += w;
  } }
  return vec4f(s / ww, 0.0, 0.0, 1.0);
}`;

/* ---- drops and white water ---- */

export const DROPS = /* wgsl */ `
${HEAD}
struct D { a: vec4f, b: vec4f }
struct F { pos: vec3f, life: f32, vel: vec3f, size: f32 }
@group(0) @binding(1) var<storage, read> drops: array<D>;
@group(0) @binding(2) var<storage, read> foam: array<F>;
struct DO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: vec4f }

const Q = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));

/** v is half the length of the streak. */
fn place(c: vec2f, r: f32, v: vec2f, uv: vec2f, k: vec4f) -> DO {
  let sp = length(v);
  let ax = select(vec2f(1.0, 0.0), v / max(sp, 0.1), sp > 0.1);
  let p = c + ax * uv.x * (r + sp) + vec2f(-ax.y, ax.x) * uv.y * r;
  let n = p / u.size.xy;
  return DO(vec4f(n.x * 2.0 - 1.0, 1.0 - n.y * 2.0, 0.0, 1.0), uv, k);
}
@vertex fn drop(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> DO {
  var q = Q;
  let d = drops[n];
  let c = vec2f(d.a.x, d.a.y + (d.a.z - u.cam.y) * u.cam.x);
  return place(c, d.a.w * 1.72, d.b.xy, q[i], vec4f(d.b.z, 0.0, d.a.w, 0.0));
}
@vertex fn froth(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> DO {
  var q = Q;
  let f = foam[n];
  if (f.life <= 0.0) { return DO(vec4f(2.0, 2.0, 0.0, 1.0), vec2f(0), vec4f(0)); }
  let p = vec3f((f.pos.x - 1.0) * u.size.z, u.size.y - (f.pos.y - 1.0) * u.size.z, (f.pos.z - 1.0) * u.size.z);
  let c = vec2f(p.x, p.y + (p.z - u.cam.y) * u.cam.x);
  let near = 0.45 + 0.55 * p.z / u.size.w;
  let r = max(0.8, f.size * 2.5 * (0.6 + 0.4 * min(f.life, 1.0)));
  let v = vec2f(f.vel.x, -f.vel.y) * u.size.z * 0.0055;
  return place(c, r, v * min(1.0, r * 3.0 / max(length(v), 0.1)), q[i], vec4f(0.0, smoothstep(0.0, 0.5, f.life) * near, 0.0, 0.0));
}
@fragment fn dab(v: DO) -> @location(0) vec4f {
  let d = dot(v.uv, v.uv);
  let k = max(1.0 - d, 0.0);
  return vec4f(k * k * v.k.x, k * v.k.y, k * k * v.k.x * v.k.z, 0.0);
}`;

/* ---- the composite ---- */

export const COMPOSITE = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var page: texture_2d<f32>;
@group(0) @binding(3) var ta: texture_2d<f32>;
@group(0) @binding(4) var tb: texture_2d<f32>;
@group(0) @binding(5) var tc: texture_2d<f32>;
@group(0) @binding(6) var td: texture_2d<f32>;
@group(0) @binding(7) var rip: texture_2d<f32>;
@group(0) @binding(8) var<storage, read> surf: array<f32>;
@group(0) @binding(9) var te: texture_2d<f32>;
@group(0) @binding(10) var tf: texture_2d<f32>;

fn pg(p: vec2f) -> vec3f { return textureSampleLevel(page, smp, p / u.size.xy, 0.0).rgb; }
/** The page through something bent: red, green and blue part ways. */
fn bent(p: vec2f, o: vec2f, k: f32) -> vec3f {
  return vec3f(pg(p + o * (1.0 - k)).r, pg(p + o).g, pg(p + o * (1.0 + k)).b);
}
fn line(x: f32) -> f32 {
  let f = clamp(x / (u.size.z * 0.5) - 0.5, 0.0, f32(u.vdim.x) - 1.001);
  let i = u32(f) + u.vdim.x;
  return u.size.y - mix(surf[i], surf[i + 1u], fract(f));
}
fn caus(x: f32, d: f32) -> f32 { return textureSampleLevel(tc, smp, vec2f(x, d) / u.size.xy, 0.0).r; }
fn haze(x: f32, d: f32) -> f32 { return textureSampleLevel(te, smp, vec2f(x, d) / u.size.xy, 0.0).r; }
fn skin(p: vec2f) -> vec2f { return textureSampleLevel(rip, smp, p / u.rip.xy, 0.0).xy; }
/** The room above the tank, as the surface mirrors it: a pale ceiling and two
 * long windows, so every ripple has something bright to catch. */
fn room(r: vec3f, dark: f32) -> vec3f {
  let up = clamp(r.y, 0.0, 1.0);
  let base = mix(mix(vec3f(0.42, 0.80, 0.90), vec3f(0.86, 0.97, 1.0), up),
                 mix(vec3f(0.03, 0.24, 0.33), vec3f(0.16, 0.52, 0.66), up), dark);
  let a = smoothstep(0.10, 0.0, abs(r.x + 0.24 + 0.12 * r.z)) + 0.7 * smoothstep(0.06, 0.0, abs(r.x - 0.32));
  return base + vec3f(0.85, 0.95, 1.0) * a * smoothstep(0.2, 0.6, up) * mix(0.5, 0.75, dark);
}

@fragment fn paint(v: VO) -> @location(0) vec4f {
  let s = v.uv * u.size.xy;
  let dark = u.paper.w;
  let A = textureSampleLevel(ta, smp, v.uv, 0.0);
  let B = textureSampleLevel(tb, smp, v.uv, 0.0);
  let F = textureSampleLevel(td, smp, v.uv, 0.0);
  let px = 1.0 / vec2f(textureDimensions(td));
  let dF = vec2f(
    textureSampleLevel(td, smp, v.uv + vec2f(px.x, 0.0), 0.0).x - textureSampleLevel(td, smp, v.uv - vec2f(px.x, 0.0), 0.0).x,
    textureSampleLevel(td, smp, v.uv + vec2f(0.0, px.y), 0.0).x - textureSampleLevel(td, smp, v.uv - vec2f(0.0, px.y), 0.0).x);

  var col = vec3f(0);
  var alpha = 0.0;
  let L = normalize(vec3f(-0.45, 0.72, 0.52));
  let V = normalize(vec3f(0.0, u.cam.x, 1.0));
  let H = normalize(L + V);

  let aqua = mix(vec3f(0.36, 0.80, 0.92), vec3f(0.30, 0.80, 0.95), dark);
  let deep = mix(vec3f(0.02, 0.40, 0.56), vec3f(0.0, 0.085, 0.16), dark);

  if (A.w > 0.002) {
    let y0 = line(s.x);
    let d = max(s.y - y0, 0.0);
    let glass = smoothstep(ISO, ISO + 0.16, B.x);
    let edge = 1.0 - smoothstep(0.0, 0.10, abs(B.x - ISO - 0.05));
    let far = smoothstep(0.0, 620.0, d);
    let R = skin(vec2f(s.x, 4.0 + d * 0.77));
    let Rs = skin(vec2f(s.x, 4.0 + B.y * 2.5));
    var n = vec3f(A.xy, sqrt(max(0.0, 1.0 - dot(A.xy, A.xy))));
    let n0 = n;
    n = normalize(n + vec3f(-Rs.x, 0.0, -Rs.y) * (1.0 - glass) * 2.6);

    /* what is behind: bent by the skin of ripples, dragged by the current */
    /* the long waves carry it, so words sway whole and stay words; the short
       ones only shiver them, and mostly right under the surface */
    let near = exp(-d / 120.0);
    let long = 0.25 * (skin(vec2f(s.x + 17.0, 4.0 + d * 0.77)) + skin(vec2f(s.x - 17.0, 4.0 + d * 0.77))
                     + skin(vec2f(s.x, 21.0 + d * 0.77)) + skin(vec2f(s.x, abs(d * 0.77 - 13.0))));
    var o = long * vec2f(135.0, 95.0) * (0.5 + 0.7 * near) + R * vec2f(24.0, 18.0) * (0.25 + 0.75 * near);
    /* and a wave going by drags the picture along its slope */
    let lean_ = clamp((line(s.x + 9.0) - line(s.x - 9.0)) / 18.0, -0.7, 0.7);
    o += vec2f(lean_ * 34.0, abs(lean_) * 12.0) * near * glass;
    let push = B.zw * 0.02;
    o += push * min(1.0, 20.0 / max(length(push), 1e-3));
    o *= min(1.0, 44.0 / max(length(o), 1e-3));
    o.y -= exp(-d / 26.0) * 6.0 * glass;
    o += vec2f(-n.x, n.y) * min(A.z, 70.0) * 0.55 * (1.0 - glass);
    var c = bent(s, o, 0.13 + 0.05 * (1.0 - glass));

    /* the light on it */
    /* two sheets of it, one finer, so the net never reads as one pattern */
    let cx = s.x + o.x;
    let top = 1.0 - glass;
    let steep = top * (1.0 - smoothstep(0.4, 0.9, n0.y));
    let dl = mix(d, 46.0 + 1.3 * abs(s.y - y0), top);
    let ca = 0.62 * caus(cx, dl) + 0.38 * caus((u.size.x - cx) * 0.61 + 40.0, dl * 0.61 + 70.0);
    /* a shallow pool at night is lit right through */
    let lamp = 1.0 + 1.3 * dark * (1.0 - smoothstep(70.0, 330.0, u.cam.w));
    let fade = exp(-dl / 420.0);
    let lum = mix(1.0, clamp(ca, 0.0, 4.0), fade * mix(smoothstep(2.0, 30.0, d), 0.85 * steep, top));
    /* even a thin sheet of it is water: never let one go clear */
    let thin = clamp(A.z / u.size.w, 0.0, 1.0);
    /* a box in the tank leaves only a skin of water over its face, but it
       stands in the same blue as everything round it */
    let T = max(mix(0.34 * smoothstep(0.0, 0.12, thin), 1.0, thin), 0.62 * glass);
    let sig = -log(aqua);
    c *= exp(-sig * T * (0.62 + 1.25 * far));
    c = mix(c, deep, T * mix(0.10, 0.62, far));
    c *= mix(1.0, 0.70 + 0.30 * lum, T);
    let hot = max(lum - 1.0, 0.0) + 0.55 * max(haze(cx, dl) - 1.0, 0.0) * fade * mix(1.0, steep, top);
    c += lamp * (mix(vec3f(0.10, 0.17, 0.16), vec3f(0.05, 0.25, 0.32), dark) * hot + mix(vec3f(0.02), vec3f(0.05, 0.07, 0.07), dark) * hot * hot) * T;

    let ray = textureSampleLevel(tf, smp, vec2f(s.x, d) / u.size.xy, 0.0).r - 0.9;
    c += mix(vec3f(0.10, 0.16, 0.17), vec3f(0.03, 0.17, 0.22), dark) * ray * exp(-d / 380.0) * smoothstep(0.0, 60.0, d) * T * 1.3;
    c += mix(vec3f(0.0), vec3f(0.0, 0.055, 0.095) + vec3f(0.01, 0.115, 0.15) * exp(-d / 210.0), dark) * T * (0.75 + 0.25 * lum);

    /* the surface, looked down on */
    let cs = clamp(dot(n, V), 0.0, 1.0);
    let fr = mix(0.04, 1.0, pow(1.0 - cs, 2.6)) * top;
    c = mix(c, c * mix(vec3f(0.62, 0.93, 0.98), vec3f(0.8, 1.0, 1.0), dark), top * (1.0 - T));
    let rv = reflect(-V, n);
    /* it mirrors the page standing behind it, and the room above that */
    let mir = pg(vec2f(s.x + n.x * 60.0, s.y - 2.4 * B.y * u.cam.x - 4.0 - 30.0 * (1.0 - n.y)));
    let seen = mix(room(rv, dark), mir * vec3f(0.80, 0.97, 1.0), 0.35) + mir * vec3f(0.5, 0.6, 0.6) * dark * 0.6;
    c = mix(c, seen, min(fr * 1.05, 0.9));
    let sp = pow(max(dot(n, H), 0.0), 160.0) * 1.6 + pow(max(dot(n, normalize(vec3f(0.5, 0.62, 0.5) + V)), 0.0), 90.0) * 0.5;
    c += vec3f(sp) * top;

    /* lumps and walls of water shade like the drops they came from */
    let edgeOn = 1.0 - clamp(n.z, 0.0, 1.0);
    let lean = dot(n.xy, normalize(vec2f(-0.5, 0.8)));
    c *= mix(vec3f(1.0), aqua, steep * (0.25 + 0.35 * edgeOn));
    c *= 1.0 - 0.28 * steep * edgeOn * smoothstep(-0.1, 0.9, lean);
    c += mix(vec3f(0.05, 0.12, 0.13), vec3f(0.08, 0.30, 0.38), dark) * steep * edgeOn * smoothstep(0.1, 0.95, -lean);
    c = mix(c, mix(vec3f(0.03, 0.44, 0.64), vec3f(0.36, 0.78, 0.94), dark), steep * smoothstep(0.6, 1.0, edgeOn) * 0.24);
    c += vec3f(pow(max(dot(n, normalize(vec3f(-0.42, 0.62, 0.66))), 0.0), 50.0)) * steep * 0.9;

    /* where it climbs the glass and the wall */
    let rim = mix(vec3f(0.90, 1.0, 1.0), vec3f(0.55, 0.92, 1.0), dark);
    c = mix(c, rim, edge * 0.75);
    let back = (1.0 - smoothstep(0.0, 9.0, B.y)) * (1.0 - glass);
    c = mix(c, rim, back * 0.45);
    let side = min(s.x, u.size.x - s.x);
    c = mix(c, rim, (1.0 - smoothstep(0.5, 3.0, side)) * 0.4);

    col = c * A.w;
    alpha = A.w;
  }

  /* drops, sheets, a tear still hanging on */
  let fw = max(length(dF) * 0.6, 0.02);
  let dc = smoothstep(0.42 - fw, 0.42 + fw, F.x);
  if (dc > 0.002) {
    let rad = clamp(F.z / max(F.x, 1e-3), 1.0, 40.0);
    /* the log of a sum of round bumps slopes the way a real drop does */
    let g = -dF * (0.5 / (px.x * u.size.x)) / max(F.x, 0.05) * rad * 0.8;
    let nd = g / sqrt(1.0 + dot(g, g) * 0.92);
    let m = min(length(nd), 1.0);
    let n = vec3f(nd.x, -nd.y, sqrt(max(0.0, 1.0 - m * m)));
    var c = bent(s, nd * -(6.0 + rad * 2.2), 0.12);
    c *= mix(vec3f(1.0), aqua, mix(0.34 + 0.6 * m, 0.45 + 0.75 * m, dark));
    /* light comes in at the top left and gathers at the bottom right */
    let lit = dot(n.xy, normalize(vec2f(-0.5, 0.8)));
    c *= 1.0 - mix(0.3, 0.42, dark) * m * smoothstep(-0.2, 0.9, lit);
    /* against black only the light inside it shows a drop */
    c += dark * (vec3f(0.01, 0.12, 0.16) + vec3f(0.02, 0.17, 0.22) * (0.35 + 0.65 * n.z));
    c += mix(vec3f(0.06, 0.13, 0.14), vec3f(0.12, 0.40, 0.50), dark) * smoothstep(0.1, 0.95, -lit) * m;
    c = mix(c, mix(vec3f(0.03, 0.42, 0.62), vec3f(0.42, 0.84, 0.98), dark), smoothstep(0.55, 1.0, m) * 0.5);
    c += vec3f(pow(max(dot(n, normalize(vec3f(-0.42, 0.62, 0.66))), 0.0), 40.0));
    /* and being round it carries one wet streak down its side */
    let wetline = pow(max(dot(nd / max(m, 0.05), vec2f(-0.88, -0.47)), 0.0), 5.0) * smoothstep(0.3, 0.6, m) * (1.0 - smoothstep(0.78, 0.98, m));
    c += wetline * mix(vec3f(0.42), vec3f(0.42, 0.72, 0.80), dark);
    /* beaten water is full of air and flies white: on a white page that also
       keeps a sky full of it from flickering: pale enough, and a drop going by
       is no longer a dark one */
    let white = smoothstep(0.45, 0.9, pg(s).g) * u.grav.w * (1.0 - dark);
    c = mix(c, vec3f(0.95, 0.995, 1.0), 0.7 * white);
    col = mix(col, c, dc);
    alpha = mix(alpha, 1.0, dc);
  }

  /* white water */
  let fo = (1.0 - exp(-F.y * 1.5)) * (1.0 - 0.28 * u.grav.w * (1.0 - dark));
  if (fo > 0.003) {
    let w = mix(mix(vec3f(0.62, 0.89, 0.97), vec3f(0.30, 0.66, 0.80), dark), mix(vec3f(0.97, 1.0, 1.0), vec3f(0.88, 0.98, 1.0), dark), smoothstep(0.05, 0.85, F.y));
    col = mix(col, w, fo * 0.94);
    alpha = mix(alpha, 1.0, fo * 0.94);
  }
  return vec4f(col, alpha);
}`;
