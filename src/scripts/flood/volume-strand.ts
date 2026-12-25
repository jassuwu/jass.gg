/**
 * THE FLOOD, volume engine: the fountains. The water in them is particles like
 * all the rest, so tears still are the flood and a hand still deflects them.
 * Only the way they look in the air is made here: each frame's worth of a jet
 * is one knot, in the middle of its own water, and a jet is drawn as one smooth
 * strip through its knots, the same at 30 frames a second as at 120.
 *
 * Bumps grow on it as it falls, and right at the end they win and it is drops.
 * A knot whose water has been scattered lets go of it: that is drawn as drops
 * from there on.
 */
import { BUF, compile, HALF } from "./volume-kit";
import { COMMON } from "./volume-sim";

/** Knots there is room for: two fountains, two seconds, at 120 a second. */
export const KNOTS = 512;
/** Bytes in one, `Knot`. Behind them all is one more, which only says how many
 * there have been. */
const BYTES = 64;
/** Pieces of strip from one knot to the next. */
const PIECES = 10;

const KNOT = /* wgsl */ `
/** id: its first particle, how many, the knot before it plus 1, or 0 for the
 * first of a jet; 1 when it is new, 2 when no more came after it, or else the
 * one after it plus 3.
 * a: when it left the eye; its radius, px, and speed, px/s, there; how much
 * water went before it, in radii. With no radius it is inside another, and that
 * is the one \`id\` has for the knot before it.
 * b: where it is, px, y down, z from the page; 1 when there is something to it.
 * c: its speed, px/s, y down; s since the one before it; s from the eye to the
 * water. */
struct Knot { id: vec4u, a: vec4f, b: vec4f, c: vec4f }
`;

