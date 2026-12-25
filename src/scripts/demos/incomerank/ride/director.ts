/**
 * director.ts: what happens next. It takes what somebody does (begin, guess, pull themselves
 * up or down) and a clock, and says where the eye is, who it is resting with and what there
 * is to draw. No canvas and no page in here, so a test can run a whole evening in a few
 * milliseconds.
 */
import { below } from "../lib/crowd";
import { ASIDE, BEYOND, FACE, N, R, world } from "./world";
import {
  AWAY,
  EYE,
  LANTERN,
  REST,
  TURN,
  among,
  lg1,
  MEET,
  MOON,
  MOON_AT,
  MOON_R,
  NAMES,
  clamp,
  curve,
  fovOf,
  grass,
  guessing,
  here,
  leave,
  mix,
  rad,
  rest,
  restPitch,
  restYaw,
  rush,
  snap,
  step,
  stopsFrom,
  top,
  type By,
  type Moment,
  type Pose,
  type Shot,
  type Stop,
} from "./path";
import type { Turn } from "./frame";
import { PEOPLE } from "./cast";
import type { Solo, View } from "./render";

export type { Moment } from "./path";
/** `up` is the snap, whichever way it goes. `visit` is anywhere they pulled themselves to */
export type Phase =
  "grass" | "guess" | "up" | "here" | "visit" | "away" | "top";

/** a dollar is a metre, so nobody hangs lower than a cent or further out than light gets in an hour */
const sane = (daily: number) =>
  Number.isFinite(daily) ? clamp(daily, 0.01, 1e12) : 0.01;
/** lamps take this long to come on, one by one */
const LAMPS = 3.1;
const NONE = { h: 0, pitch: 0, yaw: 0, fov: 0, eye: 0, back: 0, x: 0, z: 0 };
const darkAt = curve([
  [0, 0],
  [1.05, 0],
  [1.35, 0.05],
  [2.3, 0.27],
  [3, 0.47],
  [3.9, 0.72],
  [4.7, 0.93],
  [5.05, 1],
]);
const thinAt = curve([
  [0, 1],
  [1, 1],
  [1.4, 0.86],
  [2.3, 0.56],
  [3, 0.3],
  [3.9, 0.12],
  [4.7, 0.05],
]);
/** and when you come up past them. This is seconds until you are level, and how many metres over you they are then: quick, then slow enough to see what it is, for a second */
const OVER_YOU = (x: number) => 0.9 + 5 * x + 24 * Math.max(0, x - 1.05) ** 2;
/** whoever you could meet among the last ten thousand, in the order tail.ts has them */
const KNOWN = [...NAMES, ...MEET].map((s) => s.daily);
/** a hand, and a rubber band: how much of what's left of the way they go in a second */
const HAND = 15,
  BAND = 4.6;

/** somebody going by, and where the middle of them is from your eyes */
export type Passing = Solo & { by: By; mid: [number, number, number] };

export class Director {
  daily = 1;
  guess = 3.8;
  phase: Phase = "grass";
  phaseT = 0;
  waiting = false;
  begun = false;
  /** seconds since the evening started, whatever is on */
  life = 0;
  h = 0;
  speed = 0;
  stop: Stop | null = null;
  /** goes up by one whenever the picture jumps instead of moving, so whoever draws can fade across it */
  cuts = 0;
  /** what happened since it was last asked */
  happened: { what: Moment; daily: number }[] = [];
  /** taller than it is wide: a phone held upright */
  tall = false;
  /** the lamps are out. It never gets warm again after that */
  cold = false;
  met: ({ id: number; stop?: Stop; warm: number; on: boolean } & Turn) | null =
    null;

  private shot: Shot = grass();
  private t = 0;
  private fired = 0;
  private then: (() => void) | null = null;
  private off = { ...NONE };
  private eased = 0;
  private lit = 0;
  private litSeen = false;
  private lantern = { h: 0.55, on: 0 };
  private me = 0;
  private fly = { v: 0, goal: 0, rate: HAND, back: false };
  private queue: Stop[] = [];
  private stops: Stop[];
  private goalStop: Stop | null = null;
  private look = [0, 0];
  private want = [0, 0];
  private touched = 99;

