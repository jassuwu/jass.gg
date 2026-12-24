/**
 * THE RIDE. Where the lift is and where the reader is looking, at any time
 * `t`. No clock and no state: the same `t` always gives the same picture,
 * so a contact sheet of the whole ride is twelve calls to this file.
 *
 * The product's beats in the product's order, with two added at the top:
 *
 *   ENTRY   the page is the ground floor. The lift leaves it, straight up,
 *           out of a round hole that closes underneath.
 *   CROWD   a breath on the most crowded storey on earth.
 *   ASCENT  up past the poverty line and past the guess, which is on the
 *           wall where you left it. The overshoot is the whole point.
 *   HOLD    your floor. Then a look down at everyone in between.
 *   TAIL    the top 1%, the last figure, storeys with nobody, the famous. A
 *           press stops at two of their doors, long enough to see who is home.
 *   PEAK    the ceiling.
 *   TURN    the camera goes over the rail and looks straight down.
 *   UNLOG   a logarithm is a kindness: it draws ten times richer as one
 *           step up. Take it away and every floor slides to its true height.
 *   DROP    the lift lets go.
 */
import { busiest, height01, HEIGHT, type Storey } from "./building";
import { BOTTOM, PEAK } from "./numbers";
import { EYE, type View } from "./renderer";

export type Door = "whisper" | "speak";

/* Seconds. A dwell gets the ride at about the length it always had; a click
   asked for it, and gets it properly. */
const BEATS = {
  speak: {
    entry: 1.0,
    crowd: 1.2,
    ascent: 2.2,
    hold: 2.0,
    tail: 5.6,
    peak: 0.5,
    turn: 0.75,
    unlog: 1.4,
    stare: 0.3,
    drop: 0.9,
  },
  whisper: {
    entry: 0.55,
    crowd: 0.65,
    ascent: 1.3,
    hold: 1.35,
    tail: 2.4,
    peak: 0.25,
    turn: 0.5,
    unlog: 1.0,
    stare: 0.2,
    drop: 0.75,
  },
} satisfies Record<Door, Record<string, number>>;

/** How long the lift is after the tower is linear, against its log height. */
const STRETCH = 3.6;

type Key = [t: number, v: number];

/** A smooth curve through keys that never overshoots one (Fritsch-Carlson). */
function curve(keys: Key[]): (t: number) => number {
  const n = keys.length;
  const d = keys
    .slice(1)
    .map(([t, v], i) => (v - keys[i][1]) / Math.max(1e-6, t - keys[i][0]));
  const m = keys.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = d[i - 1];
    const b = d[i];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const s = (t - keys[i][0]) / h;
    const a = s * s * (3 - 2 * s);
    return (
      keys[i][1] * (1 - a) +
      keys[i + 1][1] * a +
      h * s * (1 - s) * ((1 - s) * m[i] - s * m[i + 1])
    );
  };
}

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const step = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * FLASHING CAN HURT PEOPLE, and a lit storey going past every few frames is a
 * flash. Two things a camera does stop it being one, and both look better than
 * what they replace. Fast, the exposure gets long and the lights become trails
 * (TRAIL in renderer.ts). Slower, where a trail would only be a ghost, bright
 * and dark close in on each other instead, by [2] of the way between [0] and
 * [1] metres a second, easing to [3] by [4], once the trails have taken over.
 *
 * The rule is at the top of `friend.ts`. Measured over every frame, no part of
 * the picture the size of the middle of somebody's sight reaches three.
 */
const CALM = [2.5, 8, 0.6, 0.25, 34] as const;
/* A turn of the head sweeps the same lit edges across the same eye. A radian
   a second counts as this many metres a second. */
const SWEEP = 26;

/* How fast the reader can turn their own head, radians a second: standing
   still, and at full speed, where everything is a streak already. Standing
   still a quick look sweeps a sharp crowd across the eye, and that flashes
   more than anything the ride does, so the head has weight. */
