/** The world as drawn: between two ticks. haboku's own, less what it does about a server. */
import { MAX_PLAYERS } from "../../shared/constants.ts";
import {
  P,
  type PaintSeg,
  type Pickup,
  type Projectile,
  type World,
} from "../../shared/types.ts";

const TAU = Math.PI * 2;
/** Further than this is a teleport. */
const SNAP = 250;

/** Shortest signed turn from a to b. */
const turn = (a: number, b: number): number => {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
};
const wrap = (a: number): number =>
  a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;

const near = (
  a: { x: number; y: number },
  b: { x: number; y: number },
): boolean => Math.abs(a.x - b.x) < SNAP && Math.abs(a.y - b.y) < SNAP;
/** Timers interpolate while they count up, at any speed the world runs at, and never across a reset. */
const ramp = (a: number, b: number, k: number): number =>
  b > a && b - a < 2.5 ? a + (b - a) * k : b;

export class View {
  readonly world: World;
  private spare = {
    projectiles: [] as Projectile[],
    pickups: [] as Pickup[],
    paint: [] as PaintSeg[],
  };

  constructor(like: World, clone: (w: World) => World) {
    this.world = clone(like);
  }

  /** alpha: 0 = prev, 1 = cur. `aim` is the reader's own, straight from the mouse. */
  build(
    prev: World,
    cur: World,
    alpha: number,
    me: number,
    aim: number,
  ): World {
    const v = this.world;
    const same = prev.round === cur.round && prev.level === cur.level;
    const mix = (a: number, b: number) => a + (b - a) * alpha;

    v.tick = cur.tick;
    v.rng = cur.rng;
    v.phase = cur.phase;
    v.phaseT =
      same && prev.phase === cur.phase && cur.phaseT >= prev.phaseT
        ? mix(prev.phaseT, cur.phaseT)
        : cur.phaseT;
    v.ts = cur.ts;
    v.level = cur.level;
    v.levelT =
      same && cur.levelT >= prev.levelT
        ? mix(prev.levelT, cur.levelT)
        : cur.levelT;
    v.round = cur.round;
    v.target = cur.target;
    v.winner = cur.winner;
    v.dropIn = cur.dropIn;
    v.nextId = cur.nextId;
    v.hz.length = cur.hz.length;
    for (let i = 0; i < cur.hz.length; i++) v.hz[i] = cur.hz[i]!;

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = cur.players[i]!;
      const o = v.players[i]!;
      const q = prev.players[i]!;
      Object.assign(o, p);
      if (!p.active || !same || !q.active || q.alive !== p.alive || !near(q, p))
        continue;
      o.x = mix(q.x, p.x);
      o.y = mix(q.y, p.y);
      o.aim = wrap(q.aim + turn(q.aim, p.aim) * alpha);
      o.actT = ramp(q.actT, p.actT, alpha);
      o.airT = ramp(q.airT, p.airT, alpha);
      o.groundT = ramp(q.groundT, p.groundT, alpha);
      o.blockT = ramp(q.blockT, p.blockT, alpha);
      if (p.charge > q.charge) o.charge = mix(q.charge, p.charge);
    }

    fit(v.projectiles, cur.projectiles.length, this.spare.projectiles);
    for (let i = 0, j = 0; i < cur.projectiles.length; i++) {
      const p = cur.projectiles[i]!;
      const o = Object.assign(v.projectiles[i]!, p);
      const q = same ? byId(prev.projectiles, p.id, j) : undefined;
      if (!q) continue;
      j++;
      if (q.stuck !== p.stuck || !near(q, p)) continue;
      o.x = mix(q.x, p.x);
      o.y = mix(q.y, p.y);
      if (p.kind === P.Dragon) o.a = wrap(q.a + turn(q.a, p.a) * alpha);
    }

    fit(v.pickups, cur.pickups.length, this.spare.pickups);
    for (let i = 0, j = 0; i < cur.pickups.length; i++) {
      const p = cur.pickups[i]!;
      const o = Object.assign(v.pickups[i]!, p);
      const q = same ? byId(prev.pickups, p.id, j) : undefined;
      if (!q) continue;
      j++;
      o.x = mix(q.x, p.x);
      o.y = mix(q.y, p.y);
      o.rot = mix(q.rot, p.rot);
    }

    fit(v.paint, cur.paint.length, this.spare.paint);
    for (let i = 0; i < cur.paint.length; i++)
      Object.assign(v.paint[i]!, cur.paint[i]!);

    if (v.chunks.length !== cur.chunks.length)
      v.chunks = new Uint8Array(cur.chunks.length);
    v.chunks.set(cur.chunks);

    if (me >= 0 && Number.isFinite(aim)) v.players[me]!.aim = aim;
    return v;
  }
}

function byId<T extends { id: number }>(
  list: readonly T[],
  id: number,
  hint: number,
): T | undefined {
  if (list[hint]?.id === id) return list[hint];
  for (const t of list) if (t.id === id) return t;
  return undefined;
}
function fit<T>(list: T[], n: number, spare: T[]): void {
  while (list.length > n) spare.push(list.pop()!);
  while (list.length < n) list.push(spare.pop() ?? ({} as T));
}