  constructor(
    last: { daily: number; id: number; tone: number },
    private calm = false,
  ) {
    this.stops = stopsFrom(last);
  }

  /* ── what somebody can do ── */

  begin(daily: number) {
    this.daily = sane(daily);
    this.begun = true;
    this.h = 0;
    this.speed = 0;
    this.stop = this.goalStop = null;
    this.queue = [];
    this.met = null;
    this.cold = false;
    this.lantern = { h: 0.55, on: 0 };
    this.me = 0;
    this.look = [0, 0];
    this.want = [0, 0];
    this.enter("grass", grass(), () => this.ask(), this.phase !== "grass");
  }
  /** the phone was turned round. An upright picture looks somewhere a little different, so the eyes come round to it */
  turned(tall: boolean) {
    if (tall === this.tall) return;
    const was = this.pose();
    this.tall = tall;
    if (!this.begun || this.calm) return;
    this.shot = { ...this.shot, ease: Math.max(this.shot.ease, 1.1) };
    this.offset(was);
    this.eased = 0;
  }
  hang(daily: number) {
    if (this.phase === "grass" || this.phase === "guess")
      this.guess = sane(daily);
    if (this.calm && this.phase === "guess") {
      this.lantern.h = this.guess;
      this.h = this.pose().h;
    }
  }
  /** that's where they say they are. Now they find out */
  letGo() {
    if (!this.begun || (this.phase !== "guess" && this.phase !== "grass"))
      return;
    this.say("letGo", this.guess);
    this.lantern = { h: this.guess, on: 1 };
    this.look = [0, 0];
    this.want = [0, 0];
    if (this.calm) {
      this.freeze();
      this.arrive();
    } else
      this.enter(
        "up",
        snap(this.guess, this.daily),
        () => this.arrive(),
        false,
      );
  }
  skip() {
    if (!this.begun) return;
    if (this.calm) return this.advance();
    if (this.phase === "grass") this.ask();
    else if (this.phase === "guess") this.letGo();
    else if (this.phase === "here") {
      if (this.t < TURN) this.jump(TURN);
      else if (this.t < REST) this.jump(REST);
    } else if (this.phase === "visit") {
      if (!this.waiting) this.land(true);
    } else if (this.phase === "away") this.peak(true);
    else if (this.phase === "top" && !this.waiting)
      this.jump(this.shot.marks[0].t);
  }
  /** all the way to the last one, by itself */
  keepGoing() {
    if (this.calm) return this.advance();
    if (this.phase === "here" || this.phase === "visit") this.go();
  }
  /** whoever has a name and hangs so near to a height that going there may as well be going to see them */
  private beside(m: number) {
    const off = (q: Stop) => Math.abs(Math.log(m / q.daily)),
      s = this.stops.reduce((a, b) => (off(b) < off(a) ? b : a));
    return off(s) < 0.09 ? s : undefined;
  }
  /** up or down to any height, as fast as the hand that does it */
  pull(daily: number) {
    if (this.phase === "grass" || this.phase === "guess" || this.phase === "up")
      return;
    const s = this.beside(sane(daily));
    this.trip(s ? s.daily + s.over - EYE : sane(daily), HAND, false, s);
  }
  /** they let go, and it takes them back to their own */
  home() {
    if (this.phase === "visit" || this.phase === "away" || this.phase === "top")
      this.trip(this.daily, BAND, true);
  }
  private trip(goal: number, rate: number, back: boolean, s?: Stop) {
    if (!this.begun) return;
    if (this.phase !== "visit") {
      this.queue = [];
      this.enter(
        "visit",
        {
          len: Infinity,
          ease: 0.9,
          marks: [],
          still: 0,
          at: (_, tall) => ({
            h: this.h,
            eye: EYE,
            pitch: restPitch(this.h, tall),
            yaw: restYaw(this.h, tall),
            fov: 60 * rad,
            back: 0,
          }),
        },
        null,
        false,
      );
    }
    this.fly = { ...this.fly, goal, rate, back };
    this.waiting = false;
    if (this.goalStop !== (s ?? null)) {
      this.goalStop = s ?? null;
      this.stop = null;
    }
    if (this.calm) this.land(true);
  }
  /** fractions of the picture's width and height */
  turn(x: number, y: number) {
    this.want[0] += x * 2.2;
    this.want[1] = clamp(this.want[1] + y * 1.6, -2.2, 2.2);
    this.touched = 0;
    if (this.calm) this.look = [...this.want];
  }

