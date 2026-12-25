// The flail.

import { FLAIL, PARRY } from "./config";
import { aim, foe, onBox, type Brain, type Mind } from "./mind";
import { swingAhead } from "./sense";
import { H, W } from "./types";
import { TAU, clamp, len, route } from "./util";

const head = { x: 0, y: 0 },
  way = { x: 0, y: 0 };

export class Melee implements Brain {
  private cx = -1;
  private cy = 0; // the point the hand circles
  private th = 0;
  private turn = 1;
  private reach = 70; // how far out our own weapon is flying
  private target = -1;
  private flip = 40;
  private press = 0;
  private pressIn = -1;
  private calm = 0; // ticks since the last threat
  private back = 0; // ticks of being wary after getting hurt
  private hp = 100;
  private attacking = false;
  private mood = 60; // ticks until we change our mind about going in
  private sway: number;
  private steady = 0; // how long they have been swinging without a pause
  private stuck = 0;
  private lx = 0;
  private ly = 0;
  private dodge = 0;

  constructor(m: Mind) {
    this.th = m.d.range(0, TAU);
    this.turn = m.d.chance(0.5) ? 1 : -1;
    this.sway = m.d.range(0, TAU);
  }

  think(m: Mind) {
    const { me, c, d, s } = m;
    if (this.cx < 0) {
      this.cx = me.x;
      this.cy = me.y;
    }
    if (me.hp < this.hp) this.back = d.int(20, 50);
    this.hp = me.hp;
    if (this.back > 0) this.back--;

    const o = me.chain.length - 4;
    if (o >= 0)
      this.reach +=
        (clamp(len(me.chain[o] - this.cx, me.chain[o + 1] - this.cy), 30, 120) -
          this.reach) *
        0.04;

    const radius = c.radius;
    let spin = c.spin,
      wantX = this.cx,
      wantY = this.cy;
    const pace = 190 + 260 * c.nerve;
    this.target = foe(m, this.target);

    if (this.target >= 0) {
      const v = m.mem.see(this.target, c.delay),
        lead = (c.delay / 60) * 0.6;
      const ex = v.x + v.vx * lead,
        ey = v.y + v.vy * lead;
      const dx = this.cx - ex,
        dy = this.cy - ey,
        dist = len(dx, dy) || 1;
      let ux = dx / dist,
        uy = dy / dist;

      // How far out to stand so the swing passes through them, feeling in and out around it.
      let strike = this.reach + Math.sin(m.t * 0.045 + this.sway) * 14;
      // Theirs: where is it now, and is it coming our way?
      let fast = 0,
        gap = 1e9;
      if (v.armed) {
        fast = swingAhead(v, c.delay / 60, head);
        const hx = head.x - v.x,
          hy = head.y - v.y,
          mx = me.x - v.x,
          my = me.y - v.y;
        const facing =
          (hx * mx + hy * my) / ((len(hx, hy) || 1) * (len(mx, my) || 1));
        gap = len(mx, my);
        // Somebody who never stops swinging gets read, and stood up to.
        this.steady =
          fast > 900
            ? Math.min(240, this.steady + 1)
            : Math.max(0, this.steady - 3);
        if (this.steady > 100 && gap < 150) {
          this.attacking = true;
          this.mood = 20;
        }
        if (fast > 500 && facing > 0.2 && gap < len(hx, hy) + 34)
          strike += (1 - c.nerve) * 55;
      }
      if (v.stun > 0) strike -= 14;
      else if (this.back > 0) strike += 45;
      // People do not stand in the fire: prowl just out of reach, go in, come out again.
      if (--this.mood <= 0 || me.hp < this.hp) {
        this.attacking = !this.attacking;
        this.mood = this.attacking
          ? d.int(22, 42)
          : d.int(200, 300 + Math.round(120 * (1 - c.nerve)));
      }
      if (v.stun > 0.12 && !this.attacking && d.chance(0.1)) {
        this.attacking = true;
        this.mood = 45;
      }
      // Waiting gets old, and the storm settles the matter.
      if (!this.attacking && v.stun <= 0)
        strike += Math.max(0, 130 - Math.max(0, s.time - 2) * 25);
      // Circle them while at it.
      const side = this.turn * (0.25 + 0.2 * Math.sin(m.t * 0.02 + this.sway));
      const rx = ux - uy * side,
        ry = uy + ux * side,
        rl = len(rx, ry);
      ux = rx / rl;
      uy = ry / rl;
      // Nobody walks up to somebody before the bell.
      if (s.phase === "intro") {
        strike = Math.min(230, W * 0.36);
        this.attacking = false;
      }
      wantX = ex + ux * strike;
      wantY = ey + uy * strike;

      // Read the swing and put the parry up as it arrives.
      let threat = false;
      if (v.armed && me.rest <= 0 && s.phase === "fight") {
        if (fast > FLAIL.min) {
          swingAhead(v, c.delay / 60 + 0.07, head);
          threat = len(head.x - me.x, head.y - me.y) < PARRY.r + FLAIL.r;
        }
      }
      if (threat) {
        if (this.calm > 8 && d.chance(c.parry + (this.steady > 100 ? 0.4 : 0)))
          this.pressIn = d.int(0, 3);
        this.calm = 0;
      } else this.calm++;
    }

    if (this.pressIn >= 0 && this.pressIn-- === 0 && !onBox(m)) this.press = 4;

    // Now and then it changes its mind about which way round.
    if (--this.flip <= 0) {
      const near =
        this.target >= 0 &&
        len(
          me.x - m.s.players[this.target].x,
          me.y - m.s.players[this.target].y,
        ) < 150;
      this.flip = d.int(120, 320);
      if (near || d.chance(0.4)) this.turn = -this.turn;
    }

    // Walls first, then walk the circle towards where it should be.
    wantX = clamp(wantX, 24, W - 24);
    wantY = clamp(wantY, 24, H - 24);
    route(s, this.cx, this.cy, wantX, wantY, 20, way);
    if (this.dodge > 0) {
      this.dodge--;
      way.x = W / 2 + Math.cos(this.sway) * W * 0.31;
      way.y = H / 2 + Math.sin(this.sway) * H * 0.33;
    }
    const gx = way.x - this.cx,
      gy = way.y - this.cy,
      g = len(gx, gy);
    const go = Math.min(g, (pace * (this.attacking ? 0.85 : 0.7)) / 60);
    const stepX = g > 0 ? (gx / g) * go : 0,
      stepY = g > 0 ? (gy / g) * go : 0;
    this.cx += stepX;
    this.cy += stepY;
    // The circle cannot run off without the body.
    const ox = this.cx - me.x,
      oy = this.cy - me.y,
      off = len(ox, oy);
    if (off > 75) {
      this.cx = me.x + (ox / off) * 75;
      this.cy = me.y + (oy / off) * 75;
    }

    // Stuck against something: try somewhere else for a moment.
    if (m.t % 45 === 0) {
      if (
        len(me.x - this.lx, me.y - this.ly) < 6 &&
        len(wantX - me.x, wantY - me.y) > 90
      ) {
        if (++this.stuck > 1) {
          this.dodge = 40;
          this.sway = d.range(0, TAU);
          this.stuck = 0;
        }
      } else this.stuck = 0;
      this.lx = me.x;
      this.ly = me.y;
    }

    if (me.stun > 0) spin *= 0.5;
    const w = this.turn * spin * TAU;
    this.th += w / 60;
    aim(
      m,
      this.cx + Math.cos(this.th) * radius,
      this.cy + Math.sin(this.th) * radius,
      -Math.sin(this.th) * radius * w + stepX * 60,
      Math.cos(this.th) * radius * w + stepY * 60,
    );
    if (this.press > 0) {
      this.press--;
      m.b = 1;
    }
  }
}
