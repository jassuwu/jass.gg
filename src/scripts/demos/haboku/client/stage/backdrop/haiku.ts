/** The poem in the margin, brushed top to bottom and right to left, and the painter's seal under it. */
import type { InkRenderer } from "../../gfx/api.ts";
import { SUMI } from "../../../shared/identity.ts";
import { strokePose } from "../../../shared/levels/motion.ts";
import type { LevelDef, Pose } from "../../../shared/levels/types.ts";
import { makeRng } from "../../../shared/rng.ts";
import { lerp } from "../ink.ts";

const FONT = '"Yuji Syuku", "Hiragino Mincho ProN", "Yu Mincho", serif';
/** Character cell in world units, and canvas pixels per unit. */
const CELL = 31;
const LEADING = 46;
const PX = 3;
const SMALL = "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョ";
const TURNED = "ー〜…―";
const CORNER = "、。，．";

/** Resolves when the brush font is usable, or after a moment without it. */
export function fontReady(text: string): Promise<void> {
  if (typeof document === "undefined" || !document.fonts)
    return Promise.resolve();
  const load = document.fonts.load(`40px "Yuji Syuku"`, text);
  return Promise.race([
    load.then(
      () => {},
      () => {},
    ),
    new Promise<void>((ok) => setTimeout(ok, 2500)),
  ]);
}

let canvas: HTMLCanvasElement | null = null;

function write(
  jp: readonly string[],
  seed: number,
): { w: number; h: number; foot: number } {
  const rnd = makeRng(seed);
  const cols = jp.map((l) => [...l.replace(/\s+/g, "")]);
  const tall = Math.max(
    ...cols.map((c, i) => c.length * CELL + i * CELL * 1.15),
  );
  const w = LEADING * cols.length + 14;
  const h = tall + 20;
  canvas ??= document.createElement("canvas");
  canvas.width = Math.ceil(w * PX);
  canvas.height = Math.ceil(h * PX);
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.scale(PX, PX);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#000";
  let ink = 1;
  let foot = 0;
  cols.forEach((col, i) => {
    const x0 = w - LEADING * (i + 0.5) - 4;
    // Each line starts a little lower than the one before.
    let y = 12 + i * CELL * 1.15 + CELL / 2;
    let drift = 0;
    for (const ch of col) {
      const small = SMALL.includes(ch);
      const corner = CORNER.includes(ch);
      const kana = ch >= "ぁ" && ch <= "ヿ";
      const size = CELL * (kana ? 0.93 : 1.08) * lerp(0.94, 1.07, rnd());
      drift = drift * 0.7 + (rnd() - 0.5) * 2.2;
      // The brush is dipped at the head of a line and again when it runs thin.
      ink = ink < 0.5 ? 1 : ink * lerp(0.86, 0.97, rnd());
      if (ch === col[0]) ink = 1;
      c.save();
      c.globalAlpha = lerp(0.62, 0.96, ink);
      c.translate(
        x0 + drift + (small || corner ? CELL * 0.14 : 0),
        y - (small ? CELL * 0.08 : corner ? CELL * 0.5 : 0),
      );
      c.rotate((TURNED.includes(ch) ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.07);
      c.font = `${size}px ${FONT}`;
      c.fillText(ch, 0, 0);
      c.restore();
      y += corner ? CELL * 0.55 : CELL * (small ? 0.84 : kana ? 0.96 : 1.05);
    }
    if (i === cols.length - 1) foot = y;
  });
  return { w, h, foot };
}

const pose: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };

/** Fighters stand about this far above a stroke, and jump. */
const HEADROOM = 170;
const COLS = 18;
const ROWS = 9;

/** The part of the sheet that is on screen whatever the window's shape, below the scoreboard.
 *  Same reckoning as `frames` in app/camera.ts: the character plus a little room. */
