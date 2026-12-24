/**
 * A WEBGL CONTEXT WITH ITS SHADERS ALREADY BUILT. Building one takes a tenth
 * of a second on a good day and two on a busy one, and asking whether it is
 * done makes the page stand still until it is. So: start when a pointer comes
 * near, let the driver work on its own thread, and never ask before it says.
 *
 * A rig nobody took is let go of after a while. A context is not free, and a
 * reader who only passed through should not be left holding one.
 */
import { keepWarm, letGo } from "./let-go";

export interface Rig {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  progs: Record<string, WebGLProgram>;
}

/** Whether the driver is done with every one of them. Never stops the page to
 * ask, as long as the extension was switched on before they were linked. */
export function linked(
  gl: WebGL2RenderingContext,
  programs: readonly WebGLProgram[],
): boolean {
  const later = gl.getExtension("KHR_parallel_shader_compile");
  return (
    !later ||
    gl.isContextLost() ||
    programs.every((p) =>
      gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR),
    )
  );
}

const KEEP_MS = 20_000;
/** Nobody waits longer than this for a picture. The act does without, and the
 * driver carries on, so the next ask finds it done. */
const PATIENCE_MS = 1_800;

export class Rigs {
  private spare: Rig | undefined;
  private timer: number | undefined;

  /** `sources` is vertex and fragment by name; `needs` are the extensions the
   * act cannot do without. */
  constructor(
    private readonly sources: Record<string, readonly [string, string]>,
    private readonly needs: readonly string[] = [],
  ) {}

  /** Have one ready. Call it on any sign of interest. */
  warm(): void {
    this.spare ??= this.build();
    clearTimeout(this.timer);
    const cool = (): void => {
      drop(this.spare);
      this.spare = undefined;
    };
    this.timer = window.setTimeout(cool, KEEP_MS);
    keepWarm(this, cool);
  }

  /** The rig, once its shaders are linked. Undefined means this browser can't,
   * and the act should do without. It is the caller's to `drop`. */
  async take(): Promise<Rig | undefined> {
    const rig = this.spare ?? this.build();
    this.spare = undefined;
    clearTimeout(this.timer);
    if (!rig) return undefined;
    const { gl } = rig;
    const all = Object.values(rig.progs);
    const t0 = performance.now();
    while (!linked(gl, all)) {
      if (performance.now() - t0 > PATIENCE_MS) {
        if (this.spare) drop(rig);
        else this.spare = rig;
        this.warm();
        return undefined;
      }
      await new Promise((r) => setTimeout(r, 8));
    }
    for (const p of all)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        if (import.meta.env.DEV)
          console.error(
            gl.getProgramInfoLog(p),
            gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)),
          );
        drop(rig);
        return undefined;
      }
    return rig;
  }

  private build(): Rig | undefined {
    const canvas = document.createElement("canvas");
    const gl = carded(canvas, { alpha: false, antialias: false });
    if (!gl) return undefined;
    const rig: Rig = { canvas, gl, progs: {} };
    if (!this.needs.every((n) => gl.getExtension(n))) {
      drop(rig);
      return undefined;
    }
    /* Before anything links, or the first "are you done" stops the page. */
    gl.getExtension("KHR_parallel_shader_compile");
    for (const [name, [vs, fs]] of Object.entries(this.sources)) {
      const p = gl.createProgram();
      for (const [type, text] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, text);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      rig.progs[name] = p;
    }
    return rig;
  }
}

/** Let it go: the canvas now, the context once the card has finished with it,
 * so a reader who pressed Escape does not wait for either. */
export function drop(rig: Rig | undefined): void {
  if (!rig) return;
  rig.canvas.remove();
  letGo(rig.gl);
}

/**
 * Whether the picture is too much for this machine. Asked once a frame; says
 * yes when a dozen in a row have averaged under 25 a second, and starts
 * counting again. (Not 40: a laptop saving its battery runs at 30 and is
 * perfectly happy.) Fewer pixels is the only thing to give up. The colours,
 * the light and the timing are the act.
 */
export class Pace {
  private last = 0;
  private mean = 16;
  private seen = 0;

  late(): boolean {
    const now = performance.now();
    /* One long hitch is somebody else's, and counts as one slow frame. */
    const gap = this.last ? Math.min(now - this.last, 80) : 16;
    this.last = now;
    this.mean += (gap - this.mean) * 0.12;
    if (++this.seen < 12 || this.mean < 40) return false;
    this.seen = 0;
    this.mean = 16;
    return true;
  }
}

/**
 * A canvas's new size waits for every frame the card has already been given,
 * and the page waits with it: 300ms, measured, on a card that had fallen
 * behind, which is exactly when an act asks for fewer pixels. So hand it no
 * more frames, and change the size when it is through with those.
 */
export class Lull {
  private then: (() => void) | undefined;
  private fence: WebGLSync | null = null;
  private by = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Do this once there is nothing in front of it. */
  first(then: () => void): void {
    this.then = then;
    if (this.fence) return;
    const { gl } = this;
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.by = performance.now() + 1000;
  }

  /** Whether to leave this frame out. Ask before every one. */
  get on(): boolean {
    const { gl, then, fence } = this;
    if (!then) return false;
    if (
      fence &&
      performance.now() < this.by &&
      !gl.isContextLost() &&
      gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED
    )
      return true;
    gl.deleteSync(fence);
    this.fence = null;
    this.then = undefined;
    then();
    return false;
  }
}

/** A canvas's size, if it hasn't it already: being told it again costs as much
 * as a new one. Free before there is a context, so do it then if you can. */
export function snug(c: HTMLCanvasElement, w: number, h: number): void {
  const [x, y] = [Math.round(w), Math.round(h)];
  if (c.width !== x) c.width = x;
  if (c.height !== y) c.height = y;
}

let cardless: boolean | undefined;

/**
 * A context with a graphics card behind it, or nothing. A machine without one
 * draws on its processor, and an act that fills the window stopped the page for
 * 25 seconds there. They all have something to do without a picture. Some
 * browsers hand such a context over and don't mention it, so it is asked its
 * name, once a visit.
 */
export function carded(
  canvas: HTMLCanvasElement,
  wants: WebGLContextAttributes,
): WebGL2RenderingContext | null {
  if (cardless) return null;
  const gl = canvas.getContext("webgl2", {
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: true,
    ...wants,
  });
  if (!gl) return null;
  if (cardless === undefined) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const by = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
    cardless = /swiftshader|llvmpipe|softpipe|basic render/i.test(String(by));
  }
  if (!cardless) return gl;
  letGo(gl);
  return null;
}

/** As sharp as the screen, up to `most`, until the whole page is more pixels
 * than a 4K screen has. Past that nobody can tell, and the card can. */
export const fitting = (w: number, h: number, most = 3): number =>
  Math.min(devicePixelRatio || 1, most, Math.sqrt(9e6 / (w * h)));

/** One step down, and never past one pixel to a pixel: the page's own words
 * are in the picture, and below that they are mud. */
export const coarser = (scale: number): number =>
  Math.min(scale, Math.max(1, scale * 0.7));
