/**
 * Where a fighter can stand on a stage and how to get from there to elsewhere.
 *
 * Nodes are found by dropping a body on the strokes and keeping the spots where it stays put, so
 * caps, crossings and slopes sort themselves out. Edges come from flying a fixed set of motor plans
 * from every node through the real geometry. The graph is a pure function of the level, cached per
 * level, and never rebuilt: dead chunks are skipped when searching, and every jump is checked
 * against the live stage right before it is taken.
 */
import { BODY_H, BODY_R, KILL } from "../constants.ts";
import type { LevelDef } from "../levels/types.ts";
import { Mat, type World } from "../types.ts";
import { counters, newBody, placeBody, stepBody, type Env } from "./body.ts";
import { geoOf, strokePoint, unmove, type Geo } from "./geo.ts";
import { M } from "./phys.ts";
import { Air, fly, newFate, newPlan, setPlan, type Plan } from "./plan.ts";

export const Edge = {
  Walk: 0,
  Drop: 1,
  Jump: 2,
  /** Between moving strokes: check when there. */ Ride: 3,
} as const;

export interface Nav {
  g: Geo;
  n: number;
  /** Body centre at rest pose. */
  x: Float64Array;
  y: Float64Array;
  seg: Int16Array;
  /** Ground normal as drawn. */
  nx: Float64Array;
  ny: Float64Array;
  /** The stage itself can sweep a standing fighter away: moving deadly ink, or ground that turns over. */
  perilous: boolean;
  /** Ticks to look past a touchdown. Only where there is ink that kills to slide into. */
  settle: number;
  /** Room to walk each way before the ground ends, in px. */
  roomL: Float64Array;
  roomR: Float64Array;
  /** Edges by source: from[i]..from[i+1]. */
  from: Int32Array;
  to: Int16Array;
  cost: Float64Array;
  kind: Uint8Array;
  plans: Plan[];
  /** Edges by destination. rin[] holds edge ids, src[] their source node. */
  rfrom: Int32Array;
  /** reach[a * n + b]: can one get from a to b at all, while the stage is whole? */
  reach: Uint8Array;
  rin: Int32Array;
  src: Int16Array;
}

interface Raw {
  a: number;
  b: number;
  cost: number;
  kind: number;
  plan: Plan;
  /** Moments of the stage's motion at which this worked, as a bitmask. */
  when: number;
}

export interface Builder {
  nav: Nav | null;
  /** Do a slice of work. Returns the finished graph once there is one. */
  work(nodes: number): Nav | null;
  /** Tick of the last study(), so that five bots in a room do one share of the work, not five. */
  tick: number;
}

const builders = new WeakMap<LevelDef, Builder>();

export function builderOf(level: LevelDef): Builder {
  let b = builders.get(level);
  if (!b) builders.set(level, (b = makeBuilder(level)));
  return b;
}
/** One tick's share of getting to know a stage: about a millisecond, and done well within the intro. */
export function study(level: LevelDef, tick: number): void {
  const b = builderOf(level);
  if (b.nav || b.tick === tick) return;
  b.tick = tick;
  const end = counters.steps + 3000;
  while (counters.steps < end && !b.work(1));
}
/** The finished graph, building whatever is still missing right now. */
export const navOf = (level: LevelDef): Nav =>
  builderOf(level).nav ?? builderOf(level).work(Infinity)!;

const HALF = BODY_H / 2 - BODY_R;

function restWorld(g: Geo): World {
  return {
    chunks: new Uint8Array(g.n).fill(255),
    paint: [],
    levelT: 0,
    projectiles: [],
    pickups: [],
    players: [],
    hz: [],
  } as unknown as World;
}

