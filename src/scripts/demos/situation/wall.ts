/**
 * THE ROOM, LAID OUT. Forty sets on a curved rack: one large, nineteen middling,
 * twenty small. That is not a round number picked for the caption, it is what
 * fits: 14 by 8 units is 112, less 16 for the large one, and nineteen fours and
 * twenty ones fill the rest exactly. Stood on end for a phone, 7 by 15 comes to
 * the same forty.
 *
 * One unit is about 35 centimetres. The floor is y = 0, the wall curves round
 * the origin, and the reader stands behind the chair looking down -z.
 */
import { hash, place, pose, unit, within, type Pose, type V3 } from "./mesh";

export const WIDE = 4 / 3;

export interface Box {
  o: Pose;
  half: V3;
  r: number;
  rgb: V3;
  gloss: number;
  bend: number;
  /** Above zero it is a lamp of this brightness, and nothing else matters. */
  glow: number;
}

export interface Slot {
  /** In units, from the bottom left. */
  c: number;
  r: number;
  s: number;
  o: Pose;
  half: V3;
  /** The glass, as a share of the front: centre, then half size. */
  glass: [number, number, number, number];
  rgb: V3;
  /** The glass on the unrolled wall, 0 to 1: corner, then size. */
  on: [number, number, number, number];
}

export interface Plan {
  tall: boolean;
  cols: number;
  rows: number;
  R: number;
  /** Half the angle the wall covers. */
  arc: number;
  foot: number;
  slots: Slot[];
  still: Box[];
}

const PAINT: V3[] = [
  [0.035, 0.036, 0.04],
  [0.05, 0.05, 0.055],
  [0.34, 0.31, 0.24],
  [0.12, 0.125, 0.13],
  [0.2, 0.1, 0.045],
  [0.42, 0.4, 0.36],
  [0.09, 0.12, 0.11],
  [0.03, 0.03, 0.034],
];
const DARK: V3 = [0.022, 0.024, 0.028];

/** Which cells belong to whom. Tries again until the count comes out. */
function pack(
  cols: number,
  rows: number,
  big: number,
  twos: number,
): Array<[number, number, number]> {
  const c0 = (cols - big) / 2;
  const r0 = (rows - big) / 2;
  for (let seed = 1; ; seed++) {
    const used = new Uint8Array(cols * rows);
    const out: Array<[number, number, number]> = [[c0, r0, big]];
    for (let r = r0; r < r0 + big; r++)
      for (let c = c0; c < c0 + big; c++) used[r * cols + c] = 1;
    const free = (c: number, r: number): boolean =>
      c + 1 < cols &&
      r + 1 < rows &&
      !used[r * cols + c] &&
      !used[r * cols + c + 1] &&
      !used[(r + 1) * cols + c] &&
      !used[(r + 1) * cols + c + 1];
    let left = twos;
    for (let i = 0; i < 4000 && left; i++) {
      const c = Math.floor(hash(seed * 91 + i * 1.7) * cols);
      const r = Math.floor(hash(seed * 37 + i * 2.3) * rows);
      if (!free(c, r)) continue;
      for (const at of [0, 1, cols, cols + 1]) used[r * cols + c + at] = 1;
      out.push([c, r, 2]);
      left--;
    }
    if (left) continue;
    for (let i = 0; i < used.length; i++)
      if (!used[i]) out.push([i % cols, Math.floor(i / cols), 1]);
    return out;
  }
}

