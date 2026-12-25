/** Generates the noise atlas and the paper map once, on the GPU. */
import { PAPER } from "../../shared/constants.ts";
import { FULL_VS, NOISE_FS } from "./glsl/common.ts";
import { FIBRE_FS, FIBRE_VS, PAPER_FS } from "./glsl/paper.ts";
import {
  bindTex,
  into,
  program,
  target,
  type GL,
  type Prog,
  type Target,
} from "./gl.ts";

function finish(gl: GL, t: Target): void {
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.generateMipmap(gl.TEXTURE_2D);
}

export const NOISE = (gl: GL): Prog => program(gl, FULL_VS, NOISE_FS);
export const PAPERS = (gl: GL): [Prog, Prog] => [
  program(gl, FULL_VS, PAPER_FS),
  program(gl, FIBRE_VS, FIBRE_FS),
];

export function makeNoise(gl: GL, p: Prog): Target {
  const t = target(gl, 1024, 1024, { repeat: true, mip: true });
  into(gl, t);
  gl.disable(gl.BLEND);
  gl.useProgram(p.p);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.deleteProgram(p.p);
  finish(gl, t);
  return t;
}

export function makePaper(
  gl: GL,
  noise: Target,
  [base, fib]: [Prog, Prog],
  width: number,
  seed = 1,
): Target {
  const h = Math.round((width * PAPER.h) / PAPER.w);
  const t = target(gl, width, h, { mip: true });
  into(gl, t);
  gl.disable(gl.BLEND);
  gl.useProgram(base.p);
  bindTex(gl, 0, noise, base.u.uNoise);
  gl.uniform2f(base.u.uSheet, PAPER.w, PAPER.h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.useProgram(fib.p);
  gl.uniform2f(fib.u.uSheet, PAPER.w, PAPER.h);
  // As many fibres to the inch, whatever the sheet's shape.
  const area = (PAPER.w * PAPER.h) / (2400 * 1350);
  const kinds: [number, number][] = [
    [0, 30000],
    [1, 2200],
    [2, 900],
  ];
  for (const [k, n] of kinds) {
    gl.uniform2f(fib.u.uKind, k, seed * 3 + k);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 32, Math.round(n * area));
  }
  gl.disable(gl.BLEND);
  gl.deleteProgram(base.p);
  gl.deleteProgram(fib.p);
  finish(gl, t);
  return t;
}