function makeBuilder(level: LevelDef): Builder {
  const g = geoOf(level);
  const w = restWorld(g);
  // A moving stage is explored at several moments; a still one looks the same at all of them.
  let span = 0;
  for (const m of g.movers) span = Math.max(span, Math.abs(m.motion.period));
  const moments = !span
    ? 1
    : g.movers.some((m) => m.motion.type === "spin")
      ? 5
      : 3;
  let moment = 0;
  let t0 = 0;
  const env: Env = {
    g,
    w,
    t: 0,
    grav: level.gravity,
    sea: 1e9,
    seaV: 0,
    wind: 0,
    run: M.run,
  };
  const b = newBody();
  const xs: number[] = [];
  const ys: number[] = [];
  const segs: number[] = [];
  const nxs: number[] = [];
  const nys: number[] = [];
  const raw: Raw[] = [];
  let at = -1;

  const add = (x: number, y: number, k: number, nx: number, ny: number) => {
    for (let i = 0; i < xs.length; i++) {
      if (
        Math.abs(xs[i] - x) < 24 &&
        Math.abs(ys[i] - y) < 24 &&
        (g.moves[k] ? g.stroke[segs[i]] === g.stroke[k] : !g.moves[segs[i]])
      )
        return;
    }
    xs.push(x);
    ys.push(y);
    segs.push(k);
    nxs.push(nx);
    nys.push(ny);
  };

  /** Try to stand on segment k at (px,py) on its centreline with normal (nx,ny). */
  const tryStand = (
    px: number,
    py: number,
    r: number,
    nx: number,
    ny: number,
    k: number,
  ) => {
    if (
      ny > M.walkN &&
      !(g.moves[k] && level.strokes[g.stroke[k]].motion?.type === "spin")
    )
      return;
    const x = px + nx * (r + BODY_R);
    const y = py + ny * (r + BODY_R) - HALF;
    if (x < KILL.left + 60 || x > KILL.right - 60) return;
    if (g.moves[k]) return add(x, y, k, nx, ny);
    placeBody(b, x, y - 2, 0, 0, 0);
    for (let i = 0; i < 14; i++) stepBody(b, 0, env);
    env.t = 0;
    if (!b.ground || b.dead || b.seg < 0 || Math.hypot(b.x - x, b.y - y) > 26)
      return;
    if (g.mat[b.seg] === Mat.Deadly) return;
    add(b.x, b.y, b.seg, b.nx, b.ny);
  };

  const findNodes = () => {
    for (let k = 0; k < g.n; k++) {
      if (g.stroke[k] < 0 || g.mat[k] === Mat.Deadly) continue;
      const dx = g.bx[k] - g.ax[k];
      const dy = g.by[k] - g.ay[k];
      const l = Math.hypot(dx, dy) || 1;
      const nx = dy / l;
      const ny = -dx / l;
      const up = ny < 0 ? 1 : -1;
      tryStand(
        (g.ax[k] + g.bx[k]) / 2,
        (g.ay[k] + g.by[k]) / 2,
        (g.ar[k] + g.br[k]) / 2,
        nx * up,
        ny * up,
        k,
      );
      const spin = level.strokes[g.stroke[k]].motion?.type === "spin";
      if (spin)
        add(
          (g.ax[k] + g.bx[k]) / 2 - nx * up * (g.ar[k] + BODY_R),
          (g.ay[k] + g.by[k]) / 2 - ny * up * (g.ar[k] + BODY_R) + HALF,
          k,
          -nx * up,
          -ny * up,
        );
      // Rounded ends: the top of a pillar is a place to stand.
      const s = level.strokes[g.stroke[k]];
      const first = k === s.chunk0;
      const last = k === s.chunk0 + s.pts.length / 3 - 2;
      if (first && dy / l > 0.3) tryStand(g.ax[k], g.ay[k], g.ar[k], 0, -1, k);
      if (last && dy / l < -0.3) tryStand(g.bx[k], g.by[k], g.br[k], 0, -1, k);
      if (first && Math.abs(dy / l) <= 0.3)
        tryStand(g.ax[k], g.ay[k], g.ar[k], 0, -1, k);
      if (last && Math.abs(dy / l) <= 0.3)
        tryStand(g.bx[k], g.by[k], g.br[k], 0, -1, k);
    }
  };

  /** Node closest to where a flight ended, with moving strokes where they are at that time. */
  const nearest = (
    x: number,
    y: number,
    seg: number,
    maxD: number,
    t: number,
  ): number => {
    let best = -1;
    let bd = maxD * maxD;
    const own = seg >= 0 ? g.stroke[seg] : -1;
    // Undo the stroke's motion once instead of moving every node.
    let rx = x;
    let ry = y;
    const moving = seg >= 0 && g.moves[seg] === 1;
    if (moving) {
      unmove(g, own, x, y, t, back);
      rx = back.x;
      ry = back.y;
    }
    for (let i = 0; i < xs.length; i++) {
      if (moving ? g.stroke[segs[i]] !== own : g.moves[segs[i]]) continue;
      const dx = xs[i] - rx;
      const dy = (ys[i] - ry) * (moving ? 1 : 1.6);
      let d = dx * dx + dy * dy;
      if (segs[i] === seg) d *= 0.6;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  const back = { x: 0, y: 0 };
  const here = { x: 0, y: 0 };

  const plan = newPlan();
  const fate = newFate();
  const byPair = new Map<number, Raw>();
  const put = (a: number, to: number, cost: number, kind: number, p: Plan) => {
    if (to < 0 || to === a) return;
    const key = a * 1024 + to;
    const e = byPair.get(key);
    if (!e) {
      const n: Raw = {
        a,
        b: to,
        cost,
        kind,
        plan: { ...p, tx: xs[to], ty: ys[to] },
        when: 1 << moment,
      };
      byPair.set(key, n);
      raw.push(n);
      return;
    }
    e.when |= 1 << moment;
    if (cost < e.cost) {
      e.cost = cost;
      e.kind = kind;
      e.plan = { ...p, tx: xs[to], ty: ys[to] };
    }
  };

  const start = (i: number, vx: number) => {
    env.t = t0;
    strokePoint(g, g.stroke[segs[i]], xs[i], ys[i], t0, here);
    placeBody(b, here.x, here.y, vx, 0, 1);
    b.seg = segs[i];
  };

  const tryJump = (i: number, vx: number) => {
    start(i, vx);
    fly(plan, 0, b, env, 110, fate);
    if (!fate.land || fate.dead) return;
    const to = nearest(fate.x, fate.y, fate.seg, 60, t0 + fate.t);
    put(
      i,
      to,
      fate.t + 10 + (vx ? 6 : 0) + (fate.walls && plan.climb ? 14 : 0),
      Edge.Jump,
      plan,
    );
  };

  /** There is a wall on this side: which ledges above can be reached by kicking up it? */
  const climbs = (i: number, dir: number) => {
    const tried: number[] = [];
    for (let k = 0; k < 5; k++) {
      let best = -1;
      let bd = 420;
      for (let j = 0; j < xs.length; j++) {
        const up = ys[i] - ys[j];
        const dx = Math.abs(xs[j] - xs[i]);
        if (
          up < 90 ||
          up > 760 ||
          dx + up * 0.1 >= bd ||
          tried.includes(g.stroke[segs[j]])
        )
          continue;
        bd = dx + up * 0.1;
        best = j;
      }
      if (best < 0) return;
      tried.push(g.stroke[segs[best]]);
      // The nearest spot may be right against the wall, where kicking off carries past it: aim a little inwards.
      setPlan(plan, 1, dir, 26, Air.Climb, 0, 1, xs[best] - dir * 30, ys[best]);
      start(i, 0);
      fly(plan, 0, b, env, 170, fate);
      if (!fate.land || fate.dead) continue;
      put(
        i,
        nearest(fate.x, fate.y, fate.seg, 60, t0 + fate.t),
        fate.t + 24,
        Edge.Jump,
        plan,
      );
    }
  };

  const connect = (i: number) => {
    if (g.moves[segs[i]]) {
      // Is this side of the stroke up at this moment, with room to stand?
      start(i, 0);
      for (let k = 0; k < 5; k++) stepBody(b, 0, env);
      if (
        b.dead ||
        !b.ground ||
        b.seg < 0 ||
        g.stroke[b.seg] !== g.stroke[segs[i]]
      )
        return;
    }
    for (let dir = -1; dir <= 1; dir += 2) {
      // Walk until the next node or the edge.
      for (let tail = 0; tail < 2; tail++) {
        start(i, 0);
        setPlan(plan, 0, dir, 0, tail ? Air.Release : Air.Hold, 1e9, 0, 0, 0);
        let left = 0;
        let t = 0;
        let hit = -1;
        for (; t < 120; t++) {
          stepBody(b, left && tail ? 0 : dir > 0 ? 2 : 1, env);
          if (b.dead) break;
          if (!b.ground) {
            if (t > 2) left++;
            continue;
          }
          if (left > 3) break;
          left = 0;
          const near = nearest(b.x, b.y, b.seg, 26, env.t);
          if (near >= 0 && near !== i && t > 1) {
            strokePoint(g, g.stroke[segs[i]], xs[i], ys[i], env.t, here);
            const hx = here.x;
            strokePoint(
              g,
              g.stroke[segs[near]],
              xs[near],
              ys[near],
              env.t,
              here,
            );
            if ((here.x - hx) * dir > 0) {
              hit = near;
              break;
            }
          }
          if (t > 40) break;
        }
        if (hit >= 0 && left <= 3) {
          put(i, hit, t + 1, Edge.Walk, plan);
          break;
        }
        if (b.ground && !b.dead && left > 3)
          put(i, nearest(b.x, b.y, b.seg, 60, env.t), t + 4, Edge.Drop, plan);
        else if (!left) break;
      }
      // Later moments only ask which of the main jumps still work.
      if (moment > 0) {
        setPlan(plan, 1, dir, 30, Air.Hold, 0, 1, 0, -1e9);
        tryJump(i, 0);
        const wall = fate.walls;
        tryJump(i, dir * M.run);
        if (wall) climbs(i, dir);
        setPlan(plan, 1, dir, 8, Air.Hold, 0, 0, 0, -1e9);
        tryJump(i, 0);
        setPlan(plan, 1, dir, 30, Air.Release, 16, 0, 0, -1e9);
        tryJump(i, 0);
        continue;
      }
      for (let hold = 5; hold <= 30; hold += 25) {
        setPlan(plan, 1, dir, hold, Air.Hold, 0, 0, 0, -1e9);
        tryJump(i, 0);
        tryJump(i, dir * M.run);
        setPlan(plan, 1, dir, hold, Air.Release, 12, 0, 0, -1e9);
        tryJump(i, 0);
        setPlan(plan, 1, dir, hold, Air.Reverse, 16, 0, 0, -1e9);
        tryJump(i, 0);
      }
      setPlan(plan, 1, dir, 30, Air.Release, 22, 0, 0, -1e9);
      tryJump(i, 0);
      setPlan(plan, 1, dir, 30, Air.Reverse, 28, 0, 0, -1e9);
      tryJump(i, dir * M.run);
      setPlan(plan, 1, dir, 24, Air.Hold, 0, 1, 0, -1e9);
      tryJump(i, 0);
      if (fate.walls) climbs(i, dir);
    }
    setPlan(plan, 1, 0, 30, Air.Hold, 0, 0, 0, -1e9);
    tryJump(i, 0);
    if (g.mat[segs[i]] === Mat.OneWay) {
      setPlan(plan, 0, 0, 0, Air.Hold, 0, 0, 0, 0, 1);
      start(i, 0);
      fly(plan, 0, b, env, 110, fate);
      if (fate.land && !fate.dead)
        put(
          i,
          nearest(fate.x, fate.y, fate.seg, 60, t0 + fate.t),
          fate.t + 6,
          Edge.Drop,
          plan,
        );
    }
  };

  /** Chances that come and go cost waiting time. */
  const weigh = () => {
    if (moments === 1) return;
    for (const e of raw) {
      let n = 0;
      for (let k = 0; k < moments; k++) if (e.when & (1 << k)) n++;
      if (n === moments) continue;
      e.cost += (1 - n / moments) * Math.min(150, span * 0.4);
      if (e.kind !== Edge.Walk) e.kind = Edge.Ride;
    }
  };

  const finish = (): Nav => {
    const n = xs.length;
    // Keep the graph sparse: the cheapest way to each landing, and not too many landings.
    const per: Raw[][] = Array.from({ length: n }, () => []);
    for (const e of raw) per[e.a].push(e);
    const edges: Raw[] = [];
    const from = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      from[i] = edges.length;
      const l = per[i].sort(
        (p, q) => p.kind - q.kind || p.cost - q.cost || p.b - q.b,
      );
      for (let j = 0; j < l.length && j < 26; j++) edges.push(l[j]);
    }
    from[n] = edges.length;
    const m = edges.length;
    const nav: Nav = {
      g,
      n,
      x: Float64Array.from(xs),
      y: Float64Array.from(ys),
      seg: Int16Array.from(segs),
      nx: Float64Array.from(nxs),
      ny: Float64Array.from(nys),
      perilous: g.movers.some(
        (m) =>
          m.motion.type !== "slide" ||
          level.strokes[m.stroke].mat === Mat.Deadly,
      ),
      settle: level.strokes.some((s) => s.mat === Mat.Deadly) ? 20 : 0,
      roomL: new Float64Array(n),
      roomR: new Float64Array(n),
      from,
      to: Int16Array.from(edges.map((e) => e.b)),
      cost: Float64Array.from(edges.map((e) => e.cost)),
      kind: Uint8Array.from(edges.map((e) => e.kind)),
      plans: edges.map((e) => e.plan),
      rfrom: new Int32Array(n + 1),
      reach: new Uint8Array(n * n),
      rin: new Int32Array(m),
      src: Int16Array.from(edges.map((e) => e.a)),
    };
    const count = new Int32Array(n + 1);
    for (const e of edges) count[e.b]++;
    let o = 0;
    for (let i = 0; i < n; i++) {
      nav.rfrom[i] = o;
      o += count[i];
      count[i] = nav.rfrom[i];
    }
    nav.rfrom[n] = o;
    for (let e = 0; e < m; e++) nav.rin[count[edges[e].b]++] = e;
    rooms(nav);
    reachable(nav);
    return nav;
  };

  const self: Builder = {
    nav: null,
    tick: -1,
    work(count) {
      if (self.nav) return self.nav;
      if (at < 0) {
        findNodes();
        at = 0;
        if (count !== Infinity) return null;
      }
      for (let k = 0; k < count && moment < moments; k++) {
        t0 = (span * moment) / moments;
        if (at < xs.length) connect(at++);
        else {
          at = 0;
          moment++;
        }
      }
      if (moment >= moments) {
        weigh();
        self.nav = finish();
        raw.length = 0;
      }
      return self.nav;
    },
  };
  return self;
}

function reachable(nav: Nav): void {
  // Ground that turns over takes its passengers everywhere sooner or later.
  if (
    nav.g.movers.some(
      (m) => m.motion.type === "spin" && nav.g.mat[m.s0] !== Mat.Deadly,
    )
  ) {
    nav.reach.fill(1);
    return;
  }
  const stack: number[] = [];
  for (let a = 0; a < nav.n; a++) {
    const o = a * nav.n;
    nav.reach[o + a] = 1;
    stack.push(a);
    while (stack.length) {
      const v = stack.pop()!;
      for (let e = nav.from[v]; e < nav.from[v + 1]; e++) {
        const t = nav.to[e];
        if (nav.reach[o + t]) continue;
        nav.reach[o + t] = 1;
        stack.push(t);
      }
    }
  }
}

function rooms(nav: Nav): void {
  for (let i = 0; i < nav.n; i++) {
    for (let dir = -1; dir <= 1; dir += 2) {
      let c = i;
      let d = 0;
      for (let hop = 0; hop < 40; hop++) {
        let next = -1;
        for (let e = nav.from[c]; e < nav.from[c + 1]; e++) {
          if (
            nav.kind[e] === Edge.Walk &&
            (nav.x[nav.to[e]] - nav.x[c]) * dir > 0
          )
            next = nav.to[e];
        }
        if (next < 0) break;
        d += Math.abs(nav.x[next] - nav.x[c]);
        c = next;
      }
      (dir < 0 ? nav.roomL : nav.roomR)[i] = d;
    }
  }
}

// ---------------------------------------------------------------- search

const heapK = new Float64Array(2048);
const heapV = new Int16Array(2048);
let heapN = 0;
function push(k: number, v: number): void {
  if (heapN >= 2047) return;
  let i = heapN++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heapK[p] <= k) break;
    heapK[i] = heapK[p];
    heapV[i] = heapV[p];
    i = p;
  }
  heapK[i] = k;
  heapV[i] = v;
}
function pop(): number {
  const v = heapV[0];
  const k = heapK[--heapN];
  const lv = heapV[heapN];
  let i = 0;
  for (;;) {
    let c = i * 2 + 1;
    if (c >= heapN) break;
    if (c + 1 < heapN && heapK[c + 1] < heapK[c]) c++;
    if (heapK[c] >= k) break;
    heapK[i] = heapK[c];
    heapV[i] = heapV[c];
    i = c;
  }
  heapK[i] = k;
  heapV[i] = lv;
  return v;
}

