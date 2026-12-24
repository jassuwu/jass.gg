/**
 * THE FILM, AS BYTES. Colored text is mostly things you could have guessed:
 * nine cells in ten are blank, the eye hardly moves, and a glyph says how
 * bright its own color is. So a frame is coded as the surprise that is left.
 * Every decision ("is this the glyph that was here last frame?", "did the
 * color stay?") is one yes/no bit, six little tables each guess it from a
 * different part of the picture around the cell, a mixer that learns as it
 * goes weighs the six guesses, and a range coder charges only for how wrong
 * the result was. A bit everyone saw coming costs a hundredth of a bit.
 *
 * Writer and reader are the same walk (`Picture.frame`) over the same model:
 * the encoder is handed the answers and returns them, the decoder ignores
 * what it is handed and reads them. They cannot disagree about a context,
 * because there is only one place a context is written down. The encoder is
 * only ever imported by .scratch/mojify-asset/convert.ts, so it never ships.
 *
 * THE FORMAT (v2), little-endian:
 *
 *   "MJFY"  u8 version=2  u8 fps  u16 cols  u16 rows  u16 frames
 *   u8 space  u8 0  u16 light  u16 chroma        18 bytes of head
 *   then per frame: its length in bytes (LEB128), then that many bytes.
 *
 * `space` says what the three coded numbers of a color are. 0: r, g and b
 * divided by `light`, through the reversible YCoCg, which is how the v1 film
 * passes through here without losing a value. 1: OKLab, L in steps of
 * `light`/10000 and a, b in steps of `chroma`/10000, so a step is about as
 * visible in the blacks as in the pinks, which steps of RGB never are.
 *
 * Every frame ends its own range coder, so a frame decodes the moment its
 * last byte is in. The model carries on from frame to frame and there is no
 * seeking: a replay starts again from the first byte.
 *
 * THE ARITHMETIC IS PART OF THE FORMAT. The two sides must compute the same
 * probability to the last bit on every engine, so the model touches nothing
 * but + - * / and Math.floor, which IEEE pins down. Math.exp and Math.log
 * are not pinned down, and are not used in it.
 */
import { GLYPHS, type FilmHead } from "./recipe";

const MAGIC = 0x59464a4d; /* "MJFY" */
export const HEAD_BYTES = 18;

/** The head as written: what the player needs, and how colors are stepped. */
export interface Head extends FilmHead {
  space: 0 | 1;
  light: number;
  chroma: number;
}

/* A file that asks for more than this is not a film of ours. */
const MAX_SIDE = 1024;
const MAX_CELLS = 1 << 17;
const MAX_FRAMES = 20_000;
const MAX_FRAME_BYTES = 1 << 20;

export function readHead(b: Uint8Array): Head {
  const v = new DataView(b.buffer, b.byteOffset, HEAD_BYTES);
  if (v.getUint32(0, true) !== MAGIC) throw new Error("not a film");
  if (v.getUint8(4) !== 2) throw new Error("a film of another version");
  const head = {
    fps: v.getUint8(5),
    cols: v.getUint16(6, true),
    rows: v.getUint16(8, true),
    frames: v.getUint16(10, true),
    space: v.getUint8(12) as 0 | 1,
    light: v.getUint16(14, true),
    chroma: v.getUint16(16, true),
  };
  const sane = (n: number, max: number): boolean => n > 0 && n <= max;
  if (
    !sane(head.fps, 120) ||
    !sane(head.cols, MAX_SIDE) ||
    !sane(head.rows, MAX_SIDE) ||
    !sane(head.cols * head.rows, MAX_CELLS) ||
    !sane(head.frames, MAX_FRAMES) ||
    head.space > 1 ||
    !head.light ||
    (head.space === 1 && !head.chroma)
  )
    throw new Error("a film with an impossible head");
  return head;
}

export function writeHead(h: Head): Uint8Array {
  const b = new Uint8Array(HEAD_BYTES);
  const v = new DataView(b.buffer);
  v.setUint32(0, MAGIC, true);
  v.setUint8(4, 2);
  v.setUint8(5, h.fps);
  v.setUint16(6, h.cols, true);
  v.setUint16(8, h.rows, true);
  v.setUint16(10, h.frames, true);
  v.setUint8(12, h.space);
  v.setUint16(14, h.light, true);
  v.setUint16(16, h.chroma, true);
  return b;
}

