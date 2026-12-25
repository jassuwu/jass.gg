/**
 * misclick's own sound: synthesised, no samples. A chunk of its own, because a
 * reader who is muted never needs it. The raw material is half a second of
 * arithmetic, so it's drawn once a visit and kept.
 */
import type { Ev, State } from "./sim/types";
import { createEngine } from "./audio/engine";
import { record, type Tape } from "./audio/tape";
import { dice } from "./audio/theory";

/** How often the band writes the next stretch of music. */
const PUMP_MS = 40;

let tape: Promise<Tape> | undefined;

/** Draw the raw material. A buffer belongs to no context, so this needs none. */
export const prepare = (): Promise<Tape> =>
  (tape ??= record(new OfflineAudioContext(1, 1, 48000), dice(1984)));

export interface Heard {
  event(e: Ev, me: number): void;
  frame(s: State, me: number, dt: number): void;
  stop(): void;
}

export function start(c: AudioContext, out: AudioNode, from: Tape): Heard {
  const engine = createEngine(c, from, out, Math.floor(Math.random() * 1e9));
  const pump = setInterval(() => engine.pump(), PUMP_MS);
  return {
    event: (e, me) => engine.event(e, me),
    frame: (s, me, dt) => engine.frame(s, me, dt),
    stop() {
      clearInterval(pump);
      engine.stop();
    },
  };
}
