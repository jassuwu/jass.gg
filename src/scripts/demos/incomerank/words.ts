/**
 * THE WORDS. Every one is the product's: floor labels and tags from its
 * tower, its GUESS mark, and four numbers through its own formatters.
 *
 * Two kinds. A LABEL belongs to a floor and is laid on the picture last, in
 * the machine face, one texel to one pixel, tied to its floor by a line. It
 * moves with its floor but only a third as fast, because a name that crosses
 * the screen at the speed of the wall it is on cannot be read. Exactly one
 * is up at a time, so no two can ever overlap; when floors come too thick
 * and fast for everyone to be read, the lesser ones pass without a word.
 *
 * A VERDICT is a sign standing in the building at the altitude it is about.
 * The lift arrives at it. There are two, and then the last number, which is
 * said over the drop.
 */
import { ringAngle, ATRIUM, HEIGHT, type Storey } from "./building";
import {
  GAP_LABEL,
  GAP_LEAD,
  GUESS_LABEL,
  ONE_LABEL,
  PEAK_LABEL,
  PEAK_TAIL,
  YOU_LABEL,
  YOU_LEAD,
} from "./numbers";
import { EYE, STAGE, type Renderer, type Sign, type View } from "./renderer";
import type { Door, Ride } from "./ride";

const WHITE = "#fff";
const SOFT = "#c4c4c4";
/* Behind the small print only. Square, like everything here. */
const PLATE = "rgba(6,6,8,.62)";
/* accent-mark, the invariant. The building is dark in both modes, so the
   accent takes the value it has in the dark. YOU and the car; nobody else. */
const LIME = "oklch(0.9392 0.1588 124.39)";

/** Seconds into the tail by which your own floor has said its last word. */
const CLEAR = 0.16;

interface Run {
  text: string;
  px: number;
  bold?: boolean;
  ink?: string;
}
interface Line {
  runs: Run[];
  /** Extra space above, px. */
  gap?: number;
  /** The guess is a hollow mark in the product, and stays one. */
  hollow?: boolean;
}
interface Ink {
  tex: WebGLTexture;
  /** Size on the picture, in backing pixels. */
  w: number;
  h: number;
  /** How far down its first line's middle sits, and where that line ends. */
  mid: number;
  end: number;
}

export const machine = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue(
    "--font-ioskeley",
  ) || "ui-monospace, monospace";

/** Both weights, before anything is drawn with them. */
export async function faces(): Promise<void> {
  const f = machine();
  await Promise.all(
    ["400", "700"].map((w) => document.fonts.load(`${w} 20px ${f}`)),
  ).catch(() => undefined);
}

interface Mark {
  s: number;
  ink: Ink;
  /** When the lift is level with it, and when it may be on screen. */
  t: number;
  from: number;
  to: number;
  famous: boolean;
}

export class Words {
  private readonly r: Renderer;
  private readonly ride: Ride;
  private readonly marks: Mark[] = [];
  private readonly top: Ink;
  private readonly gap: Ink;
  private readonly times: Ink;
  private readonly one: Ink;
  private readonly dot: Ink;
  private readonly px: number;
  private readonly you: number;
  private readonly guess: number;

