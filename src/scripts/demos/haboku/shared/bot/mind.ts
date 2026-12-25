/**
 * The mind: what do I want right now? Runs every so often (faster with skill), in moods coloured by
 * personality, and hands a destination or some footwork to the legs and a victim to the arms.
 */
import { BODY_H, KILL, MAX_PLAYERS } from "../constants.ts";
import { LEVELS } from "../levels/index.ts";
import { Hz, type LevelDef } from "../levels/types.ts";
import { hash } from "../rng.ts";
import { SUDDEN_DEATH, SUDDEN_LENGTH, SUDDEN_WARN } from "../sim/tuning.ts";
import {
  Act,
  Btn,
  Mat,
  P,
  Phase,
  W,
  type Input,
  type PlayerState,
  type World,
} from "../types.ts";
import type { Bot } from "./api.ts";
import {
  armsTick,
  angleDiff,
  newArms,
  RANGE,
  type Arms,
  type Intent,
} from "./arms.ts";
import { deadlyNear, lookAhead, rayClear, sweptIn } from "./geo.ts";
import { study, nodeNear, nodePos, standable, type Nav } from "./graph.ts";
import {
  legsTick,
  makeLegs,
  safeStep,
  senseLegs,
  setGoal,
  type Legs,
} from "./legs.ts";
import {
  personaOf,
  skillOf,
  stream,
  type Persona,
  type Skill,
} from "./persona.ts";
import {
  newMemory,
  newSeen,
  recall,
  remember,
  type Memory,
  type Seen,
} from "./sense.ts";

export const Mode = {
  Idle: 0,
  Fetch: 1,
  Fight: 2,
  Escape: 3,
  Hide: 4,
  Gloat: 5,
} as const;

export interface Brain extends Bot {
  readonly persona: Persona;
  readonly skill: Skill;
  mode: number;
  legs: Legs | null;
  /** For tests and the arena. */
  readonly stuck: number;
  readonly target: number;
}

/** How much each weapon is wanted, before taste. */
const WORTH: Record<number, number> = {
  [W.Katana]: 1.1,
  [W.Yari]: 1.05,
  [W.Yumi]: 0.95,
  [W.Teppo]: 1,
  [W.Dokyu]: 0.9,
  [W.Shuriken]: 0.8,
  [W.Bakudan]: 0.95,
  [W.Kaze]: 0.7,
  [W.Hi]: 0.85,
  [W.Kaminari]: 1.1,
  [W.Kusari]: 0.6,
  [W.Fude]: 0.35,
  [W.Ryu]: 1.6,
};

const FEET = BODY_H / 2;

