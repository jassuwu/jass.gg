/**
 * WHAT THE ROOM IS MADE OF. One soft-edged box, stretched into everything that
 * is not glass, a sheet that bulges for the glass, and the reader's pointer cut
 * out of something thick enough to sit in a chair.
 */

export type V3 = [number, number, number];
export type Mat = Float32Array;

export interface Mesh {
  data: Float32Array;
  index: Uint16Array;
  /** Floats to a vertex. */
  stride: number;
}

/** A box whose corners are a ball's. Each vertex is which corner it belongs to
 * and which way it faces, so one mesh takes any size and any radius. */
export function softBox(k = 3): Mesh {
  const v: number[] = [];
  const ix: number[] = [];
  const side: Array<[number, number]> = [];
  for (let i = 0; i <= k; i++) side.push([-1, Math.tan((i / k - 1) * 0.7854)]);
  for (let i = 0; i <= k; i++) side.push([1, Math.tan((i / k) * 0.7854)]);
  const n = side.length;
  for (let f = 0; f < 6; f++) {
    const a = f >> 1;
    const s = f & 1 ? 1 : -1;
    const [b, c] = [(a + 1) % 3, (a + 2) % 3];
    const base = v.length / 6;
    for (const [sb, tb] of side)
      for (const [sc, tc] of side) {
        const sign: V3 = [0, 0, 0];
        const dir: V3 = [0, 0, 0];
        sign[a] = s;
        sign[b] = sb;
        sign[c] = sc;
        dir[a] = s;
        dir[b] = tb;
        dir[c] = tc;
        const l = Math.hypot(...dir);
        v.push(...sign, dir[0] / l, dir[1] / l, dir[2] / l);
      }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < n - 1; j++) {
        const p = base + i * n + j;
        const q = [p, p + n, p + 1, p + 1, p + n, p + n + 1];
        ix.push(...(s > 0 ? q : q.reverse()));
      }
  }
  return { data: new Float32Array(v), index: new Uint16Array(ix), stride: 6 };
}

export function sheet(nx: number, ny: number): Mesh {
  const v: number[] = [];
  const ix: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) v.push((i / nx) * 2 - 1, (j / ny) * 2 - 1);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const p = j * (nx + 1) + i;
      ix.push(p, p + 1, p + nx + 1, p + 1, p + nx + 2, p + nx + 1);
    }
  return { data: new Float32Array(v), index: new Uint16Array(ix), stride: 2 };
}

/* The same seven points the shader measures from. Tip at the origin, y down. */
const POINTS: Array<[number, number]> = [
  [0, 0],
  [0, 17],
  [3.9, 13.3],
  [6.5, 19.3],
  [9.3, 18.1],
  [6.8, 12.2],
  [12.2, 12.2],
];
const FACES = [0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5];

/** The pointer, `t` thick to either side, its edge cut back by `b`. y is up. */
export function pointer(t = 1.5, b = 0.42): Mesh {
  const v: number[] = [];
  const ix: number[] = [];
  const n = POINTS.length;
  const edge = POINTS.map(([x, y], i) => {
    const [px, py] = POINTS[(i + 1) % n];
    const l = Math.hypot(px - x, py - y);
    /* Counter-clockwise with y down, so this is the outside. */
    return [-(py - y) / l, (px - x) / l];
  });
  const inset = POINTS.map(([x, y], i) => {
    const [ax, ay] = edge[(i + n - 1) % n];
    const [bx, by] = edge[i];
    const k = b / Math.max(0.45, 1 + ax * bx + ay * by);
    return [x - (ax + bx) * k, y - (ay + by) * k];
  });
  const put = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
  ): number => v.push(x, -y, z, nx, -ny, nz) / 6 - 1;
  for (const s of [1, -1]) {
    const base = v.length / 6;
    for (const [x, y] of inset) put(x, y, s * t, 0, 0, s);
    for (let i = 0; i < FACES.length; i += 3) {
      const f = [FACES[i], FACES[i + 1], FACES[i + 2]].map((q) => q + base);
      ix.push(...(s > 0 ? f : f.reverse()));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ex, ey] = edge[i];
      const h = Math.SQRT1_2;
      const q = [
        put(inset[i][0], inset[i][1], s * t, ex * h, ey * h, s * h),
        put(POINTS[i][0], POINTS[i][1], s * (t - b), ex * h, ey * h, s * h),
        put(inset[j][0], inset[j][1], s * t, ex * h, ey * h, s * h),
        put(POINTS[j][0], POINTS[j][1], s * (t - b), ex * h, ey * h, s * h),
      ];
      const tri = [q[0], q[1], q[2], q[2], q[1], q[3]];
      ix.push(...(s > 0 ? tri : tri.reverse()));
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ex, ey] = edge[i];
    const z = t - b;
    const q = [
      put(POINTS[i][0], POINTS[i][1], z, ex, ey, 0),
      put(POINTS[i][0], POINTS[i][1], -z, ex, ey, 0),
      put(POINTS[j][0], POINTS[j][1], z, ex, ey, 0),
      put(POINTS[j][0], POINTS[j][1], -z, ex, ey, 0),
    ];
    ix.push(q[0], q[1], q[2], q[2], q[1], q[3]);
  }
  return { data: new Float32Array(v), index: new Uint16Array(ix), stride: 6 };
}

