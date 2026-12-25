/** What just happened to you, and to the round, in one plain sentence. */
import {
  HitKind,
  type RoomInfo,
  type SimEvent,
  type World,
} from "../../shared/types.ts";

const BY: Record<number, (n: string) => string> = {
  [HitKind.Punch]: (n) => `Beaten down by ${n}`,
  [HitKind.Kick]: (n) => `Kicked out by ${n}`,
  [HitKind.Slash]: (n) => `Cut down by ${n}`,
  [HitKind.Pierce]: (n) => `Run through by ${n}`,
  [HitKind.Shot]: (n) => `Shot by ${n}`,
  [HitKind.Blast]: (n) => `Blown up by ${n}`,
  [HitKind.Burn]: (n) => `Burned up by ${n}`,
  [HitKind.Shock]: (n) => `Struck down by ${n}`,
  [HitKind.Fall]: (n) => `Knocked off the page by ${n}`,
  [HitKind.Thrown]: (n) => `Hit by what ${n} threw`,
  [HitKind.Dragon]: (n) => `Eaten by the dragon ${n} let out`,
  [HitKind.Deadly]: (n) => `Thrown onto red ink by ${n}`,
  [HitKind.Drown]: (n) => `Sent into the water by ${n}`,
  [HitKind.Crush]: (n) => `Crushed, thanks to ${n}`,
  [HitKind.Hook]: (n) => `Hooked by ${n}`,
};

const ALONE: Record<number, string> = {
  [HitKind.Fall]: "You fell off the page",
  [HitKind.Drown]: "You fell in the water",
  [HitKind.Deadly]: "Red ink burns. Twice is too many",
  [HitKind.Crush]: "Crushed by the ink",
  [HitKind.Blast]: "Your own bomb",
  [HitKind.Burn]: "Burned up",
  [HitKind.Shock]: "Struck by lightning",
  [HitKind.Pierce]: "Caught in the rain",
};

const WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];
/** Round numbers read better written out. */
export const inWords = (n: number): string => WORDS[n] || String(n);

const nameOf = (room: RoomInfo | null, slot: number) =>
  room?.members.find((m) => m.slot === slot)?.name;

export function deathLine(
  e: SimEvent,
  room: RoomInfo | null,
  me: number,
): string {
  const by = e.a >= 0 && e.a !== me ? nameOf(room, e.a) : undefined;
  return (by && BY[e.k]?.(by)) || ALONE[e.k] || "Out";
}

export function roundLine(w: World, room: RoomInfo | null, me: number): string {
  if (w.winner < 0) return "Nobody takes this one";
  if (w.winner === me) return `You take round ${inWords(w.round)}`;
  return `${nameOf(room, w.winner) ?? "Somebody"} takes round ${inWords(w.round)}`;
}
