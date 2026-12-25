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
import { GAP } from "./stage";
import { COMMON } from "./volume-sim";
import { RIPPLE } from "./volume-skin";

/** The sheet that keeps the page from flashing: `hush`. */
export const HUSH_X = 32;
export const HUSH_Y = 32;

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
`;

/* ---- the march ---- */

export const MARCH = /* wgsl */ `
${HEAD}
@group(0) @binding(1) var vol: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
struct Out { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f }
@group(0) @binding(3) var<storage, read> occ: array<vec2f>;
@group(0) @binding(4) var sheet: texture_2d<f32>;
${RIPPLE}
const STRAIGHT = 0.2208;
fn at(at_: vec3f) -> vec4f {
  let s = u.size.z * 0.5;
  /* a small wave lifts the whole column under it */
  let p = at_ - vec3f(u.up.x, -u.up.y, 0.0) * ripple(along(at_.xy, at_.z)).x;
  return textureSampleLevel(vol, smp, vec3f(p.x, u.size.y - p.y, p.z) / (vec3f(u.vdim.xyz) * s), 0.0);
}
/** Is there a box in the tank here? The field is empty inside one, and that is
 * not air. */
fn boxed(p: vec2f) -> bool {
  let at = vec2f(p.x, u.size.y - p.y) / u.size.z + 1.0;
  for (var i = 0u; i < u.cnt.x; i++) {
    let b = u.bod[i];
    let q = at - b.a.xy;
    let side = abs(vec2f(dot(q, vec2f(b.b.x, -b.b.y)), dot(q, b.b.yx))) - b.a.zw;
    if (max(side.x, side.y) < 1.6) { return true; }
  }
  return false;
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
  /* where a ray that came in through the glass leaves the water again */
  var out_ = -1.0;
  var outY = 0.0;
  var y = s.y - (D - u.cam.y) * u.cam.x;
  var step_ = u.cam.x;
  for (var i = 0; i <= n; i++) {
    let z = D - dz * f32(i);
    if (i > 0) { y += dz * step_; }
    var k = at(vec3f(s.x, y, z));
    if (i == 0 && k.x > 0.02 && k.x < 0.98) {
      /* the waterline is cut from this one, and a cell is 9 px: straight lines
         from one to the next would show, so it is rounded off */
      let f = e * 0.75;
      k = 0.25 * (at(vec3f(s.x - f, y - f, z)) + at(vec3f(s.x + f, y - f, z)) + at(vec3f(s.x - f, y + f, z)) + at(vec3f(s.x + f, y + f, z)));
    }
    let r = k.x;
    /* flat glass in front: the ray goes on straighter in the water */
    if (i == 0 && r > ISO) { step_ = STRAIGHT; }
    if (i > 0 && front > ISO && out_ < 0.0 && r < ISO) {
      let over = dz * (ISO - r) / max(prev - r, 1e-4);
      out_ = z + over; outY = y - over * step_;
    }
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
  let climb = ripple(along(p.xy, p.z)).yz * (1.0 - glass);
  let tip = -vec3f(climb.x * u.up.y, climb.x * u.up.x, climb.y);
  nn = normalize(mix(nn, vec3f(0.0, 0.0, 1.0), glass) + tip + vec3f(0.0, 0.0, 1e-3));
  var o: Out;
  /* from here on y is up */
  o.a = vec4f(nn.x, -nn.y, thick, cov);
  o.b = vec4f(front, max(hit, 0.0), flow.x, -flow.y);
  o.c = vec4f(0.0);
  if (out_ > 3.0 && !full && !boxed(vec2f(s.x, outY))) {
    let q = vec3f(s.x, outY, out_);
    let j = -vec3f(
      at(q + vec3f(e, 0.0, 0.0)).x - at(q - vec3f(e, 0.0, 0.0)).x,
      at(q + vec3f(0.0, e, 0.0)).x - at(q - vec3f(0.0, e, 0.0)).x,
      at(q + vec3f(0.0, 0.0, e)).x - at(q - vec3f(0.0, 0.0, e)).x);
    let m = j / max(length(j), 0.02);
    o.c = vec4f(m.x, -m.y, out_, m.z);
  }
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
  let was = (c * 1.12 - 0.06) * u.rip.xy;
  let g = textureSampleLevel(rip, smp, was / u.rip.xy, 0.0).xy;
  /* a shallow pool is all near the surface: focus it sooner */
  let path = mix(84.0, 34.0, smoothstep(60.0, 300.0, u.cam.w)) + 66.0;
  var dev = -g * path * 1.5;
  dev *= min(1.0, 110.0 / max(length(dev), 1e-3));
  let now = (was + dev) / u.rip.xy;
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
  let k = 1.5 / u.rip.xy;
  var s = 0.28 * textureSampleLevel(net, smp, v.uv, 0.0).r;
  s += 0.18 * (textureSampleLevel(net, smp, v.uv + k * vec2f(1.0, 0.4), 0.0).r + textureSampleLevel(net, smp, v.uv - k * vec2f(1.0, 0.4), 0.0).r
             + textureSampleLevel(net, smp, v.uv + k * vec2f(-0.4, 1.0), 0.0).r + textureSampleLevel(net, smp, v.uv + k * vec2f(0.4, -1.0), 0.0).r);
  /* where the skin is being pounded the light takes longer to follow */
  let at = v.uv;
  var busy = 0.0;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 2.4;
    busy += textureSampleLevel(rip, smp, at + vec2f(cos(a), sin(a)) * (12.0 + 9.0 * f32(i)) / u.rip.xy, 0.0).w * 0.125;
  }
  let slow = mix(1.0, 0.06, smoothstep(0.08, 0.35, busy));
  return vec4f(s, 0.0, 0.0, 1.0 - exp(-u.time.w * slow / 0.05));
}`;

/** Where on the floor of the pool you look, through a place on the glass: px to
 * the right of its middle and px away from you; how near that is, 1 at your feet
 * and 0 at eye level; eye level, px over the floor. */
const FLOOR = /* wgsl */ `
fn floor_(s: vec2f) -> vec4f {
  let down = vec2f(-u.up.x, u.up.y);
  let c = s - 0.5 * u.size.xy;
  let v = 0.5 * (u.size.x * abs(down.x) + u.size.y * abs(down.y)) - dot(c, down);
  /* a little under the surface */
  let eye = max(u.cam.w * 0.86, 40.0);
  let t = clamp(1.0 - v / eye, 0.0, 1.0);
  let q = 1.0 / max(t, 0.02);
  return vec4f((c.x * u.up.y + c.y * u.up.x) * q, 1.9 * eye * (q - 1.0), t, eye);
}
`;

/** A bubble's own luck, and how far it has wandered off from where the solver has
 * it, px: a cloud of them thins out at its edge, and most stay close. */
const LUCK = /* wgsl */ `
fn chance(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}
fn stray(n: u32) -> vec2f {
  let a = 6.2832 * chance(n + 5u);
  return 34.0 * pow(chance(n + 43u), 3.0) * vec2f(cos(a), sin(a));
}
/** How much water is there: p in px, y down. */
fn wet_(p: vec3f) -> f32 {
  return textureSampleLevel(vol, smp, vec3f(p.x, u.size.y - p.y, p.z) / (vec3f(u.vdim.xyz) * u.size.z * 0.5), 0.0).x;
}
`;

/** Shafts: that light seen on its way down through the water. */
export const SHAFT = /* wgsl */ `
${HEAD}
${FLOOR}
@group(0) @binding(1) var net: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn shaft(v: VO) -> @location(0) vec4f {
  let p = v.uv * u.size.xy;
  var ray = 0.0;
  for (var i = 0; i < 16; i++) {
    let di = (f32(i) + 0.5) / 9.0 * min(p.y, 460.0);
    ray += textureSampleLevel(net, smp, vec2f(p.x - (p.y - di) * 0.42, 40.0 + di * 0.25) / u.rip.xy, 0.0).r;
  }
  /* and what floats up there keeps that light off the floor */
  let f = floor_(p);
  var shade = 0.0;
  for (var i = 0u; i < u.cnt.x; i++) {
    let b = u.bod[i];
    let half = b.a.zw * u.size.z;
    if (half.x < 60.0) { continue; }
    let mid = vec2f((b.a.x - 1.0) * u.size.z - 0.5 * u.size.x, 230.0);
    let away = (f.xy - mid) / vec2f(half.x + 40.0, 150.0);
    shade = max(shade, 1.0 - smoothstep(0.35, 1.25, length(away)));
  }
  return vec4f(ray / 9.0, shade, 0.0, 1.0);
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
    s += w * textureSampleLevel(net, smp, v.uv + o * 2.6 / u.rip.xy, 0.0).r;
    ww += w;
  } }
  return vec4f(s / ww, 0.0, 0.0, 1.0);
}`;

/* ---- drops and white water ---- */

export const DROPS = /* wgsl */ `
${HEAD}
${LUCK}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read> foam: array<Foam>;
@group(0) @binding(3) var vol: texture_3d<f32>;
@group(0) @binding(4) var smp: sampler;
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
  return place(c, d.a.w * 1.72, d.b.xy, q[i], vec4f(d.b.z, 0.0, d.a.w, smoothstep(1.3, 2.0, d.b.w)));
}
@vertex fn froth(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> DO {
  var q = Q;
  let f = foam[n];
  if (f.life <= 0.0) { return DO(vec4f(2.0, 2.0, 0.0, 1.0), vec2f(0), vec4f(0)); }
  var p = vec3f((f.pos.x - 1.0) * u.size.z, u.size.y - (f.pos.y - 1.0) * u.size.z, (f.pos.z - 1.0) * u.size.z);
  let was = smoothstep(0.25, 0.6, wet_(p));
  p += vec3f(stray(n) * was, 0.0);
  let c = vec2f(p.x, p.y + (p.z - u.cam.y) * u.cam.x);
  /* one bubble is drawn sharp, later. Where there are hundreds, the light goes
     from one to the next and they are a pale cloud: that is this */
  let wet = wet_(p);
  let near = (0.45 + 0.55 * p.z / u.size.w) * smoothstep(0.1, 0.5, wet);
  /* on white it takes more of them, spread wider: a cloud there has no edge */
  let wide = mix(11.0, 9.0, u.paper.w) + 3.5 * f.size;
  return place(c, wide, vec2f(0.0), q[i], vec4f(0.0, mix(0.060, 0.072, u.paper.w) * smoothstep(0.0, 0.5, f.life) * near, 0.0, 0.0));
}
@fragment fn dab(v: DO) -> @location(0) vec4f {
  let d = dot(v.uv, v.uv);
  let k = max(1.0 - d, 0.0);
  /* the drops layer: how much water, how much white, water times its radius in
     px, and how much of it left the water long ago. All four add up where dabs
     overlap */
  return vec4f(k * k * v.k.x, k * v.k.y, k * k * v.k.x * v.k.z, k * k * v.k.x * v.k.w);
}`;

/* ---- bubbles ---- */

/** Air in water, drawn over the finished picture. Light that meets a bubble far
 * enough from its middle can't get in and is thrown aside, so what you see is a
 * ring: of the dark room on a white page, of the lamps on a black one. */
export const BUBBLES = /* wgsl */ `
${HEAD}
${LUCK}
@group(0) @binding(1) var<storage, read> foam: array<Foam>;
@group(0) @binding(2) var vol: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;
struct BO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  /* radius, px; how much of it shows; how deep in the water; its luck */
  @location(1) @interpolate(flat) k: vec4f,
  @location(2) @interpolate(flat) ax: vec2f,
}
const Q = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
@vertex fn rise(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> BO {
  var q = Q;
  let f = foam[n];
  let none = BO(vec4f(2.0, 2.0, 0.0, 1.0), vec2f(0), vec4f(0), vec2f(1, 0));
  if (f.life <= 0.0) { return none; }
  var p = vec3f((f.pos.x - 1.0) * u.size.z, u.size.y - (f.pos.y - 1.0) * u.size.z, (f.pos.z - 1.0) * u.size.z);
  let was = smoothstep(0.25, 0.6, wet_(p));
  p += vec3f(stray(n) * was, 0.0);
  let c = vec2f(p.x, p.y + (p.z - u.cam.y) * u.cam.x);
  let in_ = smoothstep(0.25, 0.6, wet_(p));
  /* the solver knows how big it is */
  let r = max(f.size * 2.5 * (0.6 + 0.4 * in_), 0.7);
  let v = vec2f(f.vel.x, -f.vel.y) * u.size.z;
  let sp = length(v);
  /* the shutter smears a fast one; a big slow one is squashed by its own rise */
  let smear = 1.0 + min(sp * 0.0035 / r, 1.1);
  let flat_ = 1.0 + 0.45 * smoothstep(2.0, 6.0, r) * (0.5 + 0.8 * chance(n + 71u));
  let fast = smoothstep(120.0, 420.0, sp);
  var ax = select(vec2f(1.0, 0.0), v / max(sp, 1.0), fast > 0.5);
  if (fast <= 0.5) { let a = 1.1 * (chance(n + 17u) - 0.5); ax = vec2f(cos(a), sin(a)); }
  let long = mix(sqrt(flat_), smear, fast);
  let wide = mix(1.0 / sqrt(flat_), 1.0, fast);
  let e = q[i] * (1.0 + 0.8 / r);
  let at = (c + ax * e.x * r * long + vec2f(-ax.y, ax.x) * e.y * r * wide) / u.size.xy;
  let near = 0.35 + 0.65 * p.z / u.size.w;
  return BO(vec4f(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0), e,
    vec4f(r, smoothstep(0.0, 0.35, f.life) * near * mix(1.0, in_, was), in_, chance(n + 29u)), ax);
}
@fragment fn ring(v: BO) -> @location(0) vec4f {
  let r = v.k.x;
  let q = length(v.uv);
  let aa = 0.75 / r;
  let shape = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, q);
  if (shape <= 0.0) { discard; }
  /* back upright, y up: the lamps hang still while the bubble tumbles */
  let m = v.uv / max(q, 1e-3);
  let w = vec2f(v.ax.x * m.x - v.ax.y * m.y, -(v.ax.y * m.x + v.ax.x * m.y));
  let dark = u.paper.w;
  let fine = 1.0 - smoothstep(0.9, 2.2, r);
  let rim = smoothstep(0.42, 0.86, q);
  let inner = rim * (1.0 - 0.5 * smoothstep(0.90, 1.0, q));
  /* a lamp over the left shoulder: bright where it is mirrored, and once more,
     upside down, where it comes out at the bottom */
  let over = pow(max(dot(w, normalize(vec2f(-0.45, 0.9))), 0.0), 5.0);
  let below = pow(max(dot(w, normalize(vec2f(0.45, -0.9))), 0.0), 3.0);
  let spark = over * smoothstep(0.40, 0.60, q) * (1.0 - smoothstep(0.72, 0.88, q));
  let glow = below * smoothstep(0.35, 0.65, q) * (1.0 - smoothstep(0.80, 0.98, q));
  var c: vec3f;
  var a: f32;
  if (dark > 0.5) {
    let base = mix(vec3f(0.24, 0.52, 0.60), vec3f(0.80, 0.97, 1.0), clamp(over + 0.8 * below, 0.0, 1.0));
    a = 0.05 + inner * mix(0.42, 0.9, clamp(over + 0.7 * below, 0.0, 1.0));
    c = base;
    a = mix(a, 0.42 * (1.0 - 0.6 * q), fine);
    c = mix(c, vec3f(0.66, 0.90, 0.96), fine);
    c = mix(c, vec3f(0.94, 1.0, 1.0), spark);
    a = max(a, spark * 0.95);
  } else {
    /* two in three have more white paper round them than dark room, and are pale:
       a thin blue line and a bright inside */
    let pale = smoothstep(0.28, 0.42, v.k.w);
    let base = mix(vec3f(0.015, 0.20, 0.29), vec3f(0.10, 0.46, 0.60), clamp(0.9 * below + 0.35 * w.y + 0.2, 0.0, 1.0));
    let line = smoothstep(0.74, 0.92, q) * (1.0 - 0.6 * smoothstep(0.94, 1.0, q));
    a = 0.04 + inner * (0.72 - 0.30 * over);
    let soft = mix(vec3f(0.90, 0.985, 1.0), vec3f(0.16, 0.56, 0.72), line * (0.75 - 0.45 * over));
    c = mix(base, soft, pale);
    a = mix(a, 0.10 + 0.34 * smoothstep(0.2, 0.7, q) * (1.0 - line) + 0.46 * line, pale);
    a = mix(a, 0.34 * (1.0 - 0.7 * q), fine);
    c = mix(c, mix(vec3f(0.10, 0.42, 0.55), vec3f(0.95, 1.0, 1.0), pale), fine);
    let lit = clamp(spark + 0.75 * glow, 0.0, 1.0);
    c = mix(c, vec3f(1.0), lit);
    a = max(a, lit * 0.95);
  }
  /* out of the water it is a drop and not a bubble: less of a ring, more light */
  let dry = 1.0 - v.k.z;
  let drop = mix(vec3f(0.36, 0.76, 0.92), vec3f(0.62, 0.90, 0.98), dark);
  c = mix(c, mix(drop, vec3f(1.0), 0.5 * clamp(over + below, 0.0, 1.0)), dry);
  a = mix(a, mix(0.50, 0.62, dark) * (0.45 + 0.55 * rim), dry);
  a *= v.k.y * shape;
  return vec4f(c * a, a);
}`;

/* ---- the composite ---- */

/** All of it happens in linear light, y up. */
export const COMPOSITE = /* wgsl */ `
${HEAD}
${FLOOR}
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var page: texture_2d<f32>;
@group(0) @binding(3) var ta: texture_2d<f32>;
@group(0) @binding(4) var tb: texture_2d<f32>;
@group(0) @binding(5) var tc: texture_2d<f32>;
@group(0) @binding(6) var td: texture_2d<f32>;
@group(0) @binding(7) var rip: texture_2d<f32>;
@group(0) @binding(8) var tx: texture_2d<f32>;
@group(0) @binding(9) var te: texture_2d<f32>;
@group(0) @binding(10) var tf: texture_2d<f32>;
@group(0) @binding(11) var depths: texture_2d<f32>;
@group(0) @binding(12) var veil: texture_2d<f32>;