/* ---- the little algebra ---- */

export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
export const clamp = (v: number, a = 0, b = 1): number =>
  Math.max(a, Math.min(b, v));
export const ease = (k: number): number => {
  const t = clamp(k);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** How far along `t` is between `a` and `b`, eased. */
export const span = (t: number, a: number, b: number): number =>
  ease((t - a) / (b - a));
export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};
export const add = (a: V3, b: V3, k = 1): V3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const dot = (a: V3, b: V3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Which way a thing faces and where it is: right, up, out, place. */
export interface Pose {
  r: V3;
  u: V3;
  f: V3;
  p: V3;
}

/** Yaw about up, then pitch, then roll. Yaw 0 faces +z. */
export function pose(p: V3, yaw = 0, pitch = 0, roll = 0): Pose {
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
  const f: V3 = [sy * cp, sp, cy * cp];
  const r0: V3 = [cy, 0, -sy];
  const u0: V3 = [-sy * sp, cp, -cy * sp];
  return {
    r: [
      r0[0] * cr + u0[0] * sr,
      r0[1] * cr + u0[1] * sr,
      r0[2] * cr + u0[2] * sr,
    ],
    u: [
      u0[0] * cr - r0[0] * sr,
      u0[1] * cr - r0[1] * sr,
      u0[2] * cr - r0[2] * sr,
    ],
    f,
    p,
  };
}

export const place = (o: Pose, x: number, y: number, z: number): V3 =>
  add(add(add(o.p, o.r, x), o.u, y), o.f, z);

export const within = (o: Pose, at: V3, yaw = 0, pitch = 0): Pose => {
  const i = pose([0, 0, 0], yaw, pitch);
  const turn = (v: V3): V3 =>
    add(
      add([o.r[0] * v[0], o.r[1] * v[0], o.r[2] * v[0]], o.u, v[1]),
      o.f,
      v[2],
    );
  return { r: turn(i.r), u: turn(i.u), f: turn(i.f), p: place(o, ...at) };
};

export function blend(a: Pose, b: Pose, k: number): Pose {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const f = unit(add(a.f, add(b.f, a.f, -1), k));
  const u = unit(add(a.u, add(b.u, a.u, -1), k));
  const r = unit(cross(u, f));
  return { f, r, u: cross(f, r), p: add(a.p, add(b.p, a.p, -1), k) };
}

export const matrix = (o: Pose, s = 1): Mat =>
  // prettier-ignore
  new Float32Array([
    o.r[0]*s, o.r[1]*s, o.r[2]*s, 0,
    o.u[0]*s, o.u[1]*s, o.u[2]*s, 0,
    o.f[0]*s, o.f[1]*s, o.f[2]*s, 0,
    o.p[0], o.p[1], o.p[2], 1,
  ]);

export interface Eye {
  at: V3;
  r: V3;
  u: V3;
  f: V3;
  /** Half the height of the view, one unit out. */
  tan: number;
  aspect: number;
}

export function eye(
  at: V3,
  to: V3,
  fov: number,
  aspect: number,
  roll = 0,
): Eye {
  const f = unit(add(to, at, -1));
  const r0 = unit(cross(f, [0, 1, 0]));
  const u0 = cross(r0, f);
  const [c, s] = [Math.cos(roll), Math.sin(roll)];
  const r = add([r0[0] * c, r0[1] * c, r0[2] * c], u0, s);
  return { at, r, u: cross(r, f), f, tan: Math.tan(fov / 2), aspect };
}

export function lens(e: Eye, near = 0.06, far = 70): Mat {
  const { r, u, f, at } = e;
  const [sx, sy] = [1 / (e.tan * e.aspect), 1 / e.tan];
  const a = (far + near) / (far - near);
  const b = (-2 * far * near) / (far - near);
  const [x, y, z] = [-dot(r, at), -dot(u, at), -dot(f, at)];
  // prettier-ignore
  return new Float32Array([
    r[0]*sx, u[0]*sy, f[0]*a, f[0],
    r[1]*sx, u[1]*sy, f[1]*a, f[1],
    r[2]*sx, u[2]*sy, f[2]*a, f[2],
    x*sx,    y*sy,    z*a+b,  z,
  ]);
}

/** Where a ray from the eye through (`x`, `y`), each -1 to 1, is heading. */
export const ray = (e: Eye, x: number, y: number): V3 =>
  unit(add(add(e.f, e.r, x * e.tan * e.aspect), e.u, y * e.tan));
