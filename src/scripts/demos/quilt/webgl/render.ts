import { drawn as finished, letGo } from "@/scripts/let-go";
import type { Bed } from "../bed";
import { projectSky, matrix, type Camera, type Vec3 } from "../place/camera";
import { during, frostAt, packPlots, type Garden } from "../place/garden";
import type { Dye, Light } from "../place/hours";
import {
  DEW_FS,
  DEW_VS,
  DUST_FS,
  DUST_VS,
  FLY_FS,
  FLY_VS,
  HAND_FS,
  SEED_VS,
  WAKE_FS,
  MIST_FS,
  POOL_FS,
  POOL_VS,
} from "./air";
import { flies } from "./flies";
import {
  BRICK_FS,
  BRICK_VS,
  FALLEN_FS,
  FALLEN_VS,
  SIGN_FS,
  SIGN_VS,
  THREAD_FS,
  THREAD_VS,
  things,
} from "./garden";
import {
  bind,
  drop,
  program,
  target,
  texture,
  type GL,
  type Program,
  type Target,
} from "./gl";
import { FRAME_FLOATS } from "./glsl";
import {
  GROUND_FS,
  GROUND_VS,
  SOIL_FS,
  SOIL_PACK_FS,
  crumbMesh,
  groundMesh,
  patchesNear,
  patchMesh,
} from "./ground";
import {
  DOWN_FS,
  FINISH_FS,
  GATHER_FS,
  HALF_FS,
  RAYS_FS,
  SHEET_FS,
  SHEET_VS,
  TENT_FS,
  UP_FS,
  gone,
  sheets,
} from "./lens";
import {
  BLADE,
  breath,
  KINDS,
  PART,
  paints,
  SPELL,
  type Planting,
  type Tuft,
} from "./plant";
import {
  BLADE_FS,
  BLADE_VS,
  FULL_VS,
  NOISE_FS,
  PART_VS,
  SKY_FS,
  TAU_FS,
} from "./scene";
import { samplesOf, screen, type Screen } from "./screen";

/** How hard to work. Weak machines get fewer, wider blades, not less picture. */
export interface Quality {
  /** Most device pixels to a CSS pixel. */
  ratio: number;
  samples: number;
  /** Share of blades kept far off. */
  far: number;
  /** Lens samples. */
  taps: number;
  /** Share of blades planted at all. */
  thin: number;
  /** Points across a patch of ground, and across the few you kneel over. */
  ground: number;
  lumps: number;
}

/** Everything a picture depends on besides the bed itself. */
export interface Moment {
  camera: Camera;
  light: Light;
  dye: Dye;
  /** Seconds on the wind's clock. */
  clock: number;
  /** How hard it's blowing, 1 = a breeze worth watching. */
  wind: number;
  /** The day that's picked out, and how far its light has come up. */
  lit: { week: number; weekday: number; much: number };
  /** How much of each account's grass is standing. */
  stands: readonly number[];
  /**
   * How much of the year has come up, 0 to 1, and how tall the days stand that
   * haven't yet, as a share of what they'll be.
   */
  grown: number;
  least: number;
  /** Seconds since the last picture, for what fades. Null: it's there at once. */
  dt: number | null;
}

/** Where a hand was and where it is now, on the ground. */
export interface Hand {
  from: [number, number];
  to: [number, number];
  radius: number;
  /** 0 to 1. */
  weight: number;
  /** How high the heads are there, for the seed that comes out. 0 is none. */
  heads: number;
}

export interface Renderer {
  /** Onto the canvas, at whatever size that is. */
  draw(m: Moment): void;
  /** Gives back everything that's as big as the canvas, until it's drawn on again. */
  rinse(): void;
  /** Moves the grass on, under a hand if there is one. */
  step(dt: number, hand: Hand | null): void;
  /** How hard it's blowing at a spot, 0 to 1: the shaders' own gusts. */
  gustAt(x: number, z: number, clock: number): number;
  readonly drawn: { blades: number; parts: number };
  /** Milliseconds on the graphics card, when it says. */
  gpu(): number | null;
  /** Whether the card is more than this many frames behind. Past the usual two,
   * another would only queue. */
  behind(most?: number): boolean;
  dispose(): void;
}

/** The way it blows: from a year ago towards today. */
export const WIND = [0.97, 0.24] as const;
const ROW = 2046;
const SOIL = 1024;
/** How far off the ground is still laid lump by lump, in patches. */
const KNEEL = 3.8;
/** Frames the card may be behind before it's left to catch up. */
const AHEAD = 2;