/** The passes, in the solver's module. */
export const STRAND = /* wgsl */ `
${KNOT}
@group(0) @binding(35) var<storage, read_write> knots: array<Knot>;

/** Only here is it known where in the array this frame's water went. */
@compute @workgroup_size(64)
fn root(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${KNOTS}u || knots[id.x].id.w != 1u) { return; }
  let first = atomicLoad(&cnt[0]) + knots[id.x].id.x;
  knots[id.x].id.x = first;
  knots[id.x].id.w = 0u;
  if (first + knots[id.x].id.y > u.cnt.w) { knots[id.x].id.y = 0u; }
}

/** Every knot to the middle of its water, as long as that hangs together. */
@compute @workgroup_size(16)
fn strand(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${KNOTS}u) { return; }
  var k = knots[id.x];
  if (k.id.y == 0u) { return; }
  let n = min(k.id.y, 128u);
  var pos = vec3f(0.0); var vel_ = vec3f(0.0); var m = 0.0; var wide = 0.0;
  for (var i = 0u; i < n; i++) {
    let p = parts[k.id.x + i * k.id.y / n];
    if (p.vol <= 0.0 || !flies(p)) { continue; }
    pos += p.pos; vel_ += p.vel; m += 1.0;
  }
  if (k.a.y == 0.0) {
    /* caught up with: it is swept along inside that jet, or it would come out
       behind it again as a shower */
    var by = knots[k.id.z - 1u];
    for (var i = 0; i < 6 && by.a.y == 0.0; i++) { by = knots[by.id.z - 1u]; }
    let at = (pos / max(m, 1.0) - 1.0) * u.size.z;
    let off = vec2f(at.x, u.size.y - at.y) - by.b.xy;
    if (m == 0.0 || by.b.w == 0.0 || length(off) > 70.0) { knots[id.x].id.y = 0u; return; }
    let soon = 1.0 - exp(-u.up.w * 16.0);
    for (var i = 0u; i < min(k.id.y, 1024u); i++) {
      var p = parts[k.id.x + i];
      if (p.vol <= 0.0 || !flies(p)) { continue; }
      p.vel = vec3f(mix(p.vel.xy, vec2f(by.c.x, -by.c.y) / u.size.z, soon), p.vel.z);
      p.pos = vec3f(p.pos.xy + vec2f(-off.x, off.y) / u.size.z * soon, p.pos.z);
      parts[k.id.x + i] = p;
    }
    return;
  }
  k.b.w = 0.0;
  if (m >= max(1.0, 0.2 * f32(n))) {
    pos /= m; vel_ /= m;
    /* how far it has spread, across the way it goes */
    let way = vel_.xy / max(length(vel_.xy), 1e-3);
    for (var i = 0u; i < n; i++) {
      let p = parts[k.id.x + i * k.id.y / n];
      if (p.vol <= 0.0 || !flies(p)) { continue; }
      let o = p.pos.xy - pos.xy;
      let d = o.x * way.y - o.y * way.x;
      wide += d * d / m;
    }
    /* and only falling: what a box or a hand has touched is no jet */
    let fell = k.c.xy + vec2f(u.grav.x, -u.grav.y) * u.size.z * u.up.w;
    let off = length(vec2f(vel_.x, -vel_.y) * u.size.z - fell);
    k.b.w = select(0.0, 1.0, sqrt(wide) * u.size.z < 1.6 * k.a.y + 4.0 && off < 70.0 + 0.1 * length(fell));
  }
  if (k.b.w == 0.0) { knots[id.x].id.y = 0u; knots[id.x].b.w = 0.0; return; }
  let s = (pos - 1.0) * u.size.z;
  knots[id.x].b = vec4f(s.x, u.size.y - s.y, s.z, 1.0);
  knots[id.x].c.x = vel_.x * u.size.z;
  knots[id.x].c.y = -vel_.y * u.size.z;
}

/** Water that left the eye faster than what went before it catches it up, and
 * from there on the two are one: the older knot is taken out of the jet, and the
 * newer one follows what was before that. Every knot changes the two before it,
 * so they take turns, six apart: \`many.y\` says whose turn it is. */
@compute @workgroup_size(64)
fn knit(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) many: vec3u) {
  if (id.x >= ${KNOTS}u || id.y > 0u || id.x % 6u != many.y - 1u) { return; }
  let b = knots[id.x];
  if (b.id.y == 0u || b.b.w == 0.0 || b.id.z == 0u) { return; }
  let at = b.id.z - 1u;
  let a = knots[at];
  if (a.id.y == 0u || a.b.w == 0.0 || a.a.x >= b.a.x) { return; }
  let v = 0.5 * (a.c.xy + b.c.xy);
  if (dot(a.b.xy - b.b.xy, v) >= 0.35 * b.c.z * dot(v, v)) { return; }
  /* its water still falls, inside the other's, and isn't drawn by itself: there
     is that much more of the other */
  let more = a.a.y * a.a.y * a.a.z * a.c.z / max(b.a.z * b.c.z, 1.0);
  knots[id.x].a.y = min(sqrt(b.a.y * b.a.y + more), 1.12 * b.a.y);
  knots[at].a.y = 0.0;
  knots[at].id.z = id.x + 1u;
  knots[at].b.w = 0.0;
  knots[id.x].id.z = a.id.z;
  knots[id.x].c.z = b.c.z + a.c.z;
  if (a.id.z > 0u && knots[a.id.z - 1u].id.w == at + 3u) { knots[a.id.z - 1u].id.w = id.x + 3u; }
}

/** Whether a knot draws this particle. They lie in the array in the order they
 * came, so the one it belongs to is found by halves. */
fn tied(at: u32) -> bool {
  var lo = knots[${KNOTS}u].id.x;
  var hi = knots[${KNOTS}u].id.y;
  if (lo == hi || at < knots[lo % ${KNOTS}u].id.x) { return false; }
  while (hi - lo > 1u) {
    let mid = (lo + hi) / 2u;
    if (knots[mid % ${KNOTS}u].id.x <= at) { lo = mid; } else { hi = mid; }
  }
  let k = knots[lo % ${KNOTS}u].id;
  return at < k.x + k.y;
}
`;