/* ---- color ---- */

type Three = [number, number, number];

/** sRGB bytes to OKLab. The converter's half of the round trip. */
export function oklab(r: number, g: number, b: number): Three {
  const lin = (v: number): number =>
    (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Color to the three whole numbers that get coded. Converter only. */
export function stepRgb(h: Head, r: number, g: number, b: number): Three {
  const [R, G, B] = [r, g, b].map((v) => Math.round(v / h.light));
  const co = R - B;
  const t = B + (co >> 1);
  const cg = G - t;
  return [t + (cg >> 1), co, cg];
}
export function stepLab(h: Head, [L, A, B]: Three): Three {
  return [
    Math.round((L * 10_000) / h.light),
    Math.round((A * 10_000) / h.chroma),
    Math.round((B * 10_000) / h.chroma),
  ];
}

/** And back: three whole numbers to 0xBBGGRR. */
export function painter(h: Head): (x: number, y: number, z: number) => number {
  if (h.space === 0) {
    const v = (n: number): number => Math.max(0, Math.min(255, n * h.light));
    return (x, y, z) => {
      const t = x - (z >> 1);
      const b = t - (y >> 1);
      return v(b + y) | (v(z + t) << 8) | (v(b) << 16);
    };
  }
  const STEPS = 1 << 14;
  const gamma = new Uint8Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) {
    const v = i / STEPS;
    const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
    gamma[i] = Math.round(s * 255);
  }
  const byte = (v: number): number =>
    gamma[v <= 0 ? 0 : v >= 1 ? STEPS : (v * STEPS + 0.5) | 0];
  const light = h.light / 10_000;
  const chroma = h.chroma / 10_000;
  return (x, y, z) => {
    const L = x * light;
    const A = y * chroma;
    const B = z * chroma;
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return (
      byte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) |
      (byte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) << 8) |
      (byte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) << 16)
    );
  };
}

/* ---- the model ---- */

/** How many guesses are weighed for every bit. */
const N = 6;
/* Each guesser owns 64k chances, found by hashing its context. A chance is
   one word: 22 bits of probability over a 10-bit count of sightings. */
const SLOTS = 16;
const EVEN = 0x80000000;
const SURE = (1 << 22) - 1;
/* It settles as 1/n for this many sightings, then keeps adapting. */
const SETTLE = 60;
const LEARN = 0.005;
/* Sets of mixer weights: one per kind of question (see the walk). */
const SETS = 800;

/* Log-odds run -12..12, and both directions are tables. */
const ODDS = 12;
const FINE = 4096;
function squashTable(): Float64Array {
  /* e^x by its series on x/1024, squared back up ten times: only + and *,
     so it comes out the same everywhere (see THE ARITHMETIC). */
  const exp = (x: number): number => {
    const y = x / 1024;
    let sum = 1;
    let term = 1;
    for (let k = 1; k < 9; k++) sum += term *= y / k;
    for (let k = 0; k < 10; k++) sum *= sum;
    return sum;
  };
  const t = new Float64Array(FINE + 1);
  for (let i = 0; i <= FINE; i++)
    t[i] = 1 / (1 + exp(-((i / FINE) * 2 - 1) * ODDS));
  return t;
}
const SQUASH = /* @__PURE__ */ squashTable();
function squash(x: number): number {
  const v = (x + ODDS) * (FINE / (2 * ODDS));
  if (v <= 0) return SQUASH[0];
  if (v >= FINE) return SQUASH[FINE];
  const i = v | 0;
  return SQUASH[i] + (SQUASH[i + 1] - SQUASH[i]) * (v - i);
}
function stretchTable(): Float64Array {
  const t = new Float64Array(FINE + 1);
  let j = 0;
  for (let i = 0; i <= FINE; i++) {
    const p = Math.min(Math.max(i / FINE, 1 / 8192), 1 - 1 / 8192);
    while (SQUASH[j + 1] < p) j++;
    const part = (p - SQUASH[j]) / (SQUASH[j + 1] - SQUASH[j]);
    t[i] = (((j + part) / FINE) * 2 - 1) * ODDS;
  }
  return t;
}
const STRETCH = /* @__PURE__ */ stretchTable();
const RATE = /* @__PURE__ */ Float64Array.from(
  { length: SETTLE + 1 },
  (_, n) => 1 / (n + 1.6),
);