/** What a metre of pure water keeps from red, green and blue light (Pope and Fry 1997). */
const SIG = vec3f(0.340, 0.0565, 0.0092);
/** How many metres of it the tank stands for: how blue the water is. */
const METRES = 5.2;
/** The way you look, down onto the water a little, and that same way once it is in through flat glass. */
const LOOK = vec3f(0.0, -0.28735, -0.95783);
const INSIDE = vec3f(0.0, -0.21556, -0.97649);

fn lin(c: vec3f) -> vec3f { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
fn enc(c_: vec3f) -> vec3f {
  let c = clamp(c_, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308));
}
/** The page's picture, in the colours of the screen. Under it lies a small one
 * of only what has come loose: stage.ts. */
fn print(p: vec2f) -> vec4f {
  let all = vec2f(textureDimensions(page));
  let tall = floor((all.y - ${GAP}.0) * 0.75);
  let k = textureSampleLevel(page, smp, vec2f(p.x / u.size.x, min(p.y / u.size.y * tall, tall - 0.5) / all.y), 0.0);
  return vec4f(k.rgb / max(k.a, 1e-3), k.a);
}
/** Is this the ink of something loose? 0 no, 1 the face, 2 a word, 3 one without
 * a colour, a link. Near the waterline and above it a loose word is on the screen
 * itself, in front of all this: bend it as well and it is there twice. The
 * monitor never is. */
