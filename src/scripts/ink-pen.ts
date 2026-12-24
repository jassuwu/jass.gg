/**
 * THE FRIEND HANDS YOU THE PEN. The name on this page signs itself; rest on
 * it and it does it again, only this time the ink stays wet, and the pen that
 * wrote it is in your hand.
 *
 * TWO DOORS, the site's own. Resting on the name is the whisper: the letters
 * go liquid and whatever crosses them drags them about, no button needed.
 * Moving off gives the plain name back. Pressing is the ask: from then on the
 * whole page is paper. Slow strokes go down fat and pool, fast ones thin out
 * and run dry into bristles, a stroke that ends in a flick throws drops, and
 * anything left too thick runs down the page. Where it meets print, the print
 * drinks it, letter by letter along the line; where it is dragged through
 * print, the words smear like the ink they are.
 *
 * NOTHING OF THE PAGE IS TOUCHED. It is one canvas over the document, holding
 * a photograph of the words so it can bend them (see ink-page.ts). The links
 * under it still work. Remove the canvas and the page is what it was, which
 * is why every exit can be instant and none of them can leave a mark.
 *
 * THE EASY OUT, with one word changed. Everywhere else on this site a press
 * anywhere ends the act. Here a press is how you write, so the exit is a
 * press that goes nowhere: a click, a tap. Travel five pixels and it was a
 * stroke. Escape, a second finger, a resize and a hidden tab end it as they
 * always do, and if the pen just lies there the ink goes off by itself.
 */
import { mix, pour, type Capsule, type Ink, type Pot } from "./ink";
import { CHASE, evaporate, LIFT, sign } from "./ink-arrive";
import { photograph, signature } from "./ink-page";
import { scratch } from "./ink-scratch";
import { easyOut, scenery, spend, takeKeys, type Claim } from "./friend";
import { context, isMuted, play, stopAll } from "./sound";

/* ---- the hand ---- */

/** How far from where it landed, in CSS px, a press becomes a stroke. A thumb
    on its way off the glass wanders further than a mouse does. */
const STROKE = 5;
const THUMB = 11;
/** CSS px per simulation cell. A thin fast stroke is two or three of these. */
const CELL = 0.75;
/** A press held this long without travel is a blot, not a goodbye. */
const HELD = 380;
/** A tap this soon after a stroke, and this near it, is the dot on an i. */
const DOTTING = 1500;
const BESIDE = 130;
/** How far off the name still counts as resting on it. */
const NEAR = 26;
/** How fast the arrow keys move the pen, in CSS px a second. */
const KNOB = 430;
/** The pen has been put down: this long since the last ink. */
const PUT_DOWN = 6500;
/** What dries in a second while the pen is out. The arrival's ink goes off in
    a few, because it is on its way to being the plain name; at that rate a
    stroke was flat colour before the next one was finished, and flat ink is a
    marker. At this one a page of it is still wet when the pen is put down. */
const HELD_WET = 0.004;
/** How long the ink takes to go off by itself, and when merely let go of. */
const GO_OFF = 1500;
const LET_GO = 520;
/** And when it is sent away, which is at once for everything but the eye. */
const SINK = 340;

/** Brush radius against hand speed. A slow hand leans, a fast one skims. */
const lean = (v: number): number => 1.15 + 6.1 / (1 + (v / 330) ** 1.15);

/** Pixels of stroke a full brush covers before the bristles show. */
const LOAD = 1500;

/* ---- the drops ---- */

interface Run {
  x: number;
  y: number;
  r: number;
  /** Seconds before it lets go, then seconds it has been going. */
  wait: number;
  t: number;
  seed: number;
}
interface Fly {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
}