/** Edges a bot has given up on for a while. */
export interface Avoid {
  edge: Int32Array;
  until: Float64Array;
  i: number;
}
export const newAvoid = (): Avoid => ({
  edge: new Int32Array(12).fill(-1),
  until: new Float64Array(12),
  i: 0,
});
export function avoidEdge(a: Avoid, edge: number, until: number): void {
  a.edge[a.i] = edge;
  a.until[a.i] = until;
  a.i = (a.i + 1) % a.edge.length;
}

/**
 * Cost to reach `goal` from every node, in ticks. `risk` is an extra cost per node (hazards, dead
 * chunks = Infinity).
 */
export function costTo(
  nav: Nav,
  goal: number,
  risk: Float64Array,
  avoid: Avoid,
  tick: number,
  out: Float64Array,
): void {
  out.fill(Infinity, 0, nav.n);
  if (goal < 0) return;
  out[goal] = 0;
  heapN = 0;
  push(0, goal);
  while (heapN > 0) {
    const k = heapK[0];
    const v = pop();
    if (k > out[v]) continue;
    for (let i = nav.rfrom[v], end = nav.rfrom[v + 1]; i < end; i++) {
      const e = nav.rin[i];
      const u = nav.src[e];
      const r = risk[u];
      if (r === Infinity) continue;
      let c = k + nav.cost[e] + r;
      if (c >= out[u]) continue;
      for (let a = 0; a < 12; a++)
        if (avoid.edge[a] === e && avoid.until[a] > tick) c += 200;
      if (c < out[u]) {
        out[u] = c;
        push(c, u);
      }
    }
  }
}

