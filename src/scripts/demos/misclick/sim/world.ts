// The simulation. step(state, inputs, commands) advances one tick in place and returns what happened.

import { CONFIG, FLAIL, HURRY, INTRO, PARRY, STORM } from "./config";
import {
  DT,
  H,
  SLOTS,
  SUBSTEPS,
  W,
  type Box,
  type BoxKind,
  type Ev,
  type EventType,
  type Input,
  type Mode,
  type Player,
  type State,
  type Wall,
} from "./types";

const { sqrt, abs, min, max, floor, imul } = Math;

// ---------------------------------------------------------------- state

function freshPlayer(slot: number): Player {
  return {
    on: 0,
    away: 0,
    ready: 0,
    team: slot % 2,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    b: 0,
    pb: 0,
    hp: 100,
    alive: 0,
    stun: 0,
    grip: 1,
    safe: 0,
    hit: [0, 0, 0, 0],
    chain: [],
    held: 0,
    hx: 0,
    hy: 0,
    parry: 0,
    rest: 0,
    kills: 0,
    dealt: 0,
    best: 0,
  };
}

/** One window of the page, to be set in the arena. */
export interface Pane {
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A round of its own: who is in it and where they stand, and which windows are lying about. */
export function createRound(
  seed: number,
  mode: Mode,
  stands: ([x: number, y: number] | null)[],
  panes: Pane[],
  round = 1,
): State {
  const s: State = {
    tick: 0,
    rng: seed | 0,
    nextId: 1,
    phase: "intro",
    time: 0,
    mode,
    map: 0,
    round,
    goal: 1,
    wins: [0, 0, 0, 0],
    winners: [],
    players: [],
    boxes: [],
    pops: [],
    popIn: 0,
    freeze: 0,
    slow: 0,
  };
  for (let i = 0; i < SLOTS; i++) s.players.push(freshPlayer(i));
  // Sturdier than the game's own: they are the page, and it should last the round.
  panes.forEach((b, i) => {
    addBox(s, "page", b.title, b.x, b.y, b.w, b.h, 260).seed = i;
  });
  stands.forEach((at, i) => {
    if (at) enter(s, i, at[0], at[1]);
  });
  return s;
}

function enter(s: State, i: number, x: number, y: number) {
  const p = s.players[i];
  p.on = p.alive = 1;
  p.x = p.tx = x;
  p.y = p.ty = y;
  p.grip = 0;
  p.safe = 0.6;
  // The weapon drops out of the hand: every link starts there, and falls.
  for (let k = 1; k <= FLAIL.nodes; k++)
    p.chain.push(x + (x < W / 2 ? -2 : 2), y + k, 0, 60 * k);
}

/** Copies plain data. Much faster than structuredClone, and this runs every frame. */
export function clone<T>(v: T): T {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) {
    const n = v.length,
      out = new Array(n);
    if (n && typeof v[0] !== "object")
      for (let i = 0; i < n; i++) out[i] = v[i];
    else for (let i = 0; i < n; i++) out[i] = clone(v[i]);
    return out as T;
  }
  const out: Record<string, unknown> = {};
  for (const k in v) {
    const x = v[k];
    out[k] = typeof x === "object" ? clone(x) : x;
  }
  return out as T;
}

export function rand(s: State): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Where a moving wall is right now: a triangle wave, softened at the ends. */
export function wallAt(
  w: Wall,
  tick: number,
): [x: number, y: number, vx: number, vy: number] {
  if (!w.period) return [w.x, w.y, 0, 0];
  const wave = (t: number) => {
    const p = t - floor(t);
    const u = p < 0.5 ? p * 4 - 1 : 3 - p * 4;
    return u * (1.5 - 0.5 * u * u);
  };
  const t = (tick * DT) / w.period,
    k = wave(t),
    d = (wave(t + DT / w.period) - k) / DT;
  return [
    w.x + (w.mx ?? 0) * k,
    w.y + (w.my ?? 0) * k,
    (w.mx ?? 0) * d,
    (w.my ?? 0) * d,
  ];
}

const NO_WALLS: Wall[] = [];
export const wallsOf = (_: State): Wall[] => NO_WALLS;

// ---------------------------------------------------------------- step

let evs: Ev[] = [];
function emit(
  s: State,
  type: EventType,
  x: number,
  y: number,
  a = -1,
  b = -1,
  v = 0,
  vx = 0,
  vy = 0,
): Ev {
  const e: Ev = { type, tick: s.tick, x, y, a, b, v, vx, vy };
  evs.push(e);
  return e;
}

