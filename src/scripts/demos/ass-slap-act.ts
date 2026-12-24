/**
 * THE SLAP, ALL OF IT. The door (ass-slap.ts) hands presses in; this decides
 * what they were, drives the sheet, the lens and the foley from one clock,
 * and gives the page back.
 *
 *   dwell    one pat, dead centre of one arc, whispered
 *   press    a slap where it was aimed. The middle of an arc carries across
 *            the page, the edge of a paren is a glancing pat
 *   hold     winds up: the glyphs brace, the room dims, the heart quickens
 *   again    nobody guesses at a hold, but everybody slaps it again. The
 *            seventh in a row is a full one
 *   full     the kill cam. Time collapses, the lens goes in, and only then
 *            does the hit land
 *
 * A press while the sheet is still moving is another slap. Anything else ends
 * it at once: a press elsewhere, Escape, scroll, resize, a hidden tab.
 */
import {
  easyOut,
  isOccupied,
  mayFlash,
  occupy,
  scenery,
} from "@/scripts/friend";
import { Pace } from "@/scripts/gl-rig";
import { keepWarm } from "@/scripts/let-go";
import { isAwake, play, stopAll } from "@/scripts/sound";
import { Foley, stock, synth } from "./ass-slap-foley";
import { type Contact, type Glyphs, Sheet } from "./ass-slap-body";
import { FOCAL, type Lens, square, Stage } from "./ass-slap-gl";
import { type Plate, read } from "./page-photo";

/** A press as the door saw it, still going until `up` is set. */
export interface Press {
  x: number;
  y: number;
  at: number;
  touch: boolean;
  /** Made on the keyboard, which has no place of its own. */
  key?: boolean;
  /** Where it let go, or null if the browser took it away. */
  up?: { x: number; y: number; at: number } | null;
  done?: () => void;
}

/** His numbers (`interaction/slap.ts`), then ours for a page. */
export const S = {
  tapPower: 0.7,
  chargeBonus: 3.2,
  chargeMs: 1100,
  tapMs: 180,
  /** This many in a row, none more than this many seconds after the last, and
   *  the last of them counts as held. */
  streak: 7,
  breath: 0.55,
  /** A pat. It looks harder than it sounds: it is all a passer-by gets. */
  dwellPower: 0.09,
  dwellShow: 0.3,
  /** Palm radius, px: a tap, and what a full charge adds. */
  palm: 17,
  palmBonus: 13,
  /** How far a hit carries, px: glancing, clean, and what power adds. */
  glance: 46,
  carry: 380,
  carryBonus: 760,
  /** Seconds between rings, at the least. */
  ringEvery: 0.5,
};

/**
 * His kill cam (`scene/kill-cam.ts`), cut to a page's patience, and to one rule
 * his does not have: nothing may move fast in plain sight. White type, or deep
 * blue light, sliding over a page is hundreds of small flashes (see `LIGHT` in
 * ass-slap-gl.ts). So whenever anything has to move, everything but the five
 * characters burns out to bare paper, and what it comes back to all but stands
 * still. Seconds, and speeds of time.
 */
export const K = {
  /** The lens goes in. */
  dive: 0.5,
  /** The palm lands this long before that clears, at `land`, then sinks in. */
  early: 0.22,
  land: 0.13,
  press: 0.5,
  sink: 0.012,
  /** The sheet lets go, out of sight. */
  flare: 0.34,
  letGo: 0.63,
  /** The wave hangs there. */
  hang: 0.86,
  hold: 0.008,
  back: 0.5,
  /** How fast things burn out before a move, and come back after it. */
  burn: 0.1,
  tilt: 0.94,
  yaw: 0.34,
  bars: 0.09,
};

const ease = (s: number): number => s * s * (3 - 2 * s);
const clamp = (v: number): number => Math.min(Math.max(v, 0), 1);

/** Where the two arcs and the crease really are, from the browser. */
export function measure(handle: Element): Glyphs | undefined {
  const walk = document.createTreeWalker(handle, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n as Text;
    const from = t.data.search(/\S/);
    if (from < 0 || t.data.trim().length < 5) continue;
    const box = (i: number): DOMRect => {
      const r = document.createRange();
      r.setStart(t, from + i);
      r.setEnd(t, from + i + 1);
      return r.getBoundingClientRect();
    };
    const [open, left, mid, right, close] = [0, 1, 2, 3, 4].map(box);
    /* An undertie hangs off the baseline, low in its line. */
    const y = left.top + left.height * 0.66;
    return {
      arcs: [left, right].map((b) => ({
        x: b.left + b.width / 2,
        y,
        r: b.width / 2,
      })) as Glyphs["arcs"],
      crease: mid.left + mid.width / 2,
      x: (open.left + close.right) / 2,
      y: left.top + left.height * 0.54,
      rx: (close.right - open.left) / 2,
      ry: left.height / 2,
    };
  }
}

