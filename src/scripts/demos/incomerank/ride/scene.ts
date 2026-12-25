/**
 * scene.ts: a canvas, a clock, and hands. The director decides what happens, the renderer
 * draws it, and this tells the page about it. It writes no words and touches nothing on
 * the page but the canvas.
 */
import { BEYOND, ASIDE, R, who, type Crowd } from "./world";
import {
  Director,
  portrait,
  rehearse,
  type Moment,
  type Phase,
} from "./director";
import { turnOf, turnTo } from "./frame";
import { clamp, MOON, stopsFrom, type Stop } from "./path";
import type { Renderer, View } from "./render";
import { breath } from "./gently";
import type { Unpacked } from "./unpack";

export type { Moment, Phase } from "./director";
/** css pixels in the canvas, and metres away. Null when it isn't in the picture */
export type Spot = { x: number; y: number; d: number } | null;
export interface Now {
  phase: Phase;
  /** seconds into this phase */
  t: number;
  /** your height in metres, which is dollars a day; and factors of ten a second */
  h: number;
  speed: number;
  /** -1 straight down to 1 straight up; and figures within reach of you */
  look: number;
  near: number;
  /** it has nothing left to do until somebody touches it */
  waiting: boolean;
  /** who it is resting at, going away */
  stop: { kind: "last" | "name" | "moon"; name?: string; daily: number } | null;
  /** the lamps are out: they have been shown where they are */
  cold: boolean;
  /** for putting words next to things. `met` is whoever `meet` found last, and `by` is whoever you are going past just now, for as long as there is time to read something about them */
  at: {
    lantern: Spot;
    you: Spot;
    everyone: Spot;
    moon: Spot;
    stop: Spot;
    met: Spot;
    by: { name: string; daily: number; at: Spot }[];
  };
}
export interface Person {
  people: number;
  daily: number;
  iso?: string;
  country?: string;
  at: Spot;
}
export interface Options {
  /** less motion: every move is a cut, and `now.waiting` after each */
  calm?: boolean;
  /** 0 paper, 1 evening: what the page wants the sky to be while it comes on. Under 0 nobody can see it yet, so nothing is drawn and it only gets ready */
  dusk?: () => number;
  onProgress?: (done: number) => void;
  onFrame?: (now: Now) => void;
  onMoment?: (m: Moment, daily: number) => void;
  /** the browser took the GPU away (true), and gave it back (false). The canvas is black in between, and the evening goes on from where it was */
  onLost?: (gone: boolean) => void;
}
export interface Ride {
  readonly now: Now;
  /** from the grass, for somebody who makes this. Any number of times */
  begin(daily: number): void;
  /** where the guess hangs. Any time before letGo */
  lantern(daily: number): void;
  /** the guess is made. Everything stops, and then you are where you really are */
  letGo(): void;
  /** to the end of whatever is moving: grass to guess, guess to where you are, and on */
  skip(): void;
  /** from wherever you are up to the last one of all */
  keepGoing(): void;
  /** to another height, as fast as a hand asks for it. It can be told somewhere else on the way */
  pull(daily: number): void;
  /** and when the hand lets go: back to your own */
  home(): void;
  /** look around, css pixels of drag */
  turn(dx: number, dy: number): void;
  /** touch somebody, css pixels in the canvas */
  meet(x: number, y: number): Person | null;
  still(o: {
    daily: number;
    w: number;
    h: number;
    shot: "down" | "grass" | "ball";
  }): Promise<HTMLCanvasElement>;
  pause(): void;
  resume(): void;
  close(): void;
}

/** what goes by is worth a word from this near, metres */
const WORDS = 9;
/** more pixels than this and a laptop has to work for it */
const MOST = 3.4e6;
const nobody = (): Now => ({
  phase: "grass",
  t: 0,
  h: 0,
  speed: 0,
  look: 0,
  near: 0,
  waiting: false,
  stop: null,
  cold: false,
  at: {
    lantern: null,
    you: null,
    everyone: null,
    moon: null,
    stop: null,
    met: null,
    by: [],
  },
});

