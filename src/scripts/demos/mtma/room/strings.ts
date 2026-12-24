import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Texture,
  type Vector3,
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
  V,
  wedge,
  type Hit,
  type Kit,
  type Rig,
} from "./kit";

interface Make {
  /** Length of the body in the room, and everything else in lengths of the body. */
  readonly body: number;
  readonly deep: number;
  readonly bow: number;
  readonly open: readonly number[];
  readonly pin: number;
  readonly slope: number;
  readonly dark: readonly [string, string, string];
}

const MAKES: Record<string, Make> = {
  violins: {
    body: 0.86,
    deep: 0.1,
    bow: 2,
    open: [55, 62, 69, 76],
    pin: 0,
    slope: 0,
    dark: ["#d98a35", "#a4491a", "#3f1207"],
  },
  violas: {
    body: 0.98,
    deep: 0.105,
    bow: 1.8,
    open: [48, 55, 62, 69],
    pin: 0,
    slope: 0,
    dark: ["#c9742c", "#8a3514", "#320d06"],
  },
  celli: {
    body: 1.5,
    deep: 0.17,
    bow: 1.12,
    open: [36, 43, 50, 57],
    pin: 0.3,
    slope: 0,
    dark: ["#cf7c30", "#933c17", "#350f07"],
  },
  basses: {
    body: 1.95,
    deep: 0.2,
    bow: 0.8,
    open: [28, 33, 38, 43],
    pin: 0.2,
    slope: 1,
    dark: ["#b5682a", "#6f2c12", "#240a05"],
  },
};

/** Half the outline of a body one long, from the neck round to the button. */
function outline(slope: number): [number, number][] {
  const run = (pts: [number, number][], n: number): [number, number][] => {
    const c = new CatmullRomCurve3(
      pts.map(([x, y]) => V(x, y)),
      false,
      "centripetal",
    );
    return c.getSpacedPoints(n).map((p) => [p.x, p.y]);
  };
  const s = slope;
  const top = run(
    [
      [0, 0.5],
      [0.05, 0.497 - 0.01 * s],
      [0.15 - 0.07 * s, 0.482 - 0.03 * s],
      [0.223 - 0.055 * s, 0.415 - 0.02 * s],
      [0.238 - 0.01 * s, 0.33 - 0.03 * s],
      [0.222, 0.24],
      [0.208, 0.19],
      [0.226, 0.158],
    ],
    26,
  );
  const waist = run(
    [
      [0.226, 0.158],
      [0.182, 0.118],
      [0.16, 0.05],
      [0.158, -0.01],
      [0.176, -0.075],
      [0.246, -0.122],
    ],
    18,
  );
  const low = run(
    [
      [0.246, -0.122],
      [0.243, -0.155],
      [0.272, -0.215],
      [0.293, -0.3],
      [0.272, -0.4],
      [0.19, -0.472],
      [0.07, -0.498],
      [0, -0.5],
    ],
    28,
  );
  return [...top, ...waist.slice(1), ...low.slice(1)];
}

const whole = (slope: number): [number, number][] =>
  once(`outline ${slope}`, () => {
    const half = outline(slope);
    return [
      ...half,
      ...half
        .slice(1, -1)
        .reverse()
        .map(([x, y]): [number, number] => [-x, y]),
    ];
  });