export function step(s: State, inputs: (Input | undefined)[]): Ev[] {
  evs = [];
  s.tick++;
  if (s.tick === 1) emit(s, "intro", W / 2, H / 2, -1, -1, s.round);

  for (let i = 0; i < SLOTS; i++) {
    const p = s.players[i],
      n = inputs[i];
    p.pb = p.b;
    if (p.on && n) {
      p.tx = max(0, min(W, n.x));
      p.ty = max(0, min(H, n.y));
      p.b = n.b;
    } else p.b = 0;
  }

  if (s.freeze > 0) {
    // Hit-stop. Pressing or letting go during it is noticed when it ends.
    s.freeze--;
    for (const p of s.players) if (p.on) p.b = p.pb;
    return evs;
  }

  let dt = DT;
  if (s.slow > 0) {
    s.slow = max(0, s.slow - DT);
    dt = DT * 0.22;
  }
  s.time += s.phase === "outro" ? DT : dt;

  for (let i = 0; i < SLOTS; i++) if (s.players[i].alive) press(s, i);
  const h = dt / SUBSTEPS;
  for (let k = 0; k < SUBSTEPS; k++) substep(s, h, SUBSTEPS - k);
  for (let i = 0; i < SLOTS; i++) if (s.players[i].alive) tickPlayer(s, i, dt);
  tickBoxes(s, dt);
  if (s.phase === "fight") storm(s, dt);
  flow(s);
  return evs;
}

// ---------------------------------------------------------------- flow

function addBox(
  s: State,
  kind: BoxKind,
  title: string,
  x: number,
  y: number,
  w: number,
  h: number,
  hp: number,
  ttl = 0,
): Box {
  const b: Box = {
    id: s.nextId++,
    kind,
    title,
    seed: floor(rand(s) * 1000),
    x,
    y,
    w,
    h,
    vx: 0,
    vy: 0,
    hp,
    max: hp,
    by: -1,
    live: 0,
    ttl,
  };
  s.boxes.push(b);
  return b;
}

const ADS = [
  "YOU|WON",
  "FREE|RAM",
  "HOT|DEALS",
  "1 WEIRD|TRICK",
  "CLICK|HERE",
  "DOWNLOAD|NOW",
];
const title = (s: State) => ADS[floor(rand(s) * ADS.length)];

function finishRound(s: State, winners: number[]) {
  s.phase = "outro";
  s.time = 0;
  s.winners = winners;
  for (const w of winners) s.wins[w]++;
  for (const p of s.players) drop(s, p);
  emit(s, "round", W / 2, H / 2, winners[0] ?? -1, -1, winners.length);
}

function flow(s: State) {
  if (s.phase === "intro") {
    if (s.time >= INTRO) {
      s.phase = "fight";
      s.time = 0;
      s.popIn = 0;
      emit(s, "go", W / 2, H / 2);
    }
    return;
  }
  if (s.phase === "outro") return;
  const c = CONFIG[s.mode],
    up: number[] = [];
  s.players.forEach((p, i) => {
    if (p.on && p.alive && !p.away) up.push(i);
  });
  if (up.length <= 1) finishRound(s, up);
  else if (s.time > c.limit) {
    let bestHp = 0;
    for (const i of up) bestHp = max(bestHp, s.players[i].hp);
    const w = up.filter((i) => s.players[i].hp === bestHp);
    finishRound(s, w.length === 1 ? w : []);
  }
}

// ---------------------------------------------------------------- damage

function hurt(
  s: State,
  victim: number,
  by: number,
  dmg: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  stun: number,
  cool = 0.7,
) {
  const p = s.players[victim];
  if (!p.alive || p.away || p.safe > 0) return false;
  dmg *= HURRY;
  if (by >= 0) {
    if (p.hit[by] > 0) return false;
    p.hit[by] = cool;
  }
  const l = sqrt(vx * vx + vy * vy) || 1,
    k = min(l, 900) / l;
  p.vx = vx * k;
  p.vy = vy * k;
  p.stun = max(p.stun, stun);
  p.grip = 0;
  drop(s, p);
  // Nothing counts during the countdown or after the bell.
  const real = s.phase === "fight";
  if (real) p.hp -= dmg;
  emit(s, "hit", x, y, by, victim, dmg, vx * k, vy * k);
  if (by >= 0 && real) {
    const a = s.players[by];
    a.dealt += min(dmg, dmg + min(0, p.hp));
    a.best = max(a.best, dmg);
  }
  if (p.hp <= 0) {
    p.hp = 0;
    p.alive = 0;
    p.stun = 1.4;
    if (by >= 0 && by !== victim && real) s.players[by].kills++;
    emit(s, "kill", p.x, p.y, by, victim, dmg, vx * k, vy * k);
    let left = 0;
    for (const q of s.players) if (q.on && q.alive && !q.away) left++;
    if (real && left <= 1) {
      s.freeze = 9;
      s.slow = 1.1;
    } else s.freeze = 6;
  } else if (real) s.freeze = max(s.freeze, floor(1 + dmg / 9));
  return true;
}

