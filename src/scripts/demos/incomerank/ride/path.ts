/**
 * path.ts: where the eye goes. Every shot is a plain function of the seconds since it
 * began, so the same second is always the same picture. The director strings them
 * together; nothing here knows what anybody pressed.
 */
import { incomeAt } from "../lib/crowd";
import { FAMOUS } from "../lib/tower";
import { named as called } from "./cast";
import { BEYOND, FACE, R, SHAFT_BACK, world } from "./world";

export const rad = Math.PI / 180;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type Key = [t: number, v: number];
/** a smooth line through keys that never overshoots one (Fritsch-Carlson) */
export function curve(k: Key[]) {
  const n = k.length,
    d = k
      .slice(1)
      .map(([t, v], i) => (v - k[i][1]) / Math.max(1e-6, t - k[i][0]));
  const m = k.map((_, i) =>
    i === 0 || i === n - 1
      ? 0
      : d[i - 1] * d[i] <= 0
        ? 0
        : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]),
  );
  return (t: number) => {
    if (t <= k[0][0]) return k[0][1];
    if (t >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (t > k[i + 1][0]) i++;
    const h = k[i + 1][0] - k[i][0],
      s = (t - k[i][0]) / h,
      a = s * s * (3 - 2 * s);
    return (
      k[i][1] * (1 - a) +
      k[i + 1][1] * a +
      h * s * (1 - s) * ((1 - s) * m[i] - s * m[i + 1])
    );
  };
}

/* ── who there is to stop at, once you have left everybody ── */

export const MOON = 384_400_000,
  MOON_R = 1_737_400;
/** the eye rests this far above whoever it has stopped for */
export const OVER = 3.15;

export interface Stop {
  kind: "last" | "name" | "moon";
  name?: string;
  daily: number;
  /** metres above them the eye rests, and from how far out it starts to settle */
  over: number;
  settle: number;
  /** what they are doing, and how they are drawn. Nobody's real face, the famous included */
  char: number;
  tone: number;
  seed: number;
  id: number;
  yaw: number;
}

const named = (
  label: string,
  char: number,
  tone: number,
  seed: number,
  i: number,
  turn: number,
): Stop => ({
  kind: "name",
  name: label,
  daily: FAMOUS.find((f) => f.label === label)!.daily,
  over: OVER,
  settle: 0.02,
  char,
  tone,
  seed,
  id: 4000 + i * 37,
  yaw: BEYOND + Math.PI + turn,
});
/** out of tower.ts, where one light is one person. (BTS are seven, so they aren't here.) None of them is here either: there is something of theirs, a light, and nobody */
export const NAMES = [
  named("Shah Rukh Khan", called("projector"), 0, 0.4, 0, -1),
  named("Cristiano Ronaldo", called("football"), 0, 0.2, 1, -0.2),
  named("Taylor Swift", called("acoustic"), 0, 0.8, 2, 0.25),
  named("Jeff Bezos", called("carton"), 0, 0.6, 3, 0.5),
  named("Elon Musk", called("car"), 0, 0.5, 4, 0.85),
];
/** and three of the ten thousand who have no name here: enough to see that every light up there is somebody. The first is where the last figure hangs */
const oneOf = (k: number, who: string, tone: number, i: number): Stop => ({
  kind: "last",
  daily: incomeAt(world.cdfNom, 1 - k / world.worldPopulation),
  over: OVER,
  settle: 0.02,
  char: called(who),
  tone,
  seed: 0.35 + 0.2 * i,
  id: 4300 + i * 37,
  yaw: BEYOND + Math.PI - 0.4,
});
export const MEET = [
  oneOf(5000, "dangling", 4, 0),
  oneOf(8200, "reading", 6, 1),
  oneOf(420, "flute", 2, 2),
];
/** the last ten thousand people start here, metres up */
export const LINE = incomeAt(world.cdfNom, 1 - 10_000 / world.worldPopulation);
const moon: Stop = {
  kind: "moon",
  daily: MOON,
  over: 5_300_000,
  settle: 160_000,
  char: 0,
  tone: 0,
  seed: 0,
  id: 0,
  yaw: 0,
};

/** the last figure, then the names and the moon, lowest first. `last` is that figure's income and `id` their place in the crowd */
export const stopsFrom = (last: {
  daily: number;
  id: number;
  tone: number;
}): Stop[] =>
  [
    {
      kind: "last" as const,
      daily: last.daily,
      over: OVER,
      settle: 0.02,
      char: called("dangling"),
      tone: last.tone,
      seed: 0.35,
      id: last.id,
      yaw: BEYOND + Math.PI - 0.4,
    },
    ...NAMES,
    moon,
  ].sort((a, b) => a.daily - b.daily);

