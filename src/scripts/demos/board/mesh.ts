/**
 * THE HARDWARE, AS GEOMETRY. Every vertex here is computed; there is no model
 * file. The proportions are read off jass's own footage of his own board, and
 * the plan is the vendor's: `RECTS` places the caps, and the case is cut the
 * way the real one is, one opening per cluster, with a dark island between fn
 * and the arrows.
 *
 * Board space: one unit is one key pitch (19.05 mm). x runs right, y runs
 * away from the typist, z runs up out of the deck, and the origin is the
 * middle of the keys.
 */
import { KEYS } from "./keys";

/** Key units across the vendor's normalised key area. */
const SPAN = 15.82;
/** Row centres in units, measured: the f row stands off by a third of a key. */
const ROW_Y = [0, 1.37, 2.37, 3.37, 4.37, 5.37];
const MID_Y = 2.685;

/** Where the light sits, the bottom of a resting cap, and the deck. */
export const Z = { plate: 0.02, glow: 0.24, skirt: 0.3, deck: 0.46 };
/** How far a key goes down: four millimetres. */
export const TRAVEL = 0.2;

export interface Cap {
  x: number;
  y: number;
  /** Half the width and depth of the skirt. */
  hw: number;
  hd: number;
  /** The sculpt: this row's height, and how far its top leans. */
  tall: number;
  lean: number;
}

const TALL = [0.6, 0.6, 0.545, 0.52, 0.53, 0.52];
const LEAN = [0.15, 0.14, 0.09, 0.02, -0.05, -0.05];

export const CAPS: Cap[] = KEYS.map((k) => ({
  x: ((k.l + k.r) / 2 - 0.5) * SPAN,
  y: MID_Y - (ROW_Y[k.row] ?? 0),
  hw: ((k.r - k.l) * SPAN + 0.135) / 2,
  hd: 0.478,
  tall: TALL[k.row] ?? 0.53,
  lean: LEAN[k.row] ?? 0,
}));

export const SCREEN = { x: 6.2, y: MID_Y + 0.02, half: 0.43 };
export const KNOB = { x: 7.42, y: MID_Y + 0.02, r: 0.53, tall: 0.5 };

type P2 = [number, number];
type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export interface Mesh {
  data: Float32Array;
  index: Uint16Array;
}

/** Floats per cap vertex: position 3, normal 3, skirt edge 2, height 1. */
export const CAP_STRIDE = 9;

/**
 * One cap, for one width. A rounded rectangle lofted up the walls, over a
 * filleted rim and in across the dished top. The front wall leans more than
 * the back one, which is what puts the legend where a typist can read it.
 */
export function cap(hw: number, hd: number, tall: number): Mesh {
  const ARC = 5;
  const around = ARC * 4;
  /* (height 0..1, inset 0..1 of the taper, corner radius) */
  const walls: [number, number, number][] = [];
  for (const h of [0, 0.03, 0.12, 0.28, 0.46, 0.64, 0.8, 0.9])
    walls.push([h, h ** 0.92, 0.045 + 0.075 * h]);
  walls.push([0.945, 0.962, 0.125], [0.978, 1.02, 0.13], [0.996, 1.11, 0.13]);
  const domed = hw > 2;
  const inner = [0.84, 0.6, 0.34, 0.12, 0];
  const rings = walls.length + inner.length;

  const at = (ring: number, i: number): V3 => {
    const w = walls[Math.min(ring, walls.length - 1)] as [
      number,
      number,
      number,
    ];
    const corner = Math.floor(i / ARC) % 4;
    const a = ((corner + (i % ARC) / (ARC - 1)) * Math.PI) / 2;
    const cx = corner === 0 || corner === 3 ? 1 : -1;
    const cy = corner < 2 ? 1 : -1;
    const [h, t, r] = w;
    const x0 = hw - 0.135 * t;
    const front = hd - 0.165 * t;
    const back = hd - 0.075 * t;
    let x = cx * (x0 - r) + r * Math.cos(a);
    let y = cy > 0 ? back - r + r * Math.sin(a) : r - front + r * Math.sin(a);
    let z = h * tall;
    if (ring >= walls.length) {
      const k = inner[ring - walls.length] as number;
      const mid = (back - front) / 2;
      x *= k;
      y = mid + (y - mid) * k;
      /* A cylinder pressed into the top, or a hump along the space bar. */
      const across = domed ? (y - mid) / hd : x / hw;
      const dip = (domed ? 0.022 : -0.036) * (1 - Math.min(1, across ** 2 * 2));
      z += dip * (1 - k ** 6);
    }
    return [x, y, z];
  };

  const data = new Float32Array(rings * around * CAP_STRIDE);
  for (let ring = 0; ring < rings; ring++)
    for (let i = 0; i < around; i++) {
      const p = at(ring, i);
      const edge = at(0, i);
      /* The normal by differences. At a seam between two arcs neighbours
         share a point, so reach two steps along to never meet a zero. */
      const along: V3 = [0, 0, 0];
      const up: V3 = [0, 0, 0];
      const a0 = at(ring, (i + around - 1) % around);
      const a1 = at(ring, (i + 1) % around);
      const u0 = at(Math.max(0, ring - 1), i);
      const u1 = at(Math.min(rings - 1, ring + 1), i);
      for (let c = 0; c < 3; c++) {
        along[c] = (a1[c] as number) - (a0[c] as number);
        up[c] = (u1[c] as number) - (u0[c] as number);
      }
      let n = norm(cross(along, up));
      if (ring >= walls.length) {
        const slope = domed ? 0 : (0.036 * 4 * p[0]) / hw ** 2;
        n = norm([-slope * (1 - ring / (rings * 6)), 0, 1]);
        if (domed) n = norm([0, (0.022 * 4 * p[1]) / hd ** 2, 1]);
      }
      data.set(
        [...p, ...n, edge[0], edge[1], Math.min(1, p[2] / tall)],
        (ring * around + i) * CAP_STRIDE,
      );
    }
  const index: number[] = [];
  for (let ring = 0; ring < rings - 1; ring++)
    for (let i = 0; i < around; i++) {
      const j = (i + 1) % around;
      const a = ring * around + i;
      const b = ring * around + j;
      index.push(a, b, a + around, b, b + around, a + around);
    }
  return { data, index: new Uint16Array(index) };
}

