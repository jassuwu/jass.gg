/**
 * THE FLOOD, volume engine, the solver.
 *
 * A PIC/FLIP liquid in a slab of tank behind the glass. Particles carry the
 * water, a staggered grid carries the pressure. The pressure projection is
 * what makes it read as water and not as jelly: it is incompressible every
 * step, where a stiff equation of state only gets there with tiny ones. The
 * slab is a few cells deep, so the grid is small enough to solve properly.
 *
 * The method follows Matthias Müller's Ten Minute Physics no. 18, "How to
 * write a FLIP water simulator" (MIT, https://matthias-research.github.io/),
 * rebuilt for the GPU: scatter through fixed-point atomics, red/black
 * over-relaxation, faces cut by the floating boxes instead of whole cells.
 *
 * Grid units: one cell is 1, y is UP, the floor is y=1 (cell row 0 is the
 * floor itself), z=1 is the page and z=gz-1 is the glass. Height counts from
 * the floor so the iOS URL bar can move the top without touching the water.
 */

export const MAX_BODIES = 32;
export const MAX_STIRS = 8;
export const MAX_SPAWN = 8192;
export const FOAM_N = 16384;
export const MAX_DROPS = 49152;
export const RIP_X = 384;
export const RIP_Z = 144;

/** Everything both the solver and the shaders read. */
export const COMMON = /* wgsl */ `
struct Bod { a: vec4f, b: vec4f, c: vec4f }
struct Sti { a: vec4f, b: vec4f }
struct U {
  dim: vec4u,    // gx gy gz, last z layer a body fills
  vdim: vec4u,   // voxels; w: over-relaxation x 4096
  size: vec4f,   // w h px, dx, tank depth px
  time: vec4f,   // substep dt, clock, seed, how long the light has to change
  grav: vec4f,   // cells/s^2, y up; z: |g|; w: how beaten the water is
  cnt: vec4u,    // bodies, stirs, spawns, capacity
  drain: vec4f,  // x, r in cells, on, tier. Not on: minus how fast water
                 // that is left alone slows down, 1/s
  paper: vec4f,  // rgb, dark
  cam: vec4f,    // tilt, z of the page plane px, canvas px per css px, clean
  rip: vec4f,    // px of ripple skin across and down; how coarse a cell is;
                 // how near the bottom of its draining, 0 to 1
  bod: array<Bod, ${MAX_BODIES}>,
  sti: array<Sti, ${MAX_STIRS}>,
}
const RX = ${RIP_X}u;
const RZ = ${RIP_Z}u;
`;