const NECK = [0.14, 0.6] as const;
/* How far it goes, across and up. */
const REACH = [0.3, 0.17] as const;
/* A hand that crosses the picture this often a second is not looking at
   anything, and past [1] the head all but stops trying to keep up with it. */
const SHAKE = [2, 5] as const;

/** The reader's own head, on top of wherever the ride is looking. */
export class Head {
  private x = 0;
  private y = 0;
  private rate = 0;
  private hand = 0;
  private last: [number, number] | undefined;

  /** Move `v` for a reader looking toward -1..1 each way from the middle. */
  turn(v: View, toX: number, toY: number, dt: number): void {
    if (dt > 0) {
      const ease = 1 - Math.exp(-dt * 5);
      const [x, y] = this.last ?? [toX, toY];
      this.last = [toX, toY];
      const moved = Math.hypot(toX - x, toY - y) / dt;
      this.hand += (moved - this.hand) * (1 - Math.exp(-dt * 4));
      const most =
        dt *
        mix(NECK[0], NECK[1], step(CALM[1], CALM[4], v.hurry)) *
        (1 - 0.85 * step(SHAKE[0], SHAKE[1], this.hand));
      const go = (d: number, far: number): number =>
        Math.min(most / far, Math.max(-most / far, d * ease));
      const dx = go(toX - this.x, REACH[0]);
      const dy = go(toY - this.y, REACH[1]);
      this.x += dx;
      this.y += dy;
      const now = Math.hypot(dx * REACH[0], dy * REACH[1]) / dt;
      this.rate +=
        (now - this.rate) * (1 - Math.exp(-dt * (now > this.rate ? 14 : 3)));
    }
    const swept = this.rate * SWEEP;
    const both = Math.hypot(v.hurry, swept);
    v.calm = Math.max(
      v.calm,
      CALM[2] *
        step(CALM[0], CALM[1], both) *
        step(0, CALM[0], swept) *
        (1 - step(CALM[1], CALM[4], v.hurry)),
    );
    v.hurry = both;

    const level = Math.max(0, Math.cos(v.pitch));
    v.yaw += this.x * REACH[0] * level;
    v.pitch -= this.y * REACH[1] * (0.25 + 0.75 * level);
    /* Heads move as well as turn, and that is what makes near things slide
       against far ones. Looking straight down, it is all there is. */
    const reach = 0.16 + 0.22 * (1 - level);
    v.lean[0] += -Math.sin(v.yaw) * this.x * reach * level;
    v.lean[2] += Math.cos(v.yaw) * this.x * reach;
    v.lean[1] += -this.y * 0.12 * level;
    v.lean[0] += -this.y * reach * (1 - level);
  }
}

/** The income at a fraction of the climb: the product's camera, inverted. */
export const dailyAt = (q: number): number =>
  BOTTOM * Math.pow(PEAK / BOTTOM, q);

export interface Ride {
  total: number;
  /** The moments things happen, in seconds. */
  at: {
    crowd: number;
    leave: number;
    you: number;
    gap: number;
    tail: number;
    peak: number;
    turn: number;
    unlog: number;
    let_go: number;
  };
  /** Altitude on the product's axis, 0..1. */
  q: (t: number) => number;
  view: (t: number, aspect: number) => View;
}

