/**
 * THE PAGE TURNS ITSELF. Held on its side, a phone turns its page and nothing
 * else: the water is where it was, against the same edge of the glass, and
 * only the tank's idea of up has changed. So every particle is written down
 * again in the new tank, and the wave somebody has just made goes on.
 *
 * The browser's bars are not as tall both ways, so the tank is stretched a
 * little to fit. It holds the same number of cells whichever way it lies, so
 * that squeezes nothing.
 */
import type { Quarter } from "./types";
import { BUF } from "./volume-kit";

/** The grid, walls and all, and the size of a cell, px. */
interface Grid {
  gx: number;
  gz: number;
  dx: number;
}

/* particles and foam have the same shape: a place, a number, a speed, another */
const CODE = /* wgsl */ `
struct T { was: vec4f, now: vec4f, n: vec4u }
struct A { pos: vec3f, a: f32, vel: vec3f, b: f32 }
@group(0) @binding(0) var<uniform> t: T;
@group(0) @binding(1) var<storage, read_write> all: array<A>;
fn around(p: vec2f, far: f32) -> vec2f {
  if (t.n.x == 1u) { return vec2f(far - p.y, p.x); }
  if (t.n.x == 2u) { return vec2f(far) - p; }
  return vec2f(p.y, far - p.x);
}
@compute @workgroup_size(256)
fn turn(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= t.n.y) { return; }
  var p = all[id.x];
  let at = (p.pos - 1.0) / t.was.xyz;
  p.pos = vec3f(around(at.xy, 1.0), at.z) * t.now.xyz + 1.0;
  p.vel = vec3f(around(p.vel.xy, 0.0), p.vel.z) * t.was.w / t.now.w;
  all[id.x] = p;
}
`;

/** Turns the first so many of each buffer, in place. `was` and `now` are the
 * grid of a tank w by h px, before and after. */
export function turnTank(
  device: GPUDevice,
  quarter: Quarter,
  was: Grid & { h: number },
  now: Grid & { h: number },
  all: readonly (readonly [GPUBuffer, number])[],
): void {
  const pipe = device.createComputePipeline({
    layout: "auto",
    compute: { module: device.createShaderModule({ code: CODE }) },
  });
  const inside = (g: Grid & { h: number }): number[] => [
    g.gx - 2,
    g.h / g.dx,
    g.gz - 2,
    g.dx,
  ];
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe);
  for (const [buffer, n] of all) {
    const uni = device.createBuffer({
      size: 48,
      usage: BUF.UNIFORM | BUF.COPY_DST,
    });
    device.queue.writeBuffer(
      uni,
      0,
      new Float32Array([...inside(was), ...inside(now)]),
    );
    device.queue.writeBuffer(uni, 32, new Uint32Array([quarter, n, 0, 0]));
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uni } },
          { binding: 1, resource: { buffer } },
        ],
      }),
    );
    pass.dispatchWorkgroups(Math.ceil(n / 256));
  }
  pass.end();
  device.queue.submit([enc.finish()]);
}