fn loose(p: vec2f) -> i32 {
  let all = vec2f(textureDimensions(page));
  let tall = floor((all.y - ${GAP}.0) * 0.75);
  let q = clamp(p / u.size.xy, vec2f(0.0), vec2f(1.0)) * vec2f(all.x, tall) / 3.0;
  let k = textureSampleLevel(page, smp, (q + vec2f(0.0, tall + ${GAP}.0)) / all, 0.0);
  if (k.a < 0.03 || shown(p, 1.0) > 0.5) { return 0; }
  if (k.r > k.g + 0.04 * k.a) { return 1; }
  return select(3, 2, k.g > k.b + 0.12 * k.a);
}
/** The page's own ink, light and how much of it there is: the paper is not in it. */
fn ink(p: vec2f) -> vec4f { let k = print(p); return vec4f(lin(k.rgb), k.a); }
/** The page as the screen shows it, for the tears. */
fn pg(p: vec2f) -> vec3f {
  let k = print(p);
  return mix(u.paper.rgb, k.rgb, select(k.a, 0.0, k.a > 0.02 && loose(p) > 1));
}
/** The page through something bent: red, green and blue part ways. */
fn bent(p: vec2f, o: vec2f, k: f32) -> vec3f {
  return vec3f(pg(p + o * (1.0 - k)).r, pg(p + o).g, pg(p + o * (1.0 + k)).b);
}
/** px of water over a place on the glass, against gravity, less than 0 above it. */
fn under(s: vec2f) -> f32 {
  let y = u.size.y - s.y + (u.size.w - u.cam.y) * u.cam.x;
  return textureSampleLevel(depths, smp, vec2f(s.x, y) / (vec2f(u.vdim.xy) * u.size.z * 0.5), 0.0).x;
}
/** The net is one sheet of light as wide as the skin of ripples, and the floor
 * goes on for ever: lay sheet by sheet, each melting into the next. */
fn laid(t: texture_2d<f32>, p: vec2f) -> f32 {
  let f = fract(p / (u.rip.xy * 0.85));
  let k = smoothstep(vec2f(0.0), vec2f(0.17), f);
  var c = textureSampleLevel(t, smp, f * 0.85, 0.0).r;
  if (k.x < 1.0) { c = mix(textureSampleLevel(t, smp, (f + vec2f(1.0, 0.0)) * 0.85, 0.0).r, c, k.x); }
  if (k.y < 1.0) {
    var e = textureSampleLevel(t, smp, (f + vec2f(0.0, 1.0)) * 0.85, 0.0).r;
    if (k.x < 1.0) { e = mix(textureSampleLevel(t, smp, (f + 1.0) * 0.85, 0.0).r, e, k.x); }
    c = mix(e, c, k.y);
  }
  return c;
}
fn net(p: vec2f) -> f32 { return laid(tc, p); }
fn haze(p: vec2f) -> f32 { return laid(te, p); }
fn skin(p: vec2f) -> vec2f { return textureSampleLevel(rip, smp, p / u.rip.xy, 0.0).xy; }

/** Water is never flat: four small waves going their own ways, as a slope. */
fn breeze(p: vec2f) -> vec2f {
  let t = u.time.y;
  let a = 0.060 * cos(0.052 * p.x + 0.090 * p.y + 1.9 * t);
  let b = 0.055 * cos(-0.083 * p.x + 0.061 * p.y + 2.6 * t + 1.3 * sin(0.011 * p.x));
  let c = 0.050 * cos(0.021 * p.x - 0.170 * p.y + 3.1 * t + 2.0 * sin(0.017 * p.x + 0.4 * t));
  let d = 0.040 * cos(0.160 * p.x + 0.110 * p.y - 3.9 * t + 1.7 * sin(0.023 * p.x));
  return vec2f(a * 0.5 - b * 0.8 + c * 0.15 + d * 0.8, a * 0.86 + b * 0.6 - c + d * 0.55);
}

/** The hollow a jet or a hand leaves is no window. Its wall is torn into ropes of
 * water with air between them, each with a light and a dark side. x, y: how that
 * wall leans; z: how much white there is in it; w: how much of it you see here. */
fn churn(s: vec2f) -> vec4f {
  let c = vec2f(s.x * u.up.y + s.y * u.up.x, s.y * u.up.y - s.x * u.up.x);
  let t = u.time.y;
  let sway = 3.5 * sin(0.050 * c.y + 0.023 * c.x + 1.7 * t) + 2.0 * sin(0.13 * c.y - 2.3 * t + 0.09 * c.x);
  let e = 1.0 / u.size.xy;
  let r = vec2f(sway, 6.0 * sin(0.21 * c.x + 0.07 * c.y));
  var w = 0.0;
  for (var i = 0; i < 6; i++) {
    let a = f32(i) * 1.0472 + 0.3;
    w += smoothstep(3.0, 16.0, textureSampleLevel(tx, smp, (s + r + vec2f(cos(a), sin(a)) * select(9.0, 4.0, (i & 1) == 0)) * e, 0.0).z);
  }
  if (w <= 0.0) { return vec4f(0); }
  /* longer down the hollow than across it, and as fine again inside that */
  let q = vec2f(c.x + sway, c.y * 0.42 - 20.0 * t);
  let k = vec2f(1.3, 0.0);
  let a = net((q + k) * 2.9 + vec2f(31.0, 90.0)) + 0.6 * net((q + k) * 6.1 + vec2f(7.0, 41.0));
  let b = net((q - k) * 2.9 + vec2f(31.0, 90.0)) + 0.6 * net((q - k) * 6.1 + vec2f(7.0, 41.0));
  let f = haze(q * 5.3 + vec2f(170.0, 60.0));
  let lit = 0.5 * (a + b);
  return vec4f(clamp((b - a) * 0.55, -1.0, 1.0), 0.4 * (f - 1.0),
    clamp(0.75 * smoothstep(1.7, 3.6, lit) + 0.55 * smoothstep(1.0, 2.0, f), 0.0, 1.0), w / 6.0);
}