/* ── shots ── */

/** `rises`: you come up past them, and there is time to see what it is */
export interface By {
  stop: Stop;
  t: number;
  side: number;
  over: number;
  rises?: boolean;
}
/** `over`: metres across the ground from the middle of the shaft */
export interface Pose {
  h: number;
  eye: number;
  pitch: number;
  yaw: number;
  fov: number;
  back: number;
  over?: [number, number];
}
/** `cold`: the lamps go out. `arrive`: you've stopped where you really are. `other`: you look the other way. `rest`: it's yours */
export type Moment =
  | "lit"
  | "letGo"
  | "cold"
  | "arrive"
  | "other"
  | "rest"
  | "goOn"
  | "ball"
  | "last"
  | "name"
  | "moon"
  | "top";
export interface Shot {
  /** seconds, after which it is somebody else's turn */
  len: number;
  /** seconds it takes to come round from wherever the eye was */
  ease: number;
  marks: { t: number; what: Moment; daily: number }[];
  /** the second to show to somebody who asked for less motion */
  still: number;
  /** whoever you go past on the way without stopping: when you are as high as they are, which side, and how they turn over */
  by?: By[];
  at(t: number, tall: boolean): Pose;
}

/** how far below level the edge of the ball is, from `h` metres up */
export const dipOf = (h: number) => Math.acos(R / (R + Math.max(0, h)));
/** log10, but it starts at nothing on the grass */
export const lg1 = (h: number) => Math.log10(1 + h);
export const EYE = 1.25;
const LOW = -74 * rad;
/** upright, a picture sees this much further up and down */
export const fovOf = (fov: number, tall: boolean) =>
  tall ? Math.min(84 * rad, fov * 1.29) : fov;
/** looking almost straight down, so that the one light everybody has become is a quarter of the way up the picture: clear of the page's button, with somebody beside you still in it */
export const onto = (fov: number, tall: boolean) =>
  -Math.PI / 2 + Math.atan(0.5 * Math.tan(fovOf(fov, tall) / 2));
const AWAY_FOV = 62 * rad,
  REST_FOV = 60 * rad;
/** where the eyes rest at a height: along the edge of the ball, with nearly everybody under it and whoever is left over it */
export const restPitch = (h: number, tall: boolean) =>
  mix(
    Math.max(LOW, -dipOf(h + EYE) + (tall ? 5 : 1) * rad),
    onto(REST_FOV, tall),
    step(3.2, 3.7, lg1(h)),
  );
/** and looking up: the glow stays along the bottom of the picture, and everything over it is sky */
const UP_FOV = 64 * rad;
/** (from high up that is still well below level, so the eyes go on up from there, to the few who are over you) */
const upPitch = (h: number, tall: boolean) =>
  -dipOf(h + EYE) - 5 * rad + (UP_FOV * (tall ? 1.29 : 1)) / 2;
export const restYaw = (h: number, tall = false) =>
  mix(FACE + 0.62, BEYOND, step(2.4, 3.6, lg1(h))) +
  (tall
    ? TO_MOON * (1 - step(0.02, 0.25, Math.abs(Math.log10((h + 1) / MOON))))
    : 0); // a phone is too narrow for the moon beside you: turn to it

/** where the lantern hangs over the ground, metres from the way up */
const LANTERN_AT = FACE + 0.1;
export const LANTERN: [number, number] = [
  Math.sin(LANTERN_AT) * 3.4,
  Math.cos(LANTERN_AT) * 3.4,
];
/** in the grass, stepping up to the shaft */
export const GRASS = 3.4;
const eye0 = curve([
    [0, 1.46],
    [6, 1.52],
  ]),
  pitch0 = curve([
    [0, -2.5 * rad],
    [GRASS, -rad],
  ]),
  yaw0 = curve([
    [0, FACE - 0.34],
    [GRASS, FACE - 0.1],
  ]),
  fov0 = curve([
    [0, 47 * rad],
    [GRASS, 52 * rad],
  ]);
export const grass = (): Shot => ({
  len: GRASS,
  ease: 0,
  marks: [],
  still: 2.6,
  at: (t) => ({
    h: 0,
    eye: eye0(t),
    pitch: pitch0(t),
    yaw: yaw0(t),
    fov: fov0(t),
    back: SHAFT_BACK * (1 - step(0.2, 5.4, t)),
  }),
});
/** You hang from your guess: it goes up and you go with it. The lantern is a little under your eyes, right of the middle, or in the middle of an upright picture and under the words */
const GUESS_EYE = 0.7,
  GUESS_YAW = (tall: boolean) => LANTERN_AT - (tall ? 0 : 0.26),
  GUESS_PITCH = (tall: boolean) => (tall ? 1 : -7) * rad,
  GUESS_FOV = 52 * rad;