  /* ── the order of the evening ── */

  private say(what: Moment, daily: number) {
    this.happened.push({ what, daily });
  }
  private freeze() {
    this.cold = true;
    this.say("cold", this.daily);
  }
  private mark(m: { what: Moment; daily: number }) {
    if (m.what === "cold") return this.freeze();
    this.say(m.what, m.daily);
    if (m.what === "other" || m.what === "top") this.waiting = true;
  }
  private enter(
    phase: Phase,
    shot: Shot,
    then: (() => void) | null,
    cut: boolean,
    at = 0,
  ) {
    const was = this.pose();
    this.shot = shot;
    this.then = then;
    this.fired = 0;
    this.t = this.calm ? shot.still : at;
    this.waiting = this.calm;
    if (phase !== this.phase) {
      this.phase = phase;
      this.phaseT = 0;
    }
    if (cut || this.calm) {
      this.cuts++;
      this.off = { ...NONE };
    } else this.offset(was);
    this.eased = 0;
    if (this.calm)
      while (
        this.fired < shot.marks.length &&
        shot.marks[this.fired].t <= this.t
      )
        this.mark(shot.marks[this.fired++]);
    if (this.calm) this.waiting = true;
    this.h = this.pose().h;
  }
  private offset(was: Pose) {
    const p = this.shot.at(this.t, this.tall),
      h = lg1(was.h) - lg1(p.h),
      yaw = was.yaw - p.yaw;
    this.off = {
      h: Math.abs(h) > 1e-6 ? h : 0,
      pitch: was.pitch - p.pitch,
      yaw: yaw - Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI,
      fov: was.fov - p.fov,
      eye: was.eye - p.eye,
      back: was.back - p.back,
      x: 0,
      z: 0,
    };
  }
  /** on to a later second of the same shot, round to it and not straight there */
  private jump(t: number) {
    const was = this.pose(),
      ease = this.shot.ease;
    this.t = Math.max(this.t, t);
    this.shot = { ...this.shot, ease: Math.max(ease, 1.1) };
    this.offset(was);
    this.eased = 0;
  }

  private ask() {
    this.enter(
      "guess",
      guessing(() => this.lantern.h),
      null,
      false,
    );
    if (this.calm) {
      this.lantern = { h: this.guess, on: 1 };
      this.h = this.pose().h;
    }
  }
  private arrive() {
    this.stop = null;
    this.enter("here", here(this.daily), null, false);
  }
  private go() {
    const eye = this.h + EYE;
    this.say("goOn", this.daily);
    this.queue = this.stops.filter((s) => s.daily > eye * 1.02);
    if (!this.queue.length) return this.peak(false, this.stop);
    this.stop = null;
    if (this.h < AWAY * 0.6)
      this.enter("away", leave(this.h), () => this.rush(), false);
    else if (this.calm) this.advance(true);
    else this.rush();
  }
  /** all of it in one go, to the last one there is */
  private rush() {
    this.enter("away", rush(this.h, this.queue), () => this.peak(), false);
  }
  /** beside the last one of all, or wherever you are if that is higher */
  private peak(
    cut = false,
    at: Stop | null = this.queue[this.queue.length - 1] ?? this.stop,
  ) {
    this.queue = [];
    if (at) this.h = at.daily + at.over - EYE;
    this.stop = at && { ...at };
    this.enter("top", top(this.h, at?.daily ?? this.daily), null, cut);
  }
  /** where a hand has got to */
  private land(cut: boolean) {
    this.h = this.fly.goal;
    this.fly.v = 0;
    if (cut) this.cuts++;
    if (this.fly.back) {
      this.enter(
        "here",
        { ...here(this.daily), marks: [], ease: 1.2 },
        null,
        false,
        REST + 3,
      );
      if (this.calm) this.t = REST + 3;
      this.waiting = true;
      return;
    }
    if (!this.waiting && this.goalStop && this.stop !== this.goalStop) {
      this.stop = this.goalStop;
      this.say(this.stop.kind, this.stop.daily);
    }
    this.waiting = true;
  }
  /** with less motion everything is a still, and this is the next one */
  private advance(on = this.phase === "away") {
    if (on) {
      const s = this.queue.length > 1 ? this.queue.shift()! : null;
      if (s) {
        this.stop = s;
        this.enter("away", s.kind === "last" ? among() : rest(s), null, true);
      } else this.peak(true);
    } else if (this.phase === "grass") this.ask();
    else if (this.phase === "guess") this.letGo();
    else if (this.phase === "here" && this.t < REST && this.shot.marks.length) {
      this.t = this.t < TURN ? TURN + 3 : REST + 3;
      this.cuts++;
      while (this.shot.marks[this.fired]?.t <= this.t)
        this.mark(this.shot.marks[this.fired++]);
    } else if (this.phase === "here" || this.phase === "visit") this.go();
  }

