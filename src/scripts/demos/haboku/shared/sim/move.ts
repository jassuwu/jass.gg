/**
 * Moving one body through the ink.
 *
 * Motion is cut into steps shorter than a body is thick, so nothing is ever jumped over, and after each
 * step the deepest overlap is resolved first. How it is resolved depends on what the fighter is doing:
 *
 *  - on the ground, walkable ink pushes straight up and everything steeper pushes straight sideways.
 *    Speed along the surface is kept through bends, so slopes, valleys and seams cost nothing;
 *  - in the air, ink pushes along its normal and the velocity slides (or bounces, when tumbling).
 */
import { BODY_R, DT } from "../constants.ts";
import { Ev, HitKind, Mat, type PlayerState, type World } from "../types.ts";
import { credit, emit, hurt, kill, vulnerable, type Out } from "./combat.ts";
import {
  candN,
  cMat,
  cSeg,
  cStroke,
  drag,
  DRAG,
  FEET,
  gather,
  N,
  sepBody,
  sepFeet,
  type Geo,
} from "./geo.ts";
import { MOVE, SEAR } from "./tuning.ts";

const EPS = 0.005;
const STEP = 9;
const skip = new Uint8Array(1024);

/** Chunk each slot stood on after its last move this step, or -1. Read by the crumbling ink. */
export const stoodOn = new Int16Array(16).fill(-1);

// What the current move has run into.
let grounded = false;
let bounced = false;
let deadly = false;
/** Which way the deadly ink faces. */
let dnx = 0;
let dny = -1;
let gx = 0;
let gy = -1;
let gStroke = -1;
let gSeg = -1;
let gMat = 0;
let wedgeL = false;
let wedgeR = false;
let impact = 0;
let hasOneWay = false;

