#!/usr/bin/env bun
/**
 * ansi frames → mojify.film. The format, the model and the walk through a
 * frame are all in src/scripts/demos/mojify/film-codec.ts, which the site's
 * decoder uses too, so the writer and the reader cannot drift apart.
 *
 * usage:
 *   bun convert.ts <framesDir> <fps> <out.film> [light] [chroma] [stay]
 *   bun convert.ts <v1.frames.json> <out.film>
 *
 * The first reads every *.ansi / *.txt in <framesDir> in name order (zero-pad
 * the names), parses the truecolor escapes mojify emits and writes one film.
 * Glyphs are kept exactly. Colors are stepped in OKLab: `light` and `chroma`
 * are the steps, and `stay` is how far the source may wander from the color
 * a cell is already showing before that cell gets a new one, all in OKLab
 * units, where about 0.02 is the smallest difference a careful eye finds.
 *
 * The second takes the old JSON film as it is, losing nothing. It is how the
 * codec was proved: same film, same picture, a fraction of the bytes.
 *
 * Either way the film is decoded again before it is written, through the
 * same Reader the page uses, and every cell of every frame is compared with
 * what went in. One wrong cell, or more than BUDGET bytes, and nothing is
 * written.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  Encoder,
  framed,
  oklab,
  painter,
  Picture,
  Reader,
  stepLab,
  stepRgb,
  writeHead,
  type Head,
  type Shot,
} from "../../src/scripts/demos/mojify/film-codec";
import { GLYPHS } from "../../src/scripts/demos/mojify/recipe";

/* What crosses the wire is what is written here: vercel does not compress a
   type it does not know, and this would not compress if it did. */
const BUDGET = 400_000;

interface Source {
  cols: number;
  rows: number;
  fps: number;
  /** One per frame, cells as recipe.ts has them. */
  frames: Uint8Array[];
}

function die(why: string): never {
  console.error(why);
  process.exit(1);
}

/* ---- ansi parsing ---- */

/* mojify's default recipe is truecolor (38;2;r;g;b), so that is the only
   color there is here. Any other escape is not a pixel and is passed over. */
function parseAnsi(text: string): number[][] {
  const rows: number[][] = [];
  let row: number[] = [];
  let ink = [0, 0, 0];
  for (let i = 0; i < text.length;) {
    if (text[i] === "\x1b") {
      const m = /^\x1b\[([0-9;?]*)([A-Za-z])/.exec(text.slice(i, i + 32));
      if (m?.[2] === "m") {
        const p = m[1].split(";").map(Number);
        if (p[0] === 38 && p[1] === 2) ink = p.slice(2, 5);
        else if (p[0] === 0 || p[0] === 39) ink = [0, 0, 0];
        else die(`a color this converter cannot read: ${m[1]}`);
      }
      i += m ? m[0].length : 1;
      continue;
    }
    const ch = text[i++];
    if (ch === "\r") continue;
    if (ch === "\n") {
      rows.push(row);
      row = [];
      continue;
    }
    const g = GLYPHS.indexOf(ch);
    if (g < 0) die(`"${ch}" is not in mojify's default recipe`);
    row.push(...(g ? [ink[0], ink[1], ink[2], g] : [0, 0, 0, 0]));
  }
  if (row.length) rows.push(row);
  return rows;
}

function fromAnsi(dir: string, fps: number): Source {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".ansi") || f.endsWith(".txt"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!files.length) die(`no .ansi/.txt frames in ${dir}`);
  const grids = files.map((f) => parseAnsi(readFileSync(join(dir, f), "utf8")));
  const cols = Math.max(...grids.flatMap((g) => g.map((r) => r.length / 4)));
  const rows = Math.max(...grids.map((g) => g.length));
  if (!(cols > 0) || !(rows > 0)) die("parsed an empty grid");
  const frames = grids.map((grid) => {
    const cells = new Uint8Array(cols * rows * 4);
    grid.forEach((r, y) => cells.set(r, y * cols * 4));
    return cells;
  });
  return { cols, rows, fps, frames };
}

