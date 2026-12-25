/**
 * Legs: turn "I want to be there" into Left/Right/Jump/Down without dying on the way.
 * Every jump and every step towards an edge is looked ahead with the live stage first. The search
 * for a good jump is spread over ticks, which also reads as a fighter sizing up the gap.
 */
import type { LevelDef } from "../levels/types.ts";
import { SLOWED } from "../sim/tuning.ts";
import { Act, Btn, Mat, W, type PlayerState, type World } from "../types.ts";
import {
  bodyFrom,
  copyBody,
  newBody,
  stepBody,
  type Body,
  type Env,
} from "./body.ts";
import {
  avoidEdge,
  costTo,
  Edge,
  navOf,
  newAvoid,
  nodeNear,
  nodePos,
  type Avoid,
  type Nav,
} from "./graph.ts";
import { M } from "./phys.ts";
import {
  Air,
  copyPlan,
  fly,
  homeDir,
  newFate,
  newPlan,
  outlive,
  planButtons,
  setPlan,
  type Plan,
} from "./plan.ts";

export interface Legs {
  nav: Nav;
  env: Env;
  me: Body;
  /** Node under the feet, -1 when airborne or on something unmapped. */
  node: number;
  nodeAt: number;
  goal: number;
  /** Exact x to settle on once the goal node is reached. NaN = the node itself. */
  goalX: number;
  /** Cost to the goal from every node. */
  dist: Float64Array;
  /** Extra cost per node; Infinity = not there any more. */
  risk: Float64Array;
  avoid: Avoid;
  edge: number;

  /** Motor plan being executed, planT = ticks since it began, -1 when none. */
  plan: Plan;
  planT: number;
  left: number;
  /** When a run-up that never leaves the ground is over. */
  end: number;

  /** Launch search. */
  tryI: number;
  tryBest: Plan;
  tryScore: number;
  tryWait: number;

  /** Recovery search. */
  recI: number;
  recScore: number;
  recPlan: Plan;
  recT: number;
  recN: Int16Array;
  /** No way to live has been found from here. */
  doomed: number;

  /** Set by the hands while they hold the body up: where to drift. NaN otherwise. */
  glide: number;

  /** Local footwork, used when `free` is set: direct steering, still edge-safe. */
  free: number;
  dir: number;
  hop: number;
  hopHold: number;
  /** Drop through / fast-fall wish. */
  sink: number;

  /** Safe-step cache. */
  safeDir: number;
  safeAt: number;
  safeOk: number;

  /** Stuck detector. */
  ax: number;
  ay: number;
  still: number;
  /** Ticks spent wanting to move without moving. For the arena. */
  stuck: number;
  wantMove: number;

  /** How many ticks ahead moving danger is noticed. */
  foresight: number;
  phase: number;

  /** 0..1 how sloppy take-offs are. */
  sloppy: number;
  rand: () => number;
}

const fate = newFate();
const sim = newBody();
const side = newBody();

export function makeLegs(
  level: LevelDef,
  rand: () => number,
  sloppy: number,
  foresight = 40,
  phase = 0,
): Legs {
  const nav = navOf(level);
  return {
    nav,
    env: {
      g: nav.g,
      w: null as unknown as World,
      t: 0,
      grav: level.gravity,
      sea: 1e9,
      seaV: 0,
      wind: 0,
      run: M.run,
    },
    me: newBody(),
    node: -1,
    nodeAt: -99,
    goal: -1,
    goalX: NaN,
    dist: new Float64Array(nav.n).fill(Infinity),
    risk: new Float64Array(nav.n),
    avoid: newAvoid(),
    edge: -1,
    plan: newPlan(),
    planT: -1,
    left: 0,
    end: 14,
    tryI: 0,
    tryBest: newPlan(),
    tryScore: Infinity,
    tryWait: 0,
    recI: 0,
    recScore: Infinity,
    recPlan: newPlan(),
    recT: 0,
    recN: new Int16Array(6),
    doomed: 0,
    glide: NaN,
    free: 0,
    dir: 0,
    hop: 0,
    hopHold: 20,
    sink: 0,
    safeDir: 0,
    safeAt: -99,
    safeOk: 0,
    ax: 0,
    ay: 0,
    still: 0,
    stuck: 0,
    wantMove: 0,
    foresight,
    phase,
    sloppy,
    rand,
  };
}