export function moveFighter(
  w: World,
  g: Geo,
  p: PlayerState,
  out: Out,
  dt: number,
  pushX: number,
): void {
  const sdt = dt * DT;
  const x0 = p.x;
  const y0 = p.y;
  const helpless = p.tumble > 0;
  const wasGrounded = p.onGround === 1;
  grounded = wasGrounded && !helpless;
  bounced = deadly = wedgeL = wedgeR = hasOneWay = false;
  gx = 0;
  gy = -1;
  gStroke = grounded ? p.groundStroke : -1;
  gSeg = -1;
  gMat = 0;
  impact = 0;
  stoodOn[p.slot] = -1;

  let cx = 0;
  let cy = 0;
  if (wasGrounded && p.groundStroke >= 0) {
    drag(g, p.groundStroke, p.x, p.y + FEET);
    cx = DRAG.x;
    cy = DRAG.y;
  }

  const dist = Math.hypot(p.vx, p.vy) * sdt + Math.abs(pushX);
  const mx =
    Math.abs(p.vx * sdt) + Math.abs(cx) + Math.abs(pushX) + BODY_R + 30;
  const my = Math.abs(p.vy * sdt) + Math.abs(cy) + FEET + 30;
  const n = gather(w, g, p.x - mx, p.y - my, p.x + mx, p.y + my);
  if (n === 0) {
    p.x += p.vx * sdt + pushX;
    p.y += p.vy * sdt;
    leaveGround(p, wasGrounded, 0, 0, sdt);
    p.wall = 0;
    return;
  }

  for (let i = 0; i < n; i++) {
    skip[i] = 0;
    if (cMat[i] === Mat.OneWay) hasOneWay = true;
    // Ground painted over a body lets it out before it turns solid.
    else if (cSeg[i]! < 0 && sepBody(i, p.x, p.y) < -4) skip[i] = 1;
  }

  let rest = 0;
  if (cx !== 0 || cy !== 0) {
    gateOneWay(g, p);
    p.x += cx;
    p.y += cy;
    rest = solve(w, g, p, out, sdt, helpless);
  }
  const steps = dist > STEP ? Math.ceil(dist / STEP) : 1;
  const h = sdt / steps;
  for (let i = 0; i < steps && !deadly; i++) {
    gateOneWay(g, p);
    p.x += p.vx * h + pushX / steps;
    p.y += p.vy * h;
    rest = solve(w, g, p, out, sdt, helpless);
  }

  if (rest > 0.3 && !deadly && letGoOfPaint(p))
    rest = solve(w, g, p, out, sdt, helpless);
  if (rest > 0.3 && !deadly) {
    if (squeezedByMoving(g, p)) {
      if (rest > MOVE.crush && vulnerable(w, p)) {
        kill(w, out, p.slot, HitKind.Crush, credit(p));
        return;
      }
      // Give way to the ink that cannot move.
      for (let i = 0; i < candN; i++)
        if (cStroke[i]! >= 0 && g.moves[cStroke[i]!]) skip[i] = 1;
      solve(w, g, p, out, sdt, helpless);
    } else {
      const now = deepest(p);
      const x = p.x;
      const y = p.y;
      p.x = x0;
      p.y = y0;
      if (deepest(p) < now) {
        p.x = x;
        p.y = y;
        escape(p);
      }
      p.vx = p.vy = 0;
    }
  }

  if (grounded && !bounced && !helpless) {
    gateOneWay(g, p);
    // Coming down onto the floor can graze a steep stroke next to it: back off from that again.
    if (settle(p, 3 + Math.min(15, Math.abs(p.x - x0 - cx) * 1.3)))
      solve(w, g, p, out, sdt, helpless);
    if (grounded && gMat === Mat.Bounce) {
      // Strolled onto a springy bit: drop onto it.
      grounded = false;
      p.vy = Math.max(p.vy, 60);
    }
  }

  if (!grounded && !bounced && wedgeL && wedgeR && p.vy > -60) {
    // Resting in the crook between two steep strokes is standing.
    grounded = true;
    gx = 0;
    gy = -1;
    gMat = 0;
    p.vx = p.vy = 0;
  }

  if (deadly) {
    // Vermilion ink burns once and throws you clear. The next touch is the last.
    p.wall = 0;
    hurt(
      w,
      out,
      p.slot,
      SEAR.dmg,
      HitKind.Deadly,
      p.slot,
      dnx,
      dny,
      SEAR.kb,
      SEAR.lift,
      p.x - dnx * BODY_R,
      p.y - dny * (dny < 0 ? FEET : BODY_R),
      true,
    );
    if (p.alive) p.inv = Math.max(p.inv, SEAR.inv);
    return;
  }

  if (grounded) {
    p.onGround = 1;
    p.groundStroke = gStroke;
    p.wall = 0;
    p.coyote = MOVE.coyote;
    stoodOn[p.slot] = gSeg;
    if (!wasGrounded) {
      p.groundT = 0;
      emit(w, out, Ev.Land, {
        a: p.slot,
        b: p.slot,
        v: impact,
        x: p.x,
        y: p.y,
      });
    }
  } else {
    leaveGround(p, wasGrounded && !bounced, cx, cy, sdt);
    findWall(p);
  }
}

/** Walking off an edge keeps the speed of whatever was underfoot. */
function leaveGround(
  p: PlayerState,
  was: boolean,
  cx: number,
  cy: number,
  sdt: number,
): void {
  p.onGround = 0;
  p.groundStroke = -1;
  if (!was) return;
  p.airT = 0;
  if (p.tumble > 0) return;
  p.coyote = MOVE.coyote;
  p.vx += cx / sdt;
  p.vy += cy / sdt;
}