/** Air caught in it: beads of all sizes, a few of them in every g px. x: their
 * edges, y: the light in them. */
fn beads(p: vec2f, g: f32) -> vec2f {
  let c = floor(p / g);
  let h = fract(sin(vec3f(dot(c, vec2f(127.1, 311.7)), dot(c, vec2f(269.5, 183.3)), dot(c, vec2f(419.2, 371.9)))) * 43758.5453);
  let r = 0.14 + 0.32 * h.z * h.z;
  let o = (fract(p / g) - (r + (1.0 - 2.0 * r) * h.xy)) / r;
  let q = length(o);
  let edge = 1.0 / (r * g);
  let in_ = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, q)) * step(0.35, h.x + 0.3 * h.z);
  return in_ * vec2f(smoothstep(0.45, 0.85, q), 1.0 - smoothstep(0.12, 0.42, length(o - vec2f(-0.35, -0.40))));
}

/** The room the tank stands in, as the water mirrors it. It is the opposite of
 * the page, as a photographer sets it up: glass shows as dark edges on white
 * and bright ones on black. */
fn room(d_: vec3f) -> vec3f {
  let d = vec3f(d_.x * u.up.y - d_.y * u.up.x, d_.y * u.up.y + d_.x * u.up.x, d_.z);
  /* brightest along its lower edge, or it lies on a smooth wave as a flat patch */
  let lamp = smoothstep(0.58, 0.64, d.y) * exp(-max(d.y - 0.64, 0.0) * 9.0);
  let bank = lamp * (1.0 - smoothstep(0.45, 0.80, abs(d.x)));
  if (u.paper.w > 0.5) {
    let w = (abs(d.x) - 0.52) / 0.13;
    let strips = exp(-w * w * 1.4) * smoothstep(-0.10, 0.35, d.y);
    let g = 0.010 + 0.13 * smoothstep(-0.2, 0.8, d.y);
    return g * vec3f(0.12, 0.9, 1.15) + 1.9 * strips * vec3f(0.26, 0.85, 1.0) + 3.0 * bank * bank * vec3f(0.75, 0.97, 1.0) + 0.9 * bank * vec3f(0.20, 0.85, 1.0);
  }
  let pane = (1.0 - smoothstep(0.0, 0.05, abs(d.y - 0.40) - 0.07)) * (1.0 - smoothstep(0.0, 0.05, abs(abs(d.x) - 0.30) - 0.16));
  let g = 0.06 + 0.26 * smoothstep(-0.1, 0.55, d.y) * (0.7 + 0.3 * cos(9.0 * d.x));
  return g * vec3f(0.22, 0.88, 1.08) + 1.8 * bank + 0.75 * pane;
}

/** One long low window, the first thing a ripple catches: its light runs along
 * the surface in streaks. */
fn bar(d_: vec3f) -> f32 {
  let y = (d_.y * u.up.y + d_.x * u.up.x - 0.50) / 0.075;
  let x = d_.x * u.up.y - d_.y * u.up.x;
  /* with bars across it, or every ripple would wear a closed ring of light */
  return (0.6 * exp(-3.0 * y * y) + 0.4 * exp(-1.1 * abs(y))) * mix(0.18, 1.0, smoothstep(-0.55, 0.25, cos(17.0 * x + 0.9)));
}

/** Is this place on the face of something big, the monitor? 0 to 1. Its box in the
 * water ends a little higher than its picture; soft is how far its edge fades, in cells. */
fn faced(s: vec2f) -> f32 { return board(s + vec2f(0.0, u.cam.y * u.cam.x), 0.8, 0.0); }
/** Is this place on its picture, or no more than a few px outside? */
fn shown(s: vec2f, by: f32) -> f32 { return board(s, 0.7 / u.size.z, by / u.size.z); }
fn board(s: vec2f, soft: f32, by: f32) -> f32 {
  let at = vec2f(s.x, u.size.y - s.y) / u.size.z + 1.0;
  var in_ = 0.0;
  for (var i = 0u; i < u.cnt.x; i++) {
    let b = u.bod[i];
    if (b.a.z * u.size.z < 60.0) { continue; }
    let q = at - b.a.xy;
    let side = abs(vec2f(dot(q, vec2f(b.b.x, -b.b.y)), dot(q, b.b.yx))) - b.a.zw;
    in_ = max(in_, 1.0 - smoothstep(-soft, 0.75 * soft, max(side.x, side.y) - by));
  }
  return in_;
}

/** How far water climbs up what it touches here, px: the glass at both sides, and
 * the monitor. */
fn climb(s: vec2f) -> f32 {
  let side = min(s, u.size.xy - s);
  var far = select(side.y, side.x, abs(u.up.y) > 0.6);
  let at = vec2f(s.x, u.size.y - s.y) / u.size.z + 1.0;
  for (var i = 0u; i < u.cnt.x; i++) {
    let b = u.bod[i];
    if (b.a.z * u.size.z < 60.0) { continue; }
    let q = at - b.a.xy;
    let o = abs(vec2f(dot(q, vec2f(b.b.x, -b.b.y)), dot(q, b.b.yx))) - b.a.zw;
    far = min(far, abs(length(max(o, vec2f(0.0))) + min(max(o.x, o.y), 0.0)) * u.size.z);
  }
  return 11.0 * exp(-far / 8.0) * smoothstep(0.35, 0.7, u.up.z);
}

/** The water behind the words, with d px of it overhead: open and blue, then the
 * floor of the pool, going away from you, with the net of light lying on it. */
fn pool(s: vec2f, d: f32) -> vec3f {
  let dark = u.paper.w > 0.5;
  let tall = max(u.cam.w, 1.0);
  let f = floor_(s);
  let t = f.z;
  let eye = f.w;
  let far = f.y;
  let at = f.xy * 1.35 + vec2f(0.31, 0.12) * u.size.xy;
  let soft = haze(at);
  let l = clamp(mix(net(at), soft, smoothstep(0.55, 0.16, t)), 0.0, 5.0);
  let more = textureSampleLevel(tf, smp, vec2f(s.x, max(d, 0.0)) / u.size.xy, 0.0).r - 0.9;
  let shade = 1.0 - 0.72 * textureSampleLevel(tf, smp, s / u.size.xy, 0.0).g;
  let ray = clamp(more, -1.0, 1.5);
  let hot = max(l - 1.0, 0.0) * shade;
  /* the lamp hangs over the middle, and the corners are further from it */
  let edge = (s - vec2f(0.52, 0.55) * u.size.xy) / u.size.xy;
  let corner = smoothstep(0.10, 0.62, dot(edge * vec2f(1.1, 0.8), edge * vec2f(1.1, 0.8)) * 2.0);
  /* water between here and there swallows the far end of it */
  let seen = exp(-far / (1.9 * eye + 380.0)) * smoothstep(0.0, 0.22, t) * smoothstep(20.0, 140.0, tall);
  if (dark) {
    let shaft = (1.0 + 0.72 * ray * exp(-d / 300.0)) * (1.0 - 0.45 * corner);
    let glow = (vec3f(0.0020, 0.074, 0.230) * exp(-d / 230.0) + vec3f(0.0004, 0.012, 0.050)) * shaft;
    let bed = vec3f(0.0006, 0.040, 0.120) * (0.42 + 0.62 * min(l, 1.6)) * shade * (1.0 - 0.5 * corner);
    let lines = vec3f(0.04, 0.42, 0.78) * (0.78 * hot + 0.16 * hot * hot) * (1.0 - 0.5 * corner);
    return mix(glow, bed + 1.0 - exp(-lines * 0.75), seen);
  }
  /* on a white page a shaft is where the blue is thinner */
  let wall = exp(-SIG * METRES * max(1.10 + 0.0026 * d + 0.9 * corner - 0.42 * ray * exp(-d / 300.0), 0.25));
  let path = METRES * (2.35 + 1.3 * corner + 0.9 * (1.0 / max(t, 0.05) - 1.0));
  let bed = exp(-SIG * path) * (0.46 + 0.30 * min(l, 1.6)) * (0.55 + 0.45 * shade);
  return mix(wall, 1.0 - (1.0 - bed) * exp(-hot * vec3f(0.55, 0.85, 0.85)), seen);
}

