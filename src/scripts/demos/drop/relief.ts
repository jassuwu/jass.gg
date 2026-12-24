/**
 * HOW FAR AWAY IS EACH PART OF A FLAT PICTURE. Nobody knows, but three guesses
 * added together make a bed of type that reads as a body and not as noise:
 * what does not look like the edges of the picture is in front of them, what
 * is lit is nearer than what is not, and the middle is nearer than the rim.
 * A picture that was cut out already (a logo, a sticker) says where it ends,
 * so that one is blown up like a balloon from its own outline.
 */

/** A box blur, twice, in place enough: `n` cells either way. */
function soften(src: Float32Array, w: number, h: number, n: number): void {
  const tmp = new Float32Array(src.length);
  const run = (
    a: Float32Array,
    b: Float32Array,
    len: number,
    rows: number,
    step: number,
    skip: number,
  ): void => {
    for (let r = 0; r < rows; r++) {
      const at = r * skip;
      const get = (i: number): number =>
        a[at + Math.max(0, Math.min(len - 1, i)) * step]!;
      let sum = 0;
      for (let i = -n; i <= n; i++) sum += get(i);
      for (let i = 0; i < len; i++) {
        b[at + i * step] = sum / (2 * n + 1);
        sum += get(i + n + 1) - get(i - n);
      }
    }
  };
  for (let k = 0; k < 2; k++) {
    run(src, tmp, w, h, 1, w);
    run(tmp, src, h, w, w, 1);
  }
}

const step = (a: number, b: number, v: number): number => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export interface Relief {
  /** 0 to 1, a cell each. */
  high: Float32Array;
  /** Whether there is anything there at all. */
  there: Uint8Array;
}

/** `px` is the picture at one pixel a cell, straight alpha. `flat` is for one
 * that is all outline and no picture: it stands up straight and level. */
export function relief(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  flat = false,
): Relief {
  const n = w * h;
  const high = new Float32Array(n);
  const there = new Uint8Array(n);
  const light = new Float32Array(n);
  let gone = 0;
  for (let i = 0; i < n; i++) {
    const a = px[i * 4 + 3]! / 255;
    there[i] = a > 0.42 ? 1 : 0;
    gone += 1 - there[i]!;
    light[i] =
      ((px[i * 4]! * 0.3 + px[i * 4 + 1]! * 0.59 + px[i * 4 + 2]! * 0.11) /
        255) *
      a;
  }
  if (flat) {
    high.set(there);
    return { high, there };
  }
  const wide = Float32Array.from(light);
  const r = Math.max(1, Math.round(Math.min(w, h) / 14));
  soften(wide, w, h, r);
  const near = new Float32Array(n);

  if (gone > n * 0.03) {
    /* Steps in from the outline, by two sweeps. */
    const far = new Float32Array(n);
    const at = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= w || y >= h ? 0 : far[y * w + x]!;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        far[y * w + x] = there[y * w + x]
          ? Math.min(
              at(x - 1, y) + 1,
              at(x, y - 1) + 1,
              at(x - 1, y - 1) + 1.4,
              at(x + 1, y - 1) + 1.4,
            )
          : 0;
    let most = 1;
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!there[i]) continue;
        far[i] = Math.min(
          far[i]!,
          at(x + 1, y) + 1,
          at(x, y + 1) + 1,
          at(x + 1, y + 1) + 1.4,
          at(x - 1, y + 1) + 1.4,
        );
        most = Math.max(most, far[i]!);
      }
    for (let i = 0; i < n; i++) near[i] = Math.sqrt(far[i]! / most);
    soften(near, w, h, 1);
  } else {
    /* The rim, as two dozen colours; how unlike the nearest of them? */
    const rim: number[][] = [];
    const take = (x0: number, y0: number, x1: number, y1: number): void => {
      const c = [0, 0, 0, 0];
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          for (let k = 0; k < 3; k++) c[k] = c[k]! + px[i + k]!;
          c[3] = c[3]! + 1;
        }
      if (c[3]) rim.push([c[0]! / c[3], c[1]! / c[3], c[2]! / c[3]]);
    };
    const e = Math.max(1, Math.round(Math.min(w, h) * 0.05));
    for (let k = 0; k < 7; k++) {
      const x0 = Math.floor((k * w) / 7);
      const x1 = Math.floor(((k + 1) * w) / 7);
      const y0 = Math.floor((k * h) / 7);
      const y1 = Math.floor(((k + 1) * h) / 7);
      take(x0, 0, x1, e);
      take(0, y0, e, y1);
      take(w - e, y0, w, y1);
      /* The foot of a picture is often what it is of. */
      if (k === 0 || k === 6) take(x0, h - e, x1, h);
    }
    for (let i = 0; i < n; i++) {
      let d = Infinity;
      for (const c of rim)
        d = Math.min(
          d,
          Math.hypot(
            px[i * 4]! - c[0]!,
            px[i * 4 + 1]! - c[1]!,
            px[i * 4 + 2]! - c[2]!,
          ),
        );
      const x = ((i % w) + 0.5) / w - 0.5;
      const y = (Math.floor(i / w) + 0.5) / h - 0.54;
      near[i] =
        step(12, 110, d) * 0.7 + 0.3 * (1 - step(0.1, 0.62, Math.hypot(x, y)));
    }
    soften(near, w, h, Math.max(1, Math.round(r * 0.6)));
  }

  for (let i = 0; i < n; i++)
    high[i] =
      0.52 * near[i]! + 0.34 * wide[i]! + 0.55 * (light[i]! - wide[i]!) + 0.06;
  /* Stretch what there is over the whole range, but for the odd spike. */
  const sorted = Float32Array.from(high.filter((_, i) => there[i])).sort();
  const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.985)] ?? 1;
  const span = Math.max(0.12, hi - lo);
  for (let i = 0; i < n; i++)
    high[i] = there[i] ? Math.max(0, Math.min(1, (high[i]! - lo) / span)) : 0;
  return { high, there };
}

/** Sixteen bits in two bytes, for a texture any browser can read. */
export function pack16(high: Float32Array): Uint8Array {
  const out = new Uint8Array(high.length * 4);
  high.forEach((v, i) => {
    const x = Math.max(0, Math.min(0.9999, v)) * 255;
    out[i * 4] = Math.floor(x);
    out[i * 4 + 1] = Math.floor((x % 1) * 255);
    out[i * 4 + 3] = 255;
  });
  return out;
}
