/** One synthesised stand-in for every logical sound. Loudness is matched afterwards, so levels in here
 *  only balance the layers of one sound against each other. */
import type { Sfx } from "../api.ts";
import * as D from "./drums.ts";
import {
  between,
  drive,
  echoes,
  grains,
  noise,
  pan,
  playBuffer,
  ring,
  tone,
  tremble,
  turbulence,
  vary,
  type Kit,
} from "./kit.ts";
import { koto, shamisen } from "./strings.ts";

export interface Recipe {
  dur: number;
  /** Variants to render. */
  n?: number;
  stereo?: true;
  /** Sustained: everything from this second onward loops, what comes before is the way in. */
  loop?: number;
  play: (k: Kit) => void;
}

/** Air moved by something fast. */
function swish(
  k: Kit,
  o: {
    at?: number;
    dur: number;
    f: [number, number, number];
    q: number;
    g: number;
    peak?: number;
    to?: AudioNode;
  },
) {
  const p = o.peak ?? 0.45;
  const j = vary(k, 0.12);
  const f = [
    [0, o.f[0] * j],
    [o.dur * p, o.f[1] * j],
    [o.dur, o.f[2] * j],
  ] as const;
  noise(k, {
    at: o.at,
    a: o.dur * p,
    d: o.dur * 0.8,
    g: o.g,
    f: [
      ["bandpass", f, o.q],
      ["bandpass", f, o.q * 0.6],
    ],
    to: o.to,
  });
}

/** Wet body: burst, bubbles and flung drops. */
function wet(
  k: Kit,
  o: { at?: number; g: number; size: number; drops: number; to?: AudioNode },
) {
  const at = o.at ?? 0;
  noise(k, {
    at,
    a: 0.002,
    d: 0.09 * o.size,
    g: 1.1 * o.g,
    f: [
      [
        "lowpass",
        [
          [0, 4200],
          [0.07 * o.size, 420],
        ],
        3,
      ],
    ],
    to: o.to,
  });
  noise(k, {
    at: at + 0.012,
    a: 0.012,
    d: 0.12 * o.size,
    g: 0.7 * o.g,
    color: "pink",
    f: [
      [
        "bandpass",
        [
          [0, 1500],
          [0.1 * o.size, 340],
        ],
        2.5,
      ],
    ],
    to: o.to,
  });
  grains(k, {
    at: at + 0.02,
    dur: 0.1 * o.size,
    rate: 90,
    g: 0.5 * o.g,
    len: [0.006, 0.018],
    f: [260, 900],
    dirt: 0.08,
    glide: 0.4,
    to: o.to,
  });
  if (o.drops)
    grains(k, {
      at: at + 0.07,
      dur: 0.28 * o.size,
      rate: [
        [0, o.drops * 2],
        [0.28 * o.size, o.drops * 0.4],
      ],
      g: [
        [0, 0.32 * o.g],
        [0.28 * o.size, 0.1 * o.g],
      ],
      len: [0.003, 0.009],
      f: [620, 2100],
      dirt: 0.1,
      glide: 0.45,
      to: o.to,
    });
}

const paperRustle = (
  k: Kit,
  at: number,
  dur: number,
  g: number,
  rate = 260,
  to?: AudioNode,
) =>
  grains(k, {
    at,
    dur,
    rate,
    g: [
      [0, g],
      [dur * 0.4, g * 0.8],
      [dur, g * 0.15],
    ],
    len: [0.0007, 0.005],
    f: [2200, 7800],
    dirt: 0.8,
    filt: [["peaking", 3400, 0.8, 5]],
    to,
  });

/** Bristles dragged across dry-ish paper. */
function bristles(
  k: Kit,
  o: { at?: number; dur: number; g: number; body: number; press?: number },
) {
  const at = o.at ?? 0;
  const t = turbulence(k, 55, 0.8);
  const slow = turbulence(k, 9, 0.5, t);
  const p = o.press ?? 0.25;
  const env = (g: number) => ({
    at,
    a: o.dur * p,
    h: o.dur * (0.45 - p * 0.5),
    d: o.dur * 0.75,
    g,
  });
  noise(k, {
    ...env(o.g),
    f: [
      [
        "bandpass",
        [
          [0, 1500],
          [o.dur * 0.4, 2700 * vary(k, 0.15)],
          [o.dur, 1700],
        ],
        0.9,
      ],
    ],
    to: slow,
  });
  noise(k, {
    ...env(o.g * 0.5),
    f: [
      [
        "bandpass",
        [
          [0, 5200],
          [o.dur, 3600],
        ],
        1.1,
      ],
    ],
    to: slow,
  });
  noise(k, {
    ...env(o.g * o.body),
    color: "pink",
    f: [
      [
        "bandpass",
        [
          [0, 420],
          [o.dur * 0.5, 620],
          [o.dur, 380],
        ],
        1.4,
      ],
    ],
    to: slow,
  });
}

/** Steel, not a bell: crowded high partials that never line up. */
const STEEL = [
  [1, 0.5, 1],
  [1.32, 0.8, 0.85],
  [1.71, 0.6, 0.9],
  [2.09, 0.75, 0.7],
  [2.53, 0.5, 0.6],
  [3.07, 0.55, 0.5],
  [3.61, 0.35, 0.4],
  [4.4, 0.3, 0.3],
] as const;
const steel = (
  k: Kit,
  o: {
    at?: number;
    f: number;
    g: number;
    t: number;
    to?: AudioNode;
    a?: number;
  },
) =>
  ring(k, {
    at: o.at,
    f: o.f,
    g: o.g,
    a: o.a,
    to: o.to,
    modes: STEEL.map(
      ([r, g, t]) => [r * vary(k, 0.015), g * vary(k, 0.3), t * o.t] as const,
    ),
  });

function boom(
  k: Kit,
  o: {
    at?: number;
    f0: number;
    f1: number;
    fall: number;
    d: number;
    g: number;
    to?: AudioNode;
  },
) {
  tone(k, {
    at: o.at,
    a: 0.002,
    h: 0.02,
    d: o.d,
    g: o.g,
    f: [
      [0, o.f0],
      [o.fall, o.f1],
    ],
    to: o.to,
  });
}