/** The same water looked down into: no wall behind it, and the net of light on a
 * floor far below, out of focus. */
fn abyss(p: vec2f, d: f32, thick: f32) -> vec3f {
  /* laid flat on a table all of the page is at one depth, and the net has to
     run down it, or it is drawn out into streaks */
  let lies = 1.0 - smoothstep(0.3, 0.65, u.up.z);
  let l = clamp(haze(vec2f(p.x * 1.1, 90.0 + d * 4.0 + p.y * 1.1 * lies)), 0.0, 2.2);
  if (u.paper.w > 0.5) {
    let c = vec3f(0.0008, 0.030, 0.095) * (0.45 + 0.75 * l);
    return mix(lin(u.paper.rgb), c, thick);
  }
  return mix(vec3f(1.0), exp(-SIG * METRES * 3.0) * (0.58 + 0.30 * l), thick);
}

/** Everything in the water where a ray meets the page's plane: words, and the
 * pool behind them. path: px of water on the way there. */
fn drowned(s: vec2f, o: vec2f, d: f32, path: f32, mine: f32) -> vec3f {
  let p = s + o;
  let k = words(s, o, d, mine, 1.0);
  let T = exp(-SIG * METRES * path / u.size.w);
  /* light only shows where it lands: on the words, near the surface */
  let l = min(net(vec2f(p.x, 40.0 + d * 1.1)), 3.4) - 1.0;
  let dapple = 1.0 + mix(0.30, 0.85, u.paper.w) * l * exp(-max(d, 0.0) / 190.0);
  /* a thin sheet of water is clear */
  let body = 1.0 - exp(-path / 26.0);
  let behind = mix(lin(u.paper.rgb), pool(p, d), body);
  var c = mix(behind, k.rgb * T * dapple, k.a);
  if (k.a > 0.6) {
    /* The monitor is no word: it shines by itself, and half a metre of clear water
       takes a third of its red and next to nothing else. What the waves do to the
       light plays over it, brightest near the top */
    let b = shown(p, 0.0) * k.a;
    if (b > 0.0) {
      let fade = exp(-max(d, 0.0) / 260.0);
      let lum = dot(k.rgb, vec3f(0.2126, 0.7152, 0.0722));
      /* a little fuller than on the desk, or the blue would read as grey */
      let own = max(mix(vec3f(lum), k.rgb, 1.10), vec3f(0.0)) * mix(vec3f(0.72, 1.12, 1.30), vec3f(0.54, 0.96, 1.18), u.paper.w);
      let play = 1.0 + 0.62 * l * fade;
      let glint = vec3f(0.10, 0.42, 0.52) * max(l, 0.0) * fade * mix(0.10, 0.16, u.paper.w) * (0.35 + lum);
      let veil = mix(vec3f(0.10, 0.62, 0.90), vec3f(0.004, 0.10, 0.17), u.paper.w);
      c = mix(c, mix(own * max(play, 0.6) + glint, veil, mix(0.035, 0.08, u.paper.w)), b);
    }
  }
  return c;
}
/** The ink there, seen from a place that is on the monitor or not. A splinter of
 * the monitor's picture bent into the water beside it reads as rubbish. */
fn inked(p: vec2f, mine: f32) -> vec4f {
  var k = ink(p);
  if (k.a > 0.02 && mine < 1.0) { k.a *= 1.0 - 0.94 * max(shown(p, 2.5) - mine, 0.0); }
  return k;
}
/** The same, seen from s through something that bends it by o, d px down. A loose
 * word starts out straight at the waterline and bends as it goes under. link: how
 * much of a link to show, less where it is on the screen as well. */
fn words(s: vec2f, o: vec2f, d: f32, mine: f32, link: f32) -> vec4f {
  var k = inked(s + o, mine);
  if (k.a > 0.02 && loose(s + o) > 0) { k.a = 0.0; }
  let q = s + o * smoothstep(16.0, 64.0, d);
  var j = ink(q);
  if (j.a < 0.02) { return k; }
  let kind = loose(q);
  if (kind == 3) { j.a *= link; }
  if (kind > 0) { k = vec4f(mix(k.rgb, j.rgb, j.a / max(j.a + k.a * (1.0 - j.a), 1e-3)), j.a + k.a * (1.0 - j.a)); }
  return k;
}
fn dry(p: vec2f, mine: f32) -> vec3f {
  let k = inked(p, mine);
  return mix(lin(u.paper.rgb), k.rgb, k.a * select(1.0, 0.0, k.a > 0.02 && loose(p) > 0));
}

/** Is this air shut in by water, 0 to 1? Thrown, water tears open inside and lets
 * go of what floats in it. Left empty that's a piece cut out of the picture. */
fn shut_in(s: vec2f) -> f32 {
  let up = vec2f(u.up.x, -u.up.y);
  let ways = array<vec2f, 4>(up, vec2f(-up.y, up.x), vec2f(up.y, -up.x), -up);
  var all = smoothstep(0.02, 0.35, u.grav.w);
  for (var j = 0; j < 4 && all > 0.01; j++) {
    var wall = 0.0;
    /* every wall is as soft as the steps are long, or they would show */
    for (var i = 1; i < 6 && wall < 1.0; i++) {
      let p = s + ways[j] * 42.0 * f32(i);
      let off = abs(p - clamp(p, vec2f(0.0), u.size.xy));
      if (j > 0) { wall = max(wall, smoothstep(0.0, 42.0, off.x + off.y)); }
      wall = max(wall, max(smoothstep(-16.0, 30.0, under(p)), board(p, 36.0 / u.size.z, 0.0)));
    }
    all *= wall;
  }
  return all;
}
/** What fills it: the water there, beaten white. */
fn beaten(s: vec2f) -> vec3f {
  let t = u.time.y;
  let q = s + vec2f(5.0 * sin(0.05 * s.y + 2.1 * t), 7.0 * sin(0.04 * s.x) + 30.0 * t);
  let f = haze(q * 2.7 + vec2f(170.0, 60.0)) + 0.35 * haze(q * 7.3 + vec2f(20.0, 140.0));
  let air = beads(q, 15.0) + beads(q * 1.07 + vec2f(40.0, 11.0), 8.0) * vec2f(0.8, 1.0);
  let k = mix(0.30, 0.85, smoothstep(0.7, 2.2, f)) * mix(1.0, 0.55, u.paper.w);
  let c = mix(pool(s, 60.0), vec3f(0.62, 0.90, 1.0), k);
  return mix(mix(c, 0.55 * c, 0.6 * min(air.x, 1.0)), vec3f(0.92, 0.99, 1.0), 0.6 * min(air.y, 1.0));
}

