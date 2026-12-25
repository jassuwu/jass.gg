/** What the theatre plays when the announcer has no voice: one short, recognisable figure per line. */
import type { Voice } from "../api.ts";
import { createBand, type Band, type Instruments } from "../music/band.ts";
import type { Kit } from "./kit.ts";

export interface Phrase {
  dur: number;
  play(k: Kit, inst: Instruments): void;
}

const D4 = 62;
const A4 = 69;
const D5 = 74;
const Eb5 = 75;
const A5 = 81;

const phrase = (dur: number, play: (b: Band) => void): Phrase => ({
  dur,
  play(k, inst) {
    // Dry: the announcer's bus has the room already.
    const nowhere = k.ctx.createGain();
    nowhere.gain.value = 0;
    nowhere.connect(k.out);
    play(createBand(k.ctx, inst, k.out, nowhere));
  },
});

/** Round n: a clapper to look up, then n strokes to count. */
const round = (n: number) =>
  phrase(1.75, (b) => {
    const gap = n > 3 ? 0.17 : 0.22;
    b.hit("hyoshigi", 0, 0.85);
    for (let i = 0; i < n; i++) {
      b.hit("nagado", 0.2 + i * gap, i === n - 1 ? 1 : 0.8);
      if (i === n - 1) b.hit("odaiko", 0.2 + i * gap, 1);
    }
  });

export const PHRASES: Record<Voice, Phrase> = {
  round_1: round(1),
  hajime: phrase(1.3, (b) => {
    // Kizami: the clappers run away with themselves, and the drum shuts the door.
    b.hit("hyoshigi", 0, 1);
    let t = 0.17;
    for (let gap = 0.125; t < 0.78; gap *= 0.84) {
      b.hit("hyoshigi", t, 0.62 + 0.3 * t);
      t += Math.max(0.045, gap);
    }
    b.hit("hyoshigi", 0.86, 1);
    b.hit("odaiko", 0.86, 1);
  }),
  ippon: phrase(1.5, (b) => {
    b.hit("odaiko", 0, 1);
    b.hit("nagado", 0, 1);
    b.hit("hyoshigi", 0.012, 0.9);
    b.pluck("shamisen", 0.14, A4, 0.9);
    b.pluck("shamisen", 0.26, D5, 1);
    b.hit("kane", 0.26, 0.8);
  }),
  aiuchi: phrase(2, (b) => {
    // Two at once, sour, and both slide off the bench.
    b.hit("nagado", 0, 1);
    b.hit("nagado", 0.045, 1);
    b.pluck("shamisen", 0.12, D5, 0.9);
    b.pluck("biwa", 0.12, 51, 0.9);
    b.blow({
      at: 0.36,
      g: 1,
      breath: 0.5,
      scoop: 0,
      fall: 7,
      notes: [{ t: 0, d: 0.75, p: Eb5 }],
    });
    b.hit("moku", 1.12, 0.8);
  }),
  double_kill: phrase(1.1, (b) => {
    [0, 0.17].forEach((t, i) => {
      b.hit("nagado", t, 0.9 + i * 0.1);
      b.pluck("shamisen", t, i ? A4 : D4, 0.9);
    });
    b.hit("kane", 0.17, 0.9);
  }),
  triple_kill: phrase(1.4, (b) => {
    [D4, A4, D5].forEach((p, i) => {
      b.hit("nagado", i * 0.15, 0.85 + i * 0.07);
      b.pluck("shamisen", i * 0.15, p, 0.9);
      b.hit("chiki", i * 0.15, 0.8);
    });
    b.hit("odaiko", 0.3, 1);
    b.hit("kane", 0.3, 1);
  }),
  mikiri: phrase(0.8, (b) => {
    b.pluck("koto", 0, D5, 0.8);
    b.pluck("koto", 0.06, A5, 0.95);
    b.hit("chiki", 0.06, 0.9);
  }),
  ryu: phrase(2.4, (b) => {
    for (let i = 0; i < 14; i++) b.hit("odaiko", i * 0.075, 0.3 + i * 0.045);
    b.blow({
      at: 0.1,
      g: 1.3,
      breath: 0.85,
      scoop: 4,
      fall: 5,
      notes: [
        { t: 0, d: 0.5, p: D5 },
        { t: 0.5, d: 0.9, p: Eb5 },
      ],
    });
    b.hit("kane", 1.05, 0.9);
    b.hit("odaiko", 1.05, 1);
  }),
  last_two: phrase(1.6, (b) => {
    for (const t of [0, 0.62]) {
      b.hit("odaiko", t, 0.75);
      b.hit("odaiko", t + 0.17, 1);
    }
    for (let i = 0; i < 9; i++)
      b.pluck("shamisen", 0.2 + i * 0.07, Eb5, 0.35 + i * 0.05);
    b.pluck("shamisen", 0.85, D5, 0.9);
  }),
};