/** Choose where to go. Runs the search, so call it when the mind changes, not every tick. */
export function setGoal(L: Legs, w: World, goal: number, x = NaN): void {
  L.goal = goal;
  L.goalX = x;
  costTo(L.nav, goal, L.risk, L.avoid, w.tick, L.dist);
  L.edge = -1;
  L.tryI = 0;
  L.tryScore = Infinity;
}

function topSpeed(p: PlayerState): number {
  const top = p.weapon === W.None ? M.runBare : M.run;
  if (p.blockT > 0) return top * SLOWED.block;
  if (p.act === Act.Charge)
    return top * (p.weapon === W.Yumi ? SLOWED.bow : SLOWED.thunder);
  if (p.act === Act.Flame) return top * SLOWED.flame;
  return top;
}

/** Call once per tick before anything else in here. */
export function senseLegs(L: Legs, w: World, p: PlayerState): void {
  const e = L.env;
  e.w = w;
  e.t = w.levelT;
  e.run = topSpeed(p);
  bodyFrom(L.me, p, L.nav.g);
  if (p.onGround) {
    if (w.tick - L.nodeAt > 3 || L.node < 0) {
      L.node = nodeNear(L.nav, w, p.x, p.y, -9, 90);
      L.nodeAt = w.tick;
    }
  } else L.node = -1;
}

export function legsTick(L: Legs, w: World, p: PlayerState): number {
  L.wantMove = 0;
  if (p.stun > 0 || p.tumble > 0 || p.freeze > 0) {
    // Limp. Whatever was planned is over.
    if (p.stun > 0 || p.tumble > 0) {
      L.planT = -1;
      L.recI = 0;
      L.recScore = Infinity;
    }
    return 0;
  }
  let b: number;
  if (p.onGround) {
    L.doomed = 0;
    if (L.planT >= 0 && (L.left || L.planT > L.end)) {
      L.planT = -1;
      L.tryI = 0;
      L.tryScore = Infinity;
      L.edge = -1;
    }
    // Still running up to a drop: it was judged from further back, so look again before it is too late.
    if (L.planT > 0 && L.planT % 3 === 0 && !L.plan.jump) {
      copyBody(sim, L.me);
      fly(L.plan, L.planT, sim, L.env, 110, fate, L.nav.settle);
      if (fate.dead || !fate.land) L.planT = -1;
    }
    L.recI = 0;
    L.recScore = Infinity;
    const away =
      L.planT < 0 && L.nav.perilous && (w.tick + L.phase) % 4 === 0
        ? foresee(L, w)
        : 0;
    if (away) b = away;
    else if (L.planT >= 0) b = runPlan(L);
    else b = L.free ? local(L, w) : route(L, w, p);
  } else {
    if (L.planT >= 0) L.left = 1;
    b = airborne(L, w);
  }
  stuckCheck(L, w, p, b);
  return b;
}

function stuckCheck(L: Legs, w: World, p: PlayerState, b: number): void {
  const moving = b & (Btn.Left | Btn.Right | Btn.Jump);
  if (Math.abs(p.x - L.ax) > 26 || Math.abs(p.y - L.ay) > 26) {
    L.ax = p.x;
    L.ay = p.y;
    L.still = 0;
    L.stuck = 0;
  } else if (moving || L.wantMove) {
    L.still++;
    if (L.still > 70) {
      L.stuck++;
      if (L.still % 70 === 0) {
        // Whatever this is, it is not working. Forget the way and hop.
        if (L.edge >= 0) avoidEdge(L.avoid, L.edge, w.tick + 400);
        if (L.goal >= 0) setGoal(L, w, L.goal, L.goalX);
        L.edge = -1;
        L.hop = 1;
      }
    }
  }
}

const btnDir = (d: number): number =>
  d > 0 ? Btn.Right : d < 0 ? Btn.Left : 0;

function launch(L: Legs, p: Plan, end = 14): number {
  copyPlan(L.plan, p);
  L.end = Math.min(14, end);
  if (L.sloppy > 0 && L.plan.jump && L.rand() < L.sloppy) {
    L.plan.hold = Math.max(3, L.plan.hold * (0.55 + L.rand() * 0.5));
  }
  L.planT = 0;
  L.left = 0;
  return runPlan(L);
}

function runPlan(L: Legs): number {
  const b = planButtons(L.plan, L.me, L.planT);
  L.planT++;
  return b;
}

