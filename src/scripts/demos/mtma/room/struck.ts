import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  type Material,
} from "three";
import {
  ball,
  block,
  merge,
  mesh,
  once,
  painted,
  pipe,
  rod,
  Spring,
  turned,
  V,
  type Hit,
  type Kit,
  type Rig,
} from "./kit";

/** A stick with something soft or hard on the end, and nobody holding the other end. It swings from its handle. */
class Mallet {
  readonly swing = new Group();
  private readonly fall = new Spring(1, 1, 420, 26);
  private readonly go = {
    x: new Spring(0, 0, 150, 20),
    z: new Spring(0, 0, 150, 20),
  };
  private wait = 0;
  constructor(
    on: Object3D,
    long: number,
    head: number,
    stick: Material,
    felt: Material,
    private readonly y: number,
  ) {
    this.swing.add(
      mesh(
        once(`stick ${long}`, () =>
          merge(rod(V(0, 0, 0), V(0, 0, long), 0.011, 0.016, 8)),
        ),
        stick,
      ),
      mesh(
        once(`head ${head}`, () => merge(ball(V(0, 0, 0), head, 1, 0.92, 1))),
        felt,
      ),
    );
    on.add(this.swing);
  }
  /** Down on (x, z), now. */
  hit(x: number, z: number, vel: number): void {
    // Straight there: it was on its way before you heard it.
    this.go.x.to = this.go.x.x = x;
    this.go.z.to = this.go.z.x = z;
    this.fall.x = 0;
    this.fall.v = 5 + 7 * vel;
    this.fall.to = 1;
    this.wait = 0.9;
  }
  step(dt: number): void {
    this.wait -= dt;
    if (this.wait < 0) this.fall.to = 1.35;
    const up = Math.max(0, this.fall.step(dt));
    this.swing.position.set(
      this.go.x.step(dt),
      this.y + up * 0.3,
      this.go.z.step(dt) + up * 0.06,
    );
    this.swing.rotation.x = -0.34 + up * 0.55;
  }
}

