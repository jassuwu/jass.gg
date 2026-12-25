/**
 * The permanent sheet. Ops are queued from anywhere and stamped once per frame:
 * scratch (one stamp group, self-overlap resolved) -> fixed (dry pigment, sharp) + wet (suspended
 * pigment and water, low resolution). The wet layer flows only in tiles that are still wet.
 */
import { PAPER } from "../../shared/constants.ts";
import type { BrushStroke, GlyphOpts, Splat, Wash } from "./api.ts";
import { SHEET_CLIP, type Brush } from "./brush.ts";
import { PAPER_RGB, rgb } from "./color.ts";
import { RECT_VS } from "./glsl/common.ts";
import {
  BLUR_FS,
  DRY_FS,
  FLOW_FS,
  MASK_FS,
  IMAGE_FS,
  MASK_VS,
  TRANSFER_FS,
  WASH_FS,
} from "./glsl/sheet.ts";
import {
  bindTex,
  freeTarget,
  into,
  program,
  target,
  type GL,
  type Prog,
  type Target,
} from "./gl.ts";
import { makeRng } from "../../shared/rng.ts";
import { hasGlyph, strokeCount, writeGlyph } from "./glyph.ts";
import { boundsOf, mesh, resetMesh, type Mesh } from "./mesh.ts";
import { blot, ribbon, slab } from "./ribbon.ts";
import { splatMesh } from "./splat.ts";

export type Op =
  | { t: "stroke"; s: BrushStroke; wet: number }
  | { t: "glyph"; ch: string; o: GlyphOpts; wet: number }
  | { t: "splat"; s: Splat }
  | {
      t: "drop";
      x: number;
      y: number;
      r: number;
      vx: number;
      vy: number;
      color: number;
      seed: number;
    }
  | { t: "wash"; w: Wash }
  | {
      t: "image";
      px: HTMLCanvasElement;
      x: number;
      y: number;
      w: number;
      h: number;
      color: number;
    }
  | {
      t: "seal";
      k: string;
      x: number;
      y: number;
      size: number;
      rot: number;
      color: number;
    };

const TX = 16,
  TY = 9;
const CYCLE = 16;
/**
 * What may be stamped in one frame, in whole sheets of paper. A landscape arrives as a hundred
 * strokes at once, which is more than a frame can take. Tiled GPUs reload the entire sheet for
 * every press, so a press costs this much on top of its area, however small it is.
 */
const PER_FRAME = 1.5,
  PRESS = 0.06;

export interface SheetSize {
  fixed: number;
  wet: number;
  steps: number;
}

export interface Sheet {
  add(op: Op): void;
  /** Stamp queued ops, as many as fit in a frame, then let the wet layer run for dt seconds. With 0: all of them. */
  update(dt: number): void;
  clear(): void;
  readonly fixed: Target;
  readonly wet: Target;
  readonly isWet: boolean;
  destroy(): void;
}

