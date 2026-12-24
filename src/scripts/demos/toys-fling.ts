/**
 * THE PAGE IS A XYLOPHONE and the four letters of "toys" are its mallets. Pull
 * one off the heading and it becomes a painted block; throw it and it falls
 * down the page, and every line of text it lands on is a bar that bends,
 * lights up in its note's colour and rings.
 *
 * The tuning is the page's own: lines are ranked by length and handed the notes
 * of C pentatonic over three octaves, longest lowest, the way the bars of a
 * real set are cut. The heading's four notes are in that scale, so whatever
 * path a letter takes down the page agrees with the lick it came from.
 *
 * This file is the hand, the ear and the way out. The mechanics are in
 * toys-physics.ts and the paint is in toys-render.ts.
 *
 * It holds the stage (friend.ts) only while a letter is off the heading. A
 * press on a letter is a catch and stays ours; any other press, and everything
 * else easyOut() answers to, puts it all back at once and does nothing else.
 * Scroll, resize and a hidden tab do the same.
 */
import { easyOut, free, isOccupied, occupy, scenery } from "@/scripts/friend";
import { Pace } from "@/scripts/gl-rig";
import { keepWarm } from "@/scripts/let-go";
import { play, stopAll } from "@/scripts/sound";

import { read, type Plate, type Word } from "./page-photo";
import {
  DT,
  G,
  World,
  makeBar,
  strikeBar,
  type Bar,
  type Body,
} from "./toys-physics";
import {
  Painter,
  alike,
  cut,
  paintOf,
  parse,
  type Glyph,
  type Look,
} from "./toys-render";

/** What the heading lends: its letters, their swing, and their note. */
export interface Letters {
  h2: HTMLElement;
  spans: HTMLElement[];
  kick: (el: HTMLElement, fromX: number) => void;
  strike: (i: number, ctx: AudioContext, out: AudioNode) => void;
  /** Aborts when the reader goes on before the letter has gone. */
  waiting: () => AbortController;
}

/** A press becomes a drag past this many px. Under it, it was a poke. */
const PULL = 4;
/** Slower than this, a letter was put down and not thrown, px/s. */
const THROWN = 140;
/** Put down this near the heading, it goes back. Further off, it falls. */
const NEAR = 90;
/** How high a tap knocks one off, px. A key sends it to the top. */
const POP = 170;

/* t, o, y and s sing C5 E5 D5 G5. A bar's pitch goes as one over its length
   squared, so the blocks are cut to those four sizes, and t is the big one. */
const CUT = [1, 0.89, 0.94, 0.86];
const LETTER_NOTES = [5, 7, 6, 8];

/* ---- pitch ---- */

const PENTA = [0, 2, 4, 7, 9];
/** The highest note there is, C7. */
const TOP = 15;
/** Hz of a scale degree. 0 is C4, 15 is C7, -5 is C3. */
const hz = (note: number): number => {
  const oct = Math.floor(note / 5);
  return 261.63 * 2 ** (oct + PENTA[note - oct * 5] / 12);
};

/* ---- the bars ---- */

/** A gap this wide splits a row into two bars, px. */
const GAP = 48;

