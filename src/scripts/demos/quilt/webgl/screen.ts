import { drop, target, texture, type GL, type Target } from "./gl";

/** Everything that's as big as the picture. The live one has a set, and so does a photo. */
export interface Screen {
  width: number;
  height: number;
  /** Multisampled: the scene is drawn into this. */
  ms: WebGLFramebuffer;
  colour: Target;
  depth: WebGLTexture;
  half: Target;
  soft: Target;
  soft2: Target;
  dust: Target;
  mips: Target[];
  rays: [Target, Target];
  mist: [Target, Target];
  free(): void;
}

const told = new WeakMap<GL, number>();
/**
 * How many samples this card has for the light. It doesn't say until it's done
 * with everything it's been given, and the page waits with it. So ask first
 * thing, and only the once.
 */
export function samplesOf(gl: GL): number {
  let most = told.get(gl);
  if (most === undefined) {
    const can = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      gl.RGBA16F,
      gl.SAMPLES,
    ) as Int32Array | null;
    told.set(gl, (most = can?.[0] ?? 0));
  }
  return most;
}

export function screen(
  gl: GL,
  width: number,
  height: number,
  most: number,
): Screen {
  const ms = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
  const samples = Math.min(most, samplesOf(gl));
  const buffers = (
    [
      [gl.RGBA16F, gl.COLOR_ATTACHMENT0],
      [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ] as const
  ).map(([format, attach]) => {
    const rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      samples,
      format,
      width,
      height,
    );
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attach, gl.RENDERBUFFER, rb);
    return rb;
  });

  const colour = target(gl, width, height);
  const depth = texture(
    gl,
    width,
    height,
    [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
    gl.NEAREST,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, colour.fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.DEPTH_ATTACHMENT,
    gl.TEXTURE_2D,
    depth,
    0,
  );

  const made: Target[] = [colour];
  const at = (k: number): Target => {
    const t = target(
      gl,
      Math.max(2, Math.ceil(width / k)),
      Math.max(2, Math.ceil(height / k)),
    );
    made.push(t);
    return t;
  };
  return {
    width,
    height,
    ms,
    colour,
    depth,
    half: at(2),
    soft: at(2),
    soft2: at(2),
    dust: at(2),
    mips: [4, 8, 16, 32, 64, 128].map(at),
    rays: [at(4), at(4)],
    mist: [at(4), at(4)],
    free() {
      for (const t of made) drop(gl, t);
      for (const rb of buffers) gl.deleteRenderbuffer(rb);
      gl.deleteTexture(depth);
      gl.deleteFramebuffer(ms);
    },
  };
}