export const guessing = (h: () => number): Shot => ({
  len: Infinity,
  ease: 1.8,
  marks: [],
  still: 60,
  at: (_, tall) => ({
    h: h(),
    eye: GUESS_EYE,
    pitch: GUESS_PITCH(tall),
    yaw: GUESS_YAW(tall),
    fov: GUESS_FOV,
    back: 0,
  }),
});

/* ── the snap ── the one hard thing in all of this: everything stops, and then you are pulled off your guess to where you really are */

/** seconds that nothing moves at all */
export const HOLD = 0.75;
/** do more people make less than this, or more? You look at whichever is more of them */
export const mostUnder = (H: number) => H >= incomeAt(world.cdfNom, 0.5);
const downAt = (H: number, tall: boolean) => {
  const dip = dipOf(H + EYE);
  return (
    Math.max(
      LOW,
      -Math.min(dip + 38 * rad, Math.max(61 * rad, dip + 6 * rad)),
    ) +
    (tall ? 8 : 0) * rad
  );
};
/** with nobody much under you there's only grass down there, so it stays with whoever is around */
const lowAt = (H: number, tall: boolean) =>
  mix((tall ? -6 : -12) * rad, downAt(H, tall), step(3, 9, H));
const lookAt = (H: number, down: boolean, tall: boolean) =>
  down ? lowAt(H, tall) : upPitch(H, tall) + 9 * rad;
export function snap(guess: number, H: number): Shot {
  const l = (h: number) => Math.log(h + 0.6),
    far = Math.abs(l(H) - l(guess)),
    T = 0.3 + 0.22 * (1 - Math.exp(-far / 2)),
    down = mostUnder(H);
  return {
    len: HOLD + T,
    ease: 0,
    marks: [{ t: HOLD, what: "cold", daily: H }],
    still: HOLD + T,
    at: (t, tall) => {
      const u = clamp((t - HOLD) / T),
        e = u ** 1.35,
        k = step(0, 1, u);
      return {
        h: u >= 1 ? H : Math.max(0, Math.exp(mix(l(guess), l(H), e)) - 0.6),
        eye: mix(GUESS_EYE, EYE, k),
        pitch: mix(GUESS_PITCH(tall), lookAt(H, down, tall), k),
        yaw: GUESS_YAW(tall),
        fov: mix(GUESS_FOV, 64 * rad, k),
        back: 0,
      };
    },
  };
}
/** your own height. First at however many there are the most of, long enough to read one number; then the other way; then it's yours */
export const TURN = 4.2,
  REST = 8.4;
export function here(H: number): Shot {
  const down = mostUnder(H),
    P = (tall: boolean) => {
      const a = lookAt(H, down, tall),
        b = lookAt(H, !down, tall);
      return curve([
        [0, a],
        [TURN, a + (down ? -2 : 2) * rad],
        [TURN + 1.7, b],
        [REST, b],
        [REST + 2.6, restPitch(H, tall)],
      ]);
    },
    wide = P(false),
    high = P(true);
  const Y = (tall: boolean) =>
      curve([
        [0, GUESS_YAW(tall)],
        [TURN, GUESS_YAW(tall) + 0.03],
        [REST + 2.6, restYaw(H)],
      ]),
    yw = Y(false),
    yh = Y(true),
    fov = curve([
      [0, 64 * rad],
      [REST, 64 * rad],
      [REST + 2.6, REST_FOV],
    ]);
  return {
    len: Infinity,
    ease: 0,
    still: 2,
    marks: [
      { t: 0, what: "arrive", daily: H },
      { t: TURN, what: "other", daily: H },
      { t: REST, what: "rest", daily: H },
    ],
    // it stops dead, and that shakes you
    at: (t, tall) => ({
      h: H,
      eye: EYE,
      pitch:
        (tall ? high : wide)(t) +
        (down ? 1 : -1) * 2.6 * rad * Math.exp(-t * 6) * Math.sin(t * 34),
      yaw: (tall ? yh : yw)(t),
      fov: fov(t),
      back: 0,
    }),
  };
}

/** how far up the whole ball is in the picture and fills most of it: five sixths of whichever way that is narrow */
export const WHOLE = 323,
  WHOLE_TALL = 574;
/** straight at it, or as good as: it sits a little under the middle, and what the page says goes over it */
const FULL_ON = -86 * rad;
/** leaving: the whole ball has to come into view, and be looked at, before it is a spark. When it has, everything stops for three seconds */
export const AWAY = 1e4,
  STAY = 3;