/* Where the numbers of the range coder live. Past 2^31 a plain field would
   put every new value on the heap; a typed array does not. */
const LO = 0;
const HI = 1;
const X = 2;

/** A chance, moved toward what happened. */
const nudge = (c: number, to: number): number => {
  const n = c & 1023;
  const by = ((to - (c >>> 10)) * RATE[n]) | 0;
  return c + (by << 10) + (n < SETTLE ? 1 : 0);
};

/**
 * A question is asked in three steps: `look` points each guesser at its
 * context, `set` picks the weights, and `bit` settles one yes/no of the
 * answer, `node` saying which. A guess made is learned from at once.
 */
abstract class Model {
  private chance = new Uint32Array(N << SLOTS).fill(EVEN);
  private weight = new Float64Array(SETS * N).fill(0.3);
  private context = new Int32Array(N);
  private flat = new Float32Array(64).fill(0.99);
  protected ends = new Uint32Array([0, 0xffffffff, 0]);

  set = 0;

  look(i: number, h: number): void {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    this.context[i] = h ^ (h >>> 15);
  }

  /** The encoder is told the answer; the decoder finds it out. Written out
   * six times over because this is where all of the time goes, and a loop
   * costs a third more. */
  bit(node: number, answer: number): number {
    const { chance, weight, context } = this;
    const salt = Math.imul(node, 0x9e3779b1);
    const a0 = (context[0] + salt) >>> 16;
    const a1 = ((context[1] + salt) >>> 16) + 0x10000;
    const a2 = ((context[2] + salt) >>> 16) + 0x20000;
    const a3 = ((context[3] + salt) >>> 16) + 0x30000;
    const a4 = ((context[4] + salt) >>> 16) + 0x40000;
    const a5 = ((context[5] + salt) >>> 16) + 0x50000;
    const c0 = chance[a0];
    const c1 = chance[a1];
    const c2 = chance[a2];
    const c3 = chance[a3];
    const c4 = chance[a4];
    const c5 = chance[a5];
    const o0 = STRETCH[c0 >>> 20];
    const o1 = STRETCH[c1 >>> 20];
    const o2 = STRETCH[c2 >>> 20];
    const o3 = STRETCH[c3 >>> 20];
    const o4 = STRETCH[c4 >>> 20];
    const o5 = STRETCH[c5 >>> 20];
    const s = (this.set + node) * N;
    const w0 = weight[s];
    const w1 = weight[s + 1];
    const w2 = weight[s + 2];
    const w3 = weight[s + 3];
    const w4 = weight[s + 4];
    const w5 = weight[s + 5];
    const p = squash(o0 * w0 + o1 * w1 + o2 * w2 + o3 * w3 + o4 * w4 + o5 * w5);

    const bit = this.settle(p, answer);

    const wrong = (bit - p) * LEARN;
    weight[s] = w0 + wrong * o0;
    weight[s + 1] = w1 + wrong * o1;
    weight[s + 2] = w2 + wrong * o2;
    weight[s + 3] = w3 + wrong * o3;
    weight[s + 4] = w4 + wrong * o4;
    weight[s + 5] = w5 + wrong * o5;
    const to = bit ? SURE : 0;
    chance[a0] = nudge(c0, to);
    chance[a1] = nudge(c1, to);
    chance[a2] = nudge(c2, to);
    chance[a3] = nudge(c3, to);
    chance[a4] = nudge(c4, to);
    chance[a5] = nudge(c5, to);
    return bit;
  }

  /** For a question whose answer is nearly always yes: one chance and no
   * weighing. Two thirds of a million of these go by in the film. */
  surely(which: number, answer: number): number {
    const p = this.flat[which];
    const bit = this.settle(p, answer);
    this.flat[which] = p + (bit - p) * 0.004;
    return bit;
  }

