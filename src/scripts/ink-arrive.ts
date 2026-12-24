/**
 * THE SIGNATURE IS WET WHEN IT ARRIVES (ticket 13, the material half). The
 * stylesheet signs the name exactly as it always has; this lays a puddle over
 * the same pen, so each stroke goes down fat and shining, pools where a hand
 * slows, catches the light, and then dries back into the flat wordmark that
 * was underneath it the whole time.
 *
 * NOTHING WAITS FOR IT. It loads once the page is idle, so by the time it can
 * draw, the pen is already some way through the word. It asks how far, runs
 * the ink up to that moment in one go, and joins in. If the pen has already
 * lifted, the moment is gone and it does nothing: a finished signature that
 * suddenly turns to liquid is a glitch, not an entrance. A slow connection
 * therefore gets the arrival this site has shipped since august, whole.
 */
import { scenery } from "./friend";
import { mix, pour, type Ink, type InkTune } from "./ink";
import { photograph, signature, type Signature } from "./ink-page";

/**
 * The nib's road through each letter, in the font's own units: down the
 * middle of the strokes that Wordmark.astro reveals from their edges, over
 * the same milliseconds. Third number: how long the hand lingers, which is
 * how much ink it leaves.
 */
type Stop = [x: number, y: number, linger: number];
interface Stroke {
  from: number;
  to: number;
  dx: number;
  stops: Stop[];
}
const S: Stop[] = [
  [385, -408, 1.15],
  [300, -405, 0.8],
  [190, -376, 0.8],
  [112, -322, 1.05],
  [122, -268, 1],
  [205, -212, 0.75],
  [330, -154, 0.75],
  [440, -95, 0.95],
  [474, -36, 1.2],
  [420, 8, 1],
  [310, 22, 0.8],
  [200, 12, 0.85],
  [108, -44, 1.25],
];
export const STROKES: Stroke[] = [
  {
    from: 0,
    to: 128,
    dx: 0,
    stops: [
      [150, -296, 1.15],
      [176, -190, 0.75],
      [203, -20, 0.7],
      [226, 120, 0.8],
      [240, 236, 1.05],
      [222, 306, 1.25],
      [165, 330, 1.2],
      [90, 312, 1],
      [22, 268, 0.95],
      [-36, 214, 1.2],
    ],
  },
  {
    from: 130,
    to: 273,
    dx: 0,
    stops: [
      [560, -42, 0.8],
      [500, -40, 1],
      [440, -66, 1.15],
      [412, -135, 1],
      [440, -215, 0.8],
      [505, -285, 0.8],
      [590, -332, 0.85],
      [680, -337, 1],
      [742, -308, 1.1],
      [772, -230, 0.8],
      [798, -150, 0.75],
      [828, -80, 0.9],
      [866, -20, 1.25],
    ],
  },
  /* the bowl closing: the reveal's return edge, drawn while the tail settles */
  {
    from: 200,
    to: 290,
    dx: 0,
    stops: [
      [728, -262, 0.8],
      [690, -160, 0.75],
      [620, -80, 0.85],
      [540, -42, 0.9],
    ],
  },
  { from: 260, to: 405, dx: 904, stops: S },
  { from: 405, to: 550, dx: 1447, stops: S },
  {
    from: 550,
    to: 620,
    dx: 0,
    stops: [
      [98, -546, 1.1],
      [128, -500, 1.35],
      [168, -448, 1.2],
    ],
  },
];
/** The pen lifts here, in ms. The same number as the last keyframe. */
export const LIFT = 620;

/**
 * How much faster than the pen the ink runs while it is behind. Shaders take
 * as long as they take, so the ink is often late to its own signature, and it
 * never makes up the difference by appearing: it starts at the top of the j
 * like everything else and runs through what is already written until it has
 * caught the nib. Late enough and the name is dry before it starts, which
 * looks like the ink coming up through finished letters, and just as meant.
 */
export const CHASE = 2.2;

/** Half the pen's width in font units, wet: a third fatter than it dries. */
const NIB = 58;

/**
 * Lay whatever the pen writes between two moments of the signing. Returns
 * where the nib is, for whoever wants to hold the pen there.
 */
export function sign(
  ink: Ink,
  at: Signature,
  ox: number,
  oy: number,
  from: number,
  to: number,
  weight = 1,
): [number, number] | undefined {
  let tip: [number, number] | undefined;
  for (const s of STROKES) {
    if (to <= s.from || from >= s.to) continue;
    const n = s.stops.length - 1;
    const a = Math.max(0, (from - s.from) / (s.to - s.from)) * n;
    const b = Math.min(1, (to - s.from) / (s.to - s.from)) * n;
    const read = (u: number): Stop => {
      const i = Math.min(n - 1, Math.floor(u));
      const p0 = s.stops[Math.max(0, i - 1)]!;
      const p1 = s.stops[i]!;
      const p2 = s.stops[i + 1]!;
      const p3 = s.stops[Math.min(n, i + 2)]!;
      const t = u - i;
      /* Catmull-Rom, so a dozen stops are enough for a round letter */
      const c = (k: 0 | 1 | 2): number =>
        p1[k] +
        0.5 *
          t *
          (p2[k] -
            p0[k] +
            t *
              (2 * p0[k] -
                5 * p1[k] +
                4 * p2[k] -
                p3[k] +
                t * (3 * (p1[k] - p2[k]) + p3[k] - p0[k])));
      return [c(0), c(1), c(2)];
    };
    const steps = Math.max(1, Math.ceil((b - a) * 4));
    let p = read(a);
    for (let i = 1; i <= steps; i++) {
      const q = read(a + ((b - a) * i) / steps);
      const X = (v: number): number => at.x + (v + s.dx) * at.k - ox;
      const Y = (v: number): number => at.y + v * at.k - oy;
      const cap = {
        x0: X(p[0]),
        y0: Y(p[1]),
        x1: X(q[0]),
        y1: Y(q[1]),
        r0: NIB * at.k * weight * (0.72 + 0.3 * p[2]),
        r1: NIB * at.k * weight * (0.72 + 0.3 * q[2]),
      };
      ink.stamp(
        cap,
        { body: 1, volume: weight * (0.35 + 0.75 * q[2]), reach: 0, damp: 1 },
        { soft: 0.9 },
      );
      tip = [cap.x1, cap.y1];
      p = q;
    }
  }
  return tip;
}