/* ---- the case ---- */

/**
 * A closed rectilinear outline, corners rounded, with a normal at each point.
 * Give the corners anticlockwise and the normals point out of the shape.
 */
function outline(corners: P2[], r: number, arc = 5): { p: P2; n: P2 }[] {
  const out: { p: P2; n: P2 }[] = [];
  const len = corners.length;
  for (let i = 0; i < len; i++) {
    const a = corners[(i + len - 1) % len] as P2;
    const b = corners[i] as P2;
    const c = corners[(i + 1) % len] as P2;
    const d0 = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])] as P2;
    const d1 = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])] as P2;
    const turn = d0[0] * d1[1] - d0[1] * d1[0]; // +1 convex, -1 concave
    const o: P2 = [b[0] - d0[0] * r + d1[0] * r, b[1] - d0[1] * r + d1[1] * r];
    const n0: P2 = [d0[1], -d0[0]];
    const n1: P2 = [d1[1], -d1[0]];
    for (let k = 0; k < arc; k++) {
      const t = ((k / (arc - 1)) * Math.PI) / 2;
      const n: P2 = [
        n0[0] * Math.cos(t) + n1[0] * Math.sin(t),
        n0[1] * Math.cos(t) + n1[1] * Math.sin(t),
      ];
      out.push({ p: [o[0] + n[0] * r * turn, o[1] + n[1] * r * turn], n });
    }
  }
  return out;
}

/** The clusters, each a hole in the deck: `[left, right, bottom, top]`. */
const GAP = 0.05;
const span = (from: string, to: string): [number, number, number, number] => {
  const a = CAPS[KEYS.findIndex((k) => k.name === from)] as Cap;
  const b = CAPS[KEYS.findIndex((k) => k.name === to)] as Cap;
  return [
    a.x - a.hw - GAP,
    b.x + b.hw + GAP,
    Math.min(a.y - a.hd, b.y - b.hd) - GAP,
    Math.max(a.y + a.hd, b.y + b.hd) + GAP,
  ];
};
const box = ([l, r, b, t]: [number, number, number, number]): P2[] => [
  [l, b],
  [r, b],
  [r, t],
  [l, t],
];

const main = span("`", "end");
const mods = span("lctrl", "fn");
const arrows = span("left", "right");
/** Every hole in the deck, anticlockwise. */
export const HOLES: P2[][] = [
  box(span("esc", "esc")),
  box(span("f1", "f4")),
  box(span("f5", "f8")),
  box(span("f9", "f12")),
  [
    [main[0], mods[2]],
    [mods[1], mods[2]],
    [mods[1], main[2]],
    [arrows[0], main[2]],
    [arrows[0], mods[2]],
    [main[1], mods[2]],
    [main[1], main[3]],
    [main[0], main[3]],
  ],
];
const BEZEL = 0.27;
/** The deck's own edge: left, right, bottom, top. */
export const DECK: [number, number, number, number] = [
  main[0] - BEZEL,
  main[1] + BEZEL,
  mods[2] - BEZEL - 0.02,
  MID_Y + 0.478 + BEZEL + 0.1,
];

/** Floats per case vertex: position 3, normal 3, which part 1. */
export const CASE_STRIDE = 7;
export const PART = { deck: 0, well: 1, body: 2, floor: 3, screen: 4, knob: 5 };