const DRAW = /* wgsl */ `
${COMMON}
${KNOT}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> knots: array<Knot>;
@group(0) @binding(2) var vol: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;

fn rnd(n: f32) -> f32 { return fract(sin(n * 12.9898 + 4.1) * 43758.5453) * 2.0 - 1.0; }
/** Smooth, -1 to 1, a bump or a dip about every 2. */
fn noise(x: f32) -> f32 {
  let i = floor(x); let f = x - i;
  return mix(rnd(i), rnd(i + 1.0), f * f * (3.0 - 2.0 * f));
}
/** Whether there is still a line of water from a knot to the one before it. */
fn holds(k: Knot, before: Knot) -> bool {
  let far = length(before.b.xy - k.b.xy);
  return before.id.y > 0u && before.b.w > 0.0 && before.a.x < k.a.x &&
    far < 12.0 + 2.0 * k.c.z * length(k.c.xy);
}
/** Which way the jet runs at a knot, back towards the eye, px a second of
 * crying. Not the way the water goes: an eye that turns its head draws an S. */
fn run(k: Knot) -> vec2f {
  var s = vec2f(0.0); var ww = 0.0;
  if (k.id.z > 0u) {
    let p = knots[k.id.z - 1u];
    if (holds(k, p)) { s += (k.b.xy - p.b.xy) / (k.c.z * k.c.z); ww += 1.0 / k.c.z; }
  }
  if (k.id.w > 2u) {
    let n = knots[k.id.w - 3u];
    if (holds(n, k)) { s += (n.b.xy - k.b.xy) / (n.c.z * n.c.z); ww += 1.0 / n.c.z; }
  }
  if (ww == 0.0) { return -k.c.xy; }
  return s / ww;
}
struct SO { @builtin(position) pos: vec4f, @location(0) d: f32, @location(1) k: vec2f }

@vertex fn strip(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> SO {
  let gone = SO(vec4f(2.0, 2.0, 0.0, 1.0), 0.0, vec2f(0.0));
  let b = knots[n];
  if (b.id.y == 0u || b.b.w == 0.0) { return gone; }
  /* from the older end of it, further down the jet, to this knot. Where the one
     before has landed or been torn, straight on for as long */
  var a = b;
  var T = b.c.z;
  var linked = false;
  if (b.id.z > 0u) {
    let p = knots[b.id.z - 1u];
    if (holds(b, p)) { a = p; linked = true; }
  }
  if (!linked) {
    /* what it has caught up with is behind it and not in front */
    T = min(T, 1.6 * b.a.y / b.a.z);
    a.a.x -= T;
    a.a.w -= T * a.a.z / a.a.y;
    a.b = vec4f(b.b.xy - run(b) * T, b.b.z, 1.0);
  }
  let m1 = run(b) * T;
  /* the crying draws the first of it, from the lid to the newest knot, in a row
     of dabs that lie over each other. This starts a little way in under them */
  var under = 0.0;
  if (b.id.w == 0u) { under = min(1.3 * b.a.y / max(length(m1), 1.0), 1.5); }
  let reach = f32(i / 2u) / ${PIECES}.0 * (1.0 + under);
  let s = min(reach, 1.0);
  let q = 1.0 - s;
  let span = b.b.xy - a.b.xy;
  var m0 = m1;
  if (linked) { m0 = run(a) * T; }
  let c = (1.0 + 2.0 * s) * q * q * a.b.xyz + (3.0 - 2.0 * s) * s * s * b.b.xyz
        + vec3f(s * q * q * m0 - s * s * q * m1 + (reach - s) * m1, 0.0);
  let v = mix(a.c.xy, b.c.xy, s);
  var to = 6.0 * s * q * span + q * (1.0 - 3.0 * s) * m0 + s * (3.0 * s - 2.0) * m1;
  if (dot(to, to) < 1e-4) { to = -v; }
  to = normalize(to);
  let m = mix(a.a, b.a, s);
  let age = max(u.time.y - m.x, 0.0);
  /* as much water passes everywhere, so where it is slow it is thick */
  var r = m.y * sqrt(clamp(m.z / max(length(v), 1.0), 0.6, 2.6));
  /* the bumps hardly show for most of the way, and double and double again. On
     a thread they do so at once: that is drops long before it lands */
  let whole = min(mix(a.c.w, b.c.w, s), 0.34 * pow(m.y, 1.3));
  let grown = min(2.4, 1.5 * exp(-4.5 * (1.0 - age / whole)));
  let bump = noise(m.w * 0.24) + 0.35 * noise(m.w * 0.61 + 17.0);
  r *= 1.0 + 0.04 * noise(m.w * 0.45 + 5.0);
  let off = r * 0.6 * grown * noise(m.w * 0.13 + 40.0);
  r *= sqrt(max(0.0, 1.0 + grown * (1.7 * bump - 0.12 * grown)));
  /* round wherever it stops */
  if (!linked) { r *= sqrt(max(0.0, 1.0 - q * q)); }
  var last = b.id.w == 2u;
  if (b.id.w > 2u) { last = !holds(knots[b.id.w - 3u], b); }
  if (last) { r *= sqrt(max(0.0, 1.0 - s * s)); }
  /* where it is in the water it is part of the water */
  let inside = textureSampleLevel(vol, smp, vec3f(c.x, u.size.y - c.y, c.z) / (vec3f(u.vdim.xyz) * u.size.z * 0.5), 0.0).x;
  var w = 1.0 - smoothstep(0.24, 0.46, inside);
  /* and is as deep as they are where it comes out */
  let into = (reach - s) / max(under, 1e-3);
  r *= 1.0 - 0.3 * into;
  w *= (1.0 - 0.7 * into) * (1.0 + 1.2 * (1.0 - smoothstep(0.0, 1.0, age * m.z / (7.0 * m.y))));
  let side = f32(i & 1u) * 2.0 - 1.0;
  var p = c.xy + vec2f(-to.y, to.x) * (off + side * r * 1.72);
  p.y += (c.z - u.cam.y) * u.cam.x;
  let o = p / u.size.xy;
  return SO(vec4f(o.x * 2.0 - 1.0, 1.0 - o.y * 2.0, 0.0, 1.0), side, vec2f(w, r));
}
@fragment fn thread(v: SO) -> @location(0) vec4f {
  let k = max(1.0 - v.d * v.d, 0.0);
  return vec4f(k * k * v.k.x, 0.0, k * k * v.k.x * v.k.y, 0.0);
}
`;