function damageBox(
  s: State,
  b: Box,
  dmg: number,
  by: number,
  vx: number,
  vy: number,
) {
  if (fixed(s)) return;
  b.hp -= dmg;
  if (b.hp > 0) {
    if (dmg > 6) emit(s, "crack", b.x, b.y, by, -1, dmg, vx, vy).box = clone(b);
    return;
  }
  remove(s, b, by, vx, vy);
}

function remove(s: State, b: Box, by: number, vx: number, vy: number) {
  const i = s.boxes.indexOf(b);
  if (i < 0) return;
  s.boxes.splice(i, 1);
  for (const p of s.players) if (p.held === b.id) p.held = 0;
  emit(s, "shatter", b.x, b.y, by, -1, sqrt(vx * vx + vy * vy), vx, vy).box = b;
}

function drop(s: State, p: Player) {
  if (!p.held) return;
  const b = s.boxes.find((q) => q.id === p.held);
  p.held = 0;
  if (b) b.live = 0;
}

// ---------------------------------------------------------------- hands

function press(s: State, i: number) {
  const p = s.players[i],
    down = p.b && !p.pb,
    up = !p.b && p.pb;
  if (p.stun > 0) {
    if (!p.b) drop(s, p);
    return;
  }

  if (down) {
    const b = fixed(s) ? null : boxUnder(s, p.x, p.y, 9);
    if (b) {
      p.held = b.id;
      p.hx = b.x - p.x;
      p.hy = b.y - p.y;
      b.by = i;
      emit(s, "grab", p.x, p.y, i).box = clone(b);
    } else if (p.rest <= 0) {
      p.parry = PARRY.time;
      p.rest = PARRY.rest;
      emit(s, "parry", p.x, p.y, i);
    }
  }
  if (up && p.held) {
    const b = s.boxes.find((q) => q.id === p.held);
    p.held = 0;
    if (b) {
      const v = sqrt(b.vx * b.vx + b.vy * b.vy);
      b.by = i;
      b.live = 1.3;
      if (v > 150)
        emit(s, "throw", b.x, b.y, i, -1, v, b.vx, b.vy).box = clone(b);
    }
  }
}

function boxUnder(s: State, x: number, y: number, slack: number): Box | null {
  for (let i = s.boxes.length - 1; i >= 0; i--) {
    const b = s.boxes[i];
    if (abs(x - b.x) < b.w / 2 + slack && abs(y - b.y) < b.h / 2 + slack)
      return b;
  }
  return null;
}

function tickPlayer(s: State, i: number, dt: number) {
  const p = s.players[i];
  p.safe = max(0, p.safe - dt);
  p.parry = max(0, p.parry - dt);
  p.rest = max(0, p.rest - dt);
  for (let k = 0; k < SLOTS; k++) p.hit[k] = max(0, p.hit[k] - dt);
  if (p.stun <= 0) p.grip = min(1, p.grip + dt * 4.5);
}

// ---------------------------------------------------------------- physics

// Results of the last circle-against-box test.
let nx = 0,
  ny = 0,
  depth = 0;
function touch(
  x: number,
  y: number,
  r: number,
  bx: number,
  by: number,
  hw: number,
  hh: number,
): boolean {
  const dx = x - bx,
    dy = y - by;
  if (abs(dx) >= hw + r || abs(dy) >= hh + r) return false;
  const cx = max(-hw, min(hw, dx)),
    cy = max(-hh, min(hh, dy));
  const ex = dx - cx,
    ey = dy - cy,
    d2 = ex * ex + ey * ey;
  if (d2 > 0) {
    if (d2 >= r * r) return false;
    const d = sqrt(d2);
    nx = ex / d;
    ny = ey / d;
    depth = r - d;
    return true;
  }
  const px = hw - abs(dx),
    py = hh - abs(dy);
  if (px < py) {
    nx = dx < 0 ? -1 : 1;
    ny = 0;
    depth = px + r;
  } else {
    nx = 0;
    ny = dy < 0 ? -1 : 1;
    depth = py + r;
  }
  return true;
}