  /* ── the clock ── */

  /** nothing moves: not them, not the grass, not a flame */
  private get held() {
    return this.phase === "up" && !this.cold;
  }
  /** `dusk`: 0 paper, 1 evening */
  step(dt: number, dusk = 1) {
    if (dusk > 0.55) {
      if (!this.litSeen) {
        this.litSeen = true;
        this.say("lit", this.daily);
      }
      this.lit = this.calm ? LAMPS : this.lit + dt;
    } else if (dusk <= 0) {
      this.lit = 0;
      this.litSeen = false;
    }
    if (!this.calm && !this.held) this.life += dt;
    this.touched += dt;
    this.gaze(dt);
    if (this.met) {
      this.met.warm +=
        ((this.met.on ? 1 : 0) - this.met.warm) *
        (this.calm ? 1 : 1 - Math.exp(-dt * 4));
      if (!this.met.on && this.met.warm < 0.01) this.met = null;
    }
    if (this.calm) {
      this.glide(dt);
      return;
    }
    if (!this.begun) return;
    const from = this.h;
    this.phaseT += dt;
    this.eased += dt;
    // once they have started looking about, the picture stops steering
    if (!(
      this.phase === "here" &&
      this.t > REST &&
      this.touched < this.phaseT - REST
    ))
      this.t += dt;
    if (this.phase === "grass")
      this.t = Math.min(
        this.t,
        this.lit > 1.6 ? Infinity : this.shot.len - 0.01,
      );
    if (this.phase === "guess" && this.phaseT > 1.2) this.waiting = true;
    this.glide(dt);
    if (this.phase === "visit" && !this.waiting) this.flyOn(dt);
    while (
      this.fired < this.shot.marks.length &&
      this.t >= this.shot.marks[this.fired].t
    )
      this.mark(this.shot.marks[this.fired++]);
    this.h = this.pose().h;
    if (dt > 0) this.speed = (lg1(this.h) - lg1(from)) / dt;
    if (this.t >= this.shot.len && this.then) {
      const next = this.then;
      this.then = null;
      next();
    }
  }
  /** things that follow other things */
  private glide(dt: number) {
    const k = (rate: number) => (this.calm ? 1 : 1 - Math.exp(-dt * rate)),
      asked = this.phase !== "grass",
      gone = this.phase === "away" || this.phase === "top";
    // it takes them up gently, and after that it is as quick as they are
    if (this.phase === "guess" || this.calm)
      this.lantern.h =
        Math.exp(
          mix(
            Math.log(this.lantern.h + 0.6),
            Math.log(this.guess + 0.6),
            k(mix(1.9, 13, step(1.2, 3, this.phaseT))),
          ),
        ) - 0.6;
    this.lantern.on +=
      ((asked && !gone ? 1 : 0) - this.lantern.on) * k(gone ? 1.6 : 2.6);
    const shoes =
      this.phase === "up" ||
      this.phase === "here" ||
      this.phase === "visit" ||
      (gone && !this.calm && this.phaseT < 0.7 && this.me > 0.2)
        ? this.feet
        : 0;
    this.me += (shoes - this.me) * k(this.phase === "up" ? 30 : 3.5);
    if (!shoes && this.me < 0.01) this.me = 0;
  }
  /** are your feet off the grass? They are there or they aren't by the time you stop, however low that is */
  private get feet() {
    const to = this.phase === "visit" ? this.fly.goal : this.daily;
    return to < 0.2
      ? 0
      : step(Math.min(0.15, to * 0.3), Math.min(0.6, to * 0.95), this.h);
  }
  /** how far your legs are out of the way: down past them is the picture, up isn't */
  private get tuck() {
    return this.phase === "here"
      ? 0.24 * step(TURN, TURN + 1.6, this.t)
      : this.phase === "visit"
        ? 0.24 + 0.76 * step(1.7, 2.6, lg1(this.h))
        : 0;
  }
  /** where they are looking, on top of where the picture looks */
  private gaze(dt: number) {
    const stay =
      this.phase === "here" || this.phase === "visit" || this.phase === "top";
    if (!stay && this.touched > 1.1) {
      const w = Math.round(this.want[0] / (2 * Math.PI)) * 2 * Math.PI;
      this.want[0] -= w;
      this.look[0] -= w;
      const f = Math.exp(-dt * 1.6);
      this.want[0] *= f;
      this.want[1] *= f;
    }
    const k = 1 - Math.exp(-dt * 14);
    for (const i of [0, 1]) this.look[i] += (this.want[i] - this.look[i]) * k;
  }
  /** to wherever the hand is, by powers, because the way there goes by powers: a metre near the grass counts as much as a thousand kilometres do later */
  private flyOn(dt: number) {
    const f = this.fly,
      was = this.h,
      a = Math.log(1 + this.h),
      b = Math.log(1 + f.goal),
      n = b + (a - b) * Math.exp(-dt * f.rate);
    this.h = Math.max(0, Math.exp(n) - 1);
    f.v = dt > 0 ? (this.h - was) / dt : 0;
    if (Math.abs(n - b) < 0.002) this.land(false);
  }

