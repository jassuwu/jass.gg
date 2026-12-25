/** Which way somebody in the crowd is turned, worked out the way the shaders do it; and what they do when they are touched. */
import type { Crowd } from "./seating";
import { PEOPLE } from "./cast";

/** which way somebody's own left, up and front are, from the middle of the planet */
export function frame(p: number[], yaw: number) {
  const l = Math.hypot(...p),
    u = p.map((q) => q / l),
    n = Math.hypot(u[0], u[1]) || 1,
    t = [u[1] / n, -u[0] / n, 0],
    f = [
      t[1] * u[2] - t[2] * u[1],
      t[2] * u[0] - t[0] * u[2],
      t[0] * u[1] - t[1] * u[0],
    ],
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  return {
    T: t.map((q, i) => q * c - f[i] * s),
    U: u,
    F: f.map((q, i) => q * c + t[i] * s),
  };
}
export const yawOf = (c: Crowd, o: number) =>
  (((c.b[o * 4] >>> 11) & 4095) / 4095) * 2 * Math.PI;
export const mirrored = (c: Crowd, o: number) => (c.b[o * 4] & 64) !== 0;

/** what somebody does to look at you: how far round they turn, chair and all; and then their head, on what and round what and how far */
export interface Turn {
  yaw: number;
  neck: number[];
  nod: number[];
}
const ASLEEP = 0.95,
  WIDE = 1.15,
  HIGH = 0.75,
  LOW = -0.9,
  dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  within = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
  round = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
/** `you`: metres from the ground under them, to their left, up and ahead. With somebody `beside` them they stay in their seat and look over their shoulder. Whoever is asleep stays asleep */
export function turnTo(kind: number, you: number[], beside: boolean): Turn {
  const { face, lids } = PEOPLE[kind],
    still = { yaw: 0, neck: [0, 0, 0], nod: [0, 1, 0, 0] };
  if (!face || lids > ASLEEP) return still;
  const ahead = Math.atan2(face.to[0], face.to[2]),
    off = round(Math.atan2(you[0], you[2]) - ahead),
    rest = Math.sign(off) * Math.max(0, Math.abs(off) - 0.6),
    yaw = beside ? within(rest, -0.3, 0.3) : rest,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const seen = [you[0] * c - you[2] * s, you[1], you[0] * s + you[2] * c].map(
      (q, i) => q - face.at[i],
    ),
    side =
      ahead + within(round(Math.atan2(seen[0], seen[2]) - ahead), -WIDE, WIDE),
    up = within(Math.atan2(seen[1], Math.hypot(seen[0], seen[2])), LOW, HIGH); // as far as a neck goes
  const a = face.to,
    b = [
      Math.sin(side) * Math.cos(up),
      Math.sin(up),
      Math.cos(side) * Math.cos(up),
    ],
    x = [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    n = Math.hypot(...x);
  return n < 1e-4
    ? { ...still, yaw }
    : {
        yaw,
        neck: face.at,
        nod: [...x.map((q) => q / n), Math.atan2(n, dot(a, b))],
      };
}
/** the same for one of the crowd, with your eyes so many metres from the middle of the planet. The shader mirrors whoever is mirrored after their head has turned */
export function turnOf(
  c: Crowd,
  o: number,
  eye: number[],
  beside: boolean,
): Turn {
  const p = [c.pos[o * 3], c.pos[o * 3 + 1], c.pos[o * 3 + 2]],
    { T, U, F } = frame(p, yawOf(c, o)),
    v = eye.map((q, i) => q - p[i]),
    side = mirrored(c, o) ? -1 : 1,
    t = turnTo(c.ch[o], [dot(v, T) * side, dot(v, U), dot(v, F)], beside);
  return { ...t, yaw: t.yaw * side };
}