function inView(level: LevelDef): {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
} {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of level.strokes) {
    for (let i = 0; i < s.pts.length; i += 3) {
      const r = s.pts[i + 2]!;
      x0 = Math.min(x0, s.pts[i]! - r);
      x1 = Math.max(x1, s.pts[i]! + r);
      y0 = Math.min(y0, s.pts[i + 1]! - r);
      y1 = Math.max(y1, s.pts[i + 1]! + r);
    }
  }
  return {
    x0: Math.max(90, Math.min(x0 - 150, 260) + 22),
    x1: Math.min(1830, Math.max(x1 + 150, 1660) - 22),
    y0: Math.max(150, Math.min(y0 - 150, 110) + 130),
    y1: Math.min(1050, Math.max(y1 + 70, 960) - 20),
  };
}

interface Spot {
  x: number;
  y: number;
  cost: number;
}

/** Emptiest spot for a w x h block, preferring the light side's margin and keeping clear of the ground
 *  and of the people on it. */
function place(level: LevelDef, w: number, h: number, side: number): Spot {
  const v = inView(level);
  const best: Spot = { x: side < 0 ? v.x1 - w : v.x0, y: v.y0, cost: Infinity };
  for (let ix = 0; ix < COLS; ix++) {
    for (let iy = 0; iy < ROWS; iy++) {
      const x = lerp(v.x0, v.x1 - w, ix / (COLS - 1));
      const y = lerp(v.y0, Math.max(v.y0, v.y1 - h), iy / (ROWS - 1));
      const light = side < 0 ? v.x1 - w - x : x - v.x0;
      let c = light * 0.035 + iy * 5;
      for (const s of level.strokes) {
        const poses = s.motion ? 6 : 1;
        for (let t = 0; t < poses; t++) {
          const p = strokePose(
            s.motion,
            s.motion ? (s.motion.period * t) / 6 : 0,
            pose,
          );
          const cos = Math.cos(p.rot);
          const sin = Math.sin(p.rot);
          for (let i = 0; i < s.pts.length; i += 3) {
            const dx = s.pts[i]! - p.cx;
            const dy = s.pts[i + 1]! - p.cy;
            const px = p.cx + dx * cos - dy * sin + p.tx;
            const py = p.cy + dx * sin + dy * cos + p.ty;
            const gx = Math.max(x - px, px - x - w, 0);
            const gap =
              Math.hypot(gx, Math.max(y - py, py - y - h, 0)) - s.pts[i + 2]!;
            const j = Math.min(i, s.pts.length - 6);
            const walkable =
              Math.abs(s.pts[j + 3]! - s.pts[j]!) >
              Math.abs(s.pts[j + 4]! - s.pts[j + 1]!);
            if (gap < 6) c += 90 / Math.sqrt(poses);
            else if (gap < 40) c += (10 * (1 - gap / 40)) / Math.sqrt(poses);
            else if (walkable && gx < 10 && py > y && py - HEADROOM < y + h)
              c += 5 / Math.sqrt(poses);
          }
        }
      }
      if (c < best.cost) {
        best.cost = c;
        best.x = x;
        best.y = y;
      }
    }
  }
  return best;
}

export function bakeHaiku(
  r: InkRenderer,
  level: LevelDef,
  seed: number,
  side: number,
): void {
  const jp = level.haiku?.jp;
  // The title page has its own words.
  if (level.pool === "title" || !jp || !jp.some((l) => l)) return;
  const { w, h, foot } = write(jp, seed);
  // A narrow margin gets a smaller hand rather than a poem across the ground.
  let k = 1;
  let at = place(level, w, h + 50, side);
  for (const small of [0.88, 0.78]) {
    const next = place(level, w * small, (h + 50) * small, side);
    next.cost += (1 - small) * 70;
    if (next.cost >= at.cost) continue;
    at = next;
    k = small;
  }
  const { x, y } = at;
  r.bakeImage?.(
    canvas!,
    x,
    y,
    (canvas!.width / PX) * k,
    (canvas!.height / PX) * k,
    SUMI,
  );
  r.seal("破墨", x + (LEADING * 0.5 + 9) * k, y + (foot + 14) * k, 30 * k, {
    rot: ((seed % 11) - 5) * 0.008,
  });
}