const weight = (b: Box) => max(0.8, (b.w * b.h) / 3200);
/** Nothing counts during the countdown, and that goes for the windows too: they
    stand where the page put them, whole, for as long as it takes to read one.
    And for a second after the bell, while the word is still coming down. */
const fixed = (s: State) =>
  s.phase === "intro" || (s.phase === "fight" && s.time < 1);

function substep(s: State, h: number, left: number) {
  if (h <= 0) return;
  const walls = wallsOf(s),
    conf = CONFIG[s.mode];

  for (let i = 0; i < SLOTS; i++) {
    const p = s.players[i];
    if (!p.alive) continue;
    move(s, p, h, left, conf.speed, conf.r, walls);
    swing(s, p, h, walls);
  }
  for (let i = 0; i < SLOTS; i++)
    for (let j = i + 1; j < SLOTS; j++) {
      const a = s.players[i],
        b = s.players[j];
      if (!a.alive || !b.alive || a.away || b.away) continue;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = sqrt(dx * dx + dy * dy),
        r = conf.r * 2;
      if (d >= r || d < 1e-6) continue;
      const k = (r - d) / d / 2;
      a.x -= dx * k;
      a.y -= dy * k;
      b.x += dx * k;
      b.y += dy * k;
    }
  for (const b of [...s.boxes]) moveBox(s, b, h, walls);
  flails(s);
  for (let i = 0; i < SLOTS; i++)
    if (s.players[i].alive && s.players[i].parry > 0) parry(s, i);
}

function move(
  s: State,
  p: Player,
  h: number,
  left: number,
  speed: number,
  r: number,
  walls: Wall[],
) {
  const ox = p.x,
    oy = p.y;
  if (p.stun > 0) {
    p.stun -= h;
    const k = 1 / (1 + 3.2 * h);
    p.vx *= k;
    p.vy *= k;
    p.x += p.vx * h;
    p.y += p.vy * h;
  } else {
    const cap = speed * (0.12 + 0.88 * p.grip);
    const dx = p.tx - p.x,
      dy = p.ty - p.y,
      d = sqrt(dx * dx + dy * dy);
    if (d > 1e-9) {
      const go = min(d / left, cap * h);
      p.x += (dx / d) * go;
      p.y += (dy / d) * go;
    }
  }
  let bumped = false;
  for (const w of walls) {
    const [wx, wy] = wallAt(w, s.tick);
    if (touch(p.x, p.y, r, wx, wy, w.w / 2, w.h / 2)) {
      p.x += nx * depth;
      p.y += ny * depth;
      bumped = true;
    }
  }
  for (const b of s.boxes) {
    if (b.id === p.held) continue;
    if (!touch(p.x, p.y, r, b.x, b.y, b.w / 2, b.h / 2)) continue;
    // Windows are heavy: you lean on them and they slide.
    const share = fixed(s) ? 0 : 1 / (1 + weight(b));
    b.x -= nx * depth * share;
    b.y -= ny * depth * share;
    p.x += nx * depth * (1 - share);
    p.y += ny * depth * (1 - share);
    const vn = -(p.vx * nx + p.vy * ny);
    if (vn > 0) {
      const push = min(vn, 500) * share * 0.12;
      b.vx -= nx * push;
      b.vy -= ny * push;
    }
    bumped = true;
  }
  const lo = r - 2;
  if (p.x < lo) {
    p.x = lo;
    bumped = true;
  } else if (p.x > W - lo) {
    p.x = W - lo;
    bumped = true;
  }
  if (p.y < lo) {
    p.y = lo;
    bumped = true;
  } else if (p.y > H - lo) {
    p.y = H - lo;
    bumped = true;
  }
  if (p.stun > 0) {
    if (bumped) {
      // Thrown into something: come off it.
      const mx = (p.x - ox) / h,
        my = (p.y - oy) / h;
      if (abs(mx) < abs(p.vx) * 0.5) p.vx *= -0.6;
      if (abs(my) < abs(p.vy) * 0.5) p.vy *= -0.6;
    }
  } else {
    p.vx = (p.x - ox) / h;
    p.vy = (p.y - oy) / h;
  }
}

const start: number[] = [];

