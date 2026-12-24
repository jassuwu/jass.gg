/**
 * THE PAD WITHOUT THE PAPER. The same pages and the same dates, one at a time
 * and lying still: for a reader who asked for less motion, and for a browser
 * with no card to bend a sheet on. Nothing turns, nothing blurs. The page you
 * are holding the date of is the page you see.
 */
import { pageCanvas } from "@/scripts/page-capture";
import type { Lines, Rgb, Sheet, Shot } from "./rewind-gl";

const DENSE = 2;
const css = (c: Rgb): string =>
  `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;

export class Flat {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly files: ImageBitmap[] = [];
  private readonly whole = new Map<number, ImageBitmap | HTMLCanvasElement>();
  private shown = -1;
  private W = 1;
  private H = 1;

  constructor(
    private readonly sheets: Sheet[],
    private readonly text: Lines,
  ) {
    const { canvas, ctx } = pageCanvas(1, 1)!;
    this.canvas = canvas;
    this.ctx = ctx;
  }

  file(i: number, src: ImageBitmap): void {
    this.files[i] = src;
    this.shown = -1;
  }

  picture(i: number, src: ImageBitmap | HTMLCanvasElement): void {
    this.whole.set(i, src);
    this.shown = -1;
  }

  resize(w: number, h: number, scale: number): void {
    [this.W, this.H] = [w, h];
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    this.shown = -1;
  }

  draw({ p }: Pick<Shot, "p">): void {
    const at = Math.min(this.sheets.length - 1, Math.max(0, Math.round(p)));
    if (at === this.shown) return;
    this.shown = at;
    const { ctx, text, W, H, canvas } = this;
    const sheet = this.sheets[at];
    const k = canvas.width / W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = css(sheet.negative?.paper ?? sheet.paper);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    /* A negative, held up to the light. */
    canvas.style.filter = sheet.negative ? "invert(1) hue-rotate(180deg)" : "";
    const whole = this.whole.get(at);
    if (!sheet.lines) {
      if (!whole) return;
      const s = Math.max(
        canvas.width / whole.width,
        canvas.height / whole.height,
      );
      ctx.drawImage(
        whole,
        (canvas.width - whole.width * s) / 2,
        (canvas.height - whole.height * s) / 2,
        whole.width * s,
        whole.height * s,
      );
      return;
    }
    const wide = text.width / DENSE;
    const fit = W < 640 ? W / wide : Math.max(1, (H * DENSE) / text.height);
    const s = (fit / DENSE) * k;
    const x = (canvas.width - text.width * s) / 2;
    const foot = text.height - sheet.foot * DENSE;
    const down = canvas.height / s - text.height;
    for (let i = 0; i < sheet.lines.length; i += 2) {
      const [y, id] = [sheet.lines[i], sheet.lines[i + 1] * 3];
      const src = this.files[text.strips[id]];
      if (!src) continue;
      const stuck = sheet.foot > 0 && y >= foot;
      const [from, n] = [text.strips[id + 1], text.strips[id + 2]];
      const top = (stuck ? y + down : y) * s;
      ctx.drawImage(src, 0, from, text.width, n, x, top, text.width * s, n * s);
    }
  }

  end(): void {
    this.canvas.remove();
    for (const f of this.files) f?.close();
  }
}
