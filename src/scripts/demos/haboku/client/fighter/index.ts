/** FIGHTER: everything that moves by itself. Purely cosmetic, never touches the world. */
import { MAX_PLAYERS } from "../../shared/constants.ts";
import { PIGMENTS } from "../../shared/identity.ts";
import { LEVELS } from "../../shared/levels/index.ts";
import { Hz, type LevelDef } from "../../shared/levels/types.ts";
import {
  Act,
  Ev,
  HitKind,
  P,
  Phase,
  W,
  type SimEvent,
  type World,
} from "../../shared/types.ts";
import { WEAPONS } from "../../shared/weapons.ts";
import type { InkRenderer } from "../gfx/api.ts";
import type { Actors } from "./api.ts";
import { arrow, chain, drawWeapon, newHeld } from "./arms.ts";
import {
  drawBack,
  drawFrontArm,
  drawFrontLeg,
  drawHead,
  type Feet,
} from "./body.ts";
import {
  drawCorpse,
  leak,
  newCorpse,
  updateCorpse,
  type Corpse,
} from "./corpse.ts";
import { J } from "./doll.ts";
import { createGround } from "./ground.ts";
import { lookOf, newLook } from "./look.ts";
import { clamp, lerp, sat, smooth, type Pt } from "./math.ts";
import { SHAPES } from "./pose.ts";
import { flinch, newRig, updateRig, type Rig } from "./rig.ts";
import {
  blowScarf,
  drawKnot,
  drawTail,
  newScarf,
  updateScarf,
  type Air,
  type Scarf,
} from "./scarf.ts";
import { createShots } from "./shots.ts";
import { createSmears } from "./smear.ts";
import { drawSlip, newSlip, updateSlip, type Slip } from "./talisman.ts";
import { burning, dizzy, enso, gathering, guardArc, sweat } from "./tells.ts";

const MAX_CORPSES = 10;
/** Things lodged in a body: which joint, at what angle, how long. */
interface Barb {
  joint: number;
  a: number;
  len: number;
}