  constructor(
    r: Renderer,
    all: Storey[],
    ride: Ride,
    door: Door,
    /** Backing pixels per CSS pixel. */
    px: number,
  ) {
    this.r = r;
    this.ride = ride;
    this.px = px;
    const css = r.width / px;
    const small = css < 520;
    const name = door === "whisper" ? 15 : small ? 18 : 22;
    const tag = door === "whisper" ? 11 : small ? 12 : 14;
    this.you = all.findIndex((s) => s.floor?.kind === "you");
    this.guess = all.findIndex((s) => s.guess);

    /* When is the lift level with each landmark? Walk the ride and see. */
    const cross = (q: number): number => {
      let a = 0;
      let b = ride.at.peak;
      for (let i = 0; i < 40; i++) {
        const m = (a + b) / 2;
        if (ride.q(m) < q - 1e-6) a = m;
        else b = m;
      }
      return b;
    };
    const found = all
      .map((s, i) => ({
        s,
        i,
        t: s.floor ? cross(s.q) : 0,
        /* Where the lift stops, the name stays for as long as it does. */
        gone: s.floor ? cross(s.q + 0.8 / HEIGHT) : 0,
      }))
      .filter(({ s }) => s.floor);
    /* A label needs this long to itself, or it is noise. */
    const need = door === "whisper" ? 0.27 : 0.24;
    const must = (i: number): boolean =>
      i === this.you || i === this.guess || i === all.length - 1;
    const kept: typeof found = [];
    for (const f of found) {
      const last = kept[kept.length - 1];
      if (last && f.t - last.t < need && !must(f.i)) continue;
      if (last && f.t - last.t < need && !must(last.i)) kept.pop();
      kept.push(f);
    }
    kept.forEach(({ s, i, t, gone }, k) => {
      const floor = s.floor;
      if (!floor) return;
      const mine = i === this.you;
      const lines: Line[] = [];
      if (s.guess)
        lines.push({
          runs: [{ text: GUESS_LABEL, px: name, bold: true }],
          hollow: true,
        });
      lines.push({
        runs: [
          {
            text: floor.kind === "peak" ? `▲ ${floor.label}` : floor.label,
            px: s.guess ? name * 0.86 : name,
            bold: true,
            ink: mine ? LIME : WHITE,
          },
        ],
        gap: s.guess ? 9 : 0,
      });
      lines.push({
        runs: [
          {
            text: floor.tag.toUpperCase(),
            px: mine ? name : tag,
            bold: mine,
            ink: mine ? LIME : SOFT,
          },
        ],
        gap: 2,
      });
      const before = kept[k - 1];
      const after = kept[k + 1];
      this.marks.push({
        s: i,
        ink: this.ink(lines, this.px, 1, true),
        t,
        from: Math.max(
          before ? (before.gone + t) / 2 : 0,
          /* The verdict has the stage until it has left it. */
          before?.i === this.you ? ride.at.tail + CLEAR : 0,
          t - 0.75,
        ),
        to: mine
          ? ride.at.tail + CLEAR
          : after
            ? Math.min((gone + after.t) / 2, gone + 0.75)
            : ride.at.turn + 0.2,
        famous: floor.kind === "famous" || floor.kind === "peak",
      });
    });

    /* The verdict, inked as the product inks it: the word quiet, the number
       plain, the sign in the accent. */
    const [word, number] = YOU_LABEL.split(" ");
    const big = Math.min(300, r.height / 3);
    this.top = this.ink(
      [
        { runs: [{ text: YOU_LEAD, px: big * 0.155, bold: true }] },
        {
          /* The number's own headroom is room enough. */
          gap: -big * 0.2,
          runs: [
            { text: `${word} `, px: big * 0.42, bold: true, ink: SOFT },
            { text: number.slice(0, -1), px: big, bold: true },
            { text: "%", px: big, bold: true, ink: LIME },
          ],
        },
      ],
      1,
    );
    this.gap = this.ink(
      [
        { runs: [{ text: GAP_LEAD, px: big * 0.29, bold: true }] },
        { runs: [{ text: GAP_LABEL, px: big * 0.5, bold: true }] },
      ],
      1,
      /* It hangs in front of the very people it counts, all of them lit. */
      5,
    );
    const room = css * (small ? 0.86 : door === "whisper" ? 0.7 : 0.5);
    this.times = this.ink([
      { runs: [{ text: PEAK_LABEL, px: room / 6.6, bold: true }] },
      { runs: [{ text: PEAK_TAIL, px: Math.max(13, room / 22) }] },
    ]);
    this.one = this.ink(
      [{ runs: [{ text: ONE_LABEL, px: name * 1.1, bold: true }] }],
      this.px,
      1,
      true,
    );
    const c = document.createElement("canvas");
    c.width = c.height = 4;
    const x = c.getContext("2d");
    if (x) {
      x.fillStyle = "#fff";
      x.fillRect(0, 0, 4, 4);
    }
    this.dot = { tex: r.picture(c), w: 4, h: 4, mid: 2, end: 4 };
  }