/** One-way ink is solid only for feet that are already above it. */
function gateOneWay(g: Geo, p: PlayerState): void {
  if (!hasOneWay) return;
  let through = false;
  for (let i = 0; i < candN; i++) {
    if (cMat[i] !== Mat.OneWay) continue;
    let slack: number = MOVE.oneWaySlack;
    const s = cStroke[i]!;
    if (g.moves[s]) {
      drag(g, s, p.x, p.y + FEET);
      slack += Math.abs(DRAG.x) + Math.abs(DRAG.y);
    }
    const deep = sepFeet(i, p.x, p.y) < -slack;
    if (deep) through = true;
    skip[i] = deep ? 2 : N.y > -0.5 ? 1 : 0;
  }
  if (!through) return;
  // On the way through a stroke, the segments next door let go as well: met at their rounded ends they
  // would otherwise lift the body straight back up.
  for (let i = 0; i < candN; i++) {
    if (skip[i] !== 2) continue;
    for (let j = 0; j < candN; j++) {
      if (
        skip[j] === 0 &&
        cMat[j] === Mat.OneWay &&
        cStroke[j] === cStroke[i] &&
        Math.abs(cSeg[j]! - cSeg[i]!) <= 2
      )
        skip[j] = 1;
    }
  }
}

function deepest(p: PlayerState): number {
  let best = 0;
  for (let i = 0; i < candN; i++) {
    if (skip[i] || cMat[i] === Mat.OneWay) continue;
    const s = sepBody(i, p.x, p.y);
    if (-s > best) best = -s;
  }
  return best;
}

/** Painted ink never holds anybody: caught between two dabs, the body simply passes. True if there was any. */
function letGoOfPaint(p: PlayerState): boolean {
  let any = false;
  for (let i = 0; i < candN; i++) {
    if (cSeg[i]! >= 0 || skip[i] || sepBody(i, p.x, p.y) > 1) continue;
    skip[i] = 1;
    any = true;
  }
  return any;
}

function squeezedByMoving(g: Geo, p: PlayerState): boolean {
  if (!g.hasMoving) return false;
  for (let i = 0; i < candN; i++) {
    const s = cStroke[i]!;
    if (s < 0 || !g.moves[s] || skip[i]) continue;
    if (sepBody(i, p.x, p.y) < 1) return true;
  }
  return false;
}

/** Last resort for a body that finds itself inside ink: the nearest air. */
function escape(p: PlayerState): void {
  const x = p.x;
  const y = p.y;
  let best = deepest(p);
  if (best < 1) return;
  let bx = x;
  let by = y;
  for (let r = 6; r <= 30 && best > 0.3; r += 6) {
    for (let a = 0; a < 8; a++) {
      p.x = x + Math.cos((a * Math.PI) / 4) * r;
      p.y = y + Math.sin((a * Math.PI) / 4) * r;
      const d = deepest(p);
      if (d < best - 0.01) {
        best = d;
        bx = p.x;
        by = p.y;
      }
    }
  }
  p.x = bx;
  p.y = by;
}

/** Is there room for the body at (x, y), give or take a graze? */
function free(x: number, y: number): boolean {
  for (let i = 0; i < candN; i++) {
    if (skip[i] || cMat[i] === Mat.OneWay) continue;
    if (sepBody(i, x, y) < -0.5) return false;
  }
  return true;
}

/** Lift the body over a low bump ahead. False if it is not a bump but a wall or a steep slope. */
function stepOver(p: PlayerState, dir: number, up: number): boolean {
  if (!free(p.x + dir * up * 0.83, p.y - up)) return false;
  for (let l = 2; l <= up; l += 2) {
    if (free(p.x, p.y - l)) {
      p.y -= l;
      return true;
    }
  }
  return false;
}

/** Turn the velocity to run along the ground without losing speed. */
function along(p: PlayerState): void {
  const s = Math.hypot(p.vx, p.vy) * (p.vx < 0 ? -1 : 1);
  p.vx = -gy * s;
  p.vy = gx * s;
}

