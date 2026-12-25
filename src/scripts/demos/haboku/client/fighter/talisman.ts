/** 御札: a strip of paper with the weapon's name on it, fluttering down, then waiting to be taken. */
import { PAPER_COLOR, SUMI, VERMILION } from "../../shared/identity.ts";
import type { Pickup, World } from "../../shared/types.ts";
import { WEAPONS } from "../../shared/weapons.ts";
import type { InkRenderer } from "../gfx/api.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import type { Ground } from "./ground.ts";
import {
  approach,
  lerp,
  pull,
  sat,
  smooth,
  spring,
  turn,
  wob,
  type Spring,
} from "./math.ts";

const W2 = 15;
const H2 = 31;

export interface Slip {
  id: number;
  seen: boolean;
  a: Spring;
  y: number;
  /** 0 falling, 1 standing. */
  stand: number;
  /** Someone with free hands is near. */
  call: number;
  near: number;
  t: number;
}
export const newSlip = (id: number, p: Pickup): Slip => ({
  id,
  seen: true,
  a: spring(p.rot),
  y: p.y,
  stand: 0,
  call: 0,
  near: 0,
  t: (id * 1.7) % 6,
});

export function updateSlip(
  s: Slip,
  p: Pickup,
  w: World,
  g: Ground,
  dt: number,
): void {
  s.t += dt;
  s.stand += (p.onGround - s.stand) * approach(p.onGround ? 11 : 20, dt);
  let near = 1e9;
  let side = 0;
  for (const f of w.players) {
    if (!f.active || !f.alive || f.weapon) continue;
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d < near) {
      near = d;
      side = Math.sign(f.x - p.x);
    }
  }
  s.call += (smooth(230, 80, near) - s.call) * approach(8, dt);
  s.near = side;
  // Standing: lean a little to its own side, shiver, bow toward whoever could take it.
  const rest =
    ((s.id % 2) * 2 - 1) * 0.13 +
    wob(s.t * 1.6, s.id) * 0.05 +
    side * s.call * 0.2;
  const goal = p.onGround
    ? s.a.x + turn(s.a.x, rest)
    : s.a.x + turn(s.a.x, p.rot);
  const n = Math.max(1, Math.ceil(dt * 240));
  for (let i = 0; i < n; i++)
    pull(s.a, goal, p.onGround ? 3.4 : 5, p.onGround ? 0.3 : 0.6, dt / n);
  let y = p.y;
  if (p.onGround) {
    const f = g.floor(p.x, p.y - 10, 70);
    if (!Number.isNaN(f)) y = f - H2 - 1;
  }
  s.y += (y - s.y) * approach(p.onGround ? 24 : 60, dt);
}

const ink: Ink = { color: 0, seed: 0 };

export function drawSlip(r: InkRenderer, s: Slip, p: Pickup): void {
  const q = 5000 + (s.id % 60) * 12;
  const old = smooth(200, 30, p.life);
  const alpha = p.life < 150 && Math.floor(p.life / 9) % 2 ? 0.55 : 1;
  // A hop now and then: here, take it.
  const beat = (s.t * 0.62) % 1;
  const hop =
    s.stand *
    (smooth(0.0, 0.12, beat) * smooth(0.34, 0.12, beat)) *
    (5 + 7 * s.call);
  const a = s.a.x;
  const c = Math.cos(a);
  const n = Math.sin(a);
  // Falling it pivots about its middle, standing about its foot.
  const fy = s.stand * H2;
  const cx = p.x + n * fy;
  const cy = s.y - hop + fy - c * fy;
  const curl = lerp(9, 2.5, s.stand) * wob(s.t * lerp(4.4, 1.5, s.stand), s.id);
  const X = (x: number, y: number) => cx + c * x - n * y;
  const Y = (x: number, y: number) => cy + n * x + c * y;
  const bow = (y: number) => curl * (1 - (y / H2) * (y / H2));

  const line = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w0: number,
    w1: number,
    color: number,
    seed: number,
    opaque: boolean,
    load = 1,
  ) => {
    dip();
    for (let i = 0; i <= 4; i++) {
      const x = lerp(x0, x1, i / 4);
      const y = lerp(y0, y1, i / 4);
      to(X(x + bow(y), y), Y(x + bow(y), y), lerp(w0, w1, i / 4), load);
    }
    ink.color = color;
    ink.seed = seed;
    ink.opaque = opaque;
    lay(r, ink, 3);
  };
  ink.layer = "mid";
  ink.boil = 0.2;
  ink.fray = 0;
  ink.frayTail = undefined;
  ink.alpha = alpha;
  // The sheet is laid in narrow passes so that its corners stay corners, then ruled by hand.
  for (let i = 0; i < 4; i++)
    line(
      (i - 1.5) * 7.4,
      -H2 + 3.6,
      (i - 1.5) * 7.4,
      H2 - 3.6,
      4.3,
      4.3,
      PAPER_COLOR,
      q + 40 + i,
      true,
    );
  ink.fray = 0.25;
  line(-W2, -H2 - 1.5, -W2, H2 + 0.5, 1.5, 1, SUMI, q, false, 0.95);
  line(W2, -H2 + 0.5, W2 - 0.4, H2 + 1.6, 1, 1.6, SUMI, q + 1, false, 0.95);
  line(-W2 - 1.4, -H2, W2 + 1, -H2 + 0.4, 1.7, 1.1, SUMI, q + 5, false, 1);
  line(-W2 + 0.4, H2, W2 + 1.4, H2, 1, 1.6, SUMI, q + 6, false, 0.9);
  // The shrine's stamp across the top.
  dip();
  to(X(bow(-24) - 7, -23.5), Y(bow(-24) - 7, -23.5), 2.5, 0.95);
  to(X(bow(-24) + 7, -23.5), Y(bow(-24) + 7, -23.5), 2.5, 0.8);
  ink.color = VERMILION;
  ink.opaque = true;
  ink.seed = q + 2;
  ink.fray = 0.3;
  lay(r, ink, 3);
  const info = WEAPONS[p.weapon];
  if (info) {
    r.glyph(info.kanji, {
      x: X(bow(2), 2),
      y: Y(bow(2), 2),
      size: 32,
      color: SUMI,
      weight: 0.075,
      rot: a,
      seed: q + 3,
      layer: "mid",
      alpha,
      dry: lerp(0.12, 0.85, old),
      boil: 0.2,
    });
  }
  // A line of text nobody can read.
  dip();
  to(X(bow(23) - 4, 23.5), Y(bow(23) - 4, 23.5), 1.1, 0.8);
  to(X(bow(23) + 5, 23.5), Y(bow(23) + 5, 23.5), 0.7, 0.5);
  ink.color = SUMI;
  ink.opaque = false;
  ink.seed = q + 4;
  lay(r, ink, 3);
  if (s.stand > 0.5 && s.call > 0.05) {
    // Reach for it: three ticks fanning off the top.
    const k = sat(s.call) * (0.6 + 0.4 * Math.sin(s.t * 9));
    for (let i = -1; i <= 1; i++) {
      const b = -Math.PI / 2 + a + i * 0.62;
      const x = X(bow(-H2), -H2 - 7);
      const y = Y(bow(-H2), -H2 - 7);
      dip();
      to(x + Math.cos(b) * 6, y + Math.sin(b) * 6, 2.2 * k, 0.9);
      to(
        x + Math.cos(b) * (15 + 5 * k),
        y + Math.sin(b) * (15 + 5 * k),
        0.4,
        0.6,
      );
      ink.seed = q + 9 + i;
      ink.fray = 0.3;
      lay(r, ink, 3);
    }
  }
}
