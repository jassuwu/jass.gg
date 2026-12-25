/** Attack smears: the blow drawn as the stroke it is. They outlive the act by a few frames. */
import { SUMI } from "../../shared/identity.ts";
import { Act, W } from "../../shared/types.ts";
import type { InkRenderer } from "../gfx/api.ts";
import { dip, lay, to, type Ink } from "./brush.ts";
import { lerp, sat, smooth, turn } from "./math.ts";

const Kind = { Arc: 0, Jab: 1, Needle: 2 } as const;

interface Smear {
  on: boolean;
  slot: number;
  serial: number;
  kind: number;
  x: number;
  y: number;
  aim: number;
  F: number;
  R: number;
  width: number;
  from: number;
  till: number;
  color: number;
  accent: number;
  seed: number;
  /** 0..1 strike progress, then seconds since it finished. */
  k: number;
  after: number;
  fade: number;
}

const blank = (): Smear => ({
  on: false,
  slot: 0,
  serial: 0,
  kind: 0,
  x: 0,
  y: 0,
  aim: 0,
  F: 1,
  R: 100,
  width: 20,
  from: 0,
  till: 1,
  color: 0,
  accent: 0,
  seed: 0,
  k: 0,
  after: 0,
  fade: 0.16,
});

export interface Smears {
  /** Called every frame while an act runs. (x, y) = where the sim measures reach from. `beat` = 0..3 progress. */
  /** `blade` = angle of the weapon right now, (hx, hy) = the fist, foot or point doing the hitting. Smears are
   *  drawn exactly as far as those have come, so the ink never runs ahead of the hand. */
  feed(
    slot: number,
    serial: number,
    act: number,
    n: number,
    weapon: number,
    beat: number,
    x: number,
    y: number,
    aim: number,
    F: number,
    blade: number,
    hx: number,
    hy: number,
    color: number,
    accent: number,
  ): void;
  /** `frozen(slot)`: in hit-stop the stroke hangs in the air with everything else. */
  update(dt: number, frozen: (slot: number) => boolean): void;
  draw(r: InkRenderer, slot: number): void;
  clear(): void;
}

export function createSmears(): Smears {
  const pool = Array.from({ length: 24 }, blank);
  let next = 0;
  return {
    feed(
      slot,
      serial,
      act,
      n,
      weapon,
      beat,
      x,
      y,
      aim,
      F,
      blade,
      hx,
      hy,
      color,
      accent,
    ) {
      if (beat < 1) return;
      let s: Smear | undefined;
      for (const q of pool)
        if (q.on && q.slot === slot && q.serial === serial) s = q;
      if (!s) {
        if (beat >= 2) return;
        s = pool[(next = (next + 1) % pool.length)]!;
        if (!shape(s, act, n, weapon)) return;
        s.on = true;
        s.slot = slot;
        s.serial = serial;
        s.seed = 900 + slot * 50 + (serial % 40);
        s.color = color;
        s.accent = accent;
        s.after = 0;
        s.k = 0;
      }
      if (beat < 2) {
        s.x = x;
        s.y = y;
        s.aim = aim;
        s.F = F;
        const swung = sat((beat - 1) / 0.8);
        if (s.kind === Kind.Arc)
          s.k = Math.max(
            s.k,
            sat((turn(aim, blade) * F - s.from) / (s.till - s.from)),
            beat > 1.75 ? swung : 0,
          );
        else {
          const c = Math.cos(aim);
          const n = Math.sin(aim);
          const along = (hx - x) * c + (hy - y) * n;
          // The line runs through the limb, not through the sim's origin.
          const off = (hy - y) * c - (hx - x) * n;
          s.x = x - n * off;
          s.y = y + c * off;
          s.k = Math.max(
            s.k,
            sat((along + (s.kind === Kind.Needle ? 14 : 20)) / s.R),
          );
        }
      } else s.k = Math.max(s.k, 1);
    },
    update(dt, frozen) {
      for (const s of pool) {
        if (!s.on || frozen(s.slot)) continue;
        // An interrupted swing still finishes its fade, only slower.
        s.after += s.k < 1 ? dt * 0.35 : dt;
        if (s.after > s.fade) s.on = false;
      }
    },
    draw(r, slot) {
      for (const s of pool) {
        if (!s.on || s.slot !== slot) continue;
        const out = sat(s.after / s.fade);
        ink.color = s.color;
        ink.seed = s.seed;
        ink.fray = 0.75;
        ink.frayTail = 0.35;
        ink.alpha = 1 - out * out * 0.75;
        ink.opaque = false;
        if (s.kind === Kind.Arc) crescent(r, s, out);
        else if (s.kind === Kind.Jab) jab(r, s, out);
        else needle(r, s, out);
      }
    },
    clear() {
      for (const s of pool) s.on = false;
    },
  };
}

