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

import { DIMPLE, SHEET } from "./volume-skin";

export const MAX_BODIES = 32;
export const MAX_STIRS = 8;
export const MAX_SPAWN = 8192;
/** Slots for foam and bubbles. They live until they surface, so a deep tank
 * holds a lot of them. */
export const POOL = { desk: 24576, phone: 8192 } as const;
export const MAX_DROPS = 49152;
export const RIP_X = 384;
export const RIP_Z = 144;

/** Everything both the solver and the shaders read. */
export const COMMON = /* wgsl */ `
/* c.y 1: only its top still holds water */
struct Bod { a: vec4f, b: vec4f, c: vec4f }
struct Sti { a: vec4f, b: vec4f }
struct U {
  dim: vec4u,    // gx gy gz, last z layer a body fills
  vdim: vec4u,   // voxels; w: over-relaxation x 4096
  size: vec4f,   // w h px, dx, tank depth px
  time: vec4f,   // substep dt, clock, seed, how long the light has to change
  grav: vec4f,   // cells/s^2, y up; z: |g|, all three ways; w: how beaten the
                 // water is
  cnt: vec4u,    // bodies, stirs, spawns, capacity
  drain: vec4f,  // x, r in cells, on, tier. Not on: minus how fast water
                 // that is left alone slows down, 1/s
  paper: vec4f,  // rgb, dark
  cam: vec4f,    // tilt, z of the page plane px, canvas px per css px, clean
  rip: vec4f,    // px of ripple skin across and down; how coarse a cell is;
                 // how near the bottom of its draining, 0 to 1
  tilt: vec4f,   // gravity towards the glass, cells/s^2; the lowest pressure
                 // allowed, cells/s; how far the lid is open, for when there is
                 // a lid: water over the top is gone until gravity brings it
                 // back; how flat the tank lies, 0 to 1
  kick: vec4f,   // cells/s to gain this substep, y up; a seed for each throw
  up: vec4f,     // against gravity, in the glass, y up, length 1; how much of
                 // gravity lies in the glass, 0 to 1; how long this frame is,
                 // s. The first three and how flat the tank lies follow grav a
                 // quarter of a second late
  skin: vec4f,   // the small waves: px a cell, cells across, cells deep; how
                 // strong gravity is for them, 0 to 1
  bod: array<Bod, ${MAX_BODIES}>,
  sti: array<Sti, ${MAX_STIRS}>,
}
/** Water too thin for the field, or a tear still hanging on.
 * a: middle, px, y down, z from the page; radius, px.
 * b: half its streak, px, y down; how much of it there is, 0 to 1; seconds
 * since it left the water. */
struct Drop { a: vec4f, b: vec4f }
/** Air in water, or water in air, in cells. Dead at life 0. \`size\` is 1 for an
 * ordinary one, 2.5 px in radius. */
struct Foam { pos: vec3f, life: f32, vel: vec3f, size: f32 }
const RX = ${RIP_X}u;
const RZ = ${RIP_Z}u;
/** The field is water above this. */
const ISO = 0.42;

/** The one ruler for the waterline, the light and the small waves, whichever
 * way the tank is held: px across gravity from its middle, and px in from the
 * page. s is a place on screen. */
fn along(s: vec2f, z: f32) -> vec2f {
  let c = s - 0.5 * u.size.xy;
  return vec2f(c.x * u.up.y + c.y * u.up.x, z);
}
`;

