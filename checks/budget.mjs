/**
 * The weight of the site, read off `dist/` and held to a number.
 *
 *   bun checks/budget.mjs [dir]
 *
 * Node's own modules only. It prints what each page costs and fails when a
 * limit is broken, in a sentence that says what to do about it. Three moments,
 * because they are three different promises:
 *
 *   first    everything the browser needs before it can paint the header: the
 *            HTML up to there, with its stylesheet and body typeface inside.
 *            A server may send about 14 KB before it must stop and wait for the
 *            reader's machine to answer, so this fits or it costs a round trip.
 *            (Measured on www.jass.gg: the edge's first burst is 14.2 KB.)
 *   at rest  what is fetched whether or not anyone touches anything: the page,
 *            its preloads, its own scripts and what those import.
 *   quiet    what arrives by itself once the page has finished: the cast, and
 *            the wet ink under the wordmark. It competes with nothing, but
 *            every reader still pays for it.
 *   tall     the footer's window, for a screen tall enough to show it without
 *            a scroll. Everyone else pays when they get there.
 *
 * Whatever is left is lazy, an act nobody has asked for yet. Those have room to
 * be extravagant and only get stopped at silly.
 *
 * `wire` is brotli at quality 3, because that is what Vercel sends: www.jass.gg
 * matches it to the byte. `gzip` and `brotli` are the best each can do.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const LIMITS = {
  first: 14_000, // wire, html up to the end of the header
  html: 17_000, // wire, a whole page
  fonts: 16_000, // preloaded files
  paper: 6_000, // wire, the stylesheet for print
  restJs: 10_000, // gzip, scripts a page loads by itself
  rest: 44_000, // wire, everything a page loads by itself
  cast: 26_000, // gzip, every register() together
  ink: 12_000, // gzip, the signature that arrives wet
  untouched: 68_000, // wire, a visit nobody has touched, ink and cast included
  window: 76_000, // wire, the footer's window and its moon
  chunk: 90_000, // gzip, any one lazy chunk
  data: 400_000, // wire, any one json
  video: 3_000_000, // any one clip, h.264 fallbacks included
  image: 60_000,
  card: 300_000, // a link preview: no page loads it, and some chat apps drop bigger ones
};

const DIST = process.argv[2] ?? "dist";
const problems = [];
const notes = [];
const fail = (ok, sentence) => ok || problems.push(sentence);

const files = readdirSync(DIST, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.startsWith("."))
  .map((f) => join(f.parentPath, f.name).slice(join(DIST, "/").length));
const read = (path) => readFileSync(join(DIST, path));
const local = (url) => url.replace(/^\//, "").replace(/[?#].*/, "");

const PACKED = new Set([".woff2", ".mp4", ".m4a", ".mp3", ".avif", ".webp"]);
const brotli = (b, q) =>
  brotliCompressSync(b, {
    params: { [constants.BROTLI_PARAM_QUALITY]: q },
  }).length;

const NOTHING = { raw: 0, gzip: 0, brotli: 0, wire: 0 };
function weigh(buffer, packed = false) {
  const raw = buffer.length;
  if (packed) return { raw, gzip: raw, brotli: raw, wire: raw };
  return {
    raw,
    gzip: gzipSync(buffer, { level: 9 }).length,
    brotli: brotli(buffer, 11),
    wire: brotli(buffer, 3),
  };
}
const weighFile = (path) => weigh(read(path), PACKED.has(extname(path)));
const sum = (weights) =>
  weights.reduce(
    (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])),
    NOTHING,
  );

/* ---- the module graph, as the browser will walk it ---- */

