import { plateOf, type Sign } from "./garden";

/**
 * The signs' faces, painted once onto one picture that both engines upload.
 *
 * It's data in a picture's clothes, not a picture: red is the letters, green is
 * the plate, blue is the light along the plate's top edge. Alpha is always 1, so
 * nothing is multiplied by it on the way to the graphics card. Upload it as
 * plain RGBA8 (not sRGB) and make mipmaps.
 *
 * A standing sign is a dark zinc plate with its letters cut right through, so
 * the low sun behind is what you read:
 *
 *   plate = ZINC in whatever light there is, plus the sun * blue * 0.12
 *   words = CUT by day, a lamp's worth of it after dark. GLOW if it's loud
 *   colour = mix(plate, words, red), and green says how much of it is there
 *
 * One lying round the graph is only its letters: INK, with red for how much.
 */
export const ZINC = [0.016, 0.018, 0.022] as const;
export const CUT = [1.5, 0.84, 0.42] as const;
export const INK = [0.21, 0.235, 0.28] as const;

export interface Atlas {
  /** u, v, width and height of each sign's face, 0-1, in the order given. */
  cells: Float32Array;
  width: number;
  height: number;
}

export const SIGN_FONT =
  '"Bricolage Grotesque Variable", system-ui, sans-serif';

/** Letter height in the atlas, in pixels. */
const EM = 80;
/** Room round each face, so its neighbours don't bleed in when it's small. */
const GAP = 16;
const WIDTH = 2048;

interface Face {
  sign: Sign;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Shelves the faces, and says the same thing twice only once. */
function shelve(signs: readonly Sign[]): {
  faces: Face[];
  of: number[];
  height: number;
} {
  const faces: Face[] = [];
  const seen = new Map<string, number>();
  let x = GAP;
  let y = GAP;
  let row = 0;
  const of = signs.map((sign) => {
    const key = JSON.stringify(sign.lines);
    const had = seen.get(key);
    if (had !== undefined) return had;
    const plate = plateOf(sign.lines);
    const w = Math.ceil(plate.wide * EM);
    const h = Math.ceil(plate.high * EM);
    if (x + w + GAP > WIDTH) {
      x = GAP;
      y += row + GAP;
      row = 0;
    }
    faces.push({ sign, x, y, w, h });
    seen.set(key, faces.length - 1);
    x += w + GAP;
    row = Math.max(row, h);
    return faces.length - 1;
  });
  let height = 64;
  while (height < y + row + GAP) height *= 2;
  return { faces, of, height };
}

const cellsOf = ({ faces, of, height }: ReturnType<typeof shelve>) =>
  new Float32Array(
    of.flatMap((i) => {
      const f = faces[i];
      return [f.x / WIDTH, f.y / height, f.w / WIDTH, f.h / height];
    }),
  );

/** Where each face goes, without painting anything. */
export function layAtlas(signs: readonly Sign[]): Atlas {
  const laid = shelve(signs);
  return { cells: cellsOf(laid), width: WIDTH, height: laid.height };
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;

/** Waits for the site's letters, but not for long, and paints every sign. */
export async function paintSigns(
  signs: readonly Sign[],
  font = SIGN_FONT,
): Promise<Atlas & { canvas: Canvas }> {
  if (typeof document !== "undefined" && document.fonts)
    await Promise.race([
      document.fonts.load(`700 ${EM}px ${font}`, "today 1234").catch(() => {}),
      new Promise((ok) => setTimeout(ok, 800)),
    ]);
  return paintNow(signs, font);
}

/** The same without the wait, for when the letters are known to be there. */
export function paintNow(
  signs: readonly Sign[],
  font = SIGN_FONT,
): Atlas & { canvas: Canvas } {
  const laid = shelve(signs);
  const { faces, height } = laid;
  let canvas: Canvas;
  if (typeof OffscreenCanvas !== "undefined")
    canvas = new OffscreenCanvas(WIDTH, height);
  else {
    canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = height;
  }
  const c = canvas.getContext("2d") as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!c) throw new Error("no 2d canvas to paint the signs on");
  c.fillStyle = "#000";
  c.fillRect(0, 0, WIDTH, height);
  c.globalCompositeOperation = "lighter";
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  for (const { sign, x, y, w, h } of faces) {
    const plate = () => {
      c.beginPath();
      c.roundRect(x + 2, y + 2, w - 4, h - 4, EM * 0.13);
      c.fill();
    };
    c.fillStyle = "#0f0";
    plate();
    const lit = c.createLinearGradient(0, y + 2, 0, y + 2 + EM * 0.13);
    lit.addColorStop(0, "#00f");
    lit.addColorStop(1, "#000");
    c.fillStyle = lit;
    plate();

    c.fillStyle = "#f00";
    let top = y + EM * 0.16;
    for (const line of sign.lines) {
      const px = EM * line.size;
      c.font = `700 ${px.toFixed(1)}px ${font}`;
      // the last argument squeezes a line that came out wider than it was guessed
      c.fillText(line.text, x + w / 2, top + px * 0.76, w - EM * 0.4);
      top += px;
    }
  }
  return { canvas, cells: cellsOf(laid), width: WIDTH, height };
}