export function leave(h0: number): Shot {
  const a = Math.log10(h0 + EYE),
    t1 = 3.9,
    T = t1 + STAY,
    rise = (tall: boolean) => {
      const b = Math.max(a + 0.2, Math.log10(tall ? WHOLE_TALL : WHOLE));
      return curve([
        [0, a],
        [1.1, a + 0.12 * Math.min(1, b - a)],
        [t1, b],
        [T, b + 0.035],
      ]);
    };
  const pitch = (tall: boolean) =>
      curve([
        [0, restPitch(h0, tall)],
        [0.9, restPitch(h0, tall)],
        [t1, FULL_ON],
      ]),
    wide = [rise(false), pitch(false)],
    high = [rise(true), pitch(true)],
    yaw = curve([
      [0, restYaw(h0)],
      [t1, BEYOND],
    ]);
  return {
    len: T,
    ease: 1.6,
    marks: [{ t: t1 - 0.1, what: "ball", daily: AWAY }],
    still: t1 + 1,
    at: (t, tall) => {
      const [z, p] = tall ? high : wide;
      return {
        h: 10 ** z(t) - EYE,
        eye: EYE,
        pitch: p(t),
        yaw: yaw(t),
        fov: 60 * rad,
        back: 0,
      };
    },
  };
}

/** what the moon is to the side of the way up, metres: this far ahead of you, and this far to the right */
export const MOON_AT = [2_500_000, 750_000];
const TO_MOON = Math.atan2(-MOON_AT[1], MOON_AT[0]);
/**
 * Everything over everybody, in one go. You turn your back on the ball and look up, and there are the last ten thousand;
 * up through them, past whoever has a name, one to each side, until there is nobody; then faster and faster, round the
 * moon, and to rest beside the last one of all. `ahead`: whoever is over you, lowest first.
 * Like the fall, only the other way up: every metre counts for as much as it is near something.
 */