export function timpani(kit: Kit): Rig {
  const body = new Group();
  const copper = kit.copper(),
    iron = kit.silver(0xaab0b6);
  const skin = kit.skin({
    map: painted("skin", 256, 256, (c) => {
      const g = c.createRadialGradient(128, 128, 20, 128, 128, 128);
      g.addColorStop(0, "#efe6d2");
      g.addColorStop(0.8, "#d8caae");
      g.addColorStop(1, "#9b8a6c");
      c.fillStyle = g;
      c.fillRect(0, 0, 256, 256);
    }),
    roughness: 0.6,
  });
  const drums = [
    { x: -0.5, r: 0.46 },
    { x: 0.48, r: 0.38 },
  ].map(({ x, r }) => {
    const g = new Group();
    g.position.x = x;
    g.add(
      mesh(
        once(`bowl ${r}`, () =>
          turned(
            [
              [-r * 1.05, 0.0],
              [-r * 1.03, r * 0.22],
              [-r * 0.86, r * 0.6],
              [-r * 0.52, r * 0.88],
              [-r * 0.16, r * 0.985],
              [0, r],
            ],
            V(0, 0),
            V(0, 1),
            44,
          ),
        ),
        copper,
      ),
      mesh(
        once(`hoop ${r}`, () =>
          merge(
            turned(
              [
                [-0.045, r],
                [-0.045, r * 1.055],
                [0.012, r * 1.055],
                [0.016, r * 1.02],
                [0.006, r],
              ],
              V(0, 0),
              V(0, 1),
              44,
            ),
            ...Array.from({ length: 8 }, (_, i) => {
              const a = (i / 8) * Math.PI * 2,
                c = Math.cos(a) * r * 1.08,
                s = Math.sin(a) * r * 1.08;
              return merge(
                rod(V(c, 0.02, s), V(c, -r * 0.5, s), 0.011, 0.011, 6),
                block(V(c, 0.03, s), 0.045, 0.02, 0.045),
              );
            }),
            ...[0.6, 2.7, 4.8].map((a) =>
              pipe(
                [
                  V(Math.cos(a) * r * 1.02, -r * 0.4, Math.sin(a) * r * 1.02),
                  V(Math.cos(a) * r * 0.86, -r * 1.0, Math.sin(a) * r * 0.86),
                  V(Math.cos(a) * r * 0.62, -r * 1.35, Math.sin(a) * r * 0.62),
                ],
                0.018,
                8,
              ),
            ),
          ),
        ),
        iron,
      ),
    );
    const head = mesh(
      once(`head skin ${r}`, () =>
        merge(new CylinderGeometry(r * 1.0, r * 1.0, 0.012, 44)),
      ),
      skin,
    );
    head.position.y = 0.01;
    g.add(head);
    body.add(g);
    return { g, r, x, dip: new Spring(0, 0, 900, 14) };
  });
  const felt = kit.matte(0xf1e8d6),
    wood = kit.wood(0xb98246);
  const mallets = [0, 1].map(
    () => new Mallet(body, 0.75, 0.052, wood, felt, 0.05),
  );
  let hand = 0;
  let roll = 0;
  let next = 0;
  let last: Hit | null = null;
  const strike = (n: Hit): void => {
    const d = drums[n.midi < 45.5 ? 0 : 1]!;
    hand = 1 - hand;
    mallets[hand]!.hit(d.x + (hand ? 0.09 : -0.09), d.r * 0.42, n.vel);
    d.dip.v -= 0.9 * (0.4 + n.vel);
  };
  return {
    body,
    reach: 1.1,
    hit(n) {
      last = n;
      roll = n.art === "roll" ? n.hold : 0;
      next = 0;
      if (!roll) strike(n);
    },
    step(dt) {
      if (roll > 0 && last) {
        roll -= dt;
        next -= dt;
        if (next <= 0) {
          strike(last);
          next = 0.062;
        }
      }
      for (const m of mallets) m.step(dt);
      for (const d of drums) d.g.position.y = d.dip.step(dt) * 0.6;
    },
  };
}

export function cymbal(kit: Kit): Rig {
  const body = new Group();
  const plate = new Group();
  const brass = kit.skin({
    color: 0xe2b04e,
    metalness: 1,
    roughness: 0.3,
    side: 2,
    bumpScale: 0.3,
    bumpMap: painted("grooves", 8, 512, (c) => {
      for (let y = 0; y < 512; y++) {
        const v = 128 + Math.sin(y * 1.9) * 60 + Math.sin(y * 0.37) * 40;
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(0, y, 8, 1);
      }
    }),
  });
  plate.add(
    mesh(
      once("cymbal", () =>
        turned(
          [
            [0.1, 0],
            [0.098, 0.04],
            [0.07, 0.1],
            [0.045, 0.13],
            [0.03, 0.3],
            [0, 0.62],
            [-0.006, 0.62],
            [0.022, 0.3],
            [0.036, 0.13],
          ],
          V(0, 0),
          V(0, 1),
          64,
        ),
      ),
      brass,
    ),
  );
  body.add(
    plate,
    mesh(
      once("cymbal post", () =>
        merge(
          rod(V(0, -0.5, 0), V(0, 0.16, 0), 0.014, 0.012, 8),
          ball(V(0, 0.17, 0), 0.026),
        ),
      ),
      kit.silver(),
    ),
  );
  const mallet = new Mallet(
    body,
    0.7,
    0.06,
    kit.wood(0xb98246),
    kit.matte(0x7a1f1a),
    0.03,
  );
  const rx = new Spring(0.12, 0.12, 46, 1.5),
    rz = new Spring(0, 0, 40, 1.4);
  let swell = 0,
    next = 0;
  return {
    body,
    reach: 0.75,
    hit(n) {
      if (n.art === "swell") {
        swell = Math.min(2.6, n.hold);
        next = 0;
        return;
      }
      mallet.hit(0.12, 0.5, n.vel);
      rx.v += 3 * n.vel;
      rz.v += 1.6 * n.vel;
    },
    step(dt) {
      if (swell > 0) {
        swell -= dt;
        next -= dt;
        if (next <= 0) {
          mallet.hit(0.1 * Math.sin(swell * 40), 0.52, 0.2);
          rx.v += 0.4;
          next = 0.07;
        }
      }
      mallet.step(dt);
      plate.rotation.set(rx.step(dt), 0, rz.step(dt));
    },
  };
}

