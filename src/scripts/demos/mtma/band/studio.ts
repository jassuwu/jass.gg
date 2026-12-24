/**
 * Where the players are booked. `open()` sends for the recordings, 1.4 MB in one
 * file, and `close()` gives back the thirty or so they take up in memory. The
 * piece comes back a second at a time, each with the sample it starts on, so
 * sound that arrives late still comes in at the right place.
 */
import type { Gesture } from "./types";
import type { Ask, Part } from "./worker";

const TAPE = "/sounds/mtma/orchestra.mp3";
const RATE = 48000;
/** Seconds of hall left ringing after the last note is let go of. */
const TAIL = 2;

interface Studio {
  worker: Worker;
  ready: Promise<void>;
}
let studio: Studio | undefined;
let jobs = 0;

const ask = (worker: Worker, what: Ask, give: Transferable[] = []): void =>
  worker.postMessage(what, give);

export function open(): Studio {
  if (studio) return studio;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  const ready = (async () => {
    const res = await fetch(TAPE);
    if (!res.ok) throw new Error(`${res.status}`);
    /* An offline context may decode before the reader has touched anything. */
    const ctx = new OfflineAudioContext(1, 1, RATE);
    const heard = await ctx.decodeAudioData(await res.arrayBuffer());
    const tape = heard.getChannelData(0).slice();
    ask(worker, { tape, rate: RATE }, [tape.buffer]);
  })();
  const mine = (studio = { worker, ready });
  /* Offline, or a browser that can't read it. The next ask tries again. */
  ready.catch(() => studio === mine && close());
  return mine;
}

export function close(): void {
  studio?.worker.terminate();
  studio = undefined;
}

/** Have the piece played. Returns the way to call it off. */
export function record(
  rate: number,
  gestures: Gesture[],
  over: number,
  hear: (part: Part) => void,
): () => void {
  const { worker, ready } = open();
  const job = ++jobs;
  worker.onmessage = ({ data }: MessageEvent<Part>) => {
    if (data.job === jobs) hear(data);
  };
  const go = (): void => {
    if (job === jobs)
      ask(worker, { gestures, rate, seconds: over + TAIL, job });
  };
  ready.then(go, () => {});
  return () => {
    if (job !== jobs) return;
    jobs++;
    ask(worker, { stop: true });
  };
}
