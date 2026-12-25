/**
 * Weapon metadata that more than one module needs (names, ammo, rarity).
 * Combat numbers (damage, timing, knockback) belong to the sim: shared/sim/tuning.ts.
 */
import { W } from "./types.ts";

export interface WeaponInfo {
  id: number;
  kanji: string;
  romaji: string;
  name: string;
  /** Uses before it runs dry. Continuous weapons (火, 筆) count ticks. */
  ammo: number;
  /** Relative drop weight. */
  weight: number;
  melee: boolean;
}

export const WEAPONS: readonly WeaponInfo[] = [
  {
    id: W.None,
    kanji: "拳",
    romaji: "kobushi",
    name: "Fists",
    ammo: 0,
    weight: 0,
    melee: true,
  },
  {
    id: W.Katana,
    kanji: "刀",
    romaji: "katana",
    name: "Katana",
    ammo: 10,
    weight: 10,
    melee: true,
  },
  {
    id: W.Yari,
    kanji: "槍",
    romaji: "yari",
    name: "Spear",
    ammo: 9,
    weight: 9,
    melee: true,
  },
  {
    id: W.Yumi,
    kanji: "弓",
    romaji: "yumi",
    name: "Longbow",
    ammo: 7,
    weight: 9,
    melee: false,
  },
  {
    id: W.Teppo,
    kanji: "銃",
    romaji: "teppō",
    name: "Matchlock",
    ammo: 3,
    weight: 7,
    melee: false,
  },
  {
    id: W.Dokyu,
    kanji: "弩",
    romaji: "dokyū",
    name: "Repeater",
    ammo: 30,
    weight: 8,
    melee: false,
  },
  {
    id: W.Shuriken,
    kanji: "星",
    romaji: "hoshi",
    name: "Shuriken",
    ammo: 8,
    weight: 9,
    melee: false,
  },
  {
    id: W.Bakudan,
    kanji: "爆",
    romaji: "baku",
    name: "Bombs",
    ammo: 3,
    weight: 8,
    melee: false,
  },
  {
    id: W.Kaze,
    kanji: "風",
    romaji: "kaze",
    name: "War fan",
    ammo: 9,
    weight: 6,
    melee: false,
  },
  {
    id: W.Hi,
    kanji: "火",
    romaji: "hi",
    name: "Flame",
    ammo: 150,
    weight: 6,
    melee: false,
  },
  {
    id: W.Kaminari,
    kanji: "雷",
    romaji: "kaminari",
    name: "Thunder",
    ammo: 4,
    weight: 5,
    melee: false,
  },
  {
    id: W.Kusari,
    kanji: "鎖",
    romaji: "kusari",
    name: "Chain hook",
    ammo: 10,
    weight: 6,
    melee: false,
  },
  {
    id: W.Fude,
    kanji: "筆",
    romaji: "fude",
    name: "The brush",
    ammo: 180,
    weight: 5,
    melee: false,
  },
  {
    id: W.Ryu,
    kanji: "龍",
    romaji: "ryū",
    name: "Dragon",
    ammo: 1,
    weight: 1.5,
    melee: false,
  },
];