  /* ── what it looks like ── */

  pose(): Pose {
    const p = this.shot.at(this.t, this.tall),
      k = this.shot.ease ? 1 - step(0, this.shot.ease, this.eased) : 0,
      o = this.off;
    return k > 0
      ? {
          h: o.h ? Math.max(0, 10 ** (lg1(p.h) + o.h * k) - 1) : p.h,
          pitch: p.pitch + o.pitch * k,
          yaw: p.yaw + o.yaw * k,
          fov: p.fov + o.fov * k,
          eye: p.eye + o.eye * k,
          back: p.back + o.back * k,
        }
      : p;
  }
  /**
   * You go past them at the height they really are, and at the moment you are there. How fast they come up at you is the one thing
   * that isn't so: a million metres a second is nothing to see, and this is as fast as an eye can still tell a guitar from a ball.
   */
  passing(): Passing[] {
    const list: Passing[] = [];
    for (const by of this.shot.by ?? []) {
      const { stop, side, over } = by,
        late = this.t - by.t,
        { round } = PEOPLE[stop.char],
        a = BEYOND + side * (!this.tall ? 1 : side > 0 ? 0.24 : 0.42),
        sa = Math.sin(a),
        ca = Math.cos(a),
        one = {
          char: stop.char,
          tone: stop.tone,
          seed: stop.seed,
          id: stop.id,
          by,
        };
      // they hang the way everybody does, only leaning over a little, to look at you
      if (late < -1.95 || late > 0.1) continue;
      const d = OVER_YOU(-late),
        r = 1.1 + 0.85 * round.r,
        lean = 0.62,
        up = [-sa * Math.sin(lean), Math.cos(lean), -ca * Math.sin(lean)];
      list.push({
        ...one,
        mid: [sa * r, d, ca * r],
        rel: [
          sa * r - up[0] * round.y,
          d - up[1] * round.y,
          ca * r - up[2] * round.y,
        ],
        up,
        yaw:
          a +
          Math.PI +
          (stop.kind === "name" ? stop.yaw - BEYOND - Math.PI : 0) +
          over * (late + 0.6),
        fade: step(-1.95, -1.6, late),
      });
    }
    return list;
  }
  /** metres up since a moment ago: what an eye sees of something going by is a line */
  private get rise() {
    const q = 1 / 45;
    return this.calm
      ? 0
      : this.phase === "visit"
        ? this.fly.v * q
        : this.shot.by
          ? this.h - this.shot.at(Math.max(0, this.t - q), this.tall).h
          : 0;
  }
  /** figures within 2.3% of this height either way: how many are near enough to hear */
  get near() {
    const h = Math.max(1, this.h);
    return (
      N * (below(world.cdfNom, h * 1.0233) - below(world.cdfNom, h * 0.9772))
    );
  }