export function glock(kit: Kit): Rig {
  const body = new Group();
  const N = 15;
  const bars = Array.from({ length: N }, (_, i) => {
    const m = new Mesh(
      once(`bar ${i}`, () =>
        merge(new BoxGeometry(0.068, 0.018, 0.62 - i * 0.02)),
      ),
      steel(kit),
    );
    m.position.set((i - (N - 1) / 2) * 0.082, 0, 0);
    body.add(m);
    return { m, s: new Spring(0, 0, 700, 13) };
  });
  body.add(
    mesh(
      once("glock frame", () =>
        merge(
          pipe([V(-0.68, -0.05, 0.2), V(0.66, -0.05, 0.11)], 0.018, 8),
          pipe([V(-0.68, -0.05, -0.2), V(0.66, -0.05, -0.11)], 0.018, 8),
          block(V(-0.69, -0.03, 0), 0.03, 0.08, 0.66),
          block(V(0.68, -0.03, 0), 0.03, 0.08, 0.38),
        ),
      ),
      kit.wood(0x3a1a0c),
    ),
  );
  const mallets = [0, 1].map(
    () =>
      new Mallet(
        body,
        0.55,
        0.026,
        kit.wood(0xc79a5b),
        kit.silver(0xf0d9a0),
        0.03,
      ),
  );
  let hand = 0;
  return {
    body,
    reach: 0.72,
    hit(n) {
      const i = Math.max(
        0,
        Math.min(N - 1, Math.round(((n.midi - 79) / 24) * (N - 1))),
      );
      hand = 1 - hand;
      mallets[hand]!.hit(bars[i]!.m.position.x, 0.05, n.vel);
      bars[i]!.s.v -= 2;
    },
    step(dt) {
      for (const b of bars) b.m.position.y = b.s.step(dt) * 0.3;
      for (const m of mallets) m.step(dt);
    },
  };
}
const steels = new WeakMap<Kit, Material>();
function steel(kit: Kit): Material {
  if (!steels.has(kit))
    steels.set(
      kit,
      kit.skin({ color: 0xd5dbe4, metalness: 0.75, roughness: 0.34 }),
    );
  return steels.get(kit)!;
}

