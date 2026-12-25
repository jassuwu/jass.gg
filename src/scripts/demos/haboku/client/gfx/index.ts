/**
 * 破墨 renderer. See api.ts for the contract. As haboku has it, but for four things: it's put together a
 * step at a time so the page never stands still for it, the sheet can be any shape, nothing pulls an old
 * sheet away, and it can soak into the page it's lying on (see `soak`).
 */
import { PAPER } from "../../shared/constants.ts";
import { VERMILION } from "../../shared/identity.ts";
import type { BrushStroke, Camera, Impact, InkRenderer, Soak } from "./api.ts";
import { linked } from "@/scripts/gl-rig";
import { createBrush, type Affine, type Brush } from "./brush.ts";
import { PAPER_RGB, pack } from "./color.ts";
import { createDrops } from "./drops.ts";
import { FULL_VS } from "./glsl/common.ts";
import { COMPOSITE_FS } from "./glsl/composite.ts";
import {
  bindTex,
  freeTarget,
  into,
  made,
  program,
  target,
  type GL,
  type Prog,
  type Target,
} from "./gl.ts";
import { writeGlyph } from "./glyph.ts";
import { Kind, mesh, resetMesh, strip, vert, type Mesh } from "./mesh.ts";
import { NOISE, PAPERS, makeNoise, makePaper } from "./paper.ts";
import { blot, param, ribbon, seedf } from "./ribbon.ts";
import { createSheet, type Sheet } from "./sheet.ts";

export type { InkRenderer } from "./api.ts";

const LAYERS = { back: 0, mid: 1, front: 2, top: 3 } as const;
const DEFAULT_BOIL = 0.35;
/** How hard the camera shakes, next to haboku's own. There it's a game in its own window. Here every edge on the
 *  page would go dark and light for as long as five of them are at it. */
const SHAKE = 0.3;
/** And how fast: haboku's goes eleven times a second, this one four, so a kill throws the page over once and back. */
const SWAY = 0.35;

interface Res {
  noise: Target;
  paper: Target;
  brush: Brush;
  sheet: Sheet;
  comp: Prog;
  cel: Target | null;
}

