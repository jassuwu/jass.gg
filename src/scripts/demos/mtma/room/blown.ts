import {
  CylinderGeometry,
  Group,
  Mesh,
  type BufferGeometry,
  type Material,
  type Vector3,
} from "three";
import {
  ball,
  bell,
  block,
  merge,
  mesh,
  once,
  pipe,
  rod,
  Spring,
  turned,
  V,
  type Hit,
  type Kit,
  type Rig,
} from "./kit";

/* the woodwinds: a pipe along y, mouth at the top, with keys down the front */

interface Key {
  readonly mesh: Mesh;
  readonly z: number;
  readonly by: Spring;
}

/** Cups in a row. Each note is a different handful of them held down. */
function keys(
  on: Group,
  cups: readonly (readonly [number, number, number])[],
  r: number,
  skin: Material,
): (n: Hit) => Key[] {
  const cup = once(`cup ${r}`, () =>
    merge(
      new CylinderGeometry(r, r, r * 0.42, 14).rotateX(Math.PI / 2),
      new CylinderGeometry(r * 0.5, r * 0.62, r * 0.3, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, r * 0.3),
    ),
  );
  const all = cups.map(([x, y, z]): Key => {
    const one = new Mesh(cup, skin);
    one.position.set(x, y, z);
    on.add(one);
    return { mesh: one, z, by: new Spring(0, 0, 900, 40) };
  });
  return (n) => {
    // The higher it is the fewer are down, more or less how it works.
    const down = 1 + (Math.round(n.midi * 7) % all.length);
    all.forEach(
      (k, i) =>
        (k.by.to = i < down !== (i * 5 + Math.round(n.midi)) % 4 < 1 ? 1 : 0),
    );
    return all;
  };
}

function wind(
  body: Group,
  reach: number,
  r: number,
  press: (n: Hit) => Key[],
): Rig {
  const all = press({ midi: 60, vel: 0, hold: 0, art: "" });
  return {
    body,
    reach,
    hit: (n) => void press(n),
    rest: () => all.forEach((k) => (k.by.to = 0)),
    step(dt) {
      for (const k of all) k.mesh.position.z = k.z - k.by.step(dt) * r * 0.75;
    },
  };
}

const rings = (
  at: readonly (readonly [number, number])[],
  long = 0.016,
): BufferGeometry[] =>
  at.map(([y, r]) =>
    turned(
      [
        [0, r * 0.9],
        [0.001, r],
        [long, r],
        [long + 0.001, r * 0.9],
      ],
      V(0, y),
    ),
  );

export function flute(kit: Kit): Rig {
  const L = 1.55,
    R = 0.034;
  const g = once("flute", () =>
    merge(
      turned(
        [
          [0, R * 0.9],
          [0.002, R],
          [L, R],
          [L + 0.002, R * 1.12],
          [L + 0.05, R * 1.12],
          [L + 0.055, 0],
        ],
        V(0, -L / 2),
      ),
      ...rings(
        [
          [-0.42, R * 1.18],
          [0.42, R * 1.22],
          [0.38, R * 1.16],
        ],
        0.03,
      ),
      ball(V(0, 0.62, R * 0.55), 0.062, 0.85, 1.35, 0.42),
      rod(
        V(R * 1.35, -0.7, R * 0.4),
        V(R * 1.35, 0.33, R * 0.4),
        0.007,
        0.007,
        6,
      ),
      rod(
        V(-R * 1.25, -0.3, R * 0.5),
        V(-R * 1.25, 0.2, R * 0.5),
        0.006,
        0.006,
        6,
      ),
      ...[-0.66, -0.46, -0.2, 0.05, 0.3].map((y) =>
        ball(V(R * 1.35, y, R * 0.4), 0.014),
      ),
    ),
  );
  const body = new Group();
  const skin = kit.silver(0xeef1f5);
  body.add(
    mesh(g, skin),
    mesh(
      once("flute hole", () =>
        merge(ball(V(0, 0.62, R + 0.02), 0.022, 0.8, 1.1, 0.25)),
      ),
      kit.ebony(),
    ),
  );
  const press = keys(
    body,
    Array.from(
      { length: 13 },
      (_, i) => [i > 10 ? -0.012 : 0.004, 0.3 - i * 0.078, R + 0.014] as const,
    ),
    0.031,
    skin,
  );
  return wind(body, 0.8, 0.031, press);
}

