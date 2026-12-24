/**
 * THE CHORUS. Every row with an act, by its own name, cast in glass the way
 * the skills row casts words. They come in two to a beat, long ones first,
 * because that is the only order in which a pile of them stands up.
 *
 * Nothing here is simulated. Where a block is at any moment is a formula of
 * the clock, so all of them land on the band's eighths and none ever misses.
 */
import { CUE } from "./cues";
import { clamp, hash } from "./maths";

const G = 26;
/** Seconds between landings: an eighth. */
const STEP = 0.25;

export interface Block {
  text: string;
  /** Half its width, height and depth. */
  h: [number, number, number];
  /** Where it comes to rest. */
  at: [number, number, number];
  yaw: number;
  lands: number;
  uv: [number, number, number, number];
  tint: [number, number, number];
}

/* What glass gets dyed: gels, not the page's lime. */
const TINTS: [number, number, number][] = [
  [1, 0.55, 0.22],
  [0.35, 0.72, 1],
  [1, 0.42, 0.55],
  [0.42, 0.95, 0.78],
  [1, 0.82, 0.36],
  [0.66, 0.58, 1],
];

/** The words on one sheet, white on black, and each one's place on it. */
export function chorus(
  names: string[],
  font: string,
  tall: number,
  narrow: boolean,
  wing: number,
): { sheet: HTMLCanvasElement; blocks: Block[] } {
  const PX = 64;
  const LINE = 96;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `${PX}px ${font}`;
  const wide = names
    .map((text) => ({ text, w: probe.measureText(text).width }))
    .sort((a, b) => b.w - a.w);
  const sheet = document.createElement("canvas");
  sheet.width = 1024;
  sheet.height = LINE * wide.length;
  const g = sheet.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineWidth = 1.6;
  g.font = probe.font;
  g.textBaseline = "alphabetic";

  const scale = tall / LINE;
  const top = [0, 0];
  const blocks = wide.map(({ text, w }, i): Block => {
    const y = i * LINE;
    const pad = 34;
    const box = Math.min(1024, w + pad * 2);
    g.fillText(text, pad, y + 66, 1024 - pad * 2);
    g.strokeText(text, pad, y + 66, 1024 - pad * 2);
    const h: Block["h"] = [(box * scale) / 2, tall / 2, tall * 0.42];
    /* Two piles, or one on a phone, each a hair off square. */
    const pile = narrow ? 0 : i % 2;
    const x = narrow ? 0 : (pile ? 1 : -1) * wing;
    const rest = top[pile]!;
    top[pile] = rest + tall + 0.012;
    return {
      text,
      h,
      at: [
        x + (hash(i + 2) - 0.5) * tall * 0.5,
        rest + tall / 2,
        -2.5 + (hash(i + 9) - 0.5) * 0.12 + (narrow ? -0.4 : 0),
      ],
      yaw: (hash(i + 17) - 0.5) * 0.16 - (narrow ? 0 : (pile ? 1 : -1) * 0.13),
      lands: CUE.names + i * STEP,
      uv: [0, y / sheet.height, box / 1024, (y + LINE) / sheet.height],
      tint: TINTS[i % TINTS.length]!,
    };
  });
  return { sheet, blocks };
}

/** Sixteen floats a block, for the instances. */
export const NAME_FLOATS = 16;
export function place(blocks: Block[], t: number, out: Float32Array): void {
  blocks.forEach((b, i) => {
    const s = t - b.lands;
    const way = hash(i + 31) - 0.5;
    let y = 0;
    let roll = 0;
    let yaw = b.yaw;
    if (s < 0) {
      y = Math.min(9, 0.5 * G * s * s + -s * 1.2);
      roll = s * way * 5.5;
      yaw += s * way * 4;
    } else {
      /* It lands on a corner, rocks, and is still. */
      y = Math.abs(Math.sin(s * 13)) * Math.exp(-s * 9) * 0.09;
      roll = Math.sin(s * 19) * Math.exp(-s * 8) * way * 0.22;
    }
    /* A wave goes through the pile, top last, for each of the bows. */
    for (const [at, high] of [
      [CUE.bow, 0.1],
      [CUE.bow2, 0.17],
      [CUE.bow2 + 2, 0.12],
    ] as const) {
      const k = t - at - b.at[1] * 0.16 - Math.abs(b.at[0]) * 0.02;
      if (k > 0 && k < 0.42) {
        y += Math.sin((k / 0.42) * Math.PI) * high * (1 + b.at[1] * 0.5);
        roll += Math.sin((k / 0.42) * Math.PI * 2) * way * 0.12;
      }
    }
    out.set(
      [
        b.at[0],
        b.at[1] + y,
        b.at[2],
        yaw,
        ...b.h,
        roll,
        ...b.uv,
        ...b.tint,
        /* It lights as it lands, and keeps a little. */
        0.05 + 0.5 * clamp(1 - s * 1.6) * (s > 0 ? 1 : 0),
      ],
      i * NAME_FLOATS,
    );
  });
}