/** `levels` is only for dev pages that bring their own floor. */
export function createActors(levels: readonly LevelDef[] = LEVELS): Actors {
  const ground = createGround(levels);
  const rigs: Rig[] = Array.from({ length: MAX_PLAYERS }, (_, i) => newRig(i));
  const scarves: Scarf[] = Array.from({ length: MAX_PLAYERS }, (_, i) =>
    newScarf(i * 3),
  );
  const barbs: Barb[][] = Array.from({ length: MAX_PLAYERS }, () => []);
  const slips = new Map<number, Slip>();
  const shots = createShots();
  const smears = createSmears();
  const held = newHeld();
  const look = newLook();
  const air: Air = { x: 0, y: 0, life: 1 };
  const feet: Feet = { a: 1, b: 1 };
  const hand: Pt = { x: 0, y: 0 };
  const corpses: Corpse[] = [];
  const hung = (slot: number) => rigs[slot]!.live && rigs[slot]!.frozen;
  let lastDt = 1 / 60;
  let inkDt = 0;

  /** Where flames, chains and shots leave the fighter. */
  function muzzle(slot: number): Pt | null {
    const g = rigs[slot]!;
    if (!g.live) return null;
    const t = g.weapon === W.Hi ? 30 : g.weapon === W.Kusari ? 4 : 0;
    hand.x = g.j[J.HandA * 2]! + Math.cos(g.w.x) * t;
    hand.y = g.j[J.HandA * 2 + 1]! + Math.sin(g.w.x) * t;
    return hand;
  }

  function wield(r: InkRenderer, g: Rig, w: World): void {
    const p = w.players[g.slot]!;
    if (!p.weapon) return;
    // What was just thrown is in the air, not in the hand; the next one comes out with the recovery.
    if (
      p.act === Act.Shoot &&
      (p.weapon === W.Bakudan || p.weapon === W.Shuriken)
    )
      return;
    const { j } = g;
    const info = WEAPONS[p.weapon]!;
    const x = j[J.HandA * 2]!;
    const y = j[J.HandA * 2 + 1]!;
    held.x = x;
    held.y = y;
    held.ang = g.w.x;
    held.side =
      Math.cos(g.w.x) * g.facing < -0.35 && p.act === Act.None
        ? -g.facing
        : g.facing;
    held.ink = sat(p.ammo / (info.ammo || 1));
    held.accent = look.scarf;
    held.seed = g.slot;
    held.t = g.t;
    held.charge = p.act === Act.Charge || p.act === Act.Paint ? p.charge : 0;
    held.open = g.open.x;
    held.spin = clamp(g.w.v, -30, 30) * g.facing;
    held.count = Math.ceil(p.ammo);
    held.busy = p.act !== Act.None;
    held.layer = "mid";
    held.nx = held.ny = NaN;
    held.arrow = false;
    held.reach = 0;
    if (p.weapon === W.Yumi) {
      const drawing = p.act === Act.Charge;
      if (drawing) {
        held.nx = j[J.HandB * 2]!;
        held.ny = j[J.HandB * 2 + 1]!;
      }
      held.arrow = drawing || (p.act === Act.None && p.cool <= 2);
      held.busy = p.act === Act.Shoot;
    }
    if (p.weapon === W.Fude && p.act === Act.Paint) {
      // The sim paints at a point; the brush grows until its hair is there.
      const reach = 96 + (330 - 96) * p.charge;
      const tx = p.x + Math.cos(p.aim) * reach;
      const ty = p.y - 12 + Math.sin(p.aim) * reach;
      held.reach = Math.hypot(tx - x, ty - y);
      held.ang = Math.atan2(ty - y, tx - x);
    }
    if (p.weapon === W.Kusari) {
      if (shots.hooked(g.slot)) {
        chain(
          r,
          j[J.HandB * 2]!,
          j[J.HandB * 2 + 1]!,
          x,
          y,
          5,
          0,
          g.t,
          1,
          2990 + g.slot,
        );
        return;
      }
      // Idle hands twirl it.
      const a = g.t * (p.act === Act.None ? 13 : 30) * g.facing;
      const R = 23;
      const hx = x + Math.cos(a) * R;
      const hy = y + Math.sin(a) * R * 0.92;
      chain(
        r,
        j[J.HandB * 2]!,
        j[J.HandB * 2 + 1]!,
        x,
        y,
        9,
        0,
        g.t,
        lerp(0.3, 1, held.ink),
        2990 + g.slot,
      );
      chain(r, x, y, hx, hy, 0, 0, g.t, lerp(0.3, 1, held.ink), 2980 + g.slot);
      held.x = hx - Math.cos(a) * 6;
      held.y = hy - Math.sin(a) * 6;
      held.ang = a + 0.35 * g.facing;
      held.side = 1;
    }
    drawWeapon(r, p.weapon, held);
  }

  function drawFighter(r: InkRenderer, w: World, g: Rig): void {
    const p = w.players[g.slot]!;
    const { j } = g;
    lookOf(look, g.slot, p.hp);
    const face = g.face.x;
    const planted = g.limp > 0.5 ? 0 : 1;
    feet.a = g.legs.a.flat * planted;
    feet.b = g.legs.b.flat * planted;
    const s = scarves[g.slot]!;
    const boil = 0.28 + 0.3 * look.hurt;
    const hx = j[0]!;
    const hy = j[1]!;
    const nx = j[J.Neck * 2]!;
    const ny = j[J.Neck * 2 + 1]!;

    if (p.inv > 0) enso(r, p.x, p.y, g.t, p.inv, look.scarf, g.slot);
    drawBack(r, j, look, face, feet, 0, "mid", boil);
    // A two-handed grip puts the weapon behind the front arm but over the trunk.
    drawTail(r, s, 1, look.scarf, look.body, g.t, 1, 1 - look.hurt);
    drawTail(r, s, 0, look.scarf, look.body, g.t, 1, 1 - look.hurt);
    drawFrontLeg(r, j, look, face, feet, 0, "mid", boil);
    smears.draw(r, g.slot);
    const blink = (g.t * 0.37 + g.slot * 0.31) % 1 > 0.965 ? 0.1 : 1;
    const daze = p.stun > 0 || p.tumble > 0;
    drawHead(
      r,
      j,
      look,
      daze ? g.t * 9 : p.aim,
      daze ? 0.75 : blink,
      "mid",
      boil,
    );
    const d = Math.hypot(hx - nx, hy - ny) || 1;
    const ux = (hx - nx) / d;
    const uy = (hy - ny) / d;
    drawKnot(r, nx + ux * 2, ny + uy * 2, ux, uy, face, look.scarf, g.slot, 1);
    for (const b of barbs[g.slot]!) {
      const bx = j[b.joint * 2]!;
      const by = j[b.joint * 2 + 1]!;
      const a = b.a + (g.limp > 0.5 ? 0 : g.lean.x);
      arrow(
        r,
        bx + Math.cos(a) * 7,
        by + Math.sin(a) * 7,
        a,
        b.len,
        0.9,
        5600 + g.slot * 8 + b.joint,
      );
    }
    wield(r, g, w);
    drawFrontArm(r, j, look, 0, "mid", boil);

    if (p.blockT > 0) guardArc(r, p, p.x, p.y - 12, look.scarf, g.slot, g.t);
    else if (p.guard < 0.3 && p.stun <= 0 && p.tumble <= 0)
      sweat(r, hx, hy, g.t, 1 - smooth(0.1, 0.3, p.guard), g.facing, g.slot);
    if (p.act === Act.Charge) {
      const bow = p.weapon === W.Yumi;
      const t = bow ? 34 : 14;
      gathering(
        r,
        j[J.HandA * 2]! + Math.cos(g.w.x) * t,
        j[J.HandA * 2 + 1]! + Math.sin(g.w.x) * t - (bow ? 0 : 10),
        g.t,
        p.charge,
        look.scarf,
        g.slot,
      );
    }
    if (p.stun > 12 && p.tumble <= 0)
      dizzy(r, hx, hy, g.t, smooth(12, 22, p.stun), look.scarf, g.slot);
    if (p.burn > 0) burning(r, j, g.t, smooth(0, 40, p.burn), g.slot, p.vx);
  }

  function die(e: SimEvent): void {
    const g = rigs[e.b];
    if (!g || g.x === 0) return;
    const s = scarves[e.b]!;
    // A blow that kills without moving still has to look like one.
    let vx = clamp(e.dx, -2400, 2400);
    let vy = clamp(e.dy, -2000, 2000);
    if (
      e.k === HitKind.Slash ||
      e.k === HitKind.Shot ||
      e.k === HitKind.Blast
    ) {
      vx *= 1.15;
      vy = vy * 1.1 - 120;
    }
    const c = newCorpse(
      e.b,
      g.j,
      g.was,
      lastDt,
      g.face.x,
      e.k,
      vx,
      vy,
      s,
      e.tick * 7 + e.b,
    );
    if (corpses.length >= MAX_CORPSES) corpses.shift();
    corpses.push(c);
    g.live = false;
    barbs[e.b]!.length = 0;
  }

  function lodge(e: SimEvent, w: World): void {
    if (e.k !== HitKind.Pierce || e.b < 0) return;
    const by = e.a >= 0 ? w.players[e.a]?.weapon : -1;
    const len = by === W.Yumi || by === -1 ? 46 : by === W.Dokyu ? 24 : 0;
    const list = barbs[e.b]!;
    if (!len) return;
    if (list.length >= 5) list.shift();
    const joints = [J.Waist, J.Neck, J.KneeA, J.ElbowB, J.Hip];
    list.push({
      joint: joints[(e.tick + list.length) % joints.length]!,
      a: Math.atan2(e.dy * 0.4, e.dx),
      len,
    });
  }

  return {
    update(w, dt) {
      lastDt = Math.max(dt, 1e-3);
      const sdt = dt * clamp(w.ts, 0.02, 2);
      inkDt += sdt;
      ground.sync(w);
      const def = levels[w.level];
      air.x = 0;
      if (def)
        for (const h of def.hazards)
          if (h.type === Hz.Wind)
            air.x = clamp((w.hz[1] ?? 0) * 0.55, -700, 700);
      const gravity = 2700 * ground.gravity;

      for (const g of rigs) {
        const p = w.players[g.slot]!;
        if (!p.active || !p.alive) {
          // Keep the last pose: the Death event that follows wants it.
          if (g.live) g.live = false;
          continue;
        }
        const fresh = !g.live;
        if (fresh) barbs[g.slot]!.length = 0;
        updateRig(g, p, w, ground, dt);
        if (fresh) scarves[g.slot]!.ready = false;
        const n = J.Neck * 2;
        updateScarf(
          scarves[g.slot]!,
          g.j[n]!,
          g.j[n + 1]! + 1,
          g.was[n]!,
          g.was[n + 1]! + 1,
          g.facing,
          air,
          ground,
          g.t,
          g.frozen ? sdt * 0.2 : sdt,
          g.limp > 0.5 ? null : g.j,
        );
        if (p.act !== Act.None) {
          const pig = PIGMENTS[g.slot % PIGMENTS.length]!;
          const limb =
            p.act === Act.Kick
              ? J.FootA
              : p.act === Act.Punch && p.actN === 1
                ? J.HandB
                : J.HandA;
          const tip = p.act === Act.Thrust ? SHAPES[W.Yari]!.tip + 30 : 0;
          const hx = g.j[limb * 2]! + Math.cos(p.aim) * tip;
          const hy = g.j[limb * 2 + 1]! + Math.sin(p.aim) * tip;
          smears.feed(
            g.slot,
            g.serial,
            p.act,
            p.actN,
            p.weapon,
            g.k,
            p.x,
            p.y - 12,
            p.aim,
            g.facing,
            g.w.x,
            hx,
            hy,
            pig.deep,
            pig.hex,
          );
        }
      }
      smears.update(sdt, hung);

      for (let i = corpses.length - 1; i >= 0; i--) {
        const c = corpses[i]!;
        // The waiting room would fill up: there, the dead dry away.
        if (w.phase === Phase.Lobby && c.t > 5) c.fade += sdt / 1.6;
        if (!updateCorpse(c, ground, gravity, sdt) || c.fade >= 1)
          corpses.splice(i, 1);
      }

      for (const s of slips.values()) s.seen = false;
      for (const p of w.pickups) {
        let s = slips.get(p.id);
        if (!s) slips.set(p.id, (s = newSlip(p.id, p)));
        s.seen = true;
        updateSlip(s, p, w, ground, sdt);
      }
      for (const s of slips.values()) if (!s.seen) slips.delete(s.id);
      shots.update(w, ground, sdt, muzzle);
    },

    onEvent(e, w) {
      switch (e.t) {
        case Ev.Hit:
          if (e.b >= 0 && rigs[e.b]!.live) {
            if (e.k !== HitKind.Burn) flinch(rigs[e.b]!, e.dx, e.dy, e.v);
            lodge(e, w);
          }
          if (e.k === HitKind.Shot) shots.struck(e.a, e.x, e.y);
          break;
        case Ev.Block:
        case Ev.Parry:
          if (e.b >= 0)
            flinch(
              rigs[e.b]!,
              e.dx * 500,
              e.dy * 200,
              e.t === Ev.Parry ? 4 : 14,
            );
          break;
        case Ev.Death:
          if (e.k === HitKind.Shot) shots.struck(e.a, e.x, e.y - 12);
          if (e.b >= 0) die(e);
          break;
        case Ev.Stick:
          if (e.k === P.Bullet) shots.struck(e.a, e.x, e.y);
          break;
        case Ev.Respawn:
          if (e.b >= 0) barbs[e.b]!.length = 0;
          break;
        case Ev.Bolt:
          // Storm strikes belong to the stage.
          if (e.v !== 1)
            shots.bolt(
              e.x,
              e.y,
              e.dx,
              e.dy,
              PIGMENTS[Math.max(0, e.a) % PIGMENTS.length]!.hex,
            );
          break;
        case Ev.Gust:
        case Ev.Explode: {
          const gust = e.t === Ev.Gust;
          const R = gust ? 380 : e.v * 2.4;
          for (const g of rigs) {
            if (!g.live || (gust && g.slot === e.a)) continue;
            push(
              scarves[g.slot]!,
              g.j[J.Neck * 2]!,
              g.j[J.Neck * 2 + 1]!,
              e,
              gust,
              R,
            );
          }
          for (const c of corpses) {
            push(c.scarf, c.nx, c.ny, e, gust, R);
            const dx = c.nx - e.x;
            const dy = c.ny - e.y;
            const d = Math.hypot(dx, dy) || 1;
            if (d > R * 0.8 || (gust && dx * e.dx + dy * e.dy < 0)) continue;
            // The dead can be blown about too.
            const k = ((1 - d / R) * (gust ? 900 : 1500)) / 240;
            for (let i = 0; i < c.doll.q.length; i += 2) {
              c.doll.q[i] = c.doll.q[i]! - (gust ? e.dx : dx / d) * k;
              c.doll.q[i + 1] =
                c.doll.q[i + 1]! - (gust ? e.dy : dy / d) * k + k * 0.4;
            }
            c.asleep = false;
            c.doll.still = 0;
          }
          break;
        }
      }
    },

    draw(r, w) {
      // Stains are permanent, so they are only made once per simulated moment.
      if (inkDt > 0) for (const c of corpses) leak(r, c, inkDt);
      inkDt = 0;
      for (const c of corpses) drawCorpse(r, c);
      for (const p of w.pickups) {
        const s = slips.get(p.id);
        if (s) drawSlip(r, s, p);
      }
      for (const g of rigs)
        if (g.live && w.players[g.slot]!.alive) drawFighter(r, w, g);
      shots.draw(r, w);
    },

    reset() {
      corpses.length = 0;
      slips.clear();
      shots.clear();
      smears.clear();
      for (const g of rigs) g.live = false;
      for (const b of barbs) b.length = 0;
    },

    anchor(slot, part) {
      const g = rigs[slot]!;
      const i = part === "head" ? J.Head : part === "chest" ? J.Neck : J.HandA;
      const t = part === "tip" ? (SHAPES[g.weapon]?.tip ?? 0) : 0;
      return {
        x: g.j[i * 2]! + Math.cos(g.w.x) * t,
        y: g.j[i * 2 + 1]! + Math.sin(g.w.x) * t,
      };
    },
  };

  function push(
    s: Scarf,
    x: number,
    y: number,
    e: SimEvent,
    gust: boolean,
    R: number,
  ): void {
    const dx = x - e.x;
    const dy = y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > R || (gust && dx * e.dx + dy * e.dy < 0)) return;
    const k = (1 - d / R) * (gust ? 1500 : 1900);
    blowScarf(s, (gust ? e.dx : dx / d) * k, (gust ? e.dy : dy / d) * k);
  }
}