  /** Move the ends in around the answer, given the chance of a 1. */
  protected abstract settle(p: number, answer: number): number;
}

/* A binary range coder with 32-bit ends. Both ends stay below 2^32 and the
   chance is cut to 16 bits, so the split is exact in a double. */
const split = (lo: number, hi: number, p: number): number => {
  const q = (p * 65536) | 0;
  const cut = q < 1 ? 1 : q > 65535 ? 65535 : q;
  return lo + Math.floor(((hi - lo) * cut) / 65536);
};

export class Encoder extends Model {
  private out: number[] = [];

  protected settle(p: number, answer: number): number {
    const { ends, out } = this;
    const mid = split(ends[LO], ends[HI], p);
    if (answer) ends[HI] = mid;
    else ends[LO] = mid + 1;
    while (((ends[LO] ^ ends[HI]) & 0xff000000) === 0) {
      out.push(ends[HI] >>> 24);
      ends[LO] = ends[LO] << 8;
      ends[HI] = (ends[HI] << 8) | 255;
    }
    return answer;
  }

  /** Close the frame. The top byte of the high end with zeros after it always
   * lies between the ends, and zeros are what the reader finds past the end. */
  finish(): Uint8Array {
    this.out.push(this.ends[HI] >>> 24);
    const bytes = Uint8Array.from(this.out);
    this.out = [];
    this.ends[LO] = 0;
    this.ends[HI] = 0xffffffff;
    return bytes;
  }
}

export class Decoder extends Model {
  private bytes: Uint8Array = new Uint8Array();
  private next = 0;

  start(bytes: Uint8Array): void {
    this.bytes = bytes;
    this.next = 0;
    this.ends[LO] = 0;
    this.ends[HI] = 0xffffffff;
    for (let i = 0; i < 4; i++) this.shift();
  }

  private shift(): void {
    const { ends, bytes, next } = this;
    ends[X] = (ends[X] << 8) | (next < bytes.length ? bytes[next] : 0);
    this.next = next + 1;
  }

  protected settle(p: number): number {
    const { ends } = this;
    const mid = split(ends[LO], ends[HI], p);
    const bit = ends[X] <= mid ? 1 : 0;
    if (bit) ends[HI] = mid;
    else ends[LO] = mid + 1;
    while (((ends[LO] ^ ends[HI]) & 0xff000000) === 0) {
      ends[LO] = ends[LO] << 8;
      ends[HI] = (ends[HI] << 8) | 255;
      this.shift();
    }
    return bit;
  }
}

/* ---- the walk ---- */

/** One frame as the encoder is told it: a glyph per cell, three numbers per
 * color, and which colors are close enough to stay as they were. */
export interface Shot {
  glyph: Uint8Array;
  tone: [Int16Array, Int16Array, Int16Array];
  stay: Uint8Array;
}

/* Blank space goes by in tiles this size, one bit each. */
const TILE = 8;
/* "There is no neighbour", outside anything a color can be. */
const NONE = -999;
/* No color is further than 2^this from its guess; a broken file might say
   otherwise. */
const FAR = 11;
/* Where each kind of question keeps its mixer weights. */
const ASK_TILE = 0;
const ASK_SAME = 4;
const ASK_GLYPH = 24;
const ASK_STAY = 40;
const ASK_COLOR = 100;

const near = (d: number, r: number): number => (d < -r ? -r : d > r ? r : d);

/**
 * The picture so far, and the one walk both sides take through the next
 * frame. Planes have a one-cell margin, so a neighbour is always there to
 * ask. Colors are remembered under blanks: a cell that flickers off comes
 * back the color it was.
 */
export class Picture {
  private stride: number;
  private tilesAcross: number;
  private now: Uint8Array;
  private was: Uint8Array;
  /* The glyph before the present one, how long the present one has stood,
     and how restless the cell has been. */
  private last: Uint8Array;
  private age: Uint8Array;
  private stir: Uint8Array;
  /* How long the color has stood (0: never had one), and whether it stayed
     this frame and last. */
  private held: Uint8Array;
  private stays: Uint8Array;
  private stayed: Uint8Array;
  private tone: [Int16Array, Int16Array, Int16Array];
  /* The color before the present one, and how far this frame moved it. */
  private prior: [Int16Array, Int16Array, Int16Array];
  private moved: [Int16Array, Int16Array, Int16Array];
  private ink: Uint32Array;
  private tiles: Uint8Array;
  private first = 1;
  private paint: (x: number, y: number, z: number) => number;