export function createSheet(
  gl: GL,
  brush: Brush,
  noise: () => Target,
  paper: () => Target,
  float: boolean,
  scale: number,
  size: SheetSize,
): Sheet {
  const transfer = program(gl, RECT_VS, TRANSFER_FS);
  const flow = program(gl, RECT_VS, FLOW_FS);
  const dry = program(gl, RECT_VS, DRY_FS);
  const maskP = program(gl, MASK_VS, MASK_FS);
  const blur = program(gl, RECT_VS, BLUR_FS);
  const washP = program(gl, RECT_VS, WASH_FS);
  const imageP = program(gl, RECT_VS, IMAGE_FS);

  // instanced rectangles
  const rects = new Float32Array(5 * (TX * TY + 4));
  const rvao = gl.createVertexArray()!,
    rvbo = gl.createBuffer()!;
  gl.bindVertexArray(rvao);
  gl.bindBuffer(gl.ARRAY_BUFFER, rvbo);
  gl.bufferData(gl.ARRAY_BUFFER, rects.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
  gl.vertexAttribDivisor(1, 1);
  const mvao = gl.createVertexArray()!,
    mvbo = gl.createBuffer()!;
  gl.bindVertexArray(mvao);
  gl.bindBuffer(gl.ARRAY_BUFFER, mvbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindVertexArray(null);

  let fixed!: Target,
    scratch!: Target,
    wetA!: Target,
    wetB!: Target,
    maskA!: Target,
    maskB!: Target;
  let steps = 1;
  const make = (s: SheetSize) => {
    const h = (w: number) => Math.round((w * PAPER.h) / PAPER.w);
    fixed = target(gl, s.fixed, h(s.fixed), { float });
    scratch = target(gl, s.fixed, h(s.fixed));
    wetA = target(gl, s.wet, h(s.wet), { float });
    wetB = target(gl, s.wet, h(s.wet), { float });
    maskA = target(gl, 640, h(640), { float });
    maskB = target(gl, 640, h(640), { float });
    steps = s.steps;
  };
  make(size);

  const m: Mesh = mesh(8192);
  const group = new Float32Array([Infinity, Infinity, -Infinity, -Infinity]),
    b = new Float32Array(4);
  let gWet = 0,
    gReplace = 0.3,
    gCount = 0;
  const queue: Op[] = [];
  const ttl = new Int16Array(TX * TY),
    flush = new Uint8Array(TX * TY),
    state = new Uint8Array(TX * TY);
  let acc = 0,
    tick = 0,
    live = 0,
    spent = 0;

  const drawRects = (n: number) => {
    gl.bindVertexArray(rvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, rvbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rects, 0, n * 5);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
  };
  const oneRect = (x0: number, y0: number, x1: number, y1: number) => {
    rects[0] = Math.max(0, x0);
    rects[1] = Math.max(0, y0);
    rects[2] = Math.min(1, x1);
    rects[3] = Math.min(1, y1);
    rects[4] = 0;
    drawRects(1);
  };
  const area = (bb: Float32Array) =>
    Math.max(0, Math.min(1, bb[2]) - Math.max(0, bb[0])) *
    Math.max(0, Math.min(1, bb[3]) - Math.max(0, bb[1]));
  const uv = (bb: Float32Array, pad: number) => {
    bb[0] = (bb[0] - pad - PAPER.x) / PAPER.w;
    bb[2] = (bb[2] + pad - PAPER.x) / PAPER.w;
    bb[1] = (bb[1] - pad - PAPER.y) / PAPER.h;
    bb[3] = (bb[3] + pad - PAPER.y) / PAPER.h;
  };
  /** Keep the tiles under a uv rect simulating for `sec` seconds. */
  const wake = (bb: Float32Array, sec: number) => {
    const t = Math.ceil((sec * 60 * steps) / CYCLE),
      pad = 0.02;
    const x0 = Math.max(0, Math.floor((bb[0] - pad) * TX)),
      x1 = Math.min(TX - 1, Math.floor((bb[2] + pad) * TX));
    const y0 = Math.max(0, Math.floor((bb[1] - pad) * TY)),
      y1 = Math.min(TY - 1, Math.floor((bb[3] + pad) * TY));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * TX + x;
        if (ttl[i] < t) ttl[i] = t;
        flush[i] = 0;
      }
  };

  const useTransfer = (seal: number, seed: number) => {
    gl.useProgram(transfer.p);
    bindTex(gl, 0, scratch, transfer.u.uSrc);
    bindTex(gl, 1, paper(), transfer.u.uPaper);
    bindTex(gl, 2, noise(), transfer.u.uNoise);
    gl.uniform1f(transfer.u.uSeal, seal);
    gl.uniform1f(transfer.u.uSeed, seed);
    gl.uniform2f(transfer.u.uWorld, PAPER.w, PAPER.h);
  };

  /** Move the scratch buffer's contents inside `group` onto the paper. */
  const press = (wet: number, replace: number, seal: number, seed: number) => {
    uv(group, 4);
    spent += PRESS + area(group);
    if (group[0] < 1 && group[1] < 1 && group[2] > 0 && group[3] > 0) {
      const share = float && wet > 0.01 ? 0.08 + 0.46 * wet : 0;
      useTransfer(seal, seed);
      into(gl, fixed);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(transfer.u.uInv, 4 * scale);
      gl.uniform1f(transfer.u.uShare, 1 - share * 0.75);
      gl.uniform1f(transfer.u.uAlpha, replace);
      gl.uniform1f(transfer.u.uSoak, share > 0 ? wet : 0);
      oneRect(group[0], group[1], group[2], group[3]);
      if (share > 0) {
        into(gl, wetA);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(transfer.u.uShare, share);
        gl.uniform1f(transfer.u.uSoak, 0);
        gl.uniform1f(transfer.u.uAlpha, 0.14 + 0.86 * Math.pow(wet, 1.4));
        oneRect(group[0], group[1], group[2], group[3]);
        wake(group, 1.2 + 2.6 * wet);
      }
      gl.disable(gl.BLEND);
      // wipe only what was used
      into(gl, scratch);
      gl.enable(gl.SCISSOR_TEST);
      const x = Math.max(0, Math.floor(group[0] * scratch.w)),
        y = Math.max(0, Math.floor(group[1] * scratch.h));
      gl.scissor(
        x,
        y,
        Math.ceil(group[2] * scratch.w) - x + 1,
        Math.ceil(group[3] * scratch.h) - y + 1,
      );
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
    }
    group[0] = group[1] = Infinity;
    group[2] = group[3] = -Infinity;
  };

  const drawScratch = () => {
    into(gl, scratch);
    brush.draw([m], SHEET_CLIP, 0, PAPER.w / scratch.w, 0.25, "stamp");
    resetMesh(m);
  };
  const flushGroup = () => {
    if (gCount === 0) return;
    drawScratch();
    press(gWet, gReplace, 0, 0);
    gCount = 0;
  };

  const stamp = (op: Op) => {
    if (op.t === "wash") {
      flushGroup();
      wash(op.w);
      return;
    }
    if (op.t === "seal") {
      flushGroup();
      seal(op);
      return;
    }
    if (op.t === "image") {
      flushGroup();
      image(op);
      return;
    }
    const wet =
      op.t === "splat" ? (op.s.wet ?? 0.5) : op.t === "drop" ? 0.35 : op.wet;
    const replace =
      op.t === "stroke" && op.s.opaque
        ? 1
        : op.t === "glyph" && op.o.opaque
          ? 1
          : 0.3;
    if (gCount && (Math.abs(wet - gWet) > 0.02 || replace !== gReplace))
      flushGroup();
    const from = m.n;
    if (op.t === "stroke") {
      const s = op.s;
      ribbon(
        m,
        s.pts,
        s.n ?? s.pts.length >> 2,
        s.color,
        s.alpha ?? 1,
        s.seed,
        0,
        s.fray ?? 0.3,
        false,
        s.frayTail ?? -1,
        s.s0 ?? 0,
      );
    } else if (op.t === "glyph")
      writeGlyph(m, op.ch, { ...op.o, boil: 0, opaque: false }, 0);
    else if (op.t === "splat") splatMesh(m, op.s);
    else {
      const v = Math.hypot(op.vx, op.vy),
        a = Math.atan2(-op.vy, -op.vx),
        k = (op.seed * 0.61803) % 1,
        j = (op.seed * 0.41421) % 1;
      // a drop either sits down round or skids into a comet; in between looks like a guitar pick
      const skid =
        k < 0.45 ? 0.12 * k : Math.min(3.2, v * 0.0022 * (0.4 + k * k * 1.6));
      blot(
        m,
        op.x,
        op.y,
        (op.r * 1.25) / (1 + skid * 0.22),
        a,
        1 + skid,
        op.color,
        0.95,
        1,
        op.seed,
        1,
        0,
        false,
      );
      if (op.r > 1.6 && skid > 0.5) {
        // the bead that broke off the front and kept going
        const d = op.r * (2.2 + skid * 1.4 + j * 2),
          q = op.r * (0.16 + 0.3 * j);
        blot(
          m,
          op.x - Math.cos(a) * d,
          op.y - Math.sin(a) * d,
          q,
          a,
          1 + skid * 0.6,
          op.color,
          0.95,
          1,
          op.seed + 0.37,
          0.7,
          0,
          false,
        );
      }
      if (op.r > 3)
        splatMesh(m, {
          x: op.x,
          y: op.y,
          r: op.r * 0.8,
          color: op.color,
          dx: op.vx,
          dy: op.vy,
          spread: Math.min(0.8, v * 0.0008),
          seed: op.seed,
        });
    }
    if (m.n === from) return;
    boundsOf(m, from, b);
    const overlaps =
      op.t !== "drop" &&
      gCount > 0 &&
      b[0] < group[2] &&
      b[2] > group[0] &&
      b[1] < group[3] &&
      b[3] > group[1];
    if (overlaps) {
      // layers of different strokes should build up, so press what is there first
      const keep = m.n - from,
        start = from;
      const tail = m.f.slice(start * 10, (start + keep) * 10);
      m.n = from;
      flushGroup();
      m.runStart[0] = 0;
      m.runOpaque[0] = 0;
      m.runs = 1;
      m.open = false;
      m.f.set(tail);
      m.n = keep;
    }
    gWet = wet;
    gReplace = replace;
    gCount++;
    group[0] = Math.min(group[0], b[0]);
    group[1] = Math.min(group[1], b[1]);
    group[2] = Math.max(group[2], b[2]);
    group[3] = Math.max(group[3], b[3]);
  };

  // ---- wash: mask -> blur -> pigment
  let tri = new Float32Array(3 * 4096);
  let tn = 0;
  const tv = (x: number, y: number) => {
    if (tn + 3 > tri.length) {
      const g = new Float32Array(tri.length * 2);
      g.set(tri);
      tri = g;
    }
    tri[tn++] = x;
    tri[tn++] = y;
    tri[tn++] = 1;
  };
  const disc = (x: number, y: number, r: number) => {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * 6.2832,
        c = ((i + 1) / 20) * 6.2832;
      tv(x, y);
      tv(x + Math.cos(a) * r, y + Math.sin(a) * r);
      tv(x + Math.cos(c) * r, y + Math.sin(c) * r);
    }
  };
  const drawTris = (fill: boolean) => {
    if (!tn) return;
    gl.uniform1f(maskP.u.uFill, fill ? 1 : 0);
    gl.blendEquation(fill ? gl.FUNC_ADD : gl.MAX);
    gl.bindBuffer(gl.ARRAY_BUFFER, mvbo);
    gl.bufferData(gl.ARRAY_BUFFER, tri.subarray(0, tn), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, tn / 3);
    tn = 0;
  };
  const wash = (w: Wash) => {
    const p = w.pts,
      n = Math.floor(p.length / 3);
    if (n < 1) return;
    const closed =
      n > 3 && Math.hypot(p[0] - p[n * 3 - 3], p[1] - p[n * 3 - 2]) < 2;
    let hw = 0;
    b[0] = b[1] = Infinity;
    b[2] = b[3] = -Infinity;
    for (let i = 0; i < n; i++) {
      const r = p[i * 3 + 2];
      hw += r / n;
      b[0] = Math.min(b[0], p[i * 3] - r);
      b[2] = Math.max(b[2], p[i * 3] + r);
      b[1] = Math.min(b[1], p[i * 3 + 1] - r);
      b[3] = Math.max(b[3], p[i * 3 + 1] + r);
    }
    const soft = Math.min(1, Math.max(0, w.soft));
    const rad = 3 + soft * Math.max(closed ? 50 : 8, hw * 1.1);
    into(gl, maskA);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(maskP.p);
    gl.uniform3f(maskP.u.uMx, SHEET_CLIP[0], SHEET_CLIP[1], SHEET_CLIP[2]);
    gl.uniform3f(maskP.u.uMy, SHEET_CLIP[3], SHEET_CLIP[4], SHEET_CLIP[5]);
    gl.bindVertexArray(mvao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (closed && float) {
      for (let i = 1; i < n - 2; i++) {
        tv(p[0], p[1]);
        tv(p[i * 3], p[i * 3 + 1]);
        tv(p[i * 3 + 3], p[i * 3 + 4]);
      }
      drawTris(true);
    }
    // the outline is widened under the blur so soft shapes keep their size
    for (let i = 0; i < n; i++) {
      const x = p[i * 3],
        y = p[i * 3 + 1],
        r = Math.max(p[i * 3 + 2], 0.5);
      disc(x, y, r);
      if (i + 1 < n) {
        const x1 = p[i * 3 + 3],
          y1 = p[i * 3 + 4],
          r1 = Math.max(p[i * 3 + 5], 0.5),
          l = Math.hypot(x1 - x, y1 - y) || 1;
        const nx = -(y1 - y) / l,
          ny = (x1 - x) / l;
        tv(x + nx * r, y + ny * r);
        tv(x - nx * r, y - ny * r);
        tv(x1 + nx * r1, y1 + ny * r1);
        tv(x1 + nx * r1, y1 + ny * r1);
        tv(x - nx * r, y - ny * r);
        tv(x1 - nx * r1, y1 - ny * r1);
      }
    }
    if (closed && float) {
      drawTris(true);
    } else drawTris(false);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);

    uv(b, rad * 1.6 + 70);
    // the mask and its four blurs cost about the same whatever the size
    spent += 0.1 + area(b);
    gl.useProgram(blur.p);
    for (let k = 0; k < 4; k++) {
      into(gl, k & 1 ? maskA : maskB);
      bindTex(gl, 0, k & 1 ? maskB : maskA, blur.u.uSrc);
      gl.uniform1f(blur.u.uFill, k === 0 && closed ? 1 : 0);
      if (k & 1) gl.uniform2f(blur.u.uDir, 0, (rad * 0.8) / PAPER.h);
      else gl.uniform2f(blur.u.uDir, (rad * 0.8) / PAPER.w, 0);
      oneRect(0, 0, 1, 1);
    }

    const c = rgb(w.color);
    gl.useProgram(washP.p);
    bindTex(gl, 0, maskA, washP.u.uSrc);
    bindTex(gl, 1, paper(), washP.u.uPaper);
    bindTex(gl, 2, noise(), washP.u.uNoise);
    gl.uniform1f(washP.u.uSoft, soft);
    gl.uniform1f(washP.u.uSeed, (w.seed % 997) / 997);
    gl.uniform2f(washP.u.uWorld, PAPER.w, PAPER.h);
    const ab = (i: number) =>
      Math.max(-Math.log(Math.max(c[i], 0.012) / PAPER_RGB[i]), 0);
    gl.uniform3f(washP.u.uAbs, ab(0) * scale, ab(1) * scale, ab(2) * scale);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    into(gl, fixed);
    gl.uniform1f(washP.u.uInk, w.ink);
    gl.uniform1f(washP.u.uWater, 0);
    oneRect(b[0], b[1], b[2], b[3]);
    // only water goes into the wet layer: whatever lands on a fresh wash runs into it
    if (float) {
      into(gl, wetA);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(washP.u.uWater, 0.4);
      gl.uniform1f(washP.u.uInk, 0);
      oneRect(b[0], b[1], b[2], b[3]);
      wake(b, 2.4);
    }
    gl.disable(gl.BLEND);
  };

  // ---- seal: red square, characters carved out, pressed unevenly
  const pts = new Float32Array(4 * 24);
  const seal = (o: Extract<Op, { t: "seal" }>) => {
    const chars = [...o.k].filter(hasGlyph).slice(0, 4),
      h = o.size / 2;
    const c = Math.cos(o.rot),
      s = Math.sin(o.rot),
      X = (x: number, y: number) => o.x + x * c - y * s,
      Y = (x: number, y: number) => o.y + x * s + y * c;
    const seed =
      (Math.round(o.x * 7 + o.y * 13) ^ (o.k.charCodeAt(0) || 1)) & 0xffff;
    slab(m, o.x, o.y, h, o.rot, o.color, seed);
    boundsOf(m, 0, group);
    drawScratch();
    // carve
    const layout: [number, number, number][] =
      chars.length <= 1
        ? [[0, 0.01, 1.66]]
        : chars.length === 2
          ? [
              [0, -0.44, 1.0],
              [0, 0.44, 1.0],
            ]
          : chars.length === 3
            ? [
                [0.43, -0.44, 0.96],
                [0.43, 0.44, 0.96],
                [-0.43, 0, 1.0],
              ]
            : [
                [0.43, -0.43, 0.94],
                [0.43, 0.43, 0.94],
                [-0.43, -0.43, 0.94],
                [-0.43, 0.43, 0.94],
              ];
    chars.forEach((ch, i) => {
      const [lx, ly, k] = layout[i],
        cut = 0.052 - Math.min(0.022, strokeCount(ch) * 0.0014);
      writeGlyph(
        m,
        ch,
        {
          x: X(lx * h, ly * h),
          y: Y(lx * h, ly * h),
          size: k * h,
          color: 0,
          rot: o.rot,
          dry: 0,
          seed: seed + i,
          boil: 0,
        },
        0,
        cut,
      );
    });
    // a hand-cut border line just inside the edge
    const q = h * 0.9,
      wl = Math.max(0.5, o.size * 0.011),
      jig = makeRng(seed);
    const cs = [-q, -q, q, -q, q, q, -q, q, -q, -q];
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 3; k++) {
        const f = k / 2,
          x =
            cs[i * 2] * (1 - f) + cs[i * 2 + 2] * f + (jig() - 0.5) * h * 0.02,
          y =
            cs[i * 2 + 1] * (1 - f) +
            cs[i * 2 + 3] * f +
            (jig() - 0.5) * h * 0.02;
        pts[k * 4] = X(x, y);
        pts[k * 4 + 1] = Y(x, y);
        pts[k * 4 + 2] = wl * (0.7 + 0.7 * jig());
        pts[k * 4 + 3] = 1;
      }
      ribbon(m, pts, 3, 0, 1, seed + 50 + i, 0, 0, false);
    }
    into(gl, scratch);
    brush.draw([m], SHEET_CLIP, 0, PAPER.w / scratch.w, 0.25, "carve");
    resetMesh(m);
    // cinnabar paste sits on top of whatever it is pressed on
    press(0, 0.92, 1, (seed % 977) / 977);
  };

  // ---- image: alpha becomes ink density
  const image = (o: Extract<Op, { t: "image" }>) => {
    if (o.w <= 0 || o.h <= 0) return;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.px);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const c = rgb(o.color),
      ab = (i: number) =>
        Math.max(-Math.log(Math.max(c[i], 0.012) / PAPER_RGB[i]), 0);
    gl.useProgram(imageP.p);
    gl.uniform1i(imageP.u.uSrc, 0);
    bindTex(gl, 1, paper(), imageP.u.uPaper);
    gl.uniform3f(imageP.u.uAbs, ab(0), ab(1), ab(2));
    gl.uniform4f(
      imageP.u.uBox,
      (o.x - PAPER.x) / PAPER.w,
      (o.y - PAPER.y) / PAPER.h,
      o.w / PAPER.w,
      o.h / PAPER.h,
    );
    gl.uniform1f(imageP.u.uInv, scale);
    into(gl, fixed);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    oneRect(
      (o.x - PAPER.x) / PAPER.w,
      (o.y - PAPER.y) / PAPER.h,
      (o.x + o.w - PAPER.x) / PAPER.w,
      (o.y + o.h - PAPER.y) / PAPER.h,
    );
    gl.disable(gl.BLEND);
    gl.deleteTexture(tex);
  };

  // ---- wet layer
  // Settling pigment into the full-resolution sheet is the expensive part, so tiles take turns:
  // each one dries once every CYCLE steps, and a step touches only a sixteenth of them.
  const tile = (i: number, n: number, flag: number) => {
    const x = i % TX,
      y = (i / TX) | 0,
      k = n * 5;
    rects[k] = x / TX;
    rects[k + 1] = y / TY;
    rects[k + 2] = (x + 1) / TX;
    rects[k + 3] = (y + 1) / TY;
    rects[k + 4] = flag;
  };
  const step = () => {
    tick++;
    let n = 0;
    for (let i = 0; i < ttl.length; i++) {
      state[i] = 0;
      if (flush[i]) {
        state[i] = 2;
        continue;
      }
      if (ttl[i] <= 0 || (tick + i * 7) % CYCLE) continue;
      state[i] = 1;
      if (--ttl[i] === 0) {
        state[i] = 2;
        flush[i] = 3;
      }
    }
    for (let i = 0; i < ttl.length; i++)
      if (state[i] === 1 || flush[i] === 3) tile(i, n++, state[i]);
    if (n) {
      gl.useProgram(dry.p);
      bindTex(gl, 0, wetA, dry.u.uWet);
      bindTex(gl, 1, paper(), dry.u.uPaper);
      gl.uniform1f(dry.u.uDep, CYCLE / steps);
      into(gl, fixed);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      drawRects(n);
      gl.disable(gl.BLEND);
    }
    n = 0;
    for (let i = 0; i < ttl.length; i++)
      if (ttl[i] > 0 || flush[i]) tile(i, n++, state[i]);
    live = n;
    if (!n) return;
    gl.useProgram(flow.p);
    bindTex(gl, 0, wetA, flow.u.uWet);
    bindTex(gl, 1, paper(), flow.u.uPaper);
    gl.uniform2f(flow.u.uTexel, 1 / wetA.w, 1 / wetA.h);
    gl.uniform1f(flow.u.uDep, CYCLE / steps);
    gl.uniform1f(flow.u.uEvap, 0.0042 / steps);
    gl.uniform1f(flow.u.uDiag, tick & 1);
    into(gl, wetB);
    drawRects(n);
    const t = wetA;
    wetA = wetB;
    wetB = t;
    for (let i = 0; i < flush.length; i++) if (flush[i]) flush[i]--;
  };

  const self: Sheet = {
    get fixed() {
      return fixed;
    },
    get wet() {
      return wetA;
    },
    get isWet() {
      return live > 0;
    },
    add(op) {
      queue.push(op);
    },
    update(dt) {
      if (queue.length) {
        let n = 0;
        for (spent = 0; n < queue.length && (dt <= 0 || spent < PER_FRAME); n++)
          stamp(queue[n]);
        flushGroup();
        if (n === queue.length) queue.length = 0;
        else queue.splice(0, n);
        live = 1;
      }
      if (!float || !live) return;
      acc = Math.min(acc + dt * 60 * steps, 3 * steps);
      while (acc >= 1) {
        acc--;
        step();
      }
    },
    clear() {
      queue.length = 0;
      ttl.fill(0);
      flush.fill(0);
      live = 0;
      gl.clearColor(0, 0, 0, 0);
      for (const t of [fixed, wetA, wetB]) {
        into(gl, t);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    },
    destroy() {
      for (const t of [fixed, scratch, wetA, wetB, maskA, maskB])
        freeTarget(gl, t);
      for (const p of [
        transfer,
        flow,
        dry,
        maskP,
        blur,
        washP,
        imageP,
      ] as Prog[])
        gl.deleteProgram(p.p);
      gl.deleteVertexArray(rvao);
      gl.deleteBuffer(rvbo);
      gl.deleteVertexArray(mvao);
      gl.deleteBuffer(mvbo);
    },
  };
  return self;
}
