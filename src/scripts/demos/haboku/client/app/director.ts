/**
 * The director turns simulation events into sensation: ink on the paper, shake, impact
 * frames, kanji slams, sound, the announcer. It never changes the game.
 */
import { ARENA_H, ARENA_W, MAX_PLAYERS } from "../../shared/constants.ts";
import { PIGMENTS, SEALS, SUMI, VERMILION } from "../../shared/identity.ts";
import { glyph } from "../../shared/kanji/index.ts";
import { hash } from "../../shared/rng.ts";
import {
  Act,
  Ev,
  HitKind,
  P,
  Phase,
  W,
  type RoomInfo,
  type SimEvent,
  type World,
} from "../../shared/types.ts";
import { WEAPONS } from "../../shared/weapons.ts";
import type { Audio, MusicState, Sfx, Voice } from "../audio/api.ts";
import type { Actors } from "../fighter/api.ts";
import type { Impact, InkRenderer } from "../gfx/api.ts";
import { frameOf, wide, type CameraRig } from "./camera.ts";
import { deathLine, roundLine } from "./tell.ts";

export interface DirectorDeps {
  r: InkRenderer;
  audio: Audio;
  actors: Actors;
  camera: CameraRig;
  /** Whether the page can take one more full flash. */
  mayFlash: () => boolean;
  /** One line at the foot of the sheet, '' for none. */
  note: (line: string) => void;
}

export interface Director {
  onEvent(e: SimEvent, w: World, me: number): void;
  /** Phase or round changed (also called when joining mid-match). */
  onPhase(w: World, me: number, room: RoomInfo): void;
  update(w: World, me: number, dt: number): void;
  draw(w: World, me: number): void;
  /** Somebody has picked up a fighter: put the arrowhead over it for a moment. */
  point(): void;
  reset(): void;
}

const KILL_KANJI: Record<number, string> = {
  [HitKind.Punch]: "殴",
  [HitKind.Kick]: "蹴",
  [HitKind.Slash]: "斬",
  [HitKind.Pierce]: "突",
  [HitKind.Shot]: "撃",
  [HitKind.Blast]: "爆",
  [HitKind.Burn]: "焼",
  [HitKind.Shock]: "雷",
  [HitKind.Fall]: "落",
  [HitKind.Thrown]: "投",
  [HitKind.Dragon]: "龍",
  [HitKind.Deadly]: "朱",
  [HitKind.Drown]: "溺",
  [HitKind.Crush]: "潰",
  [HitKind.Hook]: "鎖",
};

const HIT_SFX: Partial<Record<number, Sfx>> = {
  [HitKind.Punch]: "punch",
  [HitKind.Kick]: "kick",
  [HitKind.Slash]: "slash_hit",
  [HitKind.Pierce]: "pierce",
  [HitKind.Shot]: "pierce",
  [HitKind.Blast]: "splat",
  [HitKind.Thrown]: "punch_heavy",
  [HitKind.Dragon]: "punch_heavy",
  [HitKind.Hook]: "chain_hit",
  [HitKind.Crush]: "punch_heavy",
  [HitKind.Deadly]: "ignite",
};

const SHOT_SFX: Partial<Record<number, Sfx>> = {
  [P.Arrow]: "bow_release",
  [P.Bullet]: "teppo",
  [P.Bolt]: "dokyu",
  [P.Shuriken]: "shuriken",
  [P.Bomb]: "bomb_throw",
  [P.Hook]: "chain_throw",
};

/** A kanji slammed or floated on top of the scene. */
interface Slam {
  ch: string;
  x: number;
  y: number;
  size: number;
  color: number;
  t: number;
  /** Seconds: writing, holding, fading. */
  write: number;
  hold: number;
  fade: number;
  weight: number;
  rot: number;
  rise: number;
  follow: number; // slot, or -1
  seed: number;
  screen: boolean; // positioned relative to the camera centre
}

/** A short-lived brush flick. */
interface Flick {
  x: number;
  y: number;
  ang: number;
  len: number;
  w: number;
  color: number;
  t: number;
  dur: number;
  speed: number;
  curve: number;
  seed: number;
}

/** Brush weight that keeps a character open: the more strokes, the finer the brush. */
const weightOf = (ch: string) =>
  0.115 / Math.sqrt(Math.max(3, glyph(ch)?.strokes.length ?? 8));

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const nameOf = (room: RoomInfo | null, slot: number) =>
  room?.members.find((m) => m.slot === slot);