/** One session on the page: from the first hit to the plain page again. */
export class Act {
  readonly sheet: Sheet;
  readonly lens: Lens;
  readonly foley = new Foley();
  private readonly home: Lens;
  /** Seconds since the start, and the speed time is running at. */
  time = 0;
  pace = 1;
  /** 0..1 while a press is held. */
  charge = 0;
  holding = false;
  /** The kill cam's own clock; undefined when the camera is home. */
  cinema?: {
    t: number;
    side: number;
    x: number;
    y: number;
    hit: boolean;
    /** How many of the shot's three burns the budget has agreed to. */
    lit: number;
  };
  private pending?: () => void;
  private heartSide = 0;
  /** When the last few hits landed, on this clock. */
  private hits: number[] = [];
  private rang = -1;
  private flinch = 0;
  private streak = 0;
  private slapped = -1;
  onHit?: () => void;
  /** The page's flash budget, asked before every ring and every change of
      house lights. */
  mayFlash: () => boolean = () => true;

  constructor(
    readonly glyphs: Glyphs,
    readonly stage: Stage,
    plate: Plate,
  ) {
    this.sheet = new Sheet(glyphs);
    this.home = square(plate.w, plate.h);
    this.lens = { ...this.home };
    stage.load(plate, this.sheet);
    this.sheet.onContact = (c) => this.bottom(c);
    this.sheet.mayRing = () => {
      /* In the close-up it leaves inside a burn that has already asked. */
      if (this.cinema) return true;
      /* Two rings a second is a swell. More is a flicker, whatever the budget
         says, so a fast hand is building one big wave instead. */
      if (this.time - this.rang < S.ringEvery || !this.mayFlash()) return false;
      this.rang = this.time;
      return true;
    };
  }

  private pan(x: number): number {
    const g = this.glyphs;
    return Math.max(-1, Math.min(1, (x - g.crease) / g.rx)) * 0.55;
  }

  /** 1 dead centre of an arc, towards 0 at the edge of a paren. */
  aim(x: number, y: number, touch = false): number {
    const g = this.glyphs;
    const arc = g.arcs[x < g.crease ? 0 : 1];
    /* A thumb cannot aim at 17px, so a thumb is forgiven. */
    const wide = touch ? 1.7 : 1;
    const dx = (x - arc.x) / (arc.r * wide);
    const dy = (y - g.y) / (g.ry * 1.25 * wide);
    return Math.exp(-dx * dx * 1.5 - dy ** 4);
  }

  /** The press is down: the sheet braces on that side. */
  brace(x: number, touch = false): void {
    this.holding = true;
    /* A thumb that is only starting a scroll should not make it flinch. */
    this.flinch = touch ? 110 : 0;
    this.charge = 0;
    this.heartSide = x < this.glyphs.crease ? 0 : 1;
  }

  relax(): void {
    this.holding = false;
    this.charge = 0;
    this.sheet.flexGoal.fill(0);
  }

  whisper(side: number): void {
    const arc = this.glyphs.arcs[side];
    this.deliver("whisper", arc.x, this.glyphs.y, 1, S.dwellPower, 0);
  }

  /** A press let go at (x, y) after `held` ms. */
  release(x: number, y: number, held: number, touch: boolean): void {
    this.relax();
    if (this.cinema) return;
    this.streak = this.time - this.slapped < S.breath ? this.streak + 1 : 1;
    this.slapped = this.time;
    const earned = this.streak >= S.streak;
    const wound = held <= S.tapMs ? 0 : Math.min(1, held / S.chargeMs);
    const charge = earned ? 1 : wound;
    /* Eased in, so a lazy half hold is not already a haymaker. */
    const curve = charge * charge;
    const power =
      (S.tapPower + curve * S.chargeBonus) / (S.tapPower + S.chargeBonus);
    const q = this.aim(x, y, touch);
    if (charge < 1) {
      this.deliver("full", x, y, q, power, curve);
      return;
    }
    /* A full charge that was aimed at a paren is still a full charge: the
       camera needs something to look at. */
    const good = Math.max(q, 0.6);
    this.streak = 0;
    this.stage.detail();
    this.cinema = {
      t: 0,
      side: x < this.glyphs.crease ? -1 : 1,
      x,
      y,
      hit: false,
      lit: 0,
    };
    this.pending = () => this.deliver("full", x, y, good, power, curve);
  }