function black(
  kit: Kit,
  id: string,
  L: number,
  profile: readonly (readonly [number, number])[],
  bands: readonly (readonly [number, number])[],
  cups: number,
  tip: BufferGeometry,
  tipSkin: Material,
): Rig {
  const body = new Group();
  const silver = kit.silver();
  const R = profile[Math.floor(profile.length / 2)]![1];
  body.add(
    mesh(
      once(id, () => turned(profile, V(0, -L / 2))),
      kit.ebony(),
    ),
    mesh(
      once(`${id} bands`, () =>
        merge(
          ...rings(
            bands.map(([y, r]) => [y - L / 2, r] as const),
            0.024,
          ),
          rod(
            V(R * 1.35, -L * 0.36, R * 0.5),
            V(R * 1.35, L * 0.2, R * 0.5),
            0.007,
            0.007,
            6,
          ),
          rod(
            V(-R * 1.35, -L * 0.3, R * 0.4),
            V(-R * 1.35, L * 0.12, R * 0.4),
            0.006,
            0.006,
            6,
          ),
          ...[-0.34, -0.2, -0.05, 0.1, 0.19].map((k) =>
            ball(V(R * 1.35, L * k, R * 0.5), 0.013),
          ),
          block(V(R * 1.9, -L * 0.3, R * 0.3), 0.05, 0.075, 0.014),
          block(V(-R * 1.9, -L * 0.26, R * 0.3), 0.05, 0.06, 0.014),
        ),
      ),
      silver,
    ),
    mesh(tip, tipSkin),
  );
  const press = keys(
    body,
    Array.from(
      { length: cups },
      (_, i) =>
        [
          i % 5 === 4 ? R * 0.9 : 0,
          L * 0.24 - (i * L * 0.58) / cups,
          R * 1.12 + 0.014,
        ] as const,
    ),
    0.029,
    silver,
  );
  return wind(body, L * 0.56, 0.029, press);
}

export const clarinet = (kit: Kit): Rig =>
  black(
    kit,
    "clarinet",
    1.5,
    [
      [0, 0.088],
      [0.004, 0.092],
      [0.02, 0.088],
      [0.07, 0.064],
      [0.15, 0.046],
      [0.24, 0.041],
      [0.72, 0.04],
      [1.2, 0.038],
      [1.22, 0.044],
      [1.3, 0.042],
      [1.31, 0.035],
    ],
    [
      [0.02, 0.092],
      [0.22, 0.05],
      [0.7, 0.048],
      [1.2, 0.049],
    ],
    12,
    once("clarinet mouth", () =>
      merge(
        turned(
          [
            [0, 0.034],
            [0.09, 0.031],
            [0.2, 0.012],
            [0.205, 0],
          ],
          V(0, 0.55),
        ),
        turned(
          [
            [0, 0.037],
            [0.06, 0.036],
          ],
          V(0, 0.57),
        ),
      ),
    ),
    kit.ebony(),
  );

export const oboe = (kit: Kit): Rig =>
  black(
    kit,
    "oboe",
    1.4,
    [
      [0, 0.05],
      [0.004, 0.056],
      [0.05, 0.062],
      [0.1, 0.05],
      [0.16, 0.036],
      [0.6, 0.032],
      [1.1, 0.026],
      [1.14, 0.03],
      [1.22, 0.022],
    ],
    [
      [0.01, 0.06],
      [0.17, 0.042],
      [0.62, 0.039],
      [1.12, 0.034],
    ],
    13,
    once("oboe reed", () =>
      merge(
        turned(
          [
            [0, 0.012],
            [0.08, 0.009],
            [0.13, 0.013],
            [0.2, 0.011],
            [0.202, 0],
          ],
          V(0, 0.51),
        ),
      ),
    ),
    kit.wood(0xd9b06a, 0.7),
  );

