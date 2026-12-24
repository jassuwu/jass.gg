/**
 * THE FILM, FROM THE PAGE'S SIDE. The bytes are fetched here, on the first
 * sign of intent, and kept: they are small, and a replay should not need the
 * network. Decoding happens in a worker that lives exactly as long as one
 * showing (film-codec.ts has the format and the rules). The page holds a
 * dozen frames around the playhead and hands each buffer back when the
 * playhead has passed it, so a showing allocates once and then stops.
 *
 * A FRAME IS ON LOAN. What `frame(i)` returns is good until you ask for
 * frame i + 3; after that its buffer is being written for a later frame.
 *
 * WHEN IT GOES WRONG: a fetch that fails, or a file that is not a film,
 * rejects `head` and is forgotten, so the next showing tries again. A film
 * that breaks off half way holds the last picture it had, for every frame
 * after it, so the player's clock runs out normally and nothing waits. No
 * worker (an old browser, a strict policy) means the same decoder runs here,
 * in slices, whenever the page is idle.
 */
import type { Ask, Projector, Say } from "./film-codec";
import type { Film, FilmHead } from "./recipe";

/* The address carries the film's own hash (astro.config.mjs). */
const SRC = String(import.meta.env.MOJIFY_FILM);
/* Frames kept behind the playhead, for a player that blends two. */
const BEHIND = 2;

/* The compressed film as it arrives: what is here so far, whether that is
   all of it, and who is listening for the rest. */
interface Reel {
  bytes: Uint8Array[];
  whole: boolean | undefined;
  ears: Set<(m: Ask) => void>;
}

let reel: Reel | undefined;

function thread(): Reel {
  if (reel) return reel;
  const r: Reel = { bytes: [], whole: undefined, ears: new Set() };
  reel = r;
  const tell = (m: Ask): void => r.ears.forEach((ear) => ear(m));
  const pull = async (): Promise<void> => {
    const res = await fetch(SRC);
    if (!res.ok || !res.body) throw new Error(`no film (${res.status})`);
    const from = res.body.getReader();
    for (;;) {
      const { done, value } = await from.read();
      if (done) break;
      r.bytes.push(value);
      tell({ bytes: value });
    }
  };
  pull().then(
    () => tell({ whole: (r.whole = true) }),
    () => {
      drop(r);
      tell({ whole: (r.whole = false) });
    },
  );
  return r;
}

/** Forget a reel that turned out bad, so the next showing fetches afresh. */
function drop(r: Reel): void {
  if (reel === r) reel = undefined;
}

/** Start the download. Call it as often as intent shows; it happens once. */
export function warmFilm(): void {
  thread();
}

export function openFilm(): Film {
  const r = thread();
  const frames = new Map<number, Uint8Array<ArrayBuffer>>();
  let playhead = 0;
  let newest = -1;
  /* It has broken off: the newest frame is the last there will be. */
  let cut = false;
  let shut = false;
  let started = false;

  let begin!: (h: FilmHead) => void;
  let refuse!: (e: Error) => void;
  const head = new Promise<FilmHead>((yes, no) => {
    begin = yes;
    refuse = no;
  });
  /* A refusal nobody is waiting for yet is not an error in the console. */
  head.catch(() => {});

  const hear = (m: Say): void => {
    if (shut) return;
    if ("head" in m) {
      started = true;
      begin(m.head);
    } else if ("bad" in m) {
      drop(r);
      cut = true;
      if (started) stop();
      else close(m.bad);
    } else if (m.i >= playhead - BEHIND) {
      frames.set(m.i, m.cells);
      newest = m.i;
    } else {
      const back = [m.cells.buffer];
      ask({ from: playhead - BEHIND, back }, back);
    }
  };

  let ask: (m: Ask, hand?: ArrayBuffer[]) => void = () => {};
  let stop = (): void => {};

  /* Whichever decoder it is, it starts from the first byte. */
  const listen = (): void => {
    for (const bytes of r.bytes) ask({ bytes });
    if (r.whole !== undefined) ask({ whole: r.whole });
  };
  const onAsk = (m: Ask): void => ask(m);

  /* The page's own thread, a few milliseconds at a time. */
  const alone = async (): Promise<void> => {
    let projector: Projector | undefined;
    let timer: number | undefined;
    stop = () => {
      window.clearTimeout(timer);
      projector = undefined;
    };
    ask = () => {}; /* until it is here; listen() repeats what was missed */
    const { Projector: Hand } = await import("./film-codec");
    if (shut) return;
    projector = new Hand(hear);
    const slice = (): void => {
      timer = undefined;
      const until = performance.now() + 6;
      let more = true;
      while (more && performance.now() < until)
        more = projector?.step() ?? false;
      if (more) timer = window.setTimeout(slice, 0);
    };
    ask = (m) => {
      projector?.hear(m);
      timer ??= window.setTimeout(slice, 0);
    };
    listen();
  };
  const fallBack = (): void => {
    alone().catch(() => close("no decoder"));
  };

  try {
    const worker = new Worker(new URL("./film.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e: MessageEvent<Say>) => hear(e.data);
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      /* It never got going, so nothing has been handed out yet. */
      if (!started) fallBack();
      else hear({ bad: "the decoder stopped" });
    };
    ask = (m, hand = []) => worker.postMessage(m, hand);
    stop = () => worker.terminate();
    listen();
  } catch {
    fallBack();
  }
  r.ears.add(onAsk);

  function close(why = "closed"): void {
    if (shut) return;
    shut = true;
    r.ears.delete(onAsk);
    stop();
    ask = () => {};
    frames.clear();
    refuse(new Error(why));
  }

  return {
    head,
    frame(i) {
      if (cut && i > newest) return frames.get(newest);
      if (i > playhead) {
        playhead = i;
        const back: ArrayBuffer[] = [];
        for (const [k, cells] of frames)
          if (k < i - BEHIND && k !== newest) {
            frames.delete(k);
            back.push(cells.buffer);
          }
        ask({ from: i - BEHIND, back }, back);
      }
      return frames.get(i);
    },
    close: () => close(),
  };
}
