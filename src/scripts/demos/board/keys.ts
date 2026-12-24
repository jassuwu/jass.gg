/**
 * THE EIGHTY KEYS of jass's aula f75 max: `keys/layout.py` from
 * github.com/jassuwu/aula-f75-max-playground (MIT, © 2026 Karthickpranav S N),
 * and the vendor's own rectangle for each cap. The curtain call draws the
 * board from these; the row itself shows the real one, on film.
 */

export type RGB = readonly [number, number, number];
export interface Key {
  name: string;
  row: number;
  /** Key units, the product's own approximate grid. For adjacency only. */
  x: number;
  w: number;
  /** The vendor's rectangle, 0..1 of the key area. For drawing. */
  l: number;
  t: number;
  r: number;
  b: number;
}

/* (name, x, w, left, right). The first two numbers are `ROWS`, the last two
   are `RECTS` in ten-thousandths; top and height are the same along a row. */
type Spec = readonly [string, number, number, number, number];
const SPEC: readonly (readonly Spec[])[] = [
  [
    ["esc", 0, 1, 0, 519],
    ["f1", 1.5, 1, 762, 1280],
    ["f2", 2.5, 1, 1394, 1912],
    ["f3", 3.5, 1, 2026, 2545],
    ["f4", 4.5, 1, 2658, 3177],
    ["f5", 6, 1, 3420, 3938],
    ["f6", 7, 1, 4052, 4571],
    ["f7", 8, 1, 4684, 5203],
    ["f8", 9, 1, 5316, 5835],
    ["f9", 10.5, 1, 6078, 6596],
    ["f10", 11.5, 1, 6710, 7229],
    ["f11", 12.5, 1, 7342, 7861],
    ["f12", 13.5, 1, 7974, 8493],
  ],
  [
    ["`", 0, 1, 0, 519],
    ["1", 1, 1, 632, 1151],
    ["2", 2, 1, 1264, 1783],
    ["3", 3, 1, 1896, 2415],
    ["4", 4, 1, 2528, 3047],
    ["5", 5, 1, 3160, 3679],
    ["6", 6, 1, 3793, 4311],
    ["7", 7, 1, 4441, 4959],
    ["8", 8, 1, 5073, 5592],
    ["9", 9, 1, 5705, 6224],
    ["0", 10, 1, 6337, 6856],
    ["-", 11, 1, 6969, 7488],
    ["=", 12, 1, 7601, 8120],
    ["backspace", 13, 2, 8233, 9384],
    ["del", 15.25, 1, 9481, 10000],
  ],
  [
    ["tab", 0, 1.5, 0, 827],
    ["q", 1.5, 1, 940, 1459],
    ["w", 2.5, 1, 1572, 2091],
    ["e", 3.5, 1, 2204, 2723],
    ["r", 4.5, 1, 2836, 3355],
    ["t", 5.5, 1, 3468, 3987],
    ["y", 6.5, 1, 4117, 4635],
    ["u", 7.5, 1, 4749, 5267],
    ["i", 8.5, 1, 5381, 5900],
    ["o", 9.5, 1, 6013, 6532],
    ["p", 10.5, 1, 6645, 7164],
    ["[", 11.5, 1, 7277, 7796],
    ["]", 12.5, 1, 7909, 8428],
    ["\\", 13.5, 1.5, 8558, 9384],
    ["pgup", 15.25, 1, 9481, 10000],
  ],
  [
    ["caps", 0, 1.75, 0, 972],
    ["a", 1.75, 1, 1102, 1621],
    ["s", 2.75, 1, 1734, 2253],
    ["d", 3.75, 1, 2366, 2885],
    ["f", 4.75, 1, 2998, 3517],
    ["g", 5.75, 1, 3647, 4165],
    ["h", 6.75, 1, 4279, 4797],
    ["j", 7.75, 1, 4911, 5429],
    ["k", 8.75, 1, 5543, 6062],
    ["l", 9.75, 1, 6175, 6694],
    [";", 10.75, 1, 6807, 7326],
    ["'", 11.75, 1, 7439, 7958],
    ["enter", 12.75, 2.25, 8071, 9384],
    ["pgdn", 15.25, 1, 9481, 10000],
  ],
  [
    ["lshift", 0, 2.25, 0, 1297],
    ["z", 2.25, 1, 1410, 1929],
    ["x", 3.25, 1, 2042, 2561],
    ["c", 4.25, 1, 2674, 3193],
    ["v", 5.25, 1, 3323, 3841],
    ["b", 6.25, 1, 3955, 4473],
    ["n", 7.25, 1, 4587, 5105],
    ["m", 8.25, 1, 5219, 5737],
    [",", 9.25, 1, 5851, 6370],
    [".", 10.25, 1, 6483, 7002],
    ["/", 11.25, 1, 7131, 7650],
    ["rshift", 12.25, 1.75, 7763, 8736],
    ["up", 14.25, 1, 8865, 9384],
    ["end", 15.25, 1, 9481, 10000],
  ],
  [
    ["lctrl", 0, 1.25, 0, 681],
    ["win", 1.25, 1.25, 778, 1459],
    ["lalt", 2.5, 1.25, 1556, 2237],
    ["space", 3.75, 6.25, 2366, 6224],
    ["ralt", 10, 1, 6337, 7018],
    ["fn", 11, 1, 7131, 7812],
    ["left", 13.25, 1, 8233, 8752],
    ["down", 14.25, 1, 8865, 9384],
    ["right", 15.25, 1, 9481, 10000],
  ],
];
const TOPS = [0, 0.2218, 0.3808, 0.5481, 0.7071, 0.8745];
const TALL = 0.1255;
export const ROWS: number[][] = [];
export const KEYS: Key[] = [];
for (const [row, spec] of SPEC.entries()) {
  const ids: number[] = [];
  for (const [name, x, w, l, r] of spec) {
    ids.push(KEYS.length);
    const t = TOPS[row] ?? 0;
    KEYS.push({ name, row, x, w, l: l / 1e4, r: r / 1e4, t, b: t + TALL });
  }
  ROWS.push(ids);
}

/** One colour per row, esc and space white: the frame that proved the board. */
export const ROW_COLORS: readonly RGB[] = [
  [255, 0, 0],
  [255, 90, 0],
  [255, 220, 0],
  [0, 255, 0],
  [0, 80, 255],
  [180, 0, 255],
];
