// Thin helpers over WebGL2. Everything the game draws goes through these.

export type GL = WebGL2RenderingContext;

export interface Program {
  use(): void;
  loc(name: string): WebGLUniformLocation | null;
}

export const HEAD =
  "#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n";
export type Sources = Record<
  string,
  readonly [vs: string, fs: string, attribs?: readonly string[]]
>;

/** A program that has already been linked (see ../rig.ts), with its uniforms looked up once. */
export function program(gl: GL, p: WebGLProgram): Program {
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(p),
    loc(name) {
      let l = cache.get(name);
      if (l === undefined)
        cache.set(name, (l = gl.getUniformLocation(p, name)));
      return l;
    },
  };
}

export interface Tex {
  tex: WebGLTexture;
  w: number;
  h: number;
}
export interface Target {
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  tex: WebGLTexture[];
}

type Format = "rgba8" | "rgba16f" | "rg16f";

export function texture(
  gl: GL,
  w: number,
  h: number,
  format: Format,
  filter: number,
  data: ArrayBufferView | null = null,
): Tex {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const [internal, fmt, type] = {
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
  }[format] as [number, number, number];
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MAG_FILTER,
    filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { tex, w, h };
}

export function target(
  gl: GL,
  w: number,
  h: number,
  formats: Format[],
  filter: number,
): Target {
  const fbo = gl.createFramebuffer()!;
  const tex = formats.map((f) => texture(gl, w, h, f, filter).tex);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  tex.forEach((t, i) =>
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0 + i,
      gl.TEXTURE_2D,
      t,
      0,
    ),
  );
  gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { fbo, w, h, tex };
}

export function drop(gl: GL, t: Target | undefined) {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  for (const q of t.tex) gl.deleteTexture(q);
}

export function bind(
  gl: GL,
  unit: number,
  tex: WebGLTexture,
  loc: WebGLUniformLocation | null,
) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(loc, unit);
}

export const FULLSCREEN = `out vec2 uv;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;