// ---------------------------------------------------------------- on the ground

/**
 * Is it fine to press `dir` now? Fine = still on the ground after a few steps and a brake, or the
 * fall that follows ends on something solid.
 */
export function safeStep(L: Legs, w: World, dir: number): boolean {
  if (L.safeDir === dir && w.tick - L.safeAt < 3) return L.safeOk === 1;
  L.safeDir = dir;
  L.safeAt = w.tick;
  const b = copyBody(sim, L.me);
  const e = L.env;
  e.t = w.levelT;
  let ok = 1;
  const btn = btnDir(dir);
  let air = 0;
  for (let i = 0; i < 16; i++) {
    stepBody(b, i < 5 ? btn : Math.abs(b.vx) > 60 ? btnDir(-b.vx) : 0, e);
    if (b.dead) {
      ok = 0;
      break;
    }
    air = b.ground ? 0 : air + 1;
  }
  if (ok && air > 3) {
    setPlan(probe, 0, dir, 0, Air.Hold, 0, 1, 0, -1e9);
    fly(probe, 5, b, e, 60, fate, L.nav.settle);
    ok = fate.land && !fate.dead ? 1 : 0;
  }
  e.t = w.levelT;
  L.safeOk = ok;
  return ok === 1;
}
const probe = newPlan();

/** Ground speed carries us over the edge even if we let go: brake. */
function brake(L: Legs): number {
  return Math.abs(L.me.vx) > 40 ? btnDir(-L.me.vx) : 0;
}

function local(L: Legs, w: World): number {
  let b = 0;
  if (L.hop) {
    const d = L.dir;
    L.hop = 0;
    setPlan(probe, 1, d, L.hopHold, Air.Hold, 0, 1, 0, -1e9);
    copyBody(sim, L.me);
    if (landsAlive(L, probe, 80)) return launch(L, probe);
    setPlan(probe, 1, 0, L.hopHold, Air.Hold, 0, 0, 0, -1e9);
    copyBody(sim, L.me);
    if (landsAlive(L, probe, 80)) return launch(L, probe);
  }
  if (L.dir) {
    if (safeStep(L, w, L.dir)) b = btnDir(L.dir);
    else b = brake(L);
  } else if (Math.abs(L.me.vx) > 200 && !safeStep(L, w, 0)) b = brake(L);
  if (L.sink && L.node >= 0 && L.nav.g.mat[L.nav.seg[L.node]] === Mat.OneWay) {
    setPlan(probe, 0, 0, 0, Air.Hold, 0, 0, 0, 0, 1);
    copyBody(sim, L.me);
    if (landsAlive(L, probe, 80)) {
      L.sink = 0;
      return launch(L, probe);
    }
  }
  return b;
}

function landsAlive(L: Legs, p: Plan, max: number): boolean {
  L.env.t = L.env.w.levelT;
  if (L.nav.settle) {
    // Next to ink that kills, only what would also work from a step to either side.
    for (let s = -7; s < 8; s += 14) {
      copyBody(side, sim);
      side.x += s;
      fly(p, 0, side, L.env, max, fate, L.nav.settle);
      if (fate.dead) return false;
    }
  }
  fly(p, 0, sim, L.env, max, fate, L.nav.settle);
  return fate.land === 1 && fate.dead === 0;
}

function pickEdge(L: Legs, w: World): number {
  const nav = L.nav;
  let best = -1;
  let bc = Infinity;
  for (let e = nav.from[L.node]; e < nav.from[L.node + 1]; e++) {
    let c = nav.cost[e] + L.dist[nav.to[e]];
    if (c === Infinity) continue;
    for (let a = 0; a < 12; a++)
      if (L.avoid.edge[a] === e && L.avoid.until[a] > w.tick) c += 200;
    if (c < bc) {
      bc = c;
      best = e;
    }
  }
  return best;
}