export const SIM = /* wgsl */ `
${COMMON}
struct P { pos: vec3f, vol: f32, vel: vec3f, air: f32 }
struct S { ou: f32, uu: f32, ov: f32, vv: f32, oc: f32, uc: f32, vc: f32, mask: u32 }
struct F { pos: vec3f, life: f32, vel: vec3f, size: f32 }
struct D { a: vec4f, b: vec4f }
struct Args { gx: u32, gy: u32, gz: u32, n: u32, dv: vec4u, fv: vec4u }

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> parts: array<P>;
@group(0) @binding(2) var<storage, read_write> cnt: array<atomic<u32>, 4>;
@group(0) @binding(3) var<storage, read_write> ga: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read_write> vel: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> old: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> geo: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> cell: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> q: array<f32>;
@group(0) @binding(9) var<storage, read_write> solid: array<S>;
@group(0) @binding(10) var<storage, read> spawns: array<P>;
@group(0) @binding(11) var<storage, read_write> foam: array<F>;
@group(0) @binding(12) var<storage, read_write> va: array<atomic<i32>>;
@group(0) @binding(13) var<storage, read_write> vb: array<f32>;
@group(0) @binding(14) var vout: texture_storage_3d<rgba16float, write>;
@group(0) @binding(15) var<storage, read_write> view: array<vec4f>;
@group(0) @binding(16) var<storage, read_write> imp: array<atomic<i32>>;
@group(0) @binding(17) var<storage, read_write> ripH: array<f32>;
@group(0) @binding(18) var<storage, read_write> ripV: array<f32>;
@group(0) @binding(19) var ripOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(20) var<storage, read_write> dens: array<f32>;
@group(0) @binding(21) var<storage, read_write> args: Args;
@group(0) @binding(22) var<storage, read_write> drops: array<D>;
@group(0) @binding(23) var<storage, read_write> surf: array<f32>;
@group(0) @binding(24) var<storage, read_write> parts2: array<P>;
@group(0) @binding(25) var vin: texture_3d<f32>;
@group(0) @binding(26) var smp: sampler;
@group(0) @binding(27) var<storage, read_write> occ: array<vec2f>;

const FX = 32768.0;
/** Below this a cell is spray: it falls, it does not push. */
const WET = 0.16;

fn I(p: vec3i) -> u32 {
  return u32(p.x) + u.dim.x * (u32(p.y) + u.dim.y * u32(p.z));
}
fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}

/* ---- new water ---- */

@compute @workgroup_size(64)
fn spawn(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.cnt.z) { return; }
  /* in order: neighbours in the array are neighbours in the jet */
  let at = atomicLoad(&cnt[0]) + id.x;
  if (at < u.cnt.w) { parts[at] = spawns[id.x]; }
}
@compute @workgroup_size(1)
fn born() { atomicStore(&cnt[0], min(atomicLoad(&cnt[0]) + u.cnt.z, u.cnt.w)); }

@compute @workgroup_size(1)
fn mkargs() {
  let n = min(atomicLoad(&cnt[0]), u.cnt.w);
  atomicStore(&cnt[0], n);
  args.gx = (n + 63u) / 64u;
  args.gy = 1u;
  args.gz = 1u;
  args.n = n;
  args.dv = vec4u(6u, min(atomicLoad(&cnt[1]), ${MAX_DROPS}u), 0u, 0u);
  args.fv = vec4u(6u, ${FOAM_N}u, 0u, 0u);
}

/** With the plug out the array fills with holes: close them up. */
@compute @workgroup_size(64)
fn pack(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= atomicLoad(&cnt[0])) { return; }
  let p = parts[id.x];
  if (p.vol > 0.0) { parts2[atomicAdd(&cnt[3], 1u)] = p; }
}
@compute @workgroup_size(1)
fn packed() {
  atomicStore(&cnt[0], atomicLoad(&cnt[3]));
  atomicStore(&cnt[3], 0u);
}

/* ---- the boxes, as open fractions of every face ---- */

fn sd(b: Bod, p: vec2f) -> f32 {
  let r = p - b.a.xy;
  let l = vec2f(dot(r, vec2f(b.b.x, -b.b.y)), dot(r, b.b.yx));
  let e = abs(l) - b.a.zw;
  return length(max(e, vec2f(0))) + min(max(e.x, e.y), 0.0);
}
fn bv(b: Bod, p: vec2f) -> vec2f {
  let r = p - b.a.xy;
  return b.b.zw + b.c.x * vec2f(-r.y, r.x);
}

@compute @workgroup_size(8, 8)
fn solids(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.dim.x || id.y >= u.dim.y) { return; }
  let p = vec2f(id.xy);
  var s = S(1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0u);
  var du = 9.0; var dv = 9.0; var dc = 9.0;
  for (var i = 0u; i < u.cnt.x; i++) {
    let b = u.bod[i];
    let pu = p + vec2f(0.0, 0.5);
    let pv = p + vec2f(0.5, 0.0);
    let pc = p + vec2f(0.5, 0.5);
    let a = sd(b, pu); let c = sd(b, pv); let d = sd(b, pc);
    if (a < du) { du = a; s.uu = bv(b, pu).x; }
    if (c < dv) { dv = c; s.vv = bv(b, pv).y; }
    if (d < dc) { dc = d; let w = bv(b, pc); s.uc = w.x; s.vc = w.y; }
    if (d < 1.6) { s.mask |= 1u << i; }
  }
  s.ou = clamp(du + 0.5, 0.0, 1.0);
  s.ov = clamp(dv + 0.5, 0.0, 1.0);
  s.oc = clamp(dc + 0.5, 0.0, 1.0);
  solid[id.x + u.dim.x * id.y] = s;
}

/* ---- particles to grid ---- */

@compute @workgroup_size(256)
fn clear(@builtin(global_invocation_id) id: vec3u) {
  let n = u.dim.x * u.dim.y * u.dim.z * 8u;
  let at = id.x + id.y * 65536u;
  if (at < n) { atomicStore(&ga[at], 0); }
}

fn put(p: vec3f, o: vec3f, c: u32, m: f32, v: f32) {
  let x = p - o;
  let b = floor(x);
  let f = x - b;
  let i = vec3i(b);
  for (var k = 0; k < 2; k++) {
    let wz = select(1.0 - f.z, f.z, k == 1) * m;
    for (var j = 0; j < 2; j++) {
      let wy = select(1.0 - f.y, f.y, j == 1) * wz;
      let at = I(i + vec3i(0, j, k)) * 8u;
      let w1 = wy * f.x;
      let w0 = wy - w1;
      atomicAdd(&ga[at + c], i32(w0 * v * FX));
      atomicAdd(&ga[at + c + 8u], i32(w1 * v * FX));
      if (c < 3u) {
        atomicAdd(&ga[at + c + 3u], i32(w0 * FX));
        atomicAdd(&ga[at + c + 11u], i32(w1 * FX));
      }
    }
  }
}

@compute @workgroup_size(64)
fn p2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= atomicLoad(&cnt[0])) { return; }
  let p = parts[id.x];
  /* above the top of the grid it is only falling */
  if (p.vol <= 0.0 || p.pos.y > f32(u.dim.y) - 1.6) { return; }
  put(p.pos, vec3f(0.0, 0.5, 0.5), 0u, p.vol, p.vel.x);
  put(p.pos, vec3f(0.5, 0.0, 0.5), 1u, p.vol, p.vel.y);
  put(p.pos, vec3f(0.5, 0.5, 0.0), 2u, p.vol, p.vel.z);
  put(p.pos, vec3f(0.5, 0.5, 0.5), 6u, p.vol, 0.125);
}

fn inside(p: vec3i) -> bool {
  return p.x >= 1 && p.y >= 1 && p.z >= 1 &&
    p.x < i32(u.dim.x) - 1 && p.y < i32(u.dim.y) - 1 && p.z < i32(u.dim.z) - 1;
}
fn raw(p: vec3i) -> f32 { return f32(atomicLoad(&ga[I(p) * 8u + 6u])) / FX; }

fn hand(v: vec3f, p: vec3f) -> vec3f {
  var o = v;
  for (var i = 0u; i < u.cnt.y; i++) {
    let s = u.sti[i];
    let ab = s.a.zw - s.a.xy;
    let t = clamp(dot(p.xy - s.a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    var r = vec3f(p.xy - s.a.xy - ab * t, (p.z - 0.5 * f32(u.dim.z)) * 0.55);
    let d = length(r);
    let w = 1.0 - smoothstep(0.35, 1.0, d / s.b.x);
    if (w <= 0.0) { continue; }
    let drag = 1.0 - exp(-u.time.x * 70.0);
    o = mix(o, vec3f(s.b.yz, o.z), w * drag);
    o += r / max(d, 0.4) * s.b.w * 4.5 * w * vec3f(1.0, 1.0, 0.6);
  }
  return o;
}

@compute @workgroup_size(4, 4, 4)
fn gridstart(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.dim.xyz)) { return; }
  let p = vec3i(id);
  let c = I(p);
  let g = c * 8u;
  let m = vec3f(f32(atomicLoad(&ga[g])), f32(atomicLoad(&ga[g + 1u])), f32(atomicLoad(&ga[g + 2u])));
  let w = vec3f(f32(atomicLoad(&ga[g + 3u])), f32(atomicLoad(&ga[g + 4u])), f32(atomicLoad(&ga[g + 5u])));
  let has = w > vec3f(8.0);
  var v = select(vec3f(0), m / max(w, vec3f(1.0)), has);

  /* open share of the three low faces */
  let hi = vec3i(u.dim.xyz) - 1;
  let s = solid[id.x + u.dim.x * id.y];
  let inB = id.z <= u.dim.w;
  var o = vec3f(select(1.0, s.ou, inB), select(1.0, s.ov, inB), select(1.0, s.oc, id.z <= u.dim.w + 1u));
  let ix = p.x >= 1 && p.x < hi.x;
  let iy = p.y >= 1 && p.y < hi.y;
  let iz = p.z >= 1 && p.z < hi.z;
  if (p.x <= 1 || p.x >= hi.x || !iy || !iz) { o.x = 0.0; }
  var hole = 0.0;
  if (u.drain.z > 0.0) { hole = clamp(u.drain.y + 0.5 - abs(f32(p.x) + 0.5 - u.drain.x), 0.0, 1.0); }
  if (p.y == 1) { o.y = hole; }
  if (p.y < 1 || !ix || !iz) { o.y = 0.0; }
  if (p.z <= 1 || p.z >= hi.z || !ix || !iy) { o.z = 0.0; }

  var ok = 0u;
  if ((has.x || o.x < 1.0) && iy && iz && p.x >= 1) { ok |= 1u; }
  if ((has.y || o.y < 1.0) && ix && iz && p.y >= 1) { ok |= 2u; }
  if ((has.z || o.z < 1.0) && ix && iy && p.z >= 1) { ok |= 4u; }
  old[c] = vec4f(v, f32(ok));

  let f = vec3f(p);
  v += u.grav.xyz * vec3f(1.0, 1.0, 0.0) * u.time.x * vec3f(has);
  if (u.drain.z > 0.0 && has.x) {
    /* the floor tips towards the hole, further and further as it empties, or
       the last hand's breadth would just lie there */
    let to = u.drain.x - f.x;
    let tip = (0.04 + 1.1 * u.rip.w) * u.grav.z * exp(-max(f.y - 1.0, 0.0) * 0.3);
    v.x += sign(to) * min(abs(to) * 0.3, 1.0) * tip * u.time.x;
  }
  if (u.cnt.y > 0u) {
    if (has.x) { v.x = hand(v, f + vec3f(0.0, 0.5, 0.5)).x; }
    if (has.y) { v.y = hand(v, f + vec3f(0.5, 0.0, 0.5)).y; }
    if (has.z) { v.z = hand(v, f + vec3f(0.5, 0.5, 0.0)).z; }
  }
  /* what a wall or a box imposes is mixed in by how much of the face it holds */
  var wall = vec3f(0);
  if (ix && iy && iz && inB) { wall = vec3f(select(0.0, s.uu, p.x > 1), select(0.0, s.vv, p.y > 1), 0.0); }
  vel[c] = vec4f(mix(wall, v, o), 0.0);
  geo[c] = vec4f(o, select(1.0, s.oc, inB));

  var r = 0.0;
  if (inside(p)) {
    r = raw(p);
    /* half of what sits against a wall was weighed inside the wall */
    if (p.x == 1) { r += raw(p - vec3i(1, 0, 0)); }
    if (p.x == hi.x - 1) { r += raw(p + vec3i(1, 0, 0)); }
    if (p.y == 1) { r += raw(p - vec3i(0, 1, 0)); }
    if (p.z == 1) { r += raw(p - vec3i(0, 0, 1)); }
    if (p.z == hi.z - 1) { r += raw(p + vec3i(0, 0, 1)); }
  }
  dens[c] = r;
}

fn wet(p: vec3i) -> bool {
  if (!inside(p)) { return false; }
  let c = I(p);
  return dens[c] > WET && geo[c].w > 0.02;
}

@compute @workgroup_size(4, 4, 4)
fn diverge(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.dim.xyz)) { return; }
  let p = vec3i(id);
  let c = I(p);
  if (!wet(p)) { q[c] = 0.0; cell[c] = vec4f(0); return; }
  let X = vec3i(1, 0, 0); let Y = vec3i(0, 1, 0); let Z = vec3i(0, 0, 1);
  let a = geo[c]; let ax = geo[I(p + X)].x; let ay = geo[I(p + Y)].y; let az = geo[I(p + Z)].z;
  let v = vel[c];
  var div = vel[I(p + X)].x - v.x + vel[I(p + Y)].y - v.y + vel[I(p + Z)].z - v.z;
  let sum = a.x + a.y + a.z + ax + ay + az;
  /* squeezed cells ask for room, slack ones deep inside give some back */
  let r = dens[c] / max(a.w, 0.35) - 1.0;
  let deep = wet(p + X) && wet(p - X) && wet(p + Y) && (p.y == 1 || wet(p - Y));
  let ask = select(clamp(r - 0.05, 0.0, 0.8), clamp(r, -0.25, 1.0), deep);
  /* gently: asked for faster than the solver can carry it down a deep tank,
     the answer comes late, overshoots, and a still pool shakes itself apart */
  let ease = 0.09 * clamp((2.0 - f32(u.vdim.w) / 4096.0) / 0.07, 0.4, 1.0);
  div -= clamp(ask * ease / max(u.time.x, 1e-3), -4.0, 11.0);
  cell[c] = vec4f(div, select(0.0, 1.0 / sum, sum > 0.01), 1.0, r);
}

/* ---- pressure ---- */

override RED: u32 = 0u;
@compute @workgroup_size(4, 4, 4)
fn relax(@builtin(global_invocation_id) g: vec3u) {
  let id = vec3u(g.x * 2u + ((g.y + g.z + RED) & 1u), g.y, g.z);
  if (any(id >= u.dim.xyz)) { return; }
  let c = id.x + u.dim.x * (id.y + u.dim.y * id.z);
  let k = cell[c];
  if (k.y <= 0.0) { return; }
  let dy = u.dim.x;
  let dz = u.dim.x * u.dim.y;
  let a = geo[c];
  let s = a.x * q[c - 1u] + geo[c + 1u].x * q[c + 1u] +
          a.y * q[c - dy] + geo[c + dy].y * q[c + dy] +
          a.z * q[c - dz] + geo[c + dz].z * q[c + dz];
  q[c] = mix(q[c], (s - k.x) * k.y, f32(u.vdim.w) / 4096.0);
}

@compute @workgroup_size(4, 4, 4)
fn project(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.dim.xyz) || any(id == vec3u(0u))) { return; }
  let c = id.x + u.dim.x * (id.y + u.dim.y * id.z);
  let dy = u.dim.x;
  let dz = u.dim.x * u.dim.y;
  let o = geo[c].xyz;
  let here = cell[c].z;
  let near = vec3f(cell[c - 1u].z, cell[c - dy].z, cell[c - dz].z);
  let grad = q[c] - vec3f(q[c - 1u], q[c - dy], q[c - dz]);
  let on = vec3f((near + here) > vec3f(0.5));
  vel[c] = vec4f(vel[c].xyz - grad * o * on, 0.0);
}

/* ---- grid to particles ---- */

fn rho(p: vec3f) -> f32 {
  let x = clamp(p, vec3f(1.0), vec3f(u.dim.xyz) - 1.01) - 0.5;
  let b = floor(x); let f = x - b; let i = vec3i(b);
  var s = 0.0; var ww = 0.0;
  for (var n = 0; n < 8; n++) {
    let d = vec3i(n & 1, (n >> 1u) & 1, n >> 2u);
    let at = i + d;
    if (!inside(at)) { continue; }
    let w3 = select(1.0 - f, f, d == vec3i(1));
    let w = w3.x * w3.y * w3.z;
    s += w * dens[I(at)];
    ww += w;
  }
  return s / max(ww, 0.05);
}

struct G { now: vec3f, was: vec3f }
fn gather(p: vec3f, o: vec3f, c: u32, bit: u32) -> vec2f {
  let x = p - o;
  let b = floor(x); let f = x - b; let i = vec3i(b);
  var s = vec2f(0); var ww = 0.0;
  for (var n = 0; n < 8; n++) {
    let d = vec3i(n & 1, (n >> 1u) & 1, n >> 2u);
    let at = I(i + d);
    let k = old[at];
    if ((u32(k.w) & bit) == 0u) { continue; }
    let w3 = select(1.0 - f, f, d == vec3i(1));
    let w = w3.x * w3.y * w3.z;
    s += w * vec2f(vel[at][c], k[c]);
    ww += w;
  }
  return s / max(ww, 1e-4);
}
fn grid(p: vec3f) -> G {
  let a = gather(p, vec3f(0.0, 0.5, 0.5), 0u, 1u);
  let b = gather(p, vec3f(0.5, 0.0, 0.5), 1u, 2u);
  let c = gather(p, vec3f(0.5, 0.5, 0.0), 2u, 4u);
  return G(vec3f(a.x, b.x, c.x), vec3f(a.y, b.y, c.y));
}

fn froth(p: vec3f, v: vec3f, seed: u32, life: f32, size: f32) {
  let at = atomicAdd(&cnt[2], 1u) % ${FOAM_N}u;
  let r = vec3f(hash(seed), hash(seed + 7u), hash(seed + 13u)) - 0.5;
  foam[at] = F(p + r * 0.7, life * (0.6 + 0.8 * hash(seed + 19u)), v + r * (3.0 + 0.25 * length(v)), size * (0.32 + 1.5 * pow(hash(seed + 23u), 3.0)));
}

@compute @workgroup_size(64)
fn g2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= atomicLoad(&cnt[0])) { return; }
  var p = parts[id.x];
  if (p.vol <= 0.0) { return; }
  let dt = u.time.x;
  let hi = vec3f(u.dim.xyz) - 1.0;
  let seed = id.x * 1664525u + u32(u.time.z * 65536.0) * 1013904223u;
  /* speeds below were tuned at 17px a cell */
  let un = u.rip.z;
  var move_ = p.vel;
  var r = 0.0;
  if (p.pos.y > f32(u.dim.y) - 1.6) {
    p.vel += u.grav.xyz * vec3f(1.0, 1.0, 0.0) * dt;
    move_ = p.vel;
    p.air += dt;
  } else {
    r = rho(p.pos);
    let g = grid(p.pos);
    /* a jet in flight is packed enough to pass for a pool, and the pressure
       would pleat it at every cell: it flies free until it hits something */
    let rel = length(p.vel - g.was);
    let jet = (1.0 - smoothstep(0.2, 0.9, p.vol)) * smoothstep(14.0, 34.0, length(p.vel) * un) * (1.0 - smoothstep(9.0, 22.0, rel * un));
    let lo = mix(0.12, 0.3, jet);
    let body = smoothstep(lo, lo + 0.33, r);
    /* spray is ballistic; water keeps nearly all of its own swirl */
    let keep = mix(1.0, pow(0.97, dt * 120.0), body);
    p.vel = mix(g.now, p.vel + g.now - g.was, keep) * (1.0 - body * max(0.0, -u.drain.z) * dt);
    move_ = mix(p.vel, g.now, body);
    let sp = length(p.vel);
    if (r > mix(0.4, lo + 0.2, jet)) {
      if (p.air > 0.05) {
        /* it was flying and now it is home: a ring, and some white */
        let rx = u32(clamp((p.pos.x - 1.0) * u.size.z / u.rip.x, 0.0, 0.999) * f32(RX));
        let rz = u32(clamp(((p.pos.z - 1.0) * u.size.z * 2.5 + 60.0 * hash(seed + 3u)) / u.rip.y, 0.0, 0.999) * f32(RZ));
        atomicAdd(&imp[rx + RX * rz], i32(clamp(p.vel.y * un, -80.0, 20.0) * un * un * sqrt(p.vol) * 200.0));
        if (hash(seed + 1u) < clamp((sp * un - 12.0) * 0.014, 0.0, 0.75) * un * un * sqrt(p.vol)) { froth(p.pos, p.vel * 0.45, seed, 0.75, 1.0); }
      }
      p.air = 0.0;
    } else { p.air += dt; }
    /* white water: where neighbours disagree, near the air, at speed */
    if (r < 0.95 && r > 0.1) {
      /* the tank makes white water; a jet in the air sheds hardly any */
      let chance = clamp((rel * un - 7.0) * 0.06, 0.0, 1.0) * clamp((sp * un - 14.0) * 0.035, 0.0, 1.0) * un * un * p.vol;
      if (hash(seed + 5u) < chance * dt * mix(9.0, 42.0, smoothstep(0.25, 0.6, r))) { froth(p.pos, p.vel, seed, 0.8, 0.85); }
    }
    /* a tear is let out thin and takes its full room once it lands */
    let slow = 1.0 - smoothstep(vec2f(5.0, 14.0), vec2f(14.0, 34.0), vec2f(sp * un));
    var swell = max(slow.x * step(0.3, r), slow.y * smoothstep(0.55, 0.75, r));
    if (p.pos.y < 1.35 || r > 0.93) { swell = 1.0; }
    if (p.vol < 1.0 && swell > 0.0 && u.drain.z <= 0.0) {
      let was = p.vol;
      p.vol = min(1.0, p.vol + dt * (0.25 + 2.2 * p.vol) * swell);
      /* it grows out of nothing, so it must not bring speed along with it */
      p.vel *= was / p.vol;
    }
  }
  /* and what never makes it to the hole soaks away */
  if (u.rip.w > 0.0) {
    let low = 1.0 - smoothstep(1.5, 4.0, p.pos.y);
    if (hash(seed + 61u) < dt * u.rip.w * u.rip.w * (0.2 + 0.8 * low)) { p.vol = 0.0; p.pos.y = 0.5; parts[id.x] = p; return; }
  }
  /* a slap throws what lies on top; the pressure would only ever swell it */
  if (u.cnt.y > 0u && p.air <= 0.0 && r < 0.985) {
    for (var i = 0u; i < u.cnt.y; i++) {
      let s = u.sti[i];
      if (s.b.w <= 0.0) { continue; }
      let c = (p.pos.xy - s.a.xy) / s.b.x;
      let k = 1.0 - smoothstep(0.9, 1.9, length(c));
      if (k <= 0.0) { continue; }
      let j = vec3f(hash(seed + 41u), hash(seed + 43u), hash(seed + 47u));
      /* a crown: the rim goes out, the middle goes up, both raggedly */
      let ring = smoothstep(0.1, 0.8, abs(c.x));
      p.vel += vec3f(sign(c.x) * ring * (0.5 + 0.7 * j.y), 0.7 + 0.7 * ring + 1.2 * j.x * j.x, (j.z - 0.5) * 0.8) * s.b.w * k * (1.35 - 0.6 * smoothstep(0.7, 0.98, r));
      if (j.y > 1.0 - 0.55 * min(un * un, 1.0) * smoothstep(6.0, 40.0, s.b.w * un)) { froth(p.pos, p.vel * (0.7 + 0.5 * j.z), seed, 1.0, 1.1); }
    }
  }
  let sp = length(p.vel);
  let cap = 230.0 / min(un, 1.0);
  if (sp > cap) { p.vel *= cap / sp; }
  move_ *= min(1.0, cap / max(length(move_), 1.0));
  p.pos += move_ * dt;

  /* the boxes */
  let ci = clamp(vec2i(p.pos.xy), vec2i(0), vec2i(u.dim.xy) - 1);
  var mask = solid[u32(ci.x) + u.dim.x * u32(ci.y)].mask;
  if (p.pos.z < f32(u.dim.w) + 1.0) {
    for (var n = 0; n < 6 && mask != 0u; n++) {
      let i = firstTrailingBit(mask);
      mask &= mask - 1u;
      let b = u.bod[i];
      let d = sd(b, p.pos.xy) - 0.12;
      if (d >= 0.0) { continue; }
      let e = 0.05;
      var nn = vec2f(sd(b, p.pos.xy + vec2f(e, 0.0)) - sd(b, p.pos.xy - vec2f(e, 0.0)),
                     sd(b, p.pos.xy + vec2f(0.0, e)) - sd(b, p.pos.xy - vec2f(0.0, e)));
      nn = nn / max(length(nn), 1e-4);
      p.pos = vec3f(p.pos.xy - nn * d, p.pos.z);
      let vn = dot(p.vel.xy - bv(b, p.pos.xy), nn);
      if (vn < 0.0) { p.vel = vec3f(p.vel.xy - nn * vn * 1.15, p.vel.z); }
      /* a thin layer on top of a box does not sit there: it runs to the low
         side, or the near one if there is no low side */
      if (r < 0.75 && nn.y > 0.6) {
        let l = p.pos.xy - b.a.xy;
        let tt = vec2f(nn.y, -nn.x);
        let way = select(sign(dot(l, tt)), -sign(tt.y), abs(tt.y) > 0.03);
        let on = dot(p.vel.xy - bv(b, p.pos.xy), tt);
        p.vel += vec3f(tt * (way * u.grav.z * 0.16 * dt - on * (1.0 - exp(-dt * 1.2))), 0.0);
      }
    }
  }
  /* the tank */
  let e = 0.03 + 0.05 * hash(id.x);
  if (p.pos.x < 1.0 + e) { p.pos.x = 1.0 + e; p.vel.x = max(p.vel.x, 0.0); }
  if (p.pos.x > hi.x - e) { p.pos.x = hi.x - e; p.vel.x = min(p.vel.x, 0.0); }
  if (p.pos.z < 1.0 + e) { p.pos.z = 1.0 + e; p.vel.z = max(p.vel.z, 0.0); }
  if (p.pos.z > hi.z - e) { p.pos.z = hi.z - e; p.vel.z = min(p.vel.z, 0.0); }
  if (p.pos.y < 1.0 + e) {
    if (u.drain.z > 0.0 && abs(p.pos.x - u.drain.x) < u.drain.y) { p.vol = 0.0; p.pos.y = 0.5; }
    else {
      p.pos.y = 1.0 + e;
      /* a drop on a hard dry floor breaks sideways */
      if (p.vel.y * un < -14.0 && r < 0.3) {
        let k = -p.vel.y;
        let th = 6.2832 * hash(seed + 31u);
        p.vel = vec3f(p.vel.x + cos(th) * k * 0.3, k * 0.22 * hash(seed + 37u), p.vel.z + sin(th) * k * 0.2);
      } else { p.vel.y = max(p.vel.y, 0.0); }
      if (r < 0.3) { p.vel = vec3f(p.vel.x * exp(-dt * 3.0), p.vel.y, p.vel.z * exp(-dt * 3.0)); }
    }
  }
  parts[id.x] = p;
}

/* ---- white water ---- */

@compute @workgroup_size(64)
fn froths(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${FOAM_N}u) { return; }
  var f = foam[id.x];
  if (f.life <= 0.0) { return; }
  let dt = u.time.x;
  let hi = vec3f(u.dim.xyz) - 1.0;
  var r = 0.0;
  if (f.pos.y < f32(u.dim.y) - 1.7) { r = rho(f.pos); }
  if (r < 0.28) {
    f.vel += u.grav.xyz * vec3f(1.0, 1.0, 0.0) * dt;
    f.vel *= exp(-dt * 0.7);
    f.life -= dt * 0.7;
  } else {
    let g = grid(f.pos).now;
    /* under water it is a bubble and wants up */
    let up = -u.grav.xyz / max(u.grav.z, 1.0) * vec3f(1.0, 1.0, 0.0) * (7.0 + 5.0 * f.size) / u.rip.z * smoothstep(0.55, 0.9, r);
    f.vel = mix(f.vel, g + up, 1.0 - exp(-dt * 14.0));
    f.life -= dt * mix(0.95, 0.55, smoothstep(0.6, 0.95, r));
  }
  f.pos += f.vel * dt;
  if (f.pos.x < 1.05 || f.pos.x > hi.x - 0.05) { f.vel.x *= -0.4; }
  f.pos = clamp(f.pos, vec3f(1.05), vec3f(hi.x - 0.05, 400.0, hi.z - 0.05));
  foam[id.x] = f;
}

/* ---- what the CPU gets to see ---- */

@compute @workgroup_size(8, 8)
fn look(@builtin(global_invocation_id) id: vec3u) {
  let cols = u.dim.x - 2u;
  let rows = u32(ceil(u.size.y / u.size.z));
  if (id.x >= cols || id.y >= rows) { return; }
  /* rows count down from the top of the page, the grid up from the floor */
  let y = (u.size.y - (f32(id.y) + 0.5) * u.size.z) / u.size.z + 1.0 - 0.5;
  let j0 = i32(floor(y));
  let fy = y - f32(j0);
  var s = vec4f(0);
  var ww = 0.0;
  for (var j = 0; j < 2; j++) {
    let yy = clamp(j0 + j, 1, i32(u.dim.y) - 2);
    let wy = select(1.0 - fy, fy, j == 1);
    for (var k = 1; k < i32(u.dim.z) - 1; k++) {
      let c = I(vec3i(i32(id.x) + 1, yy, k));
      let d = min(dens[c], 1.0);
      let v = 0.5 * (vel[c].xy + vec2f(vel[c + 1u].x, vel[c + u.dim.x].y));
      s += vec4f(d, v * d, geo[c].w) * wy;
      ww += wy * d;
    }
  }
  let n = f32(u.dim.z) - 2.0;
  view[id.x + id.y * cols] = vec4f(s.x / n, s.y / max(ww, 0.2) * u.size.z, -s.z / max(ww, 0.2) * u.size.z, s.w / n);
}

/* ---- the body of water, as a smooth field of half cells ---- */

fn V(p: vec3i) -> u32 {
  let c = vec3u(clamp(p, vec3i(0), vec3i(u.vdim.xyz) - 1));
  return c.x + u.vdim.x * (c.y + u.vdim.y * c.z);
}
@compute @workgroup_size(256)
fn vclear(@builtin(global_invocation_id) id: vec3u) {
  let at = id.x + id.y * 65536u;
  if (at < u.vdim.x * u.vdim.y * u.vdim.z) { atomicStore(&va[at], 0); }
}
@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= atomicLoad(&cnt[0])) { return; }
  let p = parts[id.x];
  if (p.vol <= 0.0 || p.pos.y > f32(u.dim.y) - 1.2) { return; }
  let x = (p.pos - 1.0) * 2.0 - 0.5;
  let b = floor(x); let f = x - b; let i = vec3i(b);
  for (var n = 0; n < 8; n++) {
    let d = vec3i(n & 1, (n >> 1u) & 1, n >> 2u);
    let w3 = select(1.0 - f, f, d == vec3i(1));
    atomicAdd(&va[V(i + d)], i32(w3.x * w3.y * w3.z * p.vol * 4096.0));
  }
}
fn open(p: vec3i) -> f32 {
  let c = clamp(p, vec3i(0), vec3i(u.vdim.xyz) - 1) / 2 + 1;
  if (u32(c.z) > u.dim.w) { return 1.0; }
  return smoothstep(0.1, 0.6, solid[u32(c.x) + u.dim.x * u32(c.y)].oc);
}
@compute @workgroup_size(4, 4, 4)
fn blur1(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.vdim.xyz)) { return; }
  let p = vec3i(id);
  var s = 0.0;
  var ww = 0.0;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let w = f32((2 - abs(i)) * (2 - abs(j)) * (2 - abs(k))) * open(p + vec3i(i, j, k));
    s += w * min(f32(atomicLoad(&va[V(p + vec3i(i, j, k))])) / 4096.0, 1.6);
    ww += w;
  } } }
  /* a full tank is full: flatten what is only the grain of the particles.
     A box holds no water but the water does not taper off beside it either */
  vb[V(p)] = min(s / max(ww, 1.0), 1.05);
}
@compute @workgroup_size(4, 4, 4)
fn blur2(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.vdim.xyz)) { return; }
  let p = vec3i(id);
  var s = 0.0;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let w = f32((2 - abs(i)) * (2 - abs(j)) * (2 - abs(k)));
    s += w * vb[V(p + vec3i(i, j, k))];
  } } }
  let c = I(vec3i(id / 2u) + 1);
  let v = vel[c].xyz * u.size.z;
  textureStore(vout, p, vec4f(s / 64.0, v));
}

/** Height of the water over each column, px from the floor. */
@compute @workgroup_size(64)
fn skyline(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.vdim.x) { return; }
  var y = 0.0;
  for (var j = 0; j < i32(u.vdim.y); j++) {
    var s = 0.0;
    /* along the glass, where no box ever interrupts it */
    for (var k = i32(u.vdim.z) - 3; k < i32(u.vdim.z); k++) { s += vb[V(vec3i(i32(id.x), j, k))]; }
    s /= 3.0;
    if (s < 0.3) { break; }
    y = f32(j) + min(s, 1.0);
  }
  surf[id.x] = mix(surf[id.x], y * u.size.z * 0.5, 0.25);
}

/** The same line with the grain ironed out, in the second half. */
@compute @workgroup_size(64)
fn iron(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.vdim.x) { return; }
  var s = 0.0;
  for (var k = -4; k <= 4; k++) {
    s += (5.0 - abs(f32(k))) * surf[clamp(i32(id.x) + k, 0, i32(u.vdim.x) - 1)];
  }
  surf[id.x + u.vdim.x] = s / 25.0;
}

/** The least and the most water a ray through this patch of screen can meet.
 * Most of a tank is plainly full or plainly empty, and need not be marched. */
@compute @workgroup_size(8, 8)
fn scout(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.vdim.x || id.y >= u.vdim.y) { return; }
  let e = u.size.z * 0.5;
  var lo = 9.0; var hi = 0.0;
  for (var k = 0; k < i32(u.vdim.z); k++) {
    let up = ((f32(k) + 0.5) * e - u.cam.y) * u.cam.x / e;
    let j0 = i32(floor(up)) - 1;
    for (var j = j0; j <= j0 + 3; j++) { for (var i = -2; i <= 2; i++) {
      let r = vb[V(vec3i(i32(id.x) + i, i32(id.y) + j, k))];
      lo = min(lo, r); hi = max(hi, r);
    } }
  }
  occ[id.x + u.vdim.x * id.y] = vec2f(lo, hi);
}

/** Everything too thin for that field is drawn as drops instead. */
@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= atomicLoad(&cnt[0])) { return; }
  let p = parts[id.x];
  if (p.vol <= 0.0) { return; }
  let t = (p.pos - 1.0) * 2.0 / vec3f(u.vdim.xyz);
  var r = 0.0;
  if (t.y < 1.0) { r = textureSampleLevel(vin, smp, t, 0.0).x; }
  let w = 1.0 - smoothstep(0.24, 0.46, r);
  if (w < 0.02) { return; }
  let at = atomicAdd(&cnt[1], 1u);
  if (at >= ${MAX_DROPS}u) { return; }
  var rad = max(1.5, 0.33 * pow(p.vol, 0.3333) * u.size.z) * mix(1.12, 0.7 + 0.6 * hash(id.x), step(0.95, p.vol));
  var c = p.pos;
  let sp = length(p.vel.xy) * u.size.z;
  var ax = p.vel.xy / max(length(p.vel.xy), 1e-3) * min(sp * 0.0085, rad * 4.0) / u.size.z;
  /* tears leave the eye in single file, so the next one along is the next bit
     of the same jet: draw the thread between them and not two grains of rice */
  if (p.vol < 0.95 && p.air > 0.0 && id.x + 1u < atomicLoad(&cnt[0])) {
    let k = parts[id.x + 1u];
    let to = k.pos - p.pos;
    /* a long link that lies across the flight is a thorn, not a thread */
    let far = length(to.xy) * u.size.z;
    let with_ = abs(dot(to.xy, p.vel.xy)) / max(length(to.xy) * length(p.vel.xy), 1e-4);
    if (k.vol > 0.0 && k.vol < 0.95 && k.air > 0.0 && far < mix(9.0, 60.0, smoothstep(0.45, 0.8, with_)) && length(k.vel - p.vel) * u.size.z < 260.0) {
      c += to * 0.5;
      ax = to.xy * 0.5;
      /* a thread of water necks as it goes and at last is a row of drops */
      let beat = sin(f32(id.x) * 0.31) + 0.5 * sin(f32(id.x) * 0.113 + 1.7);
      rad *= 1.0 + 0.55 * smoothstep(0.35, 1.0, p.air) * beat;
    } else if (id.x > 0u) {
      /* the last of a frame's worth: the next one is somewhere behind it and
         the array does not say where, so reach back for it */
      let j = parts[id.x - 1u];
      let end = j.air > 0.0 && length((j.pos - p.pos).xy) * u.size.z < 16.0 && length(j.vel - p.vel) * u.size.z < 260.0;
      if (end) { ax = p.vel.xy * 0.0042; c -= vec3f(ax, 0.0) * 0.8; } else { ax *= 0.3; }
    }
  }
  /* what clings to a box is a film, not a row of beads: lay each grain flat
     along the side it is on, long and thin, and they run together */
  let ci = clamp(vec2i(p.pos.xy), vec2i(0), vec2i(u.dim.xy) - 1);
  var mask = solid[u32(ci.x) + u.dim.x * u32(ci.y)].mask;
  if (p.pos.z < f32(u.dim.w) + 1.0) {
    for (var n = 0; n < 4 && mask != 0u; n++) {
      let b = u.bod[firstTrailingBit(mask)];
      mask &= mask - 1u;
      let s = sd(b, p.pos.xy);
      if (s > 1.2 || min(b.a.z, b.a.w) < 0.8) { continue; }
      let q = p.pos.xy - b.a.xy;
      let l = vec2f(dot(q, vec2f(b.b.x, -b.b.y)), dot(q, b.b.yx));
      let side = abs(l) - b.a.zw;
      let flat_ = 1.0 - smoothstep(0.65, 1.2, s);
      let lie = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), side.y > side.x);
      let t = vec2f(b.b.x * lie.x - b.b.y * lie.y, b.b.y * lie.x + b.b.x * lie.y);
      let up = select(vec2f(sign(l.x), 0.0), vec2f(0.0, sign(l.y)), side.y > side.x);
      let nn = vec2f(b.b.x * up.x - b.b.y * up.y, b.b.y * up.x + b.b.x * up.y);
      /* thicker here than there, or it is a glass rod; and thinner down a side */
      let swell = 0.5 + 0.5 * sin(dot(l, lie) * u.size.z * 0.055 + 2.0 * sin(dot(l, lie) * u.size.z * 0.021));
      let thin = (1.5 + 1.5 * swell + 0.6 * hash(id.x + 9u) + 1.6 * smoothstep(0.4, 1.0, s)) * mix(0.62, 1.0, lie.x);
      rad = mix(rad, thin, flat_);
      ax = mix(ax, t * (8.0 + 7.0 * hash(id.x + 5u)) / u.size.z, flat_);
      /* and all of it in the plane of the picture: seen from above, grains at
         different depths would lie as separate rows along one edge */
      c = vec3f(c.xy - nn * (s - thin * 0.7 / u.size.z) * flat_, mix(c.z, u.cam.y / u.size.z + 1.0, flat_));
      break;
    }
  }
  drops[at] = D(vec4f((c.x - 1.0) * u.size.z, u.size.y - (c.y - 1.0) * u.size.z, (c.z - 1.0) * u.size.z, rad),
                vec4f(ax.x * u.size.z, -ax.y * u.size.z, w, p.air));
}

/* ---- ripples: a fine skin of waves the light is bent through ---- */

fn R(x: i32, z: i32) -> u32 {
  return u32(clamp(x, 0, i32(RX) - 1)) + RX * u32(clamp(z, 0, i32(RZ) - 1));
}
@compute @workgroup_size(8, 8)
fn ripA(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= RX || id.y >= RZ) { return; }
  let x = i32(id.x); let z = i32(id.y);
  let c = R(x, z);
  let h = ripH[c];
  let avg = 0.25 * (ripH[R(x - 1, z)] + ripH[R(x + 1, z)] + ripH[R(x, z - 1)] + ripH[R(x, z + 1)]);
  var hit = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    hit += f32(atomicLoad(&imp[R(x + i, z + j)])) * f32((2 - abs(i)) * (2 - abs(j)));
  } }
  ripV[c] = clamp((ripV[c] + (avg - h) * 1.1) * 0.991 + clamp(hit / 200.0 * 0.0035, -1.6, 0.8), -6.0, 6.0);
}
@compute @workgroup_size(8, 8)
fn ripB(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= RX || id.y >= RZ) { return; }
  let c = R(i32(id.x), i32(id.y));
  ripH[c] = clamp(ripH[c] * 0.9995 + ripV[c], -14.0, 14.0);
  atomicStore(&imp[c], 0);
}
@compute @workgroup_size(8, 8)
fn ripC(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= RX || id.y >= RZ) { return; }
  let x = i32(id.x); let z = i32(id.y);
  let s = u.rip.xy / vec2f(f32(RX), f32(RZ));
  let g = vec2f(ripH[R(x + 1, z)] - ripH[R(x - 1, z)], ripH[R(x, z + 1)] - ripH[R(x, z - 1)]) / (2.0 * s);
  /* water is never quite still: six slow swells under everything */
  let p = (vec2f(id.xy) + 0.5) * s;
  var a = vec2f(0);
  let t = u.time.y;
  for (var i = 0; i < 9; i++) {
    let k = f32(i);
    let th = k * 2.399 + 0.4;
    let L = 30.0 + 17.0 * k;
    let d = vec2f(cos(th), sin(th));
    let w = 6.2832 / L;
    a += d * cos(dot(d, p) * w + t * sqrt(w * 240.0) * 0.55 + 1.5 * sin(dot(p, d.yx) * 0.013 + t * 0.3 + k)) * (0.017 + 0.0022 * k);
  }
  textureStore(ripOut, vec2i(x, z), vec4f(g + a, ripH[R(x, z)], abs(ripV[R(x, z)])));
}
`;