/**
 * What to leave out when a picture takes too long, from nothing (0) to all that can go (1), on a screen with k pixels to
 * each of the page's. First everybody a little further off gets coarser, which hardly shows. Only then are fewer pixels worked
 * out, and never so few that somebody's outline comes apart: about one to each of the page's. After that it is detail again.
 */
export function lessOf(
  ease: number,
  k: number,
): { sharp: number; detail: number } {
  const e = clamp(ease),
    floor = Math.min(1, Math.max(0.6, 0.9 / k));
  return {
    sharp: 1 - (1 - floor) * clamp((e - 0.45) / 0.35),
    detail: 1 - 0.5 * clamp(e / 0.45) - 0.2 * clamp((e - 0.8) / 0.2),
  };
}
/** the most time that can go by between two pictures. It is the clock's, not the picture's: when pictures are slow the evening isn't */
const LEAP = 0.2;
/** longer than this between two and nobody was looking: the tab was away, and the evening waited for them */
const NAP = 1000;

export class Scene implements Ride {
  now: Now = nobody();
  private d: Director;
  private last: { daily: number; id: number; tone: number };
  private view!: View;
  private w = 1;
  private h = 1;
  private ease = 0;
  private least = 0;
  private tried = false;
  private ms = 16;
  private ran = 0;
  private raf = 0;
  private then = 0;
  private closed = false;
  private dirty = true;
  private cuts = 0;
  private fade = 0;
  private dusk = -1;
  private papered = false;
  private seen = true;
  private sips: Generator<unknown>[] = [];
  private watch: ResizeObserver | null = null;

  /** it was running when the GPU went away, or somebody asked for it since; and how many times it has gone */
  private wanted = false;
  private gone = false;
  private losses = 0;
  private looks: Unpacked[];

  constructor(
    private canvas: HTMLCanvasElement,
    readonly rd: Renderer,
    readonly crowd: Crowd,
    private o: Options = {},
    people?: Unpacked,
  ) {
    this.looks = people ? [people] : [];
    if (people) this.sips.push(rd.portraits(people));
    canvas.addEventListener?.("webglcontextlost", this.onGone);
    canvas.addEventListener?.("webglcontextrestored", this.onBack);
    this.last = lastOf(crowd);
    this.d = new Director(this.last, o.calm);
    this.measure();
    if (typeof ResizeObserver !== "undefined") {
      this.watch = new ResizeObserver(() => {
        this.measure();
        this.dirty = true;
      });
      this.watch.observe(canvas);
    }
  }

  begin(daily: number) {
    this.d.begin(daily);
    this.touch();
  }
  lantern(daily: number) {
    this.d.hang(daily);
    this.touch();
  }
  letGo() {
    this.d.letGo();
    this.touch();
  }
  skip() {
    this.d.skip();
    this.touch();
  }
  keepGoing() {
    this.d.keepGoing();
    this.touch();
  }
  pull(daily: number) {
    this.d.pull(daily);
    this.touch();
  }
  home() {
    this.d.home();
    this.touch();
  }
  turn(dx: number, dy: number) {
    this.d.turn(-dx / this.w, dy / this.h);
    this.touch();
  }