  view(aspect: number, dusk = 1): View {
    this.tall = aspect < 0.8;
    const p = this.pose(),
      gone = this.phase === "away" || this.phase === "top";
    return picture(
      {
        ...p,
        pitch: p.pitch + this.look[1],
        yaw: p.yaw + this.look[0],
        roll:
          gone || this.phase === "up"
            ? 0
            : 0.012 *
              Math.sin(this.life * 0.5) *
              (this.phase === "here" ? step(0.6, 3, this.t) : 1),
      },
      {
        aspect,
        time: this.life,
        daily: this.daily,
        stops: this.shot.by
          ? this.stops.filter(
              (s) =>
                !this.shot.by!.some(
                  (b) =>
                    b.stop.daily === s.daily ||
                    (b.stop.kind === "last" && s.kind === "last"),
                ),
            )
          : this.stops,
        by: this.passing(),
        rise: this.rise,
        dusk,
        cold: this.cold,
        lit: clamp(this.lit / LAMPS),
        me: this.me,
        tuck: this.tuck,
        lantern:
          this.lantern.on > 0.01
            ? { h: this.lantern.h, lit: this.lantern.on }
            : null,
        you:
          this.begun && this.cold && this.phase !== "up"
            ? step(2.5, 9, Math.abs(p.h - this.daily))
            : 0,
        met: this.met,
      },
    );
  }
}