export interface Strands {
  readonly knots: GPUBuffer;
  /** New water of a jet: `n` particles, the first of them `at` places into this
   * frame's. `lands`: seconds till it meets the water. */
  add(jet: Jet, at: number, n: number, lands: number): void;
  /** Once a frame, after all of those. */
  tell(now: number): void;
  /** Lets go of everything: the array has been shuffled. */
  cut(): void;
  wire(uni: GPUBuffer, vol: GPUTexture, smp: GPUSampler): void;
  draw(pass: GPURenderPassEncoder): void;
}

interface Jet {
  x0: number;
  y0: number;
  r: number;
  vx: number;
  vy: number;
}

/** null when this machine won't have it. */
export async function createStrands(
  device: GPUDevice,
): Promise<Strands | null> {
  const module = await compile(device, DRAW);
  if (!module) return null;
  /* not added up like the drops: a jet that turns sharply lies over itself
     there, and would be ten times as much water */
  const most = {
    operation: "max",
    srcFactor: "one",
    dstFactor: "one",
  } as const;
  const pipe = await device.createRenderPipelineAsync({
    label: "strands",
    layout: "auto",
    vertex: { module, entryPoint: "strip" },
    fragment: {
      module,
      entryPoint: "thread",
      targets: [{ format: HALF, blend: { color: most, alpha: most } }],
    },
    primitive: { topology: "triangle-strip" },
  });
  const knots = device.createBuffer({
    size: (KNOTS + 1) * BYTES,
    usage: BUF.STORAGE | BUF.COPY_DST,
  });
  let bind: GPUBindGroup | null = null;
  let from = 0;
  let next = 0;
  /** The jets still running, by their last knot. */
  let runs: (Jet & { slot: number; t: number; gone: number })[] = [];
  let fresh: { j: Jet; at: number; n: number; lands: number }[] = [];

  return {
    knots,
    add(j, at, n, lands) {
      fresh.push({ j, at, n, lands });
    },
    tell(now) {
      const kept: typeof runs = [];
      for (const { j, at, n, lands } of fresh) {
        const slot = next++ % KNOTS;
        const v = Math.hypot(j.vx, j.vy);
        const was = runs.find(
          (r) =>
            Math.hypot(r.x0 - j.x0, r.y0 - j.y0) < 24 &&
            /* the eyes are close together, and only one jet goes each way */
            r.vx * j.vx > 0 &&
            now - r.t < 0.1,
        );
        if (was) runs.splice(runs.indexOf(was), 1);
        const gap = was ? now - was.t : (1.6 * j.r) / v;
        const gone = was ? was.gone + (gap * v) / j.r : Math.random() * 400;
        const raw = new ArrayBuffer(BYTES);
        new Uint32Array(raw).set([at, n, was ? was.slot + 1 : 0, 1]);
        new Float32Array(raw).set([now, j.r, v, gone], 4);
        new Float32Array(raw).set([j.vx, j.vy, gap, Math.max(0.15, lands)], 12);
        device.queue.writeBuffer(knots, slot * BYTES, raw);
        if (was)
          device.queue.writeBuffer(
            knots,
            was.slot * BYTES + 12,
            new Uint32Array([slot + 3]),
          );
        kept.push({ ...j, slot, t: now, gone });
      }
      /* the end of a jet is round */
      for (const r of runs)
        if (now - r.t < 0.1) kept.push(r);
        else
          device.queue.writeBuffer(
            knots,
            r.slot * BYTES + 12,
            new Uint32Array([2]),
          );
      runs = kept;
      fresh = [];
      from = Math.max(from, next - KNOTS);
      device.queue.writeBuffer(
        knots,
        KNOTS * BYTES,
        new Uint32Array([from, next]),
      );
    },
    cut() {
      from = next;
      runs = [];
      device.queue.writeBuffer(knots, 0, new Uint8Array((KNOTS + 1) * BYTES));
      from = next = 0;
    },
    wire(uni, vol, smp) {
      bind = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uni } },
          { binding: 1, resource: { buffer: knots } },
          { binding: 2, resource: vol.createView() },
          { binding: 3, resource: smp },
        ],
      });
    },
    draw(pass) {
      if (next === from) return;
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bind);
      pass.draw((PIECES + 1) * 2, KNOTS);
    },
  };
}
