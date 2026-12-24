/**
 * What the site tells everything that isn't looking at it, checked over `dist/`.
 *
 *   bun checks/machines.mjs [dir]
 *
 * Node's own modules only. Every rule here is one that breaks silently: a
 * script the policy no longer recognises, a terminal page a browser gets, a
 * project missing from the structured data. Nobody looking at the page would
 * notice any of them.
 */
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

import { answer } from "../scripts/edge.mjs";

const DIST = process.argv[2] ?? "dist";
const problems = [];
const ok = (fact, sentence) => fact || problems.push(sentence);
const read = (path) => readFileSync(join(DIST, path), "utf8");
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const attr = (html, re) => html.match(re)?.[1];

const home = read("index.html");
const lost = read("404.html");
const entries = [
  ...home.matchAll(/data-entry="([^"]+)"[\s\S]*?href="([^"]+)"/g),
].map(([, name, url]) => ({ name, url }));
ok(entries.length > 0, "/: found no entries. Has the markup of a row changed?");

/* ---- the scripts are the ones the policy names ---- */

/** Inline scripts by walking the page once, front to back. On purpose not the
 * code that wrote the policy: a check that shares a mistake can't see it. */
function inlineScripts(html) {
  const found = [];
  for (let i = html.indexOf("<"); i >= 0; i = html.indexOf("<", i)) {
    if (html.startsWith("<!--", i)) i = html.indexOf("-->", i) + 3;
    else if (html.startsWith("<style", i)) i = html.indexOf("</style>", i) + 8;
    else if (html.startsWith("<script", i)) {
      const open = html.indexOf(">", i) + 1;
      const end = html.indexOf("</script>", open);
      const tag = html.slice(i, open);
      if (!tag.includes(" src=") && !tag.includes("ld+json"))
        found.push({ at: i, code: html.slice(open, end) });
      i = end + 9;
    } else i += 1;
  }
  return found;
}