  private deliver(
    tier: "whisper" | "full",
    x: number,
    y: number,
    q: number,
    power: number,
    curve: number,
  ): void {
    this.sheet.hurry = 0;
    this.hits = [...this.hits.slice(-2), this.time];
    const slow = this.cinema ? 4 : 1;
    const show = tier === "whisper" ? S.dwellShow : power;
    this.sheet.slap({
      x,
      y,
      strength:
        (0.22 + 0.78 * show) * (0.4 + 0.6 * q) * (tier === "whisper" ? 0.8 : 1),
      radius: (S.palm + S.palmBonus * curve) * (0.72 + 0.28 * q),
      power: show * (0.35 + 0.65 * q),
      reach:
        S.glance +
        (S.carry + S.carryBonus * show - S.glance) *
          q *
          q *
          (tier === "whisper" ? 0.5 : 1),
      /* The palm comes in from its own side, and never twice the same way. */
      roll:
        (x < this.glyphs.crease ? 1 : -1) * 0.3 + (Math.random() - 0.5) * 0.5,
    });
    this.foley.contact(
      tier,
      q < 0.12 ? 0.1 : power * (0.55 + 0.45 * q),
      1 - q,
      this.pan(x),
      slow,
    );
    if (this.cinema) this.foley.swell(K.early + K.press + K.flare + K.hang);
    this.onHit?.();
  }

  private bottom(c: Contact): void {
    this.foley.body(c.depth, c.firmness, this.pan(c.x), this.cinema ? 4 : 1);
  }

  /** Advance by `dt` seconds of the reader's time. */
  step(dt: number, held = 0): void {
    this.time += dt;
    if (this.holding) {
      this.charge = held <= S.tapMs ? 0 : Math.min(1, held / S.chargeMs);
      const c = this.charge;
      /* At the top of the charge the muscle starts to shake. */
      const shiver =
        c > 0.7 ? Math.sin(this.time * 105) * 0.09 * ((c - 0.7) / 0.3) : 0;
      if (held >= this.flinch)
        this.sheet.flexGoal[this.heartSide] = 0.35 + 0.65 * c + shiver;
      this.sheet.flexGoal[1 - this.heartSide] = 0.12 * c;
      this.foley.pulse(c);
      if (c > 0.35) this.stage.detail();
    }
    const want = this.holding ? this.charge ** 1.5 : 0;
    this.lens.hush += (want - this.lens.hush) * (1 - Math.exp(-dt * 11));
    const quick = this.hits.length > 2 && this.time - this.hits[0] < 1.1;
    const rate = quick ? 16 : 1.5;
    this.lens.calm += (+quick - this.lens.calm) * (1 - Math.exp(-dt * rate));
    if (this.lens.hush < 0.004 && !this.holding) this.lens.hush = 0;
    this.lens.charge = this.lens.hush * 0.95;
    if (this.cinema) this.film(dt);
    this.sheet.step(dt * this.pace);
    /* The last third of a pixel would take a second to go. Let it out. */
    const { stage } = this;
    stage.fade = this.settled ? Math.max(0, stage.fade - dt / 0.24) : 1;
  }