function route(L: Legs, w: World, p: PlayerState): number {
  const nav = L.nav;
  if (L.goal < 0) return brakeIfNeeded(L, w);
  if (L.node < 0) return scramble(L, w);
  if (L.node === L.goal || L.dist[L.node] < 1) {
    const gp = nodePos(nav, L.goal, w.levelT);
    const tx = Number.isNaN(L.goalX) ? gp.x : L.goalX;
    const d = homeDir(p.x, p.vx, tx, 1);
    if (Math.abs(tx - p.x) < 14) return brakeIfNeeded(L, w);
    return d && safeStep(L, w, d) ? btnDir(d) : brakeIfNeeded(L, w);
  }
  if (L.dist[L.node] === Infinity) return scramble(L, w);

  if (L.edge < 0 || nav.src[L.edge] !== L.node) {
    const e = pickEdge(L, w);
    if (e !== L.edge) {
      L.edge = e;
      L.tryI = 0;
      L.tryScore = Infinity;
      L.tryWait = 0;
    }
    if (e < 0) return scramble(L, w);
  }
  const e = L.edge;
  const kind = nav.kind[e];
  L.wantMove = 1;
  if (kind === Edge.Walk) {
    const to = nodePos(nav, nav.to[e], w.levelT);
    const d = to.x > p.x ? 1 : -1;
    if (safeStep(L, w, d)) return btnDir(d);
    L.tryWait++;
    if (L.tryWait > 20) {
      avoidEdge(L.avoid, e, w.tick + 200);
      setGoal(L, w, L.goal, L.goalX);
    }
    return search(L, w, e) || brake(L);
  }

  const at = nodePos(nav, L.node, w.levelT);
  const off = at.x - p.x;
  const pl = nav.plans[e];
  // Get over the take-off spot, unless already rolling through it the right way.
  if (Math.abs(off) > 20 && !(pl.dir * p.vx > 200 && Math.abs(off) < 40)) {
    const d = off > 0 ? 1 : -1;
    if (safeStep(L, w, d)) return btnDir(d);
  }
  const go = search(L, w, e);
  if (go) return go;
  return Math.abs(p.vx) > 60 ? brake(L) : 0;
}

/**
 * Evaluate one take-off per call, best guess first. Launches as soon as something good enough
 * comes up, or the best of the lot when the list is done.
 */
function search(L: Legs, w: World, e: number): number {
  const nav = L.nav;
  const kind = nav.kind[e];
  const to = nav.to[e];
  const tp = nodePos(nav, to, w.levelT + (kind === Edge.Ride ? 30 : 0));
  const tx = tp.x;
  const ty = tp.y;
  const sg = tx > L.me.x ? 1 : -1;
  const i = L.tryI++;
  const c = probe;
  switch (i) {
    case 0:
      copyPlan(c, nav.plans[e]);
      if (kind === Edge.Ride) setPlan(c, 1, 0, 30, Air.Home, 0, 1, tx, ty);
      break;
    case 1: {
      const q = nav.plans[e];
      setPlan(
        c,
        q.jump,
        q.jump ? 0 : q.dir,
        q.hold,
        Air.Home,
        0,
        q.climb,
        tx,
        ty,
        q.drop,
      );
      break;
    }
    case 2:
      setPlan(c, 1, 0, 30, Air.Home, 0, 1, tx, ty);
      break;
    case 3:
      setPlan(c, 1, sg, 30, Air.Hold, 0, 1, tx, ty);
      break;
    case 4:
      setPlan(c, 1, 0, 8, Air.Home, 0, 1, tx, ty);
      break;
    case 5:
      setPlan(c, 1, sg, 16, Air.Release, 18, 0, tx, ty);
      break;
    case 6:
      setPlan(c, 1, -sg, 30, Air.Reverse, 18, 1, tx, ty);
      break;
    case 7:
      setPlan(c, 0, sg, 0, Air.Home, 0, 1, tx, ty);
      break;
    case 8:
      setPlan(c, 1, sg, 30, Air.Reverse, 26, 1, tx, ty);
      break;
    default: {
      L.tryI = 0;
      if (L.tryScore < Infinity) {
        L.tryScore = Infinity;
        // The winner was judged a few ticks ago; make sure it still works.
        copyBody(sim, L.me);
        if (landsAlive(L, L.tryBest, 170)) return launch(L, L.tryBest, fate.t);
      }
      L.tryWait += 9;
      if (L.tryWait > (kind === Edge.Ride ? 170 : 26)) {
        avoidEdge(L.avoid, e, w.tick + (kind === Edge.Ride ? 200 : 420));
        setGoal(L, w, L.goal, L.goalX);
      }
      return 0;
    }
  }
  copyBody(sim, L.me);
  if (!landsAlive(L, c, 170)) return 0;
  const n = nodeNear(nav, w, fate.x, fate.y, fate.seg, 80);
  if (n < 0) return 0;
  const here = L.dist[L.node];
  const score = L.dist[n] + fate.t;
  const gain = here - L.dist[n];
  if (!(gain > 4)) return 0;
  if (score <= here + 14) return launch(L, c, fate.t);
  if (score < L.tryScore) {
    L.tryScore = score;
    copyPlan(L.tryBest, c);
  }
  return 0;
}