  constructor(private head: Head) {
    this.stride = head.cols + 2;
    this.tilesAcross = Math.ceil(head.cols / TILE) + 2;
    const n = this.stride * (head.rows + 2);
    const plane = (): Uint8Array => new Uint8Array(n);
    this.now = plane();
    this.was = plane();
    this.last = plane();
    this.age = plane();
    this.stir = plane();
    this.held = plane();
    this.stays = plane();
    this.stayed = plane();
    const three = (): [Int16Array, Int16Array, Int16Array] => [
      new Int16Array(n),
      new Int16Array(n),
      new Int16Array(n),
    ];
    this.tone = three();
    this.prior = three();
    this.moved = three();
    this.ink = new Uint32Array(n);
    this.tiles = new Uint8Array(
      this.tilesAcross * (Math.ceil(head.rows / TILE) + 2),
    );
    this.paint = painter(head);
  }

  /** Walk one frame. `out`, if given, gets the cells as recipe.ts has them. */
  frame(m: Model, out?: Uint8Array, shot?: Shot): void {
    const { cols, rows } = this.head;
    const { stride: S, tilesAcross, tiles, last, age, first } = this;
    [this.now, this.was] = [this.was, this.now];
    [this.stays, this.stayed] = [this.stayed, this.stays];
    const { now, was } = this;
    now.fill(0);
    this.stays.fill(0);
    out?.fill(0);

    for (let top = 0; top < rows; top += TILE) {
      for (let left = 0; left < cols; left += TILE) {
        const right = Math.min(cols, left + TILE);
        const bottom = Math.min(rows, top + TILE);
        let any = 0;
        if (shot)
          for (let y = top; y < bottom; y++)
            for (let x = left; x < right; x++)
              if (shot.glyph[y * cols + x]) any = 1;

        /* Anything in this tile? Each tile remembers its last three answers. */
        const t = (top / TILE + 1) * tilesAcross + left / TILE + 1;
        const T = tiles[t];
        const w = tiles[t - 1];
        const n = tiles[t - tilesAcross];
        const ahead = (tiles[t + 1] & 1) + (tiles[t + tilesAcross] & 1);
        m.set = ASK_TILE;
        m.look(0, 1000 + T);
        m.look(1, 2000 + (w & 1) * 8 + (n & 1) * 4 + T * 32);
        m.look(2, 3000 + ahead * 4 + (w & 1) + T * 64);
        m.look(3, 4000 + t * 4 + (T & 1));
        m.look(4, 5000 + (T & 1) + ahead * 2 + (w & 3) * 8 + (n & 3) * 32);
        m.look(5, 6000 + T * 4 + first);
        any = m.bit(0, any);
        tiles[t] = ((T << 1) | any) & 7;

        for (let y = top; y < bottom; y++) {
          let i = (y + 1) * S + left + 1;
          for (let x = left; x < right; x++, i++) {
            if (any) this.cell(m, i, y * cols + x, out, shot);
            else if (was[i]) {
              last[i] = was[i];
              age[i] = 0;
            } else if (age[i] < 255) age[i]++;
          }
        }
      }
    }
    this.first = 0;
  }