export async function renderer(
  canvas: HTMLCanvasElement,
  bed: Bed,
  planting: Planting,
  garden: Garden,
  quality: Quality,
): Promise<Renderer> {
  const context = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  if (!context) throw new Error("webgl2");
  const gl: GL = context;
  if (!gl.getExtension("EXT_color_buffer_float"))
    gl.getExtension("EXT_color_buffer_half_float");
  gl.getExtension("OES_texture_float_linear");
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;

  // hand them all over first, then wait: the driver compiles side by side
  const p = {
    noise: program(gl, "noise", FULL_VS, NOISE_FS),
    soil: program(gl, "soil", FULL_VS, SOIL_FS),
    pack: program(gl, "pack", FULL_VS, SOIL_PACK_FS),
    tau: program(gl, "tau", FULL_VS, TAU_FS),
    sky: program(gl, "sky", FULL_VS, SKY_FS),
    ground: program(gl, "ground", GROUND_VS, GROUND_FS),
    blade: program(gl, "blade", BLADE_VS, BLADE_FS),
    part: program(gl, "part", PART_VS, BLADE_FS),
    brick: program(gl, "brick", BRICK_VS, BRICK_FS),
    sign: program(gl, "sign", SIGN_VS, SIGN_FS),
    thread: program(gl, "thread", THREAD_VS, THREAD_FS),
    fallen: program(gl, "fallen", FALLEN_VS, FALLEN_FS),
    half: program(gl, "half", FULL_VS, HALF_FS),
    gather: program(gl, "gather", FULL_VS, GATHER_FS),
    tent: program(gl, "tent", FULL_VS, TENT_FS),
    down: program(gl, "down", FULL_VS, DOWN_FS),
    up: program(gl, "up", FULL_VS, UP_FS),
    rays: program(gl, "rays", FULL_VS, RAYS_FS),
    finish: program(gl, "finish", FULL_VS, FINISH_FS),
    sheet: program(gl, "sheet", SHEET_VS, SHEET_FS),
    wake: program(gl, "wake", FULL_VS, WAKE_FS),
    hand: program(gl, "hand", FULL_VS, HAND_FS),
    mist: program(gl, "mist", FULL_VS, MIST_FS),
    dew: program(gl, "dew", DEW_VS, DEW_FS),
    dust: program(gl, "dust", DUST_VS, DUST_FS),
    seed: program(gl, "seed", SEED_VS, DUST_FS),
    fly: program(gl, "fly", FLY_VS, FLY_FS),
    pool: program(gl, "pool", POOL_VS, POOL_FS),
  };
  // asking a program how it went stalls the page until it's done, so don't
  while (
    !gl.isContextLost() &&
    !Object.values(p).every((each) => each.linked())
  )
    await new Promise((later) => setTimeout(later, 8));
  // the first question about each is a trip to the card and back
  let turn = performance.now();
  for (const each of Object.values(p)) {
    each.finish();
    if (performance.now() - turn < SPELL) continue;
    await breath();
    turn = performance.now();
  }
  if (gl.isContextLost()) throw new Error("webgl2: context lost");
  samplesOf(gl);

  const empty = gl.createVertexArray();
  const frame = new Float32Array(FRAME_FLOATS);
  const ubo = gl.createBuffer();
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  gl.bufferData(gl.UNIFORM_BUFFER, frame.byteLength, gl.DYNAMIC_DRAW);

  const full = () => {
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // --- things that never change
  const BYTES = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE] as const;
  const FLOATS = [gl.RGBA32F, gl.RGBA, gl.FLOAT] as const;
  /** Draws once into a texture that tiles, and gives it mipmaps. */
  const bake = (prog: Program, size: number, source?: WebGLTexture) => {
    const tex = texture(gl, size, size, BYTES, gl.LINEAR, gl.REPEAT);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    // prettier-ignore
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, size, size);
    prog.use();
    if (source) bind(gl, prog, "uSource", 0, source);
    full();
    return { tex, fbo };
  };
  const finishBake = ({ tex, fbo }: ReturnType<typeof bake>) => {
    gl.deleteFramebuffer(fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso)
      gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return tex;
  };
  const noise = finishBake(bake(p.noise, 1024));
  const lumps = target(gl, SOIL, SOIL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, lumps.fbo);
  gl.viewport(0, 0, SOIL, SOIL);
  p.soil.use();
  full();
  const soil = finishBake(bake(p.pack, SOIL, lumps.tex));
  drop(gl, lumps);

  // the gusts again, small enough to keep on this side: for the sound of them
  const GUSTS = 64;
  const small = bake(p.noise, GUSTS);
  const gusts = new Uint8Array(GUSTS * GUSTS * 4);
  // into a buffer, and read when the card is done, so the page never waits
  const back = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, back);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, gusts.length, gl.STREAM_READ);
  gl.readPixels(0, 0, GUSTS, GUSTS, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.deleteFramebuffer(small.fbo);
  gl.deleteTexture(small.tex);
  void finished(gl, 5000).then(() => {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, back);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, gusts);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(back);
  });

  await breath();
  const table = (data: Float32Array, count: number, stride: number) => {
    const texels = (count * stride) / 4;
    const rows = Math.max(1, Math.ceil(texels / ROW));
    const padded = new Float32Array(ROW * rows * 4);
    padded.set(data.subarray(0, count * stride));
    return texture(gl, ROW, rows, FLOATS, gl.NEAREST, gl.CLAMP_TO_EDGE, padded);
  };
  const blades = table(planting.blades, planting.bladeCount, BLADE);
  const parts = table(planting.parts, planting.partCount, PART);
  await breath();
  const map = planting.canopy;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const canopy = texture(
    gl,
    map.cols,
    map.rows,
    BYTES,
    gl.LINEAR,
    gl.CLAMP_TO_EDGE,
    map.data,
  );
  const black = texture(
    gl,
    1,
    1,
    BYTES,
    gl.LINEAR,
    gl.CLAMP_TO_EDGE,
    new Uint8Array(4),
  );
  const tau = target(gl, map.cols, map.rows);

  const HAND = 8;
  let hands = [0, 1].map(() => target(gl, map.w * HAND, map.d * HAND));
  let wakes = [0, 1].map(() => target(gl, map.w * HAND, map.d * HAND));
  const POOL = 5;
  const pool = target(gl, map.w * POOL, map.d * POOL);
  for (const t of [...hands, ...wakes, pool]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  const swarm = flies(planting);
  const swarmVao = gl.createVertexArray();
  const swarmBuffer = gl.createBuffer();
  gl.bindVertexArray(swarmVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, swarmBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    16 * Math.max(1, swarm.count),
    gl.DYNAMIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

  const plots = texture(
    gl,
    7,
    Math.max(1, garden.weeks),
    FLOATS,
    gl.NEAREST,
    gl.CLAMP_TO_EDGE,
    packPlots(garden),
  );
  const months = new Float32Array(Math.max(1, bed.weeks) * 4);
  for (const d of bed.days)
    if (!months[d.week * 4 + 3])
      months.set(
        [frostAt(d.season), during(d.season, 0.84, 0.14), 0, 1],
        d.week * 4,
      );
  const year = texture(
    gl,
    months.length / 4,
    1,
    FLOATS,
    gl.NEAREST,
    gl.CLAMP_TO_EDGE,
    months,
  );

  /** `lump` is for loose crumbs, whose points say how far out they are too. */
  const lay = (mesh: ReturnType<typeof groundMesh>, lump = false) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mesh.points, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, lump ? 20 : 0, 0);
    if (lump) {
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 20, 8);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    return { vao, count: mesh.index.length };
  };
  await breath();
  const mesh = lay(groundMesh(Math.max(1, bed.weeks), quality.ground));
  // what's laid patch by patch, close to
  const finer = lay(patchMesh(quality.lumps));
  const crumbs = lay(crumbMesh(quality.lumps * 4), true);
  /** Days with so much grass on them that no crumb would show. */
  const covered = new Set(
    bed.days.filter((d) => d.level > 2).map((d) => `${d.week} ${d.weekday}`),
  );
  const cells = gl.createBuffer();
  for (const { vao } of [finer, crumbs]) {
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cells);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
  }

  await breath();
  const round = things(gl, bed, garden);
  await breath();

  const tints = new Float32Array(KINDS.flatMap((k) => k.tint));
  const [off, through] = paints();
  for (const each of [p.blade, p.part]) {
    each.use();
    gl.uniform3fv(each.u("uTint[0]"), tints);
  }
  gl.uniform3fv(p.part.u("uOff[0]"), off);
  gl.uniform3fv(p.part.u("uThrough[0]"), through);

  // --- who gets drawn: lists of ids, rebuilt when the camera moves
  interface List {
    ids: Uint32Array;
    count: number;
    vao: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
    segs: number;
  }
  const list = (size: number, segs: number): List => {
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, size * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    return { ids: new Uint32Array(size), count: 0, vao, buffer, segs };
  };
  const tiers = [
    list(planting.bladeCount, 10),
    list(planting.bladeCount, 5),
    list(planting.bladeCount, 2),
  ];
  // hairs and petals: the ones that are sharp, and the ones too far off to be
  const partLists = [0, 1].map(() => list(Math.max(1, planting.partCount), 4));

  const LOD = { from: 4, to: 38 };
  const share = (d: number, least: number) => {
    const t = Math.min(1, Math.max(0, (d - LOD.from) / (LOD.to - LOD.from)));
    return 1 + (least - 1) * (t * t * (3 - 2 * t));
  };

  /** Distances as if through the everyday lens: a long one brings things near. */
  const nearer = (c: Camera) => c.tanY / 0.48;

  /** `soft` is how far off things are out of focus. */
  function choose(cam: Camera, soft: number): void {
    for (const t of [...tiers, ...partLists]) t.count = 0;
    const { eye, tanX, tanY, grow } = cam;
    const secV = Math.hypot(1, tanY);
    const secH = Math.hypot(1, tanX);
    const zoom = nearer(cam);
    const near: [number, Tuft, number, number][] = [];
    const see = (patch: Tuft) => {
      const v = [
        patch.x - eye[0],
        patch.top * grow * 0.5 - eye[1],
        patch.z - eye[2],
      ];
      const dot = (a: Vec3) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
      const deep = dot(cam.fwd);
      const r = 0.75 + patch.top * grow * 0.7;
      if (deep < -r) return;
      if (Math.abs(dot(cam.right)) > deep * tanX + r * secH) return;
      if (Math.abs(dot(cam.up)) > deep * tanY + r * secV) return;
      near.push([Math.hypot(v[0], eye[1], v[2]) * zoom, patch, deep, r]);
    };
    planting.patches.forEach(see);
    if (cam.above < 0.98) planting.wild.forEach(see);
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, patch, deep, r] of near) {
      const tier = tiers[d < 6 ? 0 : d < 20 ? 1 : 2];
      const [b0, bn] = patch.blades;
      const n = Math.min(bn, Math.ceil(bn * share(d - 0.7, quality.far)) + 12);
      for (let k = 0; k < n; k++) tier.ids[tier.count++] = b0 + k;
      const [p0, pn] = patch.parts;
      const m = Math.ceil(pn * share(d - 0.7, quality.far));
      partLists.forEach((t, far) => {
        if (far ? deep + r < soft : deep - r > soft) return;
        for (let k = 0; k < m; k++) t.ids[t.count++] = p0 + k;
      });
    }
    for (const t of [...tiers, ...partLists]) {
      if (!t.count) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, t.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, t.ids, 0, t.count);
    }
  }

  // --- a hand, as springs at their own steady pace whatever the frame rate
  let asleep = 9;
  let since = 0;
  function step(dt: number, hand: Hand | null): void {
    since += dt;
    if (hand) shake(hand);
    asleep = hand ? 0 : asleep + dt;
    if (asleep > 5) return;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const steps = Math.min(120, Math.max(1, Math.round(dt * 120)));
    p.wake.use();
    gl.viewport(0, 0, wakes[0].w, wakes[0].h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, wakes[1].fbo);
    bind(gl, p.wake, "uWake", 0, wakes[0].tex);
    // prettier-ignore
    gl.uniform4f(p.wake.u("uTouch"), hand?.radius ?? 1, hand ? 1 : 0, dt, 0);
    if (hand) gl.uniform4f(p.wake.u("uPalm"), ...hand.from, ...hand.to);
    full();
    wakes = [wakes[1], wakes[0]];
    p.hand.use();
    bind(gl, p.hand, "uWake", 1, wakes[0].tex);
    gl.viewport(0, 0, hands[0].w, hands[0].h);
    gl.uniform4f(
      p.hand.u("uTouch"),
      hand?.radius ?? 1,
      hand?.weight ?? 0,
      1 / 120,
      0,
    );
    for (let k = 0; k < steps; k++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hands[1].fbo);
      bind(gl, p.hand, "uState", 0, hands[0].tex);
      if (hand) {
        const [ax, az] = hand.from;
        const [bx, bz] = hand.to;
        const at = (t: number) => [ax + (bx - ax) * t, az + (bz - az) * t];
        const [a, b] = [at(k / steps), at((k + 1) / steps)];
        gl.uniform4f(p.hand.u("uPalm"), a[0], a[1], b[0], b[1]);
      }
      full();
      hands = [hands[1], hands[0]];
    }
  }

  // --- what the hand shakes out of the heads: the last so many of them
  const SEEDS = 256;
  const seeds = new Float32Array(SEEDS * 4).fill(-99);
  const seedVao = gl.createVertexArray();
  const seedBuffer = gl.createBuffer();
  gl.bindVertexArray(seedVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, seedBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  let loose = 0;
  let owed = 0;
  let shaken = -99;
  function shake({ from: [ax, az], to: [bx, bz], heads }: Hand): void {
    if (!heads) return;
    owed += Math.min(4, Math.hypot(bx - ax, bz - az)) * 16;
    if (owed < 1) return;
    for (; owed >= 1; owed--) {
      const t = Math.random();
      seeds.set(
        [ax + (bx - ax) * t, heads, az + (bz - az) * t, since],
        (loose++ % SEEDS) * 4,
      );
    }
    shaken = since;
    gl.bindBuffer(gl.ARRAY_BUFFER, seedBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, seeds);
  }

  // --- a picture
  const queries: WebGLQuery[] = [];
  let gpuMs: number | null = null;
  const drawn = { blades: 0, parts: 0 };

  /**
   * The week a growing year has got to. It goes on past the last one, so that
   * one has time to settle too.
   */
  const front = (m: Moment) => (m.grown < 1 ? m.grown * (bed.weeks + 4) : 1e3);

  /** The nearest and the furthest there's anything to see. */
  const range = ({ eye }: Camera) =>
    [
      Math.max(0.08, (eye[1] - 1.7) * 0.6),
      Math.max(420, eye[1] * 2.2),
    ] as const;

  /** How far off a hand is seen from: 0 among the blades, 1 standing over them. */
  const high = ({ eye }: Camera) =>
    Math.min(1, Math.max(0, (eye[1] - 1.6) / 2.4));

  /** What every shader is told: the Frame block, in the order it's written. */
  function tell(m: Moment, width: number, height: number): void {
    const { camera: c, light: l, dye } = m;
    const { above, eye } = c;
    const [near, far] = range(c);
    frame.set(matrix(c, near, far), 0);
    let i = 16;
    const put = (...v: number[]) => {
      frame.set(v, i);
      i += v.length;
    };
    put(...eye, m.clock);
    // looking straight down, the light comes from higher up, or the year would
    // lie in its own shade
    const lift = [l.from[0], l.from[1] + above * 0.9, l.from[2]];
    const long = Math.hypot(...lift);
    put(...lift.map((v) => v / long), l.moon);
    put(...l.at, l.night);
    // and it's even at any hour, or the graph couldn't be read at midnight: the
    // time of day is only a tint on it
    const even = (v: number[], day: number[], night: number[]) =>
      v.map(
        (x, k) =>
          x + (day[k] + (night[k] - day[k]) * l.night - x) * above * 0.86,
      );
    put(...even(l.sun, [2.35, 2.25, 2.05], [1.25, 1.5, 1.75]), 0);
    for (const v of [l.disc, l.top, l.mid, l.low, l.away, l.glow]) put(...v, 0);
    put(...even(l.over, [0.21, 0.255, 0.3], [0.135, 0.18, 0.255]), 0);
    put(...l.under, 0);
    put(...l.haze, l.thick);
    put(l.mist, l.cloud, l.stars, 0);
    put(l.dew, l.dust, l.flies, m.least);
    put(Math.max(1, bed.weeks), front(m), c.grow, above);
    const focal = height / 2 / c.tanY;
    put(width, height, 1 / focal, focal);
    put(c.focus, c.lens / (2 * c.focus), 0.017 * height, near);
    put(...WIND, m.wind * 0.5 * (1 - 0.3 * above), high(c));
    put(map.x0, map.z0, 1 / map.w, 1 / map.d);
    put(...c.right, c.tanX);
    put(...c.up, c.tanY);
    put(...c.fwd, far);
    put(m.lit.week, m.lit.weekday, m.lit.much, 0);
    for (const row of dye.grass) put(...row, 0);
    put(...dye.soil, 0);
    // so that it comes out of the last pass as exactly the page's own colour
    put(...dye.page.map((v) => -Math.log(1 - Math.min(0.98, v)) / 1.9), 0);
    for (let k = 0; k < 12; k++) put(m.stands[k] ?? 1);
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, frame);
    const ramp = new Float32Array(dye.ramp.flat());
    for (const each of [p.ground, p.blade, p.part]) {
      each.use();
      gl.uniform3fv(each.u("uRamp[0]"), ramp);
    }
  }

  function paint(m: Moment, s: Screen, onto: WebGLFramebuffer | null): void {
    const { camera: cam, light } = m;
    const { width, height } = s;
    const pass = (t: Target, prog: Program, src?: Target) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.w, t.h);
      from(prog, src);
    };
    const from = (prog: Program, src?: Target) => {
      prog.use();
      if (!src) return;
      bind(gl, prog, "uColour", 0, src.tex);
      gl.uniform2f(prog.u("uTexel"), 1 / src.w, 1 / src.h);
    };
    const down = 1 - cam.above;

    const open = cam.lens > 0.0005;
    // blur in pixels of something infinitely far away
    const most = open ? ((cam.lens / cam.focus) * height) / 4 / cam.tanY : 0;
    const soft = gone(most, cam.focus, 0.5);

    tell(m, width, height);
    choose(cam, soft);
    round.look(cam, width, height, m.dt, front(m));

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    pass(tau, p.tau);
    bind(gl, p.tau, "uCanopy", 1, canopy);
    bind(gl, p.tau, "uHand", 2, hands[0].tex);
    gl.uniform1f(
      p.tau.u("uParted"),
      asleep > 5 ? 0 : 1 - Math.min(1, high(cam) * 3),
    );
    full();

    // --- fireflies, and the light they drop on the grass
    const lamps = light.flies > 0.01 && swarm.count > 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pool.fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (lamps) {
      gl.bindBuffer(gl.ARRAY_BUFFER, swarmBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, swarm.at(m.clock, cam.grow));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      pass(pool, p.pool);
      gl.uniform1f(p.pool.u("uPer"), POOL);
      gl.bindVertexArray(swarmVao);
      gl.drawArrays(gl.POINTS, 0, swarm.count);
      gl.disable(gl.BLEND);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, s.ms);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    // alpha is kept for how much of a pixel is out of focus
    gl.colorMask(true, true, true, false);
    /** The maps anything standing in the bed might want. */
    const placed = (prog: Program) => {
      prog.use();
      bind(gl, prog, "uNoise", 1, noise);
      bind(gl, prog, "uTau", 2, tau.tex);
      bind(gl, prog, "uFlies", 5, pool.tex);
    };
    const grown = (prog: Program) => {
      placed(prog);
      bind(gl, prog, "uBlades", 3, blades);
      bind(gl, prog, "uHand", 4, hands[0].tex);
      bind(gl, prog, "uYear", 8, year);
      gl.uniform4f(prog.u("uLod"), LOD.from, LOD.to, quality.far, nearer(cam));
    };
    const dug = (prog: Program) => {
      placed(prog);
      bind(gl, prog, "uSoil", 6, soil);
      bind(gl, prog, "uPlots", 9, plots);
    };
    grown(p.blade);
    for (const t of tiers) {
      if (!t.count) continue;
      gl.uniform1f(p.blade.u("uSegs"), t.segs);
      gl.bindVertexArray(t.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, t.segs * 2 + 1, t.count);
    }
    if (light.dew > 0.02 && down > 0.5) {
      grown(p.dew);
      bind(gl, p.dew, "uBefore", 7, s.half.tex);
      tiers.forEach((t, k) => {
        if (!t.count || k > 1) return;
        gl.bindVertexArray(t.vao);
        gl.drawArraysInstanced(gl.POINTS, 0, k ? 2 : 6, t.count);
      });
    }
    placed(p.thread);
    round.thread(p.thread);
    placed(p.brick);
    round.bricks(p.brick);
    dug(p.fallen);
    round.fallen(p.fallen);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    dug(p.ground);
    bind(gl, p.ground, "uCanopy", 3, canopy);
    const close = patchesNear(cam, bed.weeks, KNEEL);
    gl.uniform2f(p.ground.u("uFine"), 0, close.length ? KNEEL : 0);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    if (close.length) {
      gl.uniform2f(p.ground.u("uFine"), quality.lumps, KNEEL);
      gl.bindBuffer(gl.ARRAY_BUFFER, cells);
      const bare = close.filter((at) => !covered.has(at.join(" ")));
      const grassy = close.filter((at) => covered.has(at.join(" ")));
      const at = new Float32Array([...bare, ...grassy].flat());
      gl.bufferData(gl.ARRAY_BUFFER, at, gl.STREAM_DRAW);
      for (const [{ vao, count }, on] of [
        [finer, close.length],
        [crumbs, bare.length],
      ] as const) {
        gl.bindVertexArray(vao);
        gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0, on);
      }
    }

    p.sky.use();
    bind(gl, p.sky, "uNoise", 1, noise);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    full();
    gl.depthMask(true);

    gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    placed(p.sign);
    round.signs(p.sign);
    if (open) {
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      gl.colorMask(false, false, false, true);
      p.sheet.use();
      for (const sheet of sheets(most, cam.focus, range(cam))) {
        gl.uniform2f(p.sheet.u("uSheet"), ...sheet);
        full();
      }
      gl.depthMask(true);
      gl.enable(gl.BLEND);
    }
    // hairs last, blended over everything behind them: dithered, they're dots.
    // a sharp one takes its share of the pixel, a soft one goes with the rest
    // prettier-ignore
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    grown(p.part);
    bind(gl, p.part, "uParts", 6, parts);
    const rows = cam.focus * nearer(cam) < 4 ? 8 : 4;
    gl.uniform1f(p.part.u("uRows"), rows);
    for (const far of [1, 0]) {
      const { vao, count } = partLists[far];
      if (!count) continue;
      gl.colorMask(true, true, true, !far);
      gl.uniform2f(p.part.u("uSoft"), Math.min(soft, 1e6), far);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, rows * 2 + 2, count);
    }
    gl.colorMask(true, true, true, true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // --- out of the multisampled buffer
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.colour.fbo);
    // prettier-ignore
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
      gl.COLOR_ATTACHMENT0,
      gl.DEPTH_ATTACHMENT,
    ]);

    const misty = light.mist > 0.02 && down > 0.02;
    if (misty) {
      pass(s.mist[0], p.mist);
      bind(gl, p.mist, "uDepth", 0, s.depth);
      bind(gl, p.mist, "uNoise", 1, noise);
      bind(gl, p.mist, "uTau", 2, tau.tex);
      full();
      // twice, because the steps were scattered to hide themselves
      pass(s.mist[1], p.tent, s.mist[0]);
      full();
      pass(s.mist[0], p.tent, s.mist[1]);
      full();
    }

    // --- the lens
    pass(s.half, p.half, s.colour);
    bind(gl, p.half, "uDepth", 1, s.depth);
    full();
    if (open) {
      pass(s.soft2, p.gather, s.half);
      gl.uniform1f(p.gather.u("uTaps"), quality.taps);
      full();
      pass(s.soft, p.tent, s.soft2);
      full();
    }
    const focused = open ? s.soft : s.half;

    gl.bindFramebuffer(gl.FRAMEBUFFER, s.dust.fbo);
    gl.viewport(0, 0, s.dust.w, s.dust.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (light.dust > 0.02 && down > 0.05) {
      placed(p.dust);
      bind(gl, p.dust, "uDepth", 0, s.depth);
      const reach = Math.min(34, 2.4 + cam.focus * 1.5);
      const ahead = Math.hypot(cam.fwd[0], cam.fwd[2]) || 1;
      gl.uniform4f(
        p.dust.u("uBox"),
        cam.eye[0] + (cam.fwd[0] / ahead) * reach * 0.5,
        cam.eye[2] + (cam.fwd[2] / ahead) * reach * 0.5,
        reach,
        Math.min(5, 1.2 + cam.focus * 0.3),
      );
      gl.uniform1f(p.dust.u("uBox2"), cam.focus < 6 ? 0.5 : 0.3);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.POINTS, 0, cam.focus < 6 ? 480 : 1100);
      if (since - shaken < 3) {
        placed(p.seed);
        bind(gl, p.seed, "uDepth", 0, s.depth);
        gl.uniform1f(p.seed.u("uNow"), since);
        gl.bindVertexArray(seedVao);
        gl.drawArrays(gl.POINTS, 0, SEEDS);
      }
    }
    if (lamps) {
      p.fly.use();
      bind(gl, p.fly, "uDepth", 0, s.depth);
      gl.bindVertexArray(swarmVao);
      gl.drawArrays(gl.POINTS, 0, swarm.count);
    }
    gl.disable(gl.BLEND);

    let last = focused;
    s.mips.forEach((mip, k) => {
      pass(mip, p.down, last);
      bind(gl, p.down, "uAdd", 1, s.dust.tex);
      gl.uniform1f(p.down.u("uFirst"), k ? 0 : 1);
      full();
      last = mip;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let k = s.mips.length - 1; k > 0; k--) {
      pass(s.mips[k - 1], p.up, s.mips[k]);
      full();
    }
    gl.disable(gl.BLEND);

    // beams from wherever the sun is on screen, or just off it
    const [u, v, deep] = projectSky(cam, light.at);
    const facing = deep > 0 && down > 0.01 && Math.abs(u - 0.5) < 1.2;
    if (facing) {
      const beam = (t: Target, src: Target, long: number, first: number) => {
        pass(t, p.rays, src);
        bind(gl, p.rays, "uDepth", 1, s.depth);
        gl.uniform4f(p.rays.u("uTowards"), u, 1 - v, long, first);
        full();
      };
      beam(s.rays[0], focused, 0.62, 1);
      beam(s.rays[1], s.rays[0], 0.16, 0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
    gl.viewport(0, 0, width, height);
    from(p.finish, s.colour);
    bind(gl, p.finish, "uSoft", 1, open ? s.soft.tex : black);
    bind(gl, p.finish, "uBloom", 2, s.mips[0].tex);
    bind(gl, p.finish, "uRays", 3, facing ? s.rays[1].tex : black);
    bind(gl, p.finish, "uDust", 4, s.dust.tex);
    bind(gl, p.finish, "uMist", 5, misty ? s.mist[0].tex : black);
    gl.uniform1f(p.finish.u("uOpen"), open ? 1 : 0);
    gl.uniform4f(
      p.finish.u("uGrade"),
      0.16,
      light.moon ? 0.1 : 0.2,
      0.022,
      0.4,
    );
    full();

    drawn.blades = tiers.reduce((n, t) => n + t.count, 0);
    drawn.parts = partLists[0].count + partLists[1].count;
  }

  let live: Screen | null = null;
  /** One for every frame the card hasn't got to the end of. */
  const undone: WebGLSync[] = [];
  /**
   * Reads whatever timings are in, before asking for another: with four of them
   * out and nobody looking, a busy card was never timed again.
   */
  const clocked = () => {
    if (!timer) return;
    const broken = gl.getParameter(timer.GPU_DISJOINT_EXT);
    while (
      queries.length &&
      gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)
    ) {
      const q = queries.shift()!;
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      if (!broken) gpuMs = gpuMs === null ? ms : gpuMs * 0.9 + ms * 0.1;
    }
  };

  return {
    draw(m) {
      const { width, height } = canvas;
      if (live?.width !== width || live.height !== height) {
        live?.free();
        live = screen(gl, width, height, quality.samples);
      }
      clocked();
      const query = timer && queries.length < 4 ? gl.createQuery() : null;
      if (query && timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      paint(m, live, null);
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (done) undone.push(done);
      if (!timer || !query) return;
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      queries.push(query);
    },
    rinse() {
      live?.free();
      live = null;
    },
    step,
    gustAt(x, z, clock) {
      const at = (v: number) =>
        ((Math.round(v * GUSTS) % GUSTS) + GUSTS) % GUSTS;
      const u = at(x * 0.021 - WIND[0] * clock * 0.062);
      const v = at(z * 0.034 - WIND[1] * clock * 0.062);
      const t = (gusts[(v * GUSTS + u) * 4] / 255 - 0.46) / 0.34;
      const k = Math.min(1, Math.max(0, t));
      return k * k * (3 - 2 * k);
    },
    drawn,
    gpu: () => gpuMs,
    behind(most = AHEAD) {
      while (
        undone.length &&
        gl.getSyncParameter(undone[0], gl.SYNC_STATUS) !== gl.UNSIGNALED
      )
        gl.deleteSync(undone.shift()!);
      return undone.length > most;
    },
    dispose: () => letGo(gl),
  };
}