export function bassoon(kit: Kit): Rig {
  const body = new Group();
  const silver = kit.silver();
  body.add(
    mesh(
      once("bassoon", () =>
        merge(
          turned(
            [
              [0, 0.058],
              [0.01, 0.064],
              [0.5, 0.06],
              [1.2, 0.054],
              [1.75, 0.046],
              [2.02, 0.05],
              [2.1, 0.06],
              [2.16, 0.054],
            ],
            V(-0.052, -1.08),
          ),
          turned(
            [
              [0, 0.05],
              [0.4, 0.05],
              [1.05, 0.042],
              [1.2, 0.038],
            ],
            V(0.052, -1.08),
          ),
          ball(V(0, -1.08, 0), 0.1, 1.1, 0.5, 0.65),
        ),
      ),
      kit.wood(0x6b1f10, 0.36),
    ),
    mesh(
      once("bassoon metal", () =>
        merge(
          ...[
            [-0.052, -0.62, 0.066],
            [-0.052, 0.3, 0.06],
            [-0.052, 0.92, 0.055],
            [0.052, -0.62, 0.056],
            [0.052, 0.1, 0.047],
          ].map(([x, y, r]) =>
            turned(
              [
                [0, r! * 0.95],
                [0.001, r!],
                [0.035, r!],
                [0.036, r! * 0.95],
              ],
              V(x!, y!),
            ),
          ),
          pipe(
            [
              V(0.052, 0.1, 0),
              V(0.055, 0.24, 0.02),
              V(0.1, 0.36, 0.05),
              V(0.22, 0.4, 0.09),
              V(0.36, 0.33, 0.12),
              V(0.42, 0.24, 0.13),
            ],
            (u) => 0.018 - 0.009 * u,
            8,
          ),
          rod(V(0.115, -0.85, 0.05), V(0.115, 0.05, 0.05), 0.008, 0.008, 6),
          rod(V(-0.118, -0.7, 0.05), V(-0.118, 0.8, 0.05), 0.008, 0.008, 6),
          ...[-0.8, -0.5, -0.2, 0].map((y) => ball(V(0.115, y, 0.05), 0.016)),
        ),
      ),
      silver,
    ),
    mesh(
      once("bassoon reed", () =>
        merge(rod(V(0.42, 0.24, 0.13), V(0.46, 0.15, 0.135), 0.01, 0.018, 8)),
      ),
      kit.wood(0xd9b06a, 0.7),
    ),
  );
  const press = keys(
    body,
    Array.from(
      { length: 12 },
      (_, i) => [i % 2 ? 0.052 : -0.052, 0.55 - i * 0.125, 0.074] as const,
    ),
    0.036,
    silver,
  );
  return wind(body, 1.12, 0.036, press);
}

/* the brass */

const arc = (
  cx: number,
  cy: number,
  r: number,
  from: number,
  to: number,
  n: number,
  z0 = 0,
  z1 = z0,
  ry = r,
): Vector3[] =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const a = from + (to - from) * t;
    return V(cx + Math.cos(a) * r, cy + Math.sin(a) * ry, z0 + (z1 - z0) * t);
  });
const PI = Math.PI;

/** Three pistons. Which are down is the note's fingering, and that part's right. */
function pistons(
  on: Group,
  at: readonly Vector3[],
  r: number,
  travel: number,
  skin: Material,
  pearl: Material,
): { set(midi: number): void; up(): void; step(dt: number): void } {
  const cap = once(`piston ${r}`, () =>
    merge(
      new CylinderGeometry(r * 0.24, r * 0.24, travel * 2.1, 8).translate(
        0,
        -travel,
        0,
      ),
      new CylinderGeometry(r * 0.72, r * 0.72, r * 0.32, 16),
    ),
  );
  const top = once(`pearl ${r}`, () =>
    merge(
      new CylinderGeometry(r * 0.56, r * 0.56, r * 0.12, 16).translate(
        0,
        r * 0.2,
        0,
      ),
    ),
  );
  const all = at.map((p) => {
    const g = new Group();
    g.add(mesh(cap, skin), mesh(top, pearl));
    g.position.copy(p);
    on.add(g);
    return { g, y: p.y, s: new Spring(0, 0, 1100, 44) };
  });
  const FINGERS = [[], [1], [0], [0, 1], [1, 2], [0, 2], [0, 1, 2]];
  return {
    set: (midi) =>
      all.forEach(
        (v, i) =>
          (v.s.to = FINGERS[(((70 - Math.round(midi)) % 7) + 7) % 7]!.includes(
            i,
          )
            ? 1
            : 0),
      ),
    up: () => all.forEach((v) => (v.s.to = 0)),
    step: (dt) =>
      all.forEach((v) => (v.g.position.y = v.y - v.s.step(dt) * travel)),
  };
}

