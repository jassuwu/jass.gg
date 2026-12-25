/** The simulation. See api.ts for the contract. */
import { KILL, MAX_PLAYERS } from "../constants.ts";
import { LEVELS } from "../levels/index.ts";
import {
  HitKind,
  Mat,
  Phase,
  type Input,
  type SimEvent,
  type World,
} from "../types.ts";
import { breakChunk, credit, kill } from "./combat.ts";
import { control } from "./fighter.ts";
import { geoAt, levelDt, type Geo } from "./geo.ts";
import { stepHazards } from "./hazards.ts";
import { moveFighter, stoodOn } from "./move.ts";
import { stepDrops, stepPickups } from "./pickups.ts";
import { stepProjectiles } from "./projectiles.ts";
import { beginPhase, endPhase, suddenDeath } from "./rounds.ts";
import { CRUMBLE_TICKS, MOVE } from "./tuning.ts";
import { landBlows } from "./weapons.ts";

export {
  addPlayer,
  cloneWorld,
  copyWorld,
  createWorld,
  removePlayer,
} from "./world.ts";
export { startMatch, toLobby } from "./rounds.ts";

const push = new Float64Array(MAX_PLAYERS);

export function step(
  w: World,
  inputs: readonly (Input | undefined)[],
  out?: SimEvent[],
): void {
  w.tick++;
  beginPhase(w, out);
  const dt = w.ts;
  const level = LEVELS[w.level]!;
  const g = geoAt(w);
  const ps = w.players;

  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    if (p.alive) control(w, g, p, inputs[i], dt, out);
    else if (p.active) {
      p.lastHitT += dt;
      p.buttons = 0;
    }
  }
  if (w.phase !== Phase.Intro) apart(w, dt);
  else push.fill(0);
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    if (!p.alive) continue;
    if (p.freeze > 0) hold(w, g, i, dt, out);
    else moveFighter(w, g, p, out, dt, push[i]!);
  }

  if (w.phase !== Phase.Intro) {
    for (let i = 0; i < ps.length; i++)
      if (ps[i]!.alive && ps[i]!.act) landBlows(w, g, ps[i]!, out);
    if (w.projectiles.length) stepProjectiles(w, g, dt, out);
    if (w.phase === Phase.Fight || w.phase === Phase.Lobby)
      stepDrops(w, dt, out);
    if (w.pickups.length) stepPickups(w, g, dt, out);
    dryPaint(w, dt);
    if (g.crumble.length) crumble(w, g, dt, out);
    suddenDeath(w, g, dt, out);
    stepHazards(w, level, dt, out);
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]!;
      if (
        p.alive &&
        !(
          p.x > KILL.left &&
          p.x < KILL.right &&
          p.y > KILL.top &&
          p.y < KILL.bottom
        )
      )
        kill(w, out, i, HitKind.Fall, credit(p));
    }
  }
  w.levelT += levelDt(w);
  endPhase(w, g, out);
}

/** Hit-stop: the body hangs still, but the ink under it does not. */
function hold(
  w: World,
  g: Geo,
  i: number,
  dt: number,
  out: SimEvent[] | undefined,
): void {
  if (!g.hasMoving) return;
  const p = w.players[i]!;
  const { vx, vy } = p;
  p.vx = p.vy = 0;
  moveFighter(w, g, p, out, dt, 0);
  p.vx = vx;
  p.vy = vy;
}

/** Bodies are soft: they shoulder each other aside instead of colliding. */
function apart(w: World, dt: number): void {
  const ps = w.players;
  push.fill(0);
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j]!;
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dy = Math.abs(b.y - a.y);
      const adx = Math.abs(dx);
      if (adx >= MOVE.apartX || dy >= MOVE.apartY) continue;
      const f = (1 - adx / MOVE.apartX) * MOVE.apart * dt * (dx < 0 ? -1 : 1);
      if (a.freeze <= 0) push[i]! -= f;
      if (b.freeze <= 0) push[j]! += f;
    }
  }
}

function dryPaint(w: World, dt: number): void {
  const list = w.paint;
  if (!list.length) return;
  let j = 0;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    p.life -= dt;
    if (p.life > 0) list[j++] = p;
  }
  list.length = j;
}

/** Brittle ink starts to go the moment it is stood on, along with its neighbours, and does not stop. */
function crumble(
  w: World,
  g: Geo,
  dt: number,
  out: SimEvent[] | undefined,
): void {
  if (w.phase !== Phase.Intro) {
    for (const p of w.players) {
      if (!p.alive || !p.onGround) continue;
      const c = stoodOn[p.slot]!;
      if (c < 0 || g.mat[c] !== Mat.Crumble) continue;
      for (let i = Math.max(0, c - 1); i <= c + 1 && i < g.n; i++) {
        if (g.stroke[i] !== g.stroke[c]) continue;
        const full = g.level.strokes[g.stroke[i]!]!.hp;
        if (w.chunks[i] === full && full > 1) w.chunks[i] = full - 1;
      }
    }
  }
  const t = w.levelT;
  for (let k = 0; k < g.crumble.length; k++) {
    const c = g.crumble[k]!;
    const hp = w.chunks[c]!;
    const full = g.level.strokes[g.stroke[c]!]!.hp;
    if (hp === 0 || hp >= full) continue;
    // Whole points of hp only, spread evenly over scaled time.
    const rate = full / CRUMBLE_TICKS;
    const d = Math.floor((t + dt) * rate) - Math.floor(t * rate);
    if (d >= hp) breakChunk(w, out, c);
    else w.chunks[c] = hp - d;
  }
}
