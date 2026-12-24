/**
 * THE WHISPER. Three television sets, about the height of two lines, stand up
 * on the words "monitoring the situation" and turn to look at whoever is
 * resting there. Each has a camera on the reader's pointer, live, from where a
 * camera would be. Nothing else happens. Leave and they sit down again.
 *
 * It is the room's own sets and the room's own cameras on a strip of canvas
 * that has the page printed on its back wall, so the words behind are the words.
 * Press while they are up and the same card opens the room.
 */
import { easyOut, occupy, scenery } from "@/scripts/friend";
import { drop } from "@/scripts/gl-rig";

import { COLS, FEED_STEP, Gl, rigs, ROWS, small, STEP } from "./gl";
import {
  add,
  clamp,
  dot,
  eye,
  hash,
  mix,
  place,
  pose,
  within,
  type Pose,
  type V3,
} from "./mesh";
import {
  film,
  NONE,
  photograph,
  ready,
  stand,
  TAN,
  write,
  type Shot,
} from "./shot";

/** Css pixels to a unit: how tall one of them stands. */
const TALL = 38;
/** How far the eye is, in units. Near enough that a set has sides. */
const FAR = 9;

const SETS: Array<{ rgb: V3; pal: number; az: number; ears: boolean }> = [
  { rgb: [0.42, 0.38, 0.29], pal: 1, az: -0.8, ears: false },
  { rgb: [0.24, 0.12, 0.055], pal: 0, az: 0.15, ears: true },
  { rgb: [0.1, 0.105, 0.115], pal: 2, az: 0.9, ears: false },
];

interface Live {
  gl: Gl;
  shot: Shot;
  /** Off the page. `keep` leaves the card alone, for whoever wants it next. */
  end(keep: boolean): void;
}
let live: Live | undefined;
let asked = 0;

/** Hand the card over, if the sets are up. */
export function lend(): { gl: Gl; shot: Shot } | undefined {
  const l = live;
  l?.end(true);
  return l && { gl: l.gl, shot: l.shot };
}

/** Sit down. */
export function hush(): void {
  asked++;
  leave?.();
}
let leave: (() => void) | undefined;

