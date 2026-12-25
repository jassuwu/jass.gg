/**
 * Everything that has to be there before the first picture and takes a while: seating 814,181 people
 * and fetching what they look like. They are two errands, for a worker each, or right here if there
 * can't be one, and each tells what it has as it gets it. What they look like comes in files, and only
 * the first has to be there to begin; the ones after it are the same people more finely.
 */
import { seated } from "./seated";
import type { Facts, Seats } from "./seating";
import { unpack, type Unpacked } from "./unpack";

export type Errand = { facts: Facts; seats: string } | { people: string[] };
export type News =
  | { kind: "along"; what: "seats" | "people"; done: number }
  | { kind: "seats"; seats: Seats }
  | { kind: "people"; people: Unpacked; last: boolean }
  | { kind: "enough" }
  | { kind: "failed"; why: string };
export type Tell = (news: News, give?: Transferable[]) => void;

/** the file, saying how much of it has come */
async function fetched(
  url: string,
  onDone: (done: number) => void,
): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`the people didn't come: ${r.status}`);
  const all = Number(r.headers.get("content-length")) || 0;
  if (!r.body || !all) return r.arrayBuffer();
  const got: Uint8Array[] = [];
  let n = 0;
  const from = r.body.getReader();
  for (;;) {
    const { done, value } = await from.read();
    if (done) break;
    got.push(value);
    n += value.length;
    onDone(Math.min(1, n / all));
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const g of got) {
    out.set(g, o);
    o += g.length;
  }
  return out.buffer;
}

/** where everybody sits, out of seats.bin and the dice */
async function sat(
  { facts, seats: url }: { facts: Facts; seats: string },
  tell: Tell,
): Promise<void> {
  const along = (done: number) => tell({ kind: "along", what: "seats", done }),
    file = await fetched(url, (x) => along(x * 0.1)),
    seats = seated(facts, file, (x) => along(0.1 + x * 0.9));
  along(1);
  tell(
    { kind: "seats", seats },
    [
      seats.a,
      seats.b,
      seats.pos,
      seats.ch,
      seats.rank,
      seats.income,
      seats.theta,
    ].map((v) => v.buffer as ArrayBuffer),
  );
}
/** what they look like. They look fine without the finer ones, so if one of those doesn't come, nobody hears about it */
async function looked(files: string[], tell: Tell): Promise<void> {
  const coming = files.map((url, i) =>
    fetched(url, (done) => {
      if (!i) tell({ kind: "along", what: "people", done });
    }),
  );
  for (const f of coming) f.catch(() => {});
  for (const [i, file] of coming.entries())
    try {
      const p = unpack(await file);
      tell({ kind: "people", people: p, last: i === files.length - 1 }, [
        p.corners.buffer as ArrayBuffer,
        p.index.buffer as ArrayBuffer,
      ]);
    } catch (e) {
      if (!i) throw e;
      tell({ kind: "enough" });
      return;
    }
}
export async function gather(errand: Errand, tell: Tell): Promise<void> {
  try {
    await ("facts" in errand ? sat(errand, tell) : looked(errand.people, tell));
  } catch (e) {
    tell({ kind: "failed", why: e instanceof Error ? e.message : String(e) });
  }
}
