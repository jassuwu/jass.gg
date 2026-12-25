// Draws one moment of the game.

import { CONFIG, FLAIL, INTRO, PARRY, STORM, fit, spell } from "../sim/config";
import {
  H,
  SLOTS,
  W,
  type Box,
  type Ev,
  type Player,
  type State,
} from "../sim/types";
import { CURSORS, SKINS } from "./bitmaps";
import { createFx } from "./fx";
import { mix, paint, PLAYER, times, wallpaper, type Theme } from "./palette";
import type { Camera, RGB, Stage } from "./stage";

/** Who sits where, by slot. */
export type Roster = ({ name: string; skin: number } | null)[];

/** Whether a hit may flash, asked once for each. A no leaves everything else about
    it. A blow, somebody going down or the bell, doesn't wait behind the small ones. */
export type Leave = (blow: boolean) => boolean;

export interface View {
  s: State;
  prev: State;
  blend: number;
  me: number;
  /** Where our own hand really is this instant, already offset to the body's centre. */
  hand: { x: number; y: number };
  roster: Roster;
  now: number; // seconds
  dt: number;
}

const WHITE: RGB = [1, 1, 1];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
/** How far the room dims for 300 pieces in the air. Each is a light or a shadow
    going somewhere, and all of them at once is the window flashing. */
const DIM = 0.8;
/** A piece of a window is half as bright as the window. White ones going by were
    a fourth flash in the second that somebody quick broke one. */
const SHARD = 0.5;

/** From the mouse's hot spot to the middle of the body, for each cursor. */
export function bodyOffset(skin: number): [number, number] {
  const b = CURSORS[SKINS[skin % SKINS.length]];
  return [b.rows[0].length / 2 - b.hot[0], b.rows.length / 2 - b.hot[1]];
}

/** How deadly a player's weapon is right now, 0..1. */
export function heatOf(p: Player): number {
  const c = p.chain,
    o = c.length - 4;
  if (o < 0) return 0;
  const v = Math.hypot(c[o + 2], c[o + 3]);
  return clamp((v - FLAIL.min * 0.8) / 1050);
}

interface Life {
  glue: number;
  lamp: number;
  flash: number;
  tilt: number;
  trail: number[];
  jolt: number;
  /** What the weapon gives the room. Its heat, without the hurry. */
  glow: number;
}

