/**
 * Text packing for stroke data. Each stroke is one printable-ASCII string: absolute start
 * (4 characters), then one character each for x, y, w per point. x and y store the change
 * in step (second difference), which stays tiny along a brush line, so one character buys
 * sub-pixel precision on a full-screen glyph. Overshoot is clamped and made up on the next point.
 */
const ALPHA =
  "!#$%&()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]^_`abcdefghijklmnopqrstuvwxyz{|}~";
const N = ALPHA.length;
const HALF = (N - 1) >> 1;
const Q = 4000;
const BIAS = 0.15;

const clamp = (v: number, m: number) => (v > m ? m : v < -m ? -m : v);

export function encode(p: ArrayLike<number>): string {
  let x = Math.round((p[0]! + BIAS) * Q),
    y = Math.round((p[1]! + BIAS) * Q);
  let vx = 0,
    vy = 0;
  let out =
    ALPHA[Math.floor(x / N)]! +
    ALPHA[x % N]! +
    ALPHA[Math.floor(y / N)]! +
    ALPHA[y % N]!;
  for (let i = 0; i < p.length; i += 3) {
    const ax = clamp(Math.round((p[i]! + BIAS) * Q) - x - vx, HALF);
    const ay = clamp(Math.round((p[i + 1]! + BIAS) * Q) - y - vy, HALF);
    out +=
      ALPHA[ax + HALF]! +
      ALPHA[ay + HALF]! +
      ALPHA[Math.round(Math.min(1, Math.max(0, p[i + 2]!)) * (N - 1))]!;
    x += vx += ax;
    y += vy += ay;
  }
  return out;
}

export function decode(s: string): number[] {
  const v = (i: number) => ALPHA.indexOf(s[i]!);
  let x = v(0) * N + v(1),
    y = v(2) * N + v(3),
    vx = 0,
    vy = 0;
  const out: number[] = [];
  for (let i = 4; i < s.length; i += 3) {
    x += vx += v(i) - HALF;
    y += vy += v(i + 1) - HALF;
    out.push(x / Q - BIAS, y / Q - BIAS, v(i + 2) / (N - 1));
  }
  return out;
}
