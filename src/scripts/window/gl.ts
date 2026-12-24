/**
 * THE MACHINE BEHIND THE WINDOW. Owns the WebGL2 context, the tables that
 * are built once (air, cloud noise), and the order things are drawn in:
 * sky table, clouds, scene, stars, town, bloom, and last the glass, which
 * is the only pass that touches the page. It makes no decisions about what
 * the sky should look like; those live in look.ts.
 */
import * as G from "./glsl";
import moonUrl from "./moon.webp?url";
import type { Vec } from "./sky";
import { STARS } from "./stars";
import { carded } from "../gl-rig";
import { letGo } from "../let-go";

type Value = number | readonly number[] | Tex;
type Uniforms = Record<string, Value>;
interface Tex {
  tex: WebGLTexture;
  target: number;
}
interface Target extends Tex {
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

/** One frame, fully decided. */
export interface Shot {
  /** The opening on the canvas in device px, y up. */
  rect: [number, number, number, number];
  dpr: number;
  /** Uniforms, grouped by who reads them. */
  air: Uniforms;
  view: Uniforms;
  clouds: Uniforms;
  scene: Uniforms;
  stars: Uniforms;
  town: Uniforms;
  glass: Uniforms;
  bodies: { dir: Vec; mag: number; bv: number }[];
}

/** B-V to a colour, pushed a little: the eye knows Betelgeuse is orange. */
function tint(bv: number): Vec {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)) - 6500;
  const k = Math.max(-1, Math.min(1, t / 5200));
  return k < 0
    ? [1, 1 + 0.42 * k, 1 + 0.85 * k]
    : [1 - 0.42 * k, 1 - 0.2 * k, 1];
}

const FAINT = 2600;

export interface Machine {
  /** Resolves once every program has linked, false if one did not. */
  ready: Promise<boolean>;
  /** Resolves when the moon has its seas. */
  face: Promise<void>;
  /** Pixels of picture, and how coarse the clouds may be. */
  size(w: number, h: number, coarse: number): void;
  draw(s: Shot): void;
  dispose(): void;
  readonly gl: WebGL2RenderingContext;
}