  private film(dt: number): void {
    const c = this.cinema!;
    const { lens, home, glyphs } = this;
    const go = K.dive + K.press;
    const cut = go + K.flare + K.hang;
    const end = cut + K.back;
    /* In, let go, out: each burns the page out once, and each asks first. If
       the budget is spent the shot waits where it is. */
    const next = [0, go, cut][c.lit];
    if (c.t + dt > next) {
      if (this.mayFlash()) c.lit++;
      else return;
    }
    c.t += dt;
    const flare = Math.min(c.t - go, go + K.flare - c.t);
    const deep = Math.max(
      Math.min(c.t, K.dive - c.t),
      flare,
      Math.min(c.t - cut, end - c.t),
    );
    lens.bleach = ease(clamp(deep / K.burn));
    lens.blind = ease(clamp(flare / K.burn));

    /* The palm lands while the page is still burnt out, so what the reader
       sees first is a print already sinking in. */
    if (!c.hit && c.t >= K.dive - K.early) {
      c.hit = true;
      this.pending?.();
      this.pending = undefined;
    }
    /* The lens only moves while there is nothing to see it by. */
    const travel = (t: number, long: number): number =>
      ease(clamp((t - 0.08) / (long - 0.16)));
    let s = 1;
    if (c.t < K.dive) {
      s = travel(c.t, K.dive);
      /* Time collapses before the camera arrives, so nothing is wasted. */
      this.pace = c.hit
        ? c.t < K.dive - K.burn
          ? K.land
          : K.sink
        : 1 + (K.land - 1) * ease(clamp(c.t / (K.dive * 0.6)));
    } else if (c.t < go) {
      this.pace = K.sink;
    } else if (c.t < cut) {
      this.pace = flare > K.burn ? K.letGo : K.hold;
    } else if (c.t < end) {
      s = 1 - travel(c.t - cut, K.back);
      this.pace = K.hold + (1 - K.hold) * ease((c.t - cut) / K.back);
    } else {
      this.cinema = undefined;
      this.pace = 1;
      Object.assign(lens, home);
      /* The wave has only just set out. Let it run, a little hurried. */
      this.sheet.hurry = 0.35;
      return;
    }

    /* The run fills most of a phone and a third of a desk. */
    const drift = clamp((c.t - K.dive) / (cut - K.dive)) * 0.12;
    const near = Math.min(8.5, (home.x * 2 * 0.62) / (glyphs.rx * 2 + 12));
    const zoom = near * (1 + 0.12 * drift);
    const tx = glyphs.x * 0.55 + c.x * 0.45;
    const ty = glyphs.y - 3;
    lens.focal = FOCAL * (1 + 0.35 * s);
    /* Travel evenly in scale, and let the glyphs slide straight to the
       middle of the frame while it happens. */
    const scale = Math.exp(Math.log(zoom) * s);
    lens.dist = lens.focal / scale;
    lens.x = tx - ((tx - home.x) * (1 - s)) / scale;
    lens.y = ty - ((ty - home.y) * (1 - s)) / scale;
    lens.tilt = (K.tilt + 0.05 * drift) * s;
    lens.yaw = c.side * (K.yaw - 0.16 * drift) * s;
    lens.bars = K.bars * s;
    lens.cinema = s;
  }

  draw(): void {
    this.stage.draw(this.lens, this.time);
  }

  private get settled(): boolean {
    const s = this.sheet;
    return (
      !this.holding &&
      !this.cinema &&
      !s.busy &&
      this.lens.hush === 0 &&
      s.motion < 0.3 &&
      s.warmth < 0.05
    );
  }

  /** Nothing left that anyone could see: this frame is the page. */
  get still(): boolean {
    return this.settled && this.stage.fade === 0;
  }
}

/* ---- the session ---- */

let live: Session | undefined;
let spare: { stage: Stage; timer: number } | undefined;
let side = 0;
let dead = false;

/** Compile ahead of the hit, on intent, and let go if nothing comes of it. */
export function warm(): void {
  stock();
  if (live || dead) return;
  if (spare) clearTimeout(spare.timer);
  const stage = spare?.stage ?? build();
  if (!stage) return;
  /* Compiled now, so the first hit does not wait for it. */
  void stage.ready();
  const cool = (): void => {
    spare?.stage.dispose();
    spare = undefined;
  };
  spare = { stage, timer: window.setTimeout(cool, 9000) };
  keepWarm("ass", cool);
}

function build(): Stage | undefined {
  try {
    return new Stage();
  } catch (e) {
    dead = true;
    if (import.meta.env.DEV) console.warn(e);
    return undefined;
  }
}

function stage(): Stage | undefined {
  const s = spare;
  spare = undefined;
  if (s) {
    clearTimeout(s.timer);
    if (!s.stage.lost) return s.stage;
    s.stage.dispose();
  }
  return dead ? undefined : build();
}

const forget = (gl: Stage): void => {
  gl.dispose();
  dead = true;
};

/** The friend's aside sits beside the row, and is leaving or arriving while
    the sheet is up. It joins the picture only if it is there to stay. */
function photograph(handle: Element, settled: boolean): Plate {
  const p = read();
  /* A keyboard is standing here, so its ring is printed on the sheet and takes
     the slap with everything else. */
  if (handle.matches(":focus-visible")) p.marks.push(ring(handle));
  p.words = p.words.filter(
    (w) => !w.el.closest("[data-murmur]") || (settled && !isAwake()),
  );
  return p;
}