const STATIC =
  /(?:^|[;}\s])(?:import|export)(?:[^"'`();]*?from)?\s*["'`](\.[^"'`]+)["'`]/g;
const LAZY = /import\(\s*["'`](\.[^"'`]+)["'`]/g;
const next = (from, pattern) =>
  [...read(from).toString().matchAll(pattern)].map((m) =>
    local(new URL(m[1], `http://x/${from}`).pathname),
  );
function closure(entries) {
  const seen = new Set(entries);
  for (const file of seen) for (const to of next(file, STATIC)) seen.add(to);
  return [...seen];
}

/* ---- which typeface sets which words ---- */

/* Every unicode-range in fonts.css, as `{ family, file, has(codepoint) }`. */
const faces = [
  ...readFileSync("src/styles/fonts.css", "utf8").matchAll(
    /@font-face\s*{([^}]*)}/g,
  ),
].flatMap(([, css]) => {
  const file = css.match(/cut\/([\w-]+)\.woff2/)?.[1];
  const list = css.match(/unicode-range:([^;]+)/)?.[1];
  if (!file || !list) return [];
  const spans = [...list.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/gi)].map(
    ([, a, b]) => [parseInt(a, 16), parseInt(b ?? a, 16)],
  );
  return [{ file, has: (c) => spans.some(([a, b]) => c >= a && c <= b) }];
});
const ROLES = { "font-machine": "machine", "font-hand": "hand" };
const VOID =
  /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