export function build(canvas: HTMLCanvasElement): Machine | undefined {
  const gl = carded(canvas, {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    /* So the last frame can still be read after it is shown: the glass act
       refracts a copy of the page, and this sky is on the page. */
    preserveDrawingBuffer: true,
  });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) return;
  const parallel = gl.getExtension("KHR_parallel_shader_compile");

  /* ---- programs ---- */

  const make = (vs: string, fs: string): WebGLProgram => {
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(p, sh);
      gl.deleteShader(sh);
    }
    gl.linkProgram(p);
    return p;
  };
  const programs = {
    transmittance: make(G.VERT, G.TRANSMITTANCE),
    multi: make(G.VERT, G.MULTI),
    noise: make(G.VERT, G.NOISE),
    skyview: make(G.VERT, G.SKYVIEW),
    clouds: make(G.VERT, G.CLOUDS),
    scene: make(G.VERT, G.SCENE),
    stars: make(G.STAR_V, G.STAR_F),
    town: make(G.VERT, G.TOWN),
    down: make(G.VERT, G.DOWN),
    up: make(G.VERT, G.UP),
    glass: make(G.VERT, G.GLASS),
  };
  const where = new Map<WebGLProgram, Map<string, WebGLUniformLocation>>();
  const locate = (p: WebGLProgram): Map<string, WebGLUniformLocation> => {
    let m = where.get(p);
    if (!m) {
      m = new Map();
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i)!.name;
        m.set(name, gl.getUniformLocation(p, name)!);
      }
      where.set(p, m);
    }
    return m;
  };
  const use = (p: WebGLProgram, ...sets: Uniforms[]): void => {
    gl.useProgram(p);
    const at = locate(p);
    let unit = 0;
    for (const set of sets)
      for (const name in set) {
        const l = at.get(name);
        if (!l) continue;
        const v = set[name];
        if (typeof v === "number") gl.uniform1f(l, v);
        else if ("tex" in v) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(v.target, v.tex);
          gl.uniform1i(l, unit++);
        } else if (v.length === 9) gl.uniformMatrix3fv(l, false, v);
        else if (v.length === 4) gl.uniform4fv(l, v);
        else if (v.length === 3) gl.uniform3fv(l, v);
        else gl.uniform2fv(l, v);
      }
  };

  /* ---- textures ---- */

  const target = (w: number, h: number, wrap = false): Target => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_S,
      wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    return { tex, target: gl.TEXTURE_2D, fb, w, h };
  };
  const drop = (t?: Target): void => {
    if (!t) return;
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fb);
  };
  const empty = gl.createVertexArray();
  const full = (to: Target | null): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fb ?? null);
    gl.viewport(0, 0, to?.w ?? canvas.width, to?.h ?? canvas.height);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const N = 64;
  const noise: Tex = { tex: gl.createTexture(), target: gl.TEXTURE_3D };
  let T: Target, M: Target, V: Target;
  const once = (): void => {
    T = target(256, 64);
    use(programs.transmittance);
    full(T);
    M = target(32, 32);
    use(programs.multi, { uT: T });
    full(M);
    V = target(256, 128, true);

    gl.bindTexture(gl.TEXTURE_3D, noise.tex);
    gl.texStorage3D(gl.TEXTURE_3D, 6, gl.RGBA8, N, N, N);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, N, N);
    gl.bindVertexArray(empty);
    for (let z = 0; z < N; z++) {
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        noise.tex,
        0,
        z,
      );
      use(programs.noise, { uZ: (z + 0.5) / N });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.deleteFramebuffer(fb);
    gl.bindTexture(gl.TEXTURE_3D, noise.tex);
    gl.generateMipmap(gl.TEXTURE_3D);
    gl.texParameteri(
      gl.TEXTURE_3D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };

  /* ---- the moon's face, fetched only because the moon is up ---- */

  const face: Tex = { tex: gl.createTexture(), target: gl.TEXTURE_2D };
  gl.bindTexture(gl.TEXTURE_2D, face.tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    1,
    1,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    new Uint8Array([200]),
  );
  let faceOn = 0;
  const loadFace = async (): Promise<void> => {
    try {
      const r = await fetch(moonUrl);
      const img = await createImageBitmap(await r.blob());
      if (gl.isContextLost()) return;
      gl.bindTexture(gl.TEXTURE_2D, face.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      img.close();
      faceOn = 1;
    } catch {
      /* a moon with no seas is still in the right place */
    }
  };

  /* ---- stars ---- */

  const raw = Uint8Array.from(atob(STARS), (c) => c.charCodeAt(0));
  const count = raw.length / 6;
  const data = new Float32Array((count + FAINT) * 7);
  const put = (i: number, d: Vec, mag: number, bv: number): void =>
    data.set([...d, mag, ...tint(bv)], i * 7);
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    const ra = ((raw[o] | (raw[o + 1] << 8)) / 65535) * 2 * Math.PI;
    const de = ((raw[o + 2] | (raw[o + 3] << 8)) / 65535 - 0.5) * Math.PI;
    put(
      i,
      [Math.cos(ra) * Math.cos(de), Math.sin(ra) * Math.cos(de), Math.sin(de)],
      raw[o + 4] / 38 - 1.5,
      raw[o + 5] / 100 - 0.4,
    );
  }
  /* Below the catalogue's floor the sky is full of stars nobody could name,
     thicker along the galaxy. These are invented; the ones above are not. */
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pole: Vec = [-0.86767, -0.19808, 0.45598];
  for (let i = 0; i < FAINT;) {
    const z = rnd() * 2 - 1;
    const a = rnd() * 2 * Math.PI;
    const s = Math.sqrt(1 - z * z);
    const d: Vec = [Math.cos(a) * s, Math.sin(a) * s, z];
    const b = d[0] * pole[0] + d[1] * pole[1] + d[2] * pole[2];
    if (rnd() > 0.3 + 0.7 * Math.exp(-(b * b) / 0.06)) continue;
    put(count + i++, d, 5 + 1.4 * Math.sqrt(rnd()), rnd() * 1.3 - 0.1);
  }
  const points = (
    d: Float32Array,
    usage: number,
  ): [WebGLVertexArrayObject, WebGLBuffer] => {
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, d, usage);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    return [vao, buf];
  };
  const [starVao] = points(data, gl.STATIC_DRAW);
  const wander = new Float32Array(8 * 7);
  const [bodyVao, bodyBuf] = points(wander, gl.DYNAMIC_DRAW);

  /* ---- sized targets ---- */

  let S: Target | undefined;
  let C: Target | undefined;
  let pyramid: Target[] = [];
  const size = (w: number, h: number, coarse: number): void => {
    const cw = Math.max(8, Math.round(w / coarse));
    const ch = Math.max(8, Math.round(h / coarse));
    if (S?.w === w && S.h === h && C?.w === cw && C.h === ch) return;
    [S, C, ...pyramid].forEach(drop);
    S = target(w, h);
    C = target(cw, ch);
    pyramid = [];
    let [a, b] = [w, h];
    for (let i = 0; i < 7 && Math.min(a, b) > 10; i++) {
      a = Math.max(2, a >> 1);
      b = Math.max(2, b >> 1);
      pyramid.push(target(a, b));
    }
  };

  let last = "";
  const draw = (s: Shot): void => {
    if (!S || !C || gl.isContextLost()) return;
    gl.disable(gl.BLEND);
    /* The sky table only changes when a lamp has moved, which at rest is a
       few times a minute. */
    const key = JSON.stringify(s.air);
    if (key !== last) {
      last = key;
      use(programs.skyview, { uT: T, uM: M }, s.air);
      full(V);
    }
    const fit = (t: Target): Uniforms => {
      const k = t.h / S!.h;
      const c = s.view.uC as number[];
      return {
        ...s.view,
        uC: [c[0] * (t.w / S!.w), c[1] * k],
        uFoc: (s.view.uFoc as number) * k,
        uSz: [t.w, t.h],
      };
    };
    const common = { uT: T, uSky: V, uN: noise };
    use(programs.clouds, common, s.air, fit(C), s.clouds);
    full(C);
    const view = fit(S);
    use(
      programs.scene,
      common,
      s.air,
      view,
      { uCl: C, uFace: face, uFaceOn: faceOn },
      s.scene,
    );
    full(S);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    use(programs.stars, view, { uCl: C, uWorld: 0 }, s.stars);
    gl.bindVertexArray(starVao);
    gl.drawArrays(gl.POINTS, 0, count + FAINT);
    s.bodies.forEach((b, i) =>
      wander.set([...b.dir, b.mag, ...tint(b.bv)], i * 7),
    );
    use(programs.stars, { uWorld: 1 });
    gl.bindVertexArray(bodyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, bodyBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, wander);
    gl.drawArrays(gl.POINTS, 0, s.bodies.length);

    /* Alpha comes out as how much sky is left showing. */
    gl.blendFuncSeparate(
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ZERO,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    use(programs.town, common, view, s.town);
    full(S);
    gl.disable(gl.BLEND);

    let from = S;
    for (const p of pyramid) {
      use(programs.down, { uA: from, uSz: [p.w, p.h] });
      full(p);
      from = p;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = pyramid.length - 2; i >= 0; i--) {
      use(programs.up, {
        uA: pyramid[i + 1],
        uSz: [pyramid[i].w, pyramid[i].h],
        uK: 0.82,
      });
      full(pyramid[i]);
    }
    gl.disable(gl.BLEND);

    use(
      programs.glass,
      {
        uS: S,
        uB: pyramid[0],
        uLow: pyramid[pyramid.length - 1],
        uLevels: pyramid.length,
        uRect: s.rect,
        uDpr: s.dpr,
      },
      s.glass,
    );
    full(null);
  };

  const ready = (async (): Promise<boolean> => {
    const all = Object.values(programs);
    if (parallel)
      while (
        !gl.isContextLost() &&
        !all.every((p) =>
          gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
        )
      )
        await new Promise((r) => setTimeout(r, 16));
    if (gl.isContextLost()) return false;
    for (const [name, p] of Object.entries(programs))
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        if (import.meta.env.DEV)
          console.error(
            name,
            gl.getProgramInfoLog(p),
            ...gl.getAttachedShaders(p)!.map((x) => gl.getShaderInfoLog(x)),
          );
        return false;
      }
    once();
    return true;
  })();
  const seas = ready.then((ok) => (ok ? loadFace() : undefined));

  return {
    gl,
    ready,
    face: seas,
    size,
    draw,
    dispose: () => letGo(gl),
  };
}