export function trumpet(kit: Kit): Rig {
  const body = new Group();
  const skin = kit.brass();
  const g = once("trumpet", () => {
    const T = 0.021;
    return merge(
      // Mouth, along the bottom of the top, round the slide and back to the valves.
      pipe(
        [
          V(-0.62, 0.05, 0.05),
          V(-0.2, 0.05, 0.05),
          V(0.36, 0.05, 0.05),
          ...arc(0.4, -0.055, 0.105, PI / 2, -PI / 2, 7, 0.05),
          V(0.36, -0.16, 0.05),
          V(0.12, -0.16, 0.03),
        ],
        T,
      ),
      // Out of the valves, round the back, and away to the bell.
      pipe(
        [
          V(-0.12, -0.12, -0.01),
          V(-0.4, -0.12, -0.02),
          ...arc(-0.42, -0.02, 0.1, -PI / 2, (-PI * 3) / 2, 7, -0.02),
          V(-0.38, 0.08, -0.02),
          V(0.1, 0.08, -0.02),
          V(0.32, 0.08, -0.02),
        ],
        (u) => T + 0.012 * u,
      ),
      bell(V(0.31, 0.08, -0.02), V(1, 0), 0.033, 0.2, 0.46, 4.2),
      turned(
        [
          [0, 0.012],
          [0.05, 0.016],
          [0.09, 0.036],
          [0.11, 0.042],
          [0.112, 0.03],
        ],
        V(-0.62, 0.05, 0.05),
        V(-1, 0),
      ),
      ...[-0.1, 0, 0.1].flatMap((x) => [
        turned(
          [
            [0, 0.03],
            [0.004, 0.047],
            [0.04, 0.047],
            [0.045, 0.041],
            [0.3, 0.041],
            [0.305, 0.047],
            [0.345, 0.047],
            [0.35, 0.02],
          ],
          V(x, -0.22, 0.012),
        ),
        ball(V(x, -0.235, 0.012), 0.016),
      ]),
      ...arcPipe([V(0.13, -0.05, 0.03), V(0.26, -0.05, 0.05)], 0.016),
      rod(V(-0.3, 0.05, 0.05), V(-0.3, -0.12, -0.02), 0.009, 0.009, 6),
      rod(V(0.24, 0.05, 0.05), V(0.24, -0.16, 0.05), 0.009, 0.009, 6),
      pipe(arc(0.2, 0.13, 0.035, 0, PI * 2, 10, 0.02), 0.007, 6),
    );
  });
  body.add(mesh(g, skin));
  const v = pistons(
    body,
    [-0.1, 0, 0.1].map((x) => V(x, 0.225, 0.012)),
    0.04,
    0.062,
    skin,
    kit.matte(0xf4efe6),
  );
  return {
    body,
    reach: 0.72,
    hit: (n) => v.set(n.midi),
    rest: v.up,
    step: v.step,
  };
}
const arcPipe = (pts: Vector3[], r: number): BufferGeometry[] => [
  pipe(pts, r, 8),
  ball(pts[pts.length - 1]!, r),
];

