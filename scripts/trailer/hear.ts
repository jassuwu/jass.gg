/**
 * NOBODY HEARD THIS: it was made by something without ears, so it is measured.
 * Loudness and level beat by beat, how the weight is spread from the floor to
 * the air, and whether there is something to hear on every cut.
 *
 *   bun scripts/trailer/hear.ts [file.wav or film.mp4]
 */
import { spawnSync } from "node:child_process";
import { at as sec, CUTS, END, START } from "./cuts";

const file = process.argv[2] ?? "/tmp/jass-trailer/music.wav";
const SR = 48000;
const run = (af: string, to: string[] = ["-f", "f32le", "-"]): Buffer =>
  spawnSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-ac",
      "1",
      "-ar",
      String(SR),
      "-af",
      af,
      ...to,
    ],
    { maxBuffer: 1 << 29 },
  ).stdout;
const wave = (af = "anull"): Float32Array => {
  const b = run(af);
  return new Float32Array(
    b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)),
  );
};
const all = wave();
const bands = {
  floor: wave("lowpass=f=120:p=2,lowpass=f=120:p=2"),
  low: wave("highpass=f=120:p=2,lowpass=f=500:p=2"),
  mid: wave("highpass=f=500:p=2,lowpass=f=4000:p=2"),
  air: wave("highpass=f=4000:p=2,highpass=f=4000:p=2"),
};
const rms = (d: Float32Array, a: number, b: number): number => {
  let s = 0;
  const [i0, i1] = [
    Math.max(0, Math.round(a * SR)),
    Math.min(d.length, Math.round(b * SR)),
  ];
  for (let i = i0; i < i1; i++) s += d[i] * d[i];
  return 10 * Math.log10(s / Math.max(1, i1 - i0) + 1e-12);
};
console.log("beat   all | floor low  mid  air");
for (let b = START; b < END; b += 2) {
  const row = [all, ...Object.values(bands)].map((d) =>
    rms(d, sec(b), sec(b + 2))
      .toFixed(0)
      .padStart(4),
  );
  const cut = CUTS.filter((c) => c.beats[0] >= b && c.beats[0] < b + 2).map(
    (c) => c.id,
  );
  const bar = "#".repeat(Math.max(0, Math.round(Number(row[0]) + 50) / 1.5));
  console.log(
    `${String(b).padStart(4)} ${row[0]} |${row.slice(1).join(" ")}  ${bar} ${cut}`,
  );
}

/* How sharply it gets louder: 5 ms steps, all four bands. */
const HOP = SR / 200;
const steps = Math.floor(all.length / HOP);
const flux = new Float32Array(steps);
for (const d of Object.values(bands)) {
  let was = 0;
  for (let i = 0; i < steps; i++) {
    let s = 0;
    for (let k = 0; k < HOP; k++) s += d[i * HOP + k] ** 2;
    const e = Math.log10(1 + (s / HOP) * 1e4);
    flux[i] += Math.max(0, e - was);
    was = was * 0.6 + e * 0.4;
  }
}
const sorted = [...flux].sort((a, b) => a - b);
const line = sorted[Math.floor(steps * 0.9)];
console.log(`\nonsets on the cuts (an onset is over ${line.toFixed(2)}):`);
const marks: [string, number][] = [
  ["the slap", 8],
  ["lights", 12],
  ["quilt lands", 40],
  ["the lamp", 43.7],
  ["a word", 48],
  ["the knock", 56],
  ["stroke 1", 65],
  ["stroke 2", 66],
  ["stroke 3", 67],
  ["the sheath", 72],
  ["the barrier", 81],
  ["the words", 84],
  ["everybody", 96],
  ["money", 100],
  ...CUTS.slice(1, -1)
    .filter((c) => c.id !== "collapse")
    .map((c) => [`-> ${c.id}`, c.beats[0]] as [string, number]),
];
for (const [name, b] of marks.sort((p, q) => p[1] - q[1])) {
  const mid = Math.round(sec(b) * 200);
  let best = mid;
  for (let i = mid - 12; i <= mid + 12; i++) if (flux[i] > flux[best]) best = i;
  const off = (best - mid) * 5;
  const ok = flux[best] > line && Math.abs(off) <= 50;
  console.log(
    `${ok ? "ok  " : "SOFT"} ${b.toString().padStart(5)} ${name.padEnd(14)} ${off} ms, ${flux[best].toFixed(2)}`,
  );
}
const { stderr } = spawnSync("ffmpeg", [
  ...["-hide_banner", "-nostats", "-i", file, "-af"],
  ...["ebur128=peak=true:framelog=quiet", "-f", "null", "-"],
]);
console.log(String(stderr).slice(String(stderr).lastIndexOf("Summary")));
