/**
 * THE CRIER. The 😔 in the joke line, and everything that comes out of it.
 * One performance of about 85 seconds, written in cry-score.ts, played by the
 * face in cry-face.ts, its single drops by cry-tear.ts. This file is the
 * actor: it follows the score, keeps the flow honest against how full the tank
 * really is, and knows when to stop.
 */
import { createFace, type Wet } from "./cry-face";
import {
  END,
  mulberry,
  noise,
  smooth,
  SOB,
  WAIL,
  writeScore,
  type Act,
  type Flow,
} from "./cry-score";
import { createTear, type Tear } from "./cry-tear";
import type { Painter } from "./stage";
import type { Blob, Emit } from "./types";

export interface CryEnv {
  w: number;
  h: number;
  /** How full the tank is against where the rise is headed, 0 … 1. */
  full: number;
  /** Cross-section flow (px²/s) that fills this viewport on schedule. The
   * loudest sobbing should average about this. */
  rate: number;
  /** True once the emoji itself is under water. */
  drowned: boolean;
  /** y of the water over the face, if anybody has measured it. Bubbles end
   * there; without it they end where the volume says it should be. */
  surface?: number;
}

/** As a Painter it draws the emoji as it is held right now, wet, and the air
 * leaving it under water, for the page the water bends. */
export interface Crier extends Painter {
  readonly emits: Emit[];
  readonly blobs: Blob[];
  /** Middle of the face, viewport px. Sample the water here to know whether
   * it is under. */
  readonly middle: readonly [number, number];
  /** True once nothing here moves or ever will again. */
  readonly still: boolean;
  /** Advances the crying; refills `emits` and `blobs` for this step. */
  step(dt: number, env: CryEnv): void;
  /** Somebody shook it, `hard` 0 … 1. The tears come harder for a few seconds,
   * and the act goes on from where it was: no line of it is skipped or held up. */
  jolt(hard: number): void;
  /** Its water is leaving. Whatever it was doing, it stops within a third of
   * a second, startled, and stays quiet. */
  hush(): void;
  /** The page is dry and everything is home. A beat, one last small tear, and
   * then `still`. */
  coda(): void;
  destroy(): void;
}

/** How long a shake is felt, s, and how much louder the crying is for it. */
const PANG_S = 3.2;
const PANG = 0.7;

/** What `env.rate` is measured over: a full tank is this many seconds of it,
 * however long the score takes to cry them. */
const RISE_S = 85;
const G = 2000;

/** A spring for the acting: a head has weight, so no pose is ever just set. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly w: number,
    private readonly z: number,
  ) {}
  step(to: number, dt: number): void {
    for (let i = 0; i < 2; i++) {
      const h = dt / 2;
      this.v +=
        (this.w * this.w * (to - this.x) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
  }
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  p: number;
  age: number;
}

/* What comes after the score, each on its own clock from the moment it was
 * called. */

/** Cried out: a few leftovers. */
const SPENT: readonly Act[] = [
  { t: 1.1, do: "sniff", amp: 1.3, s: 0.14 },
  { t: 1.3, do: "tear", side: 0, size: 0.95, s: 0.5 },
  { t: 2.7, do: "sniff", amp: 1.5, s: 0.12 },
  { t: 3.5, do: "sniff", amp: 1.1, s: 0.12 },
  { t: 3.7, do: "tear", side: 1, size: 0.85, s: 0.8 },
  { t: 6.2, do: "sniff", amp: 1.2, s: 0.7 },
  { t: 6.95, do: "gulp", amp: 1 },
  { t: 9.6, do: "sniff", amp: 0.8, s: 0.1 },
  { t: 10.2, do: "tear", side: 0, size: 0.8, s: 1.8 },
];

/** Where did it go? */
const HUSH: readonly Act[] = [
  { t: 0.1, do: "start", amp: 1, s: 1.1 },
  { t: 2.3, do: "sniff", amp: 1, s: 0.4 },
  { t: 3.0, do: "gulp", amp: 0.7 },
];

/** One it had left. */
const CODA: readonly Act[] = [
  { t: 1.8, do: "well", side: 0, s: 0.8 },
  { t: 3.0, do: "tear", side: 0, size: 0.85, s: 2.8 },
];

