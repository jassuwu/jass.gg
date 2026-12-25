/** Who there is. bake/bake.ts writes down what it found out about each of them, and this is where the rest of the ride asks. */
import list from "./people.json";
import type { Worn } from "./origins";

export interface Figure {
  name: string;
  /** how many of the crowd this is: whoever carries a child is two */
  souls: number;
  posture: "sit" | "stand" | "lie";
  /** how their hair is done (and that of whoever they carry), their beard, and what they have on that people only wear in some places. origins.ts knows who could be them */
  hairdo?: string;
  second?: string;
  beard?: string;
  worn?: Worn[];
  wear: string;
  hair: "dark" | "brown" | "grey" | "white" | "any";
  light: { at: number[]; kind: string };
  /** what moves, round where and how far; `swing` is the head, the right arm, the left arm (radians) and how often (seconds) */
  pivots: {
    head: number[];
    chest: number[];
    armR: number[];
    armL: number[];
    axisR: number[];
    axisL: number[];
    swing: number[];
    sway: number;
  };
  /** the top of their neck, and which way they look */
  face?: { at: number[]; to: number[] };
  /** the last one you meet, and only them: where their lamp is and how low their lids are when they have seen you, when the lamp is half way up, and when it is held up to you; and where your eyes are, from the ground under them */
  later?: { at: number[]; lids: number }[];
  yours?: number[];
  /** things only: the light they throw ahead of them (from where, which way, how wide at first and by how many radians, how many metres of it, how bright); and seconds it takes to turn there and back */
  beams?: {
    at: number[];
    to: number[];
    from: number;
    wide: number;
    long: number;
    power: number;
  }[];
  spins?: number;
  /** how far down their eyelids are, and how high up their clothes go */
  lids: number;
  tops: number[];
  /** a ball round everything they do, `y` metres up; the round piece of ground under them, x z r; and from how high to how high they are */
  round: { y: number; r: number };
  foot: number[];
  tall: number[];
}
export const PEOPLE = list.people as unknown as Figure[];
/** how many levels of detail there are, and how many metres the biggest number in a corner stands for */
export const LEVELS = list.levels,
  SCALE = list.scale;
/** you: two legs. Always the last */
export const ME = PEOPLE.length - 1;
/** the one who looks up when you have come down */
export const HELLO = PEOPLE.findIndex((p) => p.later);
export const named = (name: string) => {
  const i = PEOPLE.findIndex((p) => p.name === name);
  if (i < 0) throw new Error("there is nobody called " + name);
  return i;
};
/** a kind as big as this or bigger is a child in somebody's arms: a light of their own, and no body of their own. Whose arms is in the same order as in `arms` */
export const CHILD = 61;
export const armsOf = (cast: Figure[]) =>
  cast.flatMap((p, i) => (p.souls > 1 ? [i] : []));
export const cold = (kind: string) => kind === "phone" || kind === "tv";
