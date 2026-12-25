/**
 * WHERE THE ONES NEAR YOU SIT, worked out once and kept in ride/seats.bin.
 *
 *   bun build src/scripts/demos/incomerank/ride/bake/seats.ts --target=node --outfile=/tmp/seats.mjs
 *   node /tmp/seats.mjs src/scripts/demos/incomerank/ride/seats.bin
 *
 * (Node and not bun, because its sines are Chrome's, to the last bit.)
 *
 * It seats everybody the long way (seating.ts), writes down what the dice don't
 * say by themselves, seats them the quick way out of that (seated.ts), and then
 * holds the two next to each other: every place, height, light, face, coat and
 * lamp of all 814,181. One bit off and there is no file.
 *
 *   node /tmp/seats.mjs --check <file>   only compares, and says how long both took
 *
 * Run it again when who.json, world.json, people.json, company.ts or the dice
 * change. seated.ts won't sit anybody down out of a file that doesn't fit.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { seated, write, type Change } from "../seated";
import { TALL, seat, type Halfway, type Seats } from "../seating";
import { FACTS } from "../world";

const check = process.argv[2] === "--check",
  path = process.argv[check ? 3 : 2];

let dealt: Halfway | undefined, settled: Halfway | undefined;
const t0 = performance.now(),
  long = seat(FACTS, undefined, undefined, (h) => {
    const mine = {
      ...h,
      ord: h.ord.slice(),
      kind: h.kind.slice(),
      site: h.site.slice(),
    };
    if (h.at === "dealt") dealt = mine;
    else settled = mine;
  }),
  t1 = performance.now();

const changes = (a: Uint32Array | Uint8Array, b: typeof a): Change => {
  const at = [...a.keys()].filter((i) => a[i] !== b[i]);
  return [Uint32Array.from(at), Uint32Array.from(at, (i) => b[i])];
};
const file = check
  ? new Uint8Array(readFileSync(path))
  : write({
      tables: dealt!.G,
      dice: settled!.s,
      site: changes(dealt!.site, settled!.site),
      kind: changes(dealt!.kind, settled!.kind),
      ord: changes(dealt!.ord, settled!.ord),
      x: settled!.JX,
      z: settled!.JZ,
      turn: settled!.TN,
      mirror: settled!.JM,
    });

const buffer = file.buffer.slice(
    file.byteOffset,
    file.byteOffset + file.byteLength,
  ) as ArrayBuffer,
  t2 = performance.now(),
  quick = seated(FACTS, buffer),
  t3 = performance.now();

let bad = 0;
for (const k of Object.keys(long) as (keyof Seats)[]) {
  const [p, q] = [long[k], quick[k]];
  if (typeof p === "number" || typeof q === "number") {
    if (p !== q) bad++;
    console.log(`${k}: ${p} and ${q}`);
    continue;
  }
  const [u, v] = [p, q].map(
    (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
  );
  let off = u.length === v.length ? 0 : Infinity;
  for (let i = 0; i < u.length && off < Infinity; i++) if (u[i] !== v[i]) off++;
  if (off) bad++;
  console.log(`${k}: ${p.length} numbers, ${off} bytes off`);
}
const high = quick.income.reduce((a, h) => a + (h > TALL ? 1 : 0), 0);
console.log(
  `${quick.count} people, ${high} of them over ${TALL} m, the last at ${quick.income[quick.tall - 1]} m`,
);
console.log(
  `the long way ${Math.round(t1 - t0)} ms, the quick way ${Math.round(t3 - t2)} ms, ${file.length} bytes`,
);
if (bad) {
  console.error("not the same evening. Nothing written.");
  process.exit(1);
}
if (!check) writeFileSync(path, file);