export function trombone(kit: Kit): Rig {
  const body = new Group();
  const skin = kit.brass(0xe3b055);
  const T = 0.02;
  body.add(
    mesh(
      once("trombone", () =>
        merge(
          rod(V(-0.55, 0.11, 0), V(0.72, 0.11, 0), T * 0.8),
          rod(V(-0.55, -0.11, 0), V(0.72, -0.11, 0), T * 0.8),
          rod(V(-0.42, 0.11, 0), V(-0.42, -0.11, 0), T * 0.7),
          turned(
            [
              [0, 0.014],
              [0.06, 0.018],
              [0.11, 0.046],
              [0.135, 0.052],
              [0.138, 0.036],
            ],
            V(-0.55, 0.11, 0),
            V(-1, 0),
          ),
          // Over the shoulder and forward again, off to the side of the slide.
          pipe(
            [
              V(-0.55, -0.11, 0),
              V(-0.72, -0.11, 0.05),
              V(-1.05, -0.1, 0.14),
              ...arc(-1.1, 0.06, 0.17, -PI / 2, (-PI * 3) / 2, 9, 0.15, 0.2),
              V(-1, 0.23, 0.2),
              V(-0.4, 0.23, 0.2),
              V(-0.18, 0.23, 0.2),
            ],
            (u) => T + 0.02 * u,
          ),
          rod(V(-0.68, -0.11, 0.04), V(-0.68, 0.23, 0.2), 0.012, 0.012, 8),
          bell(V(-0.2, 0.23, 0.2), V(1, 0), 0.041, 0.3, 0.62, 3.8),
        ),
      ),
      skin,
    ),
  );
  const slide = new Group();
  slide.add(
    mesh(
      once("slide", () =>
        merge(
          rod(V(-0.38, 0.11, 0), V(0.86, 0.11, 0), T * 1.15),
          rod(V(-0.38, -0.11, 0), V(0.86, -0.11, 0), T * 1.15),
          pipe(
            [
              V(0.85, 0.11, 0),
              ...arc(0.88, 0, 0.11, PI / 2, -PI / 2, 7),
              V(0.85, -0.11, 0),
            ],
            T * 1.15,
          ),
          rod(V(-0.32, 0.11, 0), V(-0.32, -0.11, 0), T * 0.7),
          ball(V(1.0, 0, 0), 0.016),
        ),
      ),
      kit.silver(0xf0e2c0),
    ),
  );
  body.add(slide);
  const out = new Spring(0, 0, 130, 17);
  return {
    body,
    reach: 1.15,
    // First position is all the way in, seventh is as far as an arm goes.
    hit: (n) => void (out.to = ((((58 - Math.round(n.midi)) % 7) + 7) % 7) / 6),
    rest: () => void (out.to = 0),
    step: (dt) => void (slide.position.x = Math.max(0, out.step(dt)) * 0.72),
  };
}

export function horn(kit: Kit): Rig {
  const body = new Group();
  const skin = kit.brass(0xdf9f3e);
  body.add(
    mesh(
      once("horn", () =>
        merge(
          // One and a half times round, getting wider, then out and down.
          pipe(
            [
              ...arc(0, 0, 0.44, PI * 0.95, PI * -1.98, 40, 0.03, -0.07),
              V(0.45, -0.16, -0.07),
              V(0.49, -0.3, -0.05),
              V(0.56, -0.41, 0),
            ],
            (u) => 0.022 + 0.048 * u * u * u,
            14,
          ),
          bell(V(0.55, -0.4, -0.005), V(0.62, -0.62, 0.5), 0.069, 0.38, 0.4, 3),
          pipe(
            [
              V(-0.74, 0.47, 0.1),
              V(-0.55, 0.42, 0.09),
              V(-0.28, 0.35, 0.08),
              V(0.04, 0.33, 0.07),
              V(0.28, 0.16, 0.05),
              V(0.24, -0.08, 0.05),
              V(0.05, -0.12, 0.05),
            ],
            (u) => 0.013 + 0.007 * u,
          ),
          turned(
            [
              [0, 0.013],
              [0.06, 0.016],
              [0.11, 0.032],
              [0.125, 0.035],
              [0.127, 0.024],
            ],
            V(-0.74, 0.47, 0.1),
            V(-0.95, 0.24, 0.03),
          ),
          pipe(
            arc(-0.02, -0.02, 0.27, PI * 0.2, PI * 1.75, 16, 0.06, 0.02),
            0.02,
          ),
          pipe(
            arc(0.02, -0.04, 0.17, PI * 0.6, PI * 2.1, 14, 0.08, 0.03),
            0.02,
          ),
          pipe(
            [
              V(-0.12, -0.05, 0.05),
              V(-0.16, -0.24, 0.06),
              V(-0.08, -0.3, 0.06),
              V(-0.02, -0.22, 0.05),
              V(-0.02, -0.05, 0.05),
            ],
            0.018,
          ),
          ...[-0.13, 0, 0.13].map((x) =>
            turned(
              [
                [0, 0.03],
                [0.004, 0.058],
                [0.06, 0.058],
                [0.066, 0.05],
                [0.09, 0.05],
                [0.094, 0.02],
              ],
              V(x, 0.02, 0.02),
              V(0, 0, 1),
            ),
          ),
        ),
      ),
      skin,
    ),
  );
  // Paddles instead of pistons.
  const paddle = once("paddle", () =>
    merge(
      block(V(0, 0.1, 0), 0.058, 0.13, 0.012),
      rod(V(0, 0.05, 0), V(0, -0.06, -0.02), 0.008, 0.008, 6),
    ),
  );
  const silver = kit.silver();
  const all = [-0.13, 0, 0.13].map((x) => {
    const m = new Mesh(paddle, silver);
    m.position.set(x, 0.14, 0.1);
    body.add(m);
    return { m, s: new Spring(0, 0, 900, 40) };
  });
  body.rotation.order = "YXZ";
  const DOWN = [[], [1], [0], [0, 1], [1, 2], [0, 2], [0, 1, 2]];
  return {
    body,
    reach: 0.95,
    hit: (n) =>
      all.forEach(
        (v, i) =>
          (v.s.to = DOWN[(((65 - Math.round(n.midi)) % 7) + 7) % 7]!.includes(i)
            ? 1
            : 0),
      ),
    rest: () => all.forEach((v) => (v.s.to = 0)),
    step: (dt) => all.forEach((v) => (v.m.rotation.x = -0.55 * v.s.step(dt))),
  };
}