/** A chain is weights that must stay within reach of each other. */
function swing(s: State, p: Player, h: number, walls: Wall[]) {
  const c = p.chain,
    n = c.length / 4;
  if (!n) return;
  const len = FLAIL.link,
    drag = 1 / (1 + FLAIL.drag * h),
    cap = FLAIL.cap;
  for (let k = 0; k < n; k++) {
    const o = k * 4;
    start[k * 2] = c[o];
    start[k * 2 + 1] = c[o + 1];
    c[o] += c[o + 2] * drag * h;
    c[o + 1] += c[o + 3] * drag * h;
  }
  const last = n - 1;
  for (let it = 0; it < 10; it++) {
    for (let k = 0; k < n; k++) {
      const o = k * 4,
        ax = k ? c[o - 4] : p.x,
        ay = k ? c[o - 3] : p.y;
      const dx = c[o] - ax,
        dy = c[o + 1] - ay,
        d = sqrt(dx * dx + dy * dy);
      if (d < 1e-6 || d <= len) continue;
      const over = (d - len) / d;
      // The hand never gives way; the head is eight times heavier than a link.
      const wa = k === 0 ? 0 : 1,
        wb = k === last ? 0.12 : 1,
        t = wa + wb;
      if (wa) {
        c[o - 4] += dx * over * (wa / t);
        c[o - 3] += dy * over * (wa / t);
      }
      c[o] -= dx * over * (wb / t);
      c[o + 1] -= dy * over * (wb / t);
    }
  }
  // Whatever slack ten passes left, take it out from the hand down, so the chain never stretches.
  for (let k = 0; k < n; k++) {
    const o = k * 4,
      ax = k ? c[o - 4] : p.x,
      ay = k ? c[o - 3] : p.y;
    const dx = c[o] - ax,
      dy = c[o + 1] - ay,
      d = sqrt(dx * dx + dy * dy);
    if (d > len * 1.04) {
      const q = (len * 1.04) / d;
      c[o] = ax + dx * q;
      c[o + 1] = ay + dy * q;
    }
  }
  for (let k = 0; k < n; k++) {
    const o = k * 4;
    let vx = (c[o] - start[k * 2]) / h,
      vy = (c[o + 1] - start[k * 2 + 1]) / h;
    const v = sqrt(vx * vx + vy * vy);
    if (v > cap) {
      vx *= cap / v;
      vy *= cap / v;
    }
    c[o + 2] = vx;
    c[o + 3] = vy;
  }
  const o = last * 4;
  const bounce = (e: number) => {
    c[o] += nx * depth;
    c[o + 1] += ny * depth;
    const vn = c[o + 2] * nx + c[o + 3] * ny;
    if (vn < 0) {
      c[o + 2] -= (1 + e) * vn * nx;
      c[o + 3] -= (1 + e) * vn * ny;
    }
    return -vn;
  };
  const who = s.players.indexOf(p);
  for (const w of walls) {
    const [wx, wy] = wallAt(w, s.tick);
    if (touch(c[o], c[o + 1], FLAIL.r, wx, wy, w.w / 2, w.h / 2)) {
      const v = bounce(0.55);
      if (v > 260)
        emit(
          s,
          "slam",
          c[o] - nx * FLAIL.r,
          c[o + 1] - ny * FLAIL.r,
          who,
          -1,
          v,
          nx,
          ny,
        );
    }
  }
  for (const b of [...s.boxes]) {
    if (
      b.id === p.held ||
      !touch(c[o], c[o + 1], FLAIL.r, b.x, b.y, b.w / 2, b.h / 2)
    )
      continue;
    const cx = c[o] - nx * FLAIL.r,
      cy = c[o + 1] - ny * FLAIL.r,
      ivx = c[o + 2],
      ivy = c[o + 3],
      ux = nx,
      uy = ny;
    const v = bounce(0.35),
      w = weight(b);
    if (v > 0 && !fixed(s)) {
      b.vx -= (ux * v * 0.9) / (1 + w);
      b.vy -= (uy * v * 0.9) / (1 + w);
    }
    if (v > 220) {
      emit(s, "slam", cx, cy, who, -1, v, ux, uy);
      damageBox(s, b, v * 0.055, who, ivx * 0.5, ivy * 0.5);
    }
  }
  for (const [ax, lo, hi, vi] of [
    [0, FLAIL.r, W - FLAIL.r, 2],
    [1, FLAIL.r, H - FLAIL.r, 3],
  ] as const) {
    const q = c[o + ax];
    if (q >= lo && q <= hi) continue;
    c[o + ax] = q < lo ? lo : hi;
    const v = abs(c[o + vi]);
    if (q < lo === c[o + vi] < 0) c[o + vi] *= -0.55;
    if (v > 300)
      emit(
        s,
        "slam",
        c[o],
        c[o + 1],
        who,
        -1,
        v,
        ax ? 0 : q < lo ? 1 : -1,
        ax ? (q < lo ? 1 : -1) : 0,
      );
  }
}

