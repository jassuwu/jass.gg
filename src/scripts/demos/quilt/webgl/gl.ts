/** The few WebGL2 chores everything here shares. */

export type GL = WebGL2RenderingContext;

export interface Program {
  use(): void;
  /** Uniform location, looked up once. */
  u(name: string): WebGLUniformLocation | null;
}

function compile(gl: GL, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("no shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/**
 * Compiles a pair. `finish` is separate so all the programs can be handed to
 * the driver first and waited for once, which it does in parallel.
 */
export function program(
  gl: GL,
  name: string,
  vs: string,
  fs: string,
): Program & { linked(): boolean; finish(): void } {
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  const p = gl.createProgram();
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  const at = new Map<string, WebGLUniformLocation | null>();
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  return {
    linked: () =>
      !parallel || gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
    finish() {
      if (gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const block = gl.getUniformBlockIndex(p, "Frame");
        if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
        return;
      }
      if (gl.isContextLost()) return;
      const log = [
        gl.getShaderInfoLog(v),
        gl.getShaderInfoLog(f),
        gl.getProgramInfoLog(p),
      ];
      throw new Error(`${name}: ${log.filter(Boolean).join("\n")}`);
    },
    use() {
      gl.useProgram(p);
    },
    u(uniform) {
      let loc = at.get(uniform);
      if (loc === undefined) {
        loc = gl.getUniformLocation(p, uniform);
        at.set(uniform, loc);
      }
      return loc;
    },
  };
}

export interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export function texture(
  gl: GL,
  w: number,
  h: number,
  [internal, format, type]: readonly [number, number, number],
  filter: number,
  wrap: number = gl.CLAMP_TO_EDGE,
  data: ArrayBufferView | null = null,
): WebGLTexture {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return tex;
}

export function target(
  gl: GL,
  w: number,
  h: number,
  format: readonly [number, number, number] = [
    gl.RGBA16F,
    gl.RGBA,
    gl.HALF_FLOAT,
  ],
): Target {
  const tex = texture(gl, w, h, format, gl.LINEAR);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    tex,
    0,
  );
  return { fbo, tex, w, h };
}

export function drop(gl: GL, t: Target): void {
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

export function bind(
  gl: GL,
  p: Program,
  name: string,
  unit: number,
  tex: WebGLTexture,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(p.u(name), unit);
}