export function createDirector({
  r,
  audio,
  actors,
  camera,
  mayFlash,
  note,
}: DirectorDeps): Director {
  let slams: Slam[] = [];
  let flicks: Flick[] = [];
  let room: RoomInfo | null = null;
  let seed = 1;
  let time = 0;
  let sealAt = -1;
  let sealed = false;
  let startedWith = 0;
  let musicState: MusicState | null = null;
  let flashAt = -9;
  /** The same, by the director's own clock. That one stands still from one picture to the next. */
  let flashTime = -9;
  let duel = false;
  let starAt = -9;
  let stillUntil = -9;
  let pointUntil = -9;
  let fate = "";
  let fateUntil = 0;
  const streak = Array.from({ length: MAX_PLAYERS }, () => ({ n: 0, t: -99 }));
  const stride = new Float32Array(MAX_PLAYERS);
  const drip = new Float32Array(MAX_PLAYERS);
  const pts = new Float32Array(4 * 24);

  const d = {
    onEvent,
    onPhase,
    update,
    draw,
    point: () => void (pointUntil = time + 2.5),
    reset() {
      slams = [];
      flicks = [];
      sealAt = -1;
      sealed = false;
      musicState = null;
      fate = "";
      note("");
      for (const s of streak) s.n = 0;
    },
  };
  return d;

  // ------------------------------------------------------------ helpers

  function sfx(name: Sfx, x: number, gain = 1, rate = 1, delay = 0) {
    const half = r.width / 2 / camera.cam.zoom;
    audio.play(name, {
      pan: clamp((x - camera.cam.x) / half, -1, 1) * 0.7,
      gain,
      rate,
      delay,
    });
  }
  function say(v: Voice) {
    audio.voice(v);
  }
  function push(
    s: Partial<Slam> & { ch: string; size: number; color: number },
  ) {
    slams.push({
      x: 0,
      y: 0,
      t: 0,
      write: 0.1,
      hold: 0.35,
      fade: 0.2,
      weight: weightOf(s.ch),
      rot: 0,
      rise: 0,
      follow: -1,
      seed: seed++,
      screen: false,
      ...s,
    });
  }
  function flick(
    x: number,
    y: number,
    ang: number,
    len: number,
    w: number,
    color: number,
    dur: number,
    speed = 0,
    curve = 0,
  ) {
    if (flicks.length < 90)
      flicks.push({
        x,
        y,
        ang,
        len,
        w,
        color,
        t: 0,
        dur,
        speed,
        curve,
        seed: seed++,
      });
  }
  /** A star of flicks, for impacts on something hard. Three parries in a quarter of a second are three big
   *  black stars in one spot, which is a strobe, so the big ones wait their turn. */
  function star(
    x: number,
    y: number,
    n: number,
    len: number,
    w: number,
    color: number,
    ang = 0,
    cone = Math.PI,
  ) {
    if (len > 90 && cone > 1) {
      if (time - starAt < 0.6) return;
      starAt = time;
    }
    for (let i = 0; i < n; i++) {
      const a = ang + (((i + hash(seed, i)) / n) * 2 - 1) * cone;
      const l = len * (0.55 + hash(seed, i + 40) * 0.9);
      flick(
        x + Math.cos(a) * l * 0.35,
        y + Math.sin(a) * l * 0.35,
        a,
        l,
        w * (0.6 + hash(seed, i + 80) * 0.7),
        color,
        0.13 + hash(seed, i) * 0.1,
        l * 4,
      );
    }
  }
  function shake(n: number) {
    if (time >= stillUntil) r.shake(n);
  }

  /**
   * Every full-screen flash goes through here, and one a second is all there is, counted by the wall and not by the
   * game's own time: going black and coming back over a page of splatter is two flashes by itself. The page has the
   * last word. Says whether it happened.
   *
   * A blow and the kill it makes come in the same picture, and then the kill has it. Once there are two of them left
   * the small ones are off, so the last kill always finds its second free, unless the kill before it was just now.
   */
  function impact(o: Impact): boolean {
    const now = performance.now() / 1000;
    if (o.kind === "flash" && duel) return false;
    if (time !== flashTime || o.kind === "flash") {
      if (now - flashAt < 1.05 || !mayFlash()) return false;
      flashAt = now;
      flashTime = time;
    }
    r.impact(o);
    return true;
  }

  // ------------------------------------------------------------ events

  function onEvent(e: SimEvent, w: World, me: number) {
    const { x, y } = e;
    const mine = e.a === me || e.b === me;
    const loud = mine || me < 0 ? 1 : 0.72;
    switch (e.t) {
      case Ev.Jump:
        sfx("jump", x, 0.45 * loud);
        for (const s of [-1, 1])
          flick(
            x + s * 14,
            y + 44,
            s > 0 ? -0.35 : Math.PI + 0.35,
            34,
            4,
            SUMI,
            0.16,
            120,
          );
        break;
      case Ev.WallJump:
        sfx("walljump", x, 0.55 * loud);
        star(x, y, 4, 34, 4, SUMI, Math.atan2(e.dy, e.dx), 0.8);
        break;
      case Ev.Land: {
        const k = clamp(e.v / 1500, 0, 1);
        if (k < 0.18) break;
        sfx("land", x, 0.25 + 0.6 * k, 1.1 - 0.25 * k);
        for (const s of [-1, 1])
          flick(
            x + s * 18,
            y + 46,
            s > 0 ? -0.12 : Math.PI + 0.12,
            26 + 60 * k,
            3 + 6 * k,
            SUMI,
            0.18 + 0.1 * k,
            200 * k,
          );
        if (k > 0.75) shake(4);
        break;
      }
      case Ev.Swing:
        if (e.k === Act.Slash) sfx("slash", x, 0.75 * loud);
        else if (e.k === Act.Thrust) sfx("thrust", x, 0.75 * loud);
        else sfx("whoosh", x, 0.5 * loud, e.k === Act.Kick ? 0.9 : 1.05);
        break;
      case Ev.Shoot: {
        const s = SHOT_SFX[e.k];
        if (s) sfx(s, x, 0.9 * loud);
        const a = Math.atan2(e.dy, e.dx);
        if (e.k === P.Bullet) {
          shake(mine ? 13 : 7);
          star(x, y, 9, 95, 9, SUMI, a, 0.42);
          for (let i = 0; i < 4; i++) {
            const t = 30 + i * 38;
            r.wash({
              pts: [
                x + Math.cos(a) * t,
                y + Math.sin(a) * t - i * 9,
                26 + i * 13,
              ],
              color: SUMI,
              ink: 0.16 - i * 0.025,
              soft: 1,
              seed: seed++,
            });
          }
        } else if (e.k === P.Bolt) star(x, y, 3, 26, 3, SUMI, a, 0.5);
        break;
      }
      case Ev.Hit:
        onHit(e, w, loud, mine);
        break;
      case Ev.Block:
        sfx("block", x, 0.8 * loud);
        star(x, y, 6, 44, 5, SUMI, Math.atan2(-e.dy, -e.dx), 1.1);
        shake(3);
        break;
      case Ev.Parry:
        sfx("parry", x, 1);
        star(x, y, 14, 130, 8, SUMI);
        shake(11);
        // One call at a time: a flurry of parries would pile up into a smear.
        slams = slams.filter((s) => s.ch !== "見" && s.ch !== "切");
        push({
          ch: "見",
          x: x - 34,
          y: y - 104,
          size: 62,
          color: VERMILION,
          write: 0.12,
          hold: 0.5,
          fade: 0.25,
        });
        push({
          ch: "切",
          x: x + 34,
          y: y - 104,
          size: 62,
          color: VERMILION,
          write: 0.2,
          hold: 0.42,
          fade: 0.25,
        });
        impact({ kind: "flash", dur: 0.05, x, y, lines: 0.5 });
        say("mikiri");
        break;
      case Ev.Clash:
        sfx("clash", x, 1);
        star(x, y, 12, 110, 7, SUMI);
        shake(9);
        break;
      case Ev.Deflect:
        sfx("deflect", x, 0.9);
        star(x, y, 7, 60, 5, SUMI);
        break;
      case Ev.Death:
        onDeath(e, w, me);
        break;
      case Ev.Explode: {
        const k = clamp(e.v / 175, 0.4, 1.6);
        sfx("explosion", x, 1);
        shake(24 * k);
        r.splat({
          x,
          y,
          r: 58 * k,
          color: SUMI,
          ink: 0.92,
          wet: 0.75,
          seed: seed++,
        });
        for (let i = 0; i < 5; i++) {
          const a = hash(seed, i) * 6.283;
          r.splat({
            x: x + Math.cos(a) * 60 * k,
            y: y + Math.sin(a) * 60 * k,
            r: 18 * k,
            color: SUMI,
            ink: 0.8,
            dx: Math.cos(a),
            dy: Math.sin(a),
            spread: 0.9,
            seed: seed++,
          });
        }
        r.burst({
          x,
          y,
          color: SUMI,
          count: Math.round(54 * k),
          dx: 0,
          dy: -0.4,
          speed: 900 * k,
          cone: Math.PI,
          size: [2, 9],
          gravity: 1500,
          life: 0.9,
          stain: 0.6,
        });
        r.wash({
          pts: [x, y - 20, 150 * k],
          color: SUMI,
          ink: 0.17,
          soft: 1,
          seed: seed++,
        });
        star(x, y, 15, 210 * k, 10 * k, SUMI);
        impact({ kind: "flash", dur: 0.06, x, y, lines: 0.8 });
        break;
      }
      case Ev.PickUp: {
        const info = WEAPONS[e.k];
        sfx("pickup", x, 0.85 * loud);
        if (info)
          push({
            ch: info.kanji,
            x,
            y: y - 96,
            size: 96,
            color: SUMI,
            write: 0.16,
            hold: 0.42,
            fade: 0.25,
            rise: 46,
          });
        break;
      }
      case Ev.ThrowWeapon:
        sfx("throw", x, 0.65 * loud);
        break;
      case Ev.Empty:
        sfx("empty", x, 0.6 * loud);
        break;
      case Ev.Break:
        sfx("break", x, 0.6);
        r.burst({
          x,
          y,
          color: SUMI,
          count: 10,
          dx: 0,
          dy: -0.3,
          speed: 330,
          cone: Math.PI,
          size: [2, 7],
          gravity: 1700,
          life: 0.8,
          stain: 0.7,
        });
        break;
      case Ev.Stick:
        sfx("arrow_stick", x, 0.6);
        break;
      case Ev.Bounce:
        if (e.k === P.Shuriken) sfx("shuriken_bounce", x, 0.6);
        else sfx("land", x, 0.35, 1.25);
        star(x, y, 3, 22, 3, SUMI);
        break;
      case Ev.Bolt:
        sfx("thunder", x, 1);
        shake(16);
        impact({ kind: "flash", dur: 0.05, x: e.dx, y: e.dy, lines: 0.3 });
        r.splat({
          x: e.dx,
          y: e.dy,
          r: 22,
          color: SUMI,
          ink: 0.8,
          seed: seed++,
        });
        break;
      case Ev.Gust: {
        sfx("gust", x, 0.9 * loud);
        const a = Math.atan2(e.dy, e.dx);
        for (let i = 0; i < 9; i++) {
          const o = (hash(seed, i) - 0.5) * 1.1;
          const t = 60 + hash(seed, i + 9) * 130;
          flick(
            x + Math.cos(a + o) * t,
            y + Math.sin(a + o) * t,
            a + o * 0.7,
            150 + hash(seed, i + 20) * 150,
            6,
            SUMI,
            0.32,
            820,
            (hash(seed, i + 30) - 0.5) * 1.3,
          );
        }
        break;
      }
      case Ev.Hook:
        sfx("chain_hit", x, 0.9 * loud);
        star(x, y, 5, 40, 4, SUMI);
        break;
      case Ev.Drop:
        sfx("drop", x, 0.4);
        break;
      case Ev.Dragon:
        sfx("dragon", x, 1);
        shake(20);
        say("ryu");
        push({
          ch: "龍",
          screen: true,
          y: 0,
          size: 640,
          color: SUMI,
          write: 0.42,
          hold: 0.25,
          fade: 0.35,
        });
        impact({ kind: "invert", dur: 0.16, x, y, lines: 1 });
        break;
      case Ev.Telegraph:
        sfx("telegraph", x, 0.55);
        break;
      case Ev.Ignite:
        sfx("ignite", x, 0.7);
        break;
      case Ev.Respawn:
        r.splat({
          x,
          y: y + 40,
          r: 16,
          color: SUMI,
          ink: 0.25,
          wet: 0.9,
          seed: seed++,
        });
        break;
    }
  }

  function onHit(e: SimEvent, w: World, loud: number, mine: boolean) {
    const deep = (PIGMENTS[e.b] ?? PIGMENTS[0]!).deep;
    const heavy = clamp(e.v / 60, 0.08, 1.3);
    const len = Math.hypot(e.dx, e.dy) || 1;
    const nx = e.dx / len;
    const ny = e.dy / len;
    if (e.k === HitKind.Burn) {
      if (hash(e.tick, e.b) < 0.12)
        r.splat({
          x: e.x,
          y: e.y + 30,
          r: 3 + hash(e.tick) * 3,
          color: deep,
          ink: 0.7,
          seed: seed++,
        });
      return;
    }
    const name =
      e.k === HitKind.Punch && e.v >= 16 ? "punch_heavy" : HIT_SFX[e.k];
    if (name) sfx(name, e.x, (0.55 + heavy * 0.45) * loud, 1.08 - heavy * 0.14);
    if (e.v >= 30) sfx("splat", e.x, 0.6 * loud);
    // Light blows flick, heavy ones pour. Scattered, or a combo leaves a row of tidy dots.
    const j = hash(seed, 1);
    const out = 16 + j * 70;
    r.splat({
      x: e.x + nx * out,
      y: e.y + ny * out + (hash(seed, 2) - 0.5) * 70,
      r: (3 + 19 * heavy) * (0.7 + j * 0.6),
      color: deep,
      ink: 0.9,
      dx: nx + (hash(seed, 3) - 0.5) * 0.7,
      dy: ny + (hash(seed, 4) - 0.6) * 0.8,
      spread: clamp(0.55 + len / 1600, 0.55, 1),
      wet: 0.55,
      seed: seed++,
    });
    r.burst({
      x: e.x,
      y: e.y,
      color: deep,
      count: Math.round(5 + 26 * heavy),
      dx: nx,
      dy: ny - 0.25,
      speed: 320 + 620 * heavy,
      cone: 0.75,
      size: [1.6, 4 + 4 * heavy],
      gravity: 1700,
      life: 0.85,
    });
    star(
      e.x,
      e.y,
      Math.round(4 + 6 * heavy),
      38 + 80 * heavy,
      4 + 6 * heavy,
      SUMI,
      Math.atan2(ny, nx),
      1.5,
    );
    shake((mine ? 6 : 3) + 14 * heavy);
    if (e.k === HitKind.Deadly) {
      r.splat({
        x: e.x,
        y: e.y,
        r: 26,
        color: VERMILION,
        ink: 0.9,
        dx: nx,
        dy: ny,
        spread: 0.7,
        wet: 0.8,
        seed: seed++,
      });
      r.burst({
        x: e.x,
        y: e.y,
        color: VERMILION,
        count: 26,
        dx: nx,
        dy: ny,
        speed: 760,
        cone: 0.7,
        size: [2, 7],
        gravity: 1600,
        life: 0.9,
        stain: 0.6,
      });
    }
    if (e.v >= 60 && w.phase === Phase.Fight)
      impact({ kind: "flash", dur: 0.045, x: e.x, y: e.y, lines: 0.7 });
  }

  function onDeath(e: SimEvent, w: World, me: number) {
    const pig = PIGMENTS[e.b] ?? PIGMENTS[0]!;
    const ch = KILL_KANJI[e.k] ?? "死";
    const out = e.k === HitKind.Fall || e.k === HitKind.Drown;
    const x = clamp(e.x, 70, ARENA_W - 70);
    const y = clamp(e.y, 90, ARENA_H - 30);
    const len = Math.hypot(e.dx, e.dy) || 1;
    // Ring-outs burst back in from the edge of the sheet; everything else follows the blow.
    const nx = out ? -e.dx / len : e.dx / len;
    const ny = out ? -1 : e.dy / len;

    let left = 0;
    for (const p of w.players)
      if (p.active && p.alive && p.slot !== e.b) left++;
    const real = w.phase === Phase.Fight || w.phase === Phase.RoundEnd;
    // Falling off after winning is a joke, not a climax.
    const after = w.phase === Phase.RoundEnd && w.phaseT > 14;
    const final = real && left <= 1 && !after;

    r.splat({
      x,
      y,
      r: final ? 62 : 46,
      color: pig.deep,
      ink: 1,
      dx: nx,
      dy: ny,
      spread: 0.55,
      wet: 0.9,
      seed: seed++,
    });
    r.splat({
      x: x + nx * 90,
      y: y + ny * 90,
      r: 26,
      color: pig.deep,
      ink: 0.9,
      dx: nx,
      dy: ny,
      spread: 1,
      wet: 0.6,
      seed: seed++,
    });
    r.splat({
      x: x + nx * 40,
      y: y + ny * 40,
      r: 18,
      color: pig.hex,
      ink: 0.75,
      dx: nx,
      dy: ny,
      spread: 0.8,
      wet: 0.9,
      seed: seed++,
    });
    r.burst({
      x,
      y,
      color: pig.deep,
      count: final ? 90 : 55,
      dx: nx,
      dy: ny - 0.3,
      speed: 950,
      cone: out ? 0.55 : 1.1,
      size: [2, 11],
      gravity: 1500,
      life: 1.2,
    });
    r.burst({
      x,
      y,
      color: pig.hex,
      count: 16,
      dx: nx,
      dy: ny - 0.3,
      speed: 700,
      cone: 1.2,
      size: [2, 6],
      gravity: 1500,
      life: 1.1,
    });
    starAt = -9;
    star(x, y, 11, 150, 7, SUMI);

    sfx("death", x, 1);
    if (out) sfx("fall", x, 0.9);
    if (!final) shake(24);

    if (!real || after) {
      push({
        ch,
        x,
        y: clamp(y - 110, 110, ARENA_H - 200),
        size: 150,
        color: SUMI,
        write: 0.12,
        hold: 0.45,
        fade: 0.25,
      });
      return;
    }

    // The calligrapher's note: how it ended, in small red script where it ended.
    r.bakeGlyph(
      ch,
      {
        x: clamp(x + (x > ARENA_W / 2 ? -78 : 78), 60, ARENA_W - 60),
        y: clamp(y - 64, 60, ARENA_H - 60),
        size: 70,
        color: VERMILION,
        dry: 0.35,
        rot: (hash(seed) - 0.5) * 0.16,
        seed: seed++,
      },
      0.4,
    );

    if (e.b === me) {
      fate = deathLine(e, room, me);
      fateUntil = time + 2.2;
    }

    if (final) {
      // Silhouettes first, then the word lands.
      push({
        ch,
        screen: true,
        size: 780,
        color: VERMILION,
        write: 0.15,
        hold: 0.5,
        fade: 0.3,
        rot: -0.05,
        t: -0.2,
      });
      // haboku shakes, and slides in and out again within a second and a half. By now the page is all spots, and
      // sliding over them while it goes black and comes back is four flashes in a second. So here the black is
      // the cut: it's already leaning in, it doesn't move until the word is gone, and then it takes its time.
      stillUntil = time + 1.2;
      r.steady();
      const black = impact({ kind: "invert", dur: 0.24, x, y, lines: 1 });
      camera.settle(x, y, black ? 1.1 : 0, 0.85, 2.3);
      sfx("taiko", x, 1, 0.8);
    } else {
      push({
        ch,
        x,
        y: clamp(y - 150, 150, ARENA_H - 240),
        size: 270,
        color: SUMI,
        write: 0.1,
        hold: 0.4,
        fade: 0.24,
        rot: (hash(seed) - 0.5) * 0.2,
        t: -0.09,
      });
      sfx("taiko", x, 0.8);
      impact({ kind: "invert", dur: 0.1, x, y, lines: 0.9 });
    }

    if (e.a >= 0 && e.a !== e.b) {
      const s = streak[e.a]!;
      s.n = time - s.t < 3 ? s.n + 1 : 1;
      s.t = time;
      if (s.n === 2) say("double_kill");
      else if (s.n >= 3) say("triple_kill");
      else if (left === 2 && startedWith > 2) say("last_two");
    }
  }

  // ------------------------------------------------------------ rounds

  function onPhase(w: World, _me: number, info: RoomInfo) {
    room = info;
    if (w.phase === Phase.Intro) {
      slams = [];
      flicks = [];
      sealAt = -1;
      sealed = false;
      for (const s of streak) s.n = 0;
      sfx("paper", ARENA_W / 2, 0.9);
      say("round_1");
    } else if (w.phase === Phase.Fight) {
      startedWith = countAlive(w);
      if (w.phaseT < 30) {
        push({
          ch: "始",
          screen: true,
          size: 520,
          color: SUMI,
          write: 0.2,
          hold: 0.22,
          fade: 0.32,
        });
        sfx("taiko", ARENA_W / 2, 1);
        shake(8);
        say("hajime");
      }
    } else if (w.phase === Phase.RoundEnd) {
      sealAt = 66;
      say(w.winner >= 0 ? "ippon" : "aiuchi");
    }
  }

  function line(w: World, me: number): string {
    if (w.phase !== Phase.Fight && w.phase !== Phase.RoundEnd) return "";
    if (time < fateUntil && !(w.phase === Phase.RoundEnd && w.phaseT > 90))
      return fate;
    // The verdict comes down together with the seal.
    if (w.phase === Phase.RoundEnd)
      return w.phaseT >= 66 ? roundLine(w, room, me) : "";
    return me >= 0 && !w.players[me]?.alive ? "Watching" : "";
  }

  function countAlive(w: World) {
    let n = 0;
    for (const p of w.players) if (p.active && p.alive) n++;
    return n;
  }

  function pickMusic(w: World): MusicState {
    if (w.phase === Phase.Fight) {
      const n = countAlive(w);
      if (n === 2 && startedWith > 2) return "clutch";
      if (startedWith === 2) {
        for (const p of w.players)
          if (p.active && p.alive && p.hp < 35) return "clutch";
      }
    }
    return "fight";
  }

  // ------------------------------------------------------------ frame

  function update(w: World, me: number, dt: number) {
    time += dt;
    duel = countAlive(w) <= 2;
    const m = pickMusic(w);
    if (m !== musicState) audio.music((musicState = m));
    audio.slowmo(w.phase === Phase.RoundEnd ? clamp(1 - w.ts, 0, 1) : 0);

    if (
      w.phase === Phase.RoundEnd &&
      !sealed &&
      sealAt >= 0 &&
      w.phaseT >= sealAt
    ) {
      sealed = true;
      const who = nameOf(room, w.winner);
      if (who) {
        const k = SEALS[who.seal]?.k ?? "勝";
        // In the corner of the painting, but always where the wide shot can see it.
        const f = frameOf(w.level);
        const shot = wide(w.level, r.width, r.height);
        const sx = Math.min(
          ARENA_W - 150,
          f.x1 - 120,
          shot.x + r.width / 2 / shot.zoom - 90,
        );
        r.seal(k, sx, Math.min(ARENA_H - 130, f.y1 - 120), 128, {
          rot: (hash(seed++) - 0.5) * 0.14,
        });
        sfx("stamp", sx, 1);
        shake(12);
      }
    }

    note(line(w, me));

    for (const p of w.players) {
      if (!p.active || !p.alive) continue;
      const s = p.slot;
      const g = s === me ? 1 : 0.6;
      const half = r.width / 2 / camera.cam.zoom;
      const o = {
        pan: clamp((p.x - camera.cam.x) / half, -1, 1) * 0.7,
        gain: g,
        rate: 1,
      };
      if (p.act === Act.Flame) audio.loop("flame", "fl" + s, true, o);
      if (p.act === Act.Paint) audio.loop("paint", "pa" + s, true, o);
      if (p.act === Act.Charge) {
        o.rate = 0.9 + p.charge * 0.35;
        audio.loop(
          p.weapon === W.Kaminari ? "thunder_charge" : "bow_draw",
          "ch" + s,
          true,
          o,
        );
      }
      if (p.onGround && !p.freeze && w.phase !== Phase.Intro) {
        stride[s]! += Math.abs(p.vx) * dt * w.ts;
        if (stride[s]! > 105) {
          stride[s] = 0;
          sfx("step", p.x, 0.22 * g);
        }
      }
      // The hurt leak.
      if (p.hp < 45 && w.phase !== Phase.Lobby) {
        drip[s]! += dt * w.ts * (1 + (45 - p.hp) / 14);
        if (drip[s]! > 0.42) {
          drip[s] = 0;
          const k = hash(seed++);
          r.splat({
            x: p.x + (k - 0.5) * 22,
            y: p.y + 20 + k * 26,
            r: 1.6 + k * 3.2,
            color: (PIGMENTS[s] ?? PIGMENTS[0]!).deep,
            ink: 0.8,
            dx: p.vx,
            dy: p.vy,
            spread: clamp(Math.hypot(p.vx, p.vy) / 1400, 0, 0.8),
            wet: 0.4,
            seed,
          });
        }
      }
    }
    for (const q of w.projectiles)
      if (q.kind === P.Bomb)
        audio.loop("bomb_fuse", "bo" + q.id, true, { gain: 0.5 });

    for (const s of slams) s.t += dt;
    slams = slams.filter((s) => s.t < s.write + s.hold + s.fade);
    for (const f of flicks) f.t += dt * clamp(w.ts * 1.6, 0.25, 1);
    flicks = flicks.filter((f) => f.t < f.dur);
  }

  function draw(w: World, me: number) {
    for (const f of flicks) {
      const k = f.t / f.dur;
      const head = Math.min(1, k * 2.4);
      const tail = clamp(k * 1.7 - 0.55, 0, 1);
      const n = 8;
      const cx = f.x + Math.cos(f.ang) * f.speed * f.t;
      const cy = f.y + Math.sin(f.ang) * f.speed * f.t;
      for (let i = 0; i < n; i++) {
        const u = tail + (head - tail) * (i / (n - 1));
        const a = f.ang + f.curve * u;
        pts[i * 4] = cx + Math.cos(a) * f.len * u;
        pts[i * 4 + 1] = cy + Math.sin(a) * f.len * u;
        pts[i * 4 + 2] =
          f.w *
          Math.sin(Math.PI * clamp(i / (n - 1), 0.06, 0.97)) *
          (1 - k * 0.6);
        pts[i * 4 + 3] = 0.75 - 0.6 * k;
      }
      r.draw({
        pts,
        n,
        color: f.color,
        seed: f.seed,
        fray: 0.8,
        layer: "front",
      });
    }

    if (me >= 0 && time < pointUntil) {
      const p = w.players[me];
      if (p?.active && p.alive) {
        // A small brushed arrowhead: this one is you.
        const bob = Math.sin(time * 5) * 5;
        const hx = p.x;
        const hy = p.y - 96 + bob;
        const c = PIGMENTS[me]!.hex;
        for (const s of [-1, 1]) {
          for (let i = 0; i < 5; i++) {
            const u = i / 4;
            pts[i * 4] = hx + s * 17 * (1 - u);
            pts[i * 4 + 1] = hy - 17 * (1 - u);
            pts[i * 4 + 2] = 4.6 - 2 * Math.abs(u - 0.3);
            pts[i * 4 + 3] = 0.9;
          }
          r.draw({ pts, n: 5, color: c, seed: 7 + s, layer: "front" });
        }
      }
    }

    for (const s of slams) {
      if (s.t < 0) continue;
      let { x, y } = s;
      if (s.screen) {
        x = camera.cam.x;
        y = camera.cam.y;
      } else if (s.follow >= 0) {
        const h = actors.anchor(s.follow, "head");
        x = h.x + 4;
        y = h.y - 74;
      }
      const progress = clamp(s.t / s.write, 0, 1);
      const out = clamp((s.t - s.write - s.hold) / s.fade, 0, 1);
      // Lands big and settles, like a hand coming down.
      const pop =
        1 + 0.22 * Math.pow(1 - clamp(s.t / (s.write + 0.06), 0, 1), 2);
      const size = s.size * pop;
      if (!s.screen && s.follow < 0) {
        // A word half off the screen says nothing.
        const hw = r.width / 2 / camera.cam.zoom - s.size * 0.56;
        const hh = r.height / 2 / camera.cam.zoom - s.size * 0.56;
        if (hw > 0) x = clamp(x, camera.cam.x - hw, camera.cam.x + hw);
        if (hh > 0) y = clamp(y, camera.cam.y - hh, camera.cam.y + hh);
      }
      const fit = s.screen
        ? Math.min(1, ((r.height / camera.cam.zoom) * 0.86) / s.size)
        : 1;
      r.glyph(s.ch, {
        x,
        y: y - s.rise * clamp(s.t / (s.write + s.hold + s.fade), 0, 1),
        size: size * fit,
        color: s.color,
        progress,
        weight: s.weight,
        alpha: 1 - out,
        dry: 0.2 + 0.7 * out,
        rot: s.rot,
        seed: s.seed,
        layer: "top",
      });
    }
  }
}