/**
 * Everything that is not a cap, in one buffer. The deck is a single quad and
 * the shader cuts the holes; each hole then wears a chamfer that covers the
 * cut, so the only edges on screen are real triangles that msaa can smooth.
 */
export function hull(): Mesh {
  const data: number[] = [];
  const index: number[] = [];
  const v = (p: V3, n: V3, part: number): number => {
    data.push(...p, ...n, part);
    return data.length / CASE_STRIDE - 1;
  };
  const quad = (a: number, b: number, c: number, d: number): void => {
    index.push(a, b, c, a, c, d);
  };
  const flat = (
    [l, r, b, t]: [number, number, number, number],
    z: number,
    part: number,
  ): void => {
    const n: V3 = [0, 0, 1];
    quad(
      v([l, b, z], n, part),
      v([r, b, z], n, part),
      v([r, t, z], n, part),
      v([l, t, z], n, part),
    );
  };
  /* Sweep a profile of (how far out, how high) round an outline. */
  const sweep = (
    loop: { p: P2; n: P2 }[],
    profile: P2[],
    part: number,
    out: 1 | -1,
  ): void => {
    for (let s = 0; s < profile.length - 1; s++) {
      const [o0, z0] = profile[s] as P2;
      const [o1, z1] = profile[s + 1] as P2;
      /* Flat-shaded along the profile, smooth round the corner: a chamfer
         should look like a cut, a corner should not. */
      const nz = (o1 - o0) * out;
      const nr = z0 - z1;
      const ids = loop.map(({ p, n }) => {
        const nn = norm([n[0] * nr * out, n[1] * nr * out, Math.abs(nz)]);
        return [
          v([p[0] + n[0] * o0, p[1] + n[1] * o0, z0], nn, part),
          v([p[0] + n[0] * o1, p[1] + n[1] * o1, z1], nn, part),
        ] as const;
      });
      for (let i = 0; i < ids.length; i++) {
        const [a, b] = ids[i] as readonly [number, number];
        const [d, c] = ids[(i + 1) % ids.length] as readonly [number, number];
        quad(a, b, c, d);
      }
    }
  };

  flat(DECK, Z.deck, PART.deck);
  for (const h of HOLES)
    sweep(
      outline(h, 0.07),
      [
        [0.035, Z.deck + 0.003],
        [0.012, Z.deck - 0.004],
        [0, Z.deck - 0.03],
        [0, Z.plate],
      ],
      PART.well,
      -1,
    );
  flat([DECK[0], DECK[1], DECK[2], DECK[3]], Z.plate, PART.floor);
  sweep(
    outline(box(DECK), 0.2, 9),
    [
      [-0.03, Z.deck + 0.002],
      [0.03, Z.deck - 0.012],
      [0.075, Z.deck - 0.06],
      [0.14, -0.12],
      [0.14, -0.36],
      [0.06, -0.5],
      [-0.4, -0.52],
    ],
    PART.body,
    1,
  );
  flat(
    [
      SCREEN.x - SCREEN.half,
      SCREEN.x + SCREEN.half,
      SCREEN.y - SCREEN.half,
      SCREEN.y + SCREEN.half,
    ],
    Z.deck + 0.006,
    PART.screen,
  );

  /* The knob, turned on a lathe: skirt, wall, bright chamfer, dark dish. */
  const lathe: P2[] = [
    [KNOB.r + 0.03, 0],
    [KNOB.r + 0.03, 0.05],
    [KNOB.r, 0.06],
    [KNOB.r, KNOB.tall - 0.05],
    [KNOB.r - 0.03, KNOB.tall - 0.012],
    [KNOB.r - 0.06, KNOB.tall],
    [KNOB.r - 0.13, KNOB.tall],
    [KNOB.r - 0.155, KNOB.tall - 0.03],
    [0.001, KNOB.tall - 0.05],
  ];
  const TURNS = 64;
  for (let s = 0; s < lathe.length - 1; s++) {
    const [r0, z0] = lathe[s] as P2;
    const [r1, z1] = lathe[s + 1] as P2;
    const ring: [number, number][] = [];
    for (let i = 0; i <= TURNS; i++) {
      const a = (i / TURNS) * Math.PI * 2;
      const c = Math.cos(a);
      const d = Math.sin(a);
      const n = norm([c * (z1 - z0), d * (z1 - z0), r0 - r1]);
      ring.push([
        v(
          [KNOB.x + c * r0, KNOB.y + d * r0, Z.deck + z0],
          n,
          PART.knob + s / 16,
        ),
        v(
          [KNOB.x + c * r1, KNOB.y + d * r1, Z.deck + z1],
          n,
          PART.knob + s / 16,
        ),
      ]);
    }
    for (let i = 0; i < TURNS; i++) {
      const [a, b] = ring[i] as [number, number];
      const [d, c] = ring[i + 1] as [number, number];
      quad(a, d, c, b);
    }
  }
  return { data: new Float32Array(data), index: new Uint16Array(index) };
}