export const SIM = /* wgsl */ `
${COMMON}
/** air: s in the air, 0 in the water, and below 0 how long it has been lying on
 * something dry. */
struct P { pos: vec3f, vol: f32, vel: vec3f, air: f32 }
struct S { ou: f32, uu: f32, ov: f32, vv: f32, oc: f32, uc: f32, vc: f32, mask: u32 }
struct Args { gx: u32, gy: u32, gz: u32, n: u32, dv: vec4u, fv: vec4u }

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> parts: array<P>;
@group(0) @binding(2) var<storage, read_write> cnt: array<atomic<u32>, 8>;
@group(0) @binding(3) var<storage, read_write> ga: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read_write> vel: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> old: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> geo: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> cell: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> q: array<f32>;
@group(0) @binding(9) var<storage, read_write> solid: array<S>;
@group(0) @binding(10) var<storage, read> spawns: array<P>;
@group(0) @binding(11) var<storage, read_write> foam: array<Foam>;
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
@group(0) @binding(22) var<storage, read_write> drops: array<Drop>;
@group(0) @binding(24) var<storage, read_write> parts2: array<P>;
@group(0) @binding(25) var vin: texture_3d<f32>;
@group(0) @binding(26) var smp: sampler;
@group(0) @binding(27) var<storage, read_write> occ: array<vec2f>;
@group(0) @binding(28) var<storage, read_write> plumbed: array<f32>;
@group(0) @binding(29) var<storage, read_write> fathoms: array<vec4f>;
@group(0) @binding(30) var deepOut: texture_storage_2d<rgba16float, write>;

/* cnt: particles, drops, foam so far, what is left after a pack, and four to
   spare */
/* POOL, how many slots of foam this machine gets, comes from the engine, as a
   plain constant. As an override it would be handed to passes that never read
   it, and Safari 26 refuses to build those: no iPhone would get this water */
${DIMPLE}
const FX = 32768.0;
/** Below this a cell is spray: it falls, it does not push. */
const WET = 0.16;

fn I(p: vec3i) -> u32 {
  return u32(p.x) + u.dim.x * (u32(p.y) + u.dim.y * u32(p.z));
}
/** Gravity in the tank: z towards the glass, where a phone's face is. */
fn down() -> vec3f { return vec3f(u.grav.xy, u.tilt.x); }
/** Height of the window's own top. Leaning far enough to pour, the tank has a
 * lid there. By \`up\`, which a shake doesn't swing. */
fn brim() -> f32 { return u.size.y / u.size.z + 1.0; }
fn over() -> bool { return u.up.y * u.up.z < 0.8; }
/** The face that lid closes. The row under it may be cut, but never to less
 * than a third of a cell. */
fn lid() -> i32 { return i32(ceil(brim() - 0.35)); }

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
  args.fv = vec4u(6u, POOL, 0u, 0u);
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
    if (b.c.y > 0.5) { if (d < 1.6) { s.mask |= 1u << i; } continue; }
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

/** On its way from an eye, or thrown up by what came from one: thinned, and in
 * the air. It is nobody's pool. A jet is packed as tight as one, and with a
 * pressure of its own would burst high up wherever faster water met slower. */
fn flies(p: P) -> bool { return p.vol < 0.95 && p.air > 0.0; }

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
  put(p.pos, vec3f(0.5, 0.5, 0.5), select(6u, 7u, flies(p)), p.vol, 0.125);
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

/** A throw comes up in fingers about a hand's breadth apart, not as one block. */
fn ragged(p: vec2f) -> f32 {
  let x = p * u.size.z / 90.0 + u.kick.w * 61.0;
  let b = vec2u(floor(x)); let f = smoothstep(vec2f(0.0), vec2f(1.0), fract(x));
  let k = b.x + b.y * 57u;
  let n = mix(mix(hash(k), hash(k + 1u), f.x), mix(hash(k + 57u), hash(k + 58u), f.x), f.y);
  return 0.7 + 0.6 * n;
}

/** What a throw gives the water here. No air gets in under it, so what lies on
 * the floor stays there and the top goes furthest: thrown all at once, it left a
 * hole along the floor as long as the tank. The rest of it stretches, half water
 * and half air, and goes up the whole page on a phone. */
fn thrown(p: vec2f) -> vec3f {
  let up = u.up.xy;
  let half = 0.5 * u.size.xy / u.size.z;
  let high = dot(p - 1.0 - half, up) + dot(half, abs(up));
  let deep = u.cam.w * half.x / dot(half, abs(vec2f(up.y, up.x))) / u.size.z;
  let most = mix(1.6, 1.4, smoothstep(450.0, 750.0, min(u.size.x, u.size.y)));
  let rise = max(dot(u.kick.xy, up), 0.0) * (most * sqrt(clamp(high / max(deep, 1.0), 0.0, 1.1)) - 1.0);
  return (u.kick.xyz + vec3f(up * rise, 0.0)) * ragged(p);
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
  if (over() && p.y == lid()) { o.y = u.tilt.z; }
  if (p.z <= 1 || p.z >= hi.z || !ix || !iy) { o.z = 0.0; }

  var ok = 0u;
  if ((has.x || o.x < 1.0) && iy && iz && p.x >= 1) { ok |= 1u; }
  if ((has.y || o.y < 1.0) && ix && iz && p.y >= 1) { ok |= 2u; }
  if ((has.z || o.z < 1.0) && ix && iy && p.z >= 1) { ok |= 4u; }
  old[c] = vec4f(v, f32(ok));

  let f = vec3f(p);
  v += down() * u.time.x * vec3f(has);
  if (any(u.kick.xyz != vec3f(0.0))) { v += thrown(f.xy) * vec3f(has); }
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
  if (over() && p.y == lid() - 1) { geo[c].w *= min(brim() - f.y, 1.0); }

  var r = 0.0;
  if (inside(p)) {
    r = raw(p);
    /* half of what sits against a wall was weighed inside the wall */
    if (p.x == 1) { r += raw(p - vec3i(1, 0, 0)); }
    if (p.x == hi.x - 1) { r += raw(p + vec3i(1, 0, 0)); }
    if (p.y == 1) { r += raw(p - vec3i(0, 1, 0)); }
    if (over() && p.y == lid() - 1) { r += raw(p + vec3i(0, 1, 0)); }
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

/** How full a cell is of what it can hold. 0.5 is where the surface runs
 * through its middle. */
fn filled(c: u32) -> f32 { return dens[c] / max(geo[c].w, 0.35); }
/** The pressure is 0 at the surface, not at the middle of the next dry cell:
 * the pull there is this much harder. Take the whole cell for it, and a wave
 * lower than half of one is a floor like any other, and stands still. */
fn steep(here: f32, there: f32) -> f32 {
  return 1.0 / clamp((here - 0.5) / max(here - there, 1e-3), 0.2, 1.0);
}
fn edge(p: vec3i, here: f32) -> f32 {
  if (wet(p)) { return 1.0; }
  return steep(here, filled(I(p)));
}

@compute @workgroup_size(4, 4, 4)
fn diverge(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.dim.xyz)) { return; }
  let p = vec3i(id);
  let c = I(p);
  if (!wet(p)) { q[c] = 0.0; cell[c] = vec4f(0.0, 0.0, 0.0, filled(c)); return; }
  let X = vec3i(1, 0, 0); let Y = vec3i(0, 1, 0); let Z = vec3i(0, 0, 1);
  let a = geo[c]; let ax = geo[I(p + X)].x; let ay = geo[I(p + Y)].y; let az = geo[I(p + Z)].z;
  let v = vel[c];
  var div = vel[I(p + X)].x - v.x + vel[I(p + Y)].y - v.y + vel[I(p + Z)].z - v.z;
  let f = filled(c);
  let lo = vec3f(edge(p - X, f), edge(p - Y, f), edge(p - Z, f));
  let hi = vec3f(edge(p + X, f), edge(p + Y, f), edge(p + Z, f));
  let sum = dot(a.xyz, lo) + dot(vec3f(ax, ay, az), hi);
  /* squeezed cells ask for room, slack ones deep inside give some back */
  let r = f - 1.0;
  /* but not where a box takes part of the cell. Water keeps a hair off a box, so
     there it always looks slack, and would be sucked in under the monitor */
  let deep = geo[c].w > 0.98 && wet(p + X) && wet(p - X) && wet(p + Y) && (p.y == 1 || wet(p - Y));
  let ask = select(clamp(r - 0.05, 0.0, 0.8), clamp(r, -0.25, 1.0), deep);
  /* gently: asked for faster than the solver can carry it down a deep tank,
     the answer comes late, overshoots, and a still pool shakes itself apart */
  let ease = 0.09 * clamp((2.0 - f32(u.vdim.w) / 4096.0) / 0.07, 0.4, 1.0);
  div -= clamp(ask * ease / max(u.time.x, 1e-3), -4.0, 11.0);
  cell[c] = vec4f(div, select(0.0, 1.0 / sum, sum > 0.01), 1.0, f);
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
  /* water that was thrown, or turned over, may let go of the floor: nothing
     pulls it back but its own weight */
  q[c] = max(mix(q[c], (s - k.x) * k.y, f32(u.vdim.w) / 4096.0), u.tilt.y);
}

/** Both x: wet or not, y: how full. */
fn pull(a: vec2f, b: vec2f) -> f32 {
  if (a.x + b.x < 0.5) { return 0.0; }
  if (a.x + b.x > 1.5) { return 1.0; }
  return select(steep(b.y, a.y), steep(a.y, b.y), a.x > 0.5);
}

@compute @workgroup_size(4, 4, 4)
fn project(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.dim.xyz) || any(id == vec3u(0u))) { return; }
  let c = id.x + u.dim.x * (id.y + u.dim.y * id.z);
  let dy = u.dim.x;
  let dz = u.dim.x * u.dim.y;
  let o = geo[c].xyz;
  let here = cell[c].zw;
  let l = cell[c - 1u].zw; let d = cell[c - dy].zw; let b = cell[c - dz].zw;
  let grad = q[c] - vec3f(q[c - 1u], q[c - dy], q[c - dz]);
  let on = vec3f(pull(here, l), pull(here, d), pull(here, b));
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

/** Air as breaking water cuts it up: many specks, some beads, now and then one
 * like a pea. A size of 1 is a radius of 2.5px. */
fn bead(seed: u32) -> f32 {
  let h = hash(seed); let t = hash(seed + 29u);
  if (h < 0.35) { return 0.4 / pow(1.6 - 0.6 * t, 2.0); }
  if (h > 0.985) { return 1.6 + 2.0 * t * t; }
  return 0.4 * pow(1.0 - 0.96 * t, -3.0 / 7.0);
}
/** A puff of it: one gulp comes up as many. */
fn froth(p: vec3f, v: vec3f, seed: u32, many: u32, size: f32) {
  for (var n = 0u; n < many; n++) {
    let k = seed + n * 131u;
    let at = atomicAdd(&cnt[2], 1u) % POOL;
    let r = vec3f(hash(k), hash(k + 7u), hash(k + 13u)) - 0.5;
    /* a life over 1 is one that has not begun to run out */
    foam[at] = Foam(p + r * 0.7, 2.0, v * (0.85 + 0.3 * hash(k + 19u)) + r * (3.0 + 0.25 * length(v)), size * bead(k + 23u));
  }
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
  let jet = select(0.0, 1.0, flies(p));
  if (p.pos.y > f32(u.dim.y) - 1.6) {
    p.vel += down() * dt;
    move_ = p.vel;
    p.air += dt;
  } else {
    r = rho(p.pos);
    let g = grid(p.pos);
    /* it falls, whatever else is in the air with it, until it is in the water */
    let rel = length(p.vel - g.was) * (1.0 - jet);
    if (jet > 0.0 && u.cnt.y > 0u) { p.vel = hand(p.vel, p.pos); }
    /* and just out of the eye, at full pressure, it goes through a wave that
       laps over it, which would blow the whole arc apart */
    let young = jet * (1.0 - smoothstep(0.12, 0.22, p.air)) * smoothstep(22.0, 34.0, length(p.vel) * un);
    let lo = mix(0.12, 0.3, jet) + 0.6 * young;
    let body = smoothstep(lo, lo + 0.33, r);
    /* spray is ballistic; water keeps nearly all of its own swirl */
    let keep = mix(1.0, pow(0.97, dt * 120.0), body);
    let gain = mix(g.now - g.was, down() * dt, jet * (1.0 - body));
    p.vel = mix(g.now, p.vel + gain, keep) * (1.0 - body * max(0.0, -u.drain.z) * dt);
    move_ = mix(p.vel, g.now, body);
    let sp = length(p.vel);
    if (r > mix(0.4, lo + 0.2, jet)) {
      if (p.air > 0.05) {
        /* it was flying and now it is home: a ring, and some white */
        let rx = u32(clamp((p.pos.x - 1.0) * u.size.z / u.rip.x, 0.0, 0.999) * f32(RX));
        let rz = u32(clamp(((p.pos.z - 1.0) * u.size.z * 2.5 + 60.0 * hash(seed + 3u)) / u.rip.y, 0.0, 0.999) * f32(RZ));
        atomicAdd(&imp[rx + RX * rz], i32(clamp(p.vel.y * un, -80.0, 20.0) * un * un * sqrt(p.vol) * 200.0));
        /* and a dent in the surface itself, from what comes down on it */
        let fell = dot(p.vel.xy, -u.up.xy) * u.size.z - 40.0;
        if (fell > 0.0) {
          let spot = (p.pos - 1.0) * u.size.z;
          atomicAdd(&imp[dimple(along(vec2f(spot.x, u.size.y - spot.y), spot.z))], i32(min(fell, 1200.0) * 0.12 * 64.0 * pow(p.vol, 0.6667)));
        }
        if (hash(seed + 1u) < clamp((sp * un - 12.0) * 0.014, 0.0, 0.75) * 0.25 * un * un * sqrt(p.vol)) { froth(p.pos, p.vel * (0.3 + 0.4 * hash(seed + 4u)), seed, 3u + u32(6.0 * hash(seed + 2u)), 1.0); }
      }
      p.air = 0.0;
    } else { p.air += dt * select(1.0, 4.0, p.air < 0.0); }
    /* white water: where neighbours disagree, near the air, at speed */
    if (r < 0.95 && r > 0.1) {
      /* the tank makes white water; a jet in the air sheds hardly any */
      let chance = clamp((rel * un - 7.0) * 0.06, 0.0, 1.0) * clamp((sp * un - 14.0) * 0.035, 0.0, 1.0) * un * un * p.vol;
      if (hash(seed + 5u) < chance * dt * mix(3.0, 14.0, smoothstep(0.25, 0.6, r))) { froth(p.pos, p.vel, seed, 3u, 0.85); }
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
      if (j.y > 1.0 - 0.55 * min(un * un, 1.0) * smoothstep(6.0, 40.0, s.b.w * un)) { froth(p.pos, p.vel * (0.7 + 0.5 * j.z), seed, 1u, 1.1); }
    }
  }
  let sp = length(p.vel);
  let cap = 230.0 / min(un, 1.0);
  if (sp > cap) { p.vel *= cap / sp; }
  move_ *= min(1.0, cap / max(length(move_), 1.0));
  let from_ = p.pos.y;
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
      let roof = b.c.y > 0.5;
      if (roof && (nn.y < 0.6 || d < -1.5)) { continue; }
      p.pos = vec3f(p.pos.xy - nn * d, p.pos.z);
      let vn = dot(p.vel.xy - bv(b, p.pos.xy), nn);
      if (vn * un < -14.0 && jet > 0.0 && r < 0.3) {
        /* what lands on something dry goes every way there is along it, over
           the front too */
        let th = 6.2832 * hash(seed + 31u);
        p.vel += vec3f(vec2f(nn.y, -nn.x) * cos(th) * -vn * 0.3 - nn * vn * (1.0 + 0.22 * hash(seed + 37u)), sin(th) * -vn * 0.3);
      } else if (vn < 0.0) { p.vel = vec3f(p.vel.xy - nn * vn * 1.15, p.vel.z); }
      p.air = max(min(p.air, 0.0) - 5.0 * dt, -3.0);
      /* a thin layer on top of a box does not sit there: it runs to the low
         side, or the near one if there is no low side */
      if (r < 0.75 && nn.y > 0.6) {
        let l = p.pos.xy - b.a.xy;
        let tt = vec2f(nn.y, -nn.x);
        let way = select(sign(dot(l, tt)), -sign(tt.y), abs(tt.y) > 0.03);
        let on = dot(p.vel.xy - bv(b, p.pos.xy), tt);
        p.vel += vec3f(tt * (way * u.grav.z * select(0.16, 0.3, roof) * dt - on * (1.0 - exp(-dt * 1.2))), 0.0);
      }
    }
  }
  /* the tank */
  let e = 0.03 + 0.05 * hash(id.x);
  if (over()) {
    /* what was already over the top when it turned stays gone till it's back */
    let top = min(brim(), f32(lid())) - e;
    if (p.pos.y > top && from_ < top + 1.0 && u.tilt.z < 1.0) { p.pos.y = top; p.vel.y = min(p.vel.y, 0.0); }
    p.pos.y = min(p.pos.y, f32(u.dim.y) + 40.0);
  }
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
      } else { p.vel.y = max(p.vel.y, 0.0); p.air = max(min(p.air, 0.0) - 5.0 * dt, -3.0); }
      if (r < 0.3) { p.vel = vec3f(p.vel.x * exp(-dt * 3.0), p.vel.y, p.vel.z * exp(-dt * 3.0)); }
    }
  }
  parts[id.x] = p;
}

/* ---- white water ---- */

@compute @workgroup_size(64)
fn froths(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= POOL) { return; }
  var f = foam[id.x];
  if (f.life <= 0.0) { return; }
  let dt = u.time.x;
  let hi = vec3f(u.dim.xyz) - 1.0;
  let luck = hash(id.x * 7919u + 3u);
  let up = -down() / max(length(down()), 1.0);
  var r = 0.0;
  if (f.pos.y < f32(u.dim.y) - 1.7) { r = rho(f.pos); }
  if (r < 0.28) {
    /* in the air it is a drop */
    f.vel += down() * dt;
    f.vel *= exp(-dt * 0.7);
    f.life = min(f.life, 1.0) - dt * (0.5 + 0.7 * luck);
  } else {
    let g = grid(f.pos).now;
    let px = f.size * 2.5;
    /* under water it is a bubble and wants up, all but the finest at one speed,
       the small round ones on a wobbly line. Just under the surface it stops */
    let rise = min(100.0, 200.0 * px) * (1.0 + 0.05 * max(px - 2.0, 0.0)) / u.size.z * clamp((r - 0.5) * 2.9, -0.5, 1.0);
    let a = u.time.y * (7.0 + 4.0 * luck) + luck * 40.0;
    let sway = 0.15 * smoothstep(0.7, 1.1, px) * (1.0 - smoothstep(2.0, 3.0, px));
    let want = up * rise + vec3f(up.y * sin(a), -up.x * sin(a), cos(a)) * (rise * sway);
    /* what a landing drives down has the run of the water that brought it */
    let sinks = -dot(f.vel - g, up) * u.size.z;
    if (rho(f.pos + up * 1.3) < 0.45) {
      /* spray that lands is gone. What came up lies there a while and bursts */
      if (sinks > 90.0) { f.life *= step(1.0, f.life); }
      else { f.life = min(f.life, 1.0) - dt / (0.3 + 2.7 * luck * luck); }
    } else if (px < 0.55) { f.life -= dt * 0.6; }
    f.vel = mix(f.vel, g + want, 1.0 - exp(-dt * mix(14.0, 3.5, smoothstep(60.0, 200.0, sinks))));
  }
  f.pos += f.vel * dt;
  /* round a box and not through it */
  let ci = clamp(vec2i(f.pos.xy), vec2i(0), vec2i(u.dim.xy) - 1);
  var mask = solid[u32(ci.x) + u.dim.x * u32(ci.y)].mask;
  if (f.pos.z < f32(u.dim.w) + 1.0) {
    for (var n = 0; n < 3 && mask != 0u; n++) {
      let b = u.bod[firstTrailingBit(mask)];
      mask &= mask - 1u;
      let d = sd(b, f.pos.xy) - 0.1;
      if (d >= 0.0) { continue; }
      let e = 0.05;
      let nn = vec2f(sd(b, f.pos.xy + vec2f(e, 0.0)) - sd(b, f.pos.xy - vec2f(e, 0.0)),
                     sd(b, f.pos.xy + vec2f(0.0, e)) - sd(b, f.pos.xy - vec2f(0.0, e)));
      f.pos = vec3f(f.pos.xy - nn / max(length(nn), 1e-4) * d, f.pos.z);
    }
  }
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
      /* a jet too: it knocks things about */
      let d = min(dens[c] + f32(atomicLoad(&ga[c * 8u + 7u])) / FX, 1.0);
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
  /* what flies is drawn as strips and drops */
  if (p.vol <= 0.0 || flies(p) || p.pos.y > f32(u.dim.y) - 1.2) { return; }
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
  /* a floor that is only wet is a film, and is drawn as one: here it would be
     a row of hollow caps */
  if (p.y < 2) {
    let over_ = min(f32(atomicLoad(&va[V(vec3i(p.x, 2, p.z))])) + f32(atomicLoad(&va[V(vec3i(p.x, 3, p.z))])), 4096.0) / 4096.0;
    s *= mix(0.4, 1.0, smoothstep(0.02, 0.3, over_));
  }
  let c = I(vec3i(id / 2u) + 1);
  let v = vel[c].xyz * u.size.z;
  textureStore(vout, p, vec4f(s / 64.0, v));
}

/** How deep every half cell lies, against gravity and along the glass, where no
 * box ever interrupts it. px, and less than 0 above the water. */
@compute @workgroup_size(8, 8)
fn plumb(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.vdim.x || id.y >= u.vdim.y) { return; }
  let n = vec3f(u.vdim.xyz);
  let top = n.xy - 0.5;
  var p = vec2f(id.xy) + 0.5;
  var was = textureSampleLevel(vin, smp, vec3f(p, n.z - 1.0) / n, 0.0).x;
  let wet_ = was > ISO;
  /* out through the top from in the water, down onto it from above */
  let way = select(-u.up.xy, 2.0 * u.up.xy, wet_);
  var d = 0.0;
  for (var i = select(12, 128, wet_); i > 0; i--) {
    /* a wall in the way is not the surface: slide up along it */
    let q = clamp(p + way, vec2f(0.5), top);
    let on = abs(dot(q - p, u.up.xy));
    if (on < 0.02) { break; }
    let r = textureSampleLevel(vin, smp, vec3f(q, n.z - 1.0) / n, 0.0).x;
    if ((r > ISO) != wet_) { d += on * (was - ISO) / (was - r); break; }
    d += on;
    was = r;
    p = q;
  }
  plumbed[id.x + u.vdim.x * id.y] = select(-d, d, wet_) * u.size.z * 0.5;
}
fn sounded(p: vec2f) -> f32 {
  let x = clamp(p, vec2f(0.0), vec2f(u.vdim.xy) - 1.001);
  let b = vec2u(x); let f = fract(x);
  let c = b.x + u.vdim.x * b.y;
  return mix(mix(plumbed[c], plumbed[c + 1u], f.x), mix(plumbed[c + u.vdim.x], plumbed[c + u.vdim.x + 1u], f.x), f.y);
}
/** The same with the grain ironed out along the surface, a little late, and its
 * slope. */
@compute @workgroup_size(8, 8)
fn fathom(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.vdim.x || id.y >= u.vdim.y) { return; }
  let p = vec2f(id.xy);
  let up = u.up.xy;
  let side = vec2f(up.y, -up.x);
  var s = 0.0;
  var across = 0.0;
  for (var k = -4; k <= 4; k++) {
    let r = sounded(p + side * f32(k));
    s += (5.0 - abs(f32(k))) * r;
    across += f32(k) * r;
  }
  let g = side * across / 60.0 + up * (sounded(p + up) - sounded(p - up)) * 0.5;
  let c = id.x + u.vdim.x * id.y;
  fathoms[c] = mix(fathoms[c], vec4f(s / 25.0, vec2f(g.x, -g.y) / (u.size.z * 0.5), 0.0), 0.25);
  textureStore(deepOut, vec2i(id.xy), fathoms[c]);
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
  /* a jet that hangs together is drawn as a strip, in volume-strand.ts */
  if (p.vol < 0.95 && p.air > 0.0 && tied(id.x)) { return; }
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
      let t = vec2f(b.b.x * lie.x + b.b.y * lie.y, b.b.x * lie.y - b.b.y * lie.x);
      let up = select(vec2f(sign(l.x), 0.0), vec2f(0.0, sign(l.y)), side.y > side.x);
      let nn = vec2f(b.b.x * up.x + b.b.y * up.y, b.b.x * up.y - b.b.y * up.x);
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
  /* and what lies on the floor is one too, with the floor a little from above */
  if (p.air <= 0.0 && p.pos.y < 4.5) {
    let low = 1.0 - smoothstep(1.6, 3.0, p.pos.y);
    let flat_ = 1.0 - smoothstep(3.0, 4.5, p.pos.y);
    let x = p.pos.x * u.size.z;
    let thin = 2.6 + 0.9 * sin(x * 0.031 + 2.0 * sin(x * 0.012)) + 0.5 * hash(id.x + 9u);
    rad = mix(rad, thin, flat_);
    ax = mix(ax, vec2f((10.0 + 6.0 * hash(id.x + 5u)) / u.size.z, 0.0), flat_);
    c = vec3f(c.x, mix(c.y, 1.0 + thin * 0.8 / u.size.z, low), mix(c.z, u.cam.y / u.size.z + 1.0, 0.6 * low));
  }
  drops[at] = Drop(vec4f((c.x - 1.0) * u.size.z, u.size.y - (c.y - 1.0) * u.size.z, (c.z - 1.0) * u.size.z, rad),
                vec4f(ax.x * u.size.z, -ax.y * u.size.z, w, abs(p.air)));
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

/* ---- the small waves on the surface itself ---- */
${SHEET}
`;