function bars(p: Plate): Bar[] {
  const rows: Word[][] = [];
  for (const w of p.words) {
    const row = rows.find((r) => {
      const z = r[r.length - 1];
      return Math.abs(z.y - w.y) < 3 && Math.abs(w.x - z.x - z.w) < GAP;
    });
    if (row) row.push(w);
    else rows.push([w]);
  }
  const lines = rows.map((r) => {
    const size = Math.max(...r.map((w) => parseFloat(w.font.split(" ")[2])));
    const base = r[0].y;
    return {
      x0: Math.min(...r.map((w) => w.x)),
      x1: Math.max(...r.map((w) => w.x + w.w)),
      y: base - size * 0.8 - 1,
      bottom: base + size * 0.27 + 2,
    };
  });
  const rank = [...lines].sort((a, b) => b.x1 - b.x0 - a.x1 + a.x0);
  let above = -1;
  const out = lines.map((l) => {
    let note = Math.round(
      (rank.indexOf(l) * TOP) / Math.max(1, lines.length - 1),
    );
    /* Neighbours never share a colour. One step of the scale is less than the
       eye could tell from the length. */
    if (alike(note, above)) note += note < TOP ? 1 : -1;
    above = note;
    return makeBar(l.x0, l.x1, l.y, l.bottom, note);
  });
  /* The signature is the biggest bar on the page and gets the lowest note. */
  for (const el of new Set(p.marks.map((m) => m.el))) {
    /* Its strokes hang out of its own box, so measure the strokes. */
    const r = [...el.querySelectorAll("use,path")]
      .map((q) => q.getBoundingClientRect())
      .filter((q) => q.height > 0);
    if (!r.length) continue;
    out.push(
      makeBar(
        Math.min(...r.map((q) => q.left)),
        Math.max(...r.map((q) => q.right)),
        Math.min(...r.map((q) => q.top)) - 4,
        Math.max(...r.map((q) => q.bottom)) + 4,
        -5,
      ),
    );
  }
  return out.filter((b) => b.y > 0 && b.y < p.h - 2);
}

/* ---- the act ---- */

interface Hand {
  id: number;
  i: number;
  /** Set once the letter has come off, or was caught in the air. */
  body?: Body;
  x: number;
  y: number;
  /** A finger hides what it holds, so the letter rides above it. */
  lift: number;
  trail: { t: number; x: number; y: number }[];
}

let glyphs: Glyph[] | undefined;
let stage: Stage | undefined;
const hands = new Map<number, Hand>();
let painter: Painter | null = null;
let cold: number | undefined;

/** How long the GPU is kept waiting for another throw, ms. */
const WARM = 12000;

/**
 * A pointer has reached the word. Cut the letters and open the canvas now, so
 * that the pull, if there is one, costs nothing. If nothing is pulled the GPU
 * is let go again.
 */
export function warm(set: Letters): void {
  clearTimeout(cold);
  cold = window.setTimeout(chill, WARM);
  keepWarm("toys", chill);
  const family = getComputedStyle(set.h2).fontFamily;
  glyphs ??= set.spans.map((s) => cut(s.textContent ?? "", family));
  if (painter?.lost) painter = null;
  if (painter) return;
  const p = (painter = Painter.open());
  const prime = (): void => {
    if (p && p === painter && !p.prime()) setTimeout(prime, 40);
  };
  setTimeout(prime, 40);
}

function chill(): void {
  if (stage || hands.size) {
    cold = window.setTimeout(chill, WARM);
    return;
  }
  painter?.close();
  painter = null;
}

/** Play letter `i`'s own note into the flight, if there is one. */
export function join(i: number): boolean {
  if (!stage) return false;
  stage.own(i);
  return true;
}

/** A letter in the heading was pressed. It may be about to be pulled off. */
export function press(set: Letters, i: number, e: PointerEvent): void {
  /* Not under another act, and not on the very press that ended one. */
  if (!stage && !free(e)) return;
  if (hands.size === 0) listen();
  hands.set(e.pointerId, {
    id: e.pointerId,
    i,
    x: e.clientX,
    y: e.clientY,
    lift: e.pointerType === "touch" ? 44 : 0,
    trail: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
  });
  letters = set;
  try {
    /* So a fast pull that leaves the window is still ours. */
    set.spans[i].setPointerCapture(e.pointerId);
  } catch {
    /* already lifted */
  }
  warm(set);
}

/** A tap: off it comes, and down the page. Anybody who finds this finds it by
    tapping, and all a tap used to say was that there was nothing here. */
export function pop(set: Letters, i: number, gone = set.waiting()): void {
  void hurl(set, i, gone.signal, POP).finally(() => gone.abort());
}

/** Throw letter `i` without a hand. False if this can't be drawn, or not
    yet: the caller still has the swing and the note. */
export async function hurl(
  set: Letters,
  i: number,
  gone: AbortSignal,
  most = Infinity,
): Promise<boolean> {
  if (gone.aborted) return false;
  warm(set);
  for (let t = 0; !stage && painter && !painter.ready && t < 60; t++)
    await new Promise((r) => setTimeout(r, 25));
  if (gone.aborted) return false;
  if (!stage && (isOccupied() || !painter?.ready || !glyphs)) return false;
  letters = set;
  try {
    stage ??= new Stage(letters, painter!, glyphs!);
  } catch {
    painter = null;
    return false;
  }
  stage.hurl(i, most);
  return true;
}