/** Past this, in ms, the reader is reading, and the name stays as it is. */
const TOO_LATE = 2200;

/** Room around the em box for the descender, the swell and the light. */
const PAD = 26;
/** The ink starts to go off just before the pen lifts, thin strokes first. */
const DRY_FROM = 560;
const DRY_FOR = 1150;

/**
 * Going off, from 0 to 1. The edge retreats into the letter first, so the
 * flat name shows at its rims while a thread of light still runs down the
 * middle of each stroke; whatever is left then fades with the stain.
 */
export function evaporate(tune: InkTune, dry: number): void {
  tune.shrink = 0.34 * Math.min(1, dry * 3);
  tune.evaporate = 0.024 + 0.12 * dry;
  tune.soak = dry * 1.4;
  tune.fade = Math.max(0, (dry - 0.55) / 0.45) ** 1.5;
}

/** Milliseconds since the stylesheet's pen touched down. Before it has, the
 * page has not painted yet, and that is not late: it is early. */
const elapsed = (): number => {
  const m = performance.getEntriesByName("sign").at(-1);
  return m ? performance.now() - m.startTime : 0;
};

export async function arrive(sig: SVGSVGElement): Promise<void> {
  const late = (): boolean => elapsed() > TOO_LATE;
  if (late() || document.hidden) return;

  const r = sig.getBoundingClientRect();
  const x = Math.floor(r.left + scrollX - PAD);
  const y = Math.floor(r.top + scrollY - PAD);
  const w = Math.ceil(r.width + PAD * 2);
  const h = Math.ceil(r.height + PAD * 2);
  const ratio = Math.min(3, Math.max(2, devicePixelRatio));
  const { canvas: page, colors } = photograph(sig, [x, y, w, h], ratio, {
    words: false,
  });

  let ink: Ink | undefined;
  let raf = 0;
  let done = false;
  const wide = innerWidth;
  const end = (): void => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    removeEventListener("resize", bent);
    sig.removeEventListener("resign", end);
    document.removeEventListener("visibilitychange", end);
    ink?.dispose();
  };
  const bent = (): void => {
    if (innerWidth !== wide) end();
  };
  /* Anything that would move the name, or write it again, ends the wet one,
     and ends the wait for it. The dry one is already there. */
  addEventListener("resize", bent);
  sig.addEventListener("resign", end);
  document.addEventListener("visibilitychange", end);

  const pot = await mix(false);
  if (!pot || done || late()) {
    pot?.lose();
    end();
    return;
  }
  ink = pour(pot, {
    width: w,
    height: h,
    ratio,
    cell: 0.5,
    page,
    colors,
  });
  if (!ink) {
    end();
    return;
  }

  const wet = ink;
  const { canvas, tune } = wet;
  canvas.setAttribute("data-ink", "");
  canvas.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;pointer-events:none`;
  document.body.append(scenery(canvas));
  const at = signature(sig);
  tune.run = 0.03;
  tune.sag = 0.02;
  tune.tint = 0.34;
  tune.bleed = 0.42;
  tune.thirst = 0;

  const STEP = 1000 / 60;
  /* where the ink is in the signing, which is not always where the pen is */
  let t = 0;
  let then = performance.now();
  let owed = 0;
  /* when the ink lifted. From here it dries by the clock on the wall, so a
     machine drawing ten frames a second is not left with a wet name */
  let lifted = 0;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    /* a stall is skipped, not replayed */
    owed = Math.min(owed + Math.max(0, now - then), STEP * 3);
    then = now;
    while (owed >= STEP) {
      owed -= STEP;
      const pen = elapsed();
      if (t >= pen) continue;
      const next = t + STEP * (t < LIFT && pen - t > STEP * 2 ? CHASE : 1);
      sign(wet, at, x, y, t, next);
      wet.step(STEP / 1000);
      t = next;
    }
    if (t >= LIFT) lifted ||= now;
    const went = lifted ? LIFT + now - lifted : t;
    const dry = Math.min(1, Math.max(0, (went - DRY_FROM) / DRY_FOR));
    evaporate(tune, dry);
    if (dry >= 1) end();
    else wet.draw();
  };
  raf = requestAnimationFrame(frame);
}