  /** Set some lines of type into a texture, with a dark breath round them. */
  private ink(lines: Line[], scale = this.px, shade = 1, plate = false): Ink {
    const c = document.createElement("canvas");
    const x = c.getContext("2d");
    if (!x) throw new Error("no 2d");
    const face = machine();
    const font = (r: Run): string =>
      `${r.bold ? 700 : 400} ${r.px * scale}px ${face}`;
    const pad = 14 * scale * shade;
    const box = 7 * scale;
    let w = 0;
    let h = pad;
    const rows = lines.map((l) => {
      let lw = 0;
      let lh = 0;
      for (const r of l.runs) {
        x.font = font(r);
        lw += x.measureText(r.text).width;
        lh = Math.max(lh, r.px * scale * 1.22);
      }
      if (l.hollow) {
        lw += box * 2;
        lh += box;
      }
      h += (l.gap ?? 0) * scale;
      const row = { l, w: lw, h: lh, y: h };
      h += lh;
      w = Math.max(w, lw);
      return row;
    });
    c.width = Math.ceil(w + pad * 2);
    c.height = Math.ceil(h + pad);
    if (plate) {
      const rim = pad * 0.42;
      x.fillStyle = PLATE;
      x.fillRect(rim, rim, c.width - rim * 2, c.height - rim * 2);
    }
    x.textBaseline = "alphabetic";
    for (let pass = shade > 1 ? -3 : 0; pass < 3; pass++)
      for (const row of rows) {
        let at = pad + (row.l.hollow ? box : 0);
        const base = row.y + row.h * (row.l.hollow ? 0.7 : 0.8);
        x.shadowColor = pass < 2 ? "rgba(0,0,0,.72)" : "transparent";
        x.shadowBlur = pass < 2 ? 9 * scale * shade : 0;
        if (row.l.hollow) {
          x.strokeStyle = SOFT;
          x.lineWidth = 1.5 * scale;
          x.strokeRect(
            pad + scale,
            row.y + scale,
            row.w - scale * 2,
            row.h - scale * 2,
          );
        }
        for (const r of row.l.runs) {
          x.font = font(r);
          x.fillStyle = r.ink ?? WHITE;
          x.fillText(r.text, at, base);
          at += x.measureText(r.text).width;
        }
      }
    return {
      tex: this.r.picture(c),
      w: c.width,
      h: c.height,
      mid: rows[0].y + rows[0].h / 2,
      end: pad + rows[0].w,
    };
  }

  /** Lay an ink flat on the picture with its top left corner at x, y. */
  private lay(i: Ink, x: number, y: number, show: number): Sign {
    const { width: W, height: H } = this.r;
    const cx = Math.round(x) + i.w / 2;
    const cy = Math.round(y) + i.h / 2;
    return {
      tex: i.tex,
      crop: [0, 0, 1, 1],
      at: [(cx / W) * 2 - 1, 1 - (cy / H) * 2, 0],
      x: [i.w / W, 0, 0],
      y: [0, i.h / H, 0],
      show,
      gain: 1,
      solid: false,
    };
  }

