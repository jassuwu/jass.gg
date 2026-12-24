/**
 * THE FOUR VOICES of the first music-to-my-ai: a kalimba, a piano, a sitar and
 * a harp, two recordings an octave. That project is an orchestra now and its
 * row plays one, so they live here, with the only act that still plays them.
 * (The trailer's score reads the same files: scripts/trailer/score.ts.)
 */
export interface Voice {
  /** The recordings this voice carries, two per octave. */
  samples: number[];
  /** Seconds from one recording to the next in the voice's one file. */
  slot: number;
}

export type VoiceName = "kalimba" | "piano" | "sitar" | "harp";

export const VOICES: Record<VoiceName, Voice> = {
  kalimba: { samples: [67, 72, 79, 84], slot: 0.75 },
  piano: { samples: [60, 67, 72, 79, 84], slot: 1.45 },
  sitar: { samples: [60, 67, 72, 79, 84], slot: 1.45 },
  harp: { samples: [72, 79, 84], slot: 1.45 },
};

/** The recording a note is played from: the closest one this voice carries. */
export function nearest(v: Voice, midi: number): number {
  return v.samples.reduce((a, b) =>
    Math.abs(b - midi) < Math.abs(a - midi) ? b : a,
  );
}
