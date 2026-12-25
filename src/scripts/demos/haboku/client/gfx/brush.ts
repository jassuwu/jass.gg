/** GPU side of mesh.ts: uploads a mesh and draws its runs with the brush shader. */
import { PAPER } from "../../shared/constants.ts";
import { BRUSH_FS, BRUSH_VS } from "./glsl/brush.ts";
import { PAPER_RGB } from "./color.ts";
import { bindTex, program, type GL, type Prog, type Target } from "./gl.ts";
import { STRIDE, runCount, type Mesh } from "./mesh.ts";

/** Rows of a 2D affine map: x' = m[0]*x + m[1]*y + m[2], y' = m[3]*x + m[4]*y + m[5]. */
export type Affine = Float32Array;

export const SHEET_CLIP: Affine = new Float32Array(6);
/** Once the sheet has its shape. */
export const clipSheet = (): void =>
  SHEET_CLIP.set([
    2 / PAPER.w,
    0,
    (-2 * PAPER.x) / PAPER.w - 1,
    0,
    2 / PAPER.h,
    (-2 * PAPER.y) / PAPER.h - 1,
  ]);

/** cel: into the frame's absorbance buffer. stamp: into the scratch buffer. carve: erase from it. */
export type BrushMode = "cel" | "stamp" | "carve";

export interface Brush {
  /** Draw meshes in order into the bound framebuffer. */
  draw(
    meshes: Mesh[],
    view: Affine,
    time: number,
    px: number,
    scale: number,
    mode: BrushMode,
  ): void;
  calls: number;
  verts: number;
  destroy(): void;
}

export function createBrush(
  gl: GL,
  noise: () => Target,
  paper: () => Target,
): Brush {
  clipSheet();
  const cel = program(gl, BRUSH_VS, BRUSH_FS);
  const stamp = program(gl, BRUSH_VS, "#define SCRATCH\n" + BRUSH_FS);
  const RING = 3;
  const vao: WebGLVertexArrayObject[] = [],
    vbo: WebGLBuffer[] = [];
  const caps: number[] = [];
  for (let i = 0; i < RING; i++) {
    vao[i] = gl.createVertexArray()!;
    vbo[i] = gl.createBuffer()!;
    caps[i] = 0;
    gl.bindVertexArray(vao[i]);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo[i]);
    const at = (
      loc: number,
      n: number,
      type: number,
      norm: boolean,
      off: number,
    ) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, type, norm, STRIDE, off);
    };
    at(0, 2, gl.FLOAT, false, 0);
    at(1, 4, gl.FLOAT, false, 8);
    at(2, 2, gl.FLOAT, false, 24);
    at(3, 4, gl.UNSIGNED_BYTE, true, 32);
    at(4, 4, gl.UNSIGNED_BYTE, true, 36);
  }
  gl.bindVertexArray(null);
  let ring = 0;

  const self: Brush = {
    calls: 0,
    verts: 0,
    draw(meshes, view, time, px, scale, mode) {
      let total = 0;
      for (const m of meshes) total += m.n;
      if (total === 0) return;
      ring = (ring + 1) % RING;
      gl.bindVertexArray(vao[ring]);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo[ring]);
      if (caps[ring] < total) {
        caps[ring] = Math.max(8192, Math.ceil(total * 1.5));
        gl.bufferData(gl.ARRAY_BUFFER, caps[ring] * STRIDE, gl.DYNAMIC_DRAW);
      }
      let off = 0;
      for (const m of meshes) {
        if (m.n)
          gl.bufferSubData(
            gl.ARRAY_BUFFER,
            off * STRIDE,
            m.f,
            0,
            (m.n * STRIDE) / 4,
          );
        off += m.n;
      }
      const p: Prog = mode === "cel" ? cel : stamp;
      gl.useProgram(p.p);
      bindTex(gl, 0, noise(), p.u.uNoise);
      bindTex(gl, 1, paper(), p.u.uPaper);
      gl.uniform3f(p.u.uMx, view[0], view[1], view[2]);
      gl.uniform3f(p.u.uMy, view[3], view[4], view[5]);
      gl.uniform1f(p.u.uTime, time);
      gl.uniform1f(p.u.uTimeS, time);
      gl.uniform3f(p.u.uPaperRgb, PAPER_RGB[0], PAPER_RGB[1], PAPER_RGB[2]);
      gl.uniform4f(p.u.uSheet, PAPER.x, PAPER.y, 1 / PAPER.w, 1 / PAPER.h);
      gl.uniform1f(p.u.uPx, px);
      gl.uniform1f(p.u.uScale, scale);
      gl.enable(gl.BLEND);
      gl.blendFunc(mode === "carve" ? gl.ZERO : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      off = 0;
      for (const m of meshes) {
        for (let r = 0; r < m.runs; r++) {
          const n = runCount(m, r);
          if (n < 3) continue;
          const op = m.runOpaque[r];
          gl.uniform1f(p.u.uOpaque, op);
          // transparent ink takes the darker of the two, so a ribbon crossing itself never doubles
          gl.blendEquation(op || mode === "carve" ? gl.FUNC_ADD : gl.MAX);
          gl.drawArrays(gl.TRIANGLE_STRIP, off + m.runStart[r], n);
          self.calls++;
        }
        off += m.n;
        self.verts += m.n;
      }
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    },
    destroy() {
      gl.deleteProgram(cel.p);
      gl.deleteProgram(stamp.p);
      for (let i = 0; i < RING; i++) {
        gl.deleteVertexArray(vao[i]);
        gl.deleteBuffer(vbo[i]);
      }
    },
  };
  return self;
}
