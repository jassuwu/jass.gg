// @ts-check
/**
 * What Vercel does with vercel.json, on this machine.
 *
 *   bun scripts/edge.mjs [port]     serve dist/ the way the edge would
 *
 * `astro preview` ignores vercel.json, and `vercel dev` says it doesn't do
 * `has`, so without this the headers and the terminal page would first be
 * tried in production. It follows the order Vercel documents and its own
 * converter (@vercel/routing-utils) emits: `routes`, then `headers`, then the
 * files, then `rewrites`, then the 404. The order matters: a rewrite never
 * sees a path that has a file, and `/` has one, which is why the terminal page
 * is a route.
 *
 * It knows only the syntax vercel.json uses here: sources that are already
 * regular expressions, `has` / `missing` on request headers, and `:name` in a
 * rewrite, which may point at another host (the quilt's live card does).
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".avif": "image/avif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
};

/** @typedef {{ type: string, key: string, value: string }} Condition */
/** @typedef {Record<string, string | undefined>} Headers */

/** @param {string} source */
const pattern = (source) => new RegExp(`^${source}$`);

/** @param {string} source */
const rule = (source) =>
  pattern(source.replaceAll(".", "\\.").replace(/:(\w+)/g, "(?<$1>[^/]+?)"));

/** Whole-value and case-sensitive, the stricter reading where the docs are
 * silent. The patterns in vercel.json are written to mean the same either way.
 * @param {Condition} c @param {Headers} headers */
const holds = (c, headers) => {
  const value = headers[c.key.toLowerCase()];
  return value !== undefined && pattern(c.value).test(value);
};

/**
 * @param {string} path
 * @param {Headers} request  lowercase names, as Node gives them
 * @param {string} dist
 * @param {any} config
 */
export function answer(path, request, dist, config) {
  /** @type {Record<string, string>} */
  const headers = {};
  /** @param {string} at */
  const file = (at) => {
    const found = [at, `${at}.html`, join(at, "index.html")].find(
      (f) => existsSync(join(dist, f)) && statSync(join(dist, f)).isFile(),
    );
    return found?.replace(/^\//, "");
  };

  for (const r of config.routes ?? []) {
    if (
      new RegExp(r.src).test(path) &&
      (r.has ?? []).every((/** @type {Condition} */ c) => holds(c, request)) &&
      !(r.missing ?? []).some((/** @type {Condition} */ c) => holds(c, request))
    )
      return { status: 200, file: file(r.dest), headers: { ...r.headers } };
  }
  for (const h of config.headers ?? [])
    if (pattern(h.source).test(path))
      for (const { key, value } of h.headers) headers[key] = value;

  const direct = file(path);
  if (direct) return { status: 200, file: direct, headers };
  const rewrite = (config.rewrites ?? []).find(
    (/** @type {{ source: string }} */ r) => rule(r.source).test(path),
  );
  if (rewrite) {
    const named = rule(rewrite.source).exec(path)?.groups ?? {};
    const to = rewrite.destination.replace(
      /:(\w+)/g,
      (/** @type {string} */ _, /** @type {string} */ k) => encodeURI(named[k]),
    );
    if (/^https:/.test(to)) return { status: 200, away: to, headers };
    return { status: 200, file: file(to), headers };
  }
  return { status: 404, file: "404.html", headers };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const port = Number(process.argv[2] ?? 4413);
  createServer((req, res) => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
    const path = decodeURIComponent(
      new URL(req.url ?? "/", "http://x").pathname,
    );
    const { status, file, away, headers } = answer(
      path,
      /** @type {Headers} */ (req.headers),
      join(root, "dist"),
      config,
    );
    if (away) {
      const { search } = new URL(req.url ?? "/", "http://x");
      return void fetch(away + search).then(
        async (r) => {
          const type = r.headers.get("content-type") ?? "";
          res.writeHead(r.status, { "Content-Type": type, ...headers });
          res.end(Buffer.from(await r.arrayBuffer()));
        },
        () => res.writeHead(502).end(),
      );
    }
    if (!file || path.includes("..")) return void res.writeHead(500).end();
    const full = join(root, "dist", file);
    const { size } = statSync(full);
    const type = TYPES[/** @type {keyof typeof TYPES} */ (extname(file))];
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range?.[1] ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    /* HSTS on plain http is ignored by every browser, so it is safe here. */
    res.writeHead(range ? 206 : status, {
      "Content-Type": type ?? "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      ...(range && { "Content-Range": `bytes ${start}-${end}/${size}` }),
      ...headers,
    });
    if (req.method === "HEAD") return void res.end();
    createReadStream(full, { start, end }).pipe(res);
  }).listen(port, "127.0.0.1", () =>
    console.log(`dist/ behind vercel.json: http://127.0.0.1:${port}`),
  );
}
