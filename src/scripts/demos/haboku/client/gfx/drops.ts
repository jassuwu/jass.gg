/** Flying ink. Struct-of-arrays pool, integrated on the CPU, drawn as velocity-stretched blots. */
import { PAPER } from "../../shared/constants.ts";
import { makeRng } from "../../shared/rng.ts";
import type { Burst } from "./api.ts";
import type { Mesh } from "./mesh.ts";
import { blot } from "./ribbon.ts";

const N = 2048;

export interface Drops {
  burst(b: Burst): void;
  /** Integrate. `land` is called for every drop that stains the paper. */
  step(
    dt: number,
    land: (
      x: number,
      y: number,
      r: number,
      vx: number,
      vy: number,
      color: number,
      seed: number,
    ) => void,
  ): void;
  draw(m: Mesh): void;
  clear(): void;
}

export function createDrops(): Drops {
  const x = new Float32Array(N),
    y = new Float32Array(N),
    vx = new Float32Array(N),
    vy = new Float32Array(N);
  const r = new Float32Array(N),
    life = new Float32Array(N),
    g = new Float32Array(N);
  const color = new Uint32Array(N),
    stain = new Uint8Array(N),
    seed = new Uint32Array(N);
  let n = 0,
    serial = 1;
  const rnd = makeRng(4711);

  const kill = (i: number) => {
    n--;
    x[i] = x[n];
    y[i] = y[n];
    vx[i] = vx[n];
    vy[i] = vy[n];
    r[i] = r[n];
    life[i] = life[n];
    g[i] = g[n];
    color[i] = color[n];
    stain[i] = stain[n];
    seed[i] = seed[n];
  };

  return {
    burst(b) {
      const dl = Math.hypot(b.dx, b.dy),
        a0 = Math.atan2(b.dy, b.dx),
        lifeS = b.life ?? 0.7,
        st = b.stain ?? 1;
      for (let k = 0; k < b.count; k++) {
        if (n >= N) kill((rnd() * N) | 0);
        const a = dl > 0 ? a0 + (rnd() + rnd() - 1) * b.cone : rnd() * 6.283;
        const big = rnd(),
          sp = b.speed * (0.35 + 1.15 * rnd()) * (1.15 - 0.4 * big * big);
        const i = n++;
        x[i] = b.x;
        y[i] = b.y;
        vx[i] = Math.cos(a) * sp;
        vy[i] = Math.sin(a) * sp;
        // few large drops, many small ones
        r[i] = b.size[0] + (b.size[1] - b.size[0]) * big ** 5;
        life[i] = lifeS * (0.35 + 0.95 * rnd());
        g[i] = b.gravity ?? 1400;
        color[i] = b.color;
        stain[i] = rnd() < st ? 1 : 0;
        seed[i] = serial++;
      }
    },
    step(dt, land) {
      if (dt <= 0) return;
      for (let i = n - 1; i >= 0; i--) {
        const drag = Math.exp(-dt * (0.5 + 2.2 / (1 + r[i])));
        vx[i] *= drag;
        vy[i] = vy[i] * drag + g[i] * dt;
        x[i] += vx[i] * dt;
        y[i] += vy[i] * dt;
        life[i] -= dt;
        const out =
          x[i] < PAPER.x ||
          x[i] > PAPER.x + PAPER.w ||
          y[i] > PAPER.y + PAPER.h ||
          y[i] < PAPER.y - 900;
        if (life[i] <= 0 || out) {
          if (stain[i] && !out)
            land(x[i], y[i], r[i], vx[i], vy[i], color[i], seed[i]);
          kill(i);
        }
      }
    },
    draw(m) {
      for (let i = 0; i < n; i++) {
        const v = Math.hypot(vx[i], vy[i]);
        // some drops hold together, some are pulled into threads
        const pull = 0.35 + 2.1 * ((seed[i] * 0.61803) % 1) ** 2;
        const st =
          1 + Math.min(8, (pull * v * 0.018) / Math.sqrt(1 + r[i] * 0.5));
        blot(
          m,
          x[i],
          y[i],
          r[i] / Math.pow(st, 0.36),
          Math.atan2(vy[i], vx[i]),
          st,
          color[i],
          1,
          1,
          seed[i],
          0.35,
          0.3,
          false,
        );
      }
    },
    clear() {
      n = 0;
    },
  };
}
