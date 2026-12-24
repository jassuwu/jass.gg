/**
 * The last step: the pieces of the edit in a row, the grade over them, the
 * soundtrack under them, h.264 and aac, a poster and a sheet with one frame of every shot. Then it
 * reads its own work back: size, length, frame rate, loudness, true peak.
 *
 *   bun scripts/trailer/finish.ts <out folder> <name> <piece> [piece ...]
 *
 * Pieces are edits in the takes folder, without `.mkv`. `MB` is how big the
 * file may get, `DRAFT=1` makes a quick one.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import {
  along,
  at as sec,
  BEAT,
  CUTS,
  FPS,
  GRADE,
  LENGTH,
  START,
} from "./cuts";

const [out, name, ...pieces] = process.argv.slice(2);
const takes = "/tmp/jass-trailer";
const draft = !!process.env.DRAFT;
const MB = Number(process.env.MB ?? 56);
const POSTER = CUTS.find((c) => c.id === "blade")!;
mkdirSync(out, { recursive: true });

function ff(...args: string[]): string {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-y", ...args]);
  if (r.status !== 0) throw new Error(String(r.stderr).slice(-1500));
  return String(r.stderr);
}
const list = `${takes}/${name}.list`;
writeFileSync(list, pieces.map((p) => `file '${takes}/${p}.mkv'\n`).join(""));

/* the grade, a line for every frame on which the light moves */
const shape = pieces[0].includes("tall") ? "tall" : "wide";
const grade = `${takes}/${name}.grade`;
let was = "1";
let lines = "";
for (let f = 0; f < LENGTH * BEAT; f++) {
  const k = along(GRADE[shape], START + f / BEAT).toFixed(4);
  if (Number(k) === Number(was)) continue;
  const all = ["rr", "gg", "bb"].map((c) => `colorchannelmixer ${c} ${k}`);
  lines += `${Math.max(0, (f - 0.5) / FPS).toFixed(4)} ${all.join(", ")};\n`;
  was = k;
}
writeFileSync(grade, lines);

const film = `${out}/${name}.mp4`;
const seconds = (LENGTH * BEAT) / FPS;
const rate = Math.floor((MB * 8000) / seconds - 330);
const input = ["-f", "concat", "-safe", "0", "-i", list];
/* the page is back three beats before the end. A keyframe and more bits there,
   or it stays soft from the flood and the last frame isn't the first one */
const rest = (LENGTH - 3) * BEAT;
const codec = draft
  ? ["h264_videotoolbox", "-b:v", "12M"]
  : [
      ...["libx264", "-profile:v", "high", "-g", "120"],
      ...["-force_key_frames", ((rest - 0.5) / FPS).toFixed(4)],
      ...["-x264-params", `zones=${rest},${LENGTH * BEAT - 1},b=4`],
    ];
const picture = [
  "-vf",
  `format=gbrp12,sendcmd=f=${grade},colorchannelmixer,` +
    "scale=out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p",
  ...["-c:v", ...codec],
  ...["-colorspace", "bt709", "-color_primaries", "bt709"],
  ...["-color_trc", "bt709", "-color_range", "tv"],
];
const sound = ["-c:a", "aac_at", "-b:a", "320k", "-ar", "48000"];
const last = ["-shortest", "-movflags", "+faststart", film];
if (draft)
  ff(...input, "-i", `${takes}/music.wav`, ...picture, ...sound, ...last);
else {
  const two = [
    ...["-preset", "slow", "-b:v", `${rate}k`, "-maxrate", `${rate * 2}k`],
    ...["-bufsize", `${rate * 3}k`, "-passlogfile", `${takes}/${name}`],
  ];
  ff(...input, "-an", ...picture, ...two, "-pass", "1", "-f", "null", "-");
  ff(
    ...input,
    "-i",
    `${takes}/music.wav`,
    ...picture,
    ...two,
    "-pass",
    "2",
    ...sound,
    ...last,
  );
}

const at = (beat: number): string => sec(beat).toFixed(4);
/* a sheet that once had more on it leaves frames behind, and they get tiled */
for (let i = CUTS.length; i < CUTS.length + 9; i++)
  rmSync(`${takes}/${name}-sheet-${i}.png`, { force: true });
const small = "scale='if(gt(a,1),640,-2)':'if(gt(a,1),-2,640)'";
const shots = CUTS.map((c, i) => {
  const file = `${takes}/${name}-sheet-${String(i).padStart(2, "0")}.png`;
  ff(
    "-ss",
    at(c.beats[0] + (c.best ?? 1)),
    "-i",
    film,
    "-frames:v",
    "1",
    "-vf",
    small,
    file,
  );
  return file;
});
const across = shape === "tall" ? 8 : 5;
ff(
  ...["-i", `${takes}/${name}-sheet-%02d.png`, "-frames:v", "1", "-vf"],
  `tile=${across}x${Math.ceil(shots.length / across)}:padding=8:margin=8:color=0x0a0a0a`,
  `${out}/${name}-sheet.png`,
);
ff(
  "-ss",
  at(POSTER.beats[0] + (POSTER.best ?? 0)),
  "-i",
  film,
  "-frames:v",
  "1",
  `${out}/${name}-poster.png`,
);

const probe = spawnSync("ffprobe", [
  ...["-v", "error", "-show_entries"],
  "stream=codec_name,width,height,r_frame_rate,nb_frames,pix_fmt:format=duration,bit_rate",
  ...["-of", "compact", film],
]);
console.log(String(probe.stdout).trim());
const heard = ff(
  "-i",
  film,
  "-af",
  "ebur128=peak=true:framelog=quiet",
  "-f",
  "null",
  "-",
);
const sum = heard.slice(heard.lastIndexOf("Summary"));
console.log(
  `${(statSync(film).size / 1e6).toFixed(1)} MB, ${/I:\s+(\S+ LUFS)/.exec(sum)?.[1]}, true peak ${/Peak:\s+(\S+)/.exec(sum)?.[1]} dB`,
);
