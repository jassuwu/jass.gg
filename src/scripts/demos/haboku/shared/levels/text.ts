/** Words for every stage. Kept apart from the geometry so the kanji build script can read
 *  which characters it needs without building the levels. */
export interface LevelText {
  kanji: string;
  romaji: string;
  meaning: string;
  /** 5-7-5 on. */
  jp: [string, string, string];
  en: [string, string, string];
}

export const TEXT = {
  kokoro: {
    kanji: "心",
    romaji: "kokoro",
    meaning: "heart",
    jp: ["鼓動打つ", "たびに足場が", "揺れている"],
    en: ["each time it beats", "the ground I stand on", "shifts a little"],
  },
} satisfies Record<string, LevelText>;

export type LevelId = keyof typeof TEXT;
