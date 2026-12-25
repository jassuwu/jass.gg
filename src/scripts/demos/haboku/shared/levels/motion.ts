import type { Motion, Pose, StrokeDef } from "./types.ts";

const TAU = Math.PI * 2;
export const REST: Readonly<Pose> = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };

/** Pose of a stroke at levelT (ticks). Writes into `out` and returns it. */
export function strokePose(
  m: Motion | undefined,
  levelT: number,
  out: Pose,
): Pose {
  out.cx = out.cy = out.rot = out.tx = out.ty = 0;
  if (!m) return out;
  if (m.type === "slide") {
    // Starts from the drawn position when phase = 0.
    const s = (1 - Math.cos(TAU * (levelT / m.period + m.phase))) / 2;
    out.tx = m.dx * s;
    out.ty = m.dy * s;
  } else {
    out.cx = m.cx;
    out.cy = m.cy;
    const t = levelT / m.period + m.phase;
    out.rot = m.type === "spin" ? TAU * t : m.amp * Math.sin(TAU * t);
  }
  return out;
}

export function applyPose(
  p: Pose,
  x: number,
  y: number,
  out: { x: number; y: number },
): void {
  if (p.rot !== 0) {
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const dx = x - p.cx;
    const dy = y - p.cy;
    out.x = p.cx + dx * c - dy * s + p.tx;
    out.y = p.cy + dx * s + dy * c + p.ty;
  } else {
    out.x = x + p.tx;
    out.y = y + p.ty;
  }
}

export function invertPose(
  p: Pose,
  x: number,
  y: number,
  out: { x: number; y: number },
): void {
  const px = x - p.tx;
  const py = y - p.ty;
  if (p.rot !== 0) {
    const c = Math.cos(-p.rot);
    const s = Math.sin(-p.rot);
    const dx = px - p.cx;
    const dy = py - p.cy;
    out.x = p.cx + dx * c - dy * s;
    out.y = p.cy + dx * s + dy * c;
  } else {
    out.x = px;
    out.y = py;
  }
}

/** True if the stroke never moves. */
export const isStill = (s: StrokeDef): boolean => !s.motion;