export function createCrier(node: Text, at: number, seed = 404): Crier {
  const emits: Emit[] = [];
  const blobs: Blob[] = [];
  const face = createFace(node, at);
  const { r: R, eyes } = face;
  const score = writeScore(seed);
  const rnd = mulberry(seed + 9);
  const shake = noise(seed + 5);
  const sway = noise(seed + 6);
  const flow: Flow = { l: 0, r: 0, lift: 0, wail: 0, held: 0 };

  /* add the whole score up once: what one unit of wail has to carry for the
     tank to be full on the last beat */
  let sum = 0;
  for (let s = 0; s < END; s += 1 / 60) {
    score.flow(s, flow);
    sum += (flow.l + flow.r) / 60;
  }
  const unit = RISE_S / sum;

  let t = 0;
  let next = 0;
  /** What the score says should be in the tank by now, 0 … 1. */
  let plan = 0;
  let was = -1;
  let peak = 0;
  let gain = 1;
  /** What follows the score, once something does. */
  let tail: readonly Act[] | null = null;
  /** Seconds into it, or -1 while the score still plays. */
  let spent = -1;
  let after = 0;
  /** The flow it was caught with. */
  const caught = [0, 0];
  /** Seconds since it last let go of anything. */
  let since = 0;
  let still = false;
  let awe = 0; /* seconds of staring left */
  let under = 0;
  let puff = 0;
  let sniff = 0; /* seconds of breath left to hold */
  let sniffAmp = 0;
  let quiver = 0;
  let pang = 0; /* seconds of being shaken up left */
  let pangAmp = 0;

  const px = new Spring(38, 0.5);
  const py = new Spring(42, 0.42);
  const turn = new Spring(24, 0.45);
  const squash = new Spring(46, 0.4);
  const zoom = new Spring(20, 0.7);
  const jaw = new Spring(44, 0.55);

  const tears: Tear[] = [];
  const bubbles: Bubble[] = [];
  const wet: [Wet, Wet] = [
    { lid: 0, cheek: 0 },
    { lid: 0, cheek: 0 },
  ];
  const press = [0, 0];
  const wetTo = [0, 0];
  const wetS = [1, 1];

  const middle: [number, number] = [0, 0];
  const from: [number, number] = [0, 0];
  const edge: [number, number] = [0, 0];

  const act = (a: Act): void => {
    if (a.do === "well") {
      wetTo[a.side] = 1;
      wetS[a.side] = a.s;
    } else if (a.do === "tear") {
      wetTo[a.side] = 1;
      wetS[a.side] = Math.min(wetS[a.side], a.s);
      if (under > 0.5) blow(a.side, 2);
      else tears.push(createTear(a.side, a.size * R * 0.36, a.s));
    } else if (a.do === "sniff") {
      sniff = a.s;
      sniffAmp = a.amp;
      jaw.v += 7 * (a.amp - 0.8);
      py.v -= 34 * a.amp;
      squash.v += 2.1 * a.amp;
      turn.v += (rnd() - 0.5) * 1.6 * a.amp;
      if (under > 0.5) blow(rnd() < 0.5 ? 0 : 1, 1 + Math.round(a.amp));
    } else if (a.do === "gulp") {
      squash.v -= 3.6 * a.amp;
      py.v += 26 * a.amp;
    } else if (a.do === "start") {
      awe = a.s;
      sniff = 0;
      py.v -= 95 * a.amp;
      squash.v += 5.5 * a.amp;
      jaw.v += 22 * a.amp;
    } else {
      py.v += 62 * a.amp;
      squash.v -= 4.4 * a.amp;
      jaw.v += 9 * a.amp;
      turn.v += (rnd() - 0.5) * 2.4 * a.amp;
    }
  };

  /** Air out of an eye, under water. */
  const blow = (side: 0 | 1, n: number): void => {
    const [x, y] = face.at(eyes[side].outer, from);
    for (let i = 0; i < n && bubbles.length < 60; i++)
      bubbles.push({
        x: x + (rnd() - 0.5) * 4,
        y: y + (rnd() - 0.5) * 4,
        r: 1.1 + 3.4 * rnd() * rnd(),
        p: rnd() * 7,
        age: 0,
      });
  };

  /** Puts the performance where a tank this full would have it. */
  const seek = (full: number): void => {
    tears.length = 0;
    bubbles.length = 0;
    plan = peak = full;
    t = full < 0.002 ? 0 : full < 0.04 ? SOB : WAIL + (END - WAIL) * full;
    next = score.acts.findIndex((a) => a.t >= t);
    wetTo[0] = wetTo[1] = t > 0 ? 1 : 0;
  };

  const follow = (next: readonly Act[]): void => {
    tail = next;
    spent = 0;
    after = 0;
    caught[0] = flow.l;
    caught[1] = flow.r;
  };
  const hush = (): void => {
    if (tail === HUSH || tail === CODA) return;
    follow(HUSH);
    for (const d of tears) d.ebb();
  };

  /** The flow, with what a shake adds to it. Before the fountains it runs down
   * the cheeks between the tears; between two wails it still breathes in. */
  const shaken = (dt: number): void => {
    if (pang <= 0) return;
    pang -= dt;
    const on = smooth(PANG_S, PANG_S - 0.15, pang) * smooth(0, 1.4, pang);
    const k = PANG * pangAmp * on * (1 + 0.3 * shake(t * 7 + 40));
    if (t >= WAIL) {
      flow.l *= 1 + k;
      flow.r *= 1 + k;
    } else if (t > 0.3) {
      flow.l += k * (0.8 + 0.5 * sway(t * 2.2));
      flow.r += k * (0.8 - 0.5 * sway(t * 2.2));
    }
  };

  return {
    emits,
    blobs,
    middle,
    hush,
    jolt(hard) {
      if (tail) return;
      /* the second one doesn't start it over, it keeps it going */
      pangAmp = pang > 0 ? Math.max(pangAmp, hard) : hard;
      pang = pang > 0 ? Math.max(pang, PANG_S - 0.15) : PANG_S;
    },
    coda() {
      if (tail === CODA) return;
      follow(CODA);
      for (const d of tears) d.ebb();
    },
    get still() {
      return still;
    },
    owns: (n) => n === face.text,
    step(dt, env) {
      emits.length = 0;
      blobs.length = 0;
      if (still) return;
      face.locate();

      /* the tank was set by hand, not by crying */
      if (tail) was = env.full;
      else if (was < 0 ? env.full > 0.02 : Math.abs(env.full - was) > 0.05)
        seek(env.full);
      was = env.full;

      /* where the water would stand if nothing were floating in it: never
         higher than it really does, so past this the face is surely under */
      const roof = env.h - (env.full * env.rate * RISE_S) / env.w;
      face.at([0, 0], middle);
      const down = env.drowned || middle[1] > roof + 2;
      under += ((down ? 1 : 0) - under) * (1 - Math.exp(-dt / 0.25));
      const sunk = under > 0.5;

      if (!tail) {
        t += dt;
        while (next < score.acts.length && score.acts[next].t <= t)
          act(score.acts[next++]);
        score.flow(t, flow);
        shaken(dt);
        /* keep to the schedule: cry harder when behind, softer when ahead */
        plan += ((flow.l + flow.r) * unit * dt) / RISE_S;
        const want = Math.max(0.6, Math.min(1.7, 1 + 4 * (plan - env.full)));
        gain += (want - gain) * (1 - Math.exp(-dt / 1.5));
        /* enough, or it has gone on far too long in a tank that will not
           fill; or the plug went, and nobody told it */
        peak = Math.max(peak, env.full);
        if (env.full > 0.975 || t > END * 2.2) follow(SPENT);
        else if (env.full < peak - 0.04) hush();
      } else {
        spent += dt;
        while (after < tail.length && tail[after].t <= spent)
          act(tail[after++]);
        /* the jets lose pressure and spit once on the way out */
        const ebb =
          smooth(0.3, 0, spent) * (1 - 0.8 * smooth(0.1, 0.5, shake(t * 11)));
        t += dt;
        flow.l = caught[0] * ebb;
        flow.r = caught[1] * ebb;
        flow.held = 0;
        flow.wail *= Math.exp(-dt / 0.16);
      }

      /* ---- the head ---- */

      sniff -= dt;
      const held = sniff > 0 ? sniffAmp : 0;
      const loud = flow.wail;
      const f = (flow.l + flow.r) / 2;
      const lean = f > 0.01 ? (flow.r - flow.l) / (flow.l + flow.r) : 0;
      awe -= dt;
      const idle = tail !== CODA && spent > 4 ? Math.sin(spent * 1.5) : 0;
      px.step(-lean * 0.9 * loud, dt);
      py.step(
        -1.25 * held - (awe > 0 ? 1.1 : 0) + 0.5 * loud * f + 0.12 * idle,
        dt,
      );
      turn.step(-lean * 0.11 * loud + 0.05 * loud * sway(t * 0.9), dt);
      squash.step(
        0.05 * held + (awe > 0 ? 0.045 : 0) - 0.045 * loud * f - 0.012 * idle,
        dt,
      );
      zoom.step(0.022 * held + 0.13 * loud, dt);
      /* the lip that will not hold still: before a tear, and through a wail */
      let nerve = 0;
      for (const d of tears)
        if (!d.away) nerve = Math.max(nerve, smooth(0.5, 1, d.grown));
      const near = t < SOB ? 0.2 * wet[0].lid : 0.3;
      const jitter =
        (tail ? 0.16 * nerve : near * (0.35 + 0.65 * nerve)) *
          (held > 0 ? 0.25 : 1) +
        0.55 * loud * Math.min(1.2, f);
      face.pose({
        x: px.x + jitter * shake(t * 26),
        y: py.x + jitter * 0.6 * shake(t * 23 + 90),
        turn: turn.x + jitter * 0.03 * shake(t * 19 + 30),
        squash: squash.x,
        zoom: 1 + zoom.x,
      });

      /* ---- single drops ---- */

      for (let i = tears.length - 1; i >= 0; i--) {
        const d = tears[i];
        const e = eyes[d.side];
        face.at(e.outer, from);
        face.at(e.jaw, edge);
        const had = d.away;
        const left = d.step(dt, G, from, edge, blobs, emits);
        if (!had && d.away) {
          /* lighter by one tear */
          py.v -= 7;
          squash.v += 0.5;
        }
        if (d.grown > 0.35) wet[d.side].cheek = Math.min(1, d.grown);
        if (!left) tears.splice(i, 1);
      }

      /* ---- streams ---- */

      const over = tail === CODA && after === CODA.length && !tears.length;
      const unitQ = env.rate * unit;
      const top = 8.2 * Math.sqrt(unitQ);
      for (const i of [0, 1] as const) {
        const a = (i ? flow.r : flow.l) * gain;
        const w = wet[i];
        if (a > 0.02) {
          const side = i ? 1 : -1;
          const q = unitQ * a;
          wetTo[i] = 1;
          w.cheek = Math.max(w.cheek, Math.min(1, a * 3));
          /* running down the cheek leaves from the jaw, a jet from the eye */
          const e = eyes[i];
          const k = smooth(-0.7, 0.1, flow.lift);
          const [x, y] = face.at(
            [
              e.jaw[0] + (e.outer[0] - e.jaw[0]) * k,
              e.jaw[1] + (e.outer[1] - e.jaw[1]) * k,
            ],
            edge,
          );
          if (sunk) {
            /* water into water: no jet, a push, in gulps */
            const beat = Math.max(0, Math.sin(t * 17 + i * 1.7));
            const v = 150;
            const r = Math.min(11, (q * beat * 1.57) / (2 * v));
            const vx = side * v * 0.8;
            const vy = -v * 0.6;
            if (r > 0.3)
              emits.push({
                x0: x,
                y0: y,
                x1: x + vx * dt,
                y1: y + vy * dt,
                r,
                vx,
                vy,
              });
            continue;
          }
          /* pressure comes fast and goes slowly, and only pressure sets the
             speed. The tremor of the voice is all in the width: water that
             changes speed in the air draws a staircase, not an arc */
          const dp = a - press[i];
          press[i] += dp * (1 - Math.exp(-dt / (dp > 0 ? 0.08 : 0.7)));
          const p = Math.max(0.03, press[i]);
          const up = smooth(-1.2, 0.5, flow.lift);
          /* no wider than an eye can be asked to be; past that, faster */
          const wide = R * (0.28 + 0.34 * up) * (p > 1 ? Math.sqrt(p) : 1);
          const v = Math.min(
            1250,
            Math.max(
              top * (0.42 + 0.58 * up) * Math.pow(p, 0.55),
              (unitQ * p) / (2 * wide),
            ),
          );
          const r = Math.min(wide * 1.3, q / (2 * v));
          const tilt = flow.lift + side * px.x * 0.02;
          const vx = side * Math.cos(tilt) * v;
          const vy = -Math.sin(tilt) * v;
          /* this step's water ends where the last step's began. It is born at
             the eye and not behind it: two jets that start inside the head
             would meet there and leave through the chin */
          const x1 = x + vx * dt;
          const y1 = y + vy * dt;
          emits.push({ x0: x, y0: y, x1, y1, r, vx, vy });
          /* what the eye is still holding: thin at the lid, so the face stays
             readable, and as wide as the jet where the two join */
          face.at(e.outer, from);
          const n = 7;
          for (let j = 0; j <= n; j++) {
            const s = j / n;
            blobs.push({
              x: from[0] + (x1 + vx * dt * 0.5 - from[0]) * s,
              y: from[1] + (y1 + vy * dt * 0.5 - from[1]) * s,
              r: r * (0.42 + 0.56 * Math.sqrt(s)),
            });
          }
        } else press[i] *= Math.exp(-dt / 0.05);
        /* skin dries */
        w.cheek *= Math.exp(-dt / 2.6);
        w.lid += (wetTo[i] - w.lid) * (1 - Math.exp((-dt * 2.6) / wetS[i]));
        /* the lids too, between tears and once it is over */
        if (i === 0 && t > 5.8 && t < 9.6 && spent < 0) wetTo[i] = 0.45;
        if (spent > 12 && !tears.length) wetTo[i] = 0.2;
        if (tail === CODA && !tears.length && (over || spent < 1.7)) {
          wetTo[i] = 0;
          wetS[i] = 0.9;
          w.cheek *= Math.exp(-dt / 0.8);
        }
      }
      jaw.step(
        tail
          ? awe > 0
            ? 0.4
            : 0
          : t < WAIL
            ? Math.min(0.6, f * 1.6)
            : (held > 0 ? 0.3 : 0) + loud * (0.55 + 0.4 * Math.min(1.2, f)),
        dt,
      );
      quiver +=
        (Math.max(
          0.9 * nerve,
          !tail && t > SOB - 3 ? 0.55 : 0,
          tail === SPENT && spent < 7 ? 0.35 : 0,
          tail === HUSH && awe < 0 && spent < 3.4 ? 0.4 : 0,
        ) -
          quiver) *
        (1 - Math.exp(-dt / 0.12));
      face.dress(wet, 0.5 + 0.5 * shake(t * 5), {
        open: jaw.x,
        quiver: awe > 0 ? 0 : quiver * (held > 0 ? 0.3 : 1),
        t: t + Math.max(0, spent),
      });

      /* ---- air ---- */

      if (sunk && f > 0.02) {
        puff -= dt * (5 + 14 * f);
        while (puff < 0) {
          puff += 1;
          blow(rnd() < 0.5 ? 0 : 1, 1);
        }
      }
      const lid = env.surface ?? roof - 10;
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.age += dt;
        const rise = 60 + 34 * b.r;
        b.y -= rise * (1 - Math.exp(-b.age / 0.12)) * dt;
        b.x += Math.sin(b.p + b.age * 11) * 22 * dt;
        if (b.y < lid + b.r || b.age > 4) bubbles.splice(i, 1);
      }

      /* ---- the end ---- */

      since = emits.length ? 0 : since + dt;
      if (
        over &&
        since > 1.8 /* the last one has had time to land */ &&
        !bubbles.length &&
        wet.every((w) => w.lid < 0.012 && w.cheek < 0.012)
      ) {
        still = true;
        face.pose({ x: 0, y: 0, turn: 0, squash: 0, zoom: 1 });
        for (const w of wet) w.lid = w.cheek = 0;
        face.dress(wet, 0, { open: 0, quiver: 0, t: 0 });
      }
    },
    paint(ctx) {
      face.paint(ctx);
      if (!bubbles.length) return;
      ctx.save();
      for (const b of bubbles) {
        ctx.fillStyle = "rgba(214,247,255,.3)";
        ctx.strokeStyle = "rgba(255,255,255,.9)";
        ctx.lineWidth = Math.max(0.5, b.r * 0.28);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    },
    destroy() {
      face.destroy();
    },
  };
}