  meet(x: number, y: number): Person | null {
    if (this.closed || !this.view) return null;
    const { rd, crowd: c } = this,
      X = x / this.w,
      Y = y / this.h,
      asp = this.w / this.h,
      least = 22 / this.h;
    let best = -1,
      bd = Infinity;
    const near = (p: { x: number; y: number; d: number } | null) => {
      if (!p) return Infinity;
      const d = Math.hypot((p.x - X) * asp, p.y - Y),
        r = Math.max(least, 0.42 / p.d / rd.cam.ty / 2);
      return d < r ? d / r + p.d * 0.004 : Infinity;
    };
    for (const s of rd.shown) {
      const d = near(
        rd.where([
          c.pos[s.id * 3],
          c.pos[s.id * 3 + 1] + 0.6,
          c.pos[s.id * 3 + 2],
        ]),
      );
      if (d < bd) {
        bd = d;
        best = s.id;
      }
    }
    let stop: Stop | null = null;
    for (const s of stopsFrom(this.last))
      if (s.kind !== "moon" && Math.abs(s.daily - this.view.h) < 200) {
        const d = near(rd.whereRel(this.beside(s)));
        if (d < bd) {
          bd = d;
          stop = s;
        }
      }
    if (stop) {
      const r = this.beside(stop),
        c = Math.cos(stop.yaw),
        n = Math.sin(stop.yaw);
      this.d.met = {
        id: stop.id,
        stop,
        ...turnTo(
          stop.char,
          [n * r[2] - c * r[0], 0.6 - r[1], -n * r[0] - c * r[2]],
          false,
        ),
        warm: 0,
        on: true,
      };
      this.touch();
      return { people: 1, daily: stop.daily, at: this.now.at.met };
    }
    if (best < 0) {
      if (this.d.met) this.d.met.on = false;
      this.touch();
      return null;
    }
    const at = (o: number) => [
        c.pos[o * 3],
        c.pos[o * 3 + 1],
        c.pos[o * 3 + 2],
      ],
      me = at(best),
      beside = rd.shown.some(
        (s) =>
          s.id !== best &&
          Math.hypot(...at(s.id).map((q, i) => q - me[i])) < 1.5,
      );
    this.d.met = {
      id: best,
      ...turnOf(c, best, rd.cam.p, beside),
      warm: 0,
      on: true,
    };
    this.touch();
    const daily = c.income[best],
      k = daily < 300 ? who.countries[c.country(best)] : null; // the mix above $300 a day isn't good enough to name a country from
    return {
      people: 10_000,
      daily,
      ...(k && { iso: k.iso, country: k.name }),
      at: this.now.at.met,
    };
  }
  async still(o: {
    daily: number;
    w: number;
    h: number;
    shot: "down" | "grass" | "ball";
  }) {
    if (this.closed || this.gone || this.rd.lost)
      throw new Error("there is nothing to draw it with just now");
    const w = Math.max(1, Math.round(o.w)),
      h = Math.max(1, Math.round(o.h)),
      px = this.rd.still(
        portrait(o.shot, o.daily, w / h, stopsFrom(this.last)),
        w,
        h,
      );
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    if (!g) throw new Error("no 2d canvas");
    const d = g.createImageData(w, h);
    d.data.set(px);
    g.putImageData(d, 0, 0);
    return c;
  }

