#!/usr/bin/env bun
/**
 * dist the way Vercel serves it: brotli, the headers and rewrites in
 * vercel.json, clean urls, the 404 page, ranges for media.
 *   bun serve.mjs [port=4392] [dist]
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = resolve(import.meta.dir, "../../..");
const port = Number(process.argv[2] ?? 4392);
const dist = resolve(process.argv[3] ?? join(root, "dist"));
const conf = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const rules = (conf.headers ?? []).map((h) => ({
  re: new RegExp(`^${h.source.replace(/:(\w+)\*/g, ".*").replace(/:(\w+)/g, "[^/]+")}$`),
  has: h.has,
  missing: h.missing,
  headers: h.headers,
}));
const TEXT = new Set([".html", ".js", ".css", ".svg", ".json", ".txt", ".xml", ".md", ".webmanifest"]);
const packed = new Map();
const pack = (f, how) => {
  const k = `${how}${f}${statSync(f).mtimeMs}`;
  if (!packed.has(k)) {
    const b = readFileSync(f);
    packed.set(k, how === "br" ? brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : gzipSync(b));
  }
  return packed.get(k);
};
Bun.serve({
  port,
  fetch(req) {
    const { pathname } = new URL(req.url);
    let f = join(dist, decodeURIComponent(pathname));
    let status = 200;
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
    if (!existsSync(f) && existsSync(`${f}.html`)) f = `${f}.html`;
    if (!existsSync(f)) {
      f = join(dist, "404.html");
      status = 404;
    }
    const h = new Headers({ "Cache-Control": "public, max-age=0, must-revalidate" });
    const file = Bun.file(f);
    h.set("Content-Type", file.type);
    for (const r of rules) if (r.re.test(pathname) && !r.has) for (const { key, value } of r.headers) h.set(key, value);
    const etag = `"${statSync(f).size}-${statSync(f).mtimeMs}"`;
    h.set("ETag", etag);
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: h });
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.get("range") ?? "");
    if (range) {
      const a = Number(range[1]);
      const b = range[2] ? Number(range[2]) : file.size - 1;
      h.set("Content-Range", `bytes ${a}-${b}/${file.size}`);
      h.set("Accept-Ranges", "bytes");
      return new Response(file.slice(a, b + 1), { status: 206, headers: h });
    }
    const takes = req.headers.get("accept-encoding") ?? "";
    if (TEXT.has(extname(f))) {
      const how = takes.includes("br") ? "br" : takes.includes("gzip") ? "gzip" : "";
      if (how) {
        h.set("Content-Encoding", how);
        h.set("Vary", "Accept-Encoding");
        return new Response(pack(f, how), { status, headers: h });
      }
    }
    return new Response(file, { status, headers: h });
  },
});
console.log(`http://localhost:${port}`);
