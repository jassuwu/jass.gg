/**
 * HIS STROKES, off the clip itself: savemefrom's own numbers (src/cuts.ts
 * there), fitted to the clip frame by frame. Everything is in the clip's
 * pixels, 1920 x 1056 of them: /vergil.mp4 is the clip without the black line
 * it has above and below.
 *
 * Each stroke cuts whatever is in its way on the frame it lands, and the two
 * sides slip along it. The page moves inside its own piece, so what is under a
 * stroke stays where the clip drew it.
 */
export const W = 1920;
export const H = 1056;
export const FPS = 60000 / 1001;
/** The first frame with no green left in it: the clip is white from here. */
export const WHITE = 87;
/** Rows of the original above the ones we have. */
const TOP = 12;

export type Point = readonly [x: number, y: number];
type Stroke = readonly [
  frame: number,
  from: Point,
  to: Point,
  /** How far one side goes against the other. The wide ones go further. */
  slip: number,
  /** It starts in the middle of the page, here. */
  below?: number,
];

const STROKES: readonly Stroke[] = [
  [11, [158.4, 1069], [1900.8, 10], 26],
  [14, [0, 234.2], [1713, 1069], -22],
  [33, [741, 10], [1204.9, 1069], 24],
  [60, [1396.2, 10], [826.3, 1069], 24],
  [60, [1314, 10], [1424.9, 1069], -16],
  [60, [506.9, 10], [705.2, 1069], 14],
  [60, [1004.7, 10], [594, 1069], -16],
  [60, [245.3, 10], [0, 437.2], 14],
  [60, [65.8, 10], [490.4, 1069], -14],
  [60, [420.6, 10], [322.9, 1069], 14],
  [63, [804.4, 10], [0, 786.4], 12],
  [63, [1800.8, 10], [1093.2, 1069], -14],
  [63, [1919, 278.9], [1511.6, 1069], 14],
  [63, [1522, 440], [1594.2, 1069], 10, 440],
];

export interface Piece {
  shape: Point[];
  middle: Point;
  /** Which side of each stroke it is on: 1, -1, or 0 if that one never got
      this far. */
  sides: number[];
}

/** How far a point is from a stroke, and on which side. */
const side = ([, a, b]: Stroke, [x, y]: Point): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return ((x - a[0]) * dy - (y + TOP - a[1]) * dx) / Math.hypot(dx, dy);
};

function measure(shape: readonly Point[]): { area: number; middle: Point } {
  let a = 0;
  let x = 0;
  let y = 0;
  shape.forEach(([qx, qy], i) => {
    const [px, py] = shape.at(i - 1)!;
    const c = px * qy - qx * py;
    a += c;
    x += (px + qx) * c;
    y += (py + qy) * c;
  });
  return { area: Math.abs(a) / 2, middle: [x / (3 * a), y / (3 * a)] };
}

/** The two parts of a shape either side of a stroke. */
function split(shape: readonly Point[], s: Stroke): [Point[], Point[]] {
  const over: Point[] = [];
  const under: Point[] = [];
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const a = side(s, p);
    const b = side(s, q);
    if (a >= 0) over.push(p);
    if (a <= 0) under.push(p);
    if (a * b < 0) {
      const t = a / (a - b);
      const cut: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      over.push(cut);
      under.push(cut);
    }
  });
  return [over, under];
}

export const PIECES: readonly Piece[] = STROKES.reduce<Piece[]>(
  (all, s) =>
    all.flatMap((p) => {
      if (s[4] && p.middle[1] + TOP < s[4])
        return [{ ...p, sides: [...p.sides, 0] }];
      return split(p.shape, s).flatMap((shape, i) => {
        const { area, middle } = measure(shape);
        return shape.length > 2 && area > 1
          ? [{ shape, middle, sides: [...p.sides, i ? -1 : 1] }]
          : [];
      });
    }),
  [
    {
      shape: [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ],
      middle: [W / 2, H / 2],
      sides: [],
    },
  ],
);

/** How far the page has moved inside a piece by this frame: three frames of
    moving, and then it holds still. */
export function slip(p: Piece, frame: number): Point {
  let x = 0;
  let y = 0;
  STROKES.forEach(([at, a, b, far], i) => {
    if (!p.sides[i] || frame < at) return;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const d =
      (p.sides[i] * far * ([0.7, 0.94][frame - at] ?? 1)) /
      2 /
      Math.hypot(dx, dy);
    x += dx * d;
    y += dy * d;
  });
  return [x, y];
}

/** Which way a piece goes when they come apart: off every stroke it is beside,
    by about as much as that one slipped. */
export function apart(p: Piece): Point {
  let x = 0;
  let y = 0;
  STROKES.forEach(([, a, b, far], i) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const d = (p.sides[i] * Math.abs(far)) / Math.hypot(dx, dy);
    x += dy * d;
    y -= dx * d;
  });
  return [x, y];
}
