/**
 * THE CUT, ON THIS PAGE. The clip's green comes out and what is left is his
 * strokes, over a photograph of the page that is cut along them on the frames
 * they land (`vergil-cut-lines.ts`). Then it holds still, the way everything
 * in the clip does, until the clip goes white. Out of the white the page is in
 * pieces: they drift, and snap back whole.
 *
 * One canvas over the page, which never moves. The first and last frames drawn
 * are the page, so neither end has a seam.
 */
import { easyOut, mayFlash, scenery } from "@/scripts/friend";
import { carded, linked, snug } from "@/scripts/gl-rig";
import { keepWarm, letGo, swallow } from "@/scripts/let-go";
import { load, play, stopAll } from "@/scripts/sound";

import { develop, read } from "./page-photo";
import {
  apart,
  FPS,
  H,
  PIECES,
  type Point,
  slip,
  W,
  WHITE,
} from "./vergil-cut-lines";

/* His own sound, off the same clip and from the same first frame. It rings on
   for 0.7s after the white, and the pieces drift home under it. */
const SOUND = "/vergil.m4a";

/** The pieces: thrown behind the white, a slow drift, then home, hard. */
const DRIFT = 0.75;
const HOME = 0.45;
/** The white lifts, and the wink of green screen that starts it, seconds. */
const LIFT = 0.22;
const WINK = 0.26;
/** Page photographed past each side of the screen, px: pieces bring it in. */
const PAD = 80;

const VERT = `#version 300 es
in vec2 at,from;uniform vec2 size;out vec2 px;
void main(){px=from;gl_Position=vec4(at/size*vec2(2,-2)+vec2(-1,1),0,1);}`;

const PAGE = `#version 300 es
precision highp float;
in vec2 px;uniform vec2 size;uniform float pad;uniform sampler2D tex;out vec4 o;
void main(){o=vec4(texture(tex,(px+pad)/(size+2.*pad)).rgb,1);}`;

/* savemefrom's key. Green comes out by how much of it there is, and what is
   left is the stroke's own light, evenly see-through at the edges. The strokes
   picked up a little colour from the green, and that is taken back out. `over`
   is a flat colour on top of it all. */
const KEY = `#version 300 es
precision highp float;
in vec2 px;uniform vec3 lay;uniform vec4 over;uniform float on;
uniform sampler2D tex;out vec4 o;
void main(){vec3 c=texture(tex,(px-lay.yz)/lay.x/vec2(${W},${H})).rgb;
float a=1.-clamp(c.g-max(c.r,c.b),0.,1.);a=clamp((a-.04)/.96,0.,1.);
vec3 f=c-vec3(0,1.-a,0);f.g=min(f.g,max(f.r,f.b));f=clamp(f,0.,a);
o=vec4(mix(f,vec3(dot(f,vec3(.2126,.7152,.0722))),.6),a)*on;
o=vec4(over.rgb*over.a,over.a)+o*(1.-over.a);}`;

type Rgb = [number, number, number];

/** Everything that can be made before anyone asks. */
interface Kit {
  gl: WebGL2RenderingContext;
  paper: WebGLProgram;
  key: WebGLProgram;
  clip: HTMLVideoElement;
}

