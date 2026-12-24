import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Material,
  type MeshPhysicalMaterialParameters,
  type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** What an instrument hears when it's its turn. */
export interface Hit {
  readonly midi: number;
  readonly vel: number;
  readonly hold: number;
  readonly art: string;
}

/** An instrument with nobody holding it. It's centred on nought and does its own moving parts. */
export interface Rig {
  readonly body: Object3D;
  /** About how far it reaches from the middle, in the room's units. */
  readonly reach: number;
  hit(n: Hit): void;
  /** The held note stopped. */
  rest?(): void;
  step(dt: number, t: number): void;
}

export const V = (x: number, y: number, z = 0): Vector3 => new Vector3(x, y, z);
const UP = V(0, 1);

/** Shapes and pictures are made once. The second violin is the first one's, painted again. */
const made = new Map<string, unknown>();
export function once<T>(key: string, make: () => T): T {
  if (!made.has(key)) made.set(key, make());
  return made.get(key) as T;
}

/** Give it all back. Nothing made before this may be drawn after it. */
export function forget(): void {
  const drop = (x: unknown): void => {
    if (x && typeof x === "object")
      if (x instanceof BufferGeometry || x instanceof CanvasTexture)
        x.dispose();
      else if (Object.getPrototypeOf(x) === Object.prototype)
        Object.values(x).forEach(drop);
  };
  made.forEach(drop);
  made.clear();
}

/** One instrument's paint. Its own, so it can be lit without lighting the others. */
export class Kit {
  readonly skins: MeshPhysicalMaterial[] = [];
  constructor(
    private readonly env: Texture,
    private readonly day = false,
  ) {}

  skin(p: MeshPhysicalMaterialParameters): MeshPhysicalMaterial {
    const m = new MeshPhysicalMaterial({ envMap: this.env, ...p });
    this.skins.push(m);
    return m;
  }
  varnish = (map: Texture): Material =>
    this.skin({
      map,
      side: DoubleSide,
      roughness: 0.46,
      clearcoat: 0.9,
      clearcoatRoughness: 0.16,
    });
  wood = (color: number, roughness = 0.5): Material =>
    this.skin({ color, roughness, clearcoat: 0.6, clearcoatRoughness: 0.22 });
  ebony = (): Material =>
    this.skin({
      color: 0x0d0b0a,
      roughness: 0.6,
      clearcoat: 0.18,
      clearcoatRoughness: 0.35,
    });
  /* Lamplight makes it orange. By day it's paler. */
  brass = (color = this.day ? 0xdcb060 : 0xe8a94a): Material =>
    this.skin({ color, metalness: 1, roughness: 0.19, side: DoubleSide });
  silver = (color = 0xdfe3e8): Material =>
    this.skin({ color, metalness: 1, roughness: 0.2 });
  copper = (): Material =>
    this.skin({
      color: 0xcf7a4a,
      metalness: 1,
      roughness: 0.26,
      side: DoubleSide,
    });
  matte = (color: number): Material => this.skin({ color, roughness: 0.85 });
}

/* shapes */

export const mesh = (g: BufferGeometry, m: Material): Mesh => new Mesh(g, m);

export function merge(...list: BufferGeometry[]): BufferGeometry {
  const plain = list.map((g) => {
    const one = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(one.attributes))
      if (!["position", "normal", "uv"].includes(name))
        one.deleteAttribute(name);
    if (!one.attributes.uv)
      one.setAttribute(
        "uv",
        new BufferAttribute(
          new Float32Array(one.attributes.position!.count * 2),
          2,
        ),
      );
    return one;
  });
  return mergeGeometries(plain)!;
}

const facing = (g: BufferGeometry, at: Vector3, dir: Vector3): BufferGeometry =>
  g.applyMatrix4(
    new Matrix4().compose(
      at,
      new Quaternion().setFromUnitVectors(UP, dir.clone().normalize()),
      V(1, 1, 1),
    ),
  );

/** A stick from here to there. */
export function rod(
  a: Vector3,
  b: Vector3,
  r: number,
  r2 = r,
  sides = 10,
): BufferGeometry {
  const d = b.clone().sub(a);
  return facing(
    new CylinderGeometry(r2, r, d.length(), sides),
    a.clone().lerp(b, 0.5),
    d,
  );
}