const decode = (text) =>
  text.replace(/&(?:#(x?)([\da-f]+)|(\w+));/gi, (all, hex, code, name) =>
    name
      ? (NAMED[name] ?? all)
      : String.fromCodePoint(parseInt(code, hex ? 16 : 10)),
  );

/** The characters each role sets on a page, from the markup alone. */
function setBy(html) {
  const roles = { paper: new Set(), machine: new Set(), hand: new Set() };
  const stack = ["paper"];
  const body = html
    .slice(html.indexOf("<body"))
    .replace(/<!--[\s\S]*?-->|<(script|style|svg)\b[\s\S]*?<\/\1>/g, "");
  for (const [, shut, tag, attrs, text] of body.matchAll(
    /<(\/?)([a-z][\w-]*)([^>]*)>|([^<]+)/g,
  )) {
    if (text)
      for (const c of decode(text)) roles[stack.at(-1)].add(c.codePointAt(0));
    else if (shut) stack.pop();
    else if (!VOID.test(tag)) {
      const role = Object.keys(ROLES).find((r) => attrs.includes(r));
      stack.push(role ? ROLES[role] : stack.at(-1));
    }
  }
  return roles;
}

/* ---- the pages ---- */

const rows = [];
const row = (page, moment, what, count, w, limit) =>
  rows.push({ page, moment, what, count, ...w, limit });

const banned = [
  ...readFileSync("src/styles/global.css", "utf8").matchAll(
    /@source not inline\("{([^}]+)}"\)/g,
  ),
].flatMap((m) => m[1].split(","));

function unwearable(where, classes) {
  for (const word of new Set(classes.filter((c) => banned.includes(c))))
    problems.push(
      `${where}: the class "${word}" does nothing, because global.css keeps that word out of Tailwind. Take it off the \`@source not inline\` list.`,
    );
}

const loaded = new Set();
for (const file of files.filter((f) => f.endsWith(".html"))) {
  const html = read(file).toString();
  const page = file === "index.html" ? "/" : `/${basename(file, ".html")}`;
  const tags = (re) => [...html.matchAll(re)].map((m) => m[1]);

  /* first */
  const end = [html.indexOf("</header>"), html.indexOf("</ul>")].find(
    (i) => i > 0,
  );
  const first = weigh(Buffer.from(html.slice(0, end ?? html.length)));
  row(page, "first", "html to header", 1, first, LIMITS.first);
  fail(
    first.wire <= LIMITS.first,
    `${page}: the header ends ${first.wire - LIMITS.first} bytes past the first round trip. Something heavy is in <head> or above </header>; move it below, or out of the page.`,
  );
  const sheets = tags(
    /<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"(?![^>]+media="print")/g,
  );
  fail(
    sheets.length === 0,
    `${page}: links a stylesheet (${sheets.join(", ")}), which blocks the first paint for a round trip. Pages inline their CSS; see astro.config.mjs.`,
  );
  const blocking = tags(
    /<script(?![^>]*(?:module|defer|async|json))[^>]*\ssrc="([^"]+)"/g,
  );
  fail(
    blocking.length === 0,
    `${page}: ${blocking.join(", ")} blocks the parser.`,
  );

  /* at rest */
  const fonts = tags(/<link rel="preload" href="([^"]+)" as="font"/g).map(
    local,
  );
  const own = tags(/<script[^>]+type="module"[^>]+src="([^"]+)"/g).map(local);
  const hinted = tags(/<link rel="modulepreload" href="([^"]+)"/g).map(local);
  const scripts = closure([...own, ...hinted]);
  for (const f of [...fonts, ...scripts]) loaded.add(f);
  const inline = [
    ...html.matchAll(/<script(?![^>]*(?:src|json))[^>]*>([\s\S]+?)<\/script>/g),
  ];

  /* For paper only. The browser fetches it last and never waits for it, but it
     is fetched by everybody, so it has a limit of its own. */
  const paper = tags(
    /<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]+media="print"/g,
  ).map(local);

  const w = {
    html: weigh(Buffer.from(html)),
    fonts: sum(fonts.map(weighFile)),
    js: sum(scripts.map(weighFile)),
    paper: sum(paper.map(weighFile)),
  };
  const rest = sum(Object.values(w));
  row(page, "at rest", "html", 1, w.html, LIMITS.html);
  row(page, "at rest", "fonts", fonts.length, w.fonts, LIMITS.fonts);
  row(page, "at rest", "js", scripts.length, w.js, `${kb(LIMITS.restJs)} gzip`);
  row(page, "at rest", "paper", paper.length, w.paper, LIMITS.paper);
  row(
    page,
    "at rest",
    "all of it",
    1 + fonts.length + scripts.length + paper.length,
    rest,
    LIMITS.rest,
  );
  fail(
    w.html.wire <= LIMITS.html,
    `${page}: the html is ${kb(w.html.wire)} on the wire, over ${kb(LIMITS.html)}.`,
  );
  fail(
    w.fonts.wire <= LIMITS.fonts,
    `${page}: preloads ${kb(w.fonts.wire)} of fonts, over ${kb(LIMITS.fonts)}. Recut them in scripts/fonts.py, or preload fewer.`,
  );
  fail(
    w.js.gzip <= LIMITS.restJs,
    `${page}: ${kb(w.js.gzip)} of script loads by itself, over ${kb(LIMITS.restJs)} (${scripts.map((s) => basename(s)).join(", ")}). Acts belong in src/scripts/cast.ts, and what they are made of behind an import().`,
  );
  fail(
    w.paper.wire <= LIMITS.paper,
    `${page}: the print stylesheet is ${kb(w.paper.wire)}, over ${kb(LIMITS.paper)}. Everybody downloads it and almost nobody prints.`,
  );
  fail(
    rest.wire <= LIMITS.rest,
    `${page}: ${kb(rest.wire)} at rest, over ${kb(LIMITS.rest)}.`,
  );
  const outside = tags(
    /<(?:script|img|video|iframe|source)[^>]+src="(https?:[^"]+)"/g,
  );
  fail(
    outside.length === 0,
    `${page}: asks somebody else's server for ${outside.join(", ")} at rest.`,
  );
  const strays = inline.filter(([, code]) => /\/\*[\s\S]{40,}?\*\//.test(code));
  fail(
    strays.length === 0,
    `${page}: ships ${strays.length} inline script(s) with the comments still in.`,
  );

  /* quiet */
  const call = scripts.filter((s) =>
    next(s, LAZY).some((to) => /\/cast\./.test(to)),
  );
  if (call.length) {
    const cast = next(call[0], LAZY).filter((to) => /\/cast\./.test(to));
    const brought = closure(cast).filter((s) => !scripts.includes(s));
    for (const f of brought) loaded.add(f);
    const c = sum(brought.map(weighFile));
    row(
      page,
      "quiet",
      "the cast",
      brought.length,
      c,
      `${kb(LIMITS.cast)} gzip`,
    );
    fail(
      c.gzip <= LIMITS.cast,
      `${page}: the cast is ${kb(c.gzip)}, over ${kb(LIMITS.cast)}. Some register() is importing what it is made of; put that behind an import().`,
    );
  }

  /* What each of these scripts asks for by itself, once the page is done. A
     chunk is found by its name, so a page that has one and loses it says so. */
  const late = (name) => {
    const found = scripts
      .flatMap((s) => next(s, LAZY))
      .filter((to) => basename(to).startsWith(`${name}.`));
    const brought = closure(found).filter((s) => !loaded.has(s));
    for (const f of brought) loaded.add(f);
    return brought;
  };
  const weight = (list) => sum(list.map(weighFile));
  if (call.length) {
    const ink = late("ink-arrive");
    fail(ink.length, `${page}: can't find the ink. Has ink-arrive.ts moved?`);
    const i = weight(ink);
    row(page, "quiet", "the ink", ink.length, i, `${kb(LIMITS.ink)} gzip`);
    fail(
      i.gzip <= LIMITS.ink,
      `${page}: the ink is ${kb(i.gzip)}, over ${kb(LIMITS.ink)}. Every visit fetches it, so keep the pen's half in ink-pen.ts.`,
    );
    const whole = rows.filter(
      (r) => r.page === page && /^(?:all of it|the cast|the ink)$/.test(r.what),
    );
    const untouched = sum(
      whole.map(({ raw, gzip, brotli, wire }) => ({ raw, gzip, brotli, wire })),
    );
    row(
      page,
      "quiet",
      "a whole visit, untouched",
      whole.reduce((n, r) => n + r.count, 0),
      untouched,
      LIMITS.untouched,
    );
    fail(
      untouched.wire <= LIMITS.untouched,
      `${page}: ${kb(untouched.wire)} arrives with nobody touching it, over ${kb(LIMITS.untouched)}.`,
    );
    const glass = late("window");
    const moon = files.filter((f) => /^moon\./.test(basename(f)));
    fail(
      glass.length && moon.length,
      `${page}: can't find the footer's window or its moon.`,
    );
    const g = weight([...glass, ...moon]);
    row(
      page,
      "tall",
      "the window",
      glass.length + moon.length,
      g,
      LIMITS.window,
    );
    fail(
      g.wire <= LIMITS.window,
      `${page}: the footer's window is ${kb(g.wire)}, over ${kb(LIMITS.window)}. A screen tall enough to show it pays that on arrival.`,
    );
  }

  /* words */
  for (const [role, chars] of Object.entries(setBy(html))) {
    const late = faces.find((f) => f.file === `${role}-rest`);
    const early = faces.find((f) => f.file === role);
    const set = late
      ? [...chars].filter((c) => late.has(c) && !early?.has(c))
      : [];
    if (set.length)
      notes.push(
        `${page} sets ${set.map((c) => String.fromCodePoint(c)).join(" ")} in ${role}, from its second file: one extra request (${kb(statSync(`src/fonts/cut/${role}-rest.woff2`).size)}). Fine once; if it is here to stay, add it to scripts/fonts.py.`,
      );
  }
  const worn = tags(/\sclass="([^"]+)"/g).flatMap((c) => c.split(/\s+/));
  unwearable(page, worn);
}

