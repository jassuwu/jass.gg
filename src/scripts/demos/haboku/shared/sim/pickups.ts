/** Talismans: falling, lying about, being grabbed. */
import { DT, KILL } from "../constants.ts";
import { LEVELS } from "../levels/index.ts";
import { Ev, Phase, W, type Pickup, type World } from "../types.ts";
import { WEAPONS } from "../weapons.ts";
import { emit, interrupt, type Out } from "./combat.ts";
import {
  candN,
  CAST,
  castStage,
  cStroke,
  drag,
  DRAG,
  gather,
  N,
  sepPoint,
  type Geo,
} from "./geo.ts";
import { DROP, MOVE } from "./tuning.ts";
import { roll } from "./world.ts";

const R = 12;

export function stepPickups(w: World, g: Geo, dt: number, out: Out): void {
  const list = w.pickups;
  let j = 0;
  for (let i = 0; i < list.length; i++) {
    const k = list[i]!;
    k.life -= dt;
    if (k.life <= 0 || k.y > KILL.bottom || k.x < KILL.left || k.x > KILL.right)
      continue;
    flutter(w, g, k, dt);
    if (grab(w, k, out)) continue;
    list[j++] = k;
  }
  list.length = j;
}

function flutter(w: World, g: Geo, k: Pickup, dt: number): void {
  const sdt = dt * DT;
  if (k.onGround) {
    // Paper lies where it fell, for as long as there is something under it.
    gather(w, g, k.x - R - 8, k.y - R - 8, k.x + R + 8, k.y + R + 8);
    let best = 3;
    let bi = -1;
    let bx = 0;
    let by = 0;
    for (let i = 0; i < candN; i++) {
      const s = sepPoint(i, k.x, k.y) - R;
      if (s < best) {
        best = s;
        bi = i;
        bx = N.x;
        by = N.y;
      }
    }
    if (bi < 0) {
      k.onGround = 0;
      return;
    }
    drag(g, cStroke[bi]!, k.x, k.y);
    k.x += DRAG.x;
    k.y += DRAG.y;
    if (best < 0) {
      k.x -= bx * best;
      k.y -= by * best;
    }
    if (by > -0.5) k.onGround = 0;
    return;
  }

  const age = DROP.life - k.life;
  k.vy += MOVE.gravity * 0.55 * g.level.gravity * sdt;
  const fall = DROP.fall * Math.sqrt(g.level.gravity);
  if (k.vy > fall) k.vy = Math.max(fall, k.vy - 5200 * sdt);
  // Sway like paper once it is no longer being thrown about.
  const calm = k.vy > 60 ? 1 : 0;
  const sway = Math.cos(age * DROP.swayRate + k.id * 1.7) * DROP.sway * calm;
  k.vx += (sway - k.vx) * Math.min(1, 0.05 * dt);
  k.rot = Math.sin(age * DROP.swayRate + k.id * 1.7) * 0.7;

  const x1 = k.x + k.vx * sdt;
  const y1 = k.y + k.vy * sdt;
  const t = castStage(w, g, k.x, k.y, x1, y1, R);
  if (t > 1) {
    k.x = x1;
    k.y = y1;
    return;
  }
  k.x += (x1 - k.x) * t;
  k.y += (y1 - k.y) * t;
  if (CAST.y < -0.55) {
    k.onGround = 1;
    k.vx = k.vy = 0;
    // Lie flat on the slope.
    k.rot = Math.atan2(CAST.x, -CAST.y);
    return;
  }
  const vn = k.vx * CAST.x + k.vy * CAST.y;
  k.vx -= CAST.x * vn * 1.3;
  k.vy -= CAST.y * vn * 1.3;
  k.x += CAST.x * 0.2;
  k.y += CAST.y * 0.2;
}

function grab(w: World, k: Pickup, out: Out): boolean {
  if (DROP.life - k.life < DROP.settle || w.phase === Phase.Intro) return false;
  let best = 1e9;
  let who = -1;
  for (const p of w.players) {
    if (
      !p.alive ||
      p.weapon !== W.None ||
      p.stun > 0 ||
      p.tumble > 0 ||
      p.freeze > 0
    )
      continue;
    // Not back into the hand that just threw it.
    if (p.cool > 0 && p.actT < 12) continue;
    const dx = Math.abs(p.x - k.x);
    const dy = Math.abs(p.y - k.y);
    if (dx > DROP.reachX || dy > DROP.reachY) continue;
    const d = dx + dy;
    if (d < best) {
      best = d;
      who = p.slot;
    }
  }
  if (who < 0) return false;
  const p = w.players[who]!;
  p.weapon = k.weapon;
  p.ammo = k.ammo;
  const guarding = p.blockT;
  interrupt(p);
  p.blockT = guarding;
  p.cool = Math.max(4, Math.min(p.cool, 8));
  emit(w, out, Ev.PickUp, { a: who, b: who, k: k.weapon, x: k.x, y: k.y });
  return true;
}

/** Let the next talisman fall when its time comes. */
export function stepDrops(w: World, dt: number, out: Out): void {
  w.dropIn -= dt;
  if (w.dropIn > 0) return;
  let n = 0;
  for (const p of w.players) if (p.alive) n++;
  const mean =
    DROP.every2 +
    (DROP.every6 - DROP.every2) * Math.max(0, Math.min(1, (n - 2) / 4));
  w.dropIn = mean * (0.67 + 0.66 * roll(w));
  if (
    w.phase === Phase.Fight &&
    w.levelT < DROP.first + DROP.opening * (n / 2 - 1.01)
  )
    w.dropIn = DROP.opening;
  if (w.pickups.length >= DROP.max || n === 0) return;

  let total = 0;
  for (const i of WEAPONS) total += i.weight;
  let r = roll(w) * total;
  let info = WEAPONS[1]!;
  for (const i of WEAPONS) {
    if (i.weight <= 0) continue;
    info = i;
    if ((r -= i.weight) < 0) break;
  }

  const { drops } = LEVELS[w.level]!;
  let span = 0;
  for (const d of drops) span += Math.max(1, d[1] - d[0]);
  let x = 960;
  let s = roll(w) * span;
  for (const d of drops) {
    const len = Math.max(1, d[1] - d[0]);
    x = d[0] + Math.min(s, len);
    if ((s -= len) < 0) break;
  }
  w.pickups.push({
    id: w.nextId++,
    weapon: info.id,
    ammo: info.ammo,
    x,
    y: DROP.y,
    vx: 0,
    vy: 200,
    rot: 0,
    onGround: 0,
    life: DROP.life,
  });
  emit(w, out, Ev.Drop, { k: info.id, x, y: DROP.y });
}