function flails(s: State) {
  for (let i = 0; i < SLOTS; i++) {
    const a = s.players[i];
    if (!a.alive || a.away || !a.chain.length) continue;
    const c = a.chain,
      o = c.length - 4;
    for (let j = 0; j < SLOTS; j++) {
      const b = s.players[j];
      if (j === i || !b.alive || b.away) continue;
      // Head against head.
      if (j > i && b.chain.length) {
        const d = b.chain,
          q = d.length - 4,
          dx = d[q] - c[o],
          dy = d[q + 1] - c[o + 1],
          l = sqrt(dx * dx + dy * dy);
        if (l < FLAIL.r * 2 && l > 1e-6) {
          const ux = dx / l,
            uy = dy / l,
            k = FLAIL.r - l / 2;
          c[o] -= ux * k;
          c[o + 1] -= uy * k;
          d[q] += ux * k;
          d[q + 1] += uy * k;
          const rel = (c[o + 2] - d[q + 2]) * ux + (c[o + 3] - d[q + 3]) * uy;
          if (rel > 0) {
            c[o + 2] -= rel * ux;
            c[o + 3] -= rel * uy;
            d[q + 2] += rel * ux;
            d[q + 3] += rel * uy;
            if (rel > 200)
              emit(
                s,
                "clang",
                (c[o] + d[q]) / 2,
                (c[o + 1] + d[q + 1]) / 2,
                i,
                j,
                rel,
                ux,
                uy,
              );
          }
        }
      }
      const dx = b.x - c[o],
        dy = b.y - c[o + 1],
        l = sqrt(dx * dx + dy * dy);
      if (l >= FLAIL.r + 8 || l < 1e-6 || b.parry > 0) continue;
      const ux = dx / l,
        uy = dy / l,
        rel = (c[o + 2] - b.vx) * ux + (c[o + 3] - b.vy) * uy;
      const k = FLAIL.r + 8 - l;
      c[o] -= ux * k;
      c[o + 1] -= uy * k;
      if (rel > FLAIL.min) {
        const t = min(1, (rel - FLAIL.min) / (FLAIL.full - FLAIL.min));
        const vx = c[o + 2] * 0.55,
          vy = c[o + 3] * 0.55;
        if (
          hurt(
            s,
            j,
            i,
            6 + 14 * t + 26 * t * t,
            b.x - ux * 8,
            b.y - uy * 8,
            vx,
            vy,
            0.14 + 0.3 * t,
          )
        ) {
          c[o + 2] *= 0.35;
          c[o + 3] *= 0.35;
        }
      } else if (rel > 0) {
        c[o + 2] -= rel * 1.3 * ux;
        c[o + 3] -= rel * 1.3 * uy;
      }
    }
  }
}

function parry(s: State, i: number) {
  const p = s.players[i];
  for (let j = 0; j < SLOTS; j++) {
    const a = s.players[j];
    if (j === i || !a.alive || !a.chain.length) continue;
    const c = a.chain,
      o = c.length - 4,
      dx = c[o] - p.x,
      dy = c[o + 1] - p.y,
      l = sqrt(dx * dx + dy * dy);
    if (l > PARRY.r + FLAIL.r || l < 1e-6) continue;
    const ux = dx / l,
      uy = dy / l,
      v = sqrt(c[o + 2] * c[o + 2] + c[o + 3] * c[o + 3]);
    if (c[o + 2] * ux + c[o + 3] * uy > 0) continue;
    const out = max(500, v * 1.05);
    c[o + 2] = ux * out;
    c[o + 3] = uy * out;
    if (v > FLAIL.min) {
      p.rest = 0.15;
      emit(s, "deflect", p.x + ux * 14, p.y + uy * 14, i, j, v, ux, uy);
      if (s.phase === "fight") s.freeze = max(s.freeze, 3);
    }
  }
  for (const b of s.boxes) {
    if (fixed(s)) break;
    if (!touch(p.x, p.y, PARRY.r, b.x, b.y, b.w / 2, b.h / 2)) continue;
    const vn = -(b.vx * nx + b.vy * ny),
      k = 420 / weight(b);
    if (-vn > 200) continue;
    const thrown =
      b.live > 0 &&
      b.by >= 0 &&
      b.by !== i &&
      b.by < SLOTS &&
      sqrt(b.vx * b.vx + b.vy * b.vy) > 200;
    const go = thrown
      ? max(700, sqrt(b.vx * b.vx + b.vy * b.vy) * 1.1)
      : min(k, 420);
    b.vx = -nx * go;
    b.vy = -ny * go;
    b.by = i;
    b.live = thrown ? 1.3 : 0.5;
    if (thrown) {
      p.rest = 0.15;
      emit(s, "deflect", p.x - nx * 14, p.y - ny * 14, i, -1, go, -nx, -ny);
    }
  }
}