/** Cheap repeatable noise in 0..1. */
const noise = (n: number): number => {
  const i = Math.floor(n);
  const f = n - i;
  const h = (k: number): number => {
    const s = Math.sin(k * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
  return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
};

const dot = (x: number, y: number, r: number): Capsule => ({
  x0: x,
  y0: y,
  x1: x,
  y1: y,
  r0: r,
  r1: r,
});

/* ---- the pen, as an object ---- */

/* A dip pen in the page's own two colours, drawn with the tip at the origin
   and leaning the way a right hand holds one. Only the metal wears lime, and
   only because it has just been in the ink. */
const NIB = `<svg aria-hidden="true" width="92" height="128" viewBox="-12 -116 92 128" fill="none" stroke="var(--color-foreground)" stroke-width="1.3" stroke-linejoin="miter">
<g transform="rotate(33)">
<path d="M-3.6 -36 L-4.6 -110 L0 -116 L4.4 -110 L3.6 -36 Z" fill="var(--color-background)"/>
<path d="M-4.4 -36 H4.4 V-27 H-4.4 Z" fill="var(--color-foreground)"/>
<path d="M0 0 L-5.4 -17 L-3.8 -27 H3.8 L5.4 -17 Z" fill="var(--color-background)"/>
<path d="M0 0 L-3.6 -11.4 L3.6 -11.4 Z" fill="var(--color-accent-mark)" stroke="none"/>
<path d="M0 0 L-5.4 -17 L-3.8 -27 M0 0 L5.4 -17 L3.8 -27 M0 -3 V-16"/>
<path d="M-1.2 -18.4 H1.2 V-16 H-1.2 Z" fill="var(--color-foreground)" stroke="none"/>
</g></svg>`;

/* While the pen is out the cursor is the pen, a drag must not select or
   scroll, and that is all. One element, removed with everything else. */
const CSS = `html,body{touch-action:pinch-zoom;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;overscroll-behavior:none}`;
const CURSOR = `@media (hover:hover){*{cursor:none!important}}`;

/* ---- the sound of it ---- */

/**
 * A wet nib. The dry scratch in Wordmark.astro is timed to letters that are
 * known in advance; this one follows a hand, so it is the same friction with
 * its envelope left open: noise through a paper-shaped band, louder with
 * speed, duller when the stroke is fat. Drops are a short falling sine, which
 * is all a drop is. The bus owns the volume, the gate and the mute.
 */
interface Nib {
  drag(speed: number, r: number): void;
  drop(r: number): void;
  /** The bus closes the mouth; this is the breath behind it. */
  stop(): void;
}
function voice(): Nib | undefined {
  if (!context() || isMuted()) return;
  let nib: Nib | undefined;
  play({
    tier: "full",
    level: 0.32,
    synth: (ctx, out) => {
      const n = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(band);
      band.connect(g);
      g.connect(out);
      src.start();
      nib = {
        stop: () => src.stop(ctx.currentTime + 0.1),
        drag(speed, r) {
          const t = ctx.currentTime;
          const loud = Math.min(1, speed / 1600);
          g.gain.setTargetAtTime(speed < 20 ? 0 : 0.05 + loud * 0.4, t, 0.025);
          band.frequency.setTargetAtTime(700 + loud * 2300 - r * 40, t, 0.03);
        },
        drop(r) {
          const t = ctx.currentTime;
          const o = ctx.createOscillator();
          const e = ctx.createGain();
          const f = 1500 / Math.max(1, r) + 260;
          o.frequency.setValueAtTime(f * 0.7, t);
          o.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.055);
          e.gain.setValueAtTime(0, t);
          e.gain.linearRampToValueAtTime(Math.min(0.35, 0.07 * r), t + 0.006);
          e.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
          o.connect(e);
          e.connect(out);
          o.start(t);
          o.stop(t + 0.12);
        },
      };
    },
  });
  return nib;
}

/* ---- the act ---- */

export interface Ask {
  /** Pointer position in client px, and whether it is already pressed. */
  x: number;
  y: number;
  /** "pen" when it was asked for; "rest" when a cursor only lingered. */
  how: "rest" | "pen";
  touch: boolean;
  /** Asked for with a key, so held with the keys. */
  keys?: boolean;
}

let live = false;

/** The pen comes off the name, and the name is whole: the inline script's own
    ending, early. */
function lift(sig: SVGSVGElement): void {
  sig.classList.remove("signing", "go");
  stopAll();
}

/* A pointer on the name is only a hint, but it is a hint half a second long,
   and mixing the ink takes about that on a cold GPU. If nobody asks for it,
   it goes down the sink. */
let pot: Promise<Pot | undefined> | undefined;
let sink: number | undefined;
/* A mix that failed is not kept: the next asker gets a fresh try. */
function fill(): Promise<Pot | undefined> {
  return (pot ??= mix(true).then((p) => {
    if (!p) pot = undefined;
    return p;
  }));
}
export function warm(): void {
  if (live) return;
  fill();
  clearTimeout(sink);
  sink = window.setTimeout(() => {
    void pot?.then((p) => p?.lose());
    pot = undefined;
  }, 15e3);
}

/**
 * Take the pen. The stylesheet's pen starts at once, whatever else is ready:
 * the reader asked the name for something and the name answers. The ink joins
 * as soon as it is mixed and catches up with whatever has been written.
 */
export async function take(
  sig: SVGSVGElement,
  ask: Ask,
  wait: Claim,
  started: () => void,
): Promise<void> {
  const asked = performance.now();
  started();
  play({ tier: "whisper", synth: scratch });

  /* The reader may leave while the shaders compile. Nobody waits for the
     driver then, and the ink is kept, so asking again gets it at once. */
  void wait.gone.then(() => lift(sig));
  const follow = (e: PointerEvent): void => {
    if (ask.keys) return;
    ask.x = e.clientX;
    ask.y = e.clientY;
  };
  const wide = innerWidth;
  const bent = (): void => {
    if (innerWidth !== wide) wait.drop();
  };
  addEventListener("pointermove", follow, true);
  addEventListener("resize", bent);

  const vw = document.documentElement.clientWidth;
  const tall = document.documentElement.scrollHeight;
  /* The whole document when it fits, so a scroll takes the ink with the
     paper; a very long page gets the screenful it was asked on, and some. */
  const H = Math.min(tall, innerHeight * 2.2, 4096);
  const oy = Math.max(0, Math.min(tall - H, scrollY - (H - innerHeight) / 2));
  /* Seven million pixels is the most this will light. Past that the ink is
     drawn a little softer than the page rather than a little later. */
  const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(7e6 / (vw * H)));
  let release: (() => void) | undefined;
  let ink: Ink | undefined;
  try {
    const shot = photograph(sig, [0, oy, vw, H], ratio);
    /* Where the print is, at a third of the size, for drops that have to feel
       their way over it. */
    const small = photograph(sig, [0, oy, vw, H], 1 / 3, { read: true }).canvas;
    const map = small
      .getContext("2d")!
      .getImageData(0, 0, small.width, small.height);
    clearTimeout(sink);
    const mixed = await Promise.race([fill(), wait.gone]);
    if (mixed) release = wait.keep();
    if (mixed && release) {
      pot = undefined;
      ink = pour(mixed, {
        width: vw,
        height: H,
        ratio,
        cell: CELL,
        page: shot.canvas,
        colors: shot.colors,
      });
      if (ink) {
        live = true;
        write(sig, ask, ink, map, { vw, H, oy, tall, wide, asked }, release);
      }
    }
    /* the GPU has its copy */
    shot.canvas.width = 0;
  } catch (error) {
    /* no ink today; the name is still the name */
    console.error(error);
    for (const el of document.querySelectorAll("[data-ink]")) el.remove();
    ink?.dispose();
    ink = undefined;
  }
  removeEventListener("pointermove", follow, true);
  removeEventListener("resize", bent);
  if (ink) return;
  live = false;
  /* The stage goes back without a word, so a dry signing gets to finish. */
  (release ?? wait.keep())?.();
  if (pot) warm();
}

