/**
 * THE FLOOD, volume engine: the viewport as a shallow tank of real 3D water.
 * This file owns the device, the buffers and the order of the passes; the
 * liquid is in volume-sim.ts and the picture is volume-paint.ts.
 */
import { BUF, compile, HALF, TEX, type Water } from "./volume-kit";
import { createPaint } from "./volume-paint";
import {
  MAX_BODIES,
  MAX_DROPS,
  MAX_SPAWN,
  MAX_STIRS,
  POOL,
  RIP_X,
  RIP_Z,
  SIM,
} from "./volume-sim";
import { SHEET_X, SHEET_Z, SKIN_X, SKIN_Z, skinSize } from "./volume-skin";
import { createStrands, KNOTS, STRAND } from "./volume-strand";
import { turnTank } from "./volume-turn";
import type {
  Body,
  CreateEngine,
  Emit,
  Engine,
  FluidView,
  FrameInput,
} from "./types";

const MAP_READ = 1;

/** Particles the fullest tank may need. Everything scales to meet it. */
const BUDGET = 170000;
/** How full that is: the rise stops at 0.8, hands and boxes push it higher. */
const FULLEST = 0.9;
/** Camera tilt: px of screen per px of depth. */
const TILT = 0.3;
/** Floats in `U` before the boxes, and in all of it. */
const HEAD = 56;
const FLOATS = HEAD + MAX_BODIES * 12 + MAX_STIRS * 8;
const STAGING = 4;

interface Dims {
  dx: number;
  /** Tank depth, px. */
  depth: number;
  gx: number;
  gy: number;
  gz: number;
  /** Last z layer a floating box fills; in front of it runs a sheet of water. */
  back: number;
}

/** The cell size that spends the budget on this viewport. */
function size(w: number, h: number): Dims {
  const slab = Math.min(118, Math.max(84, 60 + w * 0.045));
  const want = Math.cbrt((w * h * FULLEST * slab) / BUDGET) * 2;
  const nx = Math.max(16, Math.round(w / Math.max(9, want)));
  const dx = w / nx;
  const nz = Math.max(5, Math.min(9, Math.round(slab / dx)));
  return {
    dx,
    depth: nz * dx,
    gx: nx + 2,
    gy: Math.ceil(h / dx) + 8,
    gz: nz + 2,
    back: nz - 2,
  };
}

export const createEngine: CreateEngine = async (w0, h0, dpr0, onLost) => {
  let device: GPUDevice | undefined;
  try {
    const adapter = await navigator.gpu?.requestAdapter({
      powerPreference: "high-performance",
    });
    /* a processor pretending to be a card can say yes and never keep up */
    if (!adapter || adapter.info?.isFallbackAdapter) return null;
    /* only the bench reads the clocks, so only the bench asks for them */
    const timing =
      location.hash.startsWith("#flood") &&
      adapter.features.has("timestamp-query");
    device = await adapter.requestDevice(
      timing ? { requiredFeatures: ["timestamp-query"] } : {},
    );
    device.pushErrorScope("out-of-memory");
    device.pushErrorScope("validation");
    const e = await build(device, w0, h0, dpr0, onLost, timing);
    const wrong = await device.popErrorScope();
    const err = (await device.popErrorScope()) ?? wrong;
    if (err || !e) {
      if (err) console.warn("flood/volume:", err.message);
      device.destroy();
      return null;
    }
    return e;
  } catch (e) {
    console.warn("flood/volume:", e);
    device?.destroy();
    return null;
  }
};