/** What there is at a place on the page, 0 to 1 across and down it. */
fn scene(at: vec2f) -> vec4f {
  let s = at * u.size.xy;
  let dark = u.paper.w;
  /* near a wall what you see of the water is what lies a little lower */
  var lift = vec2f(0.0);
  let d0 = under(s);
  if (abs(d0) < 44.0) { lift = vec2f(-u.up.x, u.up.y) * climb(s) * (1.0 - smoothstep(18.0, 44.0, abs(d0))); }
  let uv = (s + lift) / u.size.xy;
  let A = textureSampleLevel(ta, smp, uv, 0.0);
  let B = textureSampleLevel(tb, smp, uv, 0.0);
  let F = textureSampleLevel(td, smp, at, 0.0);
  let px = 1.0 / vec2f(textureDimensions(td));
  let dF = vec2f(
    textureSampleLevel(td, smp, at + vec2f(px.x, 0.0), 0.0).x - textureSampleLevel(td, smp, at - vec2f(px.x, 0.0), 0.0).x,
    textureSampleLevel(td, smp, at + vec2f(0.0, px.y), 0.0).x - textureSampleLevel(td, smp, at - vec2f(0.0, px.y), 0.0).x);

  var col = vec3f(0);
  var alpha = 0.0;
  let D = u.size.w;

  var d = under(s + lift);
  let X = textureSampleLevel(tx, smp, uv, 0.0);
  /* A hole in the field with water over and under it is air the solver dragged
     down, a cell or two of it and all corners: the bubbles show that better, so
     fill it. A gap taller than that is water in the air, and stays. */
  var hole = 0.0;
  if (B.x < ISO + 0.12 || X.z > 0.0) {
    let up = vec2f(u.up.x, -u.up.y);
    var over = max(under(s + up * 46.0) + 40.0, under(s + up * 92.0) + 84.0) * step(0.0, under(s - up * 46.0));
    /* against a wall there may be one over the other: ask the water beside it */
    let c = s - 0.5 * u.size.xy;
    let in_ = max(abs(c) - (0.5 * u.size.xy - 46.0), vec2f(0.0));
    if (min(in_.x, in_.y) <= 0.0 && max(in_.x, in_.y) > 0.0) {
      over = max(over, under(s - sign(c) * in_));
    }
    hole = smoothstep(46.0, 62.0, over);
    d = mix(d, max(d, over), hole);
  }
  let cover = max(A.w, hole);
  var froth = 0.0;
  if (u.grav.w > 0.02 && hole < 1.0 && B.x < ISO + 0.20) { froth = shut_in(s) * (1.0 - hole) * (1.0 - shown(s, 1.0)); }
  if (cover > 0.002) {
    /* how much of a hollow there is behind the glass here, its edge torn */
    var torn = vec4f(0);
    if (d < 170.0 && hole < 1.0) { torn = churn(s); }
    /* On the face of the monitor there are only a few cells of water, and its
       edge in them is a scribble: there the depth, which is smooth, says where
       the waterline runs, and what is above it is a film */
    var box = 0.0;
    var own = 0.0;
    if (abs(d) < 150.0) { box = faced(s); }
    if (B.x < ISO + 0.12 || X.z > 3.0) { own = shown(s, 0.0); }
    let glass = mix(smoothstep(ISO, ISO + 0.10, B.x), smoothstep(-1.0, 1.0, d), max(box, hole));
    /* a ray that goes on roughly straight sees the page, one that is thrown
       aside sees the room */
    let LO = mix(0.55, 0.60, dark);
    let HI = mix(0.72, 0.72, dark);
    var c = vec3f(0);

    if (glass < 0.999) {
      /* the surface, looked down on */
      let z = B.y;
      /* a box hangs in front of the page, so what bends it is only the water
         between it and the glass */
      let gap = max(z - f32(u.dim.w) * u.size.z * box, 3.0);
      /* the field only blends in 256 steps, and a mirror shows every one */
      let e = 1.1 / vec2f(textureDimensions(ta));
      var lie = A.xy * 0.5;
      var sum = 0.5;
      for (var i = 0; i < 4; i++) {
        let k = textureSampleLevel(ta, smp, uv + e * vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0), 0.0);
        lie += k.xy * k.w;
        sum += k.w;
      }
      lie /= sum;
      var n = vec3f(lie, sqrt(max(0.0, 1.0 - dot(lie, lie))));
      let calm = smoothstep(0.55, 0.95, n.y);
      let R = skin(vec2f(s.x, 4.0 + z * 2.5)) * 1.7 + breeze(vec2f(s.x, z)) * 0.3;
      n = normalize(n + vec3f(-R.x, 0.0, -R.y) * calm);
      n = normalize(mix(n, vec3f(0.25 * n.x, 0.12, 1.0), 0.88 * box));
      let cs = max(dot(-LOOK, n), 0.0);
      let fr = 0.02 + 0.98 * pow(1.0 - cs, 5.0);
      let up = reflect(LOOK, n);
      let t = min(gap / max(-up.z, 0.08), 500.0);
      let over = vec2f(s.x + up.x * t, s.y - u.cam.x * gap - up.y * t);
      let streak = bar(up) * calm * (1.0 - box);
      let seen = dry(over, 1.0) * (1.0 - 0.9 * streak * (1.0 - dark)) + (1.3 * streak * vec3f(0.32, 0.86, 1.0) + 1.7 * pow(streak, 4.0) * vec3f(0.90, 1.0, 1.0)) * dark;
      let mirror = mix(room(up), seen, smoothstep(LO, HI, -up.z) * step(up.z, 0.0));
      let inw = refract(LOOK, n, 0.7502);
      let r = min(gap / max(-inw.z, 0.08), 400.0);
      let deep_ = max(-inw.y * r, 0.0);
      let path = min(r, max(A.z, 2.0));
      let hit = vec2f(s.x + inw.x * r, s.y - u.cam.x * gap + deep_);
      let k = words(s, hit - s, 0.0, max(own, box), mix(0.55, 1.0, smoothstep(0.55, 0.95, z / D)));
      /* past the words it goes on down, through far more water than you see
         from the front: the surface is always the deeper blue */
      let below = abyss(hit, deep_, (1.0 - exp(-A.z / mix(15.0, 30.0, dark))) * (1.0 - box));
      let through = mix(below, k.rgb * exp(-SIG * METRES * max(path, A.z * 0.8) * (1.0 - 0.7 * box) / D), k.a);
      let murk = room(inw) * exp(-SIG * METRES * 1.5) + below * 0.35;
      c = mix(mix(murk, through, smoothstep(LO - 0.12, HI - 0.06, -inw.z)), mirror, fr);
      let back = 1.0 - smoothstep(0.0, 6.0, z);
      c = mix(c, mix(vec3f(0.01, 0.06, 0.08), vec3f(0.30, 0.72, 0.80), dark), back * 0.30 * calm);
    }
    if (glass > 0.001) {
      /* the body of it, through the glass: nothing sways but what the light does */
      let push = B.zw * 0.006;
      let o = push * min(1.0, 6.0 / max(length(push), 1e-3)) + skin(vec2f(s.x, 4.0 + max(d, 0.0) * 0.77)) * vec2f(26.0, 18.0) * exp(-max(d, 0.0) / 60.0);
      var b = drowned(s, o, max(d, 0.0), max(A.z, D * 0.62), 1.0);
      if (torn.w > 0.0) {
        /* and out again through the back of a wave, which is torn wherever a hand
           or a jet has just been: what you see is ropes of water and air */
        var n = vec3f(0.0, 0.3, -1.0);
        var far = D * 0.5;
        if (X.z > 3.0) { n = mix(n, X.xyw, smoothstep(0.55, 1.0, torn.w)); far = X.z; }
        n = normalize(n + vec3f(1.5 * torn.x, torn.y, -1e-3));
        let ci = max(dot(INSIDE, n), 0.0);
        let out_ = refract(INSIDE, -n, 1.333);
        let T = exp(-SIG * METRES * (D - far) / D);
        let down = reflect(INSIDE, n);
        let t2 = min(far / max(-down.z, 0.1), 300.0);
        let turned = mix(room(down) * exp(-SIG * METRES), drowned(s, vec2f(down.x, -down.y) * t2, max(-down.y * t2, 4.0), D, own), smoothstep(LO, HI, -down.z));
        var w = 1.0;
        var free = vec3f(0);
        if (dot(out_, out_) > 0.5) {
          let co = dot(out_, n);
          w = 0.02 + 0.98 * pow(1.0 - clamp(co, 0.0, 1.0), 5.0);
          let t3 = min(far / max(-out_.z, 0.1), 300.0);
          free = mix(room(out_), dry(s + vec2f(out_.x, -out_.y) * t3, own), smoothstep(LO, HI, -out_.z));
        }
        var rope: vec3f;
        if (dark > 0.5) {
          rope = 0.45 * b + 0.55 * mix(free, turned, w) * T
            + vec3f(0.10, 0.50, 0.62) * pow(max(-torn.x, 0.0), 1.5)
            + vec3f(0.02, 0.11, 0.15) * max(0.4 - n.y, 0.0);
          rope = mix(rope, vec3f(0.42, 0.78, 0.86), 0.62 * torn.z);
        } else {
          rope = mix(b * vec3f(0.62, 0.86, 0.92), mix(free, turned, w), 0.30);
          rope *= 1.0 - 0.72 * pow(max(torn.x, 0.0), 1.2) * vec3f(1.0, 0.72, 0.60);
          rope = mix(rope, vec3f(0.92, 0.99, 1.0), 0.80 * torn.z);
        }
        let up_ = vec2f(s.x * u.up.y + s.y * u.up.x + 6.0 * torn.x, s.y * u.up.y - s.x * u.up.x + 46.0 * u.time.y);
        let air = beads(up_, 15.0) + beads(up_ * 1.07 + vec2f(40.0, 11.0), 8.0) * vec2f(0.8, 1.0);
        if (dark > 0.5) {
          rope += air.x * vec3f(0.09, 0.26, 0.31) + air.y * vec3f(0.55, 0.85, 0.90);
        } else {
          rope = mix(rope, vec3f(0.05, 0.34, 0.48), 0.60 * min(air.x, 1.0));
          rope = mix(rope, vec3f(1.0), 0.85 * min(air.y, 1.0));
        }
        b = mix(b, rope, smoothstep(0.22, 0.85, torn.w + 0.35 * (torn.z - 0.4)) * (1.0 - hole) * (1.0 - 0.95 * smoothstep(45.0, 100.0, d)));
      }
      c = mix(c, b, glass);
    }

    /* the waterline: water climbs the glass there, and that thin wedge shows the
       room. A px or two, dark on white and bright on black */
    let q = 1.0 / vec2f(textureDimensions(tb));
    let slope = vec2f(
      textureSampleLevel(tb, smp, uv + vec2f(q.x, 0.0), 0.0).x - textureSampleLevel(tb, smp, uv - vec2f(q.x, 0.0), 0.0).x,
      textureSampleLevel(tb, smp, uv + vec2f(0.0, q.y), 0.0).x - textureSampleLevel(tb, smp, uv - vec2f(0.0, q.y), 0.0).x)
      * vec2f(textureDimensions(tb)) * 0.5 / u.size.xy;
    let m = mix((B.x - ISO) / max(length(slope), 4e-3), d, box);
    let near = (1.0 - smoothstep(24.0, 44.0, -d)) * (1.0 - smoothstep(12.0, 30.0, d)) * (1.0 - 0.45 * box) * (1.0 - froth) * smoothstep(0.15, 0.5, u.up.z);
    /* never the same twice along its length: it is a mirror, bent */
    let run = haze(vec2f(s.x * 0.8, 60.0)) + 0.5 * sin(0.031 * s.x + 0.9 * u.time.y) * sin(0.0123 * s.x - 0.5 * u.time.y);
    let bold = smoothstep(0.35, 1.5, run);
    let core = (1.0 - smoothstep(0.35 + 0.5 * bold, 1.15 + 1.1 * bold, abs(m - 0.6 - 0.3 * bold))) * near;
    let in_ = step(0.0, m) * near;
    if (dark > 0.5) {
      c += vec3f(0.08, 0.40, 0.48) * (0.55 * exp(-max(m, 0.0) / 3.0) + 0.20 * exp(-max(m, 0.0) / 16.0)) * in_ * (0.10 + 0.55 * bold);
      c = mix(c, vec3f(0.60, 0.90, 0.94), core * (0.38 + 0.57 * bold));
    } else {
      c *= 1.0 - (0.60 * exp(-max(m, 0.0) / 2.6) + 0.10 * exp(-max(m, 0.0) / 14.0)) * in_ * (0.35 + 0.65 * bold) * vec3f(1.0, 0.75, 0.65);
      c = mix(c, vec3f(0.002, 0.018, 0.028), core * (0.50 + 0.44 * bold));
      /* and a bright thread where the wedge turns the paper back to you */
      c = mix(c, vec3f(1.0), 0.55 * bold * near * (1.0 - smoothstep(0.4, 1.3, abs(m - 4.6 - bold))));
    }
    col = enc(c);
    alpha = cover;
    col *= cover;
  }
  if (froth > 0.002 && alpha < 0.999) {
    col += (1.0 - alpha) * froth * enc(beaten(s));
    alpha = mix(alpha, 1.0, froth);
  }

  /* From here on it is the tears and the white water, which look the way they
     did before: in the colours of the screen, not in light. */
  let aqua = mix(vec3f(0.36, 0.80, 0.92), vec3f(0.30, 0.80, 0.95), dark);
  let fw = max(length(dF) * 0.6, 0.02);
  /* a drop is only a drop in the air */
  var dc = smoothstep(0.42 - fw, 0.42 + fw, F.x) * (1.0 - smoothstep(8.0, 26.0, d) * cover);
  /* and a sky that has been full of them for a while flickers less: see hush below */
  if (dc > 0.002) { dc *= 1.0 - 0.65 * smoothstep(0.0, 0.28, 1.0 - kept(at).w); }
  if (dc > 0.002) {
    let rad = clamp(F.z / max(F.x, 1e-3), 1.0, 40.0);
    /* the log of a sum of round bumps slopes the way a real drop does */
    let g = -dF * (0.5 / (px.x * u.size.x)) / max(F.x, 0.05) * rad * 0.8;
    let nd = g / sqrt(1.0 + dot(g, g) * 0.92);
    let m = min(length(nd), 1.0);
    let n = vec3f(nd.x, -nd.y, sqrt(max(0.0, 1.0 - m * m)));
    /* light comes in at the top left and gathers at the bottom right */
    let lit = dot(n.xy, normalize(vec2f(-0.5, 0.8)));
    let lamp_ = smoothstep(0.90, 0.985, dot(n, normalize(vec3f(-0.42, 0.62, 0.66))));
    let wetline = pow(max(dot(nd / max(m, 0.05), vec2f(-0.88, -0.47)), 0.0), 5.0) * smoothstep(0.3, 0.6, m) * (1.0 - smoothstep(0.78, 0.98, m));
    /* what has been hanging on the monitor for a while is water without a colour */
    let old = clamp(F.w / max(F.x, 1e-3), 0.0, 1.0);
    /* A rope of water is a lens. The light behind it comes together in a bright line
       down its middle, its sides are bent so far that they show the dark of the room,
       or the lamps, and it is the blue of the tank where there is enough of it. */
    let much = clamp(rad / 8.0, 0.35, 2.2);
    let bluer = exp(-vec3f(1.05, 0.26, 0.03) * much * (0.35 + 0.65 * n.z));
    /* nothing that runs is smooth: folds along it, going with it */
    let fold = 0.5 + 0.5 * sin(9.0 * (nd.x * 0.8 + nd.y * 0.6) + 0.045 * (s.x - s.y) + 2.0 * sin(0.031 * s.y - 4.0 * u.time.y));
    let core = (1.0 - smoothstep(0.04, 0.42, m)) * (0.35 + 0.65 * fold);
    let side = smoothstep(0.40, 0.80, m) * (1.0 - 0.6 * smoothstep(0.90, 1.0, m));
    let low = smoothstep(0.30, 0.95, -lit) * smoothstep(0.35, 0.8, m) * (1.0 - smoothstep(0.86, 1.0, m));
    let seen = bent(s, nd * -(5.0 + rad * 2.8), 0.06);
    var c: vec3f;
    if (dark > 0.5) {
      c = seen * bluer * (1.0 - 0.35 * side) + vec3f(0.0, 0.13, 0.30) * min(much, 1.4) * (0.45 + 0.55 * n.z);
      c += core * vec3f(0.34, 0.66, 0.86) * 0.80 + side * vec3f(0.06, 0.38, 0.66) * (0.55 + 0.45 * fold) + low * vec3f(0.40, 0.74, 0.92);
    } else {
      c = seen * bluer;
      c = mix(c, c * vec3f(0.40, 0.80, 0.97), 0.55 * (1.0 - fold) * (1.0 - side));
      c = mix(c, vec3f(0.0, 0.25, 0.52), side * mix(0.86, 0.40, smoothstep(-0.1, 0.9, -lit)));
      c = mix(c, vec3f(1.0), core * 0.80 + low * 0.55);
    }
    c += wetline * 0.45 + lamp_;
    let on_ = board(s, 6.0 / u.size.z, 4.0 / u.size.z);
    if (on_ > 0.01) {
      /* On the monitor a drop is a lens: the clip stands on its head in it, its rim
         is dark where the clip can't get through, and it is as blue as it is thick */
      let clip_ = bent(s, nd * -(5.0 + rad * 3.2), 0.05);
      let blue = pow(vec3f(0.46, 0.84, 0.98), vec3f(clamp(rad / 9.0, 0.35, 1.5) * (0.45 + 0.55 * n.z)));
      let lamp = smoothstep(0.93, 0.985, dot(n, normalize(vec3f(-0.42, 0.62, 0.66))));
      let low = smoothstep(0.25, 0.95, -lit) * smoothstep(0.30, 0.75, m) * (1.0 - smoothstep(0.86, 1.0, m));
      var w = (clip_ * 1.06 + 0.03) * blue;
      w *= 1.0 - (0.62 - 0.25 * smoothstep(0.0, 0.8, -lit)) * smoothstep(0.62, 0.98, m);
      w += 0.34 * low * vec3f(0.55, 0.92, 1.0) + 0.95 * lamp;
      /* a fresh one is still a tear */
      w += (1.0 - clamp(F.w / max(F.x, 1e-3), 0.0, 1.0)) * vec3f(0.0, 0.07, 0.12) * (0.4 + 0.6 * n.z);
      c = mix(c, w, on_);
    }
    if (old > 0.01) {
      let through = bent(s, nd * -(4.0 + rad * 2.0), 0.03);
      let lamp = smoothstep(0.90, 0.985, dot(n, normalize(vec3f(-0.40, 0.62, 0.68))));
      let pool_ = smoothstep(0.35, 0.95, -lit) * smoothstep(0.35, 0.8, m);
      var w = through * (1.0 - mix(0.55, 0.35, dark) * smoothstep(0.55, 1.0, m)) * mix(vec3f(1.0), aqua, 0.10 + 0.15 * m);
      w += (0.10 + 0.22 * dark) * smoothstep(0.75, 1.0, m) * vec3f(0.55, 0.9, 1.0);
      w += 0.30 * pool_ * vec3f(0.85, 0.97, 1.0) + 0.9 * lamp;
      c = mix(c, w, 0.85 * old);
    }
    let white = smoothstep(0.45, 0.9, pg(s).g) * u.grav.w * (1.0 - dark);
    /* its edge stays, and what is behind it: over the water it is blue glass */
    let behind = col + u.paper.rgb * (1.0 - alpha);
    c = mix(c, behind * 0.80 + 0.20, 0.82 * white * (1.0 - 0.38 * smoothstep(0.45, 0.9, m)));
    col = mix(col, c, dc);
    alpha = mix(alpha, 1.0, dc);
  }

  /* white water */
  /* one bubble has no cloud round it */
  let many = F.y * F.y / (F.y + 0.07);
  let fo = (1.0 - exp(-many * 1.6)) * (1.0 - 0.28 * u.grav.w * (1.0 - dark));
  if (fo > 0.003) {
    let w = mix(mix(vec3f(0.62, 0.89, 0.97), vec3f(0.18, 0.56, 0.86), dark), mix(vec3f(0.97, 1.0, 1.0), vec3f(0.88, 0.98, 1.0), dark), smoothstep(0.05, mix(0.85, 1.3, dark), F.y));
    col = mix(col, w, fo * 0.94);
    alpha = mix(alpha, 1.0, fo * 0.94);
  }
  return vec4f(col, alpha);
}