function ring(el: Element): Plate["marks"][number] {
  const css = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const path = new Path2D();
  const px = (v: number): number =>
    Math.round(v * devicePixelRatio) / devicePixelRatio;
  const gap = parseFloat(css.outlineOffset) || 0;
  const wide = parseFloat(css.outlineWidth) || 0;
  /* Out one way round and back the other, so the middle stays open. */
  for (const [by, way] of [
    [gap + wide, 1],
    [gap, -1],
  ]) {
    const [x0, x1] = [px(r.left) - by, px(r.right) + by];
    const [y0, y1] = [px(r.top) - by, px(r.bottom) + by];
    path.moveTo(x0, y0);
    path.lineTo(way > 0 ? x1 : x0, way > 0 ? y0 : y1);
    path.lineTo(x1, y1);
    path.lineTo(way > 0 ? x0 : x1, way > 0 ? y1 : y0);
    path.closePath();
  }
  return { path, matrix: new DOMMatrix(), color: css.outlineColor, el };
}

class Session {
  private readonly act: Act;
  private readonly free = occupy();
  private raf = 0;
  private then = 0;
  private before = 0;
  /** Smoothed ms per frame. */
  private pace = 12;
  private readonly tempo = new Pace();
  private press?: Press;
  private stale = false;
  private readonly off = new AbortController();
  private readonly leave: () => void;
  private over = false;

