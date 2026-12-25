// Everything that flies off when something goes wrong. Purely for show: nothing here touches the game.

import type { Sprite } from "./atlas";
import { mix, times } from "./palette";
import type { RGB, Stage } from "./stage";
import { H, W } from "../sim/types";

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  vr: number;
  life: number;
  max: number;
  tint: RGB;
  glow: number;
  size: number;
  drag: number;
  sprite: (() => Sprite) | null;
  part?: [number, number, number, number];
  emit: RGB;
  stay: boolean;
  litter: number;
  /** How bright a piece is beside the thing it came off. */
  shade: number;
}
interface Flash {
  x: number;
  y: number;
  life: number;
  max: number;
  color: RGB;
  r: number;
}
interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  max: number;
  color: RGB;
  thick: number;
}

const WHITE: RGB = [1, 1, 1];
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);

export function createFx(stage: Stage) {
  let bits: Bit[] = [],
    flashes: Flash[] = [],
    rings: Ring[] = [];
  const { atlas } = stage;

  const fx = {
    clear() {
      bits = [];
      flashes = [];
      rings = [];
    },

    sparks(
      x: number,
      y: number,
      n: number,
      color: RGB,
      speed: number,
      dx = 0,
      dy = 0,
      spread = 1,
    ) {
      for (let i = 0; i < n && bits.length < 900; i++) {
        const a = rnd(6.283),
          v = speed * rnd(1, 0.15);
        const life = rnd(0.55, 0.12);
        bits.push({
          x,
          y,
          z: 2,
          vx: dx * speed * rnd(1.2, 0.2) + Math.cos(a) * v * spread,
          vy: dy * speed * rnd(1.2, 0.2) + Math.sin(a) * v * spread,
          vz: rnd(60),
          rot: 0,
          vr: 0,
          life,
          max: life,
          tint: mix(color, WHITE, rnd(0.7)),
          glow: 1,
          size: Math.random() < 0.3 ? 3 : 2,
          drag: 3.5,
          sprite: null,
          emit: color,
          stay: false,
          litter: 0,
          shade: 1,
        });
      }
    },

    /** Breaks a sprite into square chunks that tumble, settle and litter the desktop. */
    shatter(
      sprite: () => Sprite,
      x: number,
      y: number,
      w: number,
      h: number,
      vx: number,
      vy: number,
      tint: RGB,
      force: number,
      size = 8,
      emit: RGB = [0, 0, 0],
      litter = 0.6,
      shade = 1,
    ) {
      const v = Math.hypot(vx, vy);
      for (let j = 0; j < h; j += size)
        for (let i = 0; i < w; i += size) {
          if (bits.length > 1100) return;
          const px = x - w / 2 + i + size / 2,
            py = y - h / 2 + j + size / 2,
            ox = (px - x) / (w / 2 || 1),
            oy = (py - y) / (h / 2 || 1);
          const k = rnd(1, 0.25);
          const life = rnd(1.5, 0.6);
          bits.push({
            x: px,
            y: py,
            z: 1,
            vx: vx * k * 0.7 + (ox * force + rnd(60, -60)) * k,
            vy: vy * k * 0.7 + (oy * force + rnd(60, -60)) * k,
            vz: rnd(150, 40) + v * 0.08,
            rot: 0,
            vr: rnd(14, -14),
            life,
            max: life,
            tint,
            glow: 0,
            size,
            drag: 2.6,
            sprite,
            part: [i, j, Math.min(size, w - i), Math.min(size, h - j)],
            emit,
            stay: true,
            litter,
            shade,
          });
        }
    },

    flash(x: number, y: number, color: RGB, life = 0.12, r = 6) {
      flashes.push({ x, y, life, max: life, color, r });
    },
    ring(
      x: number,
      y: number,
      r0: number,
      r1: number,
      color: RGB,
      life = 0.22,
      thick = 2,
    ) {
      rings.push({ x, y, r0, r1, life, max: life, color, thick });
    },

    draw(dt: number) {
      const px = atlas.pixel();
      bits = bits.filter((b) => {
        b.life -= dt;
        const k = Math.exp(-b.drag * dt * (b.z <= 0 && b.stay ? 3 : 1));
        b.vx *= k;
        b.vy *= k;
        b.vz -= 420 * dt;
        b.z += b.vz * dt;
        if (b.z < 0) {
          b.z = 0;
          b.vz *= -0.4;
          b.vr *= 0.5;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += b.vr * dt;
        if (b.x < 2 || b.x > W - 2) {
          b.vx *= -0.6;
          b.x = Math.max(2, Math.min(W - 2, b.x));
        }
        if (b.y < 2 || b.y > H - 2) {
          b.vy *= -0.6;
          b.y = Math.max(2, Math.min(H - 2, b.y));
        }
        const u = Math.max(0, b.life / b.max);
        if (b.sprite) {
          const s = b.sprite();
          const rot = Math.round(b.rot / 0.3927) * 0.3927;
          // What is left on the floor is darker than the floor, so it reads as mess and not as noise.
          if (b.life <= 0) {
            if (Math.random() < b.litter)
              stage.paint(s, b.x, b.y, {
                tint: times(b.tint, 0.35),
                part: b.part,
                rot,
                shade: 0.4,
              });
            return false;
          }
          stage.solid(s, b.x, b.y - b.z * 0.5, {
            tint: b.tint,
            part: b.part,
            rot,
            shade: b.shade,
            emit: times(b.emit, u),
            /* A shard throws no shadow. A hundred of them in front of a lamp
               were a hundred spokes going round the room. */
            solid: false,
          });
        } else {
          if (b.life <= 0) return false;
          stage.solid(px, b.x, b.y - b.z * 0.5, {
            tint: b.tint,
            emit: times(b.emit, 7 * u * b.glow),
            sx: 0.5,
            sy: 0.5,
          });
          stage.over(px, b.x, b.y - b.z * 0.5, {
            tint: mix(b.tint, WHITE, u * 0.5),
            scale: (b.size / 4) * (0.5 + u * 0.5),
          });
        }
        return true;
      });
      flashes = flashes.filter((f) => {
        f.life -= dt;
        if (f.life <= 0) return false;
        const u = f.life / f.max;
        stage.solid(atlas.disc(f.r * 2), f.x, f.y, {
          tint: f.color,
          emit: times(f.color, 26 * u * u),
        });
        return true;
      });
      rings = rings.filter((r) => {
        r.life -= dt;
        if (r.life <= 0) return false;
        const u = 1 - r.life / r.max,
          e = 1 - (1 - u) * (1 - u),
          d = Math.max(4, Math.round(((r.r0 + (r.r1 - r.r0) * e) * 2) / 4) * 4);
        stage.over(atlas.ring(d, r.thick), r.x, r.y, {
          tint: mix(r.color, WHITE, 0.4),
          alpha: 1 - u * u,
        });
        return true;
      });
    },
    count: () => bits.length,
  };
  return fx;
}

export type Fx = ReturnType<typeof createFx>;