/* The same mistake from a script, where only the reader would notice. */
for (const f of readdirSync("src/scripts", { recursive: true }))
  if (f.endsWith(".ts"))
    unwearable(
      f,
      [
        ...readFileSync(join("src/scripts", f), "utf8").matchAll(
          /className\s*\+?=\s*["'`]([^"'`]*)|classList\.add\(["'`]([^"'`]*)/g,
        ),
      ].flatMap((m) => (m[1] ?? m[2]).split(/\s+/)),
    );

fail(rows.length, `no pages in ${DIST}/. Build first.`);

/* ---- acts nobody called ---- */

/* An act registered from a page and then lost in a merge is silent: its row
   just stops doing anything. So every module that has a `register` must be
   named in the cast. */
const ACTS = "src/scripts/demos";
const cast = readFileSync("src/scripts/cast.ts", "utf8");
for (const f of readdirSync(ACTS).filter((f) => f.endsWith(".ts")))
  fail(
    !/^export (?:async )?(?:function|const) register\b/m.test(
      readFileSync(join(ACTS, f), "utf8"),
    ) || cast.includes(`"@/scripts/demos/${basename(f, ".ts")}"`),
    `${f}: has a register() that src/scripts/cast.ts never calls, so its act never plays. Import it there and add it to the list.`,
  );