  pause() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.then = 0;
    this.wanted = false;
  }
  resume() {
    if (this.closed) return;
    this.wanted = true;
    if (!this.raf && !this.gone) {
      this.dirty = true;
      this.raf = requestAnimationFrame(this.frame);
    }
  }
  /** for good: this canvas can't be used again */
  close() {
    if (this.closed) return;
    this.pause();
    this.closed = true;
    this.watch?.disconnect();
    this.sips = [];
    this.looks = [];
    this.canvas.removeEventListener?.("webglcontextlost", this.onGone);
    this.canvas.removeEventListener?.("webglcontextrestored", this.onBack);
    this.rd.close();
  }

  /* ── when the GPU is taken away ── a phone does that when it wants its memory back, a laptop when it has slept */

  private onGone = (e: Event) => {
    e.preventDefault();
    const run = this.wanted;
    this.pause();
    this.wanted = run;
    this.gone = true;
    this.losses++;
    this.o.onLost?.(true);
  };
  /** everything goes over again, a little at a time, and then the evening goes on from the second where it stopped */
  private onBack = async () => {
    const turn = this.losses,
      still = () => !this.closed && this.losses === turn,
      rd = this.rd;
    if (!this.looks.length) return;
    try {
      rd.again();
      let given = 0;
      const all = function* (looks: Unpacked[], crowd: Crowd) {
        yield* rd.fill(crowd, looks[given++]);
        while (given < looks.length) yield* rd.more(looks[given++]);
      };
      for (const work of [all(this.looks, this.crowd), rd.check()]) {
        while (still() && !rd.compiled()) await breath();
        for (
          let from = performance.now(), s = work.next();
          !s.done && still();
          s = work.next()
        )
          if (performance.now() - from > 4) {
            await breath();
            from = performance.now();
          }
      }
      if (!still()) return;
      this.sips = [
        rd.portraits(this.looks[0]),
        ...this.looks.slice(given).map((u) => rd.more(u)),
      ];
      this.gone = false;
      this.then = 0;
      this.o.onLost?.(false);
      if (this.wanted) this.resume();
    } catch {
      /* gone again half way; it will say when it is back */
    }
  };

  /* ── one picture ── */

  /** the same people, more finely. It goes to the GPU a sip a frame, and one day somebody close by has eyelids */
  finer(u: Unpacked) {
    if (this.closed) return;
    this.looks.push(u);
    if (!this.gone) this.sips.push(this.rd.more(u));
  }
  private sip(ms = 1.5) {
    for (
      const from = performance.now();
      this.sips.length && performance.now() - from < ms;
    ) {
      const s = this.sips[0].next();
      if (s.done) {
        this.sips.shift();
        this.dirty = true;
      } else if (s.value) {
        this.sips.push(this.sips.shift()!);
        break;
      }
    }
  }
  private touch() {
    this.dirty = true;
    this.sense();
  }
  /** while the page keeps the canvas put away it has no size; then it is most likely going to be as big as the window */
  private measure() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.seen = w > 0 && h > 0;
    this.w = Math.max(
      1,
      w || document.documentElement.clientWidth || this.canvas.width,
    );
    this.h = Math.max(1, h || globalThis.innerHeight || this.canvas.height);
  }
  /** every kind of brush stroke there is, one at a time, on to blank paper: the driver keeps some of its work for the first time each is really used */
  *practice(): Generator<void> {
    this.fit();
    yield;
    const v = rehearse({
        last: this.last,
        daily: 19.6,
        guess: 3.8,
        t: 7,
        tall: this.w / this.h < 0.8,
      }).d.view(this.w / this.h, 0),
      far = v.solos.length
        ? v.solos
        : [
            {
              rel: [0, 1, 6] as [number, number, number],
              char: 0,
              tone: 4,
              seed: 0.5,
              id: this.last.id,
              yaw: 0,
            },
          ];
    yield* this.rd.painting({
      ...v,
      solos: far,
      spark: 0.5,
      you: [0, R + 3, 4],
      youLit: 1,
      me: 1,
    });
    this.rd.keep();
    this.rd.paper();
    this.papered = true;
    yield;
  }
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.rd.lost) return; // the browser knows before it says so
    this.sip();
    const gap = this.then ? now - this.then : 0;
    this.then = now;
    const sky = this.o.dusk ? this.o.dusk() : 1,
      dusk = clamp(sky);
    if (sky < 0) return;
    if (!this.seen) {
      this.measure();
      if (!this.seen) return;
    } // the page has put it away
    if (dusk <= 0 && !this.d.begun) {
      if (!this.papered) {
        this.fit();
        this.rd.paper();
        this.papered = true;
      }
      this.dusk = 0;
      return;
    } // nobody is looking yet
    this.papered = false;
    if (this.o.calm && !this.dirty && this.fade <= 0 && dusk === this.dusk)
      return;
    this.dusk = dusk;
    this.dirty = false;
    this.keepUp(gap);
    this.tick(gap > NAP ? 1 / 60 : Math.min(LEAP, gap / 1000));
  };
  /** if it can't hold its pace, it does less: see `lessOf`. When it has been easy for a while it tries a little more again, and remembers how much was too much */
  private keepUp(gap: number) {
    if (!gap || gap > 250 || this.o.calm) return;
    this.least = Math.max(-0.05, this.least - gap * 4e-6);
    this.ms += (Math.min(gap, 60) - this.ms) * 0.06;
    this.ran += gap;
    if (this.ms > 24 && this.ran > 600 && this.ease < 1) {
      if (this.tried) this.least = this.ease;
      this.tried = false;
      this.ease = Math.min(1, this.ease + (this.ms > 34 ? 0.25 : 0.12));
      this.ran = 0;
    } else if (
      this.ms < 18.5 &&
      this.ran > 3000 &&
      this.ease - 0.05 > this.least
    ) {
      this.ease = Math.max(0, this.ease - 0.08);
      this.tried = true;
      this.ran = 0;
    }
  }
  private fit() {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2),
      k = Math.min(dpr, Math.sqrt(MOST / (this.w * this.h))),
      { sharp, detail } = lessOf(this.ease, k);
    this.rd.detail = detail;
    this.rd.size(
      Math.max(16, Math.round(this.w * k)),
      Math.max(16, Math.round(this.h * k)),
      sharp,
    );
  }
  private tick(dt: number) {
    this.d.turned(this.w / this.h < 0.8);
    for (let left = dt; left > 0; left -= 1 / 30)
      this.d.step(Math.min(left, 1 / 30), this.dusk);
    if (!dt) this.d.step(0, this.dusk);
    if (this.d.cuts !== this.cuts) {
      this.cuts = this.d.cuts;
      if (this.view) {
        this.rd.keep();
        this.fade = 1;
      }
    } else this.fade = Math.max(0, this.fade - dt / 0.5);
    this.fit();
    this.view = this.d.view(this.w / this.h, this.dusk);
    this.view.fade = this.fade * this.fade * (3 - 2 * this.fade);
    this.rd.draw(this.view);
    this.sense();
    for (const m of this.d.happened.splice(0))
      this.o.onMoment?.(m.what, m.daily);
    this.o.onFrame?.(this.now);
  }

  private beside(s: Stop) {
    const v = this.view;
    return [
      Math.sin(BEYOND) * ASIDE - v.x,
      s.daily + 0.6 - v.h,
      Math.cos(BEYOND) * ASIDE - v.z,
    ];
  }
  /** what the page wants to know */
  private sense() {
    const { d, rd, view: v } = this;
    if (!v) return;
    const on = (p: { x: number; y: number; d: number } | null): Spot =>
        p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
          ? { x: p.x * this.w, y: p.y * this.h, d: p.d }
          : null,
      [gx, gz] = v.guessAt,
      moon = v.moon ? on(rd.whereRel(v.moon.dir)) : null,
      m = d.met,
      p = this.crowd.pos;
    if (moon) moon.d = Math.abs(MOON - v.h);
    this.now = {
      phase: d.phase,
      t: d.phaseT,
      h: d.h,
      speed: d.speed,
      look: v.pitch / (Math.PI / 2),
      near: d.near,
      waiting: d.waiting,
      stop: d.stop && {
        kind: d.stop.kind,
        ...(d.stop.name && { name: d.stop.name }),
        daily: d.stop.daily,
      },
      cold: d.cold,
      at: {
        lantern:
          v.guess === null
            ? null
            : on(
                rd.where([
                  gx,
                  Math.sqrt((R + v.guess) ** 2 - gx * gx - gz * gz),
                  gz,
                ]),
              ),
        you: v.you && on(rd.where(v.you)),
        everyone: v.h > 600 ? on(rd.where([0, 0, 0])) : null,
        moon,
        stop: d.stop
          ? d.stop.kind === "moon"
            ? moon
            : on(rd.whereRel(this.beside(d.stop)))
          : null,
        met:
          m && m.on
            ? on(
                m.stop
                  ? rd.whereRel(this.beside(m.stop))
                  : rd.where([
                      p[m.id * 3],
                      p[m.id * 3 + 1] + 0.95,
                      p[m.id * 3 + 2],
                    ]),
              )
            : null,
        by: d.passing().flatMap(({ by, mid }) => {
          const at =
            by.rises && by.stop.name && Math.hypot(...mid) < WORDS
              ? on(rd.whereRel(mid))
              : null;
          return at ? [{ name: by.stop.name!, daily: by.stop.daily, at }] : [];
        }),
      },
    };
  }

  /* ── for looking at it, not for the page ── */

  /** the evening as it goes if nobody dawdles, `t` seconds in, drawn once and left there */
  rehearse(daily: number, guess: number, t: number) {
    this.pause();
    this.measure();
    const { d, log } = rehearse({
      last: this.last,
      daily,
      guess,
      t,
      tall: this.w / this.h < 0.8,
      calm: this.o.calm,
    });
    this.d = d;
    this.cuts = d.cuts;
    this.fade = 0;
    this.dusk = 1;
    this.tick(0);
    return log;
  }
}

/** who the last figure is, so they can be drawn up close where 32 bits of position would shake */
export const lastOf = (c: Crowd) => {
  const id = c.rank.indexOf(c.count - 1);
  return { id, daily: c.income[id], tone: (c.b[id * 4 + 1] & 255) / 28 };
};
