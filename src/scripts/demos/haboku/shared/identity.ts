/** Slot pigments and player seals. */

export interface Pigment {
  /** Traditional colour name. */
  jp: string;
  en: string;
  /** Bright value: scarf, UI. */
  hex: number;
  /** Dark, ink-loaded value: the body strokes and the stains it leaves. */
  deep: number;
}

/** Index = slot. Chosen to stay apart from each other and from sumi black on warm paper. Vermilion comes
 *  last: it is also the colour of deadly ink, seals and final blows. */
export const PIGMENTS: readonly Pigment[] = [
  { jp: "藍", en: "indigo", hex: 0x1f5fae, deep: 0x142f57 },
  { jp: "山吹", en: "kerria gold", hex: 0xe09a12, deep: 0x6b4408 },
  { jp: "若竹", en: "young bamboo", hex: 0x2f9e6b, deep: 0x15492f },
  { jp: "菫", en: "violet", hex: 0x8a4bb0, deep: 0x3f2254 },
  { jp: "桃", en: "peach", hex: 0xe0679a, deep: 0x6e2947 },
  { jp: "朱", en: "vermilion", hex: 0xd8341c, deep: 0x7a1a10 },
];

export const SUMI = 0x17130f;
export const VERMILION = 0xc8301c;
export const PAPER_COLOR = 0xf0e6d2;

export const SEALS: readonly { k: string; en: string }[] = [
  { k: "龍", en: "dragon" },
  { k: "虎", en: "tiger" },
  { k: "狐", en: "fox" },
  { k: "鬼", en: "demon" },
  { k: "猫", en: "cat" },
  { k: "鶴", en: "crane" },
  { k: "狼", en: "wolf" },
  { k: "蛸", en: "octopus" },
  { k: "鴉", en: "crow" },
  { k: "熊", en: "bear" },
  { k: "桜", en: "cherry" },
  { k: "月", en: "moon" },
  { k: "嵐", en: "storm" },
  { k: "夢", en: "dream" },
  { k: "骨", en: "bone" },
  { k: "酒", en: "sake" },
];
