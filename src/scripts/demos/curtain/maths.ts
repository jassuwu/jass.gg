/** Column-major, the way the card wants them. */
export type V3 = [number, number, number];
export type Mat = Float32Array;

export const clamp = (x: number, a = 0, b = 1): number =>
  Math.min(b, Math.max(a, x));
/** 0 before `a`, 1 after `b`, and no corners. */
export const ramp = (a: number, b: number, x: number): number => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Frame-rate independent following. */
export const chase = (
  from: number,
  to: number,
  rate: number,
  dt: number,
): number => to + (from - to) * Math.exp(-rate * dt);
/** The same number for the same seed, every show. */
export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export const sub = (a: V3, b: V3): V3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function times(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}

/** `ty` and `tx` are tangents of the half angles. */
export function lens(tx: number, ty: number, near: number, far: number): Mat {
  const o = new Float32Array(16);
  o[0] = 1 / tx;
  o[5] = 1 / ty;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}

export function look(eye: V3, at: V3, up: V3 = [0, 1, 0]): Mat {
  const z = norm(sub(eye, at));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const dot = (a: V3): number =>
    -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  // prettier-ignore
  return new Float32Array([
    x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    dot(x), dot(y), dot(z), 1,
  ]);
}

export function inverse(m: Mat): Mat {
  const a = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) =>
      c < 4 ? m[c * 4 + r]! : c - 4 === r ? 1 : 0,
    ),
  );
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i; r < 4; r++)
      if (Math.abs(a[r]![i]!) > Math.abs(a[p]![i]!)) p = r;
    [a[i], a[p]] = [a[p]!, a[i]!];
    const d = a[i]![i]!;
    for (let c = 0; c < 8; c++) a[i]![c]! /= d;
    for (let r = 0; r < 4; r++) {
      const k = a[r]![i]!;
      if (r !== i) for (let c = 0; c < 8; c++) a[r]![c]! -= k * a[i]![c]!;
    }
  }
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r]![c + 4]!;
  return o;
}

/** Scale, then pitch, then yaw, then put it somewhere. */
export function pose(
  at: V3,
  size: number | V3,
  pitch = 0,
  yaw = 0,
  roll = 0,
): Mat {
  const [sx, sy, sz] = typeof size === "number" ? [size, size, size] : size;
  const [a, b] = [Math.cos(pitch), Math.sin(pitch)];
  const [c, d] = [Math.cos(yaw), Math.sin(yaw)];
  const [e, f] = [Math.cos(roll), Math.sin(roll)];
  /* yaw * pitch * roll */
  const m = [
    c * e + d * b * f,
    a * f,
    -d * e + c * b * f,
    -c * f + d * b * e,
    a * e,
    d * f + c * b * e,
    d * a,
    -b,
    c * a,
  ] as const;
  // prettier-ignore
  return new Float32Array([
    m[0] * sx, m[1] * sx, m[2] * sx, 0,
    m[3] * sy, m[4] * sy, m[5] * sy, 0,
    m[6] * sz, m[7] * sz, m[8] * sz, 0,
    at[0], at[1], at[2], 1,
  ]);
}

export type Quat = [number, number, number, number];
/** `q`, turned a little further about an axis in the world. */
export function spin(q: Quat, w: V3, dt: number): Quat {
  const [x, y, z, s] = q;
  const [a, b, c] = [(w[0] * dt) / 2, (w[1] * dt) / 2, (w[2] * dt) / 2];
  const o: Quat = [
    x + a * s + b * z - c * y,
    y + b * s + c * x - a * z,
    z + c * s + a * y - b * x,
    s - a * x - b * y - c * z,
  ];
  const l = Math.hypot(...o);
  return [o[0] / l, o[1] / l, o[2] / l, o[3] / l];
}
export const about = (axis: V3, a: number): Quat => {
  const s = Math.sin(a / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)];
};
export const both = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
