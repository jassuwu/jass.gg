/**
 * ONE TEAR, the way a drop really leaves a wet edge. It fills slowly, sticks,
 * creeps down the cheek in two slips, hangs. Then its own weight wins: it
 * falls away on a neck that thins as (time left)^(2/3), the law every pinching
 * liquid follows, so nothing seems to happen and then all of it does. What is
 * left of the neck snaps back up and shivers.
 *
 * Until it lets go it is blobs. At that moment it becomes one Emit with the
 * same middle, size and speed, and the fluid takes it from there.
 */
import { smooth } from "./cry-score";
import type { Blob, Emit } from "./types";

/** How far down the cheek, 0 … 1, for how grown, 0 … 1. */
const creep = (u: number): number =>
  0.12 * smooth(0.15, 0.4, u) +
  0.38 * smooth(0.46, 0.56, u) +
  0.5 * smooth(0.7, 0.8, u);

/** The free length of a neck, in drop radii. */
const NECK_S = 0.18;

export interface Tear {
  readonly side: 0 | 1;
  /** 0 … 1 while it grows; past 1 it is falling, or gone and springing back. */
  readonly grown: number;
  readonly away: boolean;
  /** Blinks it back, unless it has already lost its hold on the face. */
  ebb(): void;
  /** Returns false once nothing of it is left. `from` is the corner of the
   * lid and `edge` the jaw below it, both where the face is holding them. */
  step(
    dt: number,
    g: number,
    from: readonly [number, number],
    edge: readonly [number, number],
    blobs: Blob[],
    emits: Emit[],
  ): boolean;
}

/** `size` is its final radius, `grow` how long it takes to get heavy. */
export function createTear(side: 0 | 1, size: number, grow: number): Tear {
  const neckS = NECK_S * Math.sqrt(size / 3);
  let t = 0;
  let fall = -1;
  let drop = 0; /* below the hanging point */
  let speed = 0;
  let since = -1;
  let snap = 0;
  let ebbing = false;

  const sag = (u: number): number => size * (0.35 + 0.75 * smooth(0.8, 1, u));

  /** A thread from (x, y0) down to (x, y1), widths a and b at its ends and
   * `n` at its waist, which sits low, just above the drop. */
  const thread = (
    x: number,
    y0: number,
    y1: number,
    a: number,
    n: number,
    b: number,
    out: Blob[],
  ): void => {
    const len = y1 - y0;
    if (len <= 0.2) return;
    let y = y0;
    /* the engines draw at most a few dozen of these between them */
    const gap = Math.max(0.45, len / 18);
    for (let i = 0; i < 24 && y < y1; i++) {
      const s = (y - y0) / len;
      const top = Math.max(0, 1 - s / 0.55);
      const low = Math.pow(Math.max(0, (s - 0.5) / 0.5), 1.8);
      const r = n + (a - n) * top * top + (b - n) * low;
      if (r > 0.18) out.push({ x, y, r });
      y += Math.max(gap, r * 0.6);
    }
  };

  const tear = {
    side,
    get grown() {
      return fall >= 0 ? 1 + fall / neckS : t / grow;
    },
    get away() {
      return since >= 0;
    },
    ebb() {
      ebbing = true;
    },
    step(
      dt: number,
      g: number,
      from: readonly [number, number],
      edge: readonly [number, number],
      blobs: Blob[],
      emits: Emit[],
    ): boolean {
      const [x0, y0] = from;
      const [xe, ye] = edge;

      if (since >= 0) {
        /* let go: the stump of the neck rings like a plucked string */
        since += dt;
        const k = Math.exp(-since / 0.07);
        const len = snap * k * (0.5 + 0.5 * Math.cos(since * 52));
        const bead = size * 0.34 * Math.exp(-since / 0.7);
        if (bead < 0.25) return false;
        thread(xe, ye, ye + len, bead, bead * 0.55, bead * 0.75, blobs);
        blobs.push({ x: xe, y: ye + bead * 0.3, r: bead });
        return true;
      }

      if (fall < 0) {
        t += ebbing ? (-dt * grow) / 0.3 : dt;
        if (t <= 0) return false;
        const u = Math.min(1, t / grow);
        /* area grows with time, as it does under a steady leak */
        const r = size * Math.sqrt(0.03 + 0.97 * smooth(0, 0.96, u));
        const c = creep(u);
        const x = x0 + (xe - x0) * c;
        const y = y0 + (ye - y0) * c + r * 0.4 * (1 - c) + sag(u) * c;
        /* wet between the lid and the drop; once it hangs, the lid lets the
           last of it run down and only the neck at the jaw is left */
        const hang = smooth(0.8, 1, u);
        const film = (1 - 0.5 * c) * (1 - hang);
        thread(x, y0, y, size * 0.3 * film, size * 0.2 * film, r * 0.8, blobs);
        if (hang > 0)
          thread(
            xe,
            ye - 0.5,
            y,
            size * 0.65 * hang,
            size * 0.62 * hang,
            r * 0.86,
            blobs,
          );
        blobs.push({ x, y, r });
        if (u >= 1) {
          fall = 0;
          drop = sag(1);
          speed = 0;
        }
        return true;
      }

      if (fall + dt >= neckS) {
        /* the fluid's own step carries it on from exactly here */
        emits.push({
          x0: xe,
          y0: ye + drop,
          x1: xe,
          y1: ye + drop,
          r: size,
          vx: 0,
          vy: speed,
        });
        since = 0;
        snap = drop - size;
        thread(xe, ye, ye + snap * 0.7, size * 0.3, 0.3, size * 0.24, blobs);
        return true;
      }
      const n = 6;
      for (let i = 0; i < n; i++) {
        fall += dt / n;
        const left = Math.pow(1 - fall / neckS, 2 / 3);
        speed += g * (1 - 0.88 * left) * (dt / n);
        drop += speed * (dt / n);
      }
      const left = Math.pow(Math.max(0, 1 - fall / neckS), 2 / 3);
      thread(
        xe,
        ye - 0.5,
        ye + drop,
        size * (0.3 + 0.35 * left),
        size * 0.62 * left,
        size * 0.86,
        blobs,
      );
      blobs.push({ x: xe, y: ye + drop, r: size });
      return true;
    },
  };
  return tear;
}