function shape(s: Smear, act: number, n: number, weapon: number): boolean {
  s.fade = 0.17;
  switch (act) {
    case Act.Slash:
      s.kind = Kind.Arc;
      s.R = 124;
      s.width = 31;
      s.from = n === 1 ? 1.35 : -1.75;
      s.till = n === 1 ? -1.6 : 1.12;
      s.fade = 0.21;
      return true;
    case Act.Punch:
      s.kind = Kind.Jab;
      s.R = n === 2 ? 82 : 66;
      s.width = n === 2 ? 15 : 9.5;
      return true;
    case Act.Kick:
      s.kind = Kind.Jab;
      s.R = 70;
      s.width = 12;
      return true;
    case Act.Thrust:
      s.kind = Kind.Needle;
      s.R = 176;
      s.width = 12;
      s.fade = 0.2;
      return true;
    case Act.Gust:
      s.kind = Kind.Arc;
      s.R = 92;
      s.width = 30;
      s.from = 1.5;
      s.till = -1.1;
      s.fade = 0.24;
      return true;
    case Act.Throw:
      s.kind = Kind.Arc;
      s.R = 62;
      s.width = 10;
      s.from = -2.3;
      s.till = 0.1;
      return true;
    case Act.Shoot:
      if (weapon !== W.Shuriken && weapon !== W.Bakudan) return false;
      s.kind = Kind.Arc;
      s.R = 56;
      s.width = 9;
      s.from = -2.2;
      s.till = 0.3;
      return true;
  }
  return false;
}

const ink: Ink = { color: SUMI, seed: 0, fray: 0.9, layer: "mid" };

function crescent(r: InkRenderer, s: Smear, out: number): void {
  const head = s.k;
  const tail = Math.max(sat(s.k - 0.6) * 0.8, out * 0.75);
  const sweep = (head - tail) * Math.abs(s.till - s.from) * s.R;
  // Barely begun, or cut short by a parry: a comb of ink hanging in the air says nothing.
  if (sweep < s.R * 0.75) return;
  const fat = Math.min(s.width, sweep * 0.15);
  const N = 13;
  const thin = 1 - out * 0.72;
  dip();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const v = lerp(tail, head, u);
    const a = s.aim + s.F * lerp(s.from, s.till, v);
    // Fattest two thirds of the way along; the outer edge stays on the true reach.
    const w =
      fat *
        thin *
        Math.pow(Math.sin(Math.PI * Math.pow(lerp(0.02, 0.97, u), 1.5)), 0.85) +
      0.5;
    const R = s.R - w;
    to(
      s.x + Math.cos(a) * R,
      s.y + Math.sin(a) * R,
      w,
      lerp(0.3, 0.92, u) * (1 - out * 0.65),
    );
  }
  lay(r, ink, 4);
  // One stray hair outside the arc, in the owner's colour.
  dip();
  for (let i = 0; i <= 8; i++) {
    const v = lerp(tail + 0.08, head - 0.02, i / 8);
    const a = s.aim + s.F * lerp(s.from, s.till, v);
    const R = s.R + 5;
    to(
      s.x + Math.cos(a) * R,
      s.y + Math.sin(a) * R,
      1.7 * Math.sin(Math.PI * lerp(0.05, 0.95, i / 8)) * thin,
      0.55,
    );
  }
  ink.color = s.accent;
  ink.seed = s.seed + 1;
  lay(r, ink, 3);
}

function jab(r: InkRenderer, s: Smear, out: number): void {
  const c = Math.cos(s.aim);
  const n = Math.sin(s.aim);
  const head = s.R * s.k;
  if (head < 24) return;
  const tail = lerp(4, s.R * 0.8, Math.max(smooth(0.6, 1, s.k) * 0.25, out));
  const w = s.width * (1 - out * 0.7);
  dip();
  to(s.x + c * tail, s.y + n * tail, w * 0.22, 0.2);
  to(
    s.x + c * lerp(tail, head, 0.45),
    s.y + n * lerp(tail, head, 0.45),
    w * 0.75,
    0.6 * (1 - out * 0.5),
  );
  to(
    s.x + c * lerp(tail, head, 0.82),
    s.y + n * lerp(tail, head, 0.82),
    w,
    0.85 * (1 - out * 0.5),
  );
  to(s.x + c * head, s.y + n * head, w * 0.55, 0.75 * (1 - out * 0.5));
  lay(r, ink, 5);
}

function needle(r: InkRenderer, s: Smear, out: number): void {
  const c = Math.cos(s.aim);
  const n = Math.sin(s.aim);
  const head = s.R * s.k;
  if (head < 50) return;
  const tail = lerp(10, s.R * 0.7, Math.max(smooth(0.6, 1, s.k) * 0.25, out));
  const w = s.width * (1 - out * 0.75);
  const y = s.y;
  dip();
  to(s.x + c * tail, y + n * tail, w * 0.3, 0.12);
  to(
    s.x + c * lerp(tail, head, 0.4),
    y + n * lerp(tail, head, 0.4),
    w * 0.85,
    0.45,
  );
  to(
    s.x + c * lerp(tail, head, 0.75),
    y + n * lerp(tail, head, 0.75),
    w,
    0.75 * (1 - out * 0.6),
  );
  to(s.x + c * head, y + n * head, 0.4, 0.8);
  lay(r, ink, 6);
  for (let k = -1; k <= 1; k += 2) {
    const o = 15 * k;
    const h2 = head * 0.86;
    const t2 = Math.max(tail + 20, h2 - 74);
    dip();
    to(s.x + c * t2 - n * o, y + n * t2 + c * o, 0.4, 0.3);
    to(
      s.x + c * (t2 + h2) * 0.5 - n * o,
      y + n * (t2 + h2) * 0.5 + c * o,
      1.8,
      0.5,
    );
    to(s.x + c * h2 - n * o * 0.7, y + n * h2 + c * o * 0.7, 0.4, 0.4);
    ink.color = k > 0 ? s.accent : s.color;
    ink.seed = s.seed + 2 + k;
    lay(r, ink, 4);
  }
}
