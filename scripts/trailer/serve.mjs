// @ts-check
/**
 * THE STAGE THE FILM IS SHOT ON. Serves the production build with one thing
 * added: a clock the camera can hold (`clock.js`) in front of every script on
 * the page. Frames come back over the same origin as raw pixels and go straight
 * into ffmpeg, so nothing is dropped and nothing is compressed twice.
 *
 *   bun scripts/trailer/serve.mjs [port] [folder for takes]
 *
 * No security headers here, on purpose: this is a film set. The build itself is
 * the shipped one, untouched.
 */
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const port = Number(process.argv[2] ?? 4452);
const takes = process.argv[3] ?? "/tmp/jass-trailer";
mkdirSync(takes, { recursive: true });

/** @type {Record<string, string>} */
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".avif": "image/avif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/** @type {Map<string, any>} */
const rolling = new Map();

/** Takes being played back, a frame at a time, in order.
 * @type {Map<string, any>} */
const playing = new Map();

/* a take nobody has asked for in half a minute is put away, or every cut
   leaves its decoders behind. They are stuck writing to nobody, so asking
   nicely does nothing. */
setInterval(() => {
  for (const [key, p] of playing)
    if (Date.now() - p.asked > 30_000) {
      p.ff.kill("SIGKILL");
      playing.delete(key);
    }
}, 5_000).unref();

/**
 * Frame `i` of a take, raw. Asking forwards is cheap; asking backwards starts
 * the take again. The last few are kept, for shots that run slow or hold.
 * @param {string} take @param {number} i @param {number} w @param {number} h
 * @param {string} lane
 */
async function still(take, i, w, h, lane) {
  const key = `${lane}/${take}/${w}`;
  let p = playing.get(key);
  const size = w * h * 4;
  if (p && i < p.next && !p.kept.has(i)) {
    p.ff.kill("SIGKILL");
    p = undefined;
  }
  if (!p) {
    const ff = spawn(
      "ffmpeg",
      [
        ...["-v", "error", "-threads", "2"],
        ...["-ss", String(Math.max(0, i - 0.5) / 60)],
        ...["-i", join(takes, `${take}.mkv`)],
        ...["-vf", `scale=${w}:${h}:flags=area`],
        ...["-f", "rawvideo", "-pix_fmt", "rgba", "-"],
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    p = { ff, next: i, kept: new Map(), left: [], have: 0, over: false };
    p.iter = ff.stdout[Symbol.asyncIterator]();
    playing.set(key, p);
  }
  p.asked = Date.now();
  while (p.next <= i && !p.over) {
    while (p.have < size) {
      const { value, done } = await p.iter.next();
      if (done) {
        p.over = true;
        break;
      }
      p.left.push(value);
      p.have += value.length;
    }
    if (p.over) break;
    const all = Buffer.concat(p.left);
    p.kept.set(p.next, all.subarray(0, size));
    p.left = [all.subarray(size)];
    p.have = p.left[0].length;
    p.kept.delete(p.next - 4);
    p.next++;
  }
  /* past the end of the take: hold its last frame */
  return p.kept.get(i) ?? [...p.kept.values()].at(-1);
}

/** @param {import("node:http").IncomingMessage} req */
const body = async (req) => {
  const parts = [];
  for await (const c of req) parts.push(/** @type {Buffer} */ (c));
  return Buffer.concat(parts);
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const path = decodeURIComponent(url.pathname);
  const q = url.searchParams;
  try {
    if (path === "/__film/frame") {
      const take = q.get("take") ?? "take";
      let cam = rolling.get(take);
      if (cam?.n && q.get("i") === "0") {
        /* the page went away in the middle of it: from the top */
        cam.ff.kill();
        cam = undefined;
      }
      if (!cam) {
        const ff = spawn(
          "ffmpeg",
          [
            ...["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba"],
            ...[
              "-s",
              `${q.get("w")}x${q.get("h")}`,
              "-r",
              q.get("rate") ?? "60",
              "-i",
              "-",
            ],
            /* the chip's own encoder: next to nothing for the processor to
               do, half a step in 255 of loss, and it keeps what is
               see-through. Elsewhere than on a mac: libx264rgb, and ffv1
               for the quilt. */
            ...["-c:v", "prores_videotoolbox", "-profile:v", "4444"],
            ...["-pix_fmt", "bgra"],
            join(takes, `${take}.mkv`),
          ],
          { stdio: ["pipe", "inherit", "inherit"] },
        );
        cam = {
          ff,
          n: 0,
          early: new Map(),
          done: new Promise((r) => ff.on("close", r)),
        };
        rolling.set(take, cam);
      }
      /* they may land out of order */
      cam.early.set(Number(q.get("i") ?? cam.n), await body(req));
      let room = true;
      for (let px; (px = cam.early.get(cam.n)); cam.n++) {
        cam.early.delete(cam.n);
        room = cam.ff.stdin.write(px);
      }
      if (!room) await new Promise((r) => cam.ff.stdin.once("drain", r));
      return void res.end(String(cam.n));
    }
    if (path === "/__film/cut") {
      const take = q.get("take") ?? "take";
      const cam = rolling.get(take);
      rolling.delete(take);
      cam?.ff.stdin?.end();
      await cam?.done;
      return void res.end(String(cam?.n ?? 0));
    }
    if (path === "/__film/file") {
      const name = (q.get("name") ?? "file").replace(/[^\w.-]/g, "");
      const data = await body(req);
      await writeFile(join(takes, name), data);
      return void res.end(join(takes, name));
    }
    if (path === "/__film/still") {
      const px = await still(
        q.get("take") ?? "",
        Number(q.get("i")),
        Number(q.get("w")),
        Number(q.get("h")),
        q.get("lane") ?? "",
      );
      if (!px) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      return void res.end(px);
    }
    let full;
    if (path.startsWith("/__film/take/")) full = join(takes, path.slice(13));
    else if (path.startsWith("/__film/"))
      full = join(root, "scripts/trailer", path.slice(8));
    else if (path.startsWith("/quilt/")) return void res.writeHead(404).end();
    else
      full = [path, `${path}.html`, join(path, "index.html")]
        .map((f) => join(root, "dist", f))
        .find((f) => existsSync(f) && statSync(f).isFile());
    if (path.includes("..")) return void res.writeHead(400).end();
    let status = 200;
    if (!full || !existsSync(full)) {
      if (extname(path)) return void res.writeHead(404).end();
      status = 404;
      full = join(root, "dist/404.html");
    }
    const type = TYPES[extname(full)] ?? "application/octet-stream";
    if (extname(full) === ".html" && !path.startsWith("/__film/")) {
      const html = await readFile(full, "utf8");
      const clock = await readFile(join(root, "scripts/trailer/clock.js"));
      res.writeHead(status, { "Content-Type": type });
      return void res.end(
        html.replace(/<head[^>]*>/, (h) => `${h}<script>${clock}</script>`),
      );
    }
    const { size } = statSync(full);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range?.[1] ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(range ? 206 : status, {
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "Content-Length": end - start + 1,
      ...(range && { "Content-Range": `bytes ${start}-${end}/${size}` }),
    });
    createReadStream(full, { start, end }).pipe(res);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end(String(error));
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`film set: http://127.0.0.1:${port}  takes: ${takes}`),
);