export const RECIPES: Record<Sfx, Recipe> = {
  // ------------------------------------------------------------ body
  jump: {
    dur: 0.26,
    n: 3,
    play(k) {
      swish(k, { dur: 0.17, f: [420, 1500, 1900], q: 1, g: 1, peak: 0.35 });
      tone(k, {
        a: 0.004,
        d: 0.12,
        g: 0.4,
        f: [
          [0, 135 * vary(k, 0.08)],
          [0.08, 240],
        ],
      });
      noise(k, { d: 0.035, g: 0.3, f: [["bandpass", 2600, 0.9]] });
    },
  },
  walljump: {
    dur: 0.28,
    n: 3,
    play(k) {
      noise(k, {
        d: 0.06,
        g: 0.8,
        f: [["bandpass", 1500 * vary(k, 0.15), 1.2]],
      });
      ring(k, {
        f: 240 * vary(k, 0.06),
        g: 0.5,
        modes: [
          [1, 1, 0.09],
          [2.3, 0.5, 0.05],
        ],
      });
      swish(k, {
        at: 0.02,
        dur: 0.17,
        f: [600, 2100, 2500],
        q: 1.1,
        g: 0.8,
        peak: 0.3,
      });
    },
  },
  land: {
    dur: 0.32,
    n: 4,
    play(k) {
      const f = vary(k, 0.1);
      boom(k, { f0: 210 * f, f1: 78 * f, fall: 0.06, d: 0.17, g: 0.5 });
      noise(k, {
        a: 0.001,
        d: 0.1,
        g: 1.5,
        color: "pink",
        f: [["bandpass", 430 * f, 0.6]],
      });
      noise(k, { d: 0.035, g: 0.55, f: [["bandpass", 2000, 0.8]] });
      paperRustle(k, 0.015, 0.09, 0.2, 180);
    },
  },
  step: {
    dur: 0.12,
    n: 5,
    play(k) {
      noise(k, {
        a: 0.002,
        d: 0.045,
        g: 0.7,
        color: "pink",
        f: [["bandpass", 900 * vary(k, 0.2), 0.8]],
      });
      tone(k, {
        a: 0.001,
        d: 0.05,
        g: 0.35,
        f: [
          [0, 240 * vary(k, 0.12)],
          [0.03, 150],
        ],
      });
      noise(k, {
        at: 0.012,
        a: 0.006,
        d: 0.035,
        g: 0.16,
        f: [["bandpass", 3600, 1]],
      });
    },
  },
  fall: {
    // hyuuu: down, down, and gone
    dur: 1.05,
    n: 2,
    play(k) {
      const f = vary(k, 0.06);
      const pts = [
        [0, 1450 * f],
        [0.12, 1620 * f],
        [0.95, 330 * f],
      ] as const;
      const wob = tremble(
        k,
        [
          [0, 6],
          [0.9, 11],
        ],
        0.35,
      );
      tone(k, {
        a: 0.05,
        h: 0.45,
        d: 0.55,
        g: 0.5,
        jitter: 25,
        f: pts,
        to: wob,
      });
      tone(k, {
        a: 0.05,
        h: 0.4,
        d: 0.4,
        g: 0.12,
        f: pts.map(([t, v]) => [t, v * 2] as const),
        to: wob,
      });
      noise(k, {
        a: 0.06,
        h: 0.45,
        d: 0.55,
        g: 2.4,
        f: [["bandpass", pts, 7]],
        to: wob,
      });
      noise(k, {
        a: 0.1,
        h: 0.4,
        d: 0.6,
        g: 0.35,
        color: "pink",
        f: [
          [
            "bandpass",
            [
              [0, 900],
              [0.9, 260],
            ],
            0.8,
          ],
        ],
      });
    },
  },
  death: {
    // The whole theatre stamps its foot. Slow motion will drag it lower still.
    dur: 2,
    n: 2,
    stereo: true,
    play(k) {
      const d = drive(k, 2, 0.8);
      D.odaiko(k, { v: 1, g: 0.8 });
      boom(k, { f0: 260, f1: 46, fall: 0.2, d: 1.1, g: 0.42 });
      noise(k, {
        a: 0.001,
        d: 0.09,
        g: 1.5,
        f: [["bandpass", 1500, 0.5]],
        to: d,
      });
      noise(k, {
        at: 0.004,
        a: 0.006,
        d: 0.5,
        g: 1.6,
        color: "pink",
        f: [
          [
            "bandpass",
            [
              [0, 900],
              [0.35, 210],
            ],
            0.7,
          ],
        ],
        to: d,
      });
      for (const [i, p] of [-0.6, 0.6].entries()) {
        noise(k, {
          at: i * 0.011,
          a: 0.003,
          d: 0.32,
          g: 0.55,
          f: [
            [
              "bandpass",
              [
                [0, 5200],
                [0.26, 700],
              ],
              1.1,
            ],
          ],
          to: pan(k, p),
        });
        ring(k, {
          at: 0.004,
          f: 187 + i * 1.3,
          g: 0.16,
          modes: [
            [1, 1, 1.6],
            [2.02, 0.7, 1.1],
            [2.74, 0.6, 0.8],
            [4.1, 0.35, 0.45],
            [5.6, 0.2, 0.3],
          ],
          to: pan(k, p),
        });
      }
      wet(k, { at: 0.05, g: 0.35, size: 1.6, drops: 40 });
    },
  },

  // ------------------------------------------------------------ fists
  punch: {
    dur: 0.22,
    n: 4,
    play(k) {
      const d = drive(k, 1.6);
      const f = vary(k, 0.1);
      tone(k, {
        a: 0.0008,
        d: 0.11,
        g: 0.8,
        f: [
          [0, 260 * f],
          [0.05, 95 * f],
        ],
        to: d,
      });
      noise(k, {
        a: 0.0005,
        d: 0.032,
        g: 1,
        f: [["bandpass", 1250 * f, 0.7]],
        to: d,
      });
      noise(k, {
        at: 0.006,
        a: 0.002,
        d: 0.05,
        g: 0.4,
        color: "pink",
        f: [["bandpass", 520, 1]],
        to: d,
      });
    },
  },
  punch_heavy: {
    dur: 0.55,
    n: 3,
    play(k) {
      const d = drive(k, 2);
      const f = vary(k, 0.08);
      boom(k, { f0: 260 * f, f1: 56 * f, fall: 0.1, d: 0.34, g: 0.7, to: d });
      tone(k, {
        a: 0.0006,
        d: 0.1,
        g: 0.6,
        type: "triangle",
        f: [
          [0, 520 * f],
          [0.06, 210 * f],
        ],
        to: d,
      });
      noise(k, {
        a: 0.0005,
        d: 0.05,
        g: 1.1,
        f: [["bandpass", 950 * f, 0.6]],
        to: d,
      });
      noise(k, { a: 0.0005, d: 0.018, g: 0.6, f: [["highpass", 2600]], to: d });
      noise(k, {
        at: 0.012,
        a: 0.004,
        d: 0.16,
        g: 0.7,
        color: "pink",
        f: [["bandpass", 330, 0.9]],
        to: d,
      });
      D.nagado(k, { v: 0.7, g: 0.35 });
    },
  },
  kick: {
    dur: 0.34,
    n: 3,
    play(k) {
      const d = drive(k, 1.7);
      const f = vary(k, 0.1);
      swish(k, { dur: 0.09, f: [500, 1300, 900], q: 1, g: 0.35, peak: 0.6 });
      tone(k, {
        at: 0.018,
        a: 0.001,
        d: 0.17,
        g: 0.75,
        f: [
          [0, 260 * f],
          [0.07, 84 * f],
        ],
        to: d,
      });
      noise(k, {
        at: 0.018,
        a: 0.0005,
        d: 0.05,
        g: 1.3,
        f: [["bandpass", 760 * f, 0.7]],
        to: d,
      });
      noise(k, {
        at: 0.02,
        a: 0.001,
        d: 0.02,
        g: 0.35,
        f: [["bandpass", 2900, 0.9]],
        to: d,
      });
    },
  },
  whoosh: {
    dur: 0.32,
    n: 4,
    play(k) {
      swish(k, { dur: 0.24, f: [350, 1250, 480], q: 1.3, g: 1 });
      swish(k, { dur: 0.2, f: [900, 2600, 1100], q: 1.6, g: 0.3 });
    },
  },
  throw: {
    // Tumbling end over end: whup, whup, whup.
    dur: 0.46,
    n: 3,
    play(k) {
      const spin = tremble(
        k,
        [
          [0, 15],
          [0.4, 11],
        ],
        0.85,
      );
      swish(k, {
        dur: 0.4,
        f: [500, 1500, 420],
        q: 1.1,
        g: 1,
        peak: 0.2,
        to: spin,
      });
      swish(k, { dur: 0.12, f: [400, 1800, 900], q: 1, g: 0.6, peak: 0.4 });
    },
  },

  // ------------------------------------------------------------ blades
  slash: {
    dur: 0.5,
    n: 4,
    play(k) {
      swish(k, { dur: 0.19, f: [1500, 5200, 1700], q: 2.2, g: 1, peak: 0.42 });
      swish(k, { dur: 0.17, f: [600, 2100, 700], q: 1.4, g: 0.55, peak: 0.4 });
      // The edge sings, and drops as it passes.
      const f = 3150 * vary(k, 0.05);
      ring(k, {
        at: 0.05,
        a: 0.02,
        f,
        g: 0.045,
        bend: [0.07, 0.05],
        modes: [
          [1, 1, 0.42],
          [1.503, 0.8, 0.36],
          [2.26, 0.5, 0.26],
          [2.98, 0.35, 0.18],
        ],
      });
    },
  },
  slash_hit: {
    dur: 0.46,
    n: 3,
    play(k) {
      const d = drive(k, 1.4);
      // Silk tearing, then what was under it.
      const rip = tremble(
        k,
        [
          [0, 190],
          [0.12, 90],
        ],
        0.8,
        d,
        "sawtooth",
      );
      noise(k, {
        a: 0.001,
        h: 0.02,
        d: 0.13,
        g: 0.9,
        f: [
          [
            "bandpass",
            [
              [0, 4600],
              [0.11, 1500],
            ],
            0.9,
          ],
        ],
        to: rip,
      });
      tone(k, {
        a: 0.001,
        d: 0.12,
        g: 0.7,
        f: [
          [0, 220],
          [0.05, 80],
        ],
        to: d,
      });
      noise(k, { d: 0.02, g: 0.7, f: [["highpass", 3000]], to: d });
      wet(k, { at: 0.03, g: 0.65, size: 1, drops: 50 });
      steel(k, { f: 2300, g: 0.05, t: 0.3 });
    },
  },
  thrust: {
    dur: 0.32,
    n: 3,
    play(k) {
      swish(k, { dur: 0.13, f: [700, 3000, 1500], q: 1.7, g: 1, peak: 0.6 });
      // The shaft flexes as it stops.
      const hum = tremble(k, 31, 0.5);
      ring(k, {
        at: 0.05,
        a: 0.006,
        f: 205 * vary(k, 0.06),
        g: 0.3,
        modes: [
          [1, 1, 0.2],
          [2.7, 0.5, 0.12],
          [5.2, 0.2, 0.06],
        ],
        to: hum,
      });
    },
  },
  pierce: {
    dur: 0.3,
    n: 3,
    play(k) {
      const d = drive(k, 1.6);
      noise(k, {
        a: 0.0004,
        d: 0.016,
        g: 1,
        f: [["bandpass", 2900 * vary(k, 0.1), 0.8]],
        to: d,
      });
      tone(k, {
        a: 0.0006,
        d: 0.075,
        g: 0.9,
        f: [
          [0, 620],
          [0.025, 165],
        ],
        to: d,
      });
      wet(k, { at: 0.014, g: 0.4, size: 0.7, drops: 24 });
    },
  },
  clash: {
    dur: 0.85,
    n: 3,
    play(k) {
      const d = drive(k, 1.3, 0.9);
      noise(k, { a: 0.0003, d: 0.02, g: 1.2, f: [["highpass", 2200]], to: d });
      steel(k, { f: 1480 * vary(k, 0.04), g: 0.3, t: 0.6, to: d });
      steel(k, { at: 0.004, f: 1930 * vary(k, 0.04), g: 0.26, t: 0.5, to: d });
      // Edge grinding along edge.
      const grit = tremble(
        k,
        [
          [0, 130],
          [0.2, 260],
        ],
        0.7,
        undefined,
        "sawtooth",
      );
      noise(k, {
        at: 0.03,
        a: 0.02,
        d: 0.2,
        g: 0.35,
        f: [
          [
            "bandpass",
            [
              [0, 3600],
              [0.2, 6400],
            ],
            3,
          ],
        ],
        to: grit,
      });
      tone(k, {
        a: 0.0008,
        d: 0.07,
        g: 0.5,
        f: [
          [0, 400],
          [0.03, 160],
        ],
        to: d,
      });
    },
  },
  parry: {
    // The best sound in the game: a clapper crack, then one clean high note that hangs there.
    dur: 1.25,
    n: 2,
    play(k) {
      D.hyoshigi(k, { v: 0.95, f: 1760 });
      const f = 2349.3;
      ring(k, {
        at: 0.002,
        f,
        a: 0.001,
        g: 0.34,
        modes: [
          [1, 1, 1.15],
          [1.0016, 0.7, 1.1],
          [2.01, 0.42, 0.7],
          [2.99, 0.3, 0.42],
          [0.5, 0.34, 0.6],
          [4.21, 0.16, 0.22],
        ],
      });
      noise(k, {
        at: 0.004,
        a: 0.02,
        d: 0.3,
        g: 0.13,
        f: [["highpass", 6500]],
      });
      tone(k, {
        a: 0.001,
        d: 0.09,
        g: 0.5,
        f: [
          [0, 330],
          [0.04, 150],
        ],
      });
    },
  },
  block: {
    // Lacquered board.
    dur: 0.26,
    n: 3,
    play(k) {
      const d = drive(k, 1.3);
      ring(k, {
        f: 285 * vary(k, 0.06),
        g: 0.8,
        bend: [0.15, 0.012],
        modes: [
          [1, 1, 0.13],
          [2.17, 0.7, 0.09],
          [3.55, 0.45, 0.06],
          [5.6, 0.25, 0.03],
        ],
        to: d,
      });
      noise(k, {
        a: 0.0005,
        d: 0.022,
        g: 0.8,
        f: [["bandpass", 1700, 0.7]],
        to: d,
      });
      tone(k, {
        a: 0.001,
        d: 0.09,
        g: 0.45,
        f: [
          [0, 190],
          [0.05, 90],
        ],
        to: d,
      });
    },
  },
  deflect: {
    dur: 0.4,
    n: 3,
    play(k) {
      noise(k, { a: 0.0003, d: 0.014, g: 0.8, f: [["highpass", 2800]] });
      steel(k, { f: 2150 * vary(k, 0.07), g: 0.24, t: 0.26 });
      swish(k, {
        at: 0.012,
        dur: 0.16,
        f: [1400, 3600, 5200],
        q: 2.4,
        g: 0.5,
        peak: 0.3,
      });
    },
  },

  // ------------------------------------------------------------ bows, guns, small iron
  bow_draw: {
    dur: 2.3,
    loop: 0.75,
    play(k) {
      // Stick-slip: hemp and laminated bamboo complaining, faster as the draw fills.
      const wood = [
        ["peaking", 340, 3, 12],
        ["peaking", 790, 4, 12],
        ["peaking", 1650, 4, 9],
        ["highpass", 160],
      ] as const;
      grains(k, {
        dur: 2.3,
        rate: [
          [0, 16],
          [0.6, 52],
          [0.75, 26],
          [2.3, 26],
        ],
        g: [
          [0, 0.35],
          [0.55, 1],
          [0.8, 0.4],
          [2.3, 0.4],
        ],
        len: [0.002, 0.008],
        f: [280, 1800],
        dirt: 0.35,
        regular: 0.8,
        filt: wood,
      });
      const w = tremble(k, 7, 0.4);
      tone(k, {
        a: 0.5,
        h: 3,
        d: 1,
        g: 0.045,
        type: "sawtooth",
        f: [
          [0, 82],
          [0.65, 146],
          [2.3, 146],
        ],
        filt: [["bandpass", 640, 2]],
        to: w,
      });
      noise(k, {
        a: 0.3,
        h: 3,
        d: 1,
        g: 0.05,
        f: [
          [
            "bandpass",
            [
              [0, 700],
              [0.65, 1500],
              [2.3, 1500],
            ],
            2,
          ],
        ],
        to: w,
      });
    },
  },
  bow_release: {
    dur: 0.62,
    n: 3,
    play(k) {
      playBuffer(k, shamisen(45, 1000 + Math.floor(k.rnd() * 50)), {
        g: 0.55,
        rate: vary(k, 0.03),
      });
      ring(k, {
        f: 520 * vary(k, 0.05),
        g: 0.45,
        modes: [
          [1, 1, 0.05],
          [2.3, 0.6, 0.03],
        ],
      });
      noise(k, { a: 0.0006, d: 0.02, g: 0.6, f: [["bandpass", 1900, 0.8]] });
      swish(k, {
        at: 0.008,
        dur: 0.2,
        f: [2200, 3800, 1200],
        q: 2.4,
        g: 0.7,
        peak: 0.2,
      });
    },
  },
  arrow_stick: {
    dur: 0.5,
    n: 4,
    play(k) {
      const f = vary(k, 0.09);
      ring(k, {
        f: 390 * f,
        g: 0.8,
        bend: [0.2, 0.008],
        modes: [
          [1, 1, 0.09],
          [2.6, 0.6, 0.05],
          [4.3, 0.3, 0.03],
        ],
      });
      noise(k, { a: 0.0004, d: 0.016, g: 0.8, f: [["bandpass", 2300, 0.8]] });
      // The shaft goes on shivering.
      const sh = tremble(
        k,
        [
          [0, 34],
          [0.4, 26],
        ],
        1,
        undefined,
        "triangle",
      );
      ring(k, {
        at: 0.01,
        a: 0.004,
        f: 212 * f,
        g: 0.5,
        modes: [
          [1, 1, 0.38],
          [2, 0.6, 0.28],
          [3.1, 0.35, 0.2],
        ],
        to: sh,
      });
    },
  },
  teppo: {
    dur: 1.7,
    n: 3,
    stereo: true,
    play(k) {
      const d = drive(k, 3.2, 1);
      const yard = echoes(k, [
        [0.093, 0.3, 1900],
        [0.171, 0.22, 1300],
        [0.297, 0.16, 800],
        [0.43, 0.1, 520],
      ]);
      noise(k, { a: 0.0003, d: 0.06, g: 1.7, f: [["highpass", 700]], to: d });
      noise(k, {
        a: 0.0003,
        d: 0.07,
        g: 1.2,
        f: [["bandpass", 1500 * vary(k, 0.1), 0.5]],
        to: yard,
      });
      boom(k, { f0: 230, f1: 52, fall: 0.09, d: 0.5, g: 0.5 });
      noise(k, {
        at: 0.002,
        a: 0.003,
        d: 0.34,
        g: 1.7,
        color: "pink",
        f: [
          ["highpass", 170],
          [
            "lowpass",
            [
              [0, 4200],
              [0.24, 480],
            ],
          ],
        ],
        to: d,
      });
      for (const p of [-0.8, 0.8])
        noise(k, {
          at: 0.03,
          a: 0.04,
          d: 1.5,
          g: 0.75,
          color: "pink",
          f: [
            [
              "bandpass",
              [
                [0, 620],
                [1.2, 170],
              ],
              0.6,
            ],
          ],
          to: pan(k, p),
        });
      // Powder still spitting in the pan.
      grains(k, {
        at: 0.06,
        dur: 0.3,
        rate: [
          [0, 110],
          [0.3, 15],
        ],
        g: [
          [0, 0.16],
          [0.3, 0.04],
        ],
        len: [0.0006, 0.003],
        f: [3000, 8000],
        dirt: 0.8,
      });
    },
  },
  dokyu: {
    // Ten a second: short, light, and mostly wood.
    dur: 0.16,
    n: 5,
    play(k) {
      const f = vary(k, 0.08);
      ring(k, {
        f: 680 * f,
        g: 0.7,
        modes: [
          [1, 1, 0.045],
          [2.2, 0.6, 0.03],
          [3.7, 0.4, 0.02],
        ],
      });
      noise(k, { a: 0.0004, d: 0.01, g: 0.5, f: [["bandpass", 3000, 0.9]] });
      tone(k, {
        a: 0.001,
        d: 0.06,
        g: 0.35,
        type: "triangle",
        f: [
          [0, 330 * f],
          [0.05, 280 * f],
        ],
      });
      swish(k, {
        at: 0.004,
        dur: 0.08,
        f: [2500, 3800, 1800],
        q: 2,
        g: 0.3,
        peak: 0.2,
      });
      ring(k, {
        at: 0.045,
        f: 1150 * f,
        g: 0.16,
        modes: [
          [1, 1, 0.02],
          [2.1, 0.5, 0.012],
        ],
      });
    },
  },
  shuriken: {
    dur: 0.42,
    n: 3,
    play(k) {
      const spin = tremble(
        k,
        [
          [0, 46],
          [0.35, 30],
        ],
        0.9,
      );
      swish(k, {
        dur: 0.3,
        f: [3200, 5600, 3000],
        q: 3,
        g: 1,
        peak: 0.15,
        to: spin,
      });
      ring(k, {
        a: 0.004,
        f: 3720 * vary(k, 0.05),
        g: 0.09,
        modes: [
          [1, 1, 0.3],
          [1.46, 0.8, 0.24],
          [2.18, 0.5, 0.15],
        ],
        to: spin,
      });
      noise(k, { a: 0.001, d: 0.02, g: 0.3, f: [["bandpass", 2400, 1]] });
    },
  },
  shuriken_bounce: {
    dur: 0.34,
    n: 4,
    play(k) {
      steel(k, { f: 2650 * vary(k, 0.1), g: 0.4, t: 0.22 });
      noise(k, { a: 0.0003, d: 0.008, g: 0.7, f: [["highpass", 3200]] });
    },
  },
  chain_throw: {
    dur: 0.6,
    n: 2,
    play(k) {
      D.links(k, {
        dur: 0.42,
        rate: [
          [0, 34],
          [0.42, 80],
        ],
        g: 0.55,
      });
      swish(k, { dur: 0.34, f: [500, 1700, 800], q: 1.2, g: 0.5, peak: 0.3 });
      noise(k, { d: 0.02, g: 0.3, f: [["bandpass", 1500, 1]] });
    },
  },
  chain_hit: {
    dur: 0.7,
    n: 3,
    play(k) {
      const d = drive(k, 1.4);
      ring(k, {
        f: 455 * vary(k, 0.05),
        g: 0.42,
        modes: [
          [1, 1, 0.26],
          [2.41, 0.8, 0.22],
          [3.93, 0.8, 0.17],
          [6.1, 0.6, 0.13],
          [8.7, 0.4, 0.08],
        ],
        to: d,
      });
      noise(k, {
        a: 0.0004,
        d: 0.02,
        g: 0.9,
        f: [["bandpass", 2600, 0.7]],
        to: d,
      });
      tone(k, {
        a: 0.001,
        d: 0.09,
        g: 0.6,
        f: [
          [0, 210],
          [0.05, 90],
        ],
        to: d,
      });
      D.links(k, {
        at: 0.03,
        dur: 0.24,
        rate: [
          [0, 70],
          [0.24, 18],
        ],
        g: 0.3,
      });
    },
  },

  // ------------------------------------------------------------ powder, wind, fire, sky
  bomb_throw: {
    dur: 0.42,
    n: 2,
    play(k) {
      swish(k, { dur: 0.3, f: [240, 720, 380], q: 1.1, g: 1, peak: 0.35 });
      grains(k, {
        dur: 0.32,
        rate: 170,
        g: [
          [0, 0.24],
          [0.32, 0.1],
        ],
        len: [0.0006, 0.003],
        f: [3500, 8000],
        dirt: 0.8,
      });
      ring(k, {
        f: 190,
        g: 0.35,
        modes: [
          [1, 1, 0.08],
          [2.5, 0.4, 0.04],
        ],
      });
    },
  },
  bomb_fuse: {
    dur: 1.7,
    loop: 0.2,
    play(k) {
      const sp = turbulence(k, 24, 0.7);
      noise(k, {
        a: 0.02,
        h: 3,
        d: 1,
        g: 0.42,
        f: [["bandpass", 5200, 0.7]],
        to: sp,
      });
      noise(k, {
        a: 0.02,
        h: 3,
        d: 1,
        g: 0.2,
        f: [["bandpass", 2100, 1.5]],
        to: sp,
      });
      grains(k, {
        dur: 1.7,
        rate: 85,
        g: 0.9,
        len: [0.0006, 0.004],
        f: [1800, 7500],
        dirt: 0.7,
      });
    },
  },
  explosion: {
    dur: 2.4,
    n: 3,
    stereo: true,
    play(k) {
      const d = drive(k, 3, 1);
      noise(k, { a: 0.0004, d: 0.06, g: 1.5, f: [["highpass", 300]], to: d });
      boom(k, { f0: 170 * vary(k, 0.08), f1: 36, fall: 0.3, d: 1.1, g: 0.75 });
      tone(k, {
        a: 0.001,
        d: 0.24,
        g: 0.7,
        f: [
          [0, 420],
          [0.12, 110],
        ],
        to: d,
      });
      noise(k, {
        at: 0.003,
        a: 0.005,
        h: 0.07,
        d: 0.75,
        g: 2,
        color: "pink",
        f: [
          ["highpass", 130],
          [
            "lowpass",
            [
              [0, 5600],
              [0.5, 520],
            ],
          ],
        ],
        to: d,
      });
      for (const p of [-0.75, 0.75]) {
        const lump = turbulence(k, 7, 0.7, pan(k, p));
        noise(k, {
          at: 0.05,
          a: 0.05,
          d: 2.3,
          g: 2.3,
          color: "pink",
          f: [
            [
              "bandpass",
              [
                [0, 800],
                [2, 150],
              ],
              0.6,
            ],
          ],
          to: lump,
        });
        // Splinters and shreds of paper coming down again.
        grains(k, {
          at: 0.22,
          dur: 1.1,
          rate: [
            [0, 60],
            [1.1, 9],
          ],
          g: [
            [0, 0.5],
            [1.1, 0.09],
          ],
          len: [0.002, 0.012],
          f: [500, 4200],
          dirt: 0.5,
          to: pan(k, p),
        });
      }
    },
  },
  gust: {
    dur: 0.85,
    n: 3,
    play(k) {
      // Oiled paper on bamboo ribs snapping open, then everything it pushes.
      grains(k, {
        dur: 0.06,
        rate: 190,
        g: 0.7,
        len: [0.002, 0.006],
        f: [900, 3200],
        dirt: 0.6,
        regular: 0.9,
      });
      const t = turbulence(k, 16, 0.65);
      noise(k, {
        at: 0.02,
        a: 0.09,
        h: 0.06,
        d: 0.62,
        g: 1.5,
        color: "pink",
        f: [
          [
            "bandpass",
            [
              [0, 260],
              [0.16, 1050 * vary(k, 0.12)],
              [0.75, 240],
            ],
            0.8,
          ],
        ],
        to: t,
      });
      noise(k, {
        at: 0.02,
        a: 0.07,
        d: 0.4,
        g: 0.35,
        f: [
          [
            "bandpass",
            [
              [0, 1300],
              [0.14, 3300],
              [0.6, 1200],
            ],
            1.2,
          ],
        ],
        to: t,
      });
      tone(k, {
        at: 0.02,
        a: 0.05,
        d: 0.35,
        g: 0.25,
        f: [
          [0, 80],
          [0.12, 130],
          [0.5, 60],
        ],
      });
    },
  },
  flame: {
    dur: 2.6,
    loop: 0.3,
    play(k) {
      const roar = turbulence(k, 13, 0.7);
      noise(k, {
        a: 0.05,
        h: 4,
        d: 1,
        g: 1.5,
        color: "pink",
        f: [
          ["highpass", 90],
          ["lowpass", 520],
          ["peaking", 210, 1, 4],
        ],
        to: roar,
      });
      noise(k, {
        a: 0.05,
        h: 4,
        d: 1,
        g: 1.1,
        color: "pink",
        f: [["bandpass", 1150, 0.7]],
        to: roar,
      });
      noise(k, {
        a: 0.03,
        h: 4,
        d: 1,
        g: 0.2,
        f: [["highpass", 3400]],
        to: turbulence(k, 30, 0.9),
      });
      grains(k, {
        dur: 2.6,
        rate: 26,
        g: 0.9,
        len: [0.0008, 0.005],
        f: [900, 5200],
        dirt: 0.6,
      });
    },
  },
  ignite: {
    dur: 0.65,
    n: 2,
    play(k) {
      noise(k, {
        a: 0.07,
        h: 0.03,
        d: 0.42,
        g: 1.4,
        color: "pink",
        f: [
          [
            "lowpass",
            [
              [0, 260],
              [0.09, 2600],
              [0.5, 380],
            ],
            1.2,
          ],
        ],
      });
      tone(k, {
        a: 0.05,
        d: 0.3,
        g: 0.4,
        f: [
          [0, 70],
          [0.1, 150],
          [0.35, 70],
        ],
      });
      grains(k, {
        at: 0.06,
        dur: 0.45,
        rate: [
          [0, 90],
          [0.45, 24],
        ],
        g: [
          [0, 0.45],
          [0.45, 0.15],
        ],
        len: [0.0008, 0.005],
        f: [1200, 6000],
        dirt: 0.6,
      });
    },
  },
  thunder_charge: {
    dur: 2.2,
    loop: 0.6,
    play(k) {
      // Hair standing up. Static thickens, something begins to hum a tritone.
      const up = [
        [0, 0.1],
        [0.55, 1],
        [2.2, 1],
      ] as const;
      grains(k, {
        dur: 2.2,
        rate: [
          [0, 25],
          [0.55, 170],
          [2.2, 170],
        ],
        g: up.map(([t, v]) => [t, v * 0.8] as const),
        len: [0.0004, 0.003],
        f: [1500, 9000],
        dirt: 0.6,
      });
      const buzz = tremble(k, 50, 0.7, undefined, "square");
      for (const [f, g] of [
        [98, 0.16],
        [138.6, 0.12],
      ] as const) {
        tone(k, {
          a: 0.5,
          h: 4,
          d: 1,
          g,
          type: "sawtooth",
          f: [
            [0, f * 0.7],
            [0.55, f],
            [2.2, f],
          ],
          filt: [
            [
              "bandpass",
              [
                [0, 500],
                [0.55, 1700],
                [2.2, 1700],
              ],
              1.2,
            ],
          ],
          to: buzz,
        });
      }
      const shim = tremble(k, 13, 0.6);
      for (const f of [1865, 2637, 3729])
        tone(k, {
          a: 0.55,
          h: 4,
          d: 1,
          g: 0.03,
          f: [
            [0, f * 0.8],
            [0.55, f],
            [2.2, f],
          ],
          to: shim,
        });
    },
  },
  thunder: {
    dur: 2.6,
    n: 3,
    stereo: true,
    play(k) {
      const d = drive(k, 3, 0.95);
      // The sky tears first: ragged high cracks.
      for (const [t, g] of [
        [0, 1.2],
        [0.019, 0.8],
        [0.043, 1],
        [0.071, 0.7],
        [0.118, 0.5],
      ] as const) {
        noise(k, {
          at: t * vary(k, 0.2),
          a: 0.0003,
          d: 0.035,
          g,
          f: [["highpass", 1300 * vary(k, 0.3)]],
          to: d,
        });
      }
      grains(k, {
        dur: 0.26,
        rate: [
          [0, 900],
          [0.26, 90],
        ],
        g: [
          [0, 0.8],
          [0.26, 0.15],
        ],
        len: [0.0003, 0.002],
        f: [1500, 9000],
        dirt: 0.7,
        to: d,
      });
      boom(k, { at: 0.03, f0: 150, f1: 42, fall: 0.2, d: 0.8, g: 0.5 });
      noise(k, {
        at: 0.03,
        a: 0.01,
        h: 0.06,
        d: 0.6,
        g: 1.5,
        color: "pink",
        f: [
          ["highpass", 140],
          [
            "lowpass",
            [
              [0, 2600],
              [0.5, 420],
            ],
          ],
        ],
        to: d,
      });
      for (const p of [-0.8, 0.8]) {
        const lump = turbulence(k, 5, 0.95, pan(k, p));
        noise(k, {
          at: 0.06,
          a: 0.05,
          h: 0.3,
          d: 2.4,
          g: 2.8,
          color: "pink",
          f: [
            [
              "bandpass",
              [
                [0, 900],
                [0.5, 380],
                [2.2, 130],
              ],
              0.6,
            ],
          ],
          to: lump,
        });
      }
    },
  },
  dragon: {
    dur: 3,
    n: 2,
    stereo: true,
    play(k) {
      const at = 0.03;
      const throat = drive(k, 2.6, 0.75);
      const rough = tremble(
        k,
        [
          [0, 38],
          [0.7, 27],
          [2.6, 19],
        ],
        0.75,
        throat,
        "triangle",
      );
      const f0 = [
        [0, 58],
        [0.32, 128],
        [1, 104],
        [2.6, 44],
      ] as const;
      const mouth: [readonly (readonly [number, number])[], number, number][] =
        [
          [
            [
              [0, 240],
              [0.35, 820],
              [1.2, 600],
              [2.6, 260],
            ],
            3.5,
            1.5,
          ],
          [
            [
              [0, 700],
              [0.35, 1350],
              [1.2, 1050],
              [2.6, 620],
            ],
            5,
            1,
          ],
          [
            [
              [0, 2000],
              [0.35, 2900],
              [2.6, 1900],
            ],
            4,
            0.5,
          ],
        ];
      for (const [f, q, g] of mouth) {
        for (const det of [1, 1.007, 1.5]) {
          tone(k, {
            at,
            a: 0.22,
            h: 0.7,
            d: 2,
            g: g * (det === 1.5 ? 0.25 : 0.5),
            type: "sawtooth",
            jitter: 70,
            f: f0.map(([t, v]) => [t, v * det] as const),
            filt: [["bandpass", f, q]],
            to: rough,
          });
        }
        noise(k, {
          at,
          a: 0.2,
          h: 0.6,
          d: 2.1,
          g: g * 1.3,
          color: "pink",
          f: [["bandpass", f, q * 0.6]],
          to: rough,
        });
      }
      // A thread of nohkan flute riding on top: this animal is a god.
      const cry = [
        [0, 1200],
        [0.3, 2700],
        [0.55, 2350],
        [1.3, 2500],
        [2.2, 1250],
      ] as const;
      const v = tremble(k, 7, 0.4);
      tone(k, {
        at: at + 0.06,
        a: 0.25,
        h: 0.5,
        d: 1.5,
        g: 0.07,
        f: cry,
        to: v,
      });
      noise(k, {
        at: at + 0.06,
        a: 0.25,
        h: 0.5,
        d: 1.5,
        g: 0.9,
        f: [["bandpass", cry, 14]],
        to: v,
      });
      for (const p of [-0.8, 0.8])
        noise(k, {
          at,
          a: 0.3,
          h: 0.4,
          d: 2.2,
          g: 0.5,
          color: "pink",
          f: [
            [
              "bandpass",
              [
                [0, 300],
                [0.5, 1600],
                [2.6, 350],
              ],
              0.8,
            ],
          ],
          to: turbulence(k, 11, 0.6, pan(k, p)),
        });
      D.odaiko(k, { v: 1, g: 0.4 });
      boom(k, { f0: 130, f1: 44, fall: 0.4, d: 1.4, g: 0.25 });
    },
  },

  // ------------------------------------------------------------ talismans and ink
  pickup: {
    dur: 0.8,
    n: 2,
    play(k) {
      paperRustle(k, 0, 0.09, 0.8, 420);
      swish(k, {
        dur: 0.09,
        f: [1200, 3400, 2400],
        q: 1.2,
        g: 0.35,
        peak: 0.6,
      });
      playBuffer(k, koto(74), { at: 0.035, g: 0.5 });
      playBuffer(k, koto(81), { at: 0.105, g: 0.55 });
    },
  },
  drop: {
    // A slip of paper tumbling out of the sky, and a wind bell somewhere.
    dur: 1.1,
    n: 3,
    play(k) {
      const flap = tremble(
        k,
        [
          [0, 15],
          [0.8, 8],
        ],
        0.95,
        undefined,
        "triangle",
      );
      paperRustle(k, 0, 0.8, 1, 380, flap);
      noise(k, {
        a: 0.05,
        h: 0.2,
        d: 0.6,
        g: 0.3,
        f: [
          [
            "bandpass",
            [
              [0, 2600],
              [0.8, 1200],
            ],
            1,
          ],
        ],
        to: flap,
      });
      ring(k, {
        at: 0.04,
        f: 2637 * vary(k, 0.01),
        a: 0.002,
        g: 0.13,
        modes: [
          [1, 1, 0.95],
          [2.71, 0.4, 0.5],
          [5.1, 0.12, 0.2],
        ],
      });
    },
  },
  empty: {
    dur: 0.3,
    n: 2,
    play(k) {
      for (const [t, g, f] of [
        [0, 1, 1250],
        [0.062, 0.7, 980],
      ] as const) {
        ring(k, {
          at: t,
          f: f * vary(k, 0.04),
          g: g * 0.6,
          modes: [
            [1, 1, 0.028],
            [2.4, 0.5, 0.016],
          ],
        });
        noise(k, {
          at: t,
          a: 0.0004,
          d: 0.01,
          g: g * 0.6,
          f: [["bandpass", 2800, 1]],
        });
      }
      noise(k, {
        at: 0.07,
        a: 0.02,
        d: 0.12,
        g: 0.2,
        f: [["bandpass", 1800, 0.8]],
      });
    },
  },
  break: {
    // Ink dried hard as slate.
    dur: 0.8,
    n: 4,
    play(k) {
      const d = drive(k, 1.7);
      for (const t of [0, 0.022 * vary(k, 0.4), 0.06 * vary(k, 0.3)]) {
        ring(k, {
          at: t,
          f: between(k, 420, 760),
          g: 0.45,
          modes: [
            [1, 1, 0.06],
            [1.83, 0.9, 0.05],
            [2.9, 0.7, 0.035],
            [4.7, 0.4, 0.02],
          ],
          to: d,
        });
        noise(k, {
          at: t,
          a: 0.0004,
          d: 0.025,
          g: 0.8,
          f: [["bandpass", 1900 * vary(k, 0.25), 0.7]],
          to: d,
        });
      }
      tone(k, {
        a: 0.001,
        d: 0.16,
        g: 0.7,
        f: [
          [0, 180],
          [0.09, 62],
        ],
        to: d,
      });
      grains(k, {
        at: 0.05,
        dur: 0.5,
        rate: [
          [0, 130],
          [0.5, 14],
        ],
        g: [
          [0, 0.65],
          [0.5, 0.12],
        ],
        len: [0.002, 0.012],
        f: [380, 2900],
        dirt: 0.4,
      });
    },
  },
  splat: {
    dur: 0.55,
    n: 5,
    play: (k) => wet(k, { g: 1, size: between(k, 0.8, 1.2), drops: 60 }),
  },
  paint: {
    dur: 2.6,
    loop: 0.25,
    play(k) {
      const br = turbulence(k, 48, 0.75, turbulence(k, 4, 0.75));
      noise(k, {
        a: 0.03,
        h: 4,
        d: 1,
        g: 0.9,
        f: [["bandpass", 2300, 0.8]],
        to: br,
      });
      noise(k, {
        a: 0.03,
        h: 4,
        d: 1,
        g: 1,
        color: "pink",
        f: [["bandpass", 560, 1.5]],
        to: br,
      });
      grains(k, {
        dur: 2.6,
        rate: 15,
        g: 0.35,
        len: [0.004, 0.012],
        f: [380, 1300],
        dirt: 0.15,
        glide: 0.4,
      });
    },
  },
  brush_stroke: {
    dur: 0.6,
    n: 5,
    play: (k) =>
      bristles(k, {
        dur: 0.46 * vary(k, 0.12),
        g: 1,
        body: 0.9,
        press: between(k, 0.12, 0.35),
      }),
  },
  stamp: {
    // Stone seal, cinnabar paste, paper on a low table. Then it lets go.
    dur: 0.6,
    n: 2,
    play(k) {
      const d = drive(k, 1.6);
      boom(k, { f0: 280, f1: 92, fall: 0.045, d: 0.2, g: 0.55, to: d });
      ring(k, {
        f: 345,
        g: 0.9,
        modes: [
          [1, 1, 0.1],
          [2.3, 0.6, 0.06],
          [4.4, 0.3, 0.03],
        ],
        to: d,
      });
      noise(k, {
        a: 0.0006,
        d: 0.045,
        g: 1.3,
        f: [["bandpass", 1100, 0.6]],
        to: d,
      });
      noise(k, {
        at: 0.2,
        a: 0.05,
        d: 0.09,
        g: 0.16,
        f: [
          [
            "bandpass",
            [
              [0, 1300],
              [0.12, 3600],
            ],
            1.6,
          ],
        ],
      });
      paperRustle(k, 0.24, 0.1, 0.18, 200);
    },
  },
  paper: {
    dur: 0.62,
    n: 3,
    play(k) {
      const flap = tremble(
        k,
        [
          [0, 9],
          [0.5, 15],
        ],
        0.75,
      );
      paperRustle(k, 0, 0.5, 1, 420, flap);
      noise(k, {
        a: 0.08,
        h: 0.06,
        d: 0.35,
        g: 0.5,
        f: [
          [
            "bandpass",
            [
              [0, 1100],
              [0.18, 2900],
              [0.5, 1500],
            ],
            0.9,
          ],
        ],
        to: flap,
      });
      noise(k, {
        at: 0.02,
        a: 0.03,
        d: 0.12,
        g: 0.3,
        color: "pink",
        f: [["bandpass", 420, 1]],
      });
    },
  },

  // ------------------------------------------------------------ stagecraft
  telegraph: {
    // Clappers rattling faster under a rising drum: look up.
    dur: 0.8,
    n: 2,
    play(k) {
      D.roll(k, D.ka, {
        at: 0,
        dur: 0.56,
        from: 0.085,
        to: 0.036,
        v0: 0.3,
        v1: 1,
        g: 0.75,
      });
      D.roll(k, D.nagado, {
        at: 0.01,
        dur: 0.56,
        from: 0.1,
        to: 0.06,
        v0: 0.2,
        v1: 0.65,
        g: 0.4,
      });
      noise(k, {
        a: 0.5,
        d: 0.12,
        g: 0.3,
        f: [
          [
            "bandpass",
            [
              [0, 700],
              [0.56, 2600],
            ],
            3,
          ],
        ],
      });
    },
  },
  taiko: {
    dur: 1.7,
    n: 4,
    play: (k) => (
      D.odaiko(k, { v: 0.95, g: 0.7 }),
      D.nagado(k, { at: 0.002, v: 0.9, g: 0.6 })
    ),
  },
};
