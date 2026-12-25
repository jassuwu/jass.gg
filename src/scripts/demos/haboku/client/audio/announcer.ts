/** In haboku this is one old man at one microphone. Those are recordings, so here the band plays what it plays
 *  while he's still loading: one short figure for each line. They queue, go stale, and only the important ones
 *  interrupt. */
import type { Voice } from "./api.ts";
import type { Bank } from "./bank.ts";
import { VOICES } from "./manifest.ts";
import type { Mixer } from "./mixer.ts";

const BREATH = 0.09;

export interface Announcer {
  say(name: Voice): void;
  /** Call often: starts the next line when the last one is done. */
  pump(): void;
  readonly speaking: Voice | null;
}

export function createAnnouncer(
  ctx: BaseAudioContext,
  mix: Mixer,
  bank: Bank,
  clock: () => number,
  random = Math.random,
): Announcer {
  const queue: { name: Voice; asked: number }[] = [];
  let now: { name: Voice; end: number; stop(): void } | null = null;
  const last = new Map<Voice, number>();
  const out = ctx.createGain();
  out.connect(mix.voice);
  const send = ctx.createGain();
  send.gain.value = 0.22;
  out.connect(send).connect(mix.room);

  const speak = (name: Voice): boolean => {
    const set = bank.voice(name);
    if (!set?.length) return false;
    let i = Math.floor(random() * set.length);
    if (set.length > 1 && i === last.get(name)) i = (i + 1) % set.length;
    last.set(name, i);
    const s = set[i];
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    const g = ctx.createGain();
    g.gain.value = s.gain * VOICES[name].gain;
    src.connect(g).connect(out);
    src.start(t, s.at);
    // A gong may ring on under the next line. Speech ends when it ends.
    const spoken = Math.min(s.end - s.at, 1.5);
    mix.duckForVoice(spoken);
    now = {
      name,
      end: t + spoken,
      stop() {
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        src.stop(ctx.currentTime + 0.15);
      },
    };
    return true;
  };

  const pump = () => {
    if (now && ctx.currentTime < now.end + BREATH) return;
    now = null;
    const t = clock();
    for (let i = queue.length - 1; i >= 0; i--)
      if (t - queue[i].asked > VOICES[queue[i].name].stale) queue.splice(i, 1);
    while (queue.length && !now) {
      let best = 0;
      for (let i = 1; i < queue.length; i++)
        if (VOICES[queue[i].name].priority > VOICES[queue[best].name].priority)
          best = i;
      const [line] = queue.splice(best, 1);
      if (!speak(line.name)) {
        // Still rendering: keep it only as long as it stays relevant.
        if (bank.source(line.name) === "loading") queue.push(line);
        return;
      }
    }
  };

  return {
    say(name) {
      if (now?.name === name || queue.some((q) => q.name === name)) return;
      const e = VOICES[name];
      if (
        now &&
        e.cuts &&
        VOICES[now.name].priority < e.priority &&
        ctx.currentTime < now.end
      ) {
        now.stop();
        now = null;
      }
      queue.push({ name, asked: clock() });
      pump();
    },
    pump,
    get speaking() {
      return now && ctx.currentTime < now.end ? now.name : null;
    },
  };
}