export function createScene(stage: Stage, leave: Leave) {
  const { atlas } = stage,
    fx = createFx(stage);
  const lives: Life[] = Array.from({ length: SLOTS }, () => ({
    glue: 0,
    lamp: 0,
    flash: 0,
    tilt: 0,
    trail: [],
    jolt: 0,
    glow: 0,
  }));
  const cracked = new Map<number, { at: number; bright: boolean }>();
  const camera: Camera = { x: W / 2, y: H / 2, zoom: 1, rot: 0 };
  let kx = 0,
    ky = 0,
    kvx = 0,
    kvy = 0,
    trauma = 0,
    glitch = 0,
    torn = 0,
    shook = 0,
    level = 1,
    rang = -1,
    focus: { x: number; y: number; until: number } | null = null;
  let now = 0,
    me = -1,
    framed = true;
  let title: {
    word: string;
    born: number;
    letters: ReturnType<typeof spell>;
  } | null = null;

  const color = (i: number): RGB => PLAYER[i] ?? WHITE;
  // ------------------------------------------------------------ things that happen

  function event(e: Ev, view: View) {
    const c = color(e.a),
      hot = mix(c, WHITE, 0.4),
      k = e.v / 40;
    let asked: boolean | undefined;
    /** One hit is one flash, however many things in it light up. */
    const blow = e.type === "kill" || e.type === "go";
    const may = () => (asked ??= leave(blow));
    const flash: typeof fx.flash = (...at) => {
      if (may()) fx.flash(...at);
    };
    /* A knock moves every edge on the screen, and the page is all edges. So
       it's one swing, a third as far, and only when there's leave for a flash. Short
       of a kill or the bell it's a nudge. */
    const kick = (x: number, y: number, t: number) => {
      if (!may()) return;
      const far = blow ? 0.35 : 0.15;
      kvx += x * far;
      kvy += y * far;
      trauma = Math.min(1, trauma + t * far);
      shook = now;
    };
    const tear = (to: number) => {
      if (!may()) return;
      glitch = Math.max(glitch, to);
      torn = now;
    };
    switch (e.type) {
      case "hit": {
        const vc = color(e.b);
        fx.sparks(
          e.x,
          e.y,
          8 + e.v * 0.8,
          e.a >= 0 ? c : WHITE,
          120 + e.v * 7,
          e.vx / 900,
          e.vy / 900,
        );
        fx.shatter(
          () => atlas.pixel(),
          e.x,
          e.y,
          8 + e.v * 0.3,
          8 + e.v * 0.3,
          e.vx * 0.4,
          e.vy * 0.4,
          vc,
          90,
          4,
          times(vc, 0.6),
        );
        flash(e.x, e.y, hot, 0.1 + e.v * 0.002, 4 + e.v * 0.08);
        fx.ring(e.x, e.y, 4, 14 + e.v * 0.8, c, 0.2, 2);
        lives[e.b].flash = 1;
        lives[e.b].jolt = 1;
        const l = Math.hypot(e.vx, e.vy) || 1;
        kick((e.vx / l) * e.v * 4, (e.vy / l) * e.v * 4, k * 0.6);
        if (e.v > 24 || e.b === me) tear(clamp(e.v / 60, 0.15, 0.6));
        break;
      }
      case "kill": {
        const vc = color(e.b),
          sk = view.roster[e.b]?.skin ?? 0,
          sp = () => atlas.cursor(SKINS[sk % SKINS.length]),
          s = sp();
        fx.shatter(
          sp,
          e.x,
          e.y,
          s.w,
          s.h,
          e.vx * 0.6,
          e.vy * 0.6,
          paint(vc),
          160,
          3,
          times(vc, 1.2),
        );
        fx.sparks(e.x, e.y, 60, vc, 420);
        flash(e.x, e.y, mix(vc, WHITE, 0.5), 0.16, 7);
        /* The game's go out to 90. A ring that wide crosses a quarter of what
           somebody is looking at twice over. */
        fx.ring(e.x, e.y, 4, may() ? 56 : 30, vc, 0.5, 3);
        fx.ring(e.x, e.y, 4, may() ? 32 : 18, WHITE, 0.35, 2);
        kick(e.vx * 0.06, e.vy * 0.06, 1);
        tear(0.6);
        focus = { x: e.x, y: e.y, until: now + 1.15 };
        break;
      }
      case "clang": {
        /* Two flails that lock knock against each other four times a tick, and
           each knock was a ring and a light. One at a time is one knock. */
        if (now - rang < 0.16) break;
        rang = now;
        const both = mix(color(e.a), color(e.b), 0.5);
        fx.sparks(
          e.x,
          e.y,
          10 + e.v * 0.02,
          mix(both, WHITE, 0.5),
          100 + e.v * 0.25,
        );
        flash(e.x, e.y, WHITE, 0.12, clamp(e.v / 160, 3, 9));
        fx.ring(e.x, e.y, 3, 10 + e.v * 0.015, WHITE, 0.16, 1);
        kick(e.vx * e.v * 0.05, e.vy * e.v * 0.05, e.v / 4000);
        break;
      }
      case "parry":
        fx.ring(e.x, e.y, 6, PARRY.r + 4, c, 0.24, 2);
        fx.ring(e.x, e.y, 2, PARRY.r - 6, WHITE, 0.18, 1);
        flash(e.x, e.y, times(c, 0.35), 0.12, 3);
        break;
      case "deflect":
        fx.ring(e.x, e.y, 6, may() ? 34 : 18, WHITE, 0.3, 3);
        fx.sparks(e.x, e.y, 26, hot, 300, e.vx * 0.8, e.vy * 0.8, 0.6);
        flash(e.x, e.y, WHITE, 0.16, 8);
        kick(e.vx * 60, e.vy * 60, 0.3);
        break;
      case "slam":
        fx.sparks(
          e.x,
          e.y,
          clamp(e.v / 130, 2, 10),
          e.a >= 0 ? hot : [1, 0.9, 0.7],
          e.v * 0.2,
          e.vx,
          e.vy,
          0.5,
        );
        if (e.v > 700) kick(-e.vx * e.v * 0.03, -e.vy * e.v * 0.03, e.v / 9000);
        break;
      case "crack":
        if (e.box) cracked.set(e.box.id, { at: now, bright: may() });
        break;
      case "shatter": {
        const b = e.box!,
          ttl = b.ttl < 0;
        fx.shatter(
          () => face(b),
          b.x,
          b.y,
          b.w,
          b.h,
          e.vx,
          e.vy,
          WHITE,
          ttl ? 60 : 110,
          8,
          b.kind === "ad" ? [0.25, 0.2, 0.02] : [0.03, 0.03, 0.03],
          0.6,
          SHARD,
        );
        if (!ttl) {
          flash(b.x, b.y, [1, 1, 1], 0.12, 7);
          kick(e.vx * 0.03, e.vy * 0.03, 0.22);
        }
        break;
      }
      case "grab":
        fx.ring(e.x, e.y, 12, 4, c, 0.14, 1);
        break;
      case "throw":
        fx.sparks(e.x, e.y, 6, c, e.v * 0.2, -e.vx / 1500, -e.vy / 1500, 0.4);
        break;
      case "pop": {
        const b = e.box!;
        for (const [x, y] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ])
          fx.sparks(
            b.x + (x * b.w) / 2,
            b.y + (y * b.h) / 2,
            6,
            [1, 0.8, 0.1],
            200,
            x,
            y,
            0.4,
          );
        flash(b.x, b.y + b.h / 2, [1, 0.8, 0.2], 0.14, 6);
        kick(0, 90, 0.25);
        break;
      }
      case "join":
        fx.ring(e.x, e.y, 60, 6, color(e.a), 0.4, 2);
        break;
      case "intro": {
        fx.clear();
        stage.clearSmear();
        cracked.clear();
        focus = null;
        for (const l of lives) {
          l.trail = [];
          l.lamp = 0;
        }
        const word = CONFIG[view.s.mode].title;
        title = {
          word,
          born: now,
          letters: spell(word, W / 2, H * 0.4, fit(word, W * 0.88, 13)),
        };
        break;
      }
      case "go":
        if (title)
          for (const [ch, x, y, w, h] of title.letters)
            fx.shatter(
              () => atlas.glyph(ch, w, h),
              x,
              y,
              w,
              h,
              0,
              0,
              WHITE,
              200,
              Math.max(6, Math.round(h / 12)),
              [0.05, 0.05, 0.06],
              0.18,
            );
        title = null;
        kick(0, 0, 0.6);
        tear(0.5);
        break;
    }
  }

  const face = (b: Box) => atlas.window(b.kind, b.w, b.h, b.title, b.seed);

  // ------------------------------------------------------------ the frame

  /** The desktop, with whatever the page had on it printed there. */
  function ground(t: Theme, print?: (c: CanvasRenderingContext2D) => void) {
    stage.setGround((c) => {
      wallpaper(c, t);
      print?.(c);
    });
  }

  function draw(view: View) {
    const { s, dt } = view,
      k = view.blend;
    now = view.now;
    me = view.me;
    const lerp = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
    ): [number, number] => {
      const far = Math.abs(ax - bx) + Math.abs(ay - by) > 130;
      return [far ? bx : ax + (bx - ax) * k, far ? by : ay + (by - ay) * k];
    };

    // The edge of the desktop.
    if (framed) {
      const bar = atlas.slab(W + 12, 5),
        side = atlas.slab(5, H);
      stage.solid(bar, W / 2, -2.5);
      stage.solid(bar, W / 2, H + 2.5);
      stage.solid(side, W + 2.5, H / 2);
      stage.solid(side, -2.5, H / 2);
    }

    boxes(view, lerp);
    pops(s);

    for (let i = 0; i < SLOTS; i++) if (s.players[i].on) player(view, i, lerp);
    fx.draw(s.slow > 0 ? dt * 0.3 : s.freeze > 0 ? dt * 0.1 : dt);
    letters(s);

    // Camera: a spring that gets punched, plus a push-in on the last blow.
    kvx += -kx * 420 * dt;
    kvy += -ky * 420 * dt;
    const damp = Math.exp(-15 * dt);
    kvx *= damp;
    kvy *= damp;
    kx += kvx * dt;
    ky += kvy * dt;
    trauma = Math.max(0, trauma - dt * 1.9);
    glitch = Math.max(0, glitch - dt * 3.2);
    const want = 1 / (1 + (fx.count() / 300) * DIM);
    level += (want - level) * (1 - Math.exp(-dt / (want < level ? 0.12 : 0.9)));
    const sh = trauma * trauma * 3.5,
      n = (q: number) => Math.sin((now - shook) * 16 + q * 2.2);
    // A pool of dark on the page can't shake: the page round it doesn't.
    if (!framed) {
      kx = ky = kvx = kvy = trauma = glitch = 0;
      focus = null;
    }
    /* The game goes in to 1.32. The page's words are printed on this desktop,
       and all of them sweeping past at once is the window flashing. */
    const zoomTo = focus && now < focus.until ? 1.04 : 1,
      ease = 1 - Math.exp(-dt * (zoomTo > 1 ? 9 : 5));
    camera.zoom += (zoomTo - camera.zoom) * ease;
    const f =
      focus && camera.zoom > 1.002 ? (camera.zoom - 1) / camera.zoom : 0;
    camera.x =
      stage.home.x -
      kx +
      sh * n(1) +
      (focus ? (focus.x - stage.home.x) * f : 0);
    camera.y =
      stage.home.y -
      ky +
      sh * n(2) +
      (focus ? (focus.y - stage.home.y) * f : 0);
    camera.rot = trauma * trauma * 0.012 * n(3);
    if (focus && now > focus.until + 1.5) focus = null;
  }

  function boxes(
    view: View,
    lerp: (ax: number, ay: number, bx: number, by: number) => [number, number],
  ) {
    const { s, prev } = view;
    const old = new Map(prev.boxes.map((b) => [b.id, b]));
    for (const b of s.boxes) {
      const p = old.get(b.id) ?? b;
      let [x, y] = lerp(p.x, p.y, b.x, b.y);
      const crack = cracked.get(b.id),
        hurt = now - (crack?.at ?? -9);
      if (hurt < 0.16 && crack?.bright) {
        const k = 1 - hurt / 0.16;
        x += (b.id % 2 ? 2 : -2) * k;
        y += (b.id % 3 ? 2 : -2) * k;
      }
      const v = Math.hypot(b.vx, b.vy),
        who = b.by >= 0 && b.by < SLOTS && b.live > 0 && v > 220 ? b.by : -1;
      let emit: RGB =
        b.kind === "ad"
          ? AD[b.seed % 4]
          : b.kind === "letter"
            ? [0.03, 0.03, 0.035]
            : [0.055, 0.055, 0.06];
      // A thrown window burns in the thrower's colour.
      if (who >= 0)
        emit = mix(emit, times(PLAYER[who], 1.5), clamp((v - 200) / 700));
      // It used to blink. Fading says the same.
      if (b.ttl > 0 && b.ttl < 1.2) emit = times(emit, b.ttl / 1.2);
      stage.solid(face(b), x, y, {
        emit,
        damage: (1 - b.hp / b.max) * 0.5,
        seed: b.seed % 50,
        flash: hurt < 0.05 && crack?.bright ? 0.7 : 0,
      });
      if (v > 520 && who >= 0)
        stage.paint(face(b), x, y, {
          emit,
          damage: 0.55,
          seed: Math.floor(now * 60) % 40,
          tint: times(WHITE, 0.6),
        });
    }
  }

  function pops(s: State) {
    for (const p of s.pops) {
      const u = clamp(1 - p.t / STORM.warn),
        px = atlas.pixel(),
        c: RGB = [1, 0.75, 0.08],
        e = times(c, 0.4 + u * 3.8);
      const w = p.w * (1.5 - 0.5 * u),
        h = p.h * (1.5 - 0.5 * u);
      for (const q of [-1, 1]) {
        stage.solid(px, p.x, p.y + (q * h) / 2, {
          tint: c,
          emit: e,
          sx: w / 4,
          sy: 0.25,
        });
        stage.solid(px, p.x + (q * w) / 2, p.y, {
          tint: c,
          emit: e,
          sx: 0.25,
          sy: h / 4,
        });
      }
    }
  }

  function letters(s: State) {
    if (!title) return;
    const age = now - title.born;
    // The shatter that ends it can be missed: the tab was hidden, or the line dropped.
    if (s.phase !== "intro" && age > INTRO + 1) {
      title = null;
      return;
    }
    title.letters.forEach(([ch, x, y, w, h], i) => {
      const u = clamp((age - 0.12 - i * 0.05) / 0.22);
      if (u <= 0) return;
      const drop = (1 - u) * (1 - u),
        late = clamp((age - INTRO + 0.5) / 0.5);
      const j = late * late * 3;
      stage.solid(
        atlas.glyph(ch, w, h),
        x + Math.sin(age * 14 + i) * j,
        y - drop * 60 + Math.cos(age * 13 + i * 2) * j,
        { emit: times([1, 1, 1.1], 0.05 + late * late * 0.5) },
      );
    });
  }

  function player(
    view: View,
    i: number,
    lerp: (ax: number, ay: number, bx: number, by: number) => [number, number],
  ) {
    const { s, prev, dt } = view,
      p = s.players[i],
      q = prev.players[i] ?? p,
      l = lives[i],
      c = PLAYER[i],
      tint = paint(c),
      mine = i === view.me;
    l.flash = Math.max(0, l.flash - dt * 7);
    l.jolt = Math.max(0, l.jolt - dt * 3.5);
    if (!p.alive) {
      l.lamp = 0;
      l.trail = [];
      l.glue = 0;
      return;
    }

    let [x, y] = lerp(q.x, q.y, p.x, p.y);
    if (mine) {
      // Our own body sits exactly under the real mouse whenever nothing is in its way.
      const free =
        p.stun <= 0 &&
        p.grip > 0.9 &&
        Math.hypot(p.x - p.tx, p.y - p.ty) < 2.5 &&
        s.freeze === 0;
      l.glue = clamp(l.glue + (free ? dt * 14 : -dt * 40));
      const hx = clamp(view.hand.x, 6, W - 6),
        hy = clamp(view.hand.y, 6, H - 6);
      x += (hx - x) * l.glue;
      y += (hy - y) * l.glue;
    }
    const hp = clamp(p.hp / 100);

    // The lamp. Low health stutters like a bad tube: twice every three seconds here, because a room that blinks
    // faster than that can hurt somebody.
    let want = 0.3 + 0.7 * hp;
    if (hp < 0.4) want *= 0.62 + 0.38 * Math.sin(now * 4.2 + i * 2);
    l.lamp += (want - l.lamp) * (1 - Math.exp(-dt * (want > l.lamp ? 26 : 9)));
    if (s.phase === "outro" && s.winners.includes(i))
      l.lamp = Math.min(2.2, l.lamp + dt * 1.6);

    stage.solid(atlas.disc(7), x, y, { tint: c, emit: times(c, 12 * l.lamp) });
    /* A swing is fast and there are several a second, so the weapon warms and
       cools instead of lighting the room afresh each time. */
    const heat = heatOf(p);
    l.glow += (heat - l.glow) * (1 - Math.exp(-dt * (heat > l.glow ? 6 : 1.6)));

    // Tether to the hand when the body cannot keep up with it.
    if (mine) {
      const hx = view.hand.x,
        hy = view.hand.y,
        d = Math.hypot(hx - x, hy - y);
      if (d > 9) {
        for (let k = 8; k < d - 3; k += 6)
          stage.over(
            atlas.white(),
            x + ((hx - x) * k) / d,
            y + ((hy - y) * k) / d,
            { scale: 0.4, alpha: 0.75 },
          );
        for (const [ax, ay, w, h] of [
          [4, 0, 4, 1],
          [-4, 0, 4, 1],
          [0, 4, 1, 4],
          [0, -4, 1, 4],
        ])
          stage.over(atlas.white(), hx + ax, hy + ay, { sx: w / 4, sy: h / 4 });
      }
    }

    if (p.chain.length) flail(view, i, x, y, lerp);

    // The cursor itself.
    const seat = view.roster[i],
      sk = SKINS[(seat?.skin ?? 0) % SKINS.length],
      sp = atlas.cursor(sk);
    l.tilt +=
      (clamp(p.vx * 0.00035, -0.4, 0.4) * (mine ? 0.5 : 1) - l.tilt) *
      (1 - Math.exp(-dt * 14));
    const rot = p.stun > 0 ? Math.sin(now * 40) * 0.35 + l.tilt : l.tilt,
      sq = 1 + l.jolt * 0.5 * Math.sin(l.jolt * 14);
    stage.over(sp, x, y, {
      tint,
      fill: hp,
      flash: Math.max(l.flash, p.parry > 0 ? 0.6 : 0),
      rot,
      sx: sq,
      sy: 2 - sq,
      alpha: p.away ? 0.6 : 1,
    });

    if (!mine && seat?.name && s.phase === "intro" && framed) {
      const l = atlas.label(seat.name),
        w = l.w / 2;
      stage.over(
        l,
        x + 12 + l.w > W - 10 ? x - 12 - w : x + 12 + w,
        y > H - 25 ? y - 12 : y + 12,
        { alpha: 0.85, tint },
      );
    }
  }

  function flail(
    view: View,
    i: number,
    x: number,
    y: number,
    lerp: (ax: number, ay: number, bx: number, by: number) => [number, number],
  ) {
    const { s, prev } = view,
      p = s.players[i],
      q = prev.players[i],
      l = lives[i],
      c = PLAYER[i],
      heat = heatOf(p),
      n = p.chain.length / 4;
    let px = x,
      py = y;
    // The simulated chain hangs from the simulated body; shift it so it hangs from the one we draw.
    const [bx, by] = lerp(q?.x ?? p.x, q?.y ?? p.y, p.x, p.y),
      dx = x - bx,
      dy = y - by;
    for (let k = 0; k < n; k++) {
      const o = k * 4,
        has = q && q.chain.length === p.chain.length,
        pull = 1 - (k + 1) / n;
      let [cx, cy] = lerp(
        has ? q.chain[o] : p.chain[o],
        has ? q.chain[o + 1] : p.chain[o + 1],
        p.chain[o],
        p.chain[o + 1],
      );
      cx += dx * pull;
      cy += dy * pull;
      const a = Math.atan2(cy - py, cx - px);
      if (k < n - 1) {
        stage.over(atlas.link(), cx, cy, {
          rot: a,
          tint: mix(WHITE, paint(c), heat),
        });
        stage.over(atlas.link(), (cx + px) / 2, (cy + py) / 2, {
          rot: a,
          scale: 0.8,
        });
      } else {
        l.trail.push(cx, cy);
        if (l.trail.length > 14) l.trail.splice(0, 2);
        if (heat > 0.08)
          for (let t = 0; t + 3 < l.trail.length; t += 2)
            for (const f of [0, 0.5]) {
              const u = (t / 2 + f) / 7,
                tx = l.trail[t] + (l.trail[t + 2] - l.trail[t]) * f,
                ty = l.trail[t + 1] + (l.trail[t + 3] - l.trail[t + 1]) * f;
              stage.over(atlas.disc(16), tx, ty, {
                tint: mix(paint(c), WHITE, heat * u * 0.6),
                scale: 0.3 + u * 0.7,
                alpha: heat * u * 0.55,
              });
            }
        stage.solid(atlas.ball(17), cx, cy, {
          emit: times(c, 0.05 + l.glow * l.glow * 15),
        });
        stage.over(atlas.ball(19), cx, cy, {
          tint: mix([0.42, 0.42, 0.46], c, 0.35 + heat * 0.65),
          flash: heat * heat * 0.85,
          emit: times(c, l.glow * 0.7),
        });
      }
      px = cx;
      py = cy;
    }
  }

  /** A lamp that belongs to nobody in the fight: whoever is only looking still lights the room. */
  function lamp(x: number, y: number, level: number) {
    stage.solid(atlas.disc(5), x, y, {
      tint: PLAYER[0],
      emit: times(PLAYER[0], 12 * level),
    });
  }

  return {
    fx,
    event,
    draw,
    camera,
    ground,
    lamp,
    /** Everything off the desktop, for a new round. */
    clear() {
      fx.clear();
      cracked.clear();
      title = null;
      focus = null;
      kx = ky = kvx = kvy = trauma = glitch = 0;
      camera.zoom = level = 1;
      rang = -1;
      camera.rot = 0;
      for (const l of lives) {
        l.glue = l.lamp = l.flash = l.tilt = l.jolt = l.glow = 0;
        l.trail = [];
      }
    },
    /** Whether the arena has a frame. Round a row it is only a pool of dark. */
    set framed(to: boolean) {
      framed = to;
    },
    get glitch() {
      return glitch;
    },
    /** How bright the room is, 0 to 1: it dips while there's a mess in the air. */
    get level() {
      return level;
    },
    /** When the picture last tore. One tear is one pattern. */
    get torn() {
      return torn;
    },
  };
}

const AD: RGB[] = [
  [0.42, 0.34, 0.01],
  [0.42, 0.06, 0.2],
  [0.02, 0.36, 0.1],
  [0.42, 0.14, 0.01],
];

export type Scene = ReturnType<typeof createScene>;