/* ---- everything else ---- */

const lazy = files
  .filter((f) => f.endsWith(".js") && !loaded.has(f))
  .map((f) => ({ f, gzip: gzipSync(read(f), { level: 9 }).length }))
  .sort((a, b) => b.gzip - a.gzip);
for (const { f, gzip } of lazy)
  fail(
    gzip <= LIMITS.chunk,
    `${basename(f)}: ${kb(gzip)} in one lazy chunk, over ${kb(LIMITS.chunk)}.`,
  );

const media = {
  ".mp4": LIMITS.video,
  ".jpg": LIMITS.image,
  ".png": LIMITS.image,
  ".avif": LIMITS.image,
  ".webp": LIMITS.image,
};
for (const f of files) {
  const { size } = statSync(join(DIST, f));
  const limit = /^og[-.]/.test(f) ? LIMITS.card : media[extname(f)];
  if (limit) fail(size <= limit, `${f}: ${kb(size)}, over ${kb(limit)}.`);
  if (extname(f) === ".json") {
    const wire = brotli(read(f), 3);
    fail(
      wire <= LIMITS.data,
      `${f}: ${kb(wire)} on the wire, over ${kb(LIMITS.data)}.`,
    );
  }
}

/* ---- the table ---- */

function kb(n) {
  return `${(n / 1000).toFixed(1)} KB`;
}
const cells = rows.map((r, i) => {
  const same = (k) => rows[i - 1]?.page === r.page && rows[i - 1]?.[k] === r[k];
  return [
    same("page") ? "" : r.page,
    same("page") && same("moment") ? "" : r.moment,
    r.what,
    String(r.count),
    ...[r.raw, r.gzip, r.brotli, r.wire].map(kb),
    typeof r.limit === "number" ? kb(r.limit) : r.limit,
  ];
});
const head = [
  "page",
  "when",
  "what",
  "files",
  "raw",
  "gzip",
  "brotli",
  "wire",
  "limit",
];
const wide = head.map((h, i) =>
  Math.max(h.length, ...cells.map((c) => c[i].length)),
);
const line = (c) =>
  c
    .map((v, i) => (i > 2 ? v.padStart(wide[i]) : v.padEnd(wide[i])))
    .join("  ")
    .trimEnd();
console.log(`\n${line(head)}\n${wide.map((n) => "-".repeat(n)).join("  ")}`);
for (const [i, c] of cells.entries())
  console.log((i && c[0] ? "\n" : "") + line(c));

const top = lazy
  .slice(0, 8)
  .map(
    ({ f, gzip }) =>
      `${basename(f).replace(/\.[\w-]{8}\.js$/, "")} ${kb(gzip)}`,
  );
console.log(
  `\nlazy: ${lazy.length} chunks, ${kb(lazy.reduce((n, l) => n + l.gzip, 0))} gzip. biggest: ${top.join(", ")}`,
);
for (const n of notes) console.log(`note: ${n}`);

if (problems.length) {
  console.error(
    `\nover budget:\n${problems.map((p) => `  - ${p}`).join("\n")}\n`,
  );
  process.exit(1);
}
console.log("within budget\n");
