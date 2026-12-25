/** When, inside an act, the blow lands. Ticks from the start of the act, taken from the sim's own numbers. */
import { KICK, PUNCH, SLASH, THRUST } from "../../shared/sim/tuning.ts";
import { Act, type PlayerState } from "../../shared/types.ts";

export const window = { from: 0, to: 0 };

/** Fractions of actDur for the acts whose blow is not a melee window. Shots leave on the first tick. */
const SHARE: Record<number, readonly [number, number]> = {
  [Act.Shoot]: [0, 0.3],
  [Act.Charge]: [2, 3],
  [Act.Throw]: [0, 0.4],
  [Act.Gust]: [0.08, 0.42],
  [Act.Flame]: [0, 1],
  [Act.Paint]: [0, 1],
  [Act.Hook]: [0, 0.3],
  [Act.Summon]: [0.2, 0.5],
};

export function strike(p: PlayerState): typeof window {
  const m =
    p.act === Act.Punch
      ? PUNCH[Math.min(p.actN, PUNCH.length - 1)]
      : p.act === Act.Kick
        ? KICK
        : p.act === Act.Slash
          ? SLASH[Math.min(p.actN, SLASH.length - 1)]
          : p.act === Act.Thrust
            ? THRUST
            : undefined;
  if (m) {
    // The first active tick can already connect, so the drawing has to be on its way by then:
    // wind up in half the time the sim allows and arrive with the first hit.
    window.from = m.from * 0.5;
    window.to = Math.min(m.to, m.from + 3.5);
  } else {
    const d = SHARE[p.act] ?? SHARE[Act.Shoot]!;
    window.from = d[0] * p.actDur;
    window.to = d[1] * p.actDur;
  }
  return window;
}