export interface Seen {
  aspect: number;
  time: number;
  daily: number;
  stops: Stop[];
  by?: Passing[];
  rise?: number;
  dusk: number;
  cold?: boolean;
  lit: number;
  me: number;
  tuck: number;
  lantern: { h: number; lit: number } | null;
  you: number;
  met: View["met"];
}
/** the moon keeps moving, too: from beyond it, it is this much to the side of everybody, or their light would be in front of it. How high it is never changes */
const BESIDE = 0.12;
/** a pose and what is about, as something to draw */
export function picture(p: Pose & { roll?: number }, o: Seen): View {
  const eye = p.h + p.eye,
    lg = Math.log10(Math.max(1, eye)),
    tall = o.aspect < 0.8,
    sy = Math.sin(BEYOND),
    cy = Math.cos(BEYOND),
    x = -Math.sin(FACE) * p.back,
    z = -Math.cos(FACE) * p.back;
  const solos: Solo[] = [...(o.by ?? [])],
    known = KNOWN.map(() => 1),
    seen = (daily: number, how: number) => {
      const k = KNOWN.findIndex((q) => Math.abs(q / daily - 1) < 1e-3);
      if (k >= 0) known[k] = 1 - how;
    };
  let moon: View["moon"] = null;
  for (const s of o.by ?? []) seen(s.by.stop.daily, s.fade ?? 1);
  for (const s of o.stops) {
    const d = s.daily - eye;
    if (s.kind !== "moon" && Math.abs(d) < 4000) {
      seen(s.daily, 1);
      solos.push({
        rel: [sy * ASIDE - x, d, cy * ASIDE - z],
        char: s.char,
        tone: s.tone,
        seed: s.seed,
        id: s.id,
        yaw: s.yaw,
      });
    }
  }
  const alone = step(2.9, 3.6, lg),
    ma = MOON_AT[0],
    mb = MOON_AT[1] - BESIDE * Math.max(0, eye - MOON - 4e7);
  if (eye > 2e6) {
    const m = [sy * ma - cy * mb, MOON - eye, cy * ma + sy * mb],
      l = Math.hypot(...m);
    moon = {
      dir: [m[0] / l, m[1] / l, m[2] / l],
      sin: Math.max(0.003, Math.min(0.999, MOON_R / l)),
    };
  }
  return {
    time: o.time,
    h: eye,
    x,
    z,
    yaw: p.yaw,
    pitch: clamp(p.pitch, -1.55, 1.5),
    roll: p.roll ?? 0,
    fov: fovOf(p.fov, tall),
    answer: null,
    ...(alone > 0 && { tail: { on: alone, known, rise: o.rise ?? 0 } }),
    dark: darkAt(lg),
    thin: thinAt(lg),
    exposure: o.cold
      ? mix(1.0, 1.7, step(1.8, 3.2, lg))
      : mix(1.0, 1.3, step(1.2, 3.2, lg)),
    cold: o.cold ? 1 : 0,
    fade: 0,
    dusk: o.dusk,
    lit: o.lit,
    me: o.me,
    tuck: o.tuck,
    spark: step(3.9, 4.6, lg),
    guess: o.lantern?.h ?? null,
    guessAt: LANTERN,
    guessLit: o.lantern?.lit ?? 0,
    solos,
    you: o.you > 0 ? [0, R + o.daily + 0.9, 0] : null,
    youLit: o.you,
    moon,
    hold: [],
    from: 0,
    met: o.met,
    hello: null,
    hand: null,
  };
}
/** the three pictures the card can have, with nothing on them that says what anybody makes. The grass is before the lamps go out, the other two are after */
export function portrait(
  shot: "down" | "grass" | "ball",
  daily: number,
  aspect: number,
  stops: Stop[],
): View {
  const H = sane(daily),
    tall = aspect < 0.8,
    o: Seen = {
      aspect,
      time: 40,
      daily: H,
      stops,
      dusk: 1,
      cold: shot !== "grass",
      lit: 1,
      me: 0,
      tuck: 0,
      lantern: null,
      you: 0,
      met: null,
    };
  if (shot === "grass") return picture(grass().at(2.6, tall), o);
  if (shot === "down") {
    const s = here(H);
    return picture(s.at(s.still, tall), { ...o, me: 1 });
  }
  const wide = Math.min(1, aspect),
    h = R / Math.sin(Math.atan(Math.tan(27 * rad) * wide)) / 0.86 - R; // far enough for the whole ball
  return picture(
    {
      h,
      eye: 0,
      pitch: -84 * rad,
      yaw: BEYOND,
      fov: (54 * rad) / (tall ? 1.29 : 1),
      back: 0,
    },
    { ...o, you: 1 },
  );
}

/** the evening the way it goes if nobody dawdles, `t` seconds in: for looking at any moment of it */
export function rehearse(o: {
  last: { daily: number; id: number; tone: number };
  daily: number;
  guess: number;
  t: number;
  tall?: boolean;
  calm?: boolean;
}) {
  const d = new Director(o.last, o.calm);
  d.tall = !!o.tall;
  d.begin(o.daily);
  d.hang(o.guess);
  const log: { t: number; what: Moment; daily: number }[] = [];
  let t = 0;
  for (; t < o.t; t += 1 / 60) {
    d.step(Math.min(1 / 60, o.t - t));
    for (const m of d.happened.splice(0)) log.push({ t, ...m });
    if (d.phase === "guess" && d.phaseT > 3.4) d.letGo();
    else if (d.phase === "here" && d.waiting && d.phaseT > REST + 4)
      d.keepGoing();
    else if (d.phase === "top" && d.waiting && d.phaseT > 7) d.home();
  }
  return { d, log };
}
