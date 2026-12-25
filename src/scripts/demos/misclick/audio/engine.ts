// The whole sound of the game, into whichever node it is given (the page has one mouth, and lends it: see sound.ts).

import { CONFIG, INTRO } from "../sim/config";
import type { Ev, State } from "../sim/types";
import { createDesk, type Desk } from "./desk";
import { createEvents, createStatements } from "./events";
import { createHeld } from "./held";
import { createKit, type Kit } from "./kit";
import { createMusic, type Music } from "./music";
import type { Tape } from "./tape";
import { clamp01, dice } from "./theory";

export interface Engine {
  event(e: Ev, me: number): void;
  frame(s: State, me: number, dt: number): void;
  /** Write the next stretch of music. Call it more often than every 150 ms. */
  pump(): void;
  desk: Desk;
  kit: Kit;
  music: Music;
  /** For good. Nothing it made is still running afterwards. */
  stop(): void;
}

/** How long the winner's phrase waits for the wreckage to settle. */
const BREATH = 0.95;

export function createEngine(
  ctx: BaseAudioContext,
  tape: Tape,
  out: AudioNode,
  seed = 1984,
): Engine {
  const d = dice(seed),
    desk = createDesk(ctx, tape, out),
    kit = createKit(desk, tape, d);
  const music = createMusic(desk, kit, d),
    held = createHeld(desk, tape, d);
  let state: State | null = null,
    heat = 0.3,
    storm = false;
  // These need the state that goes with them, which arrives with the next frame.
  let introDue = false,
    roundDue: Ev | null = null;
  const hand = { kit, desk, music, d, state: () => state };
  const events = createEvents(hand),
    say = createStatements(hand);

  function settle(s: State, me: number) {
    const now = ctx.currentTime;
    if (introDue && s.phase === "intro") {
      introDue = false;
      music.stop(now, 0.05);
      music.tune(s.mode);
      kit.cut("round");
      say.intro(INTRO - s.time);
    }
    if (roundDue) {
      const e = roundDue;
      roundDue = null;
      if (s.phase === "outro")
        say.round(
          e.a < 0 || e.v < 1 ? "drawn" : me < 0 || e.a === me ? "won" : "lost",
          now + BREATH,
        );
    }
  }

  /** How hot the round is running, 0..1. */
  function warmth(s: State, me: number): number {
    if (s.phase !== "fight") return 0.2;
    const c = CONFIG[s.mode],
      long = c.storm || c.limit * 0.42;
    let h = 0.32 + 0.38 * clamp01(s.time / long),
      low = 100;
    for (let i = 0; i < s.players.length; i++) {
      const p = s.players[i];
      if (!p.on) continue;
      if (p.alive && p.hp < low) low = p.hp;
    }
    h += 0.2 * clamp01((60 - low) / 45);
    if (me >= 0 && s.players[me]?.alive && s.players[me].hp < 36) h += 0.08;
    if (storm) h += 0.18;
    return clamp01(h);
  }

  return {
    desk,
    kit,
    music,
    event(e, me) {
      if (e.type === "intro") {
        introDue = true;
        roundDue = null;
        return;
      }
      if (e.type === "round") {
        roundDue = e;
        music.stop(ctx.currentTime, 0.03);
        return;
      }
      if (e.type === "go" && state) {
        music.start(state.mode, ctx.currentTime);
        heat = 0.32;
      }
      events(e, me);
    },
    frame(s, me, dt) {
      state = s;
      const now = ctx.currentTime,
        was = music.playing;
      if (introDue || roundDue) settle(s, me);
      if (s.phase === "fight" && was !== s.mode)
        music.start(s.mode, now + 0.02);
      else if ((s.phase === "intro" || s.phase === "outro") && was)
        music.stop(now, 0.05);

      desk.slow(now, s.slow > 0);
      storm =
        s.phase === "fight" &&
        CONFIG[s.mode].storm > 0 &&
        s.time > CONFIG[s.mode].storm;
      // Rises faster than it cools.
      const to = warmth(s, me);
      heat += (to - heat) * Math.min(1, dt * (to > heat ? 1.1 : 0.35));
      held.frame(s, me, dt, music.key.root);
    },
    stop() {
      music.stop(ctx.currentTime, 0.02);
      held.stop();
      desk.bend.stop();
      desk.mute.disconnect();
    },
    pump() {
      music.pump(Math.round(heat * 50) / 50, storm);
    },
  };
}
