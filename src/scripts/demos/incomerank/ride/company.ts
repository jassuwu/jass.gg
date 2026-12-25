/**
 * company.ts: who can hang next to whom. Seats are metres to the right, metres ahead, which way they face
 * (0 looks ahead), and 1 for the other way round. Nothing here knows how high anybody is.
 */
type Seat = [who: string, x: number, z: number, yaw: number, mirror?: 0 | 1];
const PI = Math.PI;
/** the last number is 1 where they are a household */
export const TOGETHER: [weight: number, seats: Seat[], kin?: 1][] = [
  [
    9,
    [
      ["eating", 0, -0.8, 0],
      ["tea", 0.06, 0.92, PI],
      ["noodles", 0.92, 0, -PI / 2],
    ],
  ],
  [
    8,
    [
      ["eating", 0, -0.85, 0],
      ["father", 0, 0.95, PI, 1],
      ["toddler", 0.85, 0, -PI / 2 - 0.2],
      ["tea-glass", -0.95, 0.02, PI / 2],
    ],
    1,
  ],
  [
    9,
    [
      ["talking-a", 0, -0.56, 0],
      ["talking-b", 0.05, 0.56, PI + 0.1],
    ],
  ],
  [
    8,
    [
      ["cards-a", 0, -0.75, 0],
      ["cards-b", 0, 0.75, PI],
    ],
  ],
  [
    8,
    [
      ["combing", 0, -0.25, 0],
      ["combed", 0, 0.27, 0],
    ],
    1,
  ],
  [
    6,
    [
      ["telly", -0.46, 0, 0.12],
      ["telly-child", 0.5, 0.1, -0.14],
    ],
    1,
  ],
  [
    6,
    [
      ["dance-a", -0.62, 0.1, 1.2],
      ["dance-b", 0.66, 0.2, -1.2],
      ["drum", 0.05, -1.15, 0],
    ],
  ],
  [
    6,
    [
      ["guitar", 0, -0.95, 0],
      ["dance-c", 0.72, 0.62, -2.2],
      ["texting", -0.85, 0.45, 2.1],
    ],
  ],
  [
    5,
    [
      ["knitting", -0.62, 0, 0.35],
      ["homework", 0.72, 0.5, -1.0],
    ],
    1,
  ],
  [
    6,
    [
      ["cooking", 0, -0.62, 0],
      ["washing-up", 0.95, 0.42, -2.2],
    ],
  ],
  [
    5,
    [
      ["cooking", 0, -0.62, 0],
      ["toddler", -0.8, 0.38, 2.3],
      ["newspaper", 0.86, 0.62, -2.4],
    ],
    1,
  ],
  [
    5,
    [
      ["asleep", 0, -0.42, 0],
      ["asleep-child", 0.05, 0.5, PI],
    ],
    1,
  ],
  [
    4,
    [
      ["elder", -0.55, 0, 0.45],
      ["flute", 0.62, 0.15, -0.6],
    ],
    1,
  ],
  [
    4,
    [
      ["laptop", -0.52, 0, 0.3],
      ["reading", 0.6, 0.05, -0.35],
    ],
  ],
];
/** on their own. Whoever isn't here is only ever seen with the one they're with. The wheelchair's 2 makes about one figure in a hundred, which is about how many people need one (WHO: some 80 million) */
export const ALONE: [weight: number, who: string][] = [
  [0, "hello"], // by hand, once: see HERE in seating.ts
  [3, "eating"],
  [3, "noodles"],
  [4, "tea"],
  [4, "tea-glass"],
  [5, "phone-call"],
  [5, "phone-sari"],
  [5, "texting"],
  [5, "phone-back"],
  [5, "laptop"],
  [2, "wheelchair"],
  [6, "asleep"],
  [5, "asleep-child"],
  [6, "baby"],
  [5, "father"],
  [5, "shoulders"],
  [4, "toddler"],
  [5, "washing-up"],
  [6, "cooking"],
  [5, "brushing"],
  [5, "homework"],
  [6, "reading"],
  [5, "newspaper"],
  [4, "praying"],
  [4, "lamp-prayer"],
  [3, "prostrate"],
  [5, "fixing"],
  [5, "knitting"],
  [5, "shopping"],
  [4, "guitar"],
  [4, "drum"],
  [4, "flute"],
  [4, "dance-a"],
  [3, "dance-b"],
  [4, "dance-c"],
  [5, "stretching"],
  [4, "telly"],
  [5, "looking-out"],
  [5, "dangling"],
  [5, "elder"],
  [6, "waiting"],
];
/** lying down, sitting or standing: all that is left of anybody at ten pixels tall */
const LIE = "phone-back asleep asleep-child homework",
  STAND =
    "phone-call baby shoulders brushing shopping phone-sari dance-a dance-b dance-c stretching looking-out waiting";
export const posture = (id: string) =>
  LIE.split(" ").includes(id)
    ? "lie"
    : STAND.split(" ").includes(id)
      ? "stand"
      : "sit";
/** whose close-ups have to come before the first picture: whoever you wake up right next to */
export const FIRST =
  "eating tea noodles baby asleep texting homework reading".split(" ");