/* ---- the old film ---- */

function fromJson(file: string): Source {
  const old = JSON.parse(readFileSync(file, "utf8")) as {
    v: number;
    w: number;
    h: number;
    fps: number;
    palette: string[];
    frames: [number, string][][];
  };
  if (old.v !== 1) die("not a v1 film");
  const frames = old.frames.map((runs) => {
    const cells = new Uint8Array(old.w * old.h * 4);
    let at = 0;
    for (const [c, text] of runs)
      for (const ch of text) {
        if (ch === "\n") continue;
        const g = GLYPHS.indexOf(ch);
        const rgb = parseInt(old.palette[c] ?? "0", 16);
        if (g) cells.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, g], at);
        at += 4;
      }
    if (at !== cells.length) die("a v1 frame that is not a full grid");
    return cells;
  });
  return { cols: old.w, rows: old.h, fps: old.fps, frames };
}

/* ---- encoding ---- */

type Three = [number, number, number];

const apart = (a: Three, b: Three): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * One cell's colors through the whole film: from each frame that needs a new
 * one, the color that can stand the longest. A run of frames is stretched as
 * long as one color can be found within `stay` of the source in every frame
 * of it. Chasing the source instead, frame by frame, costs a tenth more
 * bytes and leaves the picture crawling with changes nobody asked for.
 */
function hold(
  source: Three[],
  stay: number,
  step: (lab: Three) => Three,
  look: (tone: Three) => Three,
): Three[] {
  const tones: Three[] = [];
  let from = 0;
  while (from < source.length) {
    let best = step(source[from]);
    let to = from + 1;
    const lo: Three = [...source[from]];
    const hi: Three = [...source[from]];
    const sum: Three = [...source[from]];
    for (; to < source.length; to++) {
      source[to].forEach((v, p) => {
        lo[p] = Math.min(lo[p], v);
        hi[p] = Math.max(hi[p], v);
        sum[p] += v;
      });
      if (apart(look(best), source[to]) < stay) continue;
      const run = source.slice(from, to + 1);
      const middle = lo.map((v, p) => (v + hi[p]) / 2) as Three;
      const mean = sum.map((v) => v / run.length) as Three;
      const other = [middle, mean].map(step).find((tone) => {
        const lab = look(tone);
        return run.every((v) => apart(lab, v) < stay);
      });
      if (!other) break;
      best = other;
    }
    while (tones.length < to) tones.push(best);
    from = to;
  }
  return tones;
}

/** Returns the film, and the frames a decoder has to get back from it. */
function encode(
  src: Source,
  color: Pick<Head, "space" | "light" | "chroma">,
  stay: number,
): { film: Uint8Array; want: Uint8Array[]; worst: number; mean: number } {
  const { cols, rows, fps } = src;
  const n = cols * rows;
  const head: Head = { cols, rows, fps, frames: src.frames.length, ...color };
  const paint = painter(head);
  const seen = new Map<number, Three>();
  const look = (c: number): Three => {
    let lab = seen.get(c);
    if (!lab) seen.set(c, (lab = oklab(c & 255, (c >> 8) & 255, c >> 16)));
    return lab;
  };

  const three = (): Shot["tone"] => [
    new Int16Array(n),
    new Int16Array(n),
    new Int16Array(n),
  ];
  const shots = src.frames.map((): Shot => ({
    glyph: new Uint8Array(n),
    tone: three(),
    stay: new Uint8Array(n),
  }));
  const want = src.frames.map(() => new Uint8Array(n * 4));
  let worst = 0;
  let sum = 0;
  let inked = 0;

  for (let i = 0; i < n; i++) {
    /* The frames this cell is lit in. Its color is remembered in between. */
    const lit = shots.map((_, f) => f).filter((f) => src.frames[f][i * 4 + 3]);
    const rgb = lit.map((f) => src.frames[f].subarray(i * 4, i * 4 + 3));
    const source = rgb.map(([r, g, b]) => look(r | (g << 8) | (b << 16)));
    const tones =
      head.space === 0
        ? rgb.map(([r, g, b]) => stepRgb(head, r, g, b))
        : hold(
            source,
            stay,
            (lab) => stepLab(head, lab),
            (tone) => look(paint(...tone)),
          );
    lit.forEach((f, k) => {
      const tone = tones[k];
      const c = paint(...tone);
      const off = apart(look(c), source[k]);
      worst = Math.max(worst, off);
      sum += off;
      inked++;
      const g = src.frames[f][i * 4 + 3];
      const shot = shots[f];
      shot.glyph[i] = g;
      shot.stay[i] = k && tone.every((v, p) => v === tones[k - 1][p]) ? 1 : 0;
      tone.forEach((v, p) => (shot.tone[p][i] = v));
      want[f].set([c & 255, (c >> 8) & 255, c >> 16, g], i * 4);
    });
  }

  const coder = new Encoder();
  const picture = new Picture(head);
  const parts = [writeHead(head)];
  for (const shot of shots) {
    picture.frame(coder, undefined, shot);
    parts.push(framed(coder.finish()));
  }
  return {
    film: new Uint8Array(Buffer.concat(parts)),
    want,
    worst,
    mean: sum / inked,
  };
}