export function makeBrain(slot: number, skill: number, seed: number): Brain {
  // Temperament follows the seed alone; the dice after that are the slot's own.
  const who = personaOf(
    stream(Math.imul(seed | 0, 0x9e3779b1) ^ 0x2545f491),
    slot,
  );
  const rand = stream(
    Math.imul((seed | 0) + 1, 0x9e3779b1) ^ Math.imul(slot + 1, 0x85ebca6b),
  );
  for (let i = 0; i < 4; i++) rand();
  const sk = skillOf(skill);
  const mem: Memory = newMemory();
  const arms: Arms = newArms();
  const seen: Seen = newSeen();
  const spare: Seen = newSeen();
  const it: Intent = {
    foe: -1,
    seen,
    los: false,
    crowd: 0,
    peace: false,
    gaze: 0,
  };
  const out: Input = { buttons: 0, aim: 0 };
  /** Whom this one simply does not like. Keeps bots from all picking the same victim. */
  const grudge = Array.from(
    { length: MAX_PLAYERS },
    () => (rand() - 0.5) * 0.5,
  );

  let L: Legs | null = null;
  let level: LevelDef | null = null;
  let learning: LevelDef | null = null;
  let studied = 0;
  let order: Float64Array = new Float64Array(0);
  let round = -1;
  let lastT = -1;
  let next = 0;
  let losAt = -99;
  let pickup = -1;
  let strafe = 0;
  let strafeT = 0;
  let mood = 0; // ticks of gloating / dazing left
  let moodKind = 0;
  let wasAlive = 0;
  let foesWere = 0;
  let nerve = 0; // committed to an attack run until this tick
  let guardAt = -99;
  let noticed = -1;
  let noticedN = 0;
  let lookAt = 0;
  let paintT = 0;
  let stood = -1;
  let letGo = 0;
  /** When something last happened to this one or its target. */
  let livelyT = 0;
  let livelyHp = 0;
  let bored = false;
  /** When the foe was last in plain sight. */
  let sawT = 0;
  /** A talisman that turned out to be out of reach, and until when to ignore it. */
  let sour = -1;
  let sourT = 0;
  let seaTick = 0;
  let seaY = 0;
  let seaV = 0;

  const self: Brain = {
    slot,
    persona: who,
    skill: sk,
    mode: Mode.Idle,
    get legs() {
      return L;
    },
    set legs(_v) {},
    get stuck() {
      return L ? L.stuck : 0;
    },
    get target() {
      return it.foe;
    },
    think,
  };
  return self;

  // -------------------------------------------------------------- per tick

  function think(w: World): Input {
    const p = w.players[slot];
    out.buttons = 0;
    remember(mem, w);
    const lv = LEVELS[w.level] ?? LEVELS[0];
    if (lv !== level) {
      if (lv !== learning) {
        learning = lv;
        studied = 0;
      }
      // Learning a stage is spread over the intro, or over a moment of looking around in the lobby.
      // The wait does not depend on whether somebody else already knows it, so replays agree.
      if (
        w.phase === Phase.Intro ||
        (w.phase === Phase.Lobby && studied < 40)
      ) {
        studied++;
        study(lv, w.tick);
        if (p) lookAround(w, p);
        out.aim = arms.aim;
        return out;
      }
      level = lv;
      L = makeLegs(lv, rand, sk.sloppy, Math.round(46 - sk.react * 0.9), slot);
      order = fallOrder(L.nav, lv);
      reset();
    }
    if (w.round !== round || w.levelT < lastT) {
      round = w.round;
      reset();
    }
    lastT = w.levelT;
    if (!p || !p.active || !p.alive || !L) {
      wasAlive = 0;
      out.aim = arms.aim;
      return out;
    }
    if (!wasAlive) {
      wasAlive = 1;
      arms.aim = p.aim;
      reset();
    }

    if (w.phase === Phase.Intro) {
      lookAround(w, p);
      out.aim = arms.aim;
      return out;
    }

    senseLegs(L, w, p);
    const env = L.env;
    readHazards(w, lv, env);

    if (it.foe >= 0) recall(mem, w, it.foe, sk.react, seen);
    if (w.tick >= next || alarmed(w, p)) decide(w, p, L);
    if (it.foe >= 0 && w.tick - losAt >= 5) look(w, p, L);
    if (it.los) sawT = w.levelT;
    if (mood > 0) mood--;

    threats(w, p);
    footwork(w, p, L);
    let b = legsTick(L, w, p);
    it.peace =
      (mood > 0 && moodKind !== 2) ||
      w.phase === Phase.RoundEnd ||
      w.phase === Phase.MatchEnd;
    if (letGo) {
      letGo = 0;
      b |= Btn.Throw;
    }
    b |= paintWay(w, p, L);
    b |= armsTick(arms, w, p, L, it, sk, who, rand);
    // Lunges and recoil bend a jump. Not next to ink that kills.
    if (
      b & Btn.Attack &&
      !p.onGround &&
      L.nav.settle &&
      !L.doomed &&
      !(p.buttons & Btn.Attack) &&
      deadlyNear(L.nav.g, w, p.x, p.y, 200)
    ) {
      b &= ~Btn.Attack;
    }
    if (mood > 0) b = moodMove(w, p, b);
    out.buttons = b;
    out.aim = arms.aim;
    return out;
  }

  function reset(): void {
    next = 0;
    it.foe = -1;
    pickup = -1;
    mood = 0;
    nerve = 0;
    losAt = -99;
    foesWere = 0;
    livelyT = 0;
    sawT = 0;
    bored = false;
    stood = -1;
    sour = -1;
    arms.guard = arms.held = arms.press = arms.burst = arms.toss = 0;
    if (L) {
      L.planT = -1;
      L.goal = -1;
      L.node = -1;
      L.edge = -1;
      L.free = 0;
      L.doomed = 0;
      L.recI = 0;
      L.stuck = L.still = 0;
    }
  }

  function lookAround(w: World, p: PlayerState): void {
    // Size people up while the stage is being written.
    if (rand() < 0.03) lookAt = Math.floor(rand() * MAX_PLAYERS);
    const q = w.players[lookAt];
    const a =
      q && q.active && lookAt !== slot
        ? Math.atan2(q.y - p.y, q.x - p.x)
        : p.x < 960
          ? 0
          : Math.PI;
    arms.aim += angleDiff(a, arms.aim) * 0.12;
    it.gaze = a;
  }

  /** Things that cannot wait for the next scheduled thought. */
  function alarmed(w: World, p: PlayerState): boolean {
    if (!L) return false;
    if (self.mode === Mode.Fight && it.foe >= 0 && !w.players[it.foe].alive)
      return next - w.tick > sk.react && w.tick % 4 === 0;
    if (
      self.mode === Mode.Fetch &&
      (p.weapon !== W.None || !w.pickups.some((k) => k.id === pickup))
    )
      return w.tick % 5 === 0;
    if (L.node >= 0 && L.risk[L.node] > 90 && self.mode !== Mode.Escape)
      return w.tick % 5 === 0;
    return false;
  }

  // -------------------------------------------------------------- the stage

  function readHazards(w: World, lv: LevelDef, env: Legs["env"]): void {
    env.sea = 1e9;
    env.seaV = 0;
    env.wind = 0;
    for (const h of lv.hazards) {
      if (h.type === Hz.Sea) env.sea = w.hz[0];
      else if (h.type === Hz.Flood) {
        env.sea = w.hz[0] || 1e9;
        env.seaV = seaRise(w);
      } else if (h.type === Hz.Wind) env.wind = w.hz[1] || 0;
    }
  }
  function seaRise(w: World): number {
    // Judge the speed by eye: compare with where the water was a while ago.
    if (w.tick - seaTick > 40 || w.hz[0] > seaY) {
      seaV =
        seaTick > 0 && w.tick - seaTick < 200
          ? Math.min(0, (w.hz[0] - seaY) / (w.tick - seaTick))
          : 0;
      seaTick = w.tick;
      seaY = w.hz[0];
    }
    return seaV;
  }

  function assess(w: World, L: Legs): void {
    const nav = L.nav;
    const risk = L.risk;
    const env = L.env;
    const sudden =
      w.phase === Phase.Fight ? (w.levelT - SUDDEN_DEATH) / SUDDEN_LENGTH : -1;
    // How far ahead this one bothers to look, as a share of the stage.
    const wary =
      0.08 + who.fear * 0.12 + (2 - Math.min(2, sk.react / 12)) * 0.05;
    // Ink that kills on the move: people who know the stage are gone before it arrives.
    const horizon = L.foresight * 3.6;
    const sweeps =
      nav.perilous && nav.settle ? lookAhead(nav.g, w, horizon) : 0;
    for (let i = 0; i < nav.n; i++) {
      const k = nav.seg[i];
      if (!w.chunks[k]) {
        risk[i] = Infinity;
        continue;
      }
      let r = 0;
      let y = nav.y[i];
      let x = nav.x[i];
      if (nav.g.moves[k]) {
        if (!standable(nav, i, w.levelT + 15)) {
          risk[i] = standable(nav, i, w.levelT) ? 200 : Infinity;
          continue;
        }
        const q = nodePos(nav, i, w.levelT + 20);
        x = q.x;
        y = q.y;
        r += standable(nav, i, w.levelT + 90) ? 4 : 70;
      }
      if (env.sea < 1e8) {
        const gap = env.sea - (y + FEET);
        if (gap < 4) {
          risk[i] = Infinity;
          continue;
        }
        if (env.seaV < 0 && gap < -env.seaV * 260)
          r += 160 * (1 - gap / (-env.seaV * 260));
        else if (gap < 26) r += 12;
      }
      if (sweeps) {
        const t = sweptIn(x, y);
        if (t < horizon) r += 60 + 120 * (1 - t / horizon);
      }
      if (nav.g.mat[k] === Mat.Crumble) r += 14;
      if (sudden > -0.12) {
        const left = order[k] - sudden;
        if (left < SUDDEN_WARN / SUDDEN_LENGTH) r += 320;
        else if (left < wary) r += 110 * (1 - left / wary);
      }
      for (let j = 0; j < w.projectiles.length; j++) {
        const b = w.projectiles[j];
        if (b.kind !== P.Bomb || b.age < sk.react * 0.7) continue;
        const d = Math.abs(b.x - x) + Math.abs(b.y - y);
        if (d < 230) r += 120;
      }
      if (x < KILL.left + 80 || x > KILL.right - 80) r += 60;
      risk[i] = r;
    }
  }

  /** Node last stood on: where all plans start from, even in mid-air. */
  function base(L: Legs): number {
    if (L.node >= 0) stood = L.node;
    return stood;
  }
  /** Can this one get to node i from here, as far as it knows? */
  function canReach(L: Legs, i: number): boolean {
    const b = base(L);
    return b < 0 || L.nav.reach[b * L.nav.n + i] === 1;
  }
  /** Attainable node closest to a spot. */
  function closestTo(w: World, L: Legs, x: number, y: number): number {
    const nav = L.nav;
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < nav.n; i++) {
      if (L.risk[i] > 100 || !canReach(L, i)) continue;
      const q = nodePos(nav, i, w.levelT);
      const d = Math.abs(q.x - x) + Math.abs(q.y - y) * 1.2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  // -------------------------------------------------------------- decisions

  function decide(w: World, p: PlayerState, L: Legs): void {
    next = w.tick + Math.round(sk.think * (0.7 + rand() * 0.6));
    assess(w, L);

    let foes = 0;
    for (const q of w.players)
      if (q.active && q.alive && q.slot !== slot) foes++;
    if (foes < foesWere && foes === 0 && mood <= 0) startMood(1, 200);
    else if (
      foes < foesWere &&
      rand() < who.flair * 0.7 &&
      foes > 0 &&
      nobodyNear(w, p, 420)
    )
      startMood(1, 36 + rand() * 40);
    foesWere = foes;
    const hp =
      p.hp +
      p.kills * 1000 +
      (it.foe >= 0 ? w.players[it.foe].hp : 0) +
      it.foe * 7;
    if (hp !== livelyHp) {
      livelyHp = hp;
      livelyT = w.levelT;
    }
    bored = w.levelT - livelyT > 330 - who.fury * 150;
    if (bored && nerve < w.tick) nerve = w.tick + 120;

    // The odd blank moment. Everybody has them, beginners more.
    if (mood <= 0 && rand() < sk.daze * 0.5)
      startMood(2, sk.react + rand() * 26);

    // Get off ground that is about to go.
    if (L.node >= 0 && L.risk[L.node] > 90) {
      self.mode = Mode.Escape;
      const g = refuge(w, p, L);
      if (g >= 0) {
        setGoal(L, w, g);
        L.free = 0;
        chooseFoe(w, p);
        next = w.tick + 12;
        return;
      }
    }

    chooseFoe(w, p);
    const want = shopping(w, p, L);
    const hurt = p.hp < 38 ? 1 : 0;

    if (want >= 0) {
      const k = w.pickups[want];
      pickup = k.id;
      self.mode = Mode.Fetch;
      goPickup(w, L, want);
      return;
    }
    pickup = -1;

    if (it.foe < 0) {
      self.mode = Mode.Idle;
      if (rand() < 0.35 || L.goal < 0) setGoal(L, w, wander(w, p, L));
      return;
    }
    const unarmed = p.weapon === W.None;
    if (
      (who.fear * (hurt ? 1 : 0.45) + (unarmed ? 0.15 : 0)) *
        (nerve > w.tick ? 0.3 : 1) *
        (bored ? 0.3 : 1) >
      0.55 + rand() * 0.45
    ) {
      self.mode = Mode.Hide;
      setGoal(L, w, hideout(w, p, L));
      return;
    }
    self.mode = Mode.Fight;
    if (rand() < 0.1 + who.fury * 0.3) nerve = w.tick + 60 + rand() * 90;
    position(w, p, L);
  }

  function startMood(kind: number, t: number): void {
    mood = Math.round(t);
    moodKind = kind;
  }

  function nobodyNear(w: World, p: PlayerState, r: number): boolean {
    for (const q of w.players) {
      if (
        q.active &&
        q.alive &&
        q.slot !== slot &&
        Math.abs(q.x - p.x) < r &&
        Math.abs(q.y - p.y) < r
      )
        return false;
    }
    return true;
  }

  function chooseFoe(w: World, p: PlayerState): void {
    let best = -1;
    let bs = -Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (i === slot) continue;
      recall(mem, w, i, sk.react * 0.6, spare);
      const q = w.players[i];
      if (!spare.alive || !q.alive) continue;
      const d = Math.abs(spare.x - p.x) + Math.abs(spare.y - p.y) * 1.3;
      let s = -d / 420 + grudge[i];
      if (i === it.foe) s += 0.45;
      if (q.hp < 40) s += 0.35 + who.fury * 0.2;
      if (p.lastHitBy === i && p.lastHitT < 240) s += who.spite * 0.9;
      if (spare.limp) s += 0.3;
      if (q.inv > 0) s -= 1.5;
      if (spare.weapon !== W.None) s -= who.fear * 0.5;
      if (L && w.players[i].onGround) {
        const n = nodeNear(L.nav, w, spare.x, spare.y, -9, 120);
        if (n >= 0 && !canReach(L, n)) s -= bored ? 1.5 : 0.5;
      }
      s += rand() * sk.daze * 2;
      if (s > bs) {
        bs = s;
        best = i;
      }
    }
    if (best !== it.foe) {
      it.foe = best;
      losAt = -99;
    }
    it.crowd = 0;
    if (best >= 0) {
      recall(mem, w, best, sk.react, seen);
      for (const q of w.players) {
        if (
          q.slot !== best &&
          q.slot !== slot &&
          q.active &&
          q.alive &&
          Math.abs(q.x - seen.x) < 170 &&
          Math.abs(q.y - seen.y) < 120
        )
          it.crowd++;
      }
    }
  }

  function look(w: World, p: PlayerState, L: Legs): void {
    losAt = w.tick;
    it.los =
      seen.alive === 1 &&
      rayClear(L.nav.g, w, p.x, p.y - 14, seen.x, seen.y - 14) >= 0.98;
    if (!it.los && seen.alive)
      it.los = rayClear(L.nav.g, w, p.x, p.y - 14, seen.x, seen.y - 40) >= 0.98;
  }

  /** Index of a talisman worth going for, or -1. */
  function shopping(w: World, p: PlayerState, L: Legs): number {
    if (!w.pickups.length) return -1;
    const armed = p.weapon !== W.None;
    const low = armed && p.ammo <= 1 ? 1 : 0;
    // Armed fighters cannot pick up. Collectors throw what they have at somebody and go shopping.
    if (armed && !low && !(who.greed > 0.8 && rand() < 0.05)) return -1;
    let best = -1;
    let bs = armed
      ? 0.25
      : -0.55 +
        who.fury * (it.foe >= 0 && closeTo(p, 170) ? 0.5 : 0.1) -
        (nerve > w.tick ? 0 : 0.1);
    for (let i = 0; i < w.pickups.length; i++) {
      const k = w.pickups[i];
      const mine = (WORTH[k.weapon] ?? 0.5) * (0.6 + who.greed * 0.6);
      const d =
        Math.abs(k.x - p.x) + Math.abs(k.y - p.y) * (k.onGround ? 1.2 : 0.4);
      let s = mine - d / (700 + who.greed * 500);
      if (k.id === pickup) s += 0.35;
      // Somebody else will be there long before me.
      for (const q of w.players) {
        if (q.slot === slot || !q.active || !q.alive || q.weapon !== W.None)
          continue;
        const dq = Math.abs(k.x - q.x) + Math.abs(k.y - q.y);
        if (dq < d * 0.45) s -= 0.3 * (1 - who.fury * 0.7);
      }
      if (k.y > KILL.bottom - 180 || (k.id === sour && w.tick < sourT))
        continue;
      if (s <= bs) continue;
      const n = landingNode(w, L, i);
      if (n < 0 || !canReach(L, n)) continue;
      bs = s;
      best = i;
    }
    return best;
  }

  /** Node where a talisman is or will come to rest. */
  function landingNode(w: World, L: Legs, i: number): number {
    const k = w.pickups[i];
    if (k.onGround) return nodeNear(L.nav, w, k.x, k.y - 24, -9, 120);
    const nav = L.nav;
    let best = -1;
    let by = Infinity;
    for (let n = 0; n < nav.n; n++) {
      if (L.risk[n] === Infinity) continue;
      let x = nav.x[n];
      let y = nav.y[n];
      if (nav.g.moves[nav.seg[n]]) {
        const q = nodePos(nav, n, w.levelT + 30);
        x = q.x;
        y = q.y;
      }
      if (Math.abs(x - k.x) > 46 || y + FEET < k.y) continue;
      if (y < by) {
        by = y;
        best = n;
      }
    }
    return best;
  }

  function goPickup(w: World, L: Legs, i: number): void {
    const n = landingNode(w, L, i);
    const k = w.pickups[i];
    if (n < 0) return;
    if (n !== L.goal || !k.onGround)
      setGoal(
        L,
        w,
        n,
        Math.abs(k.x - L.nav.x[n]) < 40 && !L.nav.g.moves[L.nav.seg[n]]
          ? k.x
          : NaN,
      );
    L.free = 0;
    if (L.node >= 0 && L.dist[L.node] === Infinity) {
      sour = k.id;
      sourT = w.tick + 200;
      pickup = -1;
    }
  }

  function closeTo(p: PlayerState, r: number): boolean {
    return (
      seen.alive === 1 &&
      Math.abs(seen.x - p.x) < r &&
      Math.abs(seen.y - p.y) < r
    );
  }

  /** Somewhere to stand from which the weapon in hand makes sense. */
  function position(w: World, p: PlayerState, L: Legs): void {
    const nav = L.nav;
    const R = RANGE[p.weapon] ?? RANGE[W.None];
    if (R.close) {
      const n = nodeNear(
        nav,
        w,
        seen.x + seen.vx * 0.15,
        Math.min(seen.y + (seen.ground ? 0 : 60), KILL.bottom),
        -9,
        420,
      );
      if (n >= 0 && L.risk[n] < 100 && canReach(L, n)) {
        if (n !== L.goal || L.dist[Math.max(0, L.node)] === Infinity)
          setGoal(L, w, n);
        if (L.node < 0 || L.dist[L.node] < Infinity) return;
      }
      // Out of reach. Get as close as the stage allows and wait there, or run out of patience.
      if (rand() < 0.75) {
        const c = closestTo(w, L, seen.x, seen.y);
        if (c >= 0) {
          if (c !== L.goal && c !== L.node && rand() < 0.6) setGoal(L, w, c);
          else if (!it.los && rand() < 0.5) {
            // Nothing to do but wait for them. Nobody waits standing still.
            if (rand() < who.flair * 0.6) startMood(1, 30 + rand() * 40);
            else setGoal(L, w, wander(w, p, L));
          }
          return;
        }
      }
    }
    // Nobody holds a spot for long that shows them nothing: go and find an angle, even a bad one.
    const blind = w.levelT - sawT > 110 + who.calm * 120;
    let best = L.goal;
    let bs = -Infinity;
    for (let k = 0; k < (blind ? 24 : 9); k++) {
      const i =
        k === 0 ? L.goal : k === 1 ? L.node : Math.floor(rand() * nav.n);
      if (i < 0 || i >= nav.n || L.risk[i] === Infinity || !canReach(L, i))
        continue;
      const q = nodePos(nav, i, w.levelT);
      const x = q.x;
      const y = q.y;
      const d = Math.hypot(seen.x - x, seen.y - y);
      let s = -Math.abs(d - R.best) / Math.max(160, R.best);
      if (d < R.near) s -= 0.8 + who.fear;
      if (d > R.far) s -= 1.2;
      s += Math.max(-0.3, Math.min(0.3, (seen.y - y) / 700));
      s -=
        (Math.abs(x - p.x) + Math.abs(y - p.y)) /
        (blind ? 2600 : R.close ? 700 : 1100);
      s -= L.risk[i] / 70;
      if (nav.roomL[i] + nav.roomR[i] < 90) s -= 0.25 * (0.4 + who.fear);
      if (k === 0) s += blind ? -0.2 : 0.3;
      // Fan: have them between me and the drop.
      if (p.weapon === W.Kaze && L.node >= 0)
        s += (x < seen.x ? seen.x > 960 : seen.x < 960) ? 0.3 : -0.1;
      const view = blind ? 2.2 : 0.75;
      if (s > bs - view && !R.close) {
        if (rayClear(nav.g, w, x, y - 14, seen.x, seen.y - 14) >= 0.98)
          s += view;
      }
      if (s > bs) {
        bs = s;
        best = i;
      }
    }
    if (best >= 0 && best !== L.goal) setGoal(L, w, best);
    else if (best >= 0 && L.node >= 0 && L.dist[L.node] === Infinity)
      setGoal(L, w, best);
  }

  function hideout(w: World, p: PlayerState, L: Legs): number {
    const nav = L.nav;
    let best = L.goal;
    let bs = -Infinity;
    for (let k = 0; k < 12; k++) {
      const i = k === 0 ? L.goal : Math.floor(rand() * nav.n);
      if (i < 0 || L.risk[i] === Infinity || !canReach(L, i)) continue;
      const q = nodePos(nav, i, w.levelT);
      let near = 900;
      for (const f of w.players) {
        if (f.active && f.alive && f.slot !== slot)
          near = Math.min(near, Math.hypot(f.x - q.x, f.y - q.y));
      }
      const s =
        near / 500 -
        (Math.abs(q.x - p.x) + Math.abs(q.y - p.y)) / 1300 -
        L.risk[i] / 60 +
        (k === 0 ? 0.25 : 0);
      if (s > bs) {
        bs = s;
        best = i;
      }
    }
    L.free = 0;
    return best;
  }

  function refuge(w: World, p: PlayerState, L: Legs): number {
    const nav = L.nav;
    let best = -1;
    let bs = Infinity;
    for (let i = 0; i < nav.n; i++) {
      const r = L.risk[i];
      if (r === Infinity || !canReach(L, i)) continue;
      const x = nav.x[i];
      const y = nav.y[i];
      let s = r * 4 + Math.abs(x - p.x) * 0.5 + Math.abs(y - p.y) * 0.7;
      if (L.env.seaV < 0) s += y * 0.6;
      if (i === L.goal) s -= 60;
      if (s < bs) {
        bs = s;
        best = i;
      }
    }
    return best;
  }

  function wander(w: World, p: PlayerState, L: Legs): number {
    const nav = L.nav;
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(rand() * nav.n);
      if (L.risk[i] < 40 && canReach(L, i) && Math.abs(nav.x[i] - p.x) < 700)
        return i;
    }
    return L.node;
  }

  // -------------------------------------------------------------- threats

  function threats(w: World, p: PlayerState): void {
    if (arms.guard > 0 || p.guard < 0.2 || p.stun > 0 || p.tumble > 0) return;
    const wait = sk.react * 0.55;
    for (let i = 0; i < w.projectiles.length; i++) {
      const b = w.projectiles[i];
      if (b.owner === slot || b.age < wait || b.life <= 0) continue;
      if (
        b.id === noticed ||
        b.kind === P.Bomb ||
        b.kind === P.Flame ||
        b.stuck >= 0
      )
        continue;
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      if (dx > 520 || dx < -520 || dy > 420 || dy < -420) continue;
      const v2 = b.vx * b.vx + b.vy * b.vy;
      if (v2 < 40000) continue;
      const t = (dx * b.vx + dy * b.vy) / v2; // seconds to closest approach
      if (t < 0 || t > 0.22) continue;
      const mx = dx - b.vx * t;
      const my = dy - b.vy * t;
      if (mx * mx + my * my > 3600) continue;
      noticed = b.id;
      noticedN++;
      const r = rand();
      if (b.kind !== P.Dragon && r < sk.guard) {
        // Timed: raise late so it lands inside the parry window. Otherwise just hide behind it.
        const lag = rand() < sk.parry ? 0 : 6;
        arms.guard = Math.round(t * 60) + 4 + lag;
        arms.guardAim = Math.atan2(-dy, -dx);
      } else if (L && p.onGround && rand() < sk.dodge) {
        L.free = 1;
        L.hop = 1;
        L.hopHold = 16 + rand() * 14;
        L.dir = rand() < 0.5 ? 0 : -b.vy * b.vx > 0 ? 1 : -1;
      }
      return;
    }
    if (it.foe < 0 || arms.press > 0 || arms.held > 0 || w.tick - guardAt < 26)
      return;
    // Somebody winding up within arm's length.
    recall(mem, w, it.foe, sk.react * 0.5, spare);
    if (!spare.alive || spare.limp) return;
    const dx = spare.x - p.x;
    const dy = spare.y - p.y;
    const d = Math.hypot(dx, dy);
    const reach =
      spare.weapon === W.Yari
        ? 235
        : spare.weapon === W.Katana
          ? 185
          : spare.weapon === W.None
            ? 105
            : 0;
    if (d > reach) return;
    if (Math.abs(angleDiff(spare.aim, Math.atan2(-dy, -dx))) > 0.8) return;
    const swinging =
      spare.act === Act.Slash ||
      spare.act === Act.Thrust ||
      spare.act === Act.Punch ||
      spare.act === Act.Kick;
    const chance = swinging
      ? sk.guard * 0.3
      : sk.guard * 0.045 * (0.5 + who.calm * 1.5);
    if (rand() < chance) {
      guardAt = w.tick;
      arms.guard = (rand() < sk.parry ? 9 : 14) + rand() * 10 * who.calm;
      arms.guardAim = Math.atan2(dy, dx);
    }
  }

  // -------------------------------------------------------------- footwork

  function footwork(w: World, p: PlayerState, L: Legs): void {
    L.sink = 0;
    if (strafeT > 0) strafeT--;
    if (self.mode === Mode.Fetch) {
      fetchSteps(w, p, L);
      return;
    }
    if (self.mode !== Mode.Fight || it.foe < 0 || !seen.alive) {
      if (!L.hop) L.free = 0;
      return;
    }
    const R = RANGE[p.weapon] ?? RANGE[W.None];
    const lead = sk.lead * (sk.react / 60);
    const dx = seen.x + seen.vx * lead - p.x;
    const dy = seen.y - p.y;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    const toward = dx > 0 ? 1 : -1;
    const near = R.close
      ? ax < Math.max(260, R.best * 1.5) && ay < 95
      : ax < R.near * 1.3 && ay < 120;
    if (!near || !it.los) {
      if (!L.hop) L.free = 0;
      // Close underneath or above somebody: go up after them, or fall on them.
      if (R.close && ax < 90 && dy > 90 && p.onGround && it.los === false)
        L.sink = 1;
      return;
    }
    L.free = 1;
    const ready = p.cool <= 5 && p.blockT <= 0;
    const brave = nerve > w.tick || who.fury > 0.8;
    if (R.close) {
      let want = ready
        ? R.best
        : brave
          ? R.best
          : R.best * (1.25 + who.calm * 0.35);
      // Spear: never let them inside.
      if (p.weapon === W.Yari) want = R.best * (ready ? 0.95 : 1.15);
      if (who.calm > 0.7 && !brave && ready && !seen.limp) want = R.best * 1.2;
      if (seen.limp) want = R.best * 0.75;
      if (ax > want + 14) L.dir = toward;
      else if (
        ax < want - 34 &&
        (!ready || p.weapon === W.Yari || who.fear > 0.5)
      )
        L.dir = -toward;
      else if (strafeT > 0) L.dir = strafe;
      else {
        L.dir = 0;
        if (rand() < 0.03) {
          strafe = rand() < 0.5 + who.fury * 0.3 ? toward : -toward;
          strafeT = 5 + rand() * 12;
        }
      }
      // Jump in: over a guard, over a spear, or because it looks good.
      const itch =
        0.004 +
        who.flair * 0.02 +
        (seen.blockT > 0 ? 0.03 * (1 - sk.daze) : 0) +
        (dy < -50 ? 0.06 : 0);
      if (p.onGround && rand() < itch) {
        L.hop = 1;
        L.hopHold = 8 + rand() * 20;
        if (!L.dir) L.dir = toward;
      }
    } else {
      // Too close for this weapon: back off, or jump over them if there is a wall or a drop behind.
      L.dir = -toward;
      const room =
        L.node >= 0 ? (toward > 0 ? L.nav.roomL : L.nav.roomR)[L.node] : 200;
      if (
        p.onGround &&
        (room < 70 || !safeStep(L, w, -toward)) &&
        rand() < 0.12
      ) {
        L.dir = toward;
        L.hop = 1;
        L.hopHold = 26;
      }
    }
  }

  function fetchSteps(w: World, p: PlayerState, L: Legs): void {
    if (!L.hop) L.free = 0;
    for (let i = 0; i < w.pickups.length; i++) {
      const k = w.pickups[i];
      if (k.id !== pickup) continue;
      const dx = k.x - p.x;
      const dy = k.y - p.y;
      // Hands full: whoever is in sight gets the old one, otherwise it just goes.
      if (p.weapon !== W.None && Math.abs(dx) < 260 && Math.abs(dy) < 160) {
        if (arms.toss <= 0) arms.toss = 40;
        else if (Math.abs(dx) < 70) letGo = 1;
      }
      // Standing under it already? Then go and get it.
      if (
        p.onGround &&
        Math.abs(dx) < 60 &&
        dy < -70 &&
        dy > -230 &&
        rand() < 0.05 + who.greed * 0.1
      ) {
        L.free = 1;
        L.hop = 1;
        L.hopHold = 28;
        L.dir = Math.abs(dx) < 16 ? 0 : dx > 0 ? 1 : -1;
      } else if (
        p.onGround &&
        Math.abs(dx) < 130 &&
        Math.abs(dy) < 70 &&
        Math.abs(dx) > 12
      ) {
        L.free = 1;
        L.dir = dx > 0 ? 1 : -1;
      }
      return;
    }
  }

  /** With the brush in hand, a gap is only a gap until it is painted over. */
  function paintWay(w: World, p: PlayerState, L: Legs): number {
    if (p.weapon !== W.Fude || p.ammo <= 0 || L.doomed) {
      paintT = 0;
      return 0;
    }
    if (paintT > 0) {
      paintT--;
      return Btn.Attack;
    }
    if (
      p.onGround &&
      L.edge >= 0 &&
      L.planT < 0 &&
      !L.free &&
      L.nav.kind[L.edge] !== 0 &&
      rand() < 0.05
    ) {
      const q = nodePos(L.nav, L.nav.to[L.edge], w.levelT);
      const a = Math.atan2(q.y + FEET + 14 - p.y, q.x - p.x);
      if (Math.abs(angleDiff(a, arms.aim)) < 0.5) paintT = 14 + rand() * 16;
      else it.gaze = a;
    }
    return 0;
  }

  // -------------------------------------------------------------- moods

  function moodMove(w: World, p: PlayerState, b: number): number {
    if (L && (L.planT >= 0 || !p.onGround || self.mode === Mode.Escape))
      return b;
    if (moodKind === 2) {
      // Blank: feet stop, hands carry on.
      return b & ~(Btn.Left | Btn.Right | Btn.Jump);
    }
    b &= ~(Btn.Left | Btn.Right | Btn.Jump | Btn.Down);
    const t = w.tick + slot * 13;
    if (who.flair > 0.6) {
      // Teabagging is a universal language.
      if (t % 14 < 6) b |= Btn.Down;
      it.gaze = -Math.PI / 2 + Math.sin(t * 0.25) * 1.2;
    } else if (who.fury > 0.7) {
      if (t % 44 < 9) b |= Btn.Jump;
      it.gaze = -Math.PI / 2;
    } else {
      // Pace about.
      const d = (t >> 5) & 1 ? 1 : -1;
      if (L && t % 32 < 9 && safeStep(L, w, d))
        b |= d > 0 ? Btn.Right : Btn.Left;
      it.gaze = d > 0 ? 0.2 : Math.PI - 0.2;
    }
    return b;
  }
}

/** When sudden death takes each chunk, as a fraction of its length. The ink dries from outside in. */
function fallOrder(nav: Nav, level: LevelDef): Float64Array {
  const g = nav.g;
  const n = level.chunkCount;
  let mx = 0;
  let my = 0;
  for (let c = 0; c < n; c++) {
    mx += (g.ax[c] + g.bx[c]) / 2 / n;
    my += (g.ay[c] + g.by[c]) / 2 / n;
  }
  const d = Array.from({ length: n }, (_, c) => {
    const dx = (g.ax[c] + g.bx[c]) / 2 - mx;
    const dy = ((g.ay[c] + g.by[c]) / 2 - my) * 0.8;
    return { c, d: Math.hypot(dx, dy) + hash(c, 7) * 90 };
  });
  d.sort((a, b) => b.d - a.d || a.c - b.c);
  const out = new Float64Array(n);
  d.forEach((r, i) => (out[r.c] = i / n));
  return out;
}