export async function peek(
  words: HTMLElement,
  at: { x: number; y: number },
  mine: (e: PointerEvent) => boolean,
  down: () => void,
): Promise<void> {
  const me = ++asked;
  const [rig] = await Promise.all([rigs.take(), ready()]);
  if (!rig) return;
  const line = words.getClientRects()[0];
  const shot = me === asked && !live && line ? photograph() : undefined;
  if (!shot) {
    drop(rig);
    return;
  }
  const gl = new Gl(rig, shot.paper, small());
  const release = occupy();

  /* A strip of the page: the words, and room over them to stand up in. */
  const box = {
    x: Math.max(0, Math.floor(line.left - 34)) + scrollX,
    y: Math.floor(line.top - TALL * 1.75) + scrollY,
    w: 0,
    h: 0,
  };
  box.w = Math.min(shot.paper.w - box.x, Math.ceil(line.width + 68));
  box.h = Math.ceil(line.bottom + scrollY + 12 - box.y);
  const c = gl.canvas;
  c.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;z-index:10;pointer-events:none`;
  scenery(c);
  document.body.append(c);

  const dpr = Math.min(devicePixelRatio || 1, 3);
  const [hw, hh] = [box.w / 2 / TALL, box.h / 2 / TALL];
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const view = eye(
    [0, 0, FAR],
    [0, 0, 0],
    2 * Math.atan(hh / FAR),
    box.w / box.h,
  );
  /* The tops of the small letters, which is what they stand on. */
  const shelf = (cy - (line.top + scrollY + line.height * 0.27)) / TALL;
  const feeds = new Float32Array(FEED_STEP * 3);
  const glass = new Float32Array(STEP * 4);
  const boxes = new Float32Array(STEP * 12);
  const path = new Float32Array(96);
  const looks = SETS.map(() => ({ yaw: 0, pitch: 0 }));
  const boxAt = SETS.map((): [number, number, number, number] => [
    0, 0, 0.3, 0,
  ]);

  let { x, y } = at;
  let raf = 0;
  let t = 0;
  let last = 0;
  let sitting = -1;
  let over = false;

  const move = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
  };
  const end = (keep: boolean): void => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    off();
    hands.abort();
    leave = undefined;
    live = undefined;
    release();
    c.remove();
    down();
    if (!keep) gl.end();
  };
  const sit = (): void => {
    if (sitting < 0) sitting = 0;
  };
  leave = sit;
  live = { gl, shot, end };
  const off = easyOut(() => end(false), mine);
  const hands = new AbortController();
  const on = { signal: hands.signal, passive: true, capture: true };
  addEventListener("pointermove", move, on);
  for (const k of ["scroll", "wheel", "resize", "pagehide"])
    addEventListener(k, () => end(false), on);
  document.addEventListener("visibilitychange", () => end(false), on);
  c.addEventListener("webglcontextlost", () => end(false), on);

  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    t += dt;
    if (sitting >= 0) sitting += dt;
    if (sitting > 0.2) return end(false);
    draw(dt);
  };

  const draw = (dt: number): void => {
    const who: [number, number] = [x + scrollX, y + scrollY];
    let nb = 0;
    const put = (
      o: Pose,
      half: V3,
      r: number,
      a: ArrayLike<number>,
      b: ArrayLike<number>,
      d: ArrayLike<number>,
    ): void => write(boxes, nb++, o, half, r, a, b, d);
    /* The page itself, as a sheet behind everything. */
    write(
      glass,
      0,
      pose([0, 0, 0]),
      [hw * 1.2, hh * 1.2, 0],
      0,
      [0, 0, 0, 0],
      [0, 0, 0.001, 0.001],
      [1, 0, 0, 1],
    );
    const k = 1 - Math.exp(-dt * 11);
    SETS.forEach((s, i) => {
      /* Up with a bounce, one after another, and down all at once. */
      const u = clamp((t - i * 0.07) / 0.5);
      const up =
        u <= 0
          ? 0
          : 1 - Math.exp(-6.5 * u) * Math.cos(9.5 * u) * (1 - u * u * u);
      const s1 = Math.max(
        0.001,
        up * (sitting < 0 ? 1 : 1 - clamp(sitting / 0.18) ** 2),
      );
      const half: V3 = [0.62 * mix(1.25, 1, s1), 0.47 * s1, 0.36];
      const px =
        (line.left + scrollX + line.width * (0.17 + i * 0.33) - cx) / TALL;
      const o = pose([px, shelf + half[1], 0.75]);
      const dx = (who[0] - cx) / TALL - px;
      const dy = -(who[1] - cy) / TALL - o.p[1];
      const l = looks[i];
      l.yaw = mix(l.yaw, clamp(Math.atan2(dx, 2.6), -0.75, 0.75), k);
      l.pitch = mix(l.pitch, clamp(Math.atan2(dy, 4.2), -0.42, 0.3), k);
      const body = within(o, [0, 0, 0], l.yaw, l.pitch);
      const rect = [i / COLS, 0, 1 / COLS, 1 / ROWS];
      const power = clamp((t - 0.18 - i * 0.09) / 0.4);
      const face = i === 0 ? [-0.12, 0, 0.76, 0.86] : [0, 0.03, 0.88, 0.83];
      put(
        body,
        half,
        0.09 * Math.min(1, s1),
        [...s.rgb, power * 0.97],
        rect,
        face,
      );
      if (s.ears && s1 > 0.5)
        for (const q of [-1, 1]) {
          const ear = pose([0, 0, 0], 0, 0, q * -0.42);
          const root = place(body, q * 0.06, half[1], -0.1);
          put(
            { ...ear, p: add(root, ear.u, 0.27 * s1) },
            [0.012, 0.27 * s1, 0.012],
            0.01,
            [0.6, 0.6, 0.62, 1],
            NONE,
            [0.9, 0, 0, 0],
          );
        }
      write(
        glass,
        i + 1,
        { ...body, p: place(body, face[0] * half[0], face[1] * half[1], 0) },
        [face[2] * half[0], face[3] * half[1], half[2] + 0.004],
        0.07 * s1,
        [i / 3, 0, 1 / 3, 1],
        rect,
        [power, hash(i), 0, 0],
      );
      const asp = (face[2] * half[0]) / (face[3] * 0.47);
      const cam = {
        x: who[0] + 8,
        y: who[1] + 13,
        az: s.az + l.yaw * 0.9,
        el: 0.62,
        d: 74,
      };
      const { P, r, u: high, f } = stand(cam);
      const w = add([who[0] + 9, who[1] + 16, 14], P, -1);
      const z = dot(w, f);
      boxAt[i] = [
        dot(w, r) / (z * TAN * asp),
        dot(w, high) / (z * TAN),
        0.62,
        mix(boxAt[i][3], t > 0.5 ? 1 : 0, 0.12),
      ];
      film(feeds, i, rect, cam, asp, 0, who, hash(i), boxAt[i], [
        s.pal,
        1,
        0,
        0,
        0,
        0,
        -1,
        0,
      ]);
    });
    gl.size(box.w * dpr, box.h * dpr);
    const dark = shot.paper.dark;
    gl.draw({
      t,
      eye: view,
      feeds,
      feedCount: 3,
      boxes,
      boxCount: nb,
      glass,
      glassCount: 4,
      arrowScale: 1,
      chairBoxes: [0, 0],
      region: [
        cx - hw * 1.2 * TALL,
        cy - hh * 1.2 * TALL,
        hw * 2.4 * TALL,
        hh * 2.4 * TALL,
      ],
      me: who,
      path,
      hand: [0, 0],
      real: 0,
      flat: 1,
      rush: 0,
      film: 0,
      mood: dark ? [0.24, 0.25, 0.28] : [1.5, 1.5, 1.5],
      face: dark ? 0.55 : 1.1,
      desk: [0, 0, 0, 0],
      seat: [0, 0, 0, 0],
      cyl: [0, 1, 1, 0],
      map: [1, 0, 1, 0],
      gain: 1,
      spill: dark ? 0.05 : 0,
    });
  };
  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV)
    (window as unknown as { __peek?: unknown }).__peek = {
      canvas: c,
      hold: () => cancelAnimationFrame(raf),
      step: (s: number, to?: [number, number]) => {
        for (let i = 0; i < s * 60; i++) {
          t += 1 / 60;
          if (to) [x, y] = to;
          draw(1 / 60);
        }
      },
    };
}