export const ball = (
  at: Vector3,
  r: number,
  sx = 1,
  sy = 1,
  sz = 1,
): BufferGeometry =>
  new SphereGeometry(r, 18, 12).scale(sx, sy, sz).translate(at.x, at.y, at.z);

export const block = (
  at: Vector3,
  w: number,
  h: number,
  d: number,
): BufferGeometry => new BoxGeometry(w, h, d).translate(at.x, at.y, at.z);

/** Turned on a lathe: pairs of [along, radius], pointing `dir` from `at`. */
export function turned(
  profile: readonly (readonly [number, number])[],
  at = V(0, 0),
  dir = UP,
  sides = 28,
): BufferGeometry {
  return facing(
    new LatheGeometry(
      profile.map(([y, r]) => new Vector2(Math.max(0.0001, r), y)),
      sides,
    ),
    at,
    dir,
  );
}

/** The end of a horn: `from` is the pipe's width, `to` the rim's. */
export function bell(
  at: Vector3,
  dir: Vector3,
  from: number,
  to: number,
  long: number,
  flare = 3.2,
): BufferGeometry {
  const p: [number, number][] = Array.from({ length: 22 }, (_, i) => {
    const t = i / 21;
    return [
      t * long,
      from + (to - from) * (0.16 * t + 0.84 * Math.pow(t, flare)),
    ];
  });
  // The rim rolls back on itself.
  p.push(
    [long + 0.012, to + 0.008],
    [long + 0.004, to + 0.02],
    [long - 0.012, to + 0.012],
  );
  return turned(p, at, dir, 48);
}

/** A pipe through some points, as wide as `r` says at each bit of the way. */
export function pipe(
  points: readonly Vector3[],
  r: number | ((u: number) => number),
  sides = 10,
  tension = 0.5,
): BufferGeometry {
  const curve = new CatmullRomCurve3(
    [...points],
    false,
    tension === 0.5 ? "centripetal" : "catmullrom",
    tension,
  );
  const n = Math.max(8, points.length * 9);
  const { normals, binormals } = curve.computeFrenetFrames(n);
  const at: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = V(0, 0);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    curve.getPointAt(u, p);
    const w = typeof r === "number" ? r : r(u);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const nx = Math.cos(a) * normals[i]!.x + Math.sin(a) * binormals[i]!.x;
      const ny = Math.cos(a) * normals[i]!.y + Math.sin(a) * binormals[i]!.y;
      const nz = Math.cos(a) * normals[i]!.z + Math.sin(a) * binormals[i]!.z;
      at.push(p.x + nx * w, p.y + ny * w, p.z + nz * w);
      nor.push(nx, ny, nz);
      uv.push(u, j / sides);
      if (i < n && j < sides) {
        const k = i * (sides + 1) + j;
        index.push(
          k,
          k + 1,
          k + sides + 1,
          k + 1,
          k + sides + 2,
          k + sides + 1,
        );
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

/** A box whose ends aren't the same size: along y, `a` wide at the bottom and `b` at the top. */
export function wedge(
  y0: number,
  y1: number,
  a: readonly [number, number],
  b: readonly [number, number],
  z0 = 0,
  z1 = z0,
): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 1, 1, 1);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    const w = a[0] + (b[0] - a[0]) * t;
    const d = a[1] + (b[1] - a[1]) * t;
    p.setXYZ(
      i,
      p.getX(i) * w,
      y0 + (y1 - y0) * t,
      p.getZ(i) * d + z0 + (z1 - z0) * t,
    );
  }
  g.computeVertexNormals();
  return g;
}

export function painted(
  key: string,
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void,
): Texture {
  return once(`paint ${key}`, () => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    paint(canvas.getContext("2d")!);
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  });
}

/* movement */

/** Goes where it's told and overshoots a little, the way a hand does. */
export class Spring {
  v = 0;
  constructor(
    public x = 0,
    public to = x,
    private readonly stiff = 260,
    private readonly damp = 22,
  ) {}
  step(dt: number): number {
    // Two halves, so a slow frame can't make it explode.
    for (let i = 0; i < 2; i++) {
      this.v +=
        ((this.to - this.x) * this.stiff - this.v * this.damp) * (dt / 2);
      this.x += this.v * (dt / 2);
    }
    return this.x;
  }
}
