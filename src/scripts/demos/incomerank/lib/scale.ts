/**
 * scale.ts: where things go on the line at the side. It is always to scale: a pixel is so many metres, the same all the way
 * up, and there are only ever as many metres on it as you are high. The richest person is off the end of it until you get to
 * them. No DOM in here.
 */

/** A finger can't cover four metres and a million kilometres the same way, so what it covers goes by powers. What it moves is real. */
const FIRST = 0.4;
export const railAt = (h: number, top: number) =>
  Math.log(1 + Math.max(0, h) / FIRST) / Math.log(1 + top / FIRST);
export const railTo = (u: number, top: number) =>
  FIRST * (Math.exp(u * Math.log(1 + top / FIRST)) - 1);

/** Up from the bottom of the line, in pixels. Null is not there */
export interface Marks {
  /** how much of it is to scale; the rest is a gap with the richest over it, and when it's `whole` there is no gap */
  bar: number;
  whole: boolean;
  rich: number;
  you: number;
  /** where you've pulled yourself to, when that isn't where you are */
  now: number | null;
  /** you and the poorest are the same place at this scale */
  both: boolean;
  /** how many are over and under where you are now */
  over: number | null;
  under: number | null;
}
/** a label is two lines, and needs this much to itself */
const ROOM = 40,
  GAP = 84;

export function layout(h: number, mine: number, top: number, H: number): Marks {
  // as many metres as you are high, and a bit; and never less than what is yours
  const span = Math.max(mine * 1.3, h * 1.3),
    most = Math.max(top, mine),
    k = Math.min(1, Math.max(0, (span / most - 0.7) / 0.6)),
    bar = H - GAP * (1 - k),
    metres = Math.min(Math.max(span, 1e-6), most * 1.0);
  const y = (m: number) => Math.min(1, m / metres) * bar,
    you = y(mine),
    away = Math.abs(h - mine) > mine * 0.02 + 0.02,
    now = away ? y(h) : null,
    at = now ?? you,
    rich = k >= 1 ? y(top) : H;
  const both = you < ROOM + 6,
    low = both ? 0 : you,
    first = Math.min(low || at, at);
  return {
    bar,
    whole: k >= 1,
    rich,
    you,
    both,
    now:
      now !== null &&
      Math.abs(now - rich) > 30 &&
      (both || (Math.abs(now - you) > ROOM && now > ROOM))
        ? now
        : null,
    over:
      rich - at > 2.2 * ROOM && Math.abs((at + rich) / 2 - you) > ROOM
        ? (at + rich) / 2
        : null,
    under:
      first > 2 * ROOM
        ? first / 2 + 6
        : at - low > 2.4 * ROOM
          ? (at + low) / 2 + 8
          : null,
  };
}