export function harp(kit: Kit): Rig {
  const body = new Group();
  const gold = kit.brass(0xd9a441),
    wood = kit.wood(0x6a2a10, 0.4);
  // The neck's curve, and the box the strings go down to.
  const N = 34;
  const neck = (t: number): [number, number] => [
    -0.62 + t * 1.2,
    1.16 -
      0.34 * Math.sin(Math.PI * Math.min(1, t * 1.06)) * (1 - 0.25 * t) -
      0.12 * t,
  ];
  const foot = (t: number): [number, number] => [
    -0.5 + t * 1.12,
    -1.12 + t * 1.74,
  ];
  body.add(
    mesh(
      once("harp gold", () =>
        merge(
          turned(
            [
              [-1.2, 0.12],
              [-1.12, 0.12],
              [-1.08, 0.08],
              [-1.0, 0.09],
              [-0.95, 0.058],
              [0.85, 0.05],
              [0.9, 0.075],
              [0.98, 0.062],
              [1.06, 0.1],
              [1.2, 0.115],
              [1.24, 0.07],
              [1.27, 0],
            ],
            V(-0.66, 0),
            V(0, 1),
            20,
          ),
          ...Array.from({ length: 9 }, (_, i) =>
            ball(
              V(
                -0.66 + Math.cos((i / 9) * 6.283) * 0.1,
                1.2,
                Math.sin((i / 9) * 6.283) * 0.1,
              ),
              0.022,
            ),
          ),
          turned(
            [
              [-1.3, 0],
              [-1.3, 0.24],
              [-1.24, 0.25],
              [-1.2, 0.2],
              [-1.17, 0],
            ],
            V(-0.58, 0),
            V(0, 1),
            28,
          ).scale(1, 1, 0.8),
        ),
      ),
      gold,
    ),
    mesh(
      once("harp wood", () =>
        merge(
          pipe(
            Array.from({ length: 13 }, (_, i) => {
              const [x, y] = neck(i / 12);
              return V(x, y + 0.05, 0);
            }),
            (u) => 0.05 + 0.018 * Math.sin(Math.PI * u),
            12,
          ).scale(1, 1, 0.8),
          pipe(
            [
              V(-0.56, -1.2, 0),
              V(0.04, -0.27, 0),
              V(0.68, 0.72, 0),
              V(0.7, 0.92, 0),
              V(0.6, 0.99, 0),
            ],
            (u) => (u < 0.8 ? 0.15 - 0.1 * u : 0.06),
            16,
          ),
          ball(V(0.58, 1.09, 0), 0.07, 1, 1, 0.8),
          ball(V(0.6, 1.02, 0), 0.07, 1, 1, 0.9),
        ),
      ),
      wood,
    ),
  );
  // A string is a thin box, so it can be told to blur.
  const strings = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    kit.skin({ color: 0xffffff, roughness: 0.5, emissive: 0x000000 }),
    N,
  );
  const glow = new InstancedMesh(
    new BoxGeometry(1, 1, 0.2),
    new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
    N,
  );
  const at = Array.from({ length: N }, (_, i) => {
    const t = 0.04 + (i / (N - 1)) * 0.9;
    const [x0, y0] = foot(t),
      [x1, y1] = neck(t);
    const a = V(x0 - 0.02, y0 + 0.1),
      b = V(x1, y1);
    const d = b.clone().sub(a);
    return {
      mid: a.clone().lerp(b, 0.5),
      q: new Quaternion().setFromUnitVectors(V(0, 1), d.clone().normalize()),
      long: d.length(),
      ring: 0,
    };
  });
  const m = new Matrix4();
  at.forEach((s, i) => {
    strings.setMatrixAt(i, m.compose(s.mid, s.q, V(0.006, s.long, 0.006)));
    strings.setColorAt(
      i,
      new Color(i % 7 === 0 ? 0xd2402c : i % 7 === 3 ? 0x303a55 : 0xe9dcc0),
    );
    glow.setMatrixAt(i, m.compose(s.mid, s.q, V(0, 0, 0)));
  });
  glow.frustumCulled = strings.frustumCulled = false;
  body.add(strings, glow);
  body.scale.setScalar(1.05);
  return {
    body,
    reach: 1.4,
    hit(n) {
      // Low ones are the long ones, next to the column.
      const i = Math.max(
        0,
        Math.min(N - 1, Math.round(((n.midi - 36) / 56) * (N - 1))),
      );
      at[i]!.ring = 0.5 + 0.5 * n.vel;
    },
    step(dt, t) {
      let some = false;
      at.forEach((s, i) => {
        if (s.ring <= 0) return;
        some = true;
        s.ring *= Math.exp(-dt * 2.6);
        if (s.ring < 0.02) s.ring = 0;
        glow.setMatrixAt(
          i,
          m.compose(
            V(s.mid.x + Math.sin(t * 70 + i) * 0.006 * s.ring, s.mid.y, 0.004),
            s.q,
            V(0.008 + 0.034 * s.ring, s.ring ? s.long : 0, 0.02),
          ),
        );
      });
      if (some) glow.instanceMatrix.needsUpdate = true;
    },
  };
}