for (const [page, html] of [
  ["/", home],
  ["/404", lost],
]) {
  const policy = attr(html, /content-security-policy" content="([^"]+)"/) ?? "";
  ok(policy, `${page}: has no script policy. See scripts/lock-scripts.mjs.`);
  const scripts = inlineScripts(html);
  ok(
    html.indexOf('"content-security-policy"') < html.indexOf("</head>") &&
      html.indexOf('"content-security-policy"') <
        (scripts[0]?.at ?? html.length),
    `${page}: its script policy comes too late. It has to be in <head>, before any script.`,
  );
  for (const { code } of scripts)
    ok(
      policy.includes(
        `'sha256-${createHash("sha256").update(code).digest("base64")}'`,
      ),
      `${page}: an inline script isn't in the policy, so browsers won't run it. Something edits the HTML after lockScripts() in astro.config.mjs.`,
    );
  ok(
    !/\son\w+="|href="javascript:/.test(html),
    `${page}: has an inline event handler, which the policy blocks.`,
  );
}
const page = answer("/", {}, DIST, config).headers;
const sent = Object.fromEntries(
  (page["Content-Security-Policy"] ?? "").split("; ").map((d) => {
    const [name, ...sources] = d.split(" ");
    return [name, sources];
  }),
);
/* What the page stops working without, each for the reason written down in
   scripts/lock-scripts.mjs. */
const NEEDS = {
  "default-src": ["'none'"],
  "script-src": ["'self'", "'unsafe-inline'"],
  "style-src": ["'unsafe-inline'"],
  "img-src": ["'self'", "data:", "https://*.jass.gg"],
  "media-src": ["'self'"],
  "font-src": ["'self'", "data:"],
  "connect-src": ["'self'", "https://quilt.jass.gg"],
  "worker-src": ["'self'"],
  "base-uri": ["'none'"],
  "frame-ancestors": ["'self'"],
};
for (const [name, sources] of Object.entries(NEEDS))
  for (const source of sources)
    ok(
      sent[name]?.includes(source),
      `vercel.json: the policy for / has lost ${source} from ${name}.`,
    );
ok(
  !/unsafe-eval|(?:^|[ ;])(?:https?:|\*)(?:[ ;]|$)/.test(
    page["Content-Security-Policy"] ?? "",
  ),
  "vercel.json: the policy for / allows eval, or the whole internet.",
);
for (const name of [
  "Strict-Transport-Security",
  "X-Content-Type-Options",
  "Referrer-Policy",
  "Permissions-Policy",
  "Cross-Origin-Opener-Policy",
])
  ok(page[name], `vercel.json no longer sends ${name} for /.`);
ok(
  /camera=\(\)/.test(page["Permissions-Policy"] ?? ""),
  "vercel.json: the camera is on, and nothing on the site asks for it.",
);
ok(
  !answer("/resume.pdf", {}, DIST, config).headers["Content-Security-Policy"],
  "resume.pdf gets the page's policy, which stops some browsers' PDF viewers.",
);

/* ---- who gets what at / ---- */

const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const VISITORS = [
  ["chrome", CHROME, HTML, "index.html"],
  [
    "safari",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
    HTML,
    "index.html",
  ],
  [
    "firefox",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
    HTML,
    "index.html",
  ],
  [
    "googlebot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/143.0.0.0 Safari/537.36",
    HTML,
    "index.html",
  ],
  [
    "googlebot, short",
    "Googlebot/2.1 (+http://www.google.com/bot.html)",
    "*/*",
    "index.html",
  ],
  [
    "bingbot",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "*/*",
    "index.html",
  ],
  [
    "discord",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "*/*",
    "index.html",
  ],
  ["x", "Twitterbot/1.0", "*/*", "index.html"],
  [
    "slack",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "*/*",
    "index.html",
  ],
  ["whatsapp", "WhatsApp/2.23.20.0", "*/*", "index.html"],
  [
    "facebook, imessage",
    "facebookexternalhit/1.1 Facebot Twitterbot/1.0",
    "*/*",
    "index.html",
  ],
  ["telegram", "TelegramBot (like TwitterBot)", "*/*", "index.html"],
  [
    "gptbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
    "*/*",
    "index.html",
  ],
  ["wget, which saves a file", "Wget/1.25.0", "*/*", "index.html"],
  ["no user agent", undefined, undefined, "index.html"],
  [
    "someone writing about curl/8.0",
    "curl-fan-blog mentions curl/8.0",
    "*/*",
    "index.html",
  ],
  ["curl", "curl/8.17.0", "*/*", "curl.txt"],
  ["httpie", "HTTPie/3.2.4", "*/*", "curl.txt"],
  ["xh", "xh/0.25.0", "*/*", "curl.txt"],
  ["curl asking for html", "curl/8.17.0", "text/html", "index.html"],
  ["an agent", "axios/1.8.4", "text/markdown, text/html, */*", "index.md"],
  ["curl asking for markdown", "curl/8.17.0", "text/markdown", "index.md"],
];
for (const [who, agent, accept, want] of VISITORS) {
  const got = answer("/", { "user-agent": agent, accept }, DIST, config);
  ok(got.file === want, `/ gives ${who} ${got.file}, not ${want}.`);
  /* The html leaves User-Agent out on purpose. Vercel picks the file before it
     looks in its cache, so it gains nothing there, and its docs say the header
     splits the cache by every browser and version: each new one could be a
     miss. A cache in between has to ask again anyway, and the etags differ. */
  const vary = want === "index.html" ? /^accept$/i : /^accept, user-agent$/i;
  ok(
    vary.test(got.headers.Vary ?? ""),
    `/ sends ${who} the wrong Vary: ${got.headers.Vary}. See the comment above this check.`,
  );
  const type = { "curl.txt": "text/plain", "index.md": "text/markdown" }[want];
  ok(
    !type || got.headers["Content-Type"]?.startsWith(type),
    `/ gives ${who} ${want} labelled ${got.headers["Content-Type"]}.`,
  );
}
for (const [path, status, want] of [
  ["/favicon.ico", 200, "favicon.png"],
  ["/og.png", 200, "og.jpg"],
  ["/nope", 404, "404.html"],
]) {
  const got = answer(path, { "user-agent": "curl/8" }, DIST, config);
  ok(
    got.status === status && got.file === want,
    `${path} answers ${got.status} with ${got.file}, not ${status} with ${want}.`,
  );
}

/* ---- every format names every project ---- */

for (const f of ["llms.txt", "index.md", "curl.txt", "humans.txt"]) {
  const text = read(f);
  for (const { name, url } of entries)
    ok(text.includes(name) && text.includes(url), `/${f}: ${name} is missing.`);
}
ok(!read("humans.txt").includes("\x1b"), "/humans.txt has colour codes in it.");

const graph = JSON.parse(
  attr(home, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/) ??
    '{"@graph":[]}',
)["@graph"];
const nodes = new Set(graph.map((n) => n["@id"]));
const listed = graph
  .filter((n) => n["@type"] === "ItemList")
  .flatMap((l) => l.itemListElement.map((i) => i.item));
ok(
  listed.length === entries.length &&
    entries.every((e) =>
      listed.some((i) => i.name === e.name && i.url === e.url),
    ),
  "/: the structured data and the page list different projects.",
);
(function refs(value) {
  if (!value || typeof value !== "object") return;
  const id = value["@id"];
  ok(
    !id || Object.keys(value).length > 1 || nodes.has(id),
    `/: the structured data points at ${id}, which isn't in it.`,
  );
  Object.values(value).forEach(refs);
})(graph);

/* ---- the card, and the small files ---- */

/** @param {Buffer} b  a jpeg's size, from its first frame header */
function jpeg(b) {
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2))
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2)
      return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
}
for (const [page, html] of [
  ["/", home],
  ["/404", lost],
]) {
  const image = attr(html, /og:image" content="([^"]+)"/);
  const size = image && jpeg(readFileSync(join(DIST, new URL(image).pathname)));
  ok(size === "1200x630", `${page}: its card is ${size}, not 1200x630.`);
}
ok(/name="robots" content="noindex"/.test(lost), "/404 can be indexed.");
ok(!/rel="canonical"/.test(lost), "/404 claims an address of its own.");

const canonical = attr(home, /rel="canonical" href="([^"]+)"/);
ok(
  read("sitemap.xml").includes(`<loc>${canonical}</loc>`),
  "sitemap.xml and the canonical disagree.",
);
const stamp = attr(home, /<time datetime="([^"]+)"/);
ok(
  read("sitemap.xml").includes(`<lastmod>${stamp}</lastmod>`),
  "sitemap.xml and the footer disagree about the date.",
);

const expires = Date.parse(
  read(".well-known/security.txt").match(/Expires: (.*)/)?.[1] ?? "",
);
const days = (expires - Date.now()) / 864e5;
ok(
  days > 0 && days < 366,
  "security.txt must expire within a year, and not already.",
);
ok(readdirSync(DIST).includes("robots.txt"), "robots.txt is gone.");

if (problems.length) {
  console.error(`\nmachines:\n${problems.map((p) => `  - ${p}`).join("\n")}\n`);
  process.exit(1);
}
console.log(
  `machines: ${entries.length} projects in 5 formats, ${VISITORS.length} visitors each get theirs, every inline script is known\n`,
);
