/**
 * THE F75, IN THE PIT. The board's own geometry, straight from its act: the
 * eighty caps, the case and the openings are `board/mesh.ts`, untouched. What
 * is new is how it is lit, because here it is one light among several: each
 * key's led is painted into a small map of the board seen from above, and the
 * gaps show that map.
 */
import { KEYS, ROW_COLORS } from "../board/keys";
import { CAPS, CAP_STRIDE, CASE_STRIDE, HOLES, cap, hull } from "../board/mesh";
import { BEAT, CUE } from "./cues";
import { chase, clamp, hash, pose, ramp, type Mat } from "./maths";
import { HITS } from "./tune";

export { CAP_STRIDE, CASE_STRIDE };
export const GLOW = { w: 144, h: 72 };
const [MAP_W, MAP_H] = [18, 9];

/** The deck's openings, as the shader wants them. */
export const holes = HOLES.flatMap((h) => {
  const x = (i: number): number => h[i]![0];
  const y = (i: number): number => h[i]![1];
  return h.length === 4
    ? [[x(0), x(1), y(0), y(2)]]
    : [
        /* The big one is an L and a foot: rows, modifiers, arrows. */
        [x(0), x(1), y(0), y(7)],
        [x(4), x(5), y(4), y(7)],
        [x(0), x(5), y(2), y(6)],
      ];
})
  .map(
    (b) => `d = min(d, hole(p, vec4(${b.map((n) => n.toFixed(4)).join()})));`,
  )
  .join(" ");

/** One mesh for each width of cap, and which keys wear it. */
export const widths = [...new Set(CAPS.map((c) => c.hw.toFixed(3)))].map(
  (w) => {
    const keys = CAPS.flatMap((c, i) => (c.hw.toFixed(3) === w ? [i] : []));
    const c = CAPS[keys[0]!]!;
    return { keys, hw: c.hw, mesh: cap(c.hw, c.hd, c.tall) };
  },
);
export const body = hull;

const SHIFTED = "`~1!2@3#4$5%6^7&8*9(0)-_=+[{]}\\|;:'\",<.>/?";
const WORDS: Record<string, string> = {
  backspace: "\u2190",
  lshift: "SHIFT",
  rshift: "SHIFT",
  lctrl: "CTRL",
  lalt: "ALT",
  ralt: "ALT",
  pgup: "PU",
  pgdn: "PD",
  up: "\u25B4",
  down: "\u25BE",
  left: "\u25C2",
  right: "\u25B8",
};

/** The front-printed legends, one cell a key, ten to a row. */
export function legends(font: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 640;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const [i, k] of KEYS.entries()) {
    const x = (i % 10) * 128 + 64;
    const y = Math.floor(i / 10) * 80 + 36;
    if (k.name === "space") {
      g.fillRect(x - 36, y + 10, 72, 6);
      continue;
    }
    const at = k.name.length === 1 ? SHIFTED.indexOf(k.name) : -1;
    const s =
      at >= 0 && at % 2 === 0
        ? `${k.name} ${SHIFTED[at + 1]}`
        : (WORDS[k.name] ?? k.name.toUpperCase());
    g.font = `600 ${s.length > 3 ? 27 : 38}px ${font}`;
    g.fillText(s, x, y);
  }
  return c;
}

export class Pit {
  /** x, y, how far down, id: in `KEYS` order, then regrouped by width. */
  readonly caps = new Float32Array(CAPS.length * 7);
  readonly glow = new Uint8Array(GLOW.w * GLOW.h * 4);
  readonly offsets: number[] = [];
  /** What it throws on the front of the stage. */
  shine: [number, number, number] = [0, 0, 0];
  private down = new Float32Array(CAPS.length);
  private heat = new Float32Array(CAPS.length);
  private next = 0;
  private slot: number[] = [];

  constructor() {
    let n = 0;
    for (const w of widths) {
      this.offsets.push(n);
      for (const k of w.keys) this.slot[k] = n++;
    }
  }

  /** Something landed on it. */
  press(key: number, force = 1): void {
    this.down[key] = 1;
    this.heat[key] = Math.max(this.heat[key]!, 0.6 + force * 0.4);
  }