  private cell(
    m: Model,
    i: number,
    at: number,
    out: Uint8Array | undefined,
    shot: Shot | undefined,
  ): void {
    const { stride: S, now, was, last, age, stir, first } = this;
    const P = was[i];
    const W = now[i - 1];
    const No = now[i - S];
    const NW = now[i - S - 1];
    const NE = now[i - S + 1];
    const E = was[i + 1];
    const So = was[i + S];
    const L = last[i];
    const a = age[i];
    const old = a < 4 ? a : a < 8 ? 4 : a < 16 ? 5 : a < 40 ? 6 : 7;
    const restless = stir[i] >> 5;
    const dW = W === was[i - 1] ? 0 : 1;
    const dN = No === was[i - S] ? 0 : 1;
    const moved =
      dW |
      (dN << 1) |
      (NE === was[i - S + 1] ? 0 : 4) |
      (NW === was[i - S - 1] ? 0 : 8);
    const inked = (W ? 1 : 0) + (No ? 1 : 0) + (E ? 1 : 0) + (So ? 1 : 0);
    const on = P ? 1 : 0;
    const told = shot ? shot.glyph[at] : 0;

    /* Blank, among blanks, where nothing is going on: most of a tile. */
    if (!P && !inked && !moved && !first)
      if (m.surely((restless ? 8 : 0) + old, told ? 0 : 1)) {
        if (a < 255) age[i] = a + 1;
        stir[i] = Math.max(0, stir[i] - 2);
        return;
      }

    /* The glyph that was here last frame? */
    m.set = ASK_SAME + on + 2 * first + 4 * (dW + dN);
    m.look(0, 0x10000 + P * 16 + moved + restless * 256);
    m.look(1, 0x20000 + P * 4096 + L * 256 + old * 16 + restless);
    m.look(2, 0x40000 + ((P * 16 + W) * 16 + No) * 16 + first);
    m.look(3, 0x60000 + ((P * 16 + E) * 16 + So) * 8 + dW + dN * 2);
    m.look(4, 0x80000 + i * 2 + on);
    m.look(5, 0xc0000 + (inked * 16 + moved) * 128 + old * 8 + on + first * 2);
    const same = m.bit(0, told === P ? 1 : 0);
    let g = P;
    if (same) {
      if (a < 255) age[i] = a + 1;
      stir[i] = Math.max(0, stir[i] - 2);
    } else {
      /* Then which: four bits, high one first. */
      m.set = ASK_GLYPH;
      m.look(0, 0x100000 + P * 16 + L);
      m.look(1, 0x200000 + W * 16 + No);
      m.look(2, 0x300000 + P * 256 + W * 16 + No);
      m.look(3, 0x400000 + E * 256 + W * 16 + P);
      m.look(4, 0x500000 + So * 256 + No * 16 + P);
      m.look(5, 0x600000 + NW * 256 + NE * 16 + P);
      let node = 1;
      for (let b = 3; b >= 0; b--)
        node = node * 2 + m.bit(node, (told >> b) & 1);
      g = node & 15;
      if (g >= GLYPHS.length) throw new Error("a glyph nobody has");
      last[i] = P;
      age[i] = 0;
      stir[i] = Math.min(255, stir[i] + 48);
    }
    now[i] = g;
    if (!g) return;
    this.color(m, i, at, g, P, same, W, No, NW, NE, shot);
    if (!out) return;
    const c = this.ink[i];
    out[at * 4] = c & 255;
    out[at * 4 + 1] = (c >> 8) & 255;
    out[at * 4 + 2] = c >> 16;
    out[at * 4 + 3] = g;
  }