function moveBox(s: State, b: Box, h: number, walls: Wall[]) {
  let held = false;
  for (let i = 0; i < SLOTS; i++) {
    const p = s.players[i];
    if (p.held !== b.id || !p.alive) continue;
    // Held on a stiff spring, so a window has some swing to it and two hands can fight over one.
    held = true;
    const k = (h * 1500) / (0.7 + weight(b) * 0.3),
      dx = p.x + p.hx - b.x,
      dy = p.y + p.hy - b.y;
    b.vx += dx * k;
    b.vy += dy * k;
    const q = 1 / (1 + 48 * h);
    b.vx *= q;
    b.vy *= q;
    b.live = 0.2;
    b.by = i;
  }
  if (!held) {
    const q = 1 / (1 + (b.live > 0 ? 1 : 3.4) * h);
    b.vx *= q;
    b.vy *= q;
    b.live = max(0, b.live - h);
  }
  const v = sqrt(b.vx * b.vx + b.vy * b.vy);
  if (v > 1500) {
    b.vx *= 1500 / v;
    b.vy *= 1500 / v;
  }
  b.x += b.vx * h;
  b.y += b.vy * h;

  const hw = b.w / 2,
    hh = b.h / 2,
    ivx = b.vx,
    ivy = b.vy;
  let bang = 0;
  if (b.x < hw) {
    b.x = hw;
    if (b.vx < 0) {
      bang = max(bang, -b.vx);
      b.vx *= -0.45;
    }
  }
  if (b.x > W - hw) {
    b.x = W - hw;
    if (b.vx > 0) {
      bang = max(bang, b.vx);
      b.vx *= -0.45;
    }
  }
  if (b.y < hh) {
    b.y = hh;
    if (b.vy < 0) {
      bang = max(bang, -b.vy);
      b.vy *= -0.45;
    }
  }
  if (b.y > H - hh) {
    b.y = H - hh;
    if (b.vy > 0) {
      bang = max(bang, b.vy);
      b.vy *= -0.45;
    }
  }
  for (const w of walls) {
    const [wx, wy, wvx, wvy] = wallAt(w, s.tick),
      dx = b.x - wx,
      dy = b.y - wy;
    const ox = hw + w.w / 2 - abs(dx),
      oy = hh + w.h / 2 - abs(dy);
    if (ox <= 0 || oy <= 0) continue;
    if (ox < oy) {
      const d = dx < 0 ? -1 : 1;
      b.x += d * ox;
      const vn = (b.vx - wvx) * d;
      if (vn < 0) {
        bang = max(bang, -vn);
        b.vx = wvx - (b.vx - wvx) * 0.45;
      }
    } else {
      const d = dy < 0 ? -1 : 1;
      b.y += d * oy;
      const vn = (b.vy - wvy) * d;
      if (vn < 0) {
        bang = max(bang, -vn);
        b.vy = wvy - (b.vy - wvy) * 0.45;
      }
    }
  }
  for (const c of s.boxes) {
    if (c.id <= b.id) continue;
    const dx = c.x - b.x,
      dy = c.y - b.y,
      ox = hw + c.w / 2 - abs(dx),
      oy = hh + c.h / 2 - abs(dy);
    if (ox <= 0 || oy <= 0) continue;
    const wb = weight(b),
      wc = weight(c),
      t = wb + wc;
    const ax = ox < oy,
      d = (ax ? dx : dy) < 0 ? -1 : 1,
      o = min(ax ? ox : oy, 4);
    if (ax) {
      b.x -= (d * o * wc) / t;
      c.x += (d * o * wb) / t;
    } else {
      b.y -= (d * o * wc) / t;
      c.y += (d * o * wb) / t;
    }
    const rel = (ax ? b.vx - c.vx : b.vy - c.vy) * d;
    if (rel <= 0) continue;
    const jv = (1.35 * rel) / t;
    if (ax) {
      b.vx -= jv * wc * d;
      c.vx += jv * wb * d;
    } else {
      b.vy -= jv * wc * d;
      c.vy += jv * wb * d;
    }
    if (rel > 320) {
      emit(
        s,
        "slam",
        (b.x + c.x) / 2,
        (b.y + c.y) / 2,
        -1,
        -1,
        rel,
        ax ? d : 0,
        ax ? 0 : d,
      );
      const by = b.live > 0 ? b.by % 100 : c.by % 100;
      damageBox(s, c, rel * 0.05, by, ivx * 0.4, ivy * 0.4);
      bang = max(bang, rel);
    }
  }
  if (bang > 330) {
    emit(s, "slam", b.x, b.y, -1, -1, bang);
    damageBox(s, b, bang * 0.05, b.by, ivx * 0.4, ivy * 0.4);
  }

  // Being hit by one. Only a window that has been let go of: grinding a held one into somebody won every time.
  if (!held && b.live > 0 && b.by < SLOTS && v > 260)
    for (let j = 0; j < SLOTS; j++) {
      const p = s.players[j];
      if (!p.alive || p.away || j === b.by || p.held === b.id || p.parry > 0)
        continue;
      if (!touch(p.x, p.y, 9, b.x, b.y, hw, hh)) continue;
      const rel = b.vx * nx + b.vy * ny;
      if (rel < 220) continue;
      const t = min(1, (rel - 220) / 900),
        big = min(1.35, 0.75 + weight(b) * 0.2);
      if (
        hurt(
          s,
          j,
          b.by,
          (20 + 34 * t) * big,
          p.x - nx * 8,
          p.y - ny * 8,
          b.vx * 0.8,
          b.vy * 0.8,
          0.16 + 0.24 * t,
          0.4,
        )
      ) {
        b.vx *= 0.4;
        b.vy *= 0.4;
        damageBox(s, b, 45, b.by, ivx * 0.5, ivy * 0.5);
        return;
      }
    }
}