  constructor(
    private readonly handle: Element,
    private readonly gl: Stage,
    glyphs: Glyphs,
  ) {
    this.act = new Act(glyphs, gl, photograph(handle, false));
    this.act.mayFlash = mayFlash;
    this.act.onHit = () => this.refresh();
    this.act.sheet.step(1e-6);
    this.act.draw();
    document.body.append(scenery(gl.canvas));
    const o = { signal: this.off.signal, capture: true, passive: true };
    /* A press on the characters is another slap, and so is a key: only what
       lands outside them asks for the page. Before `easyOut()`, so it sees the
       act still running. */
    addEventListener("pointerdown", (e) => this.outside(e), o);
    this.leave = easyOut(
      () => this.end(),
      (e) => this.mine(e),
    );
    for (const n of ["scroll", "wheel"])
      addEventListener(n, () => this.end(), o);
    /* Browsers also say `resize` when nothing changed size. */
    const w = innerWidth;
    const h = innerHeight;
    addEventListener(
      "resize",
      () => (innerWidth !== w || innerHeight !== h) && this.end(),
      o,
    );
    addEventListener("blur", () => this.act.relax(), o);
    document.addEventListener(
      "visibilitychange",
      () => document.hidden && this.end(),
      o,
    );
    /* The row's own hover fades while the sheet covers it. */
    document.addEventListener("transitionend", () => this.refresh(), o);
    matchMedia("(prefers-color-scheme: dark)").addEventListener(
      "change",
      () => this.end(),
      o,
    );
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Not during the kill cam: a hit in slow motion is the last place to stop
      and print. It waits until the camera is home. */
  private refresh(): void {
    this.stale = !!this.act.cinema;
    if (this.stale) return;
    if (!this.over) this.gl.reprint(photograph(this.handle, true));
  }

  private frame(now: number): void {
    if (this.over) return;
    if (this.gl.lost) return this.end();
    /* A slow frame slows the sheet down; it never makes it jump. */
    const gap = this.then ? (now - this.then) / 1000 : 1 / 60;
    const dt = Math.min(Math.max(gap, 1e-4), 1 / 18);
    this.then = now;
    this.watch(now);
    this.act.step(dt, this.press ? performance.now() - this.press.at : 0);
    this.act.draw();
    if (this.stale && !this.act.cinema) this.refresh();
    if (this.act.still && !this.press) return this.end(false);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Quality goes before frames do. */
  private watch(now: number): void {
    const ms = now - this.before;
    this.before = now;
    if (ms > 200) return;
    this.pace += (ms - this.pace) * 0.15;
    if (this.act.cinema && this.pace > 24) this.gl.lite = true;
    if (this.tempo.late()) this.gl.coarser();
  }

  whisper(): void {
    this.act.whisper(side);
    side = 1 - side;
  }

  hold(p: Press): void {
    if (this.act.cinema || this.press) return;
    if (p.key) this.place(p);
    const finish = (): void => {
      this.press = undefined;
      if (this.over) return;
      const box = this.handle.getBoundingClientRect();
      const u = p.up && p.key ? { ...p.up, x: p.x, y: p.y } : p.up;
      /* Dragged off the row before letting go: a change of mind. */
      const m = 14;
      if (
        !u ||
        u.x < box.left - m ||
        u.x > box.right + m ||
        u.y < box.top - m ||
        u.y > box.bottom + m
      ) {
        this.act.relax();
        return;
      }
      this.act.release(u.x, u.y, u.at - p.at, p.touch);
    };
    if (p.up !== undefined) {
      finish();
      return;
    }
    this.press = p;
    this.act.brace(p.x, p.touch);
    p.done = finish;
  }

  /** A key has no aim, so it always hits the middle, one arc then the other. */
  private place(p: Press): void {
    const { arcs, y } = this.act.glyphs;
    p.x = arcs[side].x;
    p.y = y;
    if (p.up) Object.assign(p.up, { x: p.x, y });
    side = 1 - side;
  }

  private mine(e: Event): boolean {
    return e.target instanceof Node && this.handle.contains(e.target);
  }

  private outside(e: PointerEvent): void {
    if (this.mine(e)) return;
    /* This press was for the page. Its click must not also open a link, with
       one exception: the row's own name is a pure link, always. */
    const name = this.handle.parentElement?.querySelector(":scope > a");
    if (e.target instanceof Node && name?.contains(e.target)) return;
    const stop = new AbortController();
    const o = { capture: true, signal: stop.signal };
    addEventListener(
      "click",
      (c) => {
        c.preventDefault();
        c.stopPropagation();
        stop.abort();
      },
      o,
    );
    addEventListener("pointerdown", () => stop.abort(), o);
    setTimeout(() => stop.abort(), 1000);
  }

  /** The page, now. `cut` silences what is still ringing. */
  end(cut = true): void {
    if (this.over) return;
    this.over = true;
    cancelAnimationFrame(this.raf);
    this.off.abort();
    this.leave();
    if (this.press) this.press.done = undefined;
    if (cut) stopAll();
    this.gl.dispose();
    this.free();
    live = undefined;
    /* The pointer may still be on the row, and the next slap should not wait
       for a shader. */
    if (this.handle.matches(":hover")) setTimeout(warm, 120);
  }
}

let opening: Promise<Session | undefined> | undefined;

/** The session, or the one already running, or nothing: this machine cannot
    draw it, or the reader has moved on while it was getting ready. */
function open(handle: Element): Promise<Session | undefined> {
  if (live) return Promise.resolve(live);
  return (opening ??= raise(handle).finally(() => (opening = undefined)));
}

async function raise(handle: Element): Promise<Session | undefined> {
  const gl = stage();
  if (!gl) return undefined;
  const free = occupy();
  const from = scrollY;
  let gone = false;
  const leave = easyOut(
    () => (gone = true),
    (e) => e.target instanceof Node && handle.contains(e.target),
  );
  try {
    if (!(await gl.ready())) {
      forget(gl);
      return undefined;
    }
    const glyphs = measure(handle);
    if (gone || !glyphs || document.hidden || scrollY !== from) {
      gl.dispose();
      return undefined;
    }
    return (live = new Session(handle, gl, glyphs));
  } catch (e) {
    forget(gl);
    if (import.meta.env.DEV) console.warn(e);
    return undefined;
  } finally {
    /* By now the session holds the stage itself. */
    leave();
    free();
  }
}

/** No sheet to draw on: the row still sounds, as it always did. */
const aloud = (tier: "whisper" | "full"): void =>
  play({ tier, level: tier === "full" ? 0.4 : 1, synth });

/** Whether the stage is taken by this act and not another. */
export const mine = (): boolean => !!live || !!opening;

export async function dwell(
  handle: Element,
  there: () => boolean,
): Promise<void> {
  stock();
  if (isOccupied()) return;
  const s = await open(handle);
  if (s && there()) s.whisper();
  else if (s) s.end();
  else if (dead) aloud("whisper");
}

export async function press(p: Press, handle: Element): Promise<void> {
  stock();
  const s = live ?? (await open(handle));
  if (s) {
    s.hold(p);
    return;
  }
  if (!dead) return;
  const say = (): void => {
    if (p.up) aloud("full");
  };
  if (p.up !== undefined) say();
  else p.done = say;
}

/** For tooling: end whatever is running. */
export function stop(): void {
  live?.end();
}