  private color(
    m: Model,
    i: number,
    at: number,
    g: number,
    P: number,
    same: number,
    W: number,
    No: number,
    NW: number,
    NE: number,
    shot: Shot | undefined,
  ): void {
    const { stride: S, held, stays, tone, prior, moved } = this;
    const on = P ? 1 : 0;
    const h = held[i];
    if (h) {
      /* The color it had? */
      const kW = W ? 1 + stays[i - 1] : 0;
      const kN = No ? 1 + stays[i - S] : 0;
      const k = kW * 9 + kN * 3 + (NE ? 1 + stays[i - S + 1] : 0);
      const long = Math.min(15, h);
      m.set = ASK_STAY + k;
      m.look(0, 0x700000 + k * 4 + same * 2 + on);
      m.look(1, 0x710000 + long * 4 + same * 2 + on);
      m.look(2, 0x720000 + g * 64 + P * 1024 + kW * 3 + kN);
      m.look(3, 0x740000 + i);
      m.look(4, 0x760000 + tone[0][i] * 256 + k);
      m.look(5, 0x780000 + long * 256 + k * 4 + same * 2 + on);
      if (m.bit(0, shot ? shot.stay[at] : 0)) {
        stays[i] = 1;
        moved[0][i] = moved[1][i] = moved[2][i] = 0;
        if (h < 255) held[i] = h + 1;
        return;
      }
    }
    held[i] = 1;

    /* Then how far from the best guess at hand: the old color if the cell
       was lit a moment ago, its neighbours' if it was not. */
    const trust = h && P ? 1 : 0;
    let r0 = 0;
    let r1 = 0;
    for (let p = 0; p < 3; p++) {
      const tones = tone[p];
      const before = tones[i];
      const w = W ? tones[i - 1] : NONE;
      const n = No ? tones[i - S] : NONE;
      const guess = trust
        ? before
        : W && No
          ? (w + n) >> 1
          : W
            ? w
            : No
              ? n
              : NW
                ? tones[i - S - 1]
                : NE
                  ? tones[i - S + 1]
                  : before;
      const dw = W ? near(w - guess, 6) + 7 : 0;
      const dn = No ? near(n - guess, 6) + 7 : 0;
      const db = h ? near(before - guess, 6) + 7 : 0;
      const dp = h ? near(prior[p][i] - guess, 6) + 7 : 0;
      /* What this frame did to the neighbours it likely did here too. */
      const mw = W ? near(moved[p][i - 1], 3) + 4 : 0;
      const mn = No ? near(moved[p][i - S], 3) + 4 : 0;
      const d = dw * 16 + dn;
      const rest = p ? (r0 + 8) * 16 + (p > 1 ? r1 + 8 : 0) : db * 16 + dp;
      const value = guess + 64;
      const base = 0x1000000 * (p + 1) + trust * 0x800000;
      m.set = ASK_COLOR + p * 200 + trust * 100;
      m.look(0, base + 0x100000 + (g * 8 + mw) * 8 + mn);
      m.look(1, base + 0x200000 + d);
      m.look(2, base + 0x300000 + rest);
      m.look(3, base + 0x400000 + value * 16 + g);
      m.look(4, base + 0x500000 + (p ? tone[0][i] * 512 + value : dw * 16 + g));
      m.look(5, base + 0x600000 + (p ? r0 + 8 : dp) * 256 + d);

      /* None, which side, how many bits long, then the bits. */
      const told = shot ? shot.tone[p][at] - guess : 0;
      let r = 0;
      if (!m.bit(0, told === 0 ? 1 : 0)) {
        const minus = m.bit(1, told < 0 ? 1 : 0);
        const size = Math.abs(told);
        let long = 0;
        while (!m.bit(2 + long * 2 + minus, size < 2 << long ? 1 : 0))
          if (++long > FAR) throw new Error("a color off the map");
        r = 1;
        for (let b = long - 1; b >= 0; b--) {
          const which =
            b === long - 1 ? 1 : b === long - 2 ? 2 + (r & 1) : 4 + near(b, 3);
          const node = 26 + Math.min(long, 4) * 8 + which;
          r = r * 2 + m.bit(node, (size >> b) & 1);
        }
        if (minus) r = -r;
      }
      if (r || guess !== before) prior[p][i] = before;
      moved[p][i] = h ? guess + r - before : 0;
      tones[i] = guess + r;
      if (p) r1 = near(r, 7);
      else r0 = near(r, 7);
    }
    this.ink[i] = this.paint(tone[0][i], tone[1][i], tone[2][i]);
  }
}

/* ---- the reader ---- */

/**
 * Bytes in, in any pieces; frames out, in order. Knows nothing of time or
 * threads. Throws on anything that is not a film.
 */
export class Reader {
  head: Head | undefined;
  /** The frame `next` will decode. */
  at = 0;
  private rest: Uint8Array = new Uint8Array();
  private model: Decoder | undefined;
  private picture: Picture | undefined;

  push(bytes: Uint8Array): void {
    const all = new Uint8Array(this.rest.length + bytes.length);
    all.set(this.rest);
    all.set(bytes, this.rest.length);
    this.rest = all;
    if (this.head || all.length < HEAD_BYTES) return;
    this.head = readHead(all);
    this.model = new Decoder();
    this.picture = new Picture(this.head);
    this.rest = all.subarray(HEAD_BYTES);
  }