export function plan(tall: boolean): Plan {
  const [cols, rows, big, arc] = tall ? [7, 15, 3, 0.62] : [14, 8, 4, 1.05];
  const R = (cols * WIDE) / (2 * arc);
  const foot = 1.15;
  const slots = pack(cols, rows, big, 19).map(([c, r, s], i): Slot => {
    const a = ((c + s / 2) / cols - 0.5) * 2 * arc;
    const j = i ? hash(i * 3.1) : 0.5;
    const out = i ? (hash(i * 7.7) - 0.45) * 0.28 : 0.1;
    const p: V3 = [
      Math.sin(a) * (R - out),
      foot + r + s / 2,
      -Math.cos(a) * (R - out),
    ];
    const o = pose(p, -a, 0, i ? (j - 0.5) * 0.022 : 0);
    const gap = i ? 0.04 : 0.03;
    const half: V3 = [
      (WIDE * s) / 2 - gap,
      s / 2 - gap,
      i ? 0.42 + s * 0.12 : 0.6,
    ];
    const k = hash(i * 5.3);
    const glass: Slot["glass"] = !i
      ? [0, 0, 0.955, 0.945]
      : s === 2 && k < 0.36
        ? [-0.12, 0, 0.78, 0.89]
        : k < 0.62
          ? [0, 0.06, 0.91, 0.82]
          : [0, 0, 0.9, 0.88];
    const [gx, gy, gw, gh] = glass;
    return {
      c,
      r,
      s,
      o,
      half,
      glass,
      rgb: i ? PAINT[Math.floor(hash(i * 9.1) * PAINT.length)] : PAINT[0],
      on: [
        (c + (s / 2) * (1 + gx - gw)) / cols,
        (r + (s / 2) * (1 + gy - gh)) / rows,
        (s * gw) / cols,
        (s * gh) / rows,
      ],
    };
  });

  const still: Box[] = [];
  for (let i = 0; i < cols; i++) {
    const a = ((i + 0.5) / cols - 0.5) * 2 * arc;
    const at = (y: number, out = 0): Pose =>
      pose([Math.sin(a) * (R - out), y, -Math.cos(a) * (R - out)], -a);
    const slab = (y: number, h: number, d: number): number =>
      still.push({
        o: at(y),
        half: [WIDE / 2 - 0.02, h, d],
        r: 0.03,
        rgb: DARK,
        gloss: 0.5,
        bend: 0,
        glow: 0,
      });
    slab(foot / 2 - 0.03, foot / 2 - 0.05, 0.62);
    slab(foot + rows + 0.16, 0.12, 0.5);
    for (let k = 0; k < 3; k++) {
      const h = hash(i * 3.3 + k * 9.7);
      still.push({
        o: {
          ...at(foot - 0.3, 0),
          p: place(at(foot - 0.3), (k - 1) * 0.2 - 0.2, 0, 0.625),
        },
        half: [0.022, 0.014, 0.012],
        r: 0.01,
        rgb:
          h < 0.6 ? [0.05, 1, 0.25] : h < 0.85 ? [1, 0.5, 0.05] : [0.1, 0.4, 1],
        gloss: 0,
        bend: 0,
        glow: 1.6,
      });
    }
  }
  return { tall, cols, rows, R, arc, foot, slots, still };
}

/* ---- the furniture ---- */

export const DESK = { top: 2.1, z: -3.05, w: 3.9, d: 0.95 };