  private line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    show: number,
  ): Sign {
    const { width: W, height: H } = this.r;
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const t = 0.6 * this.px;
    const nx = (-(y1 - y0) / l) * t;
    const ny = ((x1 - x0) / l) * t;
    return {
      tex: this.dot.tex,
      crop: [0, 0, 1, 1],
      at: [(x0 + x1) / W - 1, 1 - (y0 + y1) / H, 0],
      x: [(x1 - x0) / W, -(y1 - y0) / H, 0],
      y: [(nx * 2) / W, (-ny * 2) / H, 0],
      show,
      gain: 1,
      solid: false,
    };
  }

  /** A sign standing in the building, square to the lift. */
  private stand(
    i: Ink,
    bearing: number,
    far: number,
    y: number,
    wide: number,
    v: View,
    show: number,
    gain: number,
  ): Sign {
    const hx = wide / 2;
    const hy = (hx * i.h) / i.w;
    const c = Math.cos(bearing);
    const s = Math.sin(bearing);
    const tilt = Math.atan2(y, far);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    return {
      tex: i.tex,
      crop: [0, 0, 1, 1],
      at: [c * far - v.lean[0], y - v.lean[1], s * far - v.lean[2]],
      x: [-s * hx, 0, c * hx],
      y: [-c * st * hy, ct * hy, -s * st * hy],
      show,
      gain,
      solid: true,
    };
  }

  /** Everything that is up at time `t`. `aim` must have been called. */
  signs(t: number, v: View): Sign[] {
    const out: Sign[] = [];
    const { r, ride, px } = this;
    const { width: W, height: H } = r;
    const aspect = W / H;
    const tan = Math.tan(v.fov / 2);
    const upright = aspect < 0.8;
    const fade = (a: number, b: number): number =>
      Math.min(1, Math.max(0, (t - a) / 0.09), Math.max(0, (b - t) / 0.09));

    /* One figure, and what one figure is. */
    if (v.one > 0.01) {
      const [hx, hy, d] = r.project(...r.head(v));
      if (d > 0) {
        const x = (hx * 0.5 + 0.5) * W;
        const y = (0.5 - hy * 0.5) * H;
        const up = 46 * px;
        const left = Math.min(
          W - this.one.w,
          Math.max(0, x - this.one.w * 0.5),
        );
        out.push(this.line(x, y - 5 * px, x, y - up, v.one));
        out.push(this.lay(this.one, left, y - up - this.one.h + 6 * px, v.one));
      }
    }

    /* The floor being passed. */
    for (const m of this.marks) {
      if (t < m.from || t > m.to) continue;
      let show = fade(m.from, m.to);
      const y = r.above(m.s, v) - EYE - v.lean[1];
      const a = ringAngle(m.s, STAGE, 0);
      const R = ATRIUM.radius(m.s);
      const [fx, fy, d] = r.project(
        ATRIUM.centre(m.s) + R * Math.cos(a) - v.lean[0],
        y + (m.famous ? 1.1 : 0),
        R * Math.sin(a) - v.lean[2],
      );
      if (d <= 0.1) continue;
      const mine = m.s === this.you;
      const ax = (fx * 0.5 + 0.5) * W;
      const ay = (0.5 - fy * 0.5) * H;
      if (mine) show *= v.you;
      /* Upright, the count of people wants the same place. One, then the other. */
      if (mine && upright) show *= Math.max(0, 1 - 2 * v.gap);
      show *= 1 - Math.min(1, Math.max(0, Math.abs(fy) - 0.9) * 3);
      if (show <= 0) continue;
      const slow = mine ? 1 : 0.34;
      const ly = H * 0.5 - fy * 0.5 * H * slow - (mine ? 6 * px : 0);
      const reach = (upright ? 26 : 54) * px;
      const pad = 14 * px;
      let lx = ax - reach - m.ink.w + pad;
      lx = Math.min(W - m.ink.w + 2 * px, lx);
      lx = Math.max(upright ? -2 * px : 18 * px, lx);
      out.push(
        this.line(
          lx + m.ink.w - pad * 0.42,
          ly,
          ax - (m.famous ? 14 * px : 0),
          ay,
          show * 0.8,
        ),
      );
      out.push(this.lay(m.ink, lx, ly - m.ink.mid, show));
    }

    /* The verdict. Unlit until the lift lands on it. */
    const wide = tan * aspect * 2;
    if (t > ride.at.leave && t < ride.at.tail + CLEAR) {
      const going = fade(ride.at.leave, ride.at.tail + CLEAR);
      /* Clear of the storeys overhead, which lean in over the right. */
      const far = upright ? 8 : 15;
      /* Upright there is no width to spare, so it mostly follows the eye. */
      const bearing = upright ? 1.39 * 0.25 + v.yaw * 0.75 - 0.02 : 1.16;
      const y = r.above(this.you, v) + (upright ? 1.4 : -0.2);
      const size = Math.min(1.36, wide) * (upright ? 0.65 : 0.54);
      out.push(
        this.stand(
          this.top,
          bearing,
          far,
          y,
          far * size,
          v,
          (0.1 + 0.9 * v.you) * going,
          1,
        ),
      );
      if (v.gap > 0.01) {
        const low = far * (upright ? 0.3 : 0.32);
        out.push(
          this.stand(
            this.gap,
            bearing,
            far * 0.95,
            y - low,
            far * size * (upright ? 1.02 : 1.12),
            v,
            (upright ? Math.max(0, 2 * v.gap - 1) : v.gap) * going,
            1,
          ),
        );
      }
    }

    /* The last number, over the drop. */
    const from = ride.at.unlog + 0.12;
    const to = ride.at.let_go + 0.2;
    if (t > from && t < to) {
      const i = this.times;
      out.push(this.lay(i, (W - i.w) / 2, H * 0.24 - i.h / 2, fade(from, to)));
    }
    return out;
  }
}