export function rush(h0: number, ahead: Stop[]): Shot {
  const end = ahead[ahead.length - 1],
    top = end.daily + end.over - EYE,
    moon = h0 < MOON && top > MOON,
    near = (h: number) =>
      Math.log(1 + h) +
      (moon ? Math.asinh((h - MOON) / 2.2e6) : 0) -
      Math.log(1 + Math.max(0, top - h) / 2),
    high = (name: string) => NAMES.find((n) => n.name === name)!.daily;
  // [how high, and how many seconds it takes from the one before]. Whoever starts higher up has less of it
  const plan: [number, number][] = [
    [6e3, 1.55],
    [LINE, 1.2],
    [high("Shah Rukh Khan"), 2.1],
    [high("Cristiano Ronaldo"), 1.8],
    [high("Taylor Swift"), 0.95],
    [3e6, 0.5],
    [high("Jeff Bezos"), 1.05],
    [MOON - 1.1e7, 0.85],
    [MOON, 0.8],
    [MOON + 1.1e7, 0.7],
    [MOON * 1.25, 0.35],
  ];
  const way: [number, number][] = plan.filter(
    ([h]) => h > h0 * 1.15 && h < top * 0.9,
  );
  if (way.length) way[0] = [way[0][0], Math.max(1.3, way[0][1])];
  way.push([top - 2.4, 0.6], [top, 0.85]);
  let T = 0;
  const pace = curve([
    [0, near(h0)],
    ...way.map(([h, s]): Key => [(T += s), near(h)]),
  ]);
  const h = (t: number) => {
    if (t >= T) return top;
    if (t <= 0) return h0;
    const u = pace(t);
    let a = h0,
      b = top;
    for (let i = 0; i < 64; i++) {
      const m = (a + b) / 2;
      if (near(m) < u) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  const when = (m: number) => {
    let a = 0,
      b = T;
    for (let i = 0; i < 40; i++) {
      const q = (a + b) / 2;
      if (h(q) < m) a = q;
      else b = q;
    }
    return b;
  };
  const met = ahead.filter((s) => s !== end && s.daily > h0 * 1.02),
    by: By[] = [
      ...met.filter((s) => s.kind === "name"),
      ...MEET.filter((s) => s.daily > h0 * 1.02 && s.daily < top * 0.9),
    ]
      .sort((a, b) => a.daily - b.daily)
      .map((stop, i) => ({
        stop,
        t: when(stop.daily),
        side: [-0.85, 0.8, -0.7, 0.9, -0.95, 0.7, -0.8][i % 7],
        over: [0.3, -0.25][i % 2],
        rises: true,
      }));
  const marks: Shot["marks"] = [];
  if (h0 < LINE && top > LINE)
    marks.push({ t: when(LINE), what: "last", daily: LINE });
  for (const s of met)
    if (s.kind === "name")
      marks.push({ t: when(s.daily), what: "name", daily: s.daily });
  if (moon) marks.push({ t: when(MOON), what: "moon", daily: MOON });
  marks.sort((a, b) => a.t - b.t);
  /* where the eyes go: up, as soon as you are leaving; then to the moon, and after it as it goes by; and then down, to where you came from */
  const low = h0 < AWAY * 0.6,
    tilt = curve([
      [0, 0],
      [0.25, 0],
      [Math.min(2.05, T * 0.3), 1],
    ]),
    tm = moon ? when(MOON) : T,
    back = curve([
      [0, 0],
      [Math.max(0.1, T - 1.7), 0],
      [T - 0.5, 1],
    ]),
    [ma, mb] = MOON_AT,
    side = Math.hypot(ma, mb);
  const seek = moon
      ? curve([
          [0, 0],
          [Math.max(0.1, tm - 3), 0],
          [Math.max(0.2, tm - 1.2), 1],
        ])
      : () => 0,
    lens = curve([
      [0, 60 * rad],
      [Math.min(2, T * 0.3), 66 * rad],
      [Math.max(0.3 * T + 0.01, tm - 1.6), 76 * rad],
      [Math.max(0.3 * T + 0.02, tm - 0.1), 62 * rad],
      [T, AWAY_FOV],
    ]);
  const eyes = (t: number, tall: boolean) => {
    const f = lens(t),
      ups = Math.PI / 2 - 0.29 * fovOf(f, tall),
      after =
        Math.atan2(MOON - h(t), side) + 9 * rad * Math.tanh((t - tm) / 0.45),
      down = onto(AWAY_FOV, tall); // it comes from over you, and it goes under you
    return mix(
      mix(
        mix(low ? FULL_ON : down, ups, tilt(t)),
        Math.min(after, 86 * rad),
        seek(t),
      ),
      down,
      back(t),
    );
  };
  return {
    len: T,
    ease: 1.2,
    marks,
    still: T,
    by,
    at: (t, tall) => ({
      h: h(t),
      eye: EYE,
      pitch: eyes(t, tall),
      yaw: BEYOND + TO_MOON * seek(t) * (1 - back(t)),
      fov: lens(t),
      back: 0,
    }),
  };
}

const drift = (s: Stop, t: number) =>
  s.kind === "moon" ? t * 220_000 : t * 0.16;
/** beside somebody, long enough to read who it is */
export const rest = (s: Stop): Shot => ({
  len: s.kind === "last" ? 3.4 : s.kind === "moon" ? 2.6 : 2.8,
  ease: 0.6,
  marks: [{ t: 0, what: s.kind, daily: s.daily }],
  still: 1,
  at: (t, tall) => ({
    h: s.daily + s.over + drift(s, t) - EYE,
    eye: EYE,
    pitch: onto(AWAY_FOV, tall),
    yaw: restYaw(s.daily, tall),
    fov: AWAY_FOV,
    back: 0,
  }),
});
/** for somebody who asked for less motion: in among the last ten thousand, looking up */
export const among = (): Shot => ({
  len: Infinity,
  ease: 0,
  marks: [{ t: 0, what: "last", daily: LINE }],
  still: 1,
  by: [{ stop: MEET[0], t: 1.75, side: -0.85, over: 0.3, rises: true }],
  at: (_, tall) => ({
    h: LINE * 1.12,
    eye: EYE,
    pitch: Math.PI / 2 - 0.29 * fovOf(66 * rad, tall),
    yaw: BEYOND,
    fov: 66 * rad,
    back: 0,
  }),
});
/** nobody is above this. Back off a little, and stay */
export function top(h0: number, daily: number): Shot {
  const T = 5.6,
    d = (t: number) => {
      const x = Math.min(t, T);
      return (
        0.16 * x +
        2.4 * step(1.4, T, x) ** 1.5 * x * 0.7 +
        (t > T ? 1.84 * 2.5 * (1 - Math.exp(-(t - T) / 2.5)) : 0)
      );
    };
  return {
    len: Infinity,
    ease: 0.6,
    marks: [{ t: 0.4, what: "top", daily }],
    still: 7,
    at: (t, tall) => ({
      h: h0 + d(t),
      eye: EYE,
      pitch: onto(AWAY_FOV, tall),
      yaw: BEYOND,
      fov: AWAY_FOV,
      back: 0,
    }),
  };
}
