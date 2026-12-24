/**
 * THE SET. Step three: from screenshots of `/sheet?only=chosen` to what the
 * act loads.
 *
 *   node scripts/rewind/pack.mjs <workdir>
 *
 * It wants `<workdir>/shots/wide-NN.png` (1280 x 900, six to a sheet) and
 * `tall-NN.png` (390 x 844, eighteen), NN being the `from` of that sheet, both
 * at two pixels to the css pixel.
 *
 * Forty homepages at full size are two megabytes, and nearly all of it is the
 * same few lines of text set again. So a page is not kept as a picture. It is
 * cut where it is blank all the way across, which for a page like this is one
 * strip per line, and a strip that has been seen before is not kept twice. The
 * manifest says which strips a page is made of and how far down each one sits.
 * Newest first, so what is needed first is in the first file.
 *
 * Out come `public/demos/rewind/*.avif`, none over 60 KB, and
 * `src/scripts/demos/rewind-pages.json`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const workdir = process.argv[2];
const here = new URL(".", import.meta.url).pathname;
const root = join(here, "../..");
const out = join(root, "public/demos/rewind");
const chosen = JSON.parse(readFileSync(join(here, "chosen.json"), "utf8"));
const builds = JSON.parse(readFileSync(join(workdir, "builds.json"), "utf8"));
const history = execFileSync(
  "git",
  ["rev-list", "--reverse", "--date-order", "main"],
  { encoding: "utf8" },
)
  .trim()
  .split("\n");

const DPR = 2;
/** The strip of the window that ever has anything in it is `keep` css px. */
const SIZES = {
  wide: { w: 1280, h: 900, cols: 3, per: 6, keep: 800, q: 28 },
  tall: { w: 390, h: 844, cols: 9, per: 18, keep: 390, q: 27 },
};
/** Rows in one file, and the blank ones kept round every strip. */
const ROWS = { wide: 1216, tall: 1536 };
const PAD = 4;
/** This one filled the window, colour and all, so it stays a picture. */
const WHOLE = "c84c747";
/** And these ended in a footer that stuck to the bottom of it, css px. */
const FOOT = 96;
const STUCK = [chosen.indexOf("d319cc5"), chosen.indexOf("ad0fb38")];

const shots = new Map();
async function page(name, i) {
  const s = SIZES[name];
  const from = Math.floor(i / s.per) * s.per;
  const file = `${name}-${String(from).padStart(2, "0")}.png`;
  if (!shots.has(file))
    shots.set(
      file,
      sharp(join(workdir, "shots", file))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
    );
  const { data, info } = await shots.get(file);
  const keep = chosen[i] === WHOLE ? s.w : s.keep;
  const [w, h] = [keep * DPR, s.h * DPR];
  const left = (((i - from) % s.cols) * s.w + (s.w - keep) / 2) * DPR;
  const top = Math.floor((i - from) / s.cols) * h;
  const px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    const at = ((top + y) * info.width + left) * 3;
    data.copy(px, y * w * 3, at, at + w * 3);
  }
  return { px, w, h };
}

/** Where a page has something on it: [first row, rows]. */
function strips({ px, w, h }, paper, cut) {
  const list = [];
  let from = -1;
  for (let y = 0; y <= h; y++) {
    let ink = false;
    for (let x = 0; y < h && x < w && !ink; x++)
      ink = Math.abs(px[(y * w + x) * 3 + 1] - paper[1]) > 5;
    if (from >= 0 && (!ink || y === cut)) {
      list.push([from, y - from]);
      from = -1;
    }
    if (ink && from < 0) from = y;
  }
  return list;
}

async function pack(name) {
  const { keep, h: height, q } = SIZES[name];
  const w = keep * DPR;
  const rows = ROWS[name];
  const seen = new Map();
  const kept = [];
  const sheets = [];
  let pen = Infinity;
  const pages = [];
  for (let i = chosen.length - 1; i >= 0; i--) {
    const p = await page(name, i);
    if (chosen[i] === WHOLE) {
      await sharp(p.px, { raw: { width: p.w, height: p.h, channels: 3 } })
        .resize(Math.round(p.w * (name === "wide" ? 0.625 : 0.9)))
        .avif({ quality: 42, effort: 6 })
        .toFile(join(out, `${name}-first.avif`));
      pages.push([]);
      continue;
    }
    const paper = p.px[3] > 128 ? [255, 255, 255] : [10, 10, 10];
    const cut = i >= STUCK[0] && i <= STUCK[1] ? (height - FOOT) * DPR : -1;
    const mine = [];
    for (const [y, n] of strips(p, paper, cut)) {
      const px = p.px.subarray(y * w * 3, (y + n) * w * 3);
      const key = createHash("md5").update(px).digest("hex");
      if (!seen.has(key)) {
        if (pen + n + PAD * 2 > rows) {
          sheets.push(Buffer.alloc(w * rows * 3, 10));
          pen = 0;
        }
        const sheet = sheets.at(-1);
        sheet.fill(paper[0], pen * w * 3, (pen + n + PAD * 2) * w * 3);
        px.copy(sheet, (pen + PAD) * w * 3);
        seen.set(key, kept.length);
        kept.push([sheets.length - 1, pen + PAD, n]);
        pen += n + PAD * 2;
      }
      mine.push(y, seen.get(key));
    }
    pages.push(mine);
  }
  const sizes = await Promise.all(
    sheets.map((px, i) =>
      sharp(px, { raw: { width: w, height: rows, channels: 3 } })
        .avif({ quality: q, effort: 5, chromaSubsampling: "4:4:4" })
        .toFile(join(out, `${name}-${i}.avif`))
        .then((r) => r.size),
    ),
  );
  console.log(
    name,
    kept.length,
    "strips",
    sizes.join(" "),
    "=",
    sizes.reduce((a, b) => a + b),
  );
  return {
    width: w,
    rows,
    height: height * DPR,
    files: sheets.length,
    strips: kept.flat(),
    pages,
  };
}

/** How much of the page is different from the one before it, 0 to 1. */
async function jumps() {
  const small = await Promise.all(
    chosen.map(async (_, i) => {
      const { px, w, h } = await page("wide", i);
      return sharp(px, { raw: { width: w, height: h, channels: 3 } })
        .resize(200, 225, { fit: "fill" })
        .greyscale()
        .raw()
        .toBuffer();
    }),
  );
  return small.map((b, i) => {
    const a = small[i - 1];
    if (!a) return 1;
    let n = 0;
    for (let k = 0; k < b.length; k++) if (Math.abs(a[k] - b[k]) > 24) n++;
    return Math.round((n / b.length) * 1000) / 1000;
  });
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const [wide, tall, jump] = await Promise.all([
  pack("wide"),
  pack("tall"),
  jumps(),
]);
const list = chosen.map((sha, i) => ({
  at: builds.find((b) => b.sha === sha).at,
  /* Which commit it was, counting from the first. */
  n: history.findIndex((h) => h.startsWith(sha)) + 1,
  light: i < 2,
  /* From here on the page follows the reader's own light and dark. */
  both: i >= chosen.indexOf("e48864b"),
  foot: i >= STUCK[0] && i <= STUCK[1] ? FOOT : 0,
  jump: jump[i],
}));
writeFileSync(
  join(root, "src/scripts/demos/rewind-pages.json"),
  JSON.stringify({
    commits: history.length,
    pages: list.reverse(),
    wide,
    tall,
  }) + "\n",
);