function program(gl: WebGL2RenderingContext, frag: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  ["at", "from"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  return p;
}

/** The page's own sharpness, within reason. */
const grain = (): number =>
  Math.min(devicePixelRatio, Math.sqrt(6e6 / (innerWidth * innerHeight)));

function make(): Kit {
  const canvas = document.createElement("canvas");
  snug(canvas, innerWidth * grain(), innerHeight * grain());
  const gl = carded(canvas, { alpha: false, antialias: true, depth: false });
  if (!gl) throw new Error("no webgl2");
  /* Before anything links, or the first question stops the page. */
  gl.getExtension("KHR_parallel_shader_compile");
  const clip = document.createElement("video");
  clip.muted = clip.playsInline = true;
  clip.preload = "auto";
  clip.src = "/vergil.mp4";
  return { gl, paper: program(gl, PAGE), key: program(gl, KEY), clip };
}

function free({ gl, clip }: Kit): void {
  clip.pause();
  clip.removeAttribute("src");
  clip.load();
  letGo(gl);
}

let spare: Kit | undefined;
let bored = 0;

/** A hand is near: fetch the clip, compile, and give it back if it leaves. */
export function prepare(): void {
  clearTimeout(bored);
  const cool = (): void => {
    if (spare) free(spare);
    spare = undefined;
  };
  bored = window.setTimeout(cool, 8000);
  keepWarm("savemefrom", cool);
  void load(SOUND);
  spare ??= make();
}

function photograph(dpr: number): HTMLCanvasElement {
  const plate = read(document.body, PAD);
  /* The murmur leans in as the act starts; it isn't part of the page yet. */
  plate.words = plate.words.filter((w) => !w.el.closest("[data-murmur]"));
  const by = <T extends { x: number; y: number }>(q: T): T => ({
    ...q,
    x: q.x + PAD,
    y: q.y + PAD,
  });
  return develop(
    {
      ...plate,
      w: plate.w + 2 * PAD,
      h: plate.h + 2 * PAD,
      words: plate.words.map(by),
      pictures: plate.pictures.map(by),
      marks: plate.marks.map((m) => ({
        ...m,
        matrix: new DOMMatrix().translate(PAD, PAD).multiply(m.matrix),
      })),
      selected: plate.selected.map(
        (r) => new DOMRect(r.x + PAD, r.y + PAD, r.width, r.height),
      ),
    },
    dpr,
  );
}

/** Any css colour, as light. */
function rgb(color: string): Rgb {
  const x = new OffscreenCanvas(1, 1).getContext("2d", {
    willReadFrequently: true,
  })!;
  x.fillStyle = color;
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/** Play it once. Resolves when the page is the page again. */
export async function perform(alive: () => boolean): Promise<void> {
  prepare();
  clearTimeout(bored);
  const kit = spare!;
  spare = undefined;
  const { gl, clip, paper, key } = kit;
  const canvas = gl.canvas as HTMLCanvasElement;
  /* A clip that is not here in a second is played without: the cuts still
     land, on its clock. */
  if (clip.readyState < 3)
    await new Promise<void>((r) => {
      setTimeout(r, 1000);
      clip.oncanplay = clip.onerror = () => r();
    });
  while (!linked(gl, [paper, key])) await new Promise((r) => setTimeout(r, 8));
  if (!alive() || document.hidden || gl.isContextLost()) return free(kit);

  const w = innerWidth;
  const h = innerHeight;
  const dpr = grain();
  const photo = photograph(dpr);
  const style = getComputedStyle(document.documentElement);
  const ink = rgb(getComputedStyle(document.body).color);
  const lime = rgb(style.getPropertyValue("--color-accent-mark"));

  snug(canvas, w * dpr, h * dpr);
  canvas.style.cssText = `position:fixed;inset:0;width:${w}px;height:${h}px;z-index:40;pointer-events:none`;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (const i of [0, 1]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 16, i * 8);
  }
  const texture = (from: TexImageSource | null): WebGLTexture => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    if (from)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
    return t;
  };
  const page = texture(photo);
  const film = texture(null);
  const at = (p: WebGLProgram, n: string): WebGLUniformLocation | null =>
    gl.getUniformLocation(p, n);
  gl.useProgram(key);
  gl.uniform2f(at(key, "size"), w, h);
  /* The clip covers the window, and so do his strokes. */
  const s = Math.max(w / W, h / H);
  const x = (w - W * s) / 2;
  const y = (h - H * s) / 2;
  gl.uniform3f(at(key, "lay"), s, x, y);
  const over = at(key, "over");
  const on = at(key, "on");
  gl.useProgram(paper);
  gl.uniform2f(at(paper, "size"), w, h);
  gl.uniform1f(at(paper, "pad"), PAD);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const away = PIECES.map(apart);
  const whole = new Float32Array(
    [0, 0, w, 0, 0, h, 0, h, w, 0, w, h].flatMap((_, i, a) =>
      i % 2 ? [] : [a[i], a[i + 1], a[i], a[i + 1]],
    ),
  );
  const mesh = new Float32Array(
    PIECES.reduce((n, p) => n + p.shape.length * 12, 0),
  );
  const fill = (v: Float32Array): void => {
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, v.length / 4);
  };

  /** The page in its pieces: slipped as far as `frame`, thrown `k` apart. */
  const pieces = (frame: number, k: number, held: number): void => {
    let n = 0;
    PIECES.forEach((p, i) => {
      const [sx, sy] = slip(p, frame);
      const [mx, my] = p.middle;
      /* Uneven, and the same every time, like a recording. */
      const turn = (((i * 37) % 11) / 5 - 1) * 0.035 * k;
      const [c, z] = [Math.cos(turn), Math.sin(turn)];
      const put = ([px, py]: Point): void => {
        const [dx, dy] = [px - mx, py - my];
        const tx = mx + dx * c - dy * z + away[i][0] * k * 0.48;
        const ty = my + dx * z + dy * c + away[i][1] * k * 0.48;
        mesh[n++] = tx * s + x;
        mesh[n++] = ty * s + y;
        mesh[n++] = (px - sx * held) * s + x;
        mesh[n++] = (py - sy * held) * s + y;
      };
      p.shape.forEach((a, j) => {
        put(p.middle);
        put(a);
        put(p.shape[(j + 1) % p.shape.length]);
      });
    });
    fill(mesh);
  };

  return new Promise<void>((resolve) => {
    const off = new AbortController();
    const once = { capture: true, passive: true, signal: off.signal };
    let raf = 0;
    let done = false;
    const end = (): void => {
      if (done) return;
      done = true;
      off.abort();
      stay();
      cancelAnimationFrame(raf);
      canvas.remove();
      free(kit);
      resolve();
    };
    const leave = (): void => {
      if (done) return;
      end();
      stopAll();
    };
    /* The press that ends it was for the page, not for what is under it. Ahead
       of `easyOut`, whose own ear for the press takes this one away. */
    addEventListener("pointerdown", swallow, once);
    const stay = easyOut(leave);
    for (const kind of ["wheel", "scroll", "resize", "pagehide"])
      addEventListener(kind, leave, once);
    document.addEventListener("visibilitychange", leave, once);
    matchMedia("(prefers-color-scheme: dark)").addEventListener(
      "change",
      leave,
      once,
    );
    canvas.addEventListener("webglcontextlost", leave, once);

    /* The clip is the clock. If it hiccups, or never starts, the frames are
       counted from the last one it gave. */
    const born = performance.now();
    let shown = 0;
    let seen = born;
    let fresh = false;
    let white = 0;
    const wink = mayFlash();
    const clock = (now: number): number =>
      Math.max(
        shown,
        now - seen > 120 ? shown + ((now - seen - 120) / 1000) * FPS : 0,
      );
    const follow = (): void => {
      if (done || !("requestVideoFrameCallback" in clip)) return;
      clip.requestVideoFrameCallback((now, m) => {
        shown = Math.max(shown, Math.round(m.mediaTime * FPS));
        seen = now;
        fresh = true;
        follow();
      });
    };
    follow();
    clip.currentTime = 0;
    clip.play().catch(() => {});
    play({ tier: "full", url: SOUND });

    const draw = (now: number): void => {
      if (done) return;
      raf = requestAnimationFrame(draw);
      if (!("requestVideoFrameCallback" in clip)) {
        shown = Math.round((clip as HTMLVideoElement).currentTime * FPS);
        seen = now;
        fresh = true;
      }
      const frame = clock(now);
      if (!white && frame >= WHITE) {
        white = now;
        clip.pause();
      }
      /* Seconds since the white. */
      const t = white ? (now - white) / 1000 : 0;
      if (t > DRIFT + HOME) return end();
      const home = clamp((t - DRIFT) / HOME) ** 3;
      const thrown = 0.88 - 0.7 * Math.exp(-t / 0.09) + 0.12 * (t / DRIFT);
      const k = white ? thrown * (1 - home) : 0;

      gl.disable(gl.BLEND);
      gl.useProgram(paper);
      gl.bindTexture(gl.TEXTURE_2D, page);
      /* What shows between them is ink: dark by day, light by night. */
      gl.clearColor(...ink, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!white) fill(whole);
      pieces(frame, k, 1 - home);

      /* On top: his strokes, the white, and the wink. */
      const lift = clamp(1 - t / LIFT);
      const w0 = white ? lift : clamp((frame - 83) / 4);
      const g = wink ? 0.85 * clamp(1 - (now - born) / 1000 / WINK) ** 2 : 0;
      if (white && !lift) return;
      gl.enable(gl.BLEND);
      gl.useProgram(key);
      gl.bindTexture(gl.TEXTURE_2D, film);
      if (fresh && !white && clip.readyState > 1) {
        fresh = false;
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          clip,
        );
        filmed = true;
      }
      gl.uniform1f(on, filmed && !white ? 1 : 0);
      if (w0 > 0) gl.uniform4f(over, 0.992, 0.992, 0.992, w0);
      else gl.uniform4f(over, ...lime, g);
      fill(whole);
    };
    let filmed = false;
    draw(born);
    document.body.append(scenery(canvas));
  });
}