/** Push the body out of the ink, deepest overlap first. Returns how deep it still is. */
function solve(
  w: World,
  g: Geo,
  p: PlayerState,
  out: Out,
  sdt: number,
  helpless: boolean,
): number {
  let lx = 0;
  let ly = 0;
  let last = false;
  for (let it = 0; it < 12; it++) {
    let best = -EPS;
    let bi = -1;
    let bx = 0;
    let by = 0;
    for (let i = 0; i < candN; i++) {
      if (skip[i]) continue;
      const s =
        cMat[i] === Mat.OneWay ? sepFeet(i, p.x, p.y) : sepBody(i, p.x, p.y);
      if (s < best) {
        best = s;
        bi = i;
        bx = N.x;
        by = N.y;
      }
    }
    if (bi < 0) return 0;
    const pen = -best;
    const mat = cMat[bi]!;
    const stroke = cStroke[bi]!;
    if (mat === Mat.Deadly && vulnerable(w, p)) {
      deadly = true;
      dnx = bx;
      dny = by;
      return 0;
    }

    // How fast the ink itself is moving at the point of contact.
    let sx = 0;
    let sy = 0;
    if (stroke >= 0 && g.moves[stroke]) {
      drag(g, stroke, p.x - bx * BODY_R, p.y - by * (by < 0 ? FEET : BODY_R));
      sx = DRAG.x / sdt;
      sy = DRAG.y / sdt;
    }
    const vn = (p.vx - sx) * bx + (p.vy - sy) * by;
    const walk = by < MOVE.walkN;

    if (mat === Mat.Bounce && (grounded ? walk : vn < (walk ? 60 : -260))) {
      const v = Math.max(
        walk ? MOVE.bounceMin : MOVE.bounceMin * 0.7,
        -vn * MOVE.bounceKeep,
      );
      p.vx += bx * (v - vn);
      p.vy += by * (v - vn);
      p.x += bx * pen;
      p.y += by * pen;
      grounded = false;
      bounced = true;
      emit(w, out, Ev.Bounce, {
        a: p.slot,
        b: p.slot,
        k: 0,
        v,
        x: p.x,
        y: p.y + (walk ? FEET : 0),
        dx: bx,
        dy: by,
      });
      continue;
    }

    if (!helpless) {
      if (walk && (grounded || vn < 40)) {
        if (!grounded) {
          grounded = true;
          impact = Math.max(impact, -vn);
          p.vx -= sx;
          p.vy = 0;
        }
        gx = bx;
        gy = by;
        gStroke = stroke;
        gSeg = cSeg[bi]!;
        gMat = mat;
        p.y -= pen / -by;
        along(p);
        continue;
      }
      if (!walk) {
        const into = p.vx * bx + p.vy * by < 0;
        const ahead = Math.abs(bx) > 0.25 && by < 0.3;
        if (grounded) {
          if (into && ahead && stepOver(p, bx < 0 ? 1 : -1, MOVE.stepUp))
            continue;
          // Back off along the ground, so that leaving one stroke never means entering the other.
          const along = -gy * bx + gx * by;
          if (Math.abs(along) > 0.1) {
            const m =
              Math.min(16, pen / Math.abs(along)) * (along < 0 ? -1 : 1);
            p.x -= gy * m;
            p.y += gx * m;
            if (into) p.vx = p.vy = 0;
            continue;
          }
        } else if (
          into &&
          ahead &&
          p.vy > -260 &&
          Math.abs(p.vx) > 60 &&
          stepOver(p, bx < 0 ? 1 : -1, MOVE.stepUpAir)
        )
          continue;
      }
    }

    // In the air, or limp: straight out, and when that only trades one stroke for another, along the first.
    const d = last ? lx * bx + ly * by : 1;
    const side = -ly * bx + lx * by;
    if (d < -0.05 && Math.abs(side) > 0.12) {
      const m = Math.min(24, pen / Math.abs(side)) * (side < 0 ? -1 : 1);
      p.x += -ly * m;
      p.y += lx * m;
    } else {
      p.x += bx * pen;
      p.y += by * pen;
      lx = bx;
      ly = by;
      last = true;
    }
    if (by < -0.05 && !walk) {
      if (bx > 0) wedgeL = true;
      else wedgeR = true;
    }
    if (vn < 0) {
      if (helpless && vn < -170) {
        const e = 1 + MOVE.tumbleBounce;
        p.vx -= bx * vn * e;
        p.vy -= by * vn * e;
        // Scrape along the surface.
        const tv = p.vx * -by + p.vy * bx;
        p.vx -= -by * tv * 0.14;
        p.vy -= bx * tv * 0.14;
        emit(w, out, Ev.Land, { a: p.slot, b: p.slot, v: -vn, x: p.x, y: p.y });
      } else {
        p.vx -= bx * vn;
        p.vy -= by * vn;
        if (helpless && walk) {
          grounded = true;
          gStroke = stroke;
          gSeg = cSeg[bi]!;
        }
      }
    }
  }
  return deepest(p);
}