// ---------------------------------------------------------------- per tick

function tickBoxes(s: State, dt: number) {
  for (const b of [...s.boxes]) {
    if (b.ttl > 0) {
      b.ttl -= dt;
      if (b.ttl <= 0) remove(s, b, -1, 0, 0);
    }
  }
}

function schedule(s: State, t: number) {
  const w = 58 + floor(rand(s) * 5) * 8,
    h = 42 + floor(rand(s) * 3) * 6;
  let x = 0,
    y = 0;
  // Some land where they like, some come for you.
  const alive = s.players.filter((p) => p.on && p.alive && !p.away),
    aim =
      alive.length && rand(s) < 0.45
        ? alive[floor(rand(s) * alive.length)]
        : null;
  if (aim) {
    x = aim.x + (rand(s) - 0.5) * 50;
    y = aim.y + (rand(s) - 0.5) * 40;
  } else {
    x = rand(s) * W;
    y = rand(s) * H;
  }
  s.pops.push({
    x: max(w / 2, min(W - w / 2, floor(x))),
    y: max(h / 2, min(H - h / 2, floor(y))),
    w,
    h,
    t,
    seed: floor(rand(s) * 1000),
  });
  const p = s.pops[s.pops.length - 1];
  emit(s, "warn", p.x, p.y, -1, -1, t);
}

function storm(s: State, dt: number) {
  const c = CONFIG[s.mode];
  if (c.storm && s.time > c.storm) {
    s.popIn -= dt;
    if (s.popIn <= 0 && s.boxes.length < 22) {
      const late = min(1, (s.time - c.storm) / 20);
      s.popIn = 1.15 - 0.8 * late;
      schedule(s, STORM.warn);
    }
  }
  for (let i = s.pops.length - 1; i >= 0; i--) {
    const p = s.pops[i];
    p.t -= dt;
    if (p.t > 0) continue;
    s.pops.splice(i, 1);
    const box = addBox(s, "ad", title(s), p.x, p.y, p.w, p.h, 60, 7);
    emit(s, "pop", p.x, p.y, -1, -1, p.w).box = clone(box);
    for (let j = 0; j < SLOTS; j++) {
      const q = s.players[j];
      if (!q.alive || q.away || !touch(q.x, q.y, 8, p.x, p.y, p.w / 2, p.h / 2))
        continue;
      const dx = q.x - p.x || 1,
        dy = q.y - p.y,
        l = sqrt(dx * dx + dy * dy);
      hurt(
        s,
        j,
        -1,
        STORM.damage,
        q.x,
        q.y,
        (dx / l) * 420,
        (dy / l) * 420,
        0.3,
      );
    }
  }
}