/** Is node i on the upper side of its stroke at levelT? Always true for still strokes. */
export function standable(nav: Nav, i: number, levelT: number): boolean {
  const g = nav.g;
  const m = g.moverOf[g.stroke[nav.seg[i]]];
  if (m < 0) return true;
  const mo = g.movers[m].motion;
  if (mo.type === "slide") return true;
  const t = (Math.PI * 2 * levelT) / mo.period + Math.PI * 2 * mo.phase;
  const rot = mo.type === "spin" ? t : mo.amp * Math.sin(t);
  return nav.nx[i] * Math.sin(rot) + nav.ny[i] * Math.cos(rot) < M.walkN;
}

const pt = { x: 0, y: 0 };
/** Current world position of a node. Result object is reused. */
export function nodePos(
  nav: Nav,
  i: number,
  levelT: number,
): { x: number; y: number } {
  strokePoint(nav.g, nav.g.stroke[nav.seg[i]], nav.x[i], nav.y[i], levelT, pt);
  return pt;
}

/** Closest living node to a body position, preferring the segment stood on and spots below. */
export function nodeNear(
  nav: Nav,
  w: World,
  x: number,
  y: number,
  seg: number,
  maxD: number,
): number {
  let best = -1;
  let bd = maxD * maxD;
  const still = nav.g.movers.length === 0;
  for (let i = 0; i < nav.n; i++) {
    if (!w.chunks[nav.seg[i]]) continue;
    let nx = nav.x[i];
    let ny = nav.y[i];
    if (!still && nav.g.moves[nav.seg[i]]) {
      if (!standable(nav, i, w.levelT)) continue;
      const p = nodePos(nav, i, w.levelT);
      nx = p.x;
      ny = p.y;
    }
    const dx = nx - x;
    if (dx > maxD || dx < -maxD) continue;
    const dy = ny - y;
    let d = dx * dx + dy * dy * (dy < -30 ? 5 : 2);
    if (nav.seg[i] === seg) d *= 0.5;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
