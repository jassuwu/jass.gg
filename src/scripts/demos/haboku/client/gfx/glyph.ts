/** Writes kanji: turns stroke-order data into brush strokes, up to a given progress. */
import { glyph } from "../../shared/kanji/index.ts";
import type { GlyphOpts } from "./api.ts";
import type { Mesh } from "./mesh.ts";
import { ribbon } from "./ribbon.ts";

interface Entry {
  strokes: number[][];
  len: number[];
  total: number;
}
const cache = new Map<string, Entry | null>();
/** Brush travel in the air between strokes, as a fraction of the box. */
const LIFT = 0.16;

function entry(ch: string): Entry | null {
  let e = cache.get(ch);
  if (e !== undefined) return e;
  const strokes = glyph(ch)?.strokes;
  if (!strokes) {
    cache.set(ch, null);
    return null;
  }
  const len = strokes.map((s) => {
    let l = 0.04;
    for (let i = 3; i < s.length; i += 3)
      l += Math.hypot(s[i] - s[i - 3], s[i + 1] - s[i - 2]);
    return l;
  });
  e = {
    strokes,
    len,
    total: len.reduce((a, b) => a + b, 0) + LIFT * (strokes.length - 1),
  };
  cache.set(ch, e);
  return e;
}

export function hasGlyph(ch: string): boolean {
  return entry(ch) !== null;
}
export function strokeCount(ch: string): number {
  return entry(ch)?.strokes.length ?? 0;
}

const buf = new Float32Array(4 * 600);

/** `even` > 0 forces a constant width, for seal carving. */
export function writeGlyph(
  m: Mesh,
  ch: string,
  o: GlyphOpts,
  boilDefault: number,
  even = 0,
): void {
  const e = entry(ch);
  if (!e) return;
  const size = o.size,
    hw = (o.weight ?? 0.055) * size,
    dry = o.dry ?? 0.25,
    seed = o.seed ?? ch.charCodeAt(0);
  const rot = o.rot ?? 0,
    c = Math.cos(rot) * size,
    s = Math.sin(rot) * size;
  let left = (o.progress ?? 1) * e.total;
  const n = e.strokes.length;
  for (let k = 0; k < n && left > 0; k++) {
    const st = e.strokes[k],
      sl = e.len[k],
      np = Math.min(600, st.length / 3),
      part = left < sl ? left / sl : 1;
    const stop = part * (sl - 0.04);
    let at = 0,
      cnt = 0;
    for (let i = 0; i < np; i++) {
      let x = st[i * 3],
        y = st[i * 3 + 1],
        w = st[i * 3 + 2],
        end = false;
      if (i > 0) {
        const px = st[i * 3 - 3],
          py = st[i * 3 - 2],
          l = Math.hypot(x - px, y - py);
        if (part < 1 && at + l >= stop) {
          const f = l > 0 ? (stop - at) / l : 0;
          x = px + (x - px) * f;
          y = py + (y - py) * f;
          w = st[i * 3 - 1] + (w - st[i * 3 - 1]) * f;
          end = true;
        }
        at += l;
      }
      const gx = x - 0.5,
        gy = y - 0.5,
        j = cnt * 4,
        t = at / sl;
      buf[j] = o.x + gx * c - gy * s;
      buf[j + 1] = o.y + gx * s + gy * c;
      // the press of the first touch is easy to overdo: keep heads from turning into balls
      const hd = (at * size) / hw;
      buf[j + 2] =
        even > 0
          ? even * size
          : Math.max(w, 0.04) * hw * (1 - 0.2 * Math.exp(-hd * hd * 0.5));
      // the brush is re-dipped every few strokes and runs dry along each one
      buf[j + 3] = 1 - dry * (0.12 + 0.62 * t + 0.32 * ((k % 4) / 3));
      cnt++;
      if (end) break;
    }
    const tip = st[st.length - 1];
    const fray =
      even > 0 || part < 1
        ? 0.05
        : tip < 0.4
          ? 0.12 + 0.55 * dry
          : 0.06 + 0.12 * dry;
    ribbon(
      m,
      buf,
      cnt,
      o.color,
      o.alpha ?? 1,
      seed * 31 + k,
      o.boil ?? boilDefault,
      fray,
      o.opaque ?? false,
    );
    left -= sl + LIFT;
  }
}