let letters: Letters;

function move(e: PointerEvent): void {
  const h = hands.get(e.pointerId);
  if (!h) return;
  const all = e.getCoalescedEvents?.() ?? [];
  for (const c of all.length ? all : [e])
    h.trail.push({ t: c.timeStamp, x: c.clientX, y: c.clientY });
  while (h.trail.length > 2 && e.timeStamp - h.trail[0].t > 100)
    h.trail.shift();
  if (h.body || !far(h)) return;
  /* The first throw of a visit can beat the shaders. The letter waits in the
     heading for them; the hand is remembered, and catches up. */
  if (stage || painter?.ready) begin(h);
}

/** Whether a press has become a pull. */
const far = (h: Hand): boolean => {
  const z = h.trail[h.trail.length - 1];
  return Math.hypot(z.x - h.x, z.y - h.y) >= PULL;
};

function begin(h: Hand, lifted = false): void {
  /* The stage can be taken between the press and the pull. */
  if (!stage && (isOccupied() || !painter || !glyphs)) return drop(h);
  try {
    stage ??= new Stage(letters, painter!, glyphs!);
  } catch {
    /* This machine can't draw it. The label is still a label. */
    painter = null;
    return drop(h);
  }
  /* A drag ends in a click too, on whatever the letter was let go over. */
  swallow(lifted);
  stage.pull(h);
}

function up(e: PointerEvent): void {
  const h = hands.get(e.pointerId);
  if (!h) return;
  if (!h.body && e.type === "pointerup")
    if (far(h)) begin(h, true);
    else pop(letters, h.i);
  if (h.body && stage) {
    /* The speed of the last 80ms, or nothing if the hand had stopped. */
    const z = h.trail[h.trail.length - 1];
    const a = h.trail.find((p) => z.t - p.t <= 80) ?? z;
    const dt = (z.t - a.t) / 1000;
    const still = e.type === "pointercancel" || e.timeStamp - z.t > 60;
    const k = still || dt <= 0.004 ? 0 : 1 / dt;
    stage.let(h.body, (z.x - a.x) * k, (z.y - a.y) * k);
  }
  drop(h);
}

function drop(h: Hand): void {
  hands.delete(h.id);
  if (hands.size) return;
  removeEventListener("pointermove", move, true);
  removeEventListener("pointerup", up, true);
  removeEventListener("pointercancel", up, true);
}

