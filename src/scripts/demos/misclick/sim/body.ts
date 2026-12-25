// Puts a character, its memory and the brain for the mode in play behind one think().

import type { Input, State } from "./types";
import { CHARACTERS, Hand, type Character } from "./hand";
import { Melee } from "./melee";
import { outOfPops, type Brain, type Mind } from "./mind";
import { Memory } from "./sense";
import { Dice } from "./util";

/** The computer's hands. A bot sees the same state a player does, a moment late, and can only point somewhere and press. */
export interface Bot {
  name: string;
  think(s: State, slot: number): Input;
}

export function createHand(
  kind: number,
  seed: number,
  character?: Character,
): Bot {
  const c =
    character ??
    CHARACTERS[
      ((kind % CHARACTERS.length) + CHARACTERS.length) % CHARACTERS.length
    ];
  const d = new Dice(seed + kind * 7919);
  const hand = new Hand(c, d),
    mem = new Memory();
  let brain: Brain | null = null,
    key = "";
  const way = { x: 0, y: 0 };
  const m = {
    c,
    d,
    mem,
    hand,
    t: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    b: 0,
    fine: false,
  } as Mind;

  return {
    name: c.name,
    think(s: State, slot: number): Input {
      const me = s.players[slot];
      const now = `${s.round}:${s.mode}`;
      m.s = s;
      m.slot = slot;
      m.me = me;
      if (now !== key || !brain) {
        key = now;
        m.t = 0;
        mem.forget();
        // Some devices need a hand up, or holding back, at some games.
        m.c = hand.c = { ...c };
        hand.place(me.x, me.y);
        brain = new Melee(m);
      }
      mem.look(s);
      m.t++;
      // Out of the round: the hand idles about.
      if (!me.alive) return { x: hand.x, y: hand.y, b: 0 };
      m.x = hand.x;
      m.y = hand.y;
      m.vx = m.vy = 0;
      m.b = 0;
      m.fine = false;
      if (s.phase === "outro") {
        m.x = me.x + Math.cos(m.t * 0.11) * 30;
        m.y = me.y + Math.sin(m.t * 0.11) * 30;
      } else brain.think(m);
      // Nobody stands where a window is about to land.
      if (s.pops.length && outOfPops(m, m.x, m.y, way)) {
        m.x = way.x;
        m.y = way.y;
        m.vx = m.vy = 0;
        m.fine = true;
      }
      hand.move(m.x, m.y, m.vx, m.vy, m.fine);
      return { x: hand.x, y: hand.y, b: m.b };
    },
  };
}
