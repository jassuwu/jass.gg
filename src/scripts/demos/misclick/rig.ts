/**
 * THE GAME'S PICTURE, KEPT READY. Its shaders are linked on the driver's own
 * thread and its first frame is drawn where nobody sees it, so the press itself
 * builds nothing. One rig does for both doors: a whisper round the row and a
 * round in the whole window are the same canvas with the arena set differently.
 */
import { mayFlash } from "@/scripts/friend";
import { carded, linked, snug } from "@/scripts/gl-rig";
import { keepWarm, letGo } from "@/scripts/let-go";
import { createDesktop } from "./desktop";
import { HEAD } from "./render/gl";
import jersey from "./render/jersey10.woff2?url";
import { THEMES } from "./render/palette";
import { createScene } from "./render/scene";
import { createStage, SHADERS } from "./render/stage";
import tiny from "./render/tiny5.woff2?url";

export interface Rig {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  stage: ReturnType<typeof createStage>;
  scene: ReturnType<typeof createScene>;
  desk: ReturnType<typeof createDesktop>;
}

const KEEP_MS = 20_000;
/** Longer than this and the driver isn't coming back in time for anybody. */
const PATIENCE_MS = 3_500;
/** One flash in any second, and one more if somebody goes down. A kill waits only
    for the last kill. The page's own count is besides. */
const APART_MS = 1000;
const BLOW_MS = 520;

const rest = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

let last = -Infinity;
let blew = -Infinity;
const leave = (blow: boolean): boolean => {
  const now = performance.now();
  /* The blow that kills is a hit and a kill at once, and one flash. */
  if (now - last < 30) {
    if (blow) blew = now;
    return true;
  }
  if (now - (blow ? blew : last) < (blow ? BLOW_MS : APART_MS)) return false;
  if (!mayFlash()) return false;
  last = now;
  if (blow) blew = now;
  return true;
};

/** This browser can't, and won't be able to later either. Anything else that
    goes wrong, a letter that didn't download or a driver with a queue in front
    of it, may well come right the next time somebody asks. */
export let hopeless = false;

let faces: FontFace[] = [];
async function letter(): Promise<void> {
  if (faces.length) return;
  faces = [
    new FontFace("Jersey 10", `url(${jersey})`),
    new FontFace("Tiny5", `url(${tiny})`),
  ];
  for (const f of faces) document.fonts.add(f);
  await Promise.all(faces.map((f) => f.load()));
}

/** The canvas's size, in the window's own pixels where there are few enough. */
export const sharp = (w: number, h: number): number =>
  Math.min(devicePixelRatio || 1, 3, Math.sqrt(9e6 / (w * h)));

async function build(): Promise<Rig | undefined> {
  const canvas = document.createElement("canvas");
  const w = document.documentElement.clientWidth;
  const s = sharp(w, innerHeight);
  snug(canvas, w * s, innerHeight * s);
  const gl = carded(canvas, {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) {
    hopeless = true;
    return undefined;
  }
  const never = (why: string): Error => {
    hopeless = !gl.isContextLost();
    return new Error(why);
  };
  try {
    if (
      !gl.getExtension("EXT_color_buffer_float") &&
      !gl.getExtension("EXT_color_buffer_half_float")
    )
      throw never("no float targets");
    gl.getExtension("KHR_parallel_shader_compile");
    const progs: Record<string, WebGLProgram> = {};
    for (const [name, [vs, fs, attribs]] of Object.entries(SHADERS)) {
      const p = (progs[name] = gl.createProgram());
      for (const [type, text] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, HEAD + text);
        gl.compileShader(shader);
        gl.attachShader(p, shader);
      }
      attribs?.forEach((a, i) => gl.bindAttribLocation(p, i, a));
      gl.linkProgram(p);
    }
    const all = Object.values(progs);
    const [by] = [performance.now() + PATIENCE_MS];
    await letter();
    while (!linked(gl, all)) {
      if (performance.now() > by) throw new Error("the shaders never came");
      await rest(8);
    }
    for (const p of all)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw never(
          gl.getProgramInfoLog(p) +
            (gl.getAttachedShaders(p) ?? [])
              .map((x) => gl.getShaderInfoLog(x))
              .join(),
        );
    await rest();
    const stage = createStage(gl, progs);
    const scene = createScene(stage, leave);
    const desk = createDesktop(stage);
    await rest();
    /* A frame of nothing, small. The driver finishes a program the first time
       it draws with it, and that is a stall nobody has to see. */
    stage.size({ fat: 4, left: 40, top: 40, w: 60, h: 60 });
    scene.ground(THEMES[0]);
    stage.solid(stage.atlas.pixel(), 30, 30, { emit: [1, 1, 1] });
    stage.over(stage.atlas.pixel(), 30, 30);
    stage.paint(stage.atlas.pixel(), 30, 30);
    stage.render(
      {
        camera: scene.camera,
        sky: THEMES[0].sky,
        night: THEMES[0].night,
        ambient: THEMES[0].ambient,
        exposure: 1,
        time: 0,
        crumble: 0,
        glitch: 0,
        torn: 0,
      },
      { shown: 1, block: 1, lights: 1, spot: [0, 0, 1] },
    );
    gl.flush();
    return { canvas, gl, stage, scene, desk };
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    letGo(gl);
    return undefined;
  }
}

let kept: Promise<Rig | undefined> | undefined;
let timer: number | undefined;
let busy = false;

/** Have one ready, on any sign of interest. */
export function warm(): Promise<Rig | undefined> {
  clearTimeout(timer);
  timer = window.setTimeout(cool, KEEP_MS);
  keepWarm("misclick", cool);
  if (kept) return kept;
  const mine = (kept = build());
  /* One that failed this time isn't kept, so the next ask gets a new one. */
  void mine.then((rig) => rig || hopeless || kept !== mine || drop());
  return mine;
}

/** Somebody is looking at it, or has stopped. */
export function hold(on: boolean): void {
  busy = on;
  if (!on) void warm();
}

/** Let it go. It declines while somebody is looking. */
export function cool(): void {
  if (!busy) drop();
}

/** Let it go whoever is looking: its card has gone from under it. */
export function drop(): void {
  clearTimeout(timer);
  const was = kept;
  kept = undefined;
  for (const f of faces) document.fonts.delete(f);
  faces = [];
  void was?.then((rig) => {
    rig?.canvas.remove();
    letGo(rig?.gl);
  });
}