export function desk(): Box[] {
  const out: Box[] = [];
  const put = (
    p: V3,
    half: V3,
    r: number,
    rgb: V3,
    gloss = 0.6,
    pitch = 0,
    yaw = 0,
  ): number =>
    out.push({ o: pose(p, yaw, pitch), half, r, rgb, gloss, bend: 0, glow: 0 });
  const { top, z, w, d } = DESK;
  put([0, top - 0.06, z], [w, 0.06, d], 0.03, [0.03, 0.028, 0.027], 0.85);
  for (const s of [-1, 1])
    put(
      [s * (w - 0.5), top / 2 - 0.06, z],
      [0.42, top / 2 - 0.08, d - 0.1],
      0.03,
      DARK,
    );
  put([0, top - 0.7, z - d + 0.12], [w - 0.9, 0.55, 0.04], 0.02, DARK);
  /* keys */
  put(
    [0, top + 0.035, z + 0.42],
    [0.98, 0.035, 0.31],
    0.03,
    [0.1, 0.1, 0.105],
    0.4,
    0,
  );
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 13; c++) {
      if (r === 3 && c > 3 && c < 9) continue;
      put(
        [(c - 6) * 0.143, top + 0.085, z + 0.22 + r * 0.137],
        [0.058, 0.026, 0.054],
        0.018,
        [0.26, 0.26, 0.25],
        0.3,
      );
    }
  put(
    [0, top + 0.085, z + 0.22 + 3 * 0.137],
    [0.345, 0.026, 0.054],
    0.018,
    [0.26, 0.26, 0.25],
    0.3,
  );
  /* a mug, and the paper nobody has got to */
  put(
    [1.65, top + 0.17, z + 0.38],
    [0.13, 0.17, 0.13],
    0.125,
    [0.5, 0.5, 0.48],
    0.8,
  );
  put(
    [1.81, top + 0.17, z + 0.38],
    [0.055, 0.09, 0.022],
    0.02,
    [0.5, 0.5, 0.48],
    0.8,
  );
  for (let i = 0; i < 5; i++)
    put(
      [-1.75 + hash(i) * 0.07, top + 0.012 + i * 0.017, z + 0.36],
      [0.34, 0.007, 0.44],
      0.005,
      [0.45, 0.45, 0.43],
      0.1,
      0,
      0.1 + hash(i * 4.4) * 0.12,
    );
  put(
    [0, top + 0.16, z - 0.56],
    [2.75, 0.15, 0.3],
    0.04,
    [0.05, 0.052, 0.056],
    0.5,
    0.5,
  );
  return out;
}

/** A button on the desk for every set on the wall, lit by what it is doing. */
export function button(i: number): Pose {
  const o = pose([0, DESK.top + 0.16, DESK.z - 0.56], 0, 0.5);
  return {
    ...o,
    p: place(
      o,
      ((i % 20) - 9.5) * 0.255,
      0.09 - Math.floor(i / 20) * 0.17,
      0.305,
    ),
  };
}

/** The chair, facing wherever `o` faces, its castors on the floor at `o.p`. */
export function chair(o: Pose): Box[] {
  const out: Box[] = [];
  const hide: V3 = [0.028, 0.026, 0.026];
  const steel: V3 = [0.3, 0.3, 0.31];
  const put = (
    at: V3,
    half: V3,
    r: number,
    rgb = hide,
    gloss = 0.62,
    bend = 0,
    yaw = 0,
    pitch = 0,
  ): number =>
    out.push({
      o: within(o, at, yaw, pitch),
      half,
      r,
      rgb,
      gloss,
      bend,
      glow: 0,
    });
  for (let i = 0; i < 2; i++)
    put(
      [0, 1.78 + i * 0.47, -0.62 - i * 0.05],
      [0.98 - (i === 1 ? 0.05 : 0), 0.245, 0.15],
      0.14,
      hide,
      0.62,
      0.16,
      0,
      0.1,
    );
  put([0, 1.42, 0.05], [0.95, 0.15, 0.78], 0.13);
  for (const s of [-1, 1]) {
    put([s * 1.07, 2.12, -0.05], [0.115, 0.07, 0.52], 0.06);
    put([s * 1.07, 1.75, -0.1], [0.045, 0.34, 0.07], 0.03, steel, 0.9);
  }
  put([0, 0.8, 0], [0.085, 0.5, 0.085], 0.08, steel, 0.95);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.2832 + 0.4;
    put(
      [Math.sin(a) * 0.5, 0.24, Math.cos(a) * 0.5],
      [0.075, 0.05, 0.52],
      0.04,
      steel,
      0.9,
      0,
      a,
    );
    put(
      [Math.sin(a) * 0.98, 0.1, Math.cos(a) * 0.98],
      [0.06, 0.1, 0.1],
      0.055,
      DARK,
    );
  }
  return out;
}

/** A strut between two places. */
export function strut(a: V3, b: V3, r: number): Box {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  const f = unit(d);
  return {
    o: pose(
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      Math.atan2(f[0], f[2]),
      Math.asin(f[1]),
    ),
    half: [r, r, l / 2],
    r: r * 0.6,
    rgb: [0.2, 0.2, 0.21],
    gloss: 0.8,
    bend: 0,
    glow: 0,
  };
}