export function tuba(kit: Kit): Rig {
  const body = new Group();
  const skin = kit.brass(0xe6ad50);
  const oval = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    a: number,
    b: number,
    n: number,
    z0: number,
    z1: number,
  ): Vector3[] => arc(x, y, rx, a, b, n, z0, z1, ry);
  body.add(
    mesh(
      once("tuba", () =>
        merge(
          pipe(
            [
              V(0.33, 0.42, 0.02),
              V(0.37, 0.1, 0.02),
              V(0.36, -0.45, 0),
              ...oval(0.06, -0.62, 0.31, 0.4, 0, -PI, 13, 0, -0.02),
              V(-0.27, -0.3, -0.03),
              V(-0.27, 0.12, -0.03),
              V(-0.26, 0.36, -0.03),
            ],
            (u) => 0.06 + 0.1 * u * u,
            18,
          ),
          bell(V(-0.26, 0.34, -0.03), V(0.02, 1), 0.158, 0.52, 0.78, 2.6),
          pipe(
            [
              V(0.33, 0.42, 0.02),
              ...oval(0.19, 0.42, 0.14, 0.16, 0, PI, 9, 0.02, 0.06),
              V(0.05, 0.1, 0.08),
              V(0.05, -0.36, 0.1),
              ...oval(0.17, -0.42, 0.12, 0.14, PI, PI * 2, 8, 0.1, 0.08),
              V(0.29, -0.1, 0.09),
              V(0.28, 0.12, 0.1),
            ],
            (u) => 0.055 - 0.022 * u,
            12,
          ),
          pipe(
            [
              V(-0.1, 0.06, 0.15),
              V(-0.12, -0.3, 0.15),
              ...oval(-0.02, -0.38, 0.1, 0.12, PI, PI * 2, 7, 0.15, 0.13),
              V(0.09, 0, 0.14),
            ],
            0.032,
          ),
          pipe(
            [
              V(-0.5, 0.58, 0.3),
              V(-0.42, 0.55, 0.26),
              V(-0.22, 0.42, 0.2),
              V(-0.06, 0.24, 0.17),
            ],
            (u) => 0.018 + 0.012 * u,
          ),
          turned(
            [
              [0, 0.018],
              [0.05, 0.022],
              [0.12, 0.056],
              [0.15, 0.064],
              [0.154, 0.045],
            ],
            V(-0.5, 0.58, 0.3),
            V(-0.9, 0.3, 0.35),
          ),
          ...[-0.12, -0.01, 0.1, 0.21].map((x) =>
            turned(
              [
                [0, 0.03],
                [0.004, 0.056],
                [0.05, 0.056],
                [0.055, 0.049],
                [0.3, 0.049],
                [0.305, 0.056],
                [0.35, 0.056],
                [0.355, 0.02],
              ],
              V(x, -0.08, 0.17),
            ),
          ),
        ),
      ),
      skin,
    ),
  );
  const v = pistons(
    body,
    [-0.12, -0.01, 0.1].map((x) => V(x, 0.375, 0.17)),
    0.05,
    0.075,
    skin,
    kit.matte(0xf4efe6),
  );
  body.position.y = 0;
  return {
    body,
    reach: 1.15,
    hit: (n) => v.set(n.midi),
    rest: v.up,
    step: v.step,
  };
}