  /** The nearest key to a place on the board, in key units. */
  near(x: number, y: number): number {
    let best = 0;
    let least = Infinity;
    CAPS.forEach((c, i) => {
      const d = Math.max(0, Math.abs(c.x - x) - c.hw) + Math.abs(c.y - y);
      if (d < least) [least, best] = [d, i];
    });
    return best;
  }

  step(t: number, dt: number): void {
    while (this.next < HITS.length && HITS[this.next]!.at <= t) {
      const h = HITS[this.next++]!;
      if (t - h.at < 0.15) this.press(h.key, h.force);
    }
    const on =
      ramp(CUE.roll - 0.2, CUE.roll + 0.5, t) * 0.45 +
      ramp(CUE.rise, CUE.rise + 1, t) * 0.55;
    const { glow } = this;
    glow.fill(0);
    let [sr, sg, sb] = [0, 0, 0];
    /* The bow: every key goes down in one wave and comes back in another. */
    const nod = (at: number, x: number): number => {
      const k = t - at - (x + 8) * 0.028;
      return clamp(k * 6) * (1 - clamp((k - 0.75) * 4));
    };
    for (let i = 0; i < CAPS.length; i++) {
      const c = CAPS[i]!;
      this.down[i] = chase(this.down[i]!, 0, 11, dt);
      this.heat[i] = chase(this.heat[i]!, 0, 2.6, dt);
      const press = Math.max(
        this.down[i]! > 0.25 ? 1 : this.down[i]! * 4,
        nod(CUE.bow, c.x),
        nod(CUE.bow2, -c.x),
      );
      const row = ROW_COLORS[KEYS[i]!.row]!;
      /* A slow swell along the board, under what is being played. */
      const swell =
        0.5 + 0.5 * Math.sin(c.x * 0.5 - t * Math.PI * BEAT + c.y * 0.4);
      const level = on * (0.3 + 0.12 * swell + 0.95 * this.heat[i]!);
      const white = this.heat[i]! * 0.35;
      const lin = row.map(
        (v) => ((v / 255) ** 2.2 * (1 - white) + white) * level,
      );
      const at = this.slot[i]! * 7;
      this.caps[at] = c.x;
      this.caps[at + 1] = c.y;
      this.caps[at + 2] = press * 0.17;
      this.caps[at + 3] = i;
      this.caps[at + 4] = lin[0]!;
      this.caps[at + 5] = lin[1]!;
      this.caps[at + 6] = lin[2]!;
      sr += lin[0]!;
      sg += lin[1]!;
      sb += lin[2]!;
      /* Its led, seen from above: under the cap, towards the typist. */
      const px = (c.x / MAP_W + 0.5) * GLOW.w;
      const py = ((c.y - 0.12) / MAP_H + 0.5) * GLOW.h;
      const wide = Math.max(0, c.hw - 0.45) * (GLOW.w / MAP_W);
      const R = 5;
      for (
        let y = Math.max(0, Math.floor(py - R));
        y <= Math.min(GLOW.h - 1, py + R);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(px - R - wide));
          x <= Math.min(GLOW.w - 1, px + R + wide);
          x++
        ) {
          const dx = Math.max(0, Math.abs(x + 0.5 - px) - wide);
          const w = Math.exp(-(dx * dx + (y + 0.5 - py) ** 2) / 9) * 175;
          const o = (y * GLOW.w + x) * 4;
          for (let k = 0; k < 3; k++)
            glow[o + k] = Math.min(255, glow[o + k]! + lin[k]! * w);
        }
    }
    const n = CAPS.length / 3.2;
    this.shine = [sr / n, sg / n, sb / n];
  }

  /** It comes up on the lift, tipped towards the house. */
  model(t: number, size: number, z: number): Mat {
    const up = ramp(CUE.rise + 0.1, CUE.up + 0.2, t);
    const breath =
      Math.sin(t * Math.PI * 2 * BEAT) * 0.006 + (hash(3) - 0.5) * 0;
    return pose([0, -0.34 - (1 - up) * 1.5 + breath, z], size, 0.4);
  }
}