/**
 * Keep walking feet on the ground: over crests, down slopes, across seams.
 * Lowering a convex body onto convex ink with Newton steps never overshoots, so this lands exactly.
 * Returns true if something steep got in the way.
 */
function settle(p: PlayerState, reach: number): boolean {
  let floor = reach;
  let left = reach;
  let right = reach;
  let best = -1;
  let bx = 0;
  let by = -1;
  for (let i = 0; i < candN; i++) {
    if (skip[i]) continue;
    const oneWay = cMat[i] === Mat.OneWay;
    let d = 0;
    for (let it = 0; it < 7; it++) {
      const s = oneWay ? sepFeet(i, p.x, p.y + d) : sepBody(i, p.x, p.y + d);
      if (N.y > -0.05) {
        d = reach;
        break;
      }
      if (s < 0.002) break;
      d += s / -N.y;
      if (d >= reach) break;
    }
    if (d >= reach) continue;
    if (N.y < MOVE.walkN) {
      if (d < floor) {
        floor = d;
        best = i;
        bx = N.x;
        by = N.y;
      }
    } else if (N.x > 0) left = Math.min(left, d);
    else right = Math.min(right, d);
  }
  if (best >= 0 && floor <= Math.min(left, right) + 1) {
    gx = bx;
    gy = by;
    gStroke = cStroke[best]!;
    gSeg = cSeg[best]!;
    gMat = cMat[best]!;
    if (floor > 0.01) p.y += floor;
    along(p);
    return floor > Math.min(left, right);
  }
  if (left < 2 && right < 2) {
    // Wedged between two steep strokes: that holds, too.
    gx = 0;
    gy = -1;
    gMat = 0;
    return false;
  }
  grounded = false;
  return false;
}

/** Which side has a wall against it. Any surface too steep to stand on will do. */
function findWall(p: PlayerState): void {
  p.wall = 0;
  let best = 2;
  for (let i = 0; i < candN; i++) {
    if (skip[i] || cMat[i] === Mat.OneWay || cMat[i] === Mat.Deadly) continue;
    const s = sepBody(i, p.x, p.y);
    if (s < best && N.y > MOVE.walkN && N.y < 0.5) {
      best = s;
      p.wall = N.x > 0 ? -1 : 1;
    }
  }
}

/** A wall close enough to kick off, for a jump pressed a moment early or late. -1, 0 or 1. */
export function reachWall(w: World, g: Geo, p: PlayerState): number {
  if (p.wall) return p.wall;
  const m = BODY_R + MOVE.wallReach;
  gather(w, g, p.x - m, p.y - FEET, p.x + m, p.y + FEET);
  let best: number = MOVE.wallReach;
  let side = 0;
  for (let i = 0; i < candN; i++) {
    if (cMat[i] === Mat.OneWay || cMat[i] === Mat.Deadly) continue;
    if (cSeg[i]! < 0 && sepBody(i, p.x, p.y) < -4) continue;
    const s = sepBody(i, p.x, p.y);
    if (s < best && N.y > MOVE.walkN && N.y < 0.5) {
      best = s;
      side = N.x > 0 ? -1 : 1;
    }
  }
  return side;
}