  get over(): boolean {
    return !!this.head && this.at >= this.head.frames;
  }

  /** Decode the next frame into `out`, or only through it if there is none.
   * False if its bytes are not all here yet. */
  next(out?: Uint8Array): boolean {
    const { rest, model, picture } = this;
    if (!model || !picture || this.over) return false;
    let length = 0;
    let from = 0;
    for (let shift = 0; ; shift += 7) {
      if (from >= rest.length) return false;
      const b = rest[from++];
      length |= (b & 127) << shift;
      if (b < 128) break;
      if (shift >= 21) throw new Error("a frame of no sane length");
    }
    if (!length || length > MAX_FRAME_BYTES)
      throw new Error("a frame of no sane length");
    if (rest.length < from + length) return false;
    model.start(rest.subarray(from, from + length));
    picture.frame(model, out);
    this.rest = rest.subarray(from + length);
    this.at++;
    return true;
  }
}

/** A frame as the file has it: its length, then its bytes. */
export function framed(bytes: Uint8Array): Uint8Array {
  const size: number[] = [];
  let n = bytes.length;
  for (; n > 127; n >>>= 7) size.push((n & 127) | 128);
  size.push(n);
  const all = new Uint8Array(size.length + bytes.length);
  all.set(size);
  all.set(bytes, size.length);
  return all;
}

/* ---- the window ---- */

/* This many frames are ever open at once, from the oldest the player still
   wants. At 130 KB each that is under 2 MB; the whole film would be 31. */
const OPEN = 13;

/** To the decoder: more bytes, the end of them (whole or not), or the oldest
 * frame still wanted and the buffers of those that are not. */
export type Ask =
  | { bytes: Uint8Array }
  | { whole: boolean }
  | { from: number; back: ArrayBuffer[] };

/** From the decoder: the head, a frame, or that there is no more to come. */
export type Say =
  | { head: FilmHead }
  | { i: number; cells: Uint8Array<ArrayBuffer> }
  | { bad: string };

/**
 * Keeps a few frames ready ahead of the player and no more. The worker runs one
 * flat out; without a worker the page runs one in slices. Same object, so
 * there is one set of rules about what gets decoded when.
 */
export class Projector {
  private reader = new Reader();
  private from = 0;
  private spare: ArrayBuffer[] = [];
  private whole: boolean | undefined;
  private told = false;
  private dead = false;

  constructor(private say: (m: Say, hand: ArrayBuffer[]) => void) {}

  hear(m: Ask): void {
    if (this.dead) return;
    if ("from" in m) {
      this.from = Math.max(this.from, m.from);
      this.spare.push(...m.back);
    } else if ("whole" in m) this.whole = m.whole;
    else this.try(() => this.reader.push(m.bytes));
  }

  /** Do one frame's work if there is any to do. */
  step(): boolean {
    if (this.dead) return false;
    const { reader } = this;
    const { head } = reader;
    if (!head) {
      if (this.whole !== undefined) this.fail("no film came");
      return false;
    }
    if (!this.told) {
      this.told = true;
      const { cols, rows, fps, frames } = head;
      this.say({ head: { cols, rows, fps, frames } }, []);
    }
    const i = reader.at;
    if (reader.over || i >= this.from + OPEN) return false;
    /* A tab that fell behind still has to decode what it missed, because the
       model runs through it. It does not have to be sent it. */
    if (i < this.from) return this.try(() => reader.next());
    const cells = new Uint8Array(
      this.spare.pop() ?? new ArrayBuffer(head.cols * head.rows * 4),
    );
    const got = this.try(() => reader.next(cells));
    if (got) this.say({ i, cells }, [cells.buffer]);
    else {
      this.spare.push(cells.buffer);
      if (this.whole !== undefined) this.fail("the film was cut short");
    }
    return got;
  }

  private try(work: () => boolean | void): boolean {
    try {
      return work() ?? true;
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "a broken film");
      return false;
    }
  }

  private fail(bad: string): void {
    if (this.dead) return;
    this.dead = true;
    this.say({ bad }, []);
  }
}