/** On unmapped ground, or cut off from the goal: take any hop that leads somewhere better. */
function scramble(L: Legs, w: World): number {
  const nav = L.nav;
  const i = L.tryI++;
  const s = i & 1 ? 1 : -1;
  const c = probe;
  switch (i >> 1) {
    case 0:
      setPlan(c, 0, s, 0, Air.Hold, 0, 1, 0, -1e9);
      break;
    case 1:
      setPlan(c, 1, s, 30, Air.Hold, 0, 1, 0, -1e9);
      break;
    case 2:
      setPlan(c, 1, s, 30, Air.Release, 14, 0, 0, -1e9);
      break;
    case 3:
      setPlan(c, 1, s, 8, Air.Hold, 0, 0, 0, -1e9);
      break;
    case 4:
      setPlan(c, 1, s, 30, Air.Reverse, 20, 1, 0, -1e9);
      break;
    default:
      L.tryI = 0;
      if (L.tryScore < Infinity) {
        L.tryScore = Infinity;
        copyBody(sim, L.me);
        if (landsAlive(L, L.tryBest, 110)) return launch(L, L.tryBest, fate.t);
      }
      return brakeIfNeeded(L, w);
  }
  copyBody(sim, L.me);
  if (landsAlive(L, c, 110)) {
    const n = nodeNear(nav, w, fate.x, fate.y, fate.seg, 90);
    if (n >= 0 && n !== L.node) {
      const d = L.dist[n];
      const score =
        (d === Infinity
          ? 2000 - Math.abs(fate.x - L.me.x) * 0.2 + L.rand() * 300
          : d) + fate.t;
      if (score < L.tryScore) {
        L.tryScore = score;
        copyPlan(L.tryBest, c);
      }
    }
  }
  return brakeIfNeeded(L, w);
}

function brakeIfNeeded(L: Legs, w: World): number {
  if (Math.abs(L.me.vx) > 120 && !safeStep(L, w, 0)) return brake(L);
  return 0;
}

/**
 * Something is going to come through here: deadly ink on the move, or the ground turning over.
 * Looks at what standing still leads to, and if that is death, takes whatever lives longest.
 */
function foresee(L: Legs, w: World): number {
  const e = L.env;
  e.t = w.levelT;
  copyBody(sim, L.me);
  setPlan(probe, 0, 0, 0, Air.Hold, 0, 0, 0, 0);
  const still = outlive(probe, sim, e, L.foresight);
  if (still >= L.foresight) return 0;
  const enough = L.foresight + 30;
  const thin = L.node >= 0 && L.nav.g.mat[L.nav.seg[L.node]] === Mat.OneWay;
  let best = still + 4;
  let found = false;
  for (let i = 0; i < 10 && best < enough; i++) {
    const s = i & 1 ? 1 : -1;
    if (i < 2) setPlan(probe, 0, s, 0, Air.Hold, 0, 0, 0, 0);
    else if (i < 4) setPlan(probe, 1, s, 30, Air.Hold, 0, 0, 0, 0);
    else if (i < 6) setPlan(probe, 1, s, 30, Air.Reverse, 16, 0, 0, 0);
    else if (i < 8) setPlan(probe, 1, s, 10, Air.Hold, 0, 0, 0, 0);
    else if (i === 8) setPlan(probe, 1, 0, 30, Air.Hold, 0, 0, 0, 0);
    else if (thin) setPlan(probe, 0, 0, 0, Air.Hold, 0, 0, 0, 0, 1);
    else break;
    copyBody(sim, L.me);
    const t = outlive(probe, sim, e, enough);
    if (t > best) {
      best = t;
      found = true;
      copyPlan(L.tryBest, probe);
    }
  }
  L.tryScore = Infinity;
  // The later a jump over a sweeping stroke, the better it goes: no leap of faith before it is due.
  if (!found || (best < enough && still > 12)) return 0;
  return launch(L, L.tryBest);
}

// ---------------------------------------------------------------- in the air

