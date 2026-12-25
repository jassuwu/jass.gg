/**
 * THE FLOOD, volume engine, the picture: the page as a texture, the canvas, the
 * targets and the order they are painted in. What the light does is in
 * volume-draw.ts.
 */
import {
  BUBBLES,
  CAUSTIC,
  COMPOSITE,
  DROPS,
  HAZE,
  HUSH_X,
  HUSH_Y,
  MARCH,
  MELT,
  SHAFT,
  MESH_X,
  MESH_Z,
} from "./volume-draw";
import {
  BUF,
  compile,
  HALF,
  TEX,
  type CreatePaint,
  type Paint,
  type Water,
} from "./volume-kit";

const LUM: GPUTextureFormat = "r16float";
const PAIR: GPUTextureFormat = "rg16float";

export const createPaint: CreatePaint = async (device, canvas) => {
  const ctx = canvas.getContext("webgpu") as GPUCanvasContext | null;
  if (!ctx) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  const [mMarch, mCau, mMelt, mHaze, mShaft, mDrop, mBub, mComp] =
    await Promise.all(
      [MARCH, CAUSTIC, MELT, HAZE, SHAFT, DROPS, BUBBLES, COMPOSITE].map(
        (code) => compile(device, code),
      ),
    );
  if (!mMarch || !mCau || !mMelt) return null;
  if (!mHaze || !mShaft || !mDrop || !mBub || !mComp) return null;

  /* ---- pipelines ---- */

  const add: GPUBlendState = {
    color: { srcFactor: "one", dstFactor: "one" },
    alpha: { srcFactor: "one", dstFactor: "one" },
  };
  const over: GPUBlendState = {
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
    alpha: { srcFactor: "one", dstFactor: "zero" },
  };
  /* light already multiplied by how much of it there is */
  const atop: GPUBlendState = {
    color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
  };
  const pipe = (
    module: GPUShaderModule,
    vs: string,
    fs: string,
    targets: GPUColorTargetState[],
    count = 1,
  ) =>
    device.createRenderPipelineAsync({
      label: fs,
      layout: "auto",
      vertex: { module, entryPoint: vs },
      fragment: { module, entryPoint: fs, targets },
      multisample: { count },
    });
  const [
    rMarch,
    rCau,
    rMelt,
    rHaze,
    rShaft,
    rDrop,
    rFroth,
    rBub,
    rHush,
    rComp,
  ] = await Promise.all([
    pipe(mMarch, "full", "march", [
      { format: HALF },
      { format: HALF },
      { format: HALF },
    ]),
    pipe(mCau, "throw_", "light", [{ format: LUM, blend: add }], 4),
    pipe(mMelt, "full", "melt", [{ format: LUM, blend: over }]),
    pipe(mHaze, "full", "haze", [{ format: LUM }]),
    pipe(mShaft, "full", "shaft", [{ format: PAIR }]),
    pipe(mDrop, "drop", "dab", [{ format: HALF, blend: add }]),
    pipe(mDrop, "froth", "dab", [{ format: HALF, blend: add }]),
    pipe(mBub, "rise", "ring", [{ format, blend: atop }]),
    pipe(mComp, "full", "hush", [{ format: HALF }]),
    pipe(mComp, "full", "paint", [{ format }]),
  ]);

  /* ---- memory ---- */

  const smp = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
  });
  const idx = new Uint32Array(MESH_X * MESH_Z * 6);
  for (let j = 0, k = 0; j < MESH_Z; j++)
    for (let i = 0; i < MESH_X; i++) {
      const a = j * (MESH_X + 1) + i;
      const c = a + MESH_X + 1;
      idx.set([a, a + 1, c, a + 1, c + 1, c], k);
      k += 6;
    }
  const mesh = device.createBuffer({
    size: idx.byteLength,
    usage: BUF.INDEX | BUF.COPY_DST,
  });
  device.queue.writeBuffer(mesh, 0, idx);

  let w = 1;
  let h = 1;
  let net = [1, 1];
  const target = (tw: number, th: number, f: GPUTextureFormat, extra = 0) =>
    device.createTexture({
      size: [Math.max(1, Math.round(tw)), Math.max(1, Math.round(th))],
      format: f,
      usage: TEX.RENDER_ATTACHMENT | TEX.TEXTURE_BINDING | extra,
    });
  const targets = (dpr: number, tier: number) => {
    /** Scale k, but never more than this many pixels in all. */
    const fit = (k: number, most: number): number =>
      Math.min(k, Math.sqrt(most / (w * h)));
    const soft = fit([1, 1, 0.75, 0.6][tier], 1.7e6);
    /* the drops are a smooth field cut at a height: the cut is made at full
       sharpness later, the field itself need not be */
    const fine = fit([Math.min(dpr, 1.4), 1.2, 1, 0.8][tier], 6e6);
    const k = fit([dpr, Math.min(dpr, 1.5), Math.min(dpr, 1.25), 1][tier], 6e6);
    /* the net of light lies in a sheet of its own, the size of the skin of
       ripples (\`rip\` in \`load\`) */
    net = [Math.max(w, 1000), Math.max(h * 0.85, 560)];
    const fold = Math.min(
      [1, 1, 0.75, 0.6][tier],
      Math.sqrt(1.2e6 / (net[0] * net[1])),
    );
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    ctx.configure({ device, format, alphaMode: "premultiplied" });
    return {
      a: target(w * soft, h * soft, HALF),
      b: target(w * soft, h * soft, HALF),
      x: target(w * soft, h * soft, HALF),
      c: target(net[0] * fold, net[1] * fold, LUM),
      d: target(w * fine, h * fine, HALF),
      e: target(net[0] / 6, net[1] / 6, LUM),
      f: target(w / 6, h / 6, PAIR),
      g: target(net[0] * fold, net[1] * fold, LUM),
      /* folds of light are thinner than a pixel: without this they dot */
      m: device.createTexture({
        size: [Math.round(net[0] * fold), Math.round(net[1] * fold)],
        format: LUM,
        sampleCount: 4,
        usage: TEX.RENDER_ATTACHMENT,
      }),
    };
  };
  let tex: ReturnType<typeof targets>;
  /* where the page has been flashing: this frame's and the last one's */
  const hush = [0, 1].map(() => target(HUSH_X * 5, HUSH_Y * 4, HALF));
  let turn = 0;
  let pageT: GPUTexture | null = null;
  let unlit = true;

  /* ---- bind groups, made once per set of buffers ---- */

  const group = (
    p: GPURenderPipeline,
    r: [number, GPUBindingResource][],
  ): GPUBindGroup =>
    device.createBindGroup({
      layout: p.getBindGroupLayout(0),
      entries: r.map(([binding, resource]) => ({ binding, resource })),
    });
  const bind = (at: Water) => {
    const uni = { buffer: at.uni };
    const rip = at.rip.createView();
    const page = (p: GPURenderPipeline, veil: GPUTexture): GPUBindGroup =>
      group(p, [
        [0, uni],
        [1, smp],
        [2, (pageT as GPUTexture).createView()],
        [3, tex.a.createView()],
        [4, tex.b.createView()],
        [5, tex.g.createView()],
        [6, tex.d.createView()],
        [7, rip],
        [8, tex.x.createView()],
        [9, tex.e.createView()],
        [10, tex.f.createView()],
        [11, at.depth.createView()],
        [12, veil.createView()],
      ]);
    return {
      march: group(rMarch, [
        [0, uni],
        [1, at.vol.createView()],
        [2, smp],
        [3, { buffer: at.occ }],
        [4, at.skin.createView()],
      ]),
      light: group(rCau, [
        [0, uni],
        [1, rip],
        [2, smp],
      ]),
      melt: group(rMelt, [
        [0, uni],
        [1, tex.c.createView()],
        [2, smp],
        [3, rip],
      ]),
      haze: group(rHaze, [
        [0, uni],
        [1, tex.g.createView()],
        [2, smp],
      ]),
      shaft: group(rShaft, [
        [0, uni],
        [1, tex.e.createView()],
        [2, smp],
      ]),
      drops: group(rDrop, [
        [0, uni],
        [1, { buffer: at.drops }],
      ]),
      blobs: group(rDrop, [
        [0, uni],
        [1, { buffer: at.blobs }],
      ]),
      foam: group(rFroth, [
        [0, uni],
        [2, { buffer: at.foam }],
        [3, at.vol.createView()],
        [4, smp],
      ]),
      bubbles: group(rBub, [
        [0, uni],
        [1, { buffer: at.foam }],
        [2, at.vol.createView()],
        [3, smp],
      ]),
      hush: pageT ? hush.map((t) => page(rHush, t)) : null,
      paint: pageT ? hush.map((t) => page(rComp, t)) : null,
    };
  };
  let water: Water;
  let binds: ReturnType<typeof bind> | null = null;

  const paint: Paint = {
    passes: ["march", "rays", "melt", "drops", "hush", "paint"],
    get scale() {
      return Math.sqrt((tex.c.width * tex.c.height) / (net[0] * net[1]));
    },
    get unlit() {
      return unlit;
    },
    get ready() {
      return !!binds?.paint;
    },
    size(nw, nh, dpr, tier) {
      for (const t of Object.values(tex ?? {})) t.destroy();
      w = nw;
      h = nh;
      tex = targets(dpr, tier);
      unlit = true;
    },
    wire(now) {
      water = now;
      binds = bind(water);
    },
    page(p) {
      if (!pageT || pageT.width !== p.width || pageT.height !== p.height) {
        pageT?.destroy();
        pageT = target(p.width, p.height, "rgba8unorm", TEX.COPY_DST);
        binds = bind(water);
      }
      device.queue.copyExternalImageToTexture(
        { source: p },
        /* the ink alone: what is behind it is the water's business */
        { texture: pageT, premultipliedAlpha: true },
        [p.width, p.height],
      );
    },
    draw(enc, blobs, clocked) {
      const g = binds;
      if (!g?.paint || !g.hush) return;
      const last = g.hush[turn];
      turn = 1 - turn;
      const composite = g.paint[turn];
      unlit = false;
      const pass = (
        name: string,
        views: GPUTexture[],
        fn: (p: GPURenderPassEncoder) => void,
        keep = false,
      ): void => {
        const p = enc.beginRenderPass({
          colorAttachments: views.map((t) => ({
            view: t.createView(),
            loadOp: keep ? ("load" as const) : ("clear" as const),
            storeOp: "store" as const,
            clearValue: [0, 0, 0, 0],
          })),
          ...clocked(name),
        });
        fn(p);
        p.end();
      };
      pass("march", [tex.a, tex.b, tex.x], (p) => {
        p.setPipeline(rMarch);
        p.setBindGroup(0, g.march);
        p.draw(3);
      });
      const rays = enc.beginRenderPass({
        ...clocked("rays"),
        colorAttachments: [
          {
            view: tex.m.createView(),
            resolveTarget: tex.c.createView(),
            loadOp: "clear",
            storeOp: "discard",
            clearValue: [0, 0, 0, 0],
          },
        ],
      });
      rays.setPipeline(rCau);
      rays.setBindGroup(0, g.light);
      rays.setIndexBuffer(mesh, "uint32");
      rays.drawIndexed(idx.length);
      rays.end();
      pass(
        "melt",
        [tex.g],
        (p) => {
          p.setPipeline(rMelt);
          p.setBindGroup(0, g.melt);
          p.draw(3);
        },
        true,
      );
      pass("", [tex.e], (p) => {
        p.setPipeline(rHaze);
        p.setBindGroup(0, g.haze);
        p.draw(3);
      });
      pass("", [tex.f], (p) => {
        p.setPipeline(rShaft);
        p.setBindGroup(0, g.shaft);
        p.draw(3);
      });
      pass("drops", [tex.d], (p) => {
        p.setPipeline(rDrop);
        p.setBindGroup(0, g.drops);
        p.drawIndirect(water.args, 16);
        if (blobs) {
          p.setBindGroup(0, g.blobs);
          p.draw(6, blobs);
        }
        water.streams?.(p);
        p.setPipeline(rFroth);
        p.setBindGroup(0, g.foam);
        p.drawIndirect(water.args, 32);
      });
      pass("hush", [hush[turn]], (p) => {
        p.setPipeline(rHush);
        p.setBindGroup(0, last);
        p.draw(3);
      });
      pass("paint", [ctx.getCurrentTexture()], (p) => {
        p.setPipeline(rComp);
        p.setBindGroup(0, composite);
        p.draw(3);
        p.setPipeline(rBub);
        p.setBindGroup(0, g.bubbles);
        p.drawIndirect(water.args, 32);
      });
    },
  };
  return paint;
};