export function ride(all: Storey[], door: Door): Ride {
  const b = BEATS[door];
  const you = all.findIndex((s) => s.floor?.kind === "you");
  const named = (label: string): number =>
    all.findIndex((s) => s.floor?.label === label);
  const crowded = busiest(all);

  const tCrowd = b.entry;
  const tLeave = tCrowd + b.crowd;
  const tYou = tLeave + b.ascent;
  const tTail = tYou + b.hold;
  const tPeak = tTail + b.tail;
  const tTurn = tPeak + b.peak;
  const tUnlog = tTurn + b.turn;
  const tStare = tUnlog + b.unlog;
  const tDrop = tStare + b.stare;
  const total = tDrop + b.drop;

  /* The climb to the ceiling hurries through the empty storeys and gives
     each of the names about the same time to be read. At speed a person is a
     streak beside a name, so a press gets two stops, where the lift all but
     stands still and there is somebody there: when it comes to one, and when
     it leaves. */
  const last = all.length - 1;
  const names: [name: string, comes: number, leaves?: number][] =
    door === "whisper"
      ? [
          ["$30/day", 0.065],
          ["$261/day", 0.17],
          ["$1,000/day", 0.23],
          ["$10,000/day", 0.29],
          ["Shah Rukh Khan", 0.36],
          ["MrBeast", 0.425],
          ["BTS", 0.485],
          ["Cristiano Ronaldo", 0.55],
          ["Taylor Swift", 0.615],
          ["Aliko Dangote", 0.7],
          ["Tadashi Yanai", 0.765],
          ["Mukesh Ambani", 0.83],
          ["Jeff Bezos", 0.9],
        ]
      : [
          ["$30/day", 0.045],
          ["$261/day", 0.115],
          ["$1,000/day", 0.155],
          ["$10,000/day", 0.195],
          ["Shah Rukh Khan", 0.285, 0.415],
          ["MrBeast", 0.48],
          ["BTS", 0.525],
          ["Cristiano Ronaldo", 0.57],
          ["Taylor Swift", 0.645, 0.775],
          ["Aliko Dangote", 0.835],
          ["Tadashi Yanai", 0.875],
          ["Mukesh Ambani", 0.915],
          ["Jeff Bezos", 0.95],
        ];
  /** How far the lift drifts while it is stopped at somebody's door. */
  const DRIFT = 0.9 / HEIGHT;
  const climb = curve([
    [0, 0],
    [tCrowd, all[crowded].q],
    [tLeave, all[crowded].q + 1.1 / HEIGHT],
    /* Slow enough past the poverty line and the guess to read them. */
    [mix(tLeave, tYou, 0.4), all[named("$2.15/day")].q],
    [mix(tLeave, tYou, 0.62), all[all.findIndex((s) => s.guess)].q],
    [tYou, all[you].q],
    [tTail, all[you].q],
    ...names
      .filter(([label]) => named(label) > 0)
      .flatMap(([label, comes, leaves]): Key[] => {
        const at = all[named(label)].q;
        const here: Key = [tTail + b.tail * comes, at];
        return leaves ? [here, [tTail + b.tail * leaves, at + DRIFT]] : [here];
      }),
    [tPeak, all[last].q],
  ]);

  /* The fall: a breath of nothing, then gravity. */
  const fallen = (t: number): number => {
    const x = clamp(((t - tDrop) / b.drop - 0.1) / 0.9);
    return Math.pow(x, 1.9);
  };
  const q = (t: number): number =>
    t <= tDrop ? climb(t) : Math.max(0, 1 - fallen(t));

  /* The kindness, withdrawn; and given back on the way down, so that every
     floor there is goes past on the way to the ground. */
  const unlog = (t: number): number => {
    if (t <= tDrop) {
      const x = clamp((t - tUnlog) / b.unlog);
      return Math.pow(x, 2.6);
    }
    return Math.pow(1 - clamp((t - tDrop) / (b.drop * 0.55)), 2.4);
  };
  const tall = (t: number): number =>
    HEIGHT * mix(1, STRETCH, Math.pow(unlog(t), 0.7));
  /** Metres above the ground, on whatever the axis is at the time. */
  const metres = (t: number): number =>
    height01(dailyAt(q(t)), unlog(t)) * tall(t);

  const down = -Math.PI / 2;
  /* How far they bow over the rail. The dwell's window is shallow, and a deep
     bow would push the verdict out through the top of it. */
  const bow = door === "whisper" ? -0.27 : -0.32;
  const pitch = curve([
    [0, down],
    [b.entry * 0.3, down],
    [tCrowd, 0.03],
    [tLeave, 0.05],
    [mix(tLeave, tYou, 0.45), 0.12],
    [tYou, -0.1],
    [tYou + b.hold * 0.12, -0.11],
    [tYou + b.hold * 0.72, bow],
    [tTail, bow - 0.01],
    [tTail + b.tail * 0.16, 0.2],
    [tTail + b.tail * 0.5, 0.06],
    [tTail + b.tail * 0.86, -0.2],
    [tPeak, -0.12],
    [tTurn, -0.14],
    [tUnlog, -1.53],
    [tStare, down],
    [total, down],
  ]);
  const yaw = curve([
    [0, 0.9],
    [tCrowd, 1.62],
    [tLeave, 1.72],
    [tYou, 1.5],
    [tTail, 1.36],
    ...(door === "whisper"
      ? ([[tTail + b.tail * 0.3, 1.66]] as Key[])
      : ([
          [tTail + b.tail * 0.28, 1.76],
          [tTail + b.tail * 0.42, 1.78],
          [tTail + b.tail * 0.53, 1.68],
          [tTail + b.tail * 0.65, 1.76],
          [tTail + b.tail * 0.78, 1.78],
        ] as Key[])),
    [tPeak, 1.7],
    [tTurn, 1.72],
    [tUnlog, 0.2],
    [tStare, 0],
    [total, -0.35],
  ]);
  const fov = curve([
    [0, 1.25],
    [tCrowd, 0.98],
    [tLeave, 0.95],
    [mix(tLeave, tYou, 0.5), 1.16],
    [tYou, 1.02],
    [tTail, 1.08],
    /* and it leans in to look at whoever it has stopped for */
    ...(door === "whisper"
      ? ([[tTail + b.tail * 0.3, 1.24]] as Key[])
      : ([
          [tTail + b.tail * 0.17, 1.24],
          [tTail + b.tail * 0.3, 0.9],
          [tTail + b.tail * 0.42, 0.84],
          [tTail + b.tail * 0.54, 1.2],
          [tTail + b.tail * 0.66, 0.9],
          [tTail + b.tail * 0.78, 0.84],
          [tTail + b.tail * 0.9, 1.16],
        ] as Key[])),
    [tPeak, 1.02],
    [tTurn, 0.98],
    [tUnlog, 0.3],
    [mix(tUnlog, tStare, 0.35), 0.44],
    [tStare, 1.5],
    [tDrop, 1.54],
    [total, 1.3],
  ]);
  const roll = curve([
    [0, 0],
    [tLeave, 0],
    [mix(tLeave, tYou, 0.5), 0.03],
    [tYou, 0],
    [tTail, 0],
    [tTail + b.tail * 0.35, -0.06],
    [tPeak, 0],
    [tTurn, 0],
    [total, 0],
  ]);
  const hazy = curve([
    [0, 1],
    [tPeak, 1],
    [tUnlog, 0.4],
    [tStare, 0.05],
    [tDrop, 0.05],
    [mix(tDrop, total, 0.6), 0.5],
    [total, 0.15],
  ]);

  const knock = (t: number, when: number): number =>
    t < when ? 0 : Math.exp(-(t - when) * 9) * Math.sin((t - when) * 46);

  const slope = (f: (t: number) => number, t: number): number =>
    (f(t + 0.006) - f(t - 0.006)) / 0.012;
  const hurry = (t: number): number =>
    Math.max(Math.abs(slope(metres, t)), Math.abs(slope(pitch, t)) * SWEEP);
  /* Light does not come back the instant the lift stops, and that would be a
     flash of its own. It wells up over the quarter second after. */
  const about = (f: (t: number) => number, t: number): number => {
    let sum = 0;
    for (let k = -2; k < 6; k++) sum += f(t - k * 0.045);
    return sum / 8;
  };
  const calm = (t: number): number => {
    const v = hurry(t);
    return (
      CALM[2] * step(CALM[0], CALM[1], v) -
      (CALM[2] - CALM[3]) * step(CALM[1], CALM[4], v)
    );
  };
  /* The lift's rings are the brightest thing there is, and a turn of the head
     drags all three across the picture. They go down for it. */
  const whip = (t: number): number => step(0.5, 1.6, Math.abs(slope(pitch, t)));

  const view = (t: number, aspect: number): View => {
    const speed = slope(metres, t);
    const rush = clamp(Math.abs(speed) / 130);
    /* Looking down, the lift is dark lines on the light at the bottom, and a
       hard rattle there would flicker. */
    const rattle =
      (0.004 + rush * 0.016) * (0.2 + 0.8 * Math.max(0, Math.cos(pitch(t))));
    const thud = knock(t, tYou) + knock(t, tPeak);
    const turned = step(tTurn, tUnlog, t);
    /* A phone held upright gets more of the drop, not a slice of the view. */
    const tan = Math.tan(fov(t) / 2) * Math.max(1, 1.1 / Math.sqrt(aspect));
    const least = tan * Math.min(1, aspect);
    /* The dolly-zoom. As the lens opens the eye sinks by exactly as much as
       keeps the rim of the deck the same size, so the lift holds still in
       the frame and only the world falls away from it. */
    const lift = 1.12 / (0.86 * least) - EYE;
    const back = step(tDrop, tDrop + b.drop * 0.5, t);
    const k = unlog(t);
    /* On your own floor the reader leans out over the rail to see who is
       below. It goes out from under them, and there is nothing in the way. */
    const over =
      step(tYou + b.hold * 0.2, tYou + b.hold * 0.55, t) *
      (1 - step(tTail - 0.05, tTail + b.tail * 0.1, t));
    return {
      time: t,
      at: height01(dailyAt(q(t)), k),
      q: q(t),
      k,
      height: tall(t),
      yaw: yaw(t),
      pitch: pitch(t) + thud * 0.012 + Math.sin(t * 61) * rush * 0.0022,
      roll: roll(t) + Math.sin(t * 47) * rush * 0.0026,
      fov: 2 * Math.atan(tan),
      lean: [
        over * 0.3,
        lift * turned * (1 - back) -
          0.35 * back * turned +
          thud * 0.03 +
          over * 0.12,
        over * 1.25,
      ],
      shake: [
        Math.sin(t * 83) * rattle,
        Math.sin(t * 71 + 1) * rattle + thud * 0.02,
        Math.sin(t * 97 + 2) * rattle,
      ],
      speed: Math.max(-420, Math.min(420, speed)),
      hurry: hurry(t),
      calm: about(calm, t),
      haze: hazy(t),
      hole: t < tLeave ? 1 - step(tCrowd * 0.8, tCrowd, t) : t > tDrop ? 1 : 0,
      you: step(tYou, tYou + 0.12, t),
      gap:
        step(tYou + b.hold * 0.3, tYou + b.hold * 0.55, t) *
        (1 - step(tTail, tTail + b.tail * 0.12, t)),
      gapDim:
        step(tYou + b.hold * 0.3, tYou + b.hold * 0.55, t) *
        (1 - step(tTail, tTail + b.tail * 0.12, t)),
      one:
        step(tCrowd - 0.15, tCrowd + 0.15, t) *
        (1 - step(tLeave - 0.1, tLeave + 0.25, t)),
      expose: mix(1.5, 1.75, turned),
      car: 1,
      lime: 1 - 0.65 * about(whip, t),
      kick:
        clamp((Math.abs(speed) - 70) / 160) *
        (t > tTurn && t < tDrop ? 0.2 : 1),
      fade: step(0, 0.12, t) * (1 - step(total - 0.1, total, t)),
    };
  };

  return {
    total,
    at: {
      crowd: tCrowd,
      leave: tLeave,
      you: tYou,
      gap: tYou + b.hold * 0.42,
      tail: tTail,
      peak: tPeak,
      turn: tTurn,
      unlog: tUnlog,
      let_go: tDrop,
    },
    q,
    view,
  };
}