/* A PLACE THAT HAS JUST BEEN BRIGHT HAS HAD ITS TURN. Shaken about, or turned over
   and back, a tank on a white page goes blue, white, blue, white as fast as the
   hand does, and more than three of those in a second can hurt somebody. So a sheet
   of ${HUSH_X} by ${HUSH_Y} spots remembers how often each has gone bright lately, y, half of it
   gone in a second, and whether anybody has stirred the tank in the last two, x.
   Where nobody has, or not much went bright within a hand's breadth, nothing at
   all is changed: the emoji crying, a calm tank, a slap, a throw. Where much did,
   a spot stays about as dark as it is, and brightens when it's its turn again. A
   veil in the water's own colour does that. It has no edges and nothing in it
   moves, so a word or the monitor under it is dimmer for a moment and never drags.
   w: how much light it lets through. z: how bright the spot has been since it last
   went dark, or minus how dark since it last went bright.
   The sheet is as big whatever the window is, so a resized one has nothing to
   forget, and one that comes back from a hidden tab goes on where it was. */
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
/** How much brighter than it was a spot may get and still count as dark. A tenth
 * of all the light there is would be a flash. */
const GIVE = 0.05;
/** What the veil lets through where it's thickest, in the colours of the screen. */
fn mist() -> vec3f { return mix(vec3f(0.0, 0.56, 0.84), vec3f(0.10, 0.34, 0.46), u.paper.w); }
/** The memory of the spot that holds this place on the page. */
fn kept(at: vec2f) -> vec4f {
  let n = vec2f(${HUSH_X}.0, ${HUSH_Y}.0);
  return textureSampleLevel(veil, smp, (vec2f(4.0 * n.x, 0.0) + clamp(at * n, vec2f(0.5), n - 0.5)) / (n * vec2f(5.0, 4.0)), 0.0);
}
/* Sixteen looks at each spot one after another take a graphics card 2 ms, side by
   side a tenth of that. So most of the sheet is looks, four by four to a spot, and
   the spots stand in a strip beside them and go by the looks of the frame before. */