export interface InkOpts {
  /** The window, in CSS pixels. Another one is another renderer. */
  w: number;
  h: number;
  /** Device pixels to a CSS pixel, for the picture. */
  scale: number;
  /** Texels to a world unit, for what's soaked into the paper. haboku's own is 1.5. */
  dense: number;
  /** The page gets a turn between two steps. */
  breathe(): Promise<void>;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export async function createInk(
  canvas: HTMLCanvasElement,
  gl: GL,
  opts: InkOpts,
): Promise<InkRenderer> {
  let width = 1,
    height = 1,
    density = opts.scale,
    sizeDirty = true,
    dead = false;
  const float = !!(
      gl.getExtension("EXT_color_buffer_float") ||
      gl.getExtension("EXT_color_buffer_half_float")
    ),
    scale = float ? 1 : 0.25;
  const r = {} as Res;

  const cam: Camera = { x: 960, y: 540, zoom: 1, rot: 0 };
  let time = 0,
    frameDt = 0;
  const layers: Mesh[] = [mesh(8192), mesh(16384), mesh(8192), mesh(4096)];
  const drops = createDrops();
  const tone = { dark: 0, warm: 0 };
  let shakeAmt = 0,
    shakeT = 0;
  let imp: {
    kind: number;
    dur: number;
    t: number;
    x: number;
    y: number;
    lines: number;
    hasFocus: boolean;
    /** Where that is in the window, from its first frame on. */
    at?: [number, number];
  } | null = null;
  /** Which burst of lines an impact has. haboku draws them again eighteen times a second for as long as it lasts,
   *  and lets them shake with the camera. Here it's once: with a third set some spots would be black, white and
   *  black again, and that's another flash. They stay where they were, too. */
  let rays = 0;
  let page: WebGLTexture | null = null;
  let wet: Soak | null = null;

  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  const build = async () => {
    gl.getExtension("KHR_parallel_shader_compile");
    const cap = (n: number) => Math.min(Math.round(n), maxTex);
    made.length = 0;
    r.comp = program(gl, FULL_VS, COMPOSITE_FS);
    const noises = NOISE(gl),
      papers = PAPERS(gl);
    r.brush = createBrush(
      gl,
      () => r.noise,
      () => r.paper,
    );
    r.sheet = createSheet(
      gl,
      r.brush,
      () => r.noise,
      () => r.paper,
      float,
      scale,
      {
        fixed: cap(PAPER.w * opts.dense),
        wet: cap(PAPER.w * Math.min(0.533, opts.dense * 0.5)),
        steps: 2,
      },
    );
    const all = made.splice(0);
    while (!linked(gl, all)) await new Promise((done) => setTimeout(done, 8));
    r.noise = makeNoise(gl, noises);
    await opts.breathe();
    r.paper = makePaper(
      gl,
      r.noise,
      papers,
      cap(PAPER.w * Math.min(1.7, opts.dense * 1.14)),
    );
    await opts.breathe();
    r.cel = null;
  };

  const resize = () => {
    sizeDirty = false;
    width = opts.w;
    height = opts.h;
    const w = Math.max(1, Math.min(maxTex, Math.round(width * density))),
      h = Math.max(1, Math.min(maxTex, Math.round(height * density)));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    if (!r.cel || r.cel.w !== w || r.cel.h !== h) {
      freeTarget(gl, r.cel);
      r.cel = target(gl, w, h, { float });
    }
  };

  // ---- matrices, reused every frame
  const wc: Affine = new Float32Array(6),
    uvw: Affine = new Float32Array(6),
    cuv: Affine = new Float32Array(6);
  const matrices = (c: Camera, W: number, H: number) => {
    const co = Math.cos(c.rot),
      si = Math.sin(c.rot),
      z = c.zoom,
      ax = (2 * z) / W,
      ay = (-2 * z) / H;
    wc[0] = co * ax;
    wc[1] = -si * ax;
    wc[2] = -(c.x * co - c.y * si) * ax;
    wc[3] = si * ay;
    wc[4] = co * ay;
    wc[5] = -(c.x * si + c.y * co) * ay;
    for (let i = 0; i < 6; i++) cuv[i] = wc[i] * 0.5;
    cuv[2] += 0.5;
    cuv[5] += 0.5;
    const w = W / z,
      h = H / z;
    uvw[0] = co * w;
    uvw[1] = -si * h;
    uvw[2] = c.x - (co * w) / 2 + (si * h) / 2;
    uvw[3] = -si * w;
    uvw[4] = -co * h;
    uvw[5] = c.y + (si * w) / 2 + (co * h) / 2;
  };
  const rows = (p: Prog, a: string, b: string, m: ArrayLike<number>) => {
    gl.uniform3f(p.u[a], m[0], m[1], m[2]);
    gl.uniform3f(p.u[b], m[3], m[4], m[5]);
  };
  const composite = (cel: Target, W: number, H: number, zoom: number) => {
    const p = r.comp,
      dst = null;
    into(gl, dst, W, H);
    gl.disable(gl.BLEND);
    gl.useProgram(p.p);
    bindTex(gl, 0, r.paper, p.u.uPaper);
    bindTex(gl, 1, r.noise, p.u.uNoise);
    bindTex(gl, 2, r.sheet.fixed, p.u.uFixed);
    bindTex(gl, 3, r.sheet.wet, p.u.uWet);
    bindTex(gl, 4, cel, p.u.uCel);
    rows(p, "uWx", "uWy", uvw);
    gl.uniform1f(p.u.uInv, 1 / scale);
    gl.uniform4f(p.u.uSheet, PAPER.x, PAPER.y, PAPER.w, PAPER.h);
    gl.uniform2f(p.u.uRes, W, H);
    gl.uniform1f(p.u.uPx, 1 / zoom);
    gl.uniform3f(p.u.uPaperRgb, PAPER_RGB[0], PAPER_RGB[1], PAPER_RGB[2]);
    gl.uniform2f(p.u.uTone, tone.dark, tone.warm);
    gl.uniform1f(p.u.uWetOn, r.sheet.isWet ? 1 : 0);
    if (imp) {
      gl.uniform4f(
        p.u.uImpact,
        imp.kind,
        clamp01(imp.t / imp.dur),
        imp.lines,
        rays + Math.min(1, Math.floor(imp.t * 18)),
      );
      if (!imp.at) {
        const fx = imp.hasFocus ? imp.x : cam.x,
          fy = imp.hasFocus ? imp.y : cam.y;
        imp.at = [
          (cuv[0] * fx + cuv[1] * fy + cuv[2]) * W,
          (cuv[3] * fx + cuv[4] * fy + cuv[5]) * H,
        ];
      }
      gl.uniform2f(p.u.uFocus, imp.at[0], imp.at[1]);
    } else gl.uniform4f(p.u.uImpact, 0, 0, 0, 0);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, page);
    gl.uniform1i(p.u.uPage, 5);
    const k = wet;
    gl.uniform4f(
      p.u.uSoak,
      k ? k.reach : 1e6,
      k ? k.sunk : 0,
      k ? k.risen : 0,
      k && page ? 1 : 0,
    );
    if (k) {
      gl.uniform2f(p.u.uFrom, k.x, k.y);
      gl.uniform4f(p.u.uWindow, k.window.x, k.window.y, k.window.w, k.window.h);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const drawCel = (dst: Target, zoom: number) => {
    into(gl, dst);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    r.brush.draw(layers, wc, time, 1 / zoom, scale, "cel");
  };
  const clearLayers = () => {
    for (const m of layers) resetMesh(m);
  };

  const land = (
    x: number,
    y: number,
    rad: number,
    vx: number,
    vy: number,
    color: number,
    seed: number,
  ) => r.sheet.add({ t: "drop", x, y, r: rad, vx, vy, color, seed });

  const layerOf = (l: BrushStroke["layer"]): Mesh => layers[LAYERS[l ?? "mid"]];

  await build();
  resize();

  const viewCam: Camera = { x: 0, y: 0, zoom: 1, rot: 0 };

  const self: InkRenderer = {
    canvas,
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    resize() {
      sizeDirty = true;
    },
    get scale() {
      return density;
    },
    set scale(s: number) {
      density = s;
      sizeDirty = true;
    },

    begin(c, t, dt) {
      cam.x = c.x;
      cam.y = c.y;
      cam.zoom = c.zoom || 1;
      cam.rot = c.rot;
      time = t;
      frameDt = Math.min(Math.max(dt, 0), 0.1);
      if (sizeDirty) resize();
      clearLayers();
      if (imp) {
        imp.t += frameDt;
        if (imp.t >= imp.dur) imp = null;
      }
      shakeT += frameDt * SWAY;
      shakeAmt *= Math.exp(-frameDt * 9);
      if (shakeAmt < 0.05) shakeAmt = 0;
    },

    end() {
      if (dead || !r.cel || gl.isContextLost()) {
        clearLayers();
        return;
      }
      drops.step(frameDt, land);
      drops.draw(layers[LAYERS.front]);
      r.brush.calls = r.brush.verts = 0;
      r.sheet.update(frameDt);
      const W = canvas.width,
        H = canvas.height,
        k = W / width;
      viewCam.x =
        cam.x +
        shakeAmt * Math.sin(shakeT * 71) +
        shakeAmt * 0.4 * Math.sin(shakeT * 113 + 1);
      viewCam.y =
        cam.y +
        shakeAmt * Math.sin(shakeT * 83 + 2) +
        shakeAmt * 0.4 * Math.sin(shakeT * 127);
      viewCam.rot = cam.rot + shakeAmt * 0.0006 * Math.sin(shakeT * 61 + 4);
      viewCam.zoom = cam.zoom * k;
      matrices(viewCam, W, H);
      drawCel(r.cel, viewCam.zoom);
      composite(r.cel, W, H, viewCam.zoom);
    },

    draw(s) {
      ribbon(
        layerOf(s.layer),
        s.pts,
        s.n ?? s.pts.length >> 2,
        s.color,
        s.alpha ?? 1,
        s.seed,
        s.boil ?? DEFAULT_BOIL,
        s.fray ?? 0.3,
        s.opaque ?? false,
        s.frayTail ?? -1,
        s.s0 ?? 0,
      );
    },
    dot(x, y, rad, color, o) {
      blot(
        layerOf(o?.layer),
        x,
        y,
        rad,
        0,
        1,
        color,
        o?.alpha ?? 1,
        o?.load ?? 1,
        o?.seed ?? 1,
        0.22,
        DEFAULT_BOIL,
        o?.opaque ?? false,
      );
    },
    glyph(ch, o) {
      writeGlyph(layerOf(o.layer), ch, o, DEFAULT_BOIL);
    },
    sea(surface, color, alpha) {
      const m = layers[LAYERS.front],
        y1 = PAPER.y + PAPER.h + 40,
        x0 = PAPER.x - 20,
        x1 = PAPER.x + PAPER.w + 20;
      const col = pack(color, alpha),
        par = param(0, DEFAULT_BOIL, Kind.Sea, 0, 0),
        sf = seedf(77);
      // additive run: the sea darkens whoever is in it
      strip(m, true);
      for (let i = 0; i <= 200; i++) {
        const x = x0 + ((x1 - x0) * i) / 200,
          y = surface(x),
          h = Math.max(1, y1 - y);
        vert(m, x, y - 16, -16, h, x, 0, 1, sf, col, par);
        vert(m, x, y + h, h, h, x, 0, 1, sf, col, par);
      }
    },

    bake(s, wet = 0.3) {
      r.sheet.add({
        t: "stroke",
        s: {
          ...s,
          pts: Float32Array.from(s.pts).slice(
            0,
            (s.n ?? s.pts.length >> 2) * 4,
          ),
          n: undefined,
        },
        wet,
      });
    },
    bakeGlyph(ch, o, wet = 0.3) {
      r.sheet.add({ t: "glyph", ch, o: { ...o }, wet });
    },
    bakeImage(source, x, y, w, h, color) {
      // copy it now: the caller may draw over its canvas as soon as this returns
      const any = source as {
        width?: number | object;
        height?: number | object;
        videoWidth?: number;
        videoHeight?: number;
      };
      const sw =
          any.videoWidth ?? (typeof any.width === "number" ? any.width : 0),
        sh =
          any.videoHeight ?? (typeof any.height === "number" ? any.height : 0);
      if (!sw || !sh) return;
      const cv = document.createElement("canvas");
      cv.width = sw;
      cv.height = sh;
      cv.getContext("2d")!.drawImage(source, 0, 0);
      r.sheet.add({ t: "image", px: cv, x, y, w, h, color });
    },
    splat(s) {
      r.sheet.add({ t: "splat", s: { ...s } });
    },
    wash(w) {
      r.sheet.add({ t: "wash", w: { ...w, pts: Float32Array.from(w.pts) } });
    },
    seal(k, x, y, size, o) {
      r.sheet.add({
        t: "seal",
        k,
        x,
        y,
        size,
        rot: o?.rot ?? 0,
        color: o?.color ?? VERMILION,
      });
    },
    burst(b) {
      drops.burst(b);
    },

    impact(i: Impact) {
      rays = (rays + 5) % 60;
      imp = {
        kind: i.kind === "invert" ? 1 : i.kind === "red" ? 2 : 3,
        dur: Math.max(0.001, i.dur),
        t: 0,
        x: i.x ?? 0,
        y: i.y ?? 0,
        lines: i.lines ?? 0,
        hasFocus: i.x !== undefined && i.y !== undefined,
      };
    },
    shake(a) {
      shakeAmt = Math.min(60, Math.hypot(shakeAmt, a * SHAKE));
    },
    steady() {
      shakeAmt = 0;
    },
    newPaper() {
      drops.clear();
      imp = null;
      shakeAmt = 0;
      r.sheet.clear();
    },
    /** Get the driver to finish its pipelines while nobody is looking: it does that at a program's first draw. */
    async rehearse() {
      const spot = { x: PAPER.x + PAPER.w / 2, y: PAPER.y + PAPER.h / 2 };
      const c: Camera = { ...spot, zoom: 1, rot: 0 };
      for (let i = 0; i < 4; i++) {
        self.begin(c, i / 60, 1 / 60);
        if (i === 0) self.splat({ ...spot, r: 12, color: VERMILION });
        if (i === 1)
          self.wash({
            pts: [spot.x, spot.y, 20],
            color: VERMILION,
            ink: 0.1,
            soft: 1,
            seed: 1,
          });
        if (i === 2) self.seal("心", spot.x, spot.y, 40);
        self.dot(spot.x, spot.y, 9, VERMILION);
        self.dot(spot.x, spot.y, 9, VERMILION, { opaque: true });
        self.end();
        await opts.breathe();
      }
      self.newPaper();
    },
    page(px) {
      if (page) gl.deleteTexture(page);
      page = null;
      if (!px) return;
      page = gl.createTexture();
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, page);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },
    soak(s) {
      wet = s;
    },
    setTone(o) {
      if (o.dark !== undefined) tone.dark = clamp01(o.dark);
      if (o.warm !== undefined) tone.warm = clamp01(o.warm);
    },

    toWorld(sx, sy) {
      const c = Math.cos(cam.rot),
        s = Math.sin(cam.rot),
        dx = (sx - width / 2) / cam.zoom,
        dy = (sy - height / 2) / cam.zoom;
      return { x: cam.x + c * dx + s * dy, y: cam.y - s * dx + c * dy };
    },
    toScreen(x, y) {
      const c = Math.cos(cam.rot),
        s = Math.sin(cam.rot),
        dx = x - cam.x,
        dy = y - cam.y;
      return {
        x: (dx * c - dy * s) * cam.zoom + width / 2,
        y: (dx * s + dy * c) * cam.zoom + height / 2,
      };
    },
    destroy() {
      dead = true;
    },
  };
  return self;
}