function airborne(L: Legs, w: World): number {
  if (L.planT >= 0) {
    if (L.planT % 6 === 3) {
      copyBody(sim, L.me);
      L.env.t = w.levelT;
      fly(L.plan, L.planT, sim, L.env, 170, fate, L.nav.settle);
      if (fate.dead || !fate.land) {
        L.planT = -1;
        L.recI = 0;
        L.recScore = Infinity;
      }
    }
    if (L.planT >= 0) {
      let b = runPlan(L);
      if (L.sink && L.me.vy > -100) b |= Btn.Down;
      return b;
    }
  }
  return recover(L, w);
}

const RECOVER = 11;

function recover(L: Legs, w: World): number {
  const nav = L.nav;
  if (L.recI === 0) {
    // The likeliest places to land: close sideways, not too far above.
    for (let k = 0; k < 6; k++) L.recN[k] = -1;
    const lim = 560;
    const sc = recS;
    sc.fill(Infinity);
    for (let i = 0; i < nav.n; i++) {
      if (!w.chunks[nav.seg[i]] || L.risk[i] === Infinity) continue;
      let x = nav.x[i];
      let y = nav.y[i];
      if (nav.g.moves[nav.seg[i]]) {
        const q = nodePos(nav, i, w.levelT + 15);
        x = q.x;
        y = q.y;
      }
      const up = L.me.y - y;
      if (up > lim) continue;
      const dx = Math.abs(x - (L.me.x + L.me.vx * 0.15));
      const s = dx + (up > 0 ? up * 1.5 : -up * 0.35);
      // Keep the picks spread out.
      const slot = Math.min(
        5,
        ((x < L.me.x ? 0 : 1) * 3 + (dx < 120 ? 0 : dx < 300 ? 1 : 2)) | 0,
      );
      if (s < sc[slot]) {
        sc[slot] = s;
        L.recN[slot] = i;
      }
    }
    L.recT = 0;
  }
  for (let k = 0; k < 2 && L.recI < RECOVER; k++) {
    const i = L.recI++;
    const c = probe;
    if (i < 3)
      setPlan(c, 0, i === 0 ? 0 : i === 1 ? -1 : 1, 0, Air.Hold, 0, 1, 0, -1e9);
    else if (i < 9) {
      const n = L.recN[i - 3];
      if (n < 0) continue;
      const q = nodePos(nav, n, w.levelT + 20);
      // A ledge above is reached up the wall, not through the air.
      if (q.y < L.me.y - 60)
        setPlan(c, 0, q.x > L.me.x ? 1 : -1, 0, Air.Climb, 0, 1, q.x, q.y);
      else setPlan(c, 0, 0, 0, Air.Home, 0, 1, q.x, q.y);
    } else setPlan(c, 1, i === 9 ? -1 : 1, 26, Air.Hold, 0, 1, 0, -1e9); // coyote jump
    copyBody(sim, L.me);
    L.env.t = w.levelT;
    fly(c, 0, sim, L.env, 170, fate, L.nav.settle);
    let score: number;
    if (fate.dead) score = 1e6 - fate.t * 100 - (fate.walls ? 4000 : 0);
    else if (!fate.land) score = 5e5;
    else {
      const n = nodeNear(nav, w, fate.x, fate.y, fate.seg, 90);
      const d = n < 0 ? 200 : Math.min(260, L.dist[n]) + L.risk[n];
      score = fate.t + d;
    }
    if (score < L.recScore) {
      L.recScore = score;
      copyPlan(L.recPlan, c);
      L.recT = 0;
    }
  }
  const live = L.recScore < 4e5;
  L.doomed = live ? 0 : L.recI >= RECOVER ? 1 : L.doomed;
  if (live && L.recI >= RECOVER) {
    launch(L, L.recPlan);
    L.planT = Math.max(1, L.recT);
    L.left = 1;
    return planButtons(L.plan, L.me, L.planT++);
  }
  if (!live && L.recI >= RECOVER && ++L.recT > 5) {
    L.recI = 0;
    L.recScore = Infinity;
  }
  if (!Number.isNaN(L.glide)) {
    const d = homeDir(L.me.x, L.me.vx, L.glide, 0);
    L.glide = NaN;
    return btnDir(d);
  }
  if (L.recScore < Infinity) return planButtons(L.recPlan, L.me, L.recT);
  return 0;
}
const recS = new Float64Array(6);