@fragment fn hush(v: VO) -> @location(0) vec4f {
  let n = vec2f(${HUSH_X}.0, ${HUSH_Y}.0);
  let e = 1.0 / n;
  let dt = u.up.w;
  let at = v.uv * vec2f(5.0, 4.0);
  let stirred = max(select(u.grav.w, 1.0, u.tilt.y > -1e8), kept(vec2f(0.5)).x * exp(-dt));
  let spot = at - vec2f(4.0, 0.0);
  if (spot.x < 0.0) {
    if (stirred < 0.1) { return vec4f(0.0); }
    let k = scene(at / 4.0);
    return vec4f(k.rgb + u.paper.rgb * (1.0 - k.a), 1.0);
  }
  if (stirred < 0.1 || spot.y > 1.0) { return vec4f(stirred, 0.0, 0.0, 1.0); }
  let was = kept(spot);
  var c = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    c += 0.25 * textureSampleLevel(veil, smp, (floor(spot * n) * 4.0 + 1.0 + 2.0 * vec2f(f32(i & 1), f32(i >> 1u))) / (n * vec2f(5.0, 4.0)), 0.0);
  }
  if (c.a < 0.9) { return vec4f(stirred, 0.0, 0.0, 1.0); }
  let now = max(dot(lin(c.rgb), LUMA), 1e-3);
  if (was.z == 0.0) { return vec4f(stirred, 0.0, -now, 1.0); }
  /* how much of what's round here has just gone bright, twice counting once */
  var busy = 0.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 2.4;
    let k = kept(spot + vec2f(cos(a), sin(a)) * 115.0 * sqrt((f32(i) + 0.5) / 16.0) / u.size.xy);
    busy += min(k.y, 1.0) / 16.0;
  }
  var thin = was.w;
  for (var i = 0; i < 4; i++) {
    thin += kept(spot + e * vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0) * 0.7).w;
  }
  thin = 1.0 - (1.0 - thin / 5.0) * exp(-dt / 0.15);
  /* on a large part of the page two in a row are free, and the third waits */
  let held = smoothstep(0.1, 0.3, stirred) * smoothstep(0.3, 0.6, busy) * smoothstep(0.4, 0.8, was.y);
  /* a wide tank swings slower, so there it has to remember for longer */
  var turns = was.y * exp(-dt / mix(1.5, 2.4, smoothstep(700.0, 1100.0, u.size.x)));
  /* and where it waits all that glitters is a little dimmer */
  var see = now * min(thin, mix(1.0, 0.72, held));
  var end = was.z;
  if (end < 0.0) {
    see = mix(see, min(see, max(-end + GIVE, 0.35 * (1.0 - u.paper.w))), held);
    if (see > 0.095 - end && -end < 0.8) { turns = min(turns + 1.0, 2.5); end = see; }
    else { end = -max(min(see, -end), 1e-3); }
  } else if (see < end - 0.095 && see < 0.8) { end = -max(see, 1e-3); }
  else { end = max(end, see); }
  return vec4f(stirred, turns, end, clamp(see / now, 0.0, 1.0));
}
/** How thick the veil lies here, 0 to 1. */
fn shroud(at: vec2f) -> f32 {
  let e = 0.5 / vec2f(${HUSH_X}.0, ${HUSH_Y}.0);
  let k = 0.25 * (kept(at + e).w + kept(at - e).w
    + kept(at + vec2f(e.x, -e.y)).w + kept(at + vec2f(-e.x, e.y)).w);
  if (k > 0.995) { return 0.0; }
  let t = enc(vec3f(k, dot(lin(mist()), LUMA), 0.0));
  return min((1.0 - t.x) / (1.0 - t.y), 1.0);
}
@fragment fn paint(v: VO) -> @location(0) vec4f {
  var c = scene(v.uv);
  let k = shroud(v.uv);
  if (k > 0.002) {
    /* over the page itself it can only lie, but the water is seen through it */
    c = vec4f(c.rgb * mix(vec3f(1.0), mist(), k) + mist() * k * (1.0 - c.a), mix(c.a, 1.0, k));
  }
  /* a hair of noise, or the slow fades would show their steps */
  let g = fract(52.9829189 * fract(dot(v.pos.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(c.rgb + g / 255.0 * c.a, c.a);
}`;
