/**
 * THE PLAYERS, off the page's own thread. The whole piece is known before it
 * starts, so they play it ten or twenty times faster than anybody could, and
 * hand it over a second at a time.
 */
import { Master } from "./master";
import { Orchestra } from "./players";
import { unpack } from "./recording";
import type { Gesture, Pack } from "./types";

export type Ask =
  | { tape: Float32Array; rate: number }
  | { gestures: Gesture[]; rate: number; seconds: number; job: number }
  | { stop: true };
export interface Part {
  job: number;
  /** Which sample of the piece this starts on. */
  from: number;
  left: Float32Array;
  right: Float32Array;
}

const here = self as unknown as {
  onmessage: (e: MessageEvent<Ask>) => void;
  postMessage(part: Part, give: Transferable[]): void;
};

const BLOCK = 256;
let pack: Pack | undefined;
let now = 0;

async function play(
  gestures: Gesture[],
  rate: number,
  seconds: number,
  job: number,
): Promise<void> {
  const band = new Orchestra(rate, pack!);
  const master = new Master(rate);
  master.jump(1);
  const n = Math.ceil(rate / BLOCK) * BLOCK;
  let next = 0;
  for (let from = 0; from < seconds * rate && job === now; from += n) {
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0; i < n; i += BLOCK) {
      /* A note is given out when it's due: the players change their minds
         about the last one when they get it. */
      const by = (from + i + BLOCK) / rate;
      while (next < gestures.length && gestures[next]!.at < by)
        band.play(gestures[next++]!);
      const l = left.subarray(i, i + BLOCK);
      const r = right.subarray(i, i + BLOCK);
      band.render(l, r, BLOCK);
      master.render(l, r, BLOCK);
    }
    here.postMessage({ job, from, left, right }, [left.buffer, right.buffer]);
    /* Look up, in case they've been told to stop. */
    await new Promise((done) => setTimeout(done));
  }
}

here.onmessage = ({ data }) => {
  if ("tape" in data) pack = unpack(data.tape, data.rate);
  else if ("stop" in data) now = 0;
  else if (pack)
    void play(data.gestures, data.rate, data.seconds, (now = data.job));
};