/** Read it back the way the page does, in odd-sized pieces, and compare. */
function check(film: Uint8Array, want: Uint8Array[]): number {
  const reader = new Reader();
  const got = new Uint8Array(want[0].length);
  let i = 0;
  for (let at = 0; at < film.length; at += 1021) {
    reader.push(film.subarray(at, at + 1021));
    while (reader.next(got)) {
      const bad = got.findIndex((v, k) => v !== want[i][k]);
      if (bad >= 0)
        die(`frame ${i}, cell ${bad >> 2} came back different. not written.`);
      i++;
    }
  }
  if (i !== want.length)
    die(`${want.length} frames went in and ${i} came out. not written.`);
  return i;
}

/* ---- main ---- */

const args = process.argv.slice(2);
const old = args[0]?.endsWith(".json");
const out = old ? args[1] : args[2];
if (!out)
  die(
    "usage: bun convert.ts <framesDir> <fps> <out.film> [light] [chroma] [stay]\n" +
      "       bun convert.ts <v1.frames.json> <out.film>",
  );

let src: Source;
let result: ReturnType<typeof encode>;
if (old) {
  src = fromJson(args[0]);
  /* v1 stepped every channel by 16. If that is not so, this shows it. */
  result = encode(src, { space: 0, light: 16, chroma: 0 }, 0);
  src.frames.forEach((f, i) => {
    if (f.some((v, k) => v !== result.want[i][k]))
      die(`frame ${i} is not in steps of 16, so this would not be lossless`);
  });
} else {
  const fps = Number(args[1]);
  if (!Number.isInteger(fps) || fps < 1 || fps > 120)
    die(`fps must be a whole number from 1 to 120, got "${args[1]}"`);
  const [light, chroma, stay] = [0.006, 0.008, 0.012].map((v, i) =>
    Number(args[3 + i] ?? v),
  );
  if (![light, chroma, stay].every((v) => v >= 0.0001 && v < 1))
    die("light, chroma and stay are OKLab distances: small, and over 0.0001");
  src = fromAnsi(args[0], fps);
  result = encode(
    src,
    {
      space: 1,
      light: Math.round(light * 10_000),
      chroma: Math.round(chroma * 10_000),
    },
    stay,
  );
}

const { film, want, worst, mean } = result;
const frames = check(film, want);
if (film.length > BUDGET)
  die(
    `${film.length} bytes, over ${BUDGET}. not written.\n` +
      `coarser steps, a longer stay, fewer columns, fewer fps or fewer seconds.`,
  );
writeFileSync(out, film);
console.log(
  `${frames} frames, ${src.cols}x${src.rows} @ ${src.fps}fps → ${film.length} bytes → ${out}\n` +
    `color off by ${mean.toFixed(4)} on average, ${worst.toFixed(4)} at worst (OKLab)\n` +
    `decoded again: all ${frames * src.cols * src.rows} cells identical`,
);
