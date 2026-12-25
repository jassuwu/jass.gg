/** The shape of a match: writing the stage, fighting on it, letting it fall apart, stamping the seal. */
import { LEVELS } from "../levels/index.ts";
import { Ev, Phase, type World } from "../types.ts";
import { breakChunk, emit, type Out } from "./combat.ts";
import type { Geo } from "./geo.ts";
import {
  DOUBLE_KO_TICKS,
  INTRO_TICKS,
  LOBBY_REGROW,
  RESPAWN_TICKS,
  ROUND_END_TICKS,
  SLOWMO,
  SUDDEN_DEATH,
  SUDDEN_LENGTH,
  SUDDEN_WARN,
} from "./tuning.ts";
import { lobbyLevel, placeAll, respawn, roll, setStage } from "./world.ts";

function enter(w: World, phase: number): void {
  w.phase = phase;
  w.phaseT = 0;
  w.ts = 1;
}

function pickLevel(w: World): number {
  const close = w.players.some((p) => p.active && p.wins >= w.target - 1);
  let pool: number[] = [];
  const want = close ? "final" : "normal";
  LEVELS.forEach((l, i) => l.pool === want && i !== w.level && pool.push(i));
  if (!pool.length)
    LEVELS.forEach(
      (l, i) => l.pool === "normal" && i !== w.level && pool.push(i),
    );
  if (!pool.length) pool = [w.level];
  return pool[Math.floor(roll(w) * pool.length)]!;
}

function nextRound(w: World): void {
  setStage(w, pickLevel(w));
  w.round++;
  w.winner = -1;
  placeAll(w);
  enter(w, Phase.Intro);
}

export function startMatch(w: World): void {
  for (const p of w.players) p.wins = p.kills = p.deaths = 0;
  w.round = 0;
  nextRound(w);
}

export function toLobby(w: World): void {
  setStage(w, lobbyLevel());
  w.round = 0;
  w.winner = -1;
  for (const p of w.players) p.alive = p.wins = p.kills = p.deaths = 0;
  for (const p of w.players) if (p.active) respawn(w, p);
  enter(w, Phase.Lobby);
}

/** Start of a tick: announce a new phase, set the speed of time. */
export function beginPhase(w: World, out: Out): void {
  if (w.phaseT === 0)
    emit(w, out, Ev.Phase, { k: w.phase, v: w.round, a: w.winner });
  w.phaseT++;
  if (w.phase === Phase.RoundEnd) {
    const t = Math.max(0, Math.min(1, (w.phaseT - SLOWMO.hold) / SLOWMO.ease));
    w.ts = SLOWMO.floor + (1 - SLOWMO.floor) * t * t * (3 - 2 * t);
  } else if (w.phase !== Phase.Fight) w.ts = 1; // During a fight the room may set the pace; enter() starts each at 1.
}

/** End of a tick: is it over? */
export function endPhase(w: World, g: Geo, out: Out): void {
  switch (w.phase) {
    case Phase.Lobby:
      for (const p of w.players) {
        if (!p.active || p.alive || p.lastHitT < RESPAWN_TICKS) continue;
        respawn(w, p);
        emit(w, out, Ev.Respawn, { a: p.slot, b: p.slot, x: p.x, y: p.y });
      }
      regrow(w, g);
      return;
    case Phase.Intro:
      if (w.phaseT >= INTRO_TICKS) enter(w, Phase.Fight);
      return;
    case Phase.Fight:
      judge(w);
      return;
    case Phase.RoundEnd:
      if (w.phaseT < ROUND_END_TICKS) return;
      if (w.players.some((p) => p.active && p.wins >= w.target))
        enter(w, Phase.MatchEnd);
      else nextRound(w);
      return;
  }
}

function judge(w: World): void {
  let active = 0;
  let alive = 0;
  let last = -1;
  let sinceDeath = 999;
  for (const p of w.players) {
    if (!p.active) continue;
    active++;
    if (p.alive) {
      alive++;
      last = p.slot;
    } else sinceDeath = Math.min(sinceDeath, p.lastHitT);
  }
  // Alone on the paper is practice, not victory.
  if (alive > 1 || (alive === 1 && active === 1) || active === 0) return;
  // Give a dying blow time to land: trades are draws.
  if (alive === 1 && sinceDeath < DOUBLE_KO_TICKS) return;
  w.winner = alive === 1 ? last : -1;
  if (alive === 1) w.players[last]!.wins++;
  enter(w, Phase.RoundEnd);
}

/** The ink has dried. From the outside in, it goes. */
export function suddenDeath(w: World, g: Geo, dt: number, out: Out): void {
  if (w.phase !== Phase.Fight || w.levelT + dt < SUDDEN_DEATH - SUDDEN_WARN)
    return;
  const rate = g.n / SUDDEN_LENGTH;
  const t = w.levelT + dt - SUDDEN_DEATH;
  const gone = Math.min(
    g.n,
    Math.floor(Math.max(0, t) * rate) + (t > 0 ? 1 : 0),
  );
  for (let i = Math.max(0, gone - 4); i < gone; i++)
    breakChunk(w, out, g.order[i]!);
  const dry = Math.min(g.n, Math.ceil(Math.max(0, t + SUDDEN_WARN) * rate));
  for (let i = gone; i < dry; i++) {
    const c = g.order[i]!;
    if (w.chunks[c]! > 12) w.chunks[c] = 12;
  }
}

/** The lobby's ink heals, one stroke segment at a time, never through somebody. */
function regrow(w: World, g: Geo): void {
  if (w.tick % LOBBY_REGROW !== 0) return;
  const { strokes } = LEVELS[w.level]!;
  for (let k = 0; k < g.n; k++) {
    const c = (k + w.tick / LOBBY_REGROW) % g.n;
    const full = strokes[g.stroke[c]!]?.hp ?? 0;
    if (w.chunks[c]! >= full) continue;
    const x = (g.ax[c]! + g.bx[c]!) / 2;
    const y = (g.ay[c]! + g.by[c]!) / 2;
    if (
      w.players.some(
        (p) => p.alive && Math.abs(p.x - x) < 75 && Math.abs(p.y - y) < 100,
      )
    )
      continue;
    w.chunks[c] = full;
    return;
  }
}