function listen(): void {
  addEventListener("pointermove", move, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
}

/** Eat the click that belongs to the press in progress, or to one that is
 * `lifted` already. Only that one: the next may be Enter on a link. */
function swallow(lifted = false): void {
  const eat = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const off = (): void => {
    removeEventListener("click", eat, true);
    removeEventListener("auxclick", eat, true);
    removeEventListener("pointerup", soon, true);
    removeEventListener("pointercancel", soon, true);
    removeEventListener("pointerdown", off, true);
  };
  const soon = (): void => void setTimeout(off, 60);
  addEventListener("click", eat, true);
  addEventListener("auxclick", eat, true);
  addEventListener("pointerup", soon, true);
  addEventListener("pointercancel", soon, true);
  setTimeout(() => addEventListener("pointerdown", off, true));
  if (lifted) soon();
}

class Stage {
  private world: World;
  private looks: Look[];
  private barLooks: Look[];
  private ink: [number, number, number];
  private css: (string | null)[];
  private release: () => void;
  private shut: () => void;
  private raf = 0;
  private then = 0;
  private readonly pace = new Pace();
  private owed = 0;
  private lastUp = 0;
  private bye = new AbortController();
  private ctx?: AudioContext;
  private out?: GainNode;
  private breath = 6;
  private pointer = { x: -1, y: -1 };

  constructor(
    private set: Letters,
    private paint: Painter,
    glyphs: Glyph[],
  ) {
    const plate = read(document.body, 1e5);
    const own = plate.words.filter((q) => set.h2.contains(q.el));
    /* The heading isn't in the picture: a letter that has left it would still
       be there, waiting for the light. */
    plate.words = plate.words.filter((q) => !own.includes(q));
    const paper = parse(plate.background);
    const dark = paper[0] + paper[1] + paper[2] < 1.5;
    this.ink = parse(getComputedStyle(set.h2).color);
    const small = parseFloat(getComputedStyle(set.h2).fontSize);
    const big = plate.w < 600 ? 56 : 66;
    this.world = new World(bars(plate), plate.w, plate.h, small, {
      strike: (b, x, v, solid) => this.strike(b, x, v, solid),
      knock: (x, _y, v, a, b) => this.knock(x, v, a, b),
      landed: (b) => this.land(b),
    });
    const root = getComputedStyle(document.documentElement);
    const lime: Look = {
      solid: parse(root.getPropertyValue("--color-accent-mark")),
      text: parse(getComputedStyle(plate.marks[0]?.el ?? set.h2).color),
    };
    this.barLooks = this.world.bars.map((b) => {
      const [solid, text] = paintOf(b.note, dark);
      return b.note < 0 ? lime : { solid, text };
    });
    this.looks = set.spans.map((_, i) => {
      const [solid, text] = paintOf(LETTER_NOTES[i % 4], dark);
      return { solid, text };
    });
    for (const [i, s] of set.spans.entries()) {
      const r = s.getBoundingClientRect();
      const w = own.find((q) => s.contains(q.el));
      const g = glyphs[i];
      this.world.add(
        i,
        g,
        r.left + g.cx * small,
        (w?.y ?? r.bottom - small * 0.3) + g.cy * small,
        big * CUT[i % 4],
      );
    }
    this.css = set.spans.map((s) => s.getAttribute("style"));
    if (!paint.load(plate, glyphs, paper, dark)) throw new Error("no gl");
    this.release = occupy();
    document.body.append(scenery(paint.canvas, true));

    const on = { signal: this.bye.signal, capture: true, passive: true };
    const end = (): void => this.end();
    this.shut = easyOut(end, (e) => this.mine(e));
    /* A finger that has just caught a letter must not also scroll the page. */
    addEventListener(
      "touchstart",
      (e) => {
        if ([...hands.values()].some((h) => h.body)) e.preventDefault();
      },
      { ...on, passive: false },
    );
    addEventListener(
      "pointermove",
      (e) => {
        this.pointer = { x: e.clientX, y: e.clientY };
      },
      on,
    );
    for (const t of ["scroll", "wheel", "resize"]) addEventListener(t, end, on);
    document.addEventListener("visibilitychange", end, on);
    paint.canvas.addEventListener("webglcontextlost", end, on);
    matchMedia("(prefers-color-scheme: dark)").addEventListener(
      "change",
      end,
      on,
    );
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener(
      "change",
      end,
      on,
    );
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Off the heading and into the hand. */
  pull(h: Hand): void {
    const b = this.world.bodies[h.i];
    if (b.mode === "held") return;
    const z = h.trail[h.trail.length - 1];
    this.world.hold(b, h.x, h.y);
    this.world.reach(b, z.x, z.y);
    h.body = b;
    for (const a of this.set.spans[h.i].getAnimations()) a.cancel();
    this.set.spans[h.i].style.visibility = "hidden";
    this.grip(h);
    /* In the same breath, so there is never a frame with neither or both. */
    this.draw();
  }

  private grip(h: Hand): void {
    try {
      this.paint.canvas.setPointerCapture(h.id);
    } catch {
      /* the pointer has gone; the window still hears its up */
    }
  }

  let(b: Body, vx: number, vy: number): void {
    this.lastUp = performance.now();
    const near = Math.hypot(b.x - b.homeX, b.y - b.homeY) < NEAR;
    if (near && Math.hypot(vx, vy) < THROWN) this.world.sendHome(b);
    else this.world.toss(b, vx, vy);
  }

  /** The letter under a point, if there is one in the air. */
  private at(x: number, y: number, slop: number): Body | undefined {
    let best: Body | undefined;
    let near = Infinity;
    for (const b of this.world.bodies) {
      if (b.mode !== "air" && b.mode !== "back") continue;
      const d = Math.hypot(b.x - x, b.y - y) - b.shape.r * this.world.size(b);
      if (d < slop && d < near) {
        near = d;
        best = b;
      }
    }
    return best;
  }

  /** Whether a press belongs to a letter. If it does, the letter is caught. */
  private mine(e: PointerEvent): boolean {
    const i = this.set.spans.findIndex((s) => s.contains(e.target as Node));
    /* One still in the heading: its own listeners have this. */
    if (i >= 0 && this.world.bodies[i].mode === "home") return true;
    const b = e.button
      ? undefined
      : this.at(e.clientX, e.clientY, e.pointerType === "touch" ? 26 : 12);
    if (b) {
      e.preventDefault();
      e.stopImmediatePropagation();
      swallow();
      if (hands.size === 0) listen();
      const h: Hand = {
        id: e.pointerId,
        i: b.i,
        body: b,
        x: e.clientX,
        y: e.clientY,
        lift: e.pointerType === "touch" ? 44 : 0,
        trail: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
      };
      hands.set(e.pointerId, h);
      this.world.hold(b, e.clientX, e.clientY);
      this.grip(h);
      return true;
    }
    /* While a letter is out, any other press asks for the page back and does
       nothing else. Once the last one is home only the glow is left, and a
       press then is about the page, so it isn't spent on ending this. */
    if (this.world.bodies.some((q) => q.mode !== "home")) {
      swallow();
      return false;
    }
    this.end();
    return true;
  }

  /** Up and away without a hand: how a key throws, and what a tap does. */
  hurl(i: number, most: number): void {
    const b = this.world.bodies[i];
    if (b.mode === "held") return;
    for (const a of this.set.spans[i].getAnimations()) a.cancel();
    this.set.spans[i].style.visibility = "hidden";
    this.lastUp = performance.now();
    this.world.hold(b, b.x, b.y);
    b.w = (Math.random() - 0.5) * 18;
    const high = Math.min(b.y - 40, this.world.H * 0.8, most);
    this.world.toss(
      b,
      90 + Math.random() * 240,
      -Math.sqrt(2 * G * Math.max(120, high)),
    );
    this.draw();
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.then ? Math.min(0.05, (now - this.then) / 1000) : DT;
    this.then = now;
    this.owed += dt;
    const w = this.world;
    const steps = Math.floor(this.owed / DT);
    this.owed -= steps * DT;
    const held = [...hands.values()].filter((h) => h.body);
    const from = held.map((h) => [h.body!.px, h.body!.py]);
    for (let k = 1; k <= steps; k++) {
      held.forEach((h, j) => {
        /* The hand is only heard once a frame. Walk it there, or a letter
           dragged fast would step clean over a line. */
        const z = h.trail[h.trail.length - 1];
        const lift = h.lift * Math.min(1, h.body!.t * 7);
        const [x, y] = from[j];
        w.reach(
          h.body!,
          x + ((z.x - x) * k) / steps,
          y + ((z.y - lift - y) * k) / steps,
        );
      });
      w.step();
    }
    this.breath = Math.min(6, this.breath + dt * 24);
    if (this.pace.late()) this.paint.coarser();
    this.draw();
    /* The canvas only stands in the way of the page while there is a letter
       under the pointer to be had, which is also how the hand shows. */
    const over = held.length
      ? "grabbing"
      : this.at(this.pointer.x, this.pointer.y, 6)
        ? "grab"
        : "";
    this.paint.canvas.style.pointerEvents = over ? "auto" : "none";
    this.paint.canvas.style.cursor = over;
    /* Hold the stage a beat past the release, so a pointer left resting on a
       row doesn't set that row off the moment the letter is home. */
    if (
      w.bodies.every((b) => b.mode === "home") &&
      w.bars.every((b) => !b.heat) &&
      hands.size === 0 &&
      performance.now() - this.lastUp > 600
    )
      this.end(true);
  };

  private draw(): void {
    this.paint.draw(this.world, this.looks, this.barLooks, this.ink);
  }

  private show(i: number): void {
    const css = this.css[i];
    if (css === null) this.set.spans[i].removeAttribute("style");
    else this.set.spans[i].setAttribute("style", css);
  }

  private land(b: Body): void {
    this.show(b.i);
    const s = this.set.spans[b.i];
    this.set.kick(s, s.getBoundingClientRect().left + (b.i % 2) * 99);
    this.own(b.i);
  }

  end(quiet = false): void {
    if (stage !== this) return;
    stage = undefined;
    this.bye.abort();
    this.shut();
    cancelAnimationFrame(this.raf);
    for (const b of this.world.bodies) if (b.mode !== "home") this.show(b.i);
    for (const h of [...hands.values()]) drop(h);
    this.paint.rest();
    if (document.hidden) chill();
    if (!quiet && this.out) stopAll();
    this.release();
  }

  /* ---- sound ---- */

  /** One open cue for the whole flight, taken the first time it is needed, so
      the notes ring into each other instead of cutting each other off. */
  private mouth(): boolean {
    if (!this.out)
      play({
        tier: "whisper",
        synth: (ctx, out) => {
          this.ctx = ctx;
          this.out = out;
        },
      });
    return this.out !== undefined;
  }

  private pan(x: number): AudioNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = Math.max(-0.5, Math.min(0.5, (x / this.world.W - 0.5) * 1.1));
    p.connect(this.out!);
    return p;
  }

  own(i: number): void {
    if (this.mouth()) this.set.strike(i, this.ctx!, this.out!);
  }

  private strike(b: Bar, x: number, v: number, solid: boolean): void {
    strikeBar(b, x, solid ? v : v * 0.5);
    const loud = Math.min(1, (v / 700) ** 0.6) * (solid ? 0.95 : 0.42);
    /* Four letters at once would be a rattle. Past two dozen notes a second
       only the hard ones speak. */
    if (this.breath < 1 && loud < 0.6) return;
    this.breath = Math.max(0, this.breath - 1);
    if (!this.mouth()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = hz(b.note);
    const to = this.pan(x);
    /* A struck wooden bar: the fundamental, and the next mode of the bar two
       octaves up, which is gone before you can name it. High notes are held
       down, because an ear is not. */
    const level = loud * Math.min(1.15, (523 / f) ** 0.4);
    const u = (x - b.x0) / (b.x1 - b.x0);
    const bright = 0.14 + 0.2 * Math.abs(u - 0.5) + 0.1 * loud;
    for (const [mult, peak, tail] of [
      [1, 0.8, b.tail * 0.9],
      [3.93, bright, 0.09],
    ]) {
      if (f * mult > 9000) continue;
      const o = ctx.createOscillator();
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(1e-4, t);
      g.gain.exponentialRampToValueAtTime(
        Math.max(2e-4, peak * level),
        t + 0.003,
      );
      g.gain.exponentialRampToValueAtTime(1e-4, t + tail);
      o.connect(g).connect(to);
      o.start(t);
      o.stop(t + tail);
    }
  }

  /** Wood on wood: two dull modes and no ring at all. The smaller the
      blocks, the higher they knock. */
  private knock(x: number, v: number, a: Body, b?: Body): void {
    const loud = Math.min(1, (v / 1100) ** 0.8) * 0.5;
    if (loud < 0.04 || this.breath < 1 || !this.mouth()) return;
    this.breath--;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const to = this.pan(x);
    const f = b ? 1150 / Math.sqrt(CUT[a.i] * CUT[b.i]) ** 2 : 620 / CUT[a.i];
    for (const [mult, peak, tail] of [
      [1, 0.7, 0.05],
      [1.71, 0.4, 0.028],
      [2.9, 0.2, 0.012],
    ]) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(f * mult * 1.25, t);
      o.frequency.exponentialRampToValueAtTime(f * mult, t + 0.012);
      const g = ctx.createGain();
      g.gain.setValueAtTime(1e-4, t);
      g.gain.exponentialRampToValueAtTime(peak * loud, t + 0.0015);
      g.gain.exponentialRampToValueAtTime(1e-4, t + tail);
      o.connect(g).connect(to);
      o.start(t);
      o.stop(t + tail);
    }
  }
}