/** The measurements an act is made with, taken once. */
interface Sheet {
  vw: number;
  H: number;
  oy: number;
  tall: number;
  wide: number;
  asked: number;
}

/** The act itself, from the first drop to the last. */
function write(
  sig: SVGSVGElement,
  ask: Ask,
  ink: Ink,
  map: ImageData,
  { vw, H, oy, tall, wide, asked }: Sheet,
  release: () => void,
): void {
  const { canvas, tune } = ink;
  tune.bleed = 0.5;
  tune.tint = 0.75;
  tune.evaporate = HELD_WET;
  tune.run = 0.024;
  const wet = ink;

  const { data, width: MW, height: MH } = map;
  const print = (x: number, y: number): number => {
    const i = Math.floor(x / 3);
    const j = Math.floor(y / 3);
    if (i < 0 || j < 0 || i >= MW || j >= MH) return 0;
    return data[(j * MW + i) * 4 + 3]! / 255;
  };

  /* ---- what is on screen ---- */

  const sheet = document.createElement("style");
  sheet.setAttribute("data-ink", "");
  sheet.textContent = CSS + CURSOR;
  document.head.append(sheet);
  canvas.setAttribute("data-ink", "");
  canvas.style.cssText = `position:absolute;left:0;top:${oy}px;width:${vw}px;height:${H}px;pointer-events:none;z-index:5`;
  document.body.append(scenery(canvas));
  /* The pen leans over the edge of the paper, and the page must not grow to
     make room for it. */
  const desk = document.createElement("div");
  desk.setAttribute("data-ink", "");
  desk.style.cssText = `position:absolute;left:0;top:0;width:${vw}px;height:${tall}px;overflow:hidden;overflow:clip;pointer-events:none;z-index:6`;
  const nib = document.createElement("div");
  nib.style.cssText =
    "position:absolute;left:0;top:0;width:0;height:0;will-change:transform";
  nib.innerHTML = NIB;
  const art = nib.firstElementChild as SVGElement;
  art.style.cssText =
    "position:absolute;left:-12px;top:-116px;transform-origin:12px 116px;display:block;max-width:none";
  desk.append(nib);
  document.body.append(desk);
  if (ask.keys) takeKeys(nib, sig.parentElement?.textContent?.trim() ?? "");
  else scenery(desk);

  const at = signature(sig);
  const box = sig.getBoundingClientRect();
  const name = {
    x0: box.left + scrollX,
    y0: box.top + scrollY - oy,
    x1: box.right + scrollX,
    y1: box.bottom + scrollY - oy + box.height * 0.2,
  };

  tune.well = [name.x0 - 46, name.y0 - 46, name.x1 + 46, name.y1 + 30];

  /* ---- state ---- */

  let how = ask.how;
  let clock = 0; // ms since the first frame, in simulated time
  let signedTo = 0;
  let down = false;
  let pressedAt = 0;
  let travel = 0;
  let stroked = false;
  let lastInk = 0;
  let lastMove = 0;
  let leaving = -1;
  let leaveFor = GO_OFF;
  let ended = false;

  /* Pointer in canvas space, and the queue of places it has been. */
  const here = {
    x: ask.x + scrollX,
    y: ask.y + scrollY - oy,
    p: 0,
    pen: false,
  };
  const path: Array<{ x: number; y: number; p: number }> = [];
  /* The brush trails the hand by a breath, which is what rounds a mouse. */
  const tip = { x: here.x, y: here.y, vx: 0, vy: 0, v: 0, r: 1.6, left: 1 };
  let fast = { vx: 0, vy: 0, v: 0, t: -1 };

  const runs: Run[] = [];
  const flies: Fly[] = [];
  const load = new Map<number, number>();
  let blot = 0;
  let dipped = false;
  let sing: Nib | undefined;

  /* DOWN is down for whoever is holding the page. An upright screen leaves it
     alone. A phone that volunteers its tilt gets ink that runs to the low
     side (one that wants a permission dialog first does not get asked: that
     is a form, not a pen). And a window that is shoved leaves its ink
     behind, the way a tray does. */
  const fall = tune.fall;
  let tilted: [number, number] = [0, 1];
  let sx = screenX;
  let sy = screenY;
  const shove = [0, 0];
  const settle = (): void => {
    const dx = screenX - sx;
    const dy = screenY - sy;
    sx = screenX;
    sy = screenY;
    shove[0] = shove[0]! * 0.9 - Math.max(-60, Math.min(60, dx)) * 0.09;
    shove[1] = shove[1]! * 0.9 - Math.max(-60, Math.min(60, dy)) * 0.09;
    for (const i of [0, 1] as const)
      fall[i] += (tilted[i] + shove[i]! - fall[i]) * 0.2;
  };

  /* The box the ink has reached, grown as it goes. Work stays inside it. */
  const reach: [number, number, number, number] = [
    name.x0 - 40,
    name.y0 - 40,
    name.x1 + 60,
    name.y1 + 50,
  ];
  const grow = (x: number, y: number, m: number): void => {
    /* the print carries ink sideways much further than anything else does */
    reach[0] = Math.min(reach[0], x - m - 130);
    reach[1] = Math.min(reach[1], y - m - 24);
    reach[2] = Math.max(reach[2], x + m + 130);
    reach[3] = Math.max(reach[3], y + m + 40);
  };

  /* ---- laying ink ---- */

  const drip = (x: number, y: number, r: number, wait: number): void => {
    if (runs.length < 60)
      runs.push({ x, y, r, wait, t: 0, seed: Math.random() * 1e3 });
  };

  const splat = (x: number, y: number, r: number, a: number): void => {
    grow(x, y, r * 6);
    wet.stamp(
      dot(x, y, r),
      { body: 1, volume: Math.min(3, 0.7 + r * 0.28), reach: 0, damp: 1 },
      { add: true, soft: 1 },
    );
    /* A crown, thrown mostly the way it was already going. */
    const n = Math.round(3 + r * 1.4);
    for (let i = 0; i < n; i++) {
      const th = a + (Math.random() - 0.5) * (i % 3 ? 1.7 : 6.28);
      const l = r * (1.25 + Math.random() * 1.5);
      const w = r * (0.12 + Math.random() * 0.2);
      wet.stamp(
        {
          x0: x,
          y0: y,
          x1: x + Math.cos(th) * l,
          y1: y + Math.sin(th) * l,
          r0: w * 1.6,
          r1: Math.max(0.7, w),
        },
        { body: 1, volume: 0.7, reach: 0, damp: 1 },
        { soft: 0.9 },
      );
      if (Math.random() < 0.55) {
        const far = l + r * (0.6 + Math.random() * 2.2);
        wet.stamp(
          dot(
            x + Math.cos(th) * far,
            y + Math.sin(th) * far,
            Math.max(1, w * 1.1),
          ),
          { body: 1, volume: 1.1, reach: 0, damp: 1 },
          { soft: 0.8 },
        );
      }
    }
    sing?.drop(r);
    if (r > 4.2) drip(x, y + r * 0.7, r * 0.62, 0.12 + Math.random() * 0.4);
  };

  const fling = (vx: number, vy: number, n: number): void => {
    const v = Math.hypot(vx, vy);
    const a = Math.atan2(vy, vx);
    for (let i = 0; i < n && flies.length < 80; i++) {
      const th = a + (Math.random() + Math.random() - 1) * 0.42;
      const s = Math.min(v, 2600) * (0.18 + Math.random() * 0.62);
      flies.push({
        x: tip.x,
        y: tip.y,
        z: 2,
        vx: Math.cos(th) * s,
        vy: Math.sin(th) * s,
        vz: 150 + Math.random() * 230,
        r: 1.4 + Math.random() ** 2.2 * 5.6,
      });
    }
    lastInk = clock;
  };

  /** One four-millisecond piece of hand. */
  const move = (x: number, y: number, p: number, dt: number): void => {
    const px = tip.x;
    const py = tip.y;
    const k = 1 - Math.exp(-dt / 0.013);
    tip.x += (x - tip.x) * k;
    tip.y += (y - tip.y) * k;
    const dx = tip.x - px;
    const dy = tip.y - py;
    const d = Math.hypot(dx, dy);
    const kv = 1 - Math.exp(-dt / 0.03);
    tip.vx += (dx / dt - tip.vx) * kv;
    tip.vy += (dy / dt - tip.vy) * kv;
    tip.v = Math.hypot(tip.vx, tip.vy);

    /* A whip: the hand stops, the ink does not. */
    if (tip.v > fast.v || clock - fast.t > 140)
      fast = { vx: tip.vx, vy: tip.vy, v: tip.v, t: clock };
    if (
      how === "pen" &&
      fast.v > (down ? 2100 : 2600) &&
      tip.v < fast.v * 0.45 &&
      stroked
    ) {
      fling(fast.vx, fast.vy, 2 + Math.round(fast.v / 700));
      fast = { vx: 0, vy: 0, v: 0, t: clock };
    }

    const inkwell =
      tip.x > name.x0 - 6 &&
      tip.x < name.x1 + 6 &&
      tip.y > name.y0 - 4 &&
      tip.y < name.y1 + 6;
    dipped = inkwell;
    if (inkwell) tip.left = 1;

    if (d < 0.02) return;
    const cap: Capsule = {
      x0: px,
      y0: py,
      x1: tip.x,
      y1: tip.y,
      r0: 0,
      r1: 0,
    };
    if (!down) {
      /* The pen in the air still stirs whatever is wet beneath it. */
      if (how === "rest" || inkwell) {
        const s = Math.min(1, 520 / Math.max(tip.v, 1));
        wet.push({ ...cap, r0: 7, r1: 7 }, tip.vx * s, tip.vy * s);
        grow(tip.x, tip.y, 24);
      }
      return;
    }

    const want = lean(tip.v) * (here.pen ? 0.35 + 1.3 * p : 1);
    const r0 = tip.r;
    tip.r += (want - tip.r) * (1 - Math.exp(-dt / 0.045));
    tip.left = Math.max(0, tip.left - d / LOAD);
    const dry = Math.max(0, 0.42 - tip.left) / 0.42;
    cap.r0 = r0;
    cap.r1 = tip.r;
    wet.stamp(
      cap,
      {
        body: 1,
        volume: (0.62 + tip.r * 0.11) * (1 - dry * 0.75),
        reach: 0,
        damp: 1,
      },
      { soft: Math.min(1.5, 0.5 + tip.r * 0.3), bristle: dry * 0.62 },
    );
    const s = Math.min(0.62, 420 / Math.max(tip.v, 1));
    const w = tip.r * 1.5 + 5;
    wet.push({ ...cap, r0: w, r1: w }, tip.vx * s, tip.vy * s);
    grow(tip.x, tip.y, tip.r * 2);
    lastInk = clock;

    /* What the stroke leaves too much of runs. Counted on a coarse grid, and
       some places on the paper let go sooner than others. */
    const cell = Math.floor(tip.x / 13) + Math.floor(tip.y / 13) * 4096;
    const sum = (load.get(cell) ?? 0) + tip.r * tip.r * d * (1 - dry);
    const luck = noise(cell * 0.731 + 3.1);
    if (sum > 330 + 1500 * luck) {
      load.set(cell, -900);
      drip(tip.x, tip.y + tip.r * 0.6, 2 + tip.r * (0.2 + 0.24 * luck), 0.25);
    } else load.set(cell, sum);
  };

  /* ---- one step of everything ---- */

  const STEP = 1 / 60;
  const tick = (): void => {
    clock += STEP * 1000;
    settle();

    /* the signature, written wet under the stylesheet's own pen */
    if (signedTo <= LIFT) {
      const behind = performance.now() - asked - signedTo > STEP * 2000;
      const next = signedTo + STEP * 1000 * (behind ? CHASE : 1);
      const t = sign(wet, at, 0, oy, signedTo, next, 0.86);
      signedTo = next;
      if (t && ask.touch && !down) {
        here.x = tip.x = t[0];
        here.y = tip.y = t[1];
      }
      /* and one drop too many on the last letter: the page's first sip */
      if (signedTo > LIFT)
        drip(at.x + (1447 + 420) * at.k, at.y - oy + 1, 3.1, 0.35);
    }
    /* The name is the inkwell. It does not go off while the pen is out. */
    if (leaving < 0)
      wet.stamp(
        {
          x0: name.x0,
          y0: (name.y0 + name.y1) / 2,
          x1: name.x1,
          y1: (name.y0 + name.y1) / 2,
          r0: 26,
          r1: 26,
        },
        { body: 0, volume: 0, reach: 0, damp: 0.9 },
        /* fading out, because the print is only dragged where it is damp, and
           a line round the name is where the dragging would stop */
        { soft: 22 },
      );

    if (ask.keys) steer();

    /* the hand, resampled evenly between the places it was seen */
    const pts = path.length ? path.splice(0) : [{ ...here }];
    const N = Math.max(4, pts.length);
    let last = { x: tip.x, y: tip.y, p: here.p };
    {
      const from = prev ?? pts[0]!;
      const all = [from, ...pts];
      for (let i = 1; i <= N; i++) {
        const u = (i / N) * (all.length - 1);
        const j = Math.min(all.length - 2, Math.floor(u));
        const f = u - j;
        const a = all[j]!;
        const b = all[j + 1]!;
        last = {
          x: a.x + (b.x - a.x) * f,
          y: a.y + (b.y - a.y) * f,
          p: a.p + (b.p - a.p) * f,
        };
        move(last.x, last.y, last.p, STEP / N);
      }
      prev = last;
    }

    /* a held pen keeps giving */
    if (down && tip.v < 45) {
      blot = Math.min(1, blot + STEP / 2.4);
      const r = 3 + 19 * Math.sqrt(blot);
      wet.stamp(
        dot(tip.x, tip.y, r),
        { body: 1, volume: 0.16, reach: 0, damp: 1 },
        { add: true, soft: 1.6 },
      );
      grow(tip.x, tip.y, r * 2);
      lastInk = clock;
      if (blot > 0.22 && Math.random() < 0.03)
        drip(
          tip.x + (Math.random() - 0.5) * r * 1.2,
          tip.y + r * 0.7,
          2.6 + r * 0.14,
          0.05,
        );
    } else blot = Math.max(0, blot - STEP * 3);

    sing?.drag(down ? tip.v : 0, tip.r);

    /* drops in the air */
    for (let i = flies.length - 1; i >= 0; i--) {
      const f = flies[i]!;
      f.vz -= 1500 * STEP;
      f.z += f.vz * STEP;
      f.x += f.vx * STEP;
      f.y += f.vy * STEP;
      if (f.z > 0) {
        grow(f.x, f.y - f.z, f.r * 3);
        continue;
      }
      flies.splice(i, 1);
      if (f.x > -20 && f.x < vw + 20 && f.y > -20 && f.y < H + 20)
        splat(f.x, f.y, f.r, Math.atan2(f.vy, f.vx));
    }

    /* and drops on the page, letting go one after another */
    for (let i = runs.length - 1; i >= 0; i--) {
      const q = runs[i]!;
      if ((q.wait -= STEP) > 0) continue;
      q.t += STEP;
      const on = print(q.x, q.y + q.r);
      /* It hesitates. Paper does, and letters more so. */
      const grip = 0.25 + 1.5 * noise((q.x + q.y) * 0.055 + q.seed) - on * 0.45;
      const v = 21 * (q.r / 2.4) ** 2.3 * Math.max(0.05, grip);
      const g = Math.hypot(fall[0], fall[1]);
      const dy = Math.min(5, v * STEP * g);
      const sway = (noise((q.x + q.y) * 0.035 + q.seed * 3) - 0.5) * 0.55 * dy;
      const x = q.x + (fall[0] * dy - fall[1] * sway) / (g || 1);
      const y = q.y + (fall[1] * dy + fall[0] * sway) / (g || 1);
      wet.stamp(
        { x0: q.x, y0: q.y, x1: x, y1: y, r0: q.r * 0.6, r1: q.r * 0.6 },
        { body: 1, volume: 0.62, reach: 0, damp: 1 },
        { soft: 1 },
      );
      q.x = x;
      q.y = y;
      q.r -= dy * (0.0085 + on * 0.02) + STEP * 0.05;
      grow(q.x, q.y, 14);
      if (q.r < 1.35 || y > H + 10 || q.t > 14) {
        wet.stamp(
          dot(q.x, q.y, Math.max(1.7, q.r * 1.15)),
          { body: 1, volume: 1.9, reach: 0, damp: 1 },
          { soft: 1 },
        );
        runs.splice(i, 1);
        continue;
      }
      /* two that meet are one, and heavier */
      for (let j = runs.length - 1; j > i; j--) {
        const o = runs[j]!;
        if (o.wait <= 0 && Math.hypot(o.x - q.x, o.y - q.y) < q.r + o.r) {
          q.r = Math.min(6, Math.cbrt(q.r ** 3 + o.r ** 3));
          runs.splice(j, 1);
        }
      }
    }

    /* going */
    if (leaving < 0) {
      if (
        how === "pen" &&
        !down &&
        clock - lastInk > PUT_DOWN * (ask.keys ? 2 : 1) &&
        clock - lastMove > 1200
      )
        leave(GO_OFF);
      /* or a cursor was parked on the name and its owner is reading */
      if (how === "rest" && clock - lastMove > PUT_DOWN) leave(GO_OFF);
    } else {
      const dry = Math.min(1, (clock - leaving) / leaveFor);
      evaporate(tune, dry);
      tune.heal = 1 - 0.2 * Math.min(1, dry * 2);
      tune.gloss = 1 - dry;
      tune.tint = 0.75 * (1 - Math.min(1, dry * 1.6));
      if (dry >= 1) end();
    }
    /* A wet stroke crossed by its own pen should close up, not wander off:
       writing has to stay readable. Print and the name get no such mercy. */
    tune.grip = down && !dipped ? 0.3 : 1;
    if (!ended) {
      wet.region(...reach);
      wet.step(STEP);
    }
  };
  let prev: { x: number; y: number; p: number } | undefined;

  const paint = (): void => {
    for (const f of flies)
      wet.bead(
        {
          x0: f.x - f.vx * 0.008,
          y0: f.y - f.z - (f.vy - f.vz) * 0.008,
          x1: f.x,
          y1: f.y - f.z,
          r0: f.r * 0.55,
          r1: f.r,
        },
        1 + f.r * 0.2,
      );
    for (const q of runs)
      if (q.wait <= 0)
        wet.bead(
          {
            x0: q.x - fall[0] * q.r * 0.9,
            y0: q.y - fall[1] * q.r * 0.9,
            x1: q.x,
            y1: q.y,
            r0: q.r * 0.7,
            r1: q.r,
          },
          Math.min(3.4, 0.9 + q.r * 0.38),
        );
    wet.draw([scrollY - oy - 40, scrollY - oy + innerHeight + 40]);
  };

  /* ---- the pen in the hand ---- */

  let tilt = 0;
  const carry = (): void => {
    const sway = Math.max(-26, Math.min(26, -tip.vx * 0.018));
    tilt += ((leaving < 0 ? sway : sway + 24) - tilt) * 0.16;
    const lift = down ? 0 : 5;
    nib.style.transform = `translate(${here.x + lift * 0.6}px,${here.y + oy - lift}px)`;
    art.style.transform = `rotate(${tilt}deg)`;
    nib.style.opacity = leaving < 0 ? "1" : "0";
  };
  nib.style.transition = "opacity 160ms ease-out";

  let raf = 0;
  let then = performance.now();
  let owed = 0;
  let late = 0;
  let softer = 2;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    /* Two dozen slow frames is a GPU that cannot keep up, not a hiccup. A
       softer drop beats a stuttering one, twice at most. */
    late = Math.max(0, late + (now - then > 40 && now - then < 200 ? 1 : -0.5));
    if (late > 24 && softer > 0) {
      late = 0;
      softer--;
      wet.soften();
    }
    owed = Math.min(owed + (now - then) / 1000, STEP * 3);
    then = now;
    let ran = false;
    while (owed >= STEP && !ended) {
      tick();
      owed -= STEP;
      ran = true;
    }
    if (ended) return;
    carry();
    if (ran) paint();
  };

  /* ---- the ways out ---- */

  /** The ink goes off by itself: a natural end, and the only slow one. */
  function leave(ms: number): void {
    if (leaving >= 0) return;
    leaving = clock;
    /* a cursor that left at once still gets the whole word written */
    leaveFor = Math.max(ms, LIFT + 60 - clock);
    tune.well = [0, 0, 0, 0];
    down = false;
    sheet.textContent = CSS;
  }
  /** Everything, now. */
  function end(): void {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    for (const off of offs) off();
    /* The page is the reader's again from here. The ink only takes a moment
       to sink out of sight, over a name that is already back. */
    const gone = (): void => {
      wet.dispose();
      desk.remove();
    };
    if (document.hidden) gone();
    else {
      for (const el of [canvas, desk])
        el.animate(
          { opacity: [1, 0] },
          { duration: SINK, easing: "ease-in-out", fill: "forwards" },
        );
      setTimeout(gone, SINK);
    }
    sheet.remove();
    lift(sig);
    sing?.stop();
    live = false;
    release();
  }

  const offs: Array<() => void> = [];
  const on = <K extends keyof WindowEventMap>(
    k: K,
    f: (e: WindowEventMap[K]) => void,
  ): void => {
    addEventListener(k, f, { capture: true, passive: false });
    offs.push(() => removeEventListener(k, f, true));
  };

  const from = { x: 0, y: 0 };
  /** The nib meets the paper, wherever the hand is now. */
  function press(): void {
    down = true;
    stroked = true;
    travel = 0;
    blot = 0;
    pressedAt = clock;
    prev = undefined;
    path.length = 0;
    from.x = tip.x = here.x;
    from.y = tip.y = here.y;
    tip.vx = tip.vy = tip.v = 0;
    fast.v = 0;
    tip.r = 1.5;
    tip.left = 1;
    /* On a hover device the bus woke long ago or wakes on this very press's
       release; either way the nib asks again at each stroke. */
    sing ??= voice();
  }

  /* THE KEYBOARD'S HAND. The arrows are the two knobs of a toy everybody has
     held: the nib is on the paper and goes where it is told. Shift lifts it,
     Space leans on it until it blots, Enter puts it away. */
  const keys = new Set<string>();
  let raised = false;
  let kx = 0;
  let ky = 0;
  function steer(): void {
    const x = +keys.has("ArrowRight") - +keys.has("ArrowLeft");
    const y = +keys.has("ArrowDown") - +keys.has("ArrowUp");
    const v = KNOB / (Math.hypot(x, y) || 1);
    const ease = 1 - Math.exp(-STEP / 0.12);
    kx += (x * v - kx) * ease;
    ky += (y * v - ky) * ease;
    const moving = Math.hypot(kx, ky) > 30;
    const inking = !raised && (moving || keys.has(" "));
    if (inking && !down) press();
    else if (!inking && down && id === -1) down = false;
    if (!moving) return;
    const top = scrollY - oy;
    here.x = Math.min(vw - 8, Math.max(8, here.x + kx * STEP));
    here.y = Math.min(
      top + innerHeight - 8,
      Math.max(top + 8, here.y + ky * STEP),
    );
    path.push({ x: here.x, y: here.y, p: 0.5 });
    lastMove = clock;
  }
  if (ask.keys) {
    on("keydown", (e) => {
      /* With one of these down, macOS never says the others came up. */
      if (e.ctrlKey || e.metaKey || e.altKey) return keys.clear();
      raised = e.shiftKey;
      if (e.key === "Enter" && !e.repeat) end();
      else if (e.key !== " " && !e.key.startsWith("Arrow")) return;
      e.preventDefault();
      if (leaving >= 0) end();
      keys.add(e.key);
    });
    on("keyup", (e) => {
      raised = e.shiftKey;
      keys.delete(e.key);
    });
    on("blur", () => keys.clear());
  }

  let id = -1;
  const near = (x: number, y: number): boolean =>
    x > name.x0 - NEAR &&
    x < name.x1 + NEAR &&
    y > name.y0 - NEAR &&
    y < name.y1 + NEAR;
  /* where the pointer is in the window, for when the page moves under it */
  const eye = { x: ask.x, y: ask.y };
  const place = (e: PointerEvent): void => {
    eye.x = e.clientX;
    eye.y = e.clientY;
    const all = e.getCoalescedEvents?.() ?? [];
    for (const c of all.length ? all : [e]) {
      const x = c.clientX + scrollX;
      const y = c.clientY + scrollY - oy;
      path.push({ x, y, p: c.pressure });
      here.x = x;
      here.y = y;
      here.p = c.pressure;
    }
    here.pen = e.pointerType === "pen";
    lastMove = clock;
  };

  /* A cursor that only rested on the name was never handed anything. */
  const strayed = (): boolean => how === "rest" && !near(here.x, here.y);
  on("pointermove", (e) => {
    if (id !== -1 ? e.pointerId !== id : ask.keys) return;
    place(e);
    if (down)
      travel = Math.max(travel, Math.hypot(here.x - from.x, here.y - from.y));
    else if (strayed()) leave(LET_GO);
  });
  on("scroll", () => {
    if (down || ask.keys) return;
    here.x = tip.x = eye.x + scrollX;
    here.y = tip.y = eye.y + scrollY - oy;
    prev = undefined;
    if (strayed()) leave(LET_GO);
  });
  on("pointerout", (e) => {
    if (how === "rest" && !e.relatedTarget) leave(LET_GO);
  });
  on("pointerdown", (e) => {
    swallow = false;
    if (id === -1) place(e);
    /* Whatever this press is, it is not a stroke: the ink is already going,
       or it is a second finger, which is a hand asking for its page back, or
       the wrong button, or it is somewhere a resting cursor never was. */
    if (leaving >= 0 || down || e.button !== 0 || strayed()) {
      spend();
      end();
      return;
    }
    /* The press that turns resting into asking is an entry, and an entry is
       never its own exit. */
    entering = how === "rest";
    how = "pen";
    id = e.pointerId;
    press();
  });
  let swallow = false;
  let entering = false;
  const wrote = { x: 0, y: 0, t: -1e9 };
  on("pointerup", (e) => {
    if (!down || e.pointerId !== id) return;
    id = -1;
    down = false;
    const stroke = travel >= (e.pointerType === "mouse" ? STROKE : THUMB);
    const still = !stroke && clock - pressedAt < HELD;
    const dotting =
      clock - wrote.t < DOTTING &&
      Math.hypot(here.x - wrote.x, here.y - wrote.y) < BESIDE;
    if (still && dotting) {
      const r = 3.4 + Math.random();
      wet.stamp(
        dot(here.x, here.y, r),
        { body: 1, volume: 1.5, reach: 0, damp: 1 },
        { soft: 1 },
      );
      sing?.drop(r);
    } else if (still && !entering) {
      /* A click is the easy out, and it is spent on that alone: on a link it
         also follows the link, anywhere else it starts nothing. */
      spend();
      end();
      return;
    } else if (stroke) {
      wrote.x = here.x;
      wrote.y = here.y;
      wrote.t = clock;
    }
    swallow = true;
    setTimeout(() => {
      swallow = false;
    }, 350);
    if (tip.v > 950) fling(tip.vx, tip.vy, 3 + Math.round(tip.v / 420));
  });
  on("pointercancel", (e) => {
    if (e.pointerId === id) end();
  });
  /* A stroke that began and ended on one link is still a stroke. */
  on("click", (e) => {
    if (!swallow || !e.detail) return;
    swallow = false;
    e.preventDefault();
    e.stopPropagation();
  });
  on("dragstart", (e) => e.preventDefault());
  on("contextmenu", () => end());
  offs.push(easyOut(end, () => true));
  on("resize", () => {
    if (innerWidth !== wide) end();
  });
  if (
    ask.touch &&
    typeof DeviceOrientationEvent !== "undefined" &&
    !("requestPermission" in DeviceOrientationEvent)
  )
    on("deviceorientation", (e) => {
      if (e.beta === null || e.gamma === null) return;
      const b = (e.beta * Math.PI) / 180;
      const c = (e.gamma * Math.PI) / 180;
      const x = Math.sin(c) * Math.cos(b) * 1.5;
      const y = Math.sin(b) * 1.5;
      const n = Math.max(1, Math.hypot(x, y));
      tilted = [x / n, y / n];
    });
  const hidden = (): void => end();
  document.addEventListener("visibilitychange", hidden);
  offs.push(() => document.removeEventListener("visibilitychange", hidden));

  if (strayed()) leave(LET_GO);
  if (import.meta.env.DEV)
    Object.assign(window, {
      __ink: { tick, paint, end, leave, here, path, tip, runs, flies, canvas },
    });
  raf = requestAnimationFrame(frame);
}
