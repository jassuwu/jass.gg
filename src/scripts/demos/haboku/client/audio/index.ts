/** haboku's own sound, all of it synthesised, playing into somebody else's mouth. */
import { createAnnouncer } from "./announcer.ts";
import type { Audio } from "./api.ts";
import { createBank, type Bank } from "./bank.ts";
import { createMixer } from "./mixer.ts";
import { createSequencer } from "./music/sequencer.ts";
import { createSfx } from "./sfx.ts";

export type { Audio } from "./api.ts";
export type { Bank } from "./bank.ts";
export { createBank };

const PUMP_MS = 25;

export interface Playing extends Audio {
  stop(): void;
}

export function startAudio(
  ctx: AudioContext,
  out: AudioNode,
  bank: Bank,
): Playing {
  const mix = createMixer(ctx, out);
  const sfx = createSfx(ctx, mix, bank);
  const clock = () => performance.now() / 1000;
  const announcer = createAnnouncer(ctx, mix, bank, clock);
  const score = createSequencer({
    ctx,
    instruments: bank.instruments,
    out: mix.music,
    hall: mix.hall,
  });
  const timer = setInterval(() => {
    if (ctx.state !== "running") return;
    score.pump();
    announcer.pump();
    sfx.sweep();
  }, PUMP_MS);
  return {
    play: sfx.play,
    loop: sfx.loop,
    voice: announcer.say,
    music: score.set,
    slowmo(a) {
      sfx.slowmo(a);
      mix.slowmo(a);
    },
    /* A loop or a drone plays until it's told not to, heard or not. */
    stop() {
      clearInterval(timer);
      sfx.stop();
      score.stop();
    },
  };
}