/** A carved plate: flat at the edge, and swelling to `arch` along the middle. */
export function plate(
  edge: readonly [number, number][],
  z: number,
  arch: number,
): BufferGeometry {
  const RINGS = 9;
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const r = 1 - Math.pow(i / RINGS, 0.8);
    const t = Math.min(1, (1 - r) / 0.8);
    const up = arch * (1 - Math.cos(Math.PI * t)) * 0.5;
    for (const [x, y] of edge) {
      const sy = y * 0.62;
      const px = x * r,
        py = sy + (y - sy) * r;
      at.push(px, py, z + up);
      uv.push(px / 0.7 + 0.5, py / 1.1 + 0.5);
    }
  }
  const n = edge.length;
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < n; j++) {
      const a = i * n + j,
        b = i * n + ((j + 1) % n);
      if (arch > 0) index.push(a, a + n, b, b, a + n, b + n);
      else index.push(a, b, a + n, b, b + n, a + n);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Round the side, from `z0` to `z1`. */
export function wall(
  edge: readonly [number, number][],
  z0: number,
  z1: number,
  inset: number,
): BufferGeometry {
  const at: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const n = edge.length;
  const corner = (j: number, z: number): void => {
    const [x, y] = edge[j % n]!;
    const [ax, ay] = edge[(j + n - 1) % n]!;
    const [bx, by] = edge[(j + 1) % n]!;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    // Clockwise, so out is to the left of along.
    const nx = -(by - ay) / l,
      ny = (bx - ax) / l;
    at.push(x - nx * inset, y - ny * inset, z);
    nor.push(nx, ny, 0);
    uv.push(0.06 + (j / n) * 0.1, 0.5);
  };
  for (let j = 0; j < n; j++) {
    corner(j, z0);
    corner(j, z1);
    corner(j + 1, z0);
    corner(j + 1, z0);
    corner(j, z1);
    corner(j + 1, z1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  return g;
}

/** Spruce on the front with the holes cut in it, flamed maple on the back. */
function face(who: string, m: Make, back: boolean): Texture {
  const W = 700,
    H = 1100;
  return painted(`${who} ${back}`, W, H, (c) => {
    const px = (x: number): number => (x / 0.7 + 0.5) * W;
    const py = (y: number): number => (0.5 - y / 1.1) * H;
    const [light, mid, dark] = m.dark;
    c.fillStyle = mid;
    c.fillRect(0, 0, W, H);
    for (const y of [0.27, -0.26]) {
      const g = c.createRadialGradient(
        px(0),
        py(y),
        10,
        px(0),
        py(y),
        W * 0.52,
      );
      g.addColorStop(0, light);
      g.addColorStop(0.62, `${mid}cc`);
      g.addColorStop(1, `${mid}00`);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    if (back) {
      for (let i = 0; i < 90; i++) {
        c.fillStyle = i % 2 ? "rgba(255,190,110,.10)" : "rgba(40,10,0,.12)";
        const y = (i / 90) * H;
        c.beginPath();
        c.moveTo(0, y);
        c.quadraticCurveTo(W / 4, y + 26, W / 2, y + 4);
        c.quadraticCurveTo((W * 3) / 4, y - 22, W, y + 10);
        c.lineTo(W, y + 12);
        c.lineTo(0, y + 12);
        c.fill();
      }
    } else {
      for (let x = 0; x < W; x += 5) {
        c.fillStyle = `rgba(50,16,2,${0.05 + 0.09 * Math.abs((Math.sin(x * 12.9898) * 43758.5) % 1)})`;
        c.fillRect(x, 0, 1.6, H);
      }
    }
    // Darker to the edge, and the inlaid line that goes round it.
    const edge = whole(m.slope);
    const trace = (k: number): void => {
      c.beginPath();
      edge.forEach(([x, y], i) =>
        i
          ? c.lineTo(px(x * k), py(y * (1 - (1 - k) * 0.6)))
          : c.moveTo(px(x * k), py(y * (1 - (1 - k) * 0.6))),
      );
      c.closePath();
    };
    for (let i = 0; i < 10; i++) {
      trace(1 - i * 0.012);
      c.strokeStyle = dark;
      c.globalAlpha = 0.11;
      c.lineWidth = 26 - i * 2;
      c.stroke();
    }
    c.globalAlpha = 1;
    trace(0.935);
    c.strokeStyle = "#1a0703";
    c.lineWidth = 3.4;
    c.stroke();
    if (back) return;
    for (const s of [-1, 1]) {
      c.fillStyle = c.strokeStyle = "#050201";
      c.lineCap = "round";
      const X = (x: number): number => px(s * x);
      c.beginPath();
      c.arc(X(0.072), py(0.082), 9, 0, 7);
      c.arc(X(0.148), py(-0.118), 12, 0, 7);
      c.fill();
      // Thin at both ends and fat in the middle.
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const b = (p0: number, p1: number, p2: number, p3: number): number =>
          (1 - t) ** 3 * p0 +
          3 * (1 - t) ** 2 * t * p1 +
          3 * (1 - t) * t * t * p2 +
          t ** 3 * p3;
        c.beginPath();
        c.arc(
          X(b(0.078, 0.145, 0.066, 0.142)),
          py(b(0.098, 0.1, -0.13, -0.135)),
          2.2 + 5.2 * Math.sin(Math.PI * t),
          0,
          7,
        );
        c.fill();
      }
    }
  });
}

const BRIDGE = -0.045;

/** Violin, viola, cello, bass: one drawing, four sizes. */
export function strung(who: string, kit: Kit): Rig {
  const m = MAKES[who]!;
  const h = m.deep / 2;
  const arch = 0.052;
  const top = h + arch;
  const high = top + 0.085;
  const edge = whole(m.slope);

  const shapes = once(`strung ${who}`, () => {
    const scroll: Vector3[] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const a = -0.5 * Math.PI + t * Math.PI * 4.3;
      const r = 0.062 * (1 - t) + 0.008;
      scroll.push(V(0, 1.105 + Math.sin(a) * r, h - 0.012 + Math.cos(a) * r));
    }
    const pegs: BufferGeometry[] = [];
    [0.91, 0.95, 0.99, 1.03].forEach((y, i) => {
      const s = i % 2 ? 1 : -1;
      pegs.push(
        rod(V(-s * 0.035, y, h), V(s * 0.095, y, h), 0.0085, 0.0095, 8),
        ball(V(s * 0.108, y, h), 0.021, 0.8, 1.15, 0.45),
      );
    });
    const lines: BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.024;
      lines.push(
        rod(
          V(x * 0.55, 0.875, h + 0.052),
          V(x, BRIDGE, high + 0.004 - x * x * 6),
          0.0036,
          0.0036,
          5,
        ),
        rod(
          V(x, BRIDGE, high + 0.004 - x * x * 6),
          V(x * 0.75, -0.15, top + 0.055),
          0.0034,
          0.0034,
          5,
        ),
      );
    }
    return {
      front: merge(plate(edge, h, arch)),
      back: merge(plate(edge, -h, -arch * 0.8)),
      side: merge(
        wall(edge, -h, h, 0.016),
        wall(edge, h - 0.006, h + 0.012, 0),
        wall(edge, -h - 0.01, -h + 0.006, 0),
      ),
      neck: merge(
        wedge(0.45, 0.9, [0.082, 0.075], [0.06, 0.05], h - 0.005, h + 0.005),
        wedge(0.88, 1.07, [0.064, 0.06], [0.046, 0.06], h + 0.004, h - 0.012),
        pipe(scroll, (u) => 0.026 - 0.012 * u, 10).scale(1.55, 1, 1),
      ),
      black: merge(
        wedge(
          0.13,
          0.885,
          [0.108, 0.024],
          [0.064, 0.022],
          top + 0.052,
          h + 0.038,
        ),
        wedge(
          -0.46,
          -0.13,
          [0.05, 0.018],
          [0.1, 0.022],
          h + 0.035,
          top + 0.045,
        ),
        ...pegs,
        ball(V(0, -0.505, 0), 0.016),
        ...(m.pin
          ? []
          : [ball(V(-0.11, -0.4, top + 0.012), 0.075, 1, 0.75, 0.28)]),
      ),
      bridge: merge(
        wedge(0, high - top + 0.01, [0.125, 0.026], [0.096, 0.012])
          .rotateX(Math.PI / 2)
          .translate(0, BRIDGE, top - 0.01),
      ),
      metal: merge(
        ...lines,
        ...(m.pin
          ? [rod(V(0, -0.5, 0), V(0, -0.5 - m.pin, 0), 0.009, 0.009, 8)]
          : []),
      ),
      stick: merge(
        pipe(
          Array.from({ length: 9 }, (_, i) =>
            V(
              (i / 8 - 0.5) * m.bow,
              0,
              0.085 - 0.032 * Math.sin((Math.PI * i) / 8),
            ),
          ),
          (u) => 0.0125 - 0.004 * u,
          8,
        ),
        wedge(0, 0.085, [0.026, 0.014], [0.05, 0.016])
          .rotateX(Math.PI / 2)
          .translate(m.bow / 2, 0, 0),
      ),
      frog: merge(
        block(V(-m.bow / 2 + 0.075, 0, 0.044), 0.085, 0.022, 0.075),
        rod(
          V(-m.bow / 2 - 0.045, 0, 0.082),
          V(-m.bow / 2, 0, 0.082),
          0.013,
          0.013,
          8,
        ),
      ),
      hair: merge(block(V(0, 0, 0.004), m.bow - 0.1, 0.02, 0.004)),
    };
  });

  const inner = new Group();
  const wood = kit.varnish(face(who, m, true));
  inner.add(
    mesh(shapes.front, kit.varnish(face(who, m, false))),
    mesh(shapes.back, wood),
    mesh(shapes.side, wood),
    mesh(shapes.neck, kit.wood(0x7a3214, 0.42)),
    mesh(shapes.black, kit.ebony()),
    mesh(shapes.bridge, kit.wood(0xd8a765, 0.7)),
    mesh(shapes.metal, kit.silver()),
  );
  const buzz = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      color: 0xfff1cf,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  );
  inner.add(buzz);
  const bow = new Group();
  bow.add(
    mesh(shapes.stick, kit.wood(0x5a220d, 0.4)),
    mesh(shapes.frog, kit.ebony()),
    mesh(shapes.hair, kit.matte(0xf2ead8)),
  );
  inner.add(bow);
  inner.position.y = m.pin ? -0.16 : -0.3;
  const body = new Group();
  body.add(inner);
  body.scale.setScalar(m.body);

  const reach = m.bow * 0.36;
  let x = 0;
  let way = 1;
  let speed = 0;
  let left = 0;
  let bounce = 0;
  let ring = 0;
  let on = 1;
  const lift = new Spring(0.5, 0.5, 190, 20);
  const tilt = new Spring(0, 0, 160, 20);
  const turn = (): void => {
    way = x > 0 ? -1 : 1;
  };
  return {
    body,
    reach: m.body * 0.95,
    hit(n: Hit) {
      on = 0;
      m.open.forEach((o, i) => n.midi >= o - 0.5 && (on = i));
      tilt.to = (on - 1.5) * 0.12;
      ring = Math.max(ring, 0.35 + 0.65 * n.vel);
      if (n.art === "pizz") {
        lift.to = 0.42;
        speed = 0;
        return;
      }
      lift.to = 0;
      if (n.art === "spic") {
        way = -way;
        if (Math.abs(x) > reach * 0.6) turn();
        speed = 2.4 + 2 * n.vel;
        left = 0.11;
        bounce = 0.11;
      } else {
        turn();
        const long = Math.min(1.9, Math.max(0.35, n.hold));
        speed = Math.min(3.4, ((reach * 1.75) / long) * (0.75 + 0.5 * n.vel));
        left = Infinity;
        bounce = 0;
        // They come down on it.
        lift.v -= 1.5;
      }
    },
    rest() {
      left = 0;
      lift.to = 0.36;
    },
    step(dt) {
      if (left > 0) {
        x += way * speed * dt;
        left -= dt;
        if (left === Infinity && Math.abs(x) > reach && Math.sign(x) === way)
          way = -way;
      } else {
        x *= Math.exp(-dt * 1.2);
        if (bounce > 0) bounce -= dt;
      }
      const hop =
        bounce > 0
          ? 0.05 * Math.sin((Math.PI * Math.max(0, bounce)) / 0.11)
          : 0;
      bow.position.set(
        x,
        0.045,
        high + 0.012 + Math.max(-0.004, lift.step(dt)) + hop,
      );
      bow.rotation.set(0.12 + lift.x * 0.6, tilt.step(dt), lift.x * 0.5);
      ring = left > 0 && bounce <= 0 ? ring : ring * Math.exp(-dt * 5);
      const sx = (on - 1.5) * 0.024;
      buzz.position.set(
        sx * 0.8,
        (0.875 + BRIDGE) / 2,
        (h + 0.052 + high) / 2 + 0.006,
      );
      buzz.rotation.x = -Math.atan2(high - h - 0.052, 0.875 - BRIDGE);
      buzz.scale.set(0.005 + 0.013 * ring, 0.92, 1);
      (buzz.material as MeshBasicMaterial).opacity = 0.26 * ring;
    },
  };
}
