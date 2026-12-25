/** Thin WebGL2 helpers. */

export type GL = WebGL2RenderingContext;

export interface Prog {
  p: WebGLProgram;
  readonly u: Record<string, WebGLUniformLocation>;
}

export interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

function shader(gl: GL, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

function complaint(gl: GL, s: WebGLShader): string {
  if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return "";
  const log = gl.getShaderInfoLog(s) ?? "";
  const line = Number(/ERROR: \d+:(\d+)/.exec(log)?.[1] ?? 0);
  return `${log}\n${(gl.getShaderSource(s) ?? "")
    .split("\n")
    .slice(Math.max(0, line - 3), line + 2)
    .join("\n")}`;
}

/** Every program started since somebody last emptied this, so they can be waited for without asking. */
export const made: WebGLProgram[] = [];

/**
 * Asking how a compile went waits for it, so nobody asks until the program is first needed: that
 * way the driver works on all of them at once.
 */
export function program(gl: GL, vs: string, fs: string): Prog {
  const p = gl.createProgram()!;
  const v = shader(gl, gl.VERTEX_SHADER, "#version 300 es\n" + vs);
  const f = shader(gl, gl.FRAGMENT_SHADER, "#version 300 es\n" + fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  made.push(p);
  let u: Prog["u"] | null = null;
  return {
    p,
    get u() {
      return (u ??= inspect(gl, p, v, f));
    },
  };
}

function inspect(
  gl: GL,
  p: WebGLProgram,
  v: WebGLShader,
  f: WebGLShader,
): Prog["u"] {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(
      `shader: ${complaint(gl, v)}${complaint(gl, f)}${gl.getProgramInfoLog(p) ?? ""}`,
    );
  }
  gl.deleteShader(v);
  gl.deleteShader(f);
  const u: Prog["u"] = {};
  const n = (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number) || 0;
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name.replace(/\[0\]$/, "");
    u[name] = gl.getUniformLocation(p, name)!;
  }
  return u;
}

export interface TexOpts {
  /** Half-float RGBA instead of 8 bit. */
  float?: boolean;
  repeat?: boolean;
  mip?: boolean;
}

export function target(gl: GL, w: number, h: number, o: TexOpts = {}): Target {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const levels = o.mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, o.float ? gl.RGBA16F : gl.RGBA8, w, h);
  const wrap = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    o.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    tex,
    0,
  );
  gl.clearColor(0, 0, 0, 0);
  gl.disable(gl.SCISSOR_TEST);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fbo, w, h };
}

export function freeTarget(gl: GL, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

export function into(gl: GL, t: Target | null, w = 0, h = 0): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
  gl.viewport(0, 0, t ? t.w : w, t ? t.h : h);
}

export function bindTex(
  gl: GL,
  unit: number,
  t: Target,
  loc: WebGLUniformLocation | undefined,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  if (loc) gl.uniform1i(loc, unit);
}
