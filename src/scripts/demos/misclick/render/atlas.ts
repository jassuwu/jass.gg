// Every sprite in the game lives in one texture, drawn at load (or on first use) with canvas 2D.
// Two encodings: "ink" pixels store R shade, G how much player colour, B how much they glow;
// "true" pixels are plain colour.

import { CURSORS, type Skin } from "./bitmaps";

export interface Sprite {
  x: number;
  y: number;
  w: number;
  h: number;
  true?: boolean;
}

const SIZE = 2048;
const DISPLAY = 56 / 3; // Jersey 10: the size at which one font pixel is one world pixel
const SMALL = 8; // Tiny5, same idea

const INK = {
  black: "#000",
  white: "#f00",
  grey: "#900",
  dim: "#400",
  body: "#ff0",
  glow: "#f0f",
};

import type { BoxKind } from "../sim/types";

export function createAtlas(gl: WebGL2RenderingContext) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingEnabled = false;
  const cache = new Map<string, Sprite>();
  /** What each of the page's own windows says, by its seed. */
  let pages: string[][] = [];
  let shelfX = 1,
    shelfY = 1,
    shelfH = 0;

  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    SIZE,
    SIZE,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Sprites handed out before a reset point at reused space; callers never hold them across frames.
  function reset() {
    cache.clear();
    c.clearRect(0, 0, SIZE, SIZE);
    shelfX = shelfY = 1;
    shelfH = 0;
  }

  function make(
    key: string,
    w: number,
    h: number,
    draw: (x: number, y: number) => void,
    isTrue = false,
    mono?: string,
  ): Sprite {
    const hit = cache.get(key);
    if (hit) return hit;
    w = Math.ceil(w);
    h = Math.ceil(h);
    if (shelfX + w + 2 > SIZE) {
      shelfX = 1;
      shelfY += shelfH + 2;
      shelfH = 0;
    }
    if (shelfY + h + 2 > SIZE) {
      reset();
      return make(key, w, h, draw, isTrue, mono);
    }
    const s: Sprite = { x: shelfX, y: shelfY, w, h, true: isTrue };
    c.save();
    c.beginPath();
    c.rect(s.x, s.y, w, h);
    c.clip();
    draw(s.x, s.y);
    c.restore();
    // Hard edges only: fonts are drawn on their own grid but the rasteriser still softens a few.
    const img = c.getImageData(s.x, s.y, w, h);
    const one = mono ? [1, 2, 3].map((i) => parseInt(mono[i], 16) * 17) : null;
    for (let i = 0; i < img.data.length; i += 4) {
      const on = img.data[i + 3] > 127;
      img.data[i + 3] = on ? 255 : 0;
      // Lettering is one colour. Smoothed edges would otherwise leak a fringe of another.
      if (one && on) {
        img.data[i] = one[0];
        img.data[i + 1] = one[1];
        img.data[i + 2] = one[2];
      }
    }
    c.putImageData(img, s.x, s.y);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      s.x,
      s.y,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      img,
    );
    shelfX += w + 2;
    shelfH = Math.max(shelfH, h);
    cache.set(key, s);
    return s;
  }

  const px = (x: number, y: number, w: number, h: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
  };
  const rows = (
    r: readonly string[],
    x: number,
    y: number,
    ink: Record<string, string>,
  ) => {
    r.forEach((row, j) => {
      for (let i = 0; i < row.length; i++)
        if (ink[row[i]]) px(x + i, y + j, 1, 1, ink[row[i]]);
    });
  };
  const small = (t: string, x: number, y: number, col: string = INK.black) => {
    c.font = `${SMALL}px Tiny5`;
    c.textBaseline = "alphabetic";
    c.fillStyle = col;
    c.fillText(t, x, y + 6);
  };
  const smallWidth = (t: string) => {
    c.font = `${SMALL}px Tiny5`;
    return Math.ceil(c.measureText(t).width);
  };

  function text(
    t: string,
    scale = 1,
    color: keyof typeof INK = "white",
  ): Sprite {
    c.font = `${DISPLAY * scale}px "Jersey 10"`;
    const w = Math.max(1, Math.ceil(c.measureText(t).width));
    return make(
      `t:${scale}:${color}:${t}`,
      w,
      14 * scale,
      (x, y) => {
        c.font = `${DISPLAY * scale}px "Jersey 10"`;
        c.textBaseline = "alphabetic";
        c.fillStyle = INK[color];
        c.fillText(t, x, y + 11 * scale);
      },
      false,
      INK[color],
    );
  }

  /** One solid display letter, cropped to its ink: ten font pixels tall, no side bearings. */
  function glyph(ch: string, w: number, h: number): Sprite {
    const scale = h / 10;
    return make(
      `g:${ch}:${h}`,
      w,
      h,
      (x, y) => {
        c.font = `${DISPLAY * scale}px "Jersey 10"`;
        c.textBaseline = "alphabetic";
        c.fillStyle = INK.white;
        c.fillText(ch, x, y + 10 * scale);
      },
      false,
      INK.white,
    );
  }

  /** A tooltip: how the machine explains itself. */
  function tag(t: string): Sprite {
    const w = smallWidth(t) + 7;
    return make(`tag:${t}`, w, 12, (x, y) => {
      px(x, y, w, 12, INK.black);
      px(x + 1, y + 1, w - 2, 10, INK.white);
      small(t, x + 4, y + 2);
    });
  }

  const kit = { px, small, smallWidth, frame, button, rows, INK, ctx: c };
  /** Anything else, drawn by the caller with the same inks. */
  function custom(
    key: string,
    w: number,
    h: number,
    draw: (x: number, y: number, k: typeof kit) => void,
    isTrue = false,
    mono?: string,
  ): Sprite {
    return make(`x:${key}`, w, h, (x, y) => draw(x, y, kit), isTrue, mono);
  }

  function label(t: string, color: keyof typeof INK = "white"): Sprite {
    return make(
      `l:${color}:${t}`,
      Math.max(1, smallWidth(t)),
      8,
      (x, y) => small(t, x, y, INK[color]),
      false,
      INK[color],
    );
  }

  /** Cursor chat: a speech bubble in the player's colour. */
  function bubble(t: string): Sprite {
    const w = smallWidth(t) + 7;
    return make(`b:${t}`, w, 12, (x, y) => {
      px(x, y, w, 12, INK.black);
      px(x + 1, y + 1, w - 2, 10, INK.body);
      small(t, x + 4, y + 2);
    });
  }

  function cursor(skin: Skin): Sprite {
    const b = CURSORS[skin];
    return make(`c:${skin}`, b.rows[0].length, b.rows.length, (x, y) =>
      rows(b.rows, x, y, { X: INK.black, o: INK.body }),
    );
  }

  function frame(x: number, y: number, w: number, h: number, title: string) {
    px(x, y, w, h, INK.black);
    px(x + 1, y + 1, w - 2, h - 2, INK.white);
    px(x + 1, y + 10, w - 2, 1, INK.black);
    for (let i = 2; i < 10; i += 2) px(x + 3, y + i, w - 6, 1, INK.grey);
    px(x + 5, y + 2, 9, 7, INK.white);
    px(x + 6, y + 2, 7, 7, INK.black);
    px(x + 7, y + 3, 5, 5, INK.white);
    const tw = Math.min(smallWidth(title), w - 24);
    const tx = x + Math.max(16, Math.round((w - tw) / 2));
    px(tx - 2, y + 1, tw + 4, 9, INK.white);
    c.save();
    c.beginPath();
    c.rect(tx, y, tw, 11);
    c.clip();
    small(title, tx, y + 2);
    c.restore();
  }

  function button(x: number, y: number, w: number, t: string) {
    px(x + 1, y, w - 2, 11, INK.black);
    px(x, y + 1, w, 9, INK.black);
    px(x + 1, y + 1, w - 2, 9, INK.white);
    small(t, x + Math.round((w - smallWidth(t)) / 2) + 1, y + 2);
  }

  /** The face of one desktop window. `seed` varies the contents. */
  function window(
    kind: BoxKind,
    w: number,
    h: number,
    title: string,
    seed: number,
  ): Sprite {
    w = Math.round(w);
    h = Math.round(h);
    if (kind === "letter") return glyph(title, w, h);
    const isTrue = kind === "ad";
    return make(
      `w:${kind}:${w}:${h}:${title}:${seed}`,
      w,
      h,
      (x, y) => {
        if (kind === "ad") return ad(x, y, w, h, title, seed);
        frame(x, y, w, h, title);
        pages[seed]?.forEach((t, i) => small(t, x + 5, y + 13 + i * 9));
      },
      isTrue,
    );
  }

  function ad(
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    seed: number,
  ) {
    const [bg, fg, hot] = AD_COLORS[seed % AD_COLORS.length];
    px(x, y, w, h, "#000");
    px(x + 1, y + 1, w - 2, h - 2, bg);
    px(x + 1, y + 1, w - 2, 9, "#0a1a8c");
    small("ad", x + 4, y + 2, "#fff");
    px(x + w - 10, y + 2, 7, 7, "#ddd");
    small("x", x + w - 8, y + 2, "#000");
    for (let i = 0; i < w + h; i += 12) {
      c.fillStyle = hot;
      c.beginPath();
      c.moveTo(x + i, y + h - 6);
      c.lineTo(x + i + 6, y + h - 6);
      c.lineTo(x + i, y + h);
      c.lineTo(x + i - 6, y + h);
      c.fill();
    }
    c.font = `${DISPLAY}px "Jersey 10"`;
    c.fillStyle = fg;
    title
      .split("|")
      .forEach((s, i) =>
        c.fillText(
          s,
          x + Math.round((w - c.measureText(s).width) / 2),
          y + 23 + i * 12,
        ),
      );
  }

  const ball = (d: number) =>
    make(`ball:${d}`, d, d, (x, y) => {
      const r = d / 2;
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++) {
          const dx = (i + 0.5 - r) / r,
            dy = (j + 0.5 - r) / r,
            q = dx * dx + dy * dy;
          if (q > 1) continue;
          const edge = q > 1 - 2.2 / r;
          const lit = Math.max(0, 0.9 - Math.hypot(dx + 0.4, dy + 0.45));
          const v = edge
            ? 0
            : lit > 0.72
              ? 255
              : 70 + ((i + j) & 1) * 40 + lit * 90;
          px(x + i, y + j, 1, 1, `rgb(${v},${edge ? 0 : 130},0)`);
        }
    });

  const disc = (d: number) =>
    make(`disc:${d}`, d, d, (x, y) => {
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++)
          if (Math.hypot(i + 0.5 - d / 2, j + 0.5 - d / 2) <= d / 2)
            px(x + i, y + j, 1, 1, INK.body);
    });

  const pixel = () => make("px", 4, 4, (x, y) => px(x, y, 4, 4, INK.body));
  const white = () => make("white", 4, 4, (x, y) => px(x, y, 4, 4, INK.white));
  const ring = (d: number, t = 2) =>
    make(`ring:${d}:${t}`, d, d, (x, y) => {
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++) {
          const q = Math.hypot(i + 0.5 - d / 2, j + 0.5 - d / 2);
          if (q <= d / 2 && q > d / 2 - t) px(x + i, y + j, 1, 1, INK.body);
        }
    });
  const link = () =>
    make("link", 5, 5, (x, y) => {
      px(x + 1, y, 3, 5, INK.black);
      px(x, y + 1, 5, 3, INK.black);
      px(x + 1, y + 1, 3, 3, INK.grey);
      px(x + 2, y + 2, 1, 1, INK.black);
    });
  /** A solid slab with the classic scrollbar look, for walls. */
  const slab = (w: number, h: number) =>
    make(`slab:${w}:${h}`, w, h, (x, y) => {
      px(x, y, w, h, INK.black);
      px(x + 1, y + 1, w - 2, h - 2, INK.grey);
      for (let j = 1; j < h - 1; j++)
        for (let i = 1; i < w - 1; i++)
          if ((i + j) & 1) px(x + i, y + j, 1, 1, INK.dim);
      const v = h > w,
        s = Math.min(w, h);
      if (s >= 10)
        for (const k of [0, 1]) {
          const bx = v ? x : x + k * (w - s),
            by = v ? y + k * (h - s) : y;
          px(bx, by, s, s, INK.black);
          px(bx + 1, by + 1, s - 2, s - 2, INK.white);
          const m = Math.floor(s / 2);
          for (let i = 0; i < 3; i++) {
            const o = k ? 2 - i : i;
            v
              ? px(
                  bx + m - i,
                  by + m - 1 + (k ? 1 - i : i),
                  1 + i * 2,
                  1,
                  INK.black,
                )
              : px(
                  bx + m - 1 + (k ? 1 - i : i),
                  by + m - i,
                  1,
                  1 + i * 2,
                  INK.black,
                );
            void o;
          }
        }
    });

  return {
    tex,
    size: SIZE,
    canvas,
    text,
    label,
    tag,
    glyph,
    custom,
    smallWidth,
    bubble,
    cursor,
    window,
    ball,
    disc,
    pixel,
    white,
    ring,
    link,
    slab,
    /** The page's windows, for the next round. */
    setPages(to: string[][]) {
      pages = to;
      reset();
    },
  };
}

export type Atlas = ReturnType<typeof createAtlas>;
export type Kit = Parameters<Parameters<Atlas["custom"]>[3]>[2];

const AD_COLORS: [string, string, string][] = [
  ["#ffe600", "#e4002b", "#e4002b"],
  ["#ff4fa3", "#fff", "#ffe600"],
  ["#19e36b", "#000", "#fff"],
  ["#ff7a00", "#fff", "#000"],
];