async function build(
  device: GPUDevice,
  w0: number,
  h0: number,
  dpr0: number,
  onLost: (broken: boolean) => void,
  timing: boolean,
): Promise<Engine | null> {
  const canvas = document.createElement("canvas");
  let gone = false;
  void device.lost.then(() => {
    if (!gone) onLost(false);
  });
  /* the first one is enough: it would be the same again every frame, under a
     canvas with nothing on it */
  device.addEventListener("uncapturederror", (e) => {
    if (gone) return;
    console.warn("flood/volume:", e.error.message);
    onLost(true);
  });

  let w = w0;
  let h = h0;
  let dpr = dpr0;
  let d = size(w, h);
  /** Only something you hold can be turned over. */
  const turns = matchMedia("(pointer: coarse)").matches;
  const pool = turns ? POOL.phone : POOL.desk;

  const [mSim, paint, strands] = await Promise.all([
    compile(device, `${SIM}\n${STRAND}\nconst POOL = ${pool}u;`),
    createPaint(device, canvas),
    createStrands(device),
  ]);
  if (!mSim || !paint || !strands) return null;

  /* ---- pipelines ---- */

  const sim = (entryPoint: string, constants?: Record<string, number>) =>
    device.createComputePipelineAsync({
      label: entryPoint,
      layout: "auto",
      compute: { module: mSim, entryPoint, constants },
    });

  /** Entry point → the bindings it touches. */
  const uses: Record<string, number[]> = {
    spawn: [0, 1, 2, 10],
    born: [0, 2],
    mkargs: [0, 2, 21],
    pack: [1, 2, 24],
    packed: [2],
    solids: [0, 9],
    clear: [0, 3],
    p2g: [0, 1, 2, 3],
    gridstart: [0, 3, 4, 5, 6, 9, 20],
    diverge: [0, 4, 6, 7, 8, 20],
    red: [0, 6, 7, 8],
    black: [0, 6, 7, 8],
    project: [0, 4, 6, 7, 8],
    g2p: [0, 1, 2, 4, 5, 9, 11, 16, 20],
    froths: [0, 4, 5, 9, 11, 20],
    look: [0, 3, 4, 6, 15, 20],
    vclear: [0, 12],
    splat: [0, 1, 2, 12],
    blur1: [0, 9, 12, 13],
    blur2: [0, 4, 12, 13, 14],
    plumb: [0, 25, 26, 28],
    fathom: [0, 28, 29, 30],
    scout: [0, 13, 27],
    root: [0, 2, 35],
    strand: [0, 1, 35],
    knit: [35],
    cull: [0, 1, 2, 9, 22, 25, 26, 35],
    ripA: [16, 17, 18],
    ripB: [16, 17, 18],
    ripC: [0, 17, 18, 19],
    top: [0, 25, 26, 31],
    shore: [0, 9, 16, 31, 32, 33],
    waveA: [0, 32, 33],
    waveB: [0, 32, 33],
    waveC: [0, 16, 31, 32, 33, 34],
  };
  const names = Object.keys(uses);
  const made = await Promise.all(
    names.map((n) =>
      n === "red" || n === "black"
        ? sim("relax", { RED: n === "red" ? 0 : 1 })
        : sim(n),
    ),
  );
  const pipe: Record<string, GPUComputePipeline> = {};
  names.forEach((n, i) => (pipe[n] = made[i]));

  /* ---- memory ---- */

  const ST = BUF.STORAGE;
  const buf = (bytes: number, usage: number): GPUBuffer =>
    device.createBuffer({ size: Math.ceil(bytes / 16) * 16, usage });
  const smp = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
  });

  const uni = buf(FLOATS * 4, BUF.UNIFORM | BUF.COPY_DST);
  const cnt = buf(32, ST | BUF.COPY_DST | BUF.COPY_SRC);
  const args = buf(48, ST | BUF.INDIRECT);
  const spawns = buf(MAX_SPAWN * 32, ST | BUF.COPY_DST);
  const foam = buf(pool * 32, ST | BUF.COPY_DST);
  const drops = buf(MAX_DROPS * 32, ST);
  const blobs = buf(64 * 32, ST | BUF.COPY_DST);
  /* hits on the ripples, then hits on the small waves: `dimple` says where */
  const imp = buf((RIP_X * RIP_Z + SKIN_X * SKIN_Z) * 4, ST);
  const ripH = buf(RIP_X * RIP_Z * 4, ST);
  const ripV = buf(RIP_X * RIP_Z * 4, ST);
  const ripT = device.createTexture({
    size: [RIP_X, RIP_Z],
    format: HALF,
    usage: TEX.STORAGE_BINDING | TEX.TEXTURE_BINDING,
  });

  const skH = buf(SHEET_X * SHEET_Z * 4, ST | BUF.COPY_DST);
  const skV = buf(SHEET_X * SHEET_Z * 8, ST | BUF.COPY_DST);

  /** What depends on the cell size and the viewport. */
  const hold = () => {
    const cells = d.gx * d.gy * d.gz;
    const vx = (d.gx - 2) * 2;
    const vy = (d.gy - 2) * 2;
    const vz = (d.gz - 2) * 2;
    const rows = Math.ceil(h / d.dx);
    const cols = d.gx - 2;
    const sheet = skinSize(w, h, d.depth, turns);
    return {
      cells,
      vx,
      vy,
      vz,
      rows,
      cols,
      sheet,
      ga: buf(cells * 32, ST),
      vel: buf(cells * 16, ST),
      old: buf(cells * 16, ST),
      geo: buf(cells * 16, ST),
      cell: buf(cells * 16, ST),
      dens: buf(cells * 4, ST),
      q: buf(cells * 4, ST | BUF.COPY_DST),
      solid: buf(d.gx * d.gy * 32, ST),
      va: buf(vx * vy * vz * 4, ST),
      vb: buf(vx * vy * vz * 4, ST),
      plumbed: buf(vx * vy * 4, ST),
      fathoms: buf(vx * vy * 16, ST),
      depth: device.createTexture({
        size: [vx, vy],
        format: HALF,
        usage: TEX.STORAGE_BINDING | TEX.TEXTURE_BINDING,
      }),
      occ: buf(vx * vy * 8, ST),
      crest: buf(
        (Math.ceil((sheet.cell * sheet.across * 2) / d.dx) + 1) * vz * 16,
        ST,
      ),
      view: buf(cols * rows * 16, ST | BUF.COPY_SRC),
      vol: device.createTexture({
        size: [vx, vy, vz],
        dimension: "3d",
        format: HALF,
        usage: TEX.STORAGE_BINDING | TEX.TEXTURE_BINDING,
      }),
      skin: device.createTexture({
        size: [sheet.across, sheet.deep],
        format: HALF,
        usage: TEX.STORAGE_BINDING | TEX.TEXTURE_BINDING,
      }),
      staging: Array.from({ length: STAGING }, () => ({
        b: device.createBuffer({
          size: cols * rows * 16 + 16,
          usage: BUF.COPY_DST | BUF.MAP_READ,
        }),
        busy: false,
      })),
    };
  };
  type Hold = ReturnType<typeof hold>;
  const drop = (m: Hold): void => {
    for (const b of [
      m.ga,
      m.vel,
      m.old,
      m.geo,
      m.cell,
      m.dens,
      m.q,
      m.solid,
      m.va,
      m.vb,
      m.plumbed,
      m.fathoms,
      m.occ,
      m.crest,
      m.view,
    ])
      b.destroy();
    m.vol.destroy();
    m.skin.destroy();
    m.depth.destroy();
    for (const s of m.staging) s.b.destroy();
  };

  const capacity = (): number =>
    Math.ceil(((w * h * 1.05 * d.depth) / (d.dx / 2) ** 3) * 0.97);
  let cap = capacity();
  const PU = ST | BUF.COPY_DST | BUF.COPY_SRC;
  let parts = buf((cap + 64) * 32, PU);
  let spare: GPUBuffer | null = null;
  let mem = hold();

  let tier = 0;
  paint.size(w, h, dpr, tier);
  let rough = 0;
  let slaps = 0;
  let beaten = 0;

  /* ---- bind groups, made once per set of buffers ---- */

  const binds: Record<string, GPUBindGroup> = {};
  const wire = (): void => {
    const all: Record<number, GPUBindingResource> = {
      0: { buffer: uni },
      1: { buffer: parts },
      2: { buffer: cnt },
      3: { buffer: mem.ga },
      4: { buffer: mem.vel },
      5: { buffer: mem.old },
      6: { buffer: mem.geo },
      7: { buffer: mem.cell },
      8: { buffer: mem.q },
      9: { buffer: mem.solid },
      10: { buffer: spawns },
      11: { buffer: foam },
      12: { buffer: mem.va },
      13: { buffer: mem.vb },
      14: mem.vol.createView(),
      15: { buffer: mem.view },
      16: { buffer: imp },
      17: { buffer: ripH },
      18: { buffer: ripV },
      19: ripT.createView(),
      20: { buffer: mem.dens },
      21: { buffer: args },
      22: { buffer: drops },
      25: mem.vol.createView(),
      26: smp,
      27: { buffer: mem.occ },
      28: { buffer: mem.plumbed },
      29: { buffer: mem.fathoms },
      30: mem.depth.createView(),
      31: { buffer: mem.crest },
      32: { buffer: skH },
      33: { buffer: skV },
      34: mem.skin.createView(),
      35: { buffer: strands.knots },
    };
    if (spare) all[24] = { buffer: spare };
    for (const n of names) {
      if (n === "pack" && !spare) continue;
      binds[n] = device.createBindGroup({
        layout: pipe[n].getBindGroupLayout(0),
        entries: uses[n].map((binding) => ({
          binding,
          resource: all[binding],
        })),
      });
    }
    const now: Water = {
      uni,
      args,
      drops,
      blobs,
      foam,
      vol: mem.vol,
      occ: mem.occ,
      depth: mem.depth,
      rip: ripT,
      skin: mem.skin,
      streams: strands.draw,
    };
    strands.wire(uni, mem.vol, smp);
    paint.wire(now);
  };
  wire();

  /** No small waves. */
  const still = (): void => {
    const enc = device.createCommandEncoder();
    enc.clearBuffer(skH);
    enc.clearBuffer(skV);
    device.queue.submit([enc.finish()]);
  };

  /* ---- the CPU's side of it ---- */

  const mkView = (): FluidView => ({
    cols: mem.cols,
    rows: mem.rows,
    cell: d.dx,
    data: new Float32Array(mem.cols * mem.rows * 4),
  });
  let view = mkView();
  /** px² one particle stands for. */
  let grain = (d.dx / 2) ** 3 / d.depth;
  let alive = 0;
  /** Particles handed over since the readback that said `alive`. */
  const handed: number[] = [];
  let sent = 0;
  let epoch = 0;
  let pending: Promise<void>[] = [];

  /** Under a box the water is where it would have been without the box. */
  const heal = (a: Float32Array, cols: number, rows: number): void => {
    for (let j = 0; j < rows; j++) {
      let last = -1;
      for (let i = 0; i <= cols; i++) {
        if (i < cols && a[(j * cols + i) * 4 + 3] < 0.93) continue;
        if (i - last > 1) {
          const l = last >= 0 ? (j * cols + last) * 4 : -1;
          const r = i < cols ? (j * cols + i) * 4 : -1;
          for (let k = last + 1; k < i; k++) {
            const t = (k - last) / (i - last);
            const o = (j * cols + k) * 4;
            for (let c = 0; c < 3; c++) {
              const lv = l >= 0 ? a[l + c] : r >= 0 ? a[r + c] : a[o + c];
              const rv = r >= 0 ? a[r + c] : lv;
              a[o + c] = lv + (rv - lv) * t;
            }
          }
        }
        last = i;
      }
    }
  };

  /* ---- emission ---- */

  const fresh = new Float32Array(MAX_SPAWN * 8);
  let nFresh = 0;
  let carry = 0;
  /** Each jet as it left last frame, so a jet that swings swings smoothly. */
  let jets: { x: number; y: number; vx: number; vy: number }[] = [];
  const pour = (
    es: readonly Emit[],
    dt: number,
    gx: number,
    gy: number,
  ): void => {
    const s = d.dx / 2;
    const was = jets;
    jets = es.map((e) => ({ x: e.x0, y: e.y0, vx: e.vx, vy: e.vy }));
    for (let j = 0; j < es.length; j++) {
      const e = es[j];
      const p = was[j];
      const same = p && Math.hypot(p.x - e.x0, p.y - e.y0) < 14;
      const pvx = same ? p.vx : e.vx;
      const pvy = same ? p.vy : e.vy;
      const len = Math.hypot(e.x1 - e.x0, e.y1 - e.y0);
      const area = len * 2 * e.r + (len > 0 ? 0 : Math.PI * e.r * e.r);
      const exact = area / grain + carry;
      const n = Math.min(MAX_SPAWN - nFresh, Math.floor(exact));
      carry = Math.min(4, exact - n);
      if (n <= 0) continue;
      /* a real drop is round and holds far less than a slab of tank: it leaves
         small and swells to its share when it lands */
      const true3 =
        len > 0
          ? Math.PI * e.r * e.r * len
          : (4 / 3) * Math.PI * e.r * e.r * Math.min(e.r, d.depth / 2);
      const vol = Math.max(0.012, Math.min(1, true3 / (n * s * s * s)));
      if (len > 0 && Math.hypot(e.vx, e.vy) > 160) {
        /* down to the water, if nothing is in the way */
        const drop = h - engine.wet / w - e.y0;
        const down = Math.max(400, gy);
        const lands =
          (Math.sqrt(Math.max(0, e.vy * e.vy + 2 * down * drop)) - e.vy) / down;
        strands.add(e, nFresh, n, lands);
      }
      const z = d.depth * 0.42;
      for (let i = 0; i < n; i++) {
        const t = len > 0 ? 1 - (i + Math.random()) / n : 0;
        /* the far end of a jet left first and has been falling since; without
           this every frame shows as one bead on a string */
        const age = t * dt;
        let a = 0;
        let b = 0;
        let c = 0;
        do {
          a = Math.random() * 2 - 1;
          b = Math.random() * 2 - 1;
          c = Math.random() * 2 - 1;
        } while (a * a + b * b + c * c > 1);
        const k = (len > 0 ? 0.42 : 0.72) * e.r;
        const o = nFresh++ * 8;
        const zz = Math.max(2, Math.min(d.depth - 2, z + c * k));
        fresh[o] =
          (e.x0 +
            (e.x1 - e.x0 + (pvx - e.vx) * age) * t +
            a * k +
            0.5 * gx * age * age) /
            d.dx +
          1;
        fresh[o + 1] =
          (h -
            (e.y0 +
              (e.y1 - e.y0 + (pvy - e.vy) * age) * t +
              b * k +
              0.5 * gy * age * age) +
            (zz - d.depth * 0.42) * TILT) /
            d.dx +
          1;
        fresh[o + 2] = zz / d.dx + 1;
        fresh[o + 3] = vol;
        fresh[o + 4] = (e.vx + (pvx - e.vx) * t + gx * age) / d.dx;
        fresh[o + 5] = -(e.vy + (pvy - e.vy) * t + gy * age) / d.dx;
        fresh[o + 6] = 0;
        fresh[o + 7] = 0.06;
      }
    }
  };

  /* ---- uniforms ---- */

  const raw = new ArrayBuffer(FLOATS * 4);
  const f32 = new Float32Array(raw);
  const u32 = new Uint32Array(raw);
  let clock = 0;
  let last: readonly Body[] = [];
  let boxes = 0;
  /** Cells of water from floor to surface, roughly, whichever side is the
   * floor. */
  const column = (): number => {
    const tall =
      Math.abs(Math.cos(turned)) + (w / h) * Math.abs(Math.sin(turned));
    const each = 8 * (d.gx - 2) * (d.gz - 2);
    return Math.max(8, Math.min(d.gy - 2, (1.15 * alive) / each) * tall);
  };
  /* A slap throws a crown, and slaps in one spot faster than a crown can fall
     would flash that part of the page. So a spot throws one at most every
     0.75s, the more breath it has had the bigger, and slaps in between only
     nudge the water, or they would shake the monitor's dark edge eight times a
     second. Past 0.8 the spray of a single crown is enough to flash. */
  const spots: { x: number; y: number; t: number }[] = [];
  const vigour = (x: number, y: number): number => {
    const s = spots.find((p) => Math.hypot(p.x - x, p.y - y) < 280);
    const rest = s ? clock - s.t : 9;
    if (rest < 0.75) return 0.04;
    if (s) spots.splice(spots.indexOf(s), 1);
    if (spots.length > 7) spots.shift();
    spots.push({ x, y, t: clock });
    return Math.min(0.8, 0.1 + rest * 0.48);
  };
  /* A box bobbing against a wall feeds the tank's own three-second slosh, a
     little more than the water loses by itself, and it would never lie still
     again. So water nobody has touched for a while loses a little more. */
  let alone = 0;
  /** Where gravity pointed half a second ago: a slow tilt is a touch too. */
  let held = [0, 1, 0];
  const rest = (f: FrameInput): number => {
    const g = Math.hypot(f.gx, f.gy, f.gz) || 1;
    const now = [f.gx / g, f.gy / g, f.gz / g];
    const moved = Math.hypot(...now.map((v, i) => v - held[i])) > 0.035;
    const late = 1 - Math.exp(-f.dt / 0.5);
    held = held.map((v, i) => v + (now[i] - v) * late);
    const thrown = f.kick.x || f.kick.y || f.kick.z;
    const busy = f.stirs.length || f.emits.length || f.drain || thrown;
    alone = busy || moved ? 0 : alone + f.dt;
    return Math.min(6, Math.max(0, alone - 2));
  };
  /* Which way is up, for the picture and the small waves: the angle in the
     glass, clockwise from the top of the screen, and how much of gravity lies in
     the glass at all. A shake turns gravity 50 degrees and back four times a
     second and the water hardly follows, so these come a quarter of a second
     late, or the waterline and the camera would swing with the hand. New water
     starts right. Flat on a table there is no up in the glass, and it stays
     where it was. */
  let turned = 0;
  let share = 1;
  let throwing = false;
  let seed = 0;
  /** Which way it is held, whether it is thrown: `tilt`, `kick`, `up`, `skin`. */
  const lie = (f: FrameInput, dt: number, steps: number): number[] => {
    const inGlass = Math.hypot(f.gx, f.gy);
    const g = Math.hypot(inGlass, f.gz) || 1;
    const soon = flat > 0 ? 1 : 1 - Math.exp(-f.dt / 0.25);
    if (inGlass > 0.08 * g) {
      const off = Math.atan2(-f.gx, f.gy) - turned;
      turned += Math.atan2(Math.sin(off), Math.cos(off)) * soon;
    }
    share += (inGlass / g - share) * soon;
    const out = Math.sqrt(Math.max(0, 1 - share * share));
    const k = Math.min(1, Math.max(0, (out - 0.85) / 0.12));
    const { x, y, z } = f.kick;
    const kicked = x !== 0 || y !== 0 || z !== 0;
    if (kicked && !throwing) seed = Math.random();
    throwing = kicked;
    const each = steps ? 1 / (d.dx * steps) : 0;
    const { cell, across, deep } = mem.sheet;
    // prettier-ignore
    return [
      f.gz / d.dx, f.loose ? (-3 * g * dt) / d.dx : -1e9, 0, k * k * (3 - 2 * k),
      x * each, -y * each, z * each, seed,
      Math.sin(turned), Math.cos(turned), share, f.dt,
      cell, across, deep, Math.min(1, inGlass / 2000),
    ];
  };
  let roof: FrameInput["bodies"][number] | null = null;
  const load = (f: FrameInput, dt: number, steps: number): void => {
    /* how hard to over-relax the pressure: the best value climbs with the
       depth of the column, and a phone's is twice as many cells as a desk's */
    const relax = 2 / (1 + Math.sin(Math.PI / (2 * column())));
    u32.set(
      [d.gx, d.gy, d.gz, d.back, mem.vx, mem.vy, mem.vz, relax * 4096],
      0,
    );
    /* The net of light swings about under every ripple, and where tears land or
       a hand slaps it flashes more than the spray does. So it always comes a
       tenth of a second late, which quiet water never shows, and later still
       while the water is being slapped and until the ripples from that have
       run out. A new texture has to start lit. */
    const slapped = f.stirs.some((s) => s.push > 0);
    const thrown = f.kick.x || f.kick.y || f.kick.z;
    rough = slapped || thrown ? 1 : Math.max(0, rough - f.dt * 0.45);
    /* One slap is a splash to look at. Only water that is thrown, or
       slapped again before the last one has run out, is beaten: that's what
       takes the colour out of spray on a white page and brings on the veil. */
    slaps = thrown ? 3 : Math.max(0, slaps - f.dt * 0.6) + (slapped ? 1 : 0);
    slaps = Math.min(4, slaps);
    const rage = Math.min(1, Math.max(0, slaps - 1.1) / 0.3);
    beaten += (rage - beaten) * Math.min(1, f.dt * 5);
    const ease = paint.unlit ? 9 : f.dt * 0.5 * 0.3 ** rough;
    f32.set([w, h, d.dx, d.depth, dt, clock, Math.random(), ease], 8);
    const gl = Math.hypot(f.gx, f.gy, f.gz) / d.dx;
    f32.set([f.gx / d.dx, -f.gy / d.dx, gl, beaten], 16);
    /* the tail of a draining: 0 while it is a tank, 1 when it is a film */
    const low = Math.min(1, Math.max(0, (190 - engine.wet / w) / 150));
    const ebb = f.drain ? low * low * (3 - 2 * low) : 0;
    boxes = 0;
    /* The monitor stops damming the tank before the last of it is out, but the
       water still on top of it runs off its edges, it doesn't fall through. */
    const big = f.bodies.find((b) => b.solid && b.hw >= 60);
    roof = f.drain ? (big ?? roof) : null;
    const open = !big || ebb > 0.6;
    const all = roof && roof !== big ? [...f.bodies, roof] : f.bodies;
    for (const b of all) {
      if (!b.solid || boxes >= MAX_BODIES) continue;
      /* words wash up round the hole, and must not be what corks it */
      if (ebb > 0.05 && b.hw < 60) continue;
      if (b.y + b.hh < -200 || b.y - b.hh > h + 200) continue;
      f32.set(
        [
          b.x / d.dx + 1,
          (h - b.y) / d.dx + 1,
          b.hw / d.dx,
          b.hh / d.dx,
          Math.cos(b.a),
          Math.sin(b.a),
          b.vx / d.dx,
          -b.vy / d.dx,
          -b.w,
          b === roof && open ? 1 : 0,
          0,
          0,
        ],
        HEAD + boxes++ * 12,
      );
    }
    const S = HEAD + MAX_BODIES * 12;
    const ns = Math.min(MAX_STIRS, f.stirs.length);
    for (let i = 0; i < ns; i++) {
      const s = f.stirs[f.stirs.length - ns + i];
      f32.set(
        [
          s.x0 / d.dx + 1,
          (h - s.y0) / d.dx + 1,
          s.x1 / d.dx + 1,
          (h - s.y1) / d.dx + 1,
          Math.max(1.2, s.r / d.dx),
          s.vx / d.dx,
          -s.vy / d.dx,
          s.push > 0 && steps
            ? ((s.push / d.dx) *
                vigour(s.x0, s.y0) *
                Math.min(1, 0.4 + w / 1600)) /
              steps
            : 0,
        ],
        S + i * 8,
      );
    }
    u32.set([boxes, dt > 0 ? ns : 0, nFresh, cap], 20);
    f32.set(
      [
        f.drain ? f.drain.x / d.dx + 1 : 0,
        f.drain ? Math.max(0.8, (f.drain.r * (0.64 + 0.5 * ebb)) / d.dx) : 0,
        f.drain ? 1 : -rest(f),
        tier,
        f.paper[0],
        f.paper[1],
        f.paper[2],
        f.dark ? 1 : 0,
        TILT,
        d.depth * 0.42,
        paint.scale,
        engine.wet / w,
        /* the skin keeps its scale on a phone and simply runs off the page */
        Math.max(w, 1000),
        Math.max(h * 0.85, 560),
        d.dx / 17,
        ebb,
        ...lie(f, dt, steps),
      ],
      24,
    );
    device.queue.writeBuffer(uni, 0, raw);
  };

  /* ---- timing, for the bench only ---- */

  const PASSES = ["sim", "field", ...paint.passes];
  const Q = PASSES.length * 2;
  const qs = timing
    ? device.createQuerySet({ type: "timestamp", count: Q })
    : null;
  const qb = buf(Q * 8, BUF.QUERY_RESOLVE | BUF.COPY_SRC);
  const qr = device.createBuffer({
    size: Q * 8,
    usage: BUF.COPY_DST | BUF.MAP_READ,
  });
  let qBusy = false;
  const spent = new Float32Array(PASSES.length);
  let whole = 0;

  /** Seconds the plug has been out, and when to close the holes next. Not
   * before the last of the crying has landed: it shuffles the array. */
  let drained = 0;
  let due = 1.2;
  let flat = 0;

  const engine: Engine & { gpu: () => object; canvas: HTMLCanvasElement } = {
    canvas,
    get view() {
      return view;
    },
    get wet() {
      return (alive + handed.reduce((a, b) => a + b, 0)) * grain;
    },
    frame(f) {
      if (gone) return;
      if (f.tier !== tier) {
        tier = Math.max(0, Math.min(3, f.tier));
        paint.size(w, h, dpr, tier);
        wire();
      }
      if (f.page) paint.page(f.page);
      if (!paint.ready) return;
      last = f.bodies;

      /* one solve a frame, down to 45 a second. A second one buys nothing you
         can see and is the dearest thing here */
      const steps = f.dt <= 0 ? 0 : Math.max(1, Math.round(f.dt * 65));
      const dt = steps ? f.dt / steps : 0;
      clock += f.dt;
      nFresh = 0;
      if (steps) {
        pour(f.emits, f.dt, f.gx, f.gy);
        strands.tell(clock);
      }
      load(f, dt, steps);
      if (nFresh)
        device.queue.writeBuffer(
          spawns,
          0,
          fresh as Float32Array<ArrayBuffer>,
          0,
          nFresh * 8,
        );
      const busy = steps > 0 || flat > 0;
      if (busy) device.queue.writeBuffer(cnt, 4, new Uint32Array([0]));
      const nb = Math.min(64, f.blobs.length);
      if (nb) {
        const a = new Float32Array(nb * 8);
        for (let i = 0; i < nb; i++) {
          const b = f.blobs[i];
          a.set([b.x, b.y, d.depth * 0.42, b.r, 0, 0, 1, 0], i * 8);
        }
        device.queue.writeBuffer(blobs, 0, a);
      }

      const enc = device.createCommandEncoder();
      const stamp = qs && !qBusy;
      const clocked = (n: string) =>
        stamp && PASSES.includes(n)
          ? {
              timestampWrites: {
                querySet: qs,
                beginningOfPassWriteIndex: PASSES.indexOf(n) * 2,
                endOfPassWriteIndex: PASSES.indexOf(n) * 2 + 1,
              },
            }
          : {};
      const go = (
        p: GPUComputePassEncoder,
        n: string,
        x: number,
        y = 1,
        z = 1,
      ): void => {
        p.setPipeline(pipe[n]);
        p.setBindGroup(0, binds[n]);
        p.dispatchWorkgroups(Math.ceil(x), Math.ceil(y), Math.ceil(z));
      };
      const each = (p: GPUComputePassEncoder, n: string): void => {
        p.setPipeline(pipe[n]);
        p.setBindGroup(0, binds[n]);
        p.dispatchWorkgroupsIndirect(args, 0);
      };
      const wide = (p: GPUComputePassEncoder, n: string, count: number) =>
        go(p, n, Math.min(count, 65536) / 256, Math.ceil(count / 65536));
      const box = (p: GPUComputePassEncoder, n: string): void =>
        go(p, n, d.gx / 4, d.gy / 4, d.gz / 4);

      let pass = enc.beginComputePass(clocked("sim"));
      if (nFresh) {
        go(pass, "spawn", nFresh / 64);
        go(pass, "root", KNOTS / 64);
        go(pass, "born", 1);
      }
      if (busy) go(pass, "mkargs", 1);
      if (steps) {
        go(pass, "solids", d.gx / 8, d.gy / 8);
        /* never fewer to save time: short of this the pool is not coarser, it
           is unstable. Tiers save on pixels instead */
        const loops = Math.round(Math.min(34, 12 + 0.3 * column()));
        for (let i = 0; i < steps; i++) {
          wide(pass, "clear", mem.cells * 8);
          each(pass, "p2g");
          box(pass, "gridstart");
          box(pass, "diverge");
          for (let k = 0; k < loops; k++) {
            go(pass, "red", d.gx / 8, d.gy / 4, d.gz / 4);
            go(pass, "black", d.gx / 8, d.gy / 4, d.gz / 4);
          }
          box(pass, "project");
          each(pass, "g2p");
          go(pass, "froths", pool / 64);
        }
        /* the ripples are a recurrence with its own beat */
        for (let i = Math.max(1, Math.round(f.dt * 120)); i > 0; i--) {
          go(pass, "ripA", RIP_X / 8, RIP_Z / 8);
          go(pass, "ripB", RIP_X / 8, RIP_Z / 8);
        }
        go(pass, "ripC", RIP_X / 8, RIP_Z / 8);
        go(pass, "look", mem.cols / 8, mem.rows / 8);
      }
      pass.end();
      pass = enc.beginComputePass(clocked("field"));
      if (busy) {
        wide(pass, "vclear", mem.vx * mem.vy * mem.vz);
        each(pass, "splat");
        go(pass, "blur1", mem.vx / 4, mem.vy / 4, mem.vz / 4);
        go(pass, "blur2", mem.vx / 4, mem.vy / 4, mem.vz / 4);
        go(pass, "plumb", mem.vx / 8, mem.vy / 8);
        /* it eases in, so new water is looked at until it has */
        for (let i = flat > 0 ? 12 : 1; i > 0; i--)
          go(pass, "fathom", mem.vx / 8, mem.vy / 8);
        if (steps) {
          const { cell, across, deep } = mem.sheet;
          go(pass, "top", (cell * across * 2) / d.dx / 8 + 1, mem.vz / 8);
          go(
            pass,
            "shore",
            (SHEET_X - SKIN_X + across) / 8,
            (SHEET_Z - SKIN_Z + deep) / 8,
          );
          for (let i = Math.max(1, Math.round(f.dt * 120)); i > 0; i--) {
            go(pass, "waveA", across / 8, deep / 8);
            go(pass, "waveB", across / 8, deep / 8);
          }
          go(pass, "waveC", across / 8, deep / 8);
        }
        go(pass, "scout", mem.vx / 8, mem.vy / 8);
        go(pass, "strand", KNOTS / 16);
        for (let i = 1; i <= 6; i++) go(pass, "knit", KNOTS / 64, i);
        each(pass, "cull");
        go(pass, "mkargs", 1);
        flat = 0;
      }
      pass.end();

      /* holes left by the plug, closed every so often */
      let swap = false;
      drained += f.drain ? f.dt : 0;
      if (steps && drained > due) {
        due = drained + 0.3;
        if (!spare) {
          spare = buf((cap + 64) * 32, PU);
          wire();
        }
        enc.clearBuffer(spare);
        const p2 = enc.beginComputePass();
        each(p2, "pack");
        go(p2, "packed", 1);
        p2.end();
        swap = true;
        strands.cut();
      }

      paint.draw(enc, nb, clocked);

      /* the CPU's look at it */
      sent += nFresh;
      const spot = steps ? mem.staging.find((s) => !s.busy) : undefined;
      const m = mem;
      if (spot) {
        enc.copyBufferToBuffer(mem.view, 0, spot.b, 16, m.cols * m.rows * 16);
        enc.copyBufferToBuffer(cnt, 0, spot.b, 0, 16);
      }
      if (stamp) {
        enc.resolveQuerySet(qs, 0, Q, qb, 0);
        enc.copyBufferToBuffer(qb, 0, qr, 0, Q * 8);
      }
      device.queue.submit([enc.finish()]);

      if (swap && spare) {
        [parts, spare] = [spare, parts];
        wire();
      }
      if (spot) {
        spot.busy = true;
        handed.push(sent);
        sent = 0;
        const born = epoch;
        const job = spot.b.mapAsync(MAP_READ).then(
          () => {
            const r = spot.b.getMappedRange();
            if (born === epoch && m === mem) {
              alive = Math.min(cap, new Uint32Array(r, 0, 1)[0]);
              handed.shift();
              view.data.set(new Float32Array(r, 16));
              if (boxes) heal(view.data, m.cols, m.rows);
            }
            spot.b.unmap();
            spot.busy = false;
          },
          () => {},
        );
        pending.push(job);
        void job.then(() => (pending = pending.filter((p) => p !== job)));
      }
      if (stamp) {
        qBusy = true;
        qr.mapAsync(MAP_READ).then(
          () => {
            const t = new BigInt64Array(qr.getMappedRange());
            const all = Number(t[Q - 1] - t[0]) / 1e6;
            if (all > 0 && all < 100) whole += (all - whole) * 0.1;
            for (let i = 0; i < spent.length; i++) {
              const ms = Number(t[i * 2 + 1] - t[i * 2]) / 1e6;
              spent[i] += (ms - spent[i]) * 0.1;
            }
            qr.unmap();
            qBusy = false;
          },
          () => {},
        );
      }
    },
    async settle() {
      await Promise.all(pending);
    },
    fill(depth) {
      const s = d.dx / 2;
      const nx = (d.gx - 2) * 2;
      const nz = (d.gz - 2) * 2;
      const ny = Math.max(0, Math.round(depth / s));
      const all = new Float32Array((Math.min(cap, nx * ny * nz) + 64) * 8);
      let n = 0;
      const solid = last.filter((b) => b.solid);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const x = (i + 0.5) * s;
          const y = h - (j + 0.5) * s;
          const inBox = solid.some((b) => {
            const c = Math.cos(b.a);
            const k = Math.sin(b.a);
            const rx = x - b.x;
            const ry = y - b.y;
            return (
              Math.abs(rx * c + ry * k) < b.hw + 1 &&
              Math.abs(ry * c - rx * k) < b.hh + 1
            );
          });
          for (let k = 0; k < nz && n < cap; k++) {
            if (inBox && k < d.back * 2) continue;
            const o = n++ * 8;
            const J = 0.3;
            all[o] = 1 + (i + 0.5 + (Math.random() - 0.5) * J) / 2;
            all[o + 1] = 1 + (j + 0.5 + (Math.random() - 0.5) * J) / 2;
            all[o + 2] = 1 + (k + 0.5 + (Math.random() - 0.5) * J) / 2;
            all[o + 3] = 1;
          }
        }
      device.queue.writeBuffer(parts, 0, all, 0, (n + 64) * 8);
      device.queue.writeBuffer(
        cnt,
        0,
        new Uint32Array([n, 0, 0, 0, 0, 0, 0, 0]),
      );
      device.queue.writeBuffer(foam, 0, new Float32Array(pool * 8));
      /* start with the weight of the water already carried */
      const q = new Float32Array(mem.cells);
      const g = (2000 / d.dx) * (1 / 120);
      for (let j = 1; j < d.gy - 1; j++) {
        const p = Math.max(0, depth / d.dx - (j - 0.5)) * g;
        for (let k = 1; k < d.gz - 1; k++)
          q.fill(
            p,
            1 + d.gx * (j + d.gy * k),
            d.gx - 1 + d.gx * (j + d.gy * k),
          );
      }
      device.queue.writeBuffer(mem.q, 0, q);
      still();
      strands.cut();
      epoch++;
      handed.length = 0;
      sent = 0;
      alive = n;
      flat = 1;
    },
    resize(nw, nh, nd, quarter = 0) {
      const full = engine.wet / (w * h);
      const wide = !!quarter || nw !== w || engine.wet > 0.95 * nw * nh;
      if (!wide && nh === h && nd === dpr) return;
      const tall = h;
      w = nw;
      h = nh;
      dpr = nd;
      const was = d;
      d = wide ? size(w, h) : { ...was, gy: Math.ceil(h / was.dx) + 8 };
      drop(mem);
      mem = hold();
      if (wide || capacity() > cap) {
        const kept = parts;
        const n = cap;
        cap = capacity();
        parts = buf((cap + 64) * 32, PU);
        if (!wide || quarter) {
          const enc = device.createCommandEncoder();
          enc.copyBufferToBuffer(kept, 0, parts, 0, Math.min(n, cap) * 32);
          device.queue.submit([enc.finish()]);
        }
        kept.destroy();
        spare?.destroy();
        spare = null;
      }
      paint.size(w, h, dpr, tier);
      grain = (d.dx / 2) ** 3 / d.depth;
      view = mkView();
      epoch++;
      handed.length = 0;
      flat = 1;
      wire();
      if (quarter)
        turnTank(device, quarter, { ...was, h: tall }, { ...d, h }, [
          [parts, cap],
          [foam, pool],
        ]);
      else if (wide) {
        engine.fill(full * h);
        /* and what had no room where the monitor is goes on top */
        engine.fill(full * h + Math.max(0, full * h - engine.wet / w));
      }
    },
    destroy() {
      gone = true;
      device.destroy();
    },
    gpu: () => ({
      whole: +whole.toFixed(2),
      ...Object.fromEntries(PASSES.map((n, i) => [n, +spent[i].toFixed(2)])),
      alive,
      cap,
      ...d,
    }),
  };
  return engine;
}
