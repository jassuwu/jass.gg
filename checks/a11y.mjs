/**
 * The accessibility facts a script can hold on to, checked over `dist/`.
 *
 *   bun checks/a11y.mjs [dir] [--table]
 *
 * It reads the built html and css with nothing but Node's own modules, so it
 * costs no dependency and about ten milliseconds. It catches the regressions
 * that slip in quietly: a second h1, a link with no name, a token nudged under
 * its contrast. It cannot hear a screen reader, and passing it is not the same
 * as being usable. What JavaScript builds at runtime is out of its sight; the
 * rules for that are at the top of `src/scripts/friend.ts`.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIST = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "dist";
const problems = [];

/* ---- html: a parser for our own output, not for the web ---- */

const VOID = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" "),
);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decode = (s) =>
  s
    .replace(/&#(x?)([\da-f]+);/gi, (_, x, n) =>
      String.fromCodePoint(parseInt(n, x ? 16 : 10)),
    )
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all);

function parse(html) {
  const root = { tag: "#root", attrs: {}, kids: [], up: null };
  let at = root;
  const token =
    /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style)\b([^>]*)>[\s\S]*?<\/\1>|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+/gi;
  for (const m of html.matchAll(token)) {
    const [text, , , close, open, attrs, self] = m;
    if (close) {
      let n = at;
      while (n.up && n.tag !== close.toLowerCase()) n = n.up;
      if (n.up) at = n.up;
    } else if (open) {
      const node = { tag: open.toLowerCase(), attrs: {}, kids: [], up: at };
      const pair = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      for (const [, k, a, b, c] of attrs.matchAll(pair))
        node.attrs[k.toLowerCase()] = decode(a ?? b ?? c ?? "");
      at.kids.push(node);
      if (!VOID.has(node.tag) && !self) at = node;
    } else if (!text.startsWith("<")) {
      at.kids.push(decode(text));
    }
  }
  return root;
}

const walk = function* (node) {
  for (const kid of node.kids) {
    if (typeof kid === "string") continue;
    yield kid;
    yield* walk(kid);
  }
};
/** The nearest of the node and its parents that passes. */
const up = (node, test) => {
  for (let n = node; n; n = n.up) if (test(n)) return n;
};
const within = (node, test) => !!up(node, test);
const hidden = (n) =>
  n.attrs["aria-hidden"] === "true" ||
  "hidden" in n.attrs ||
  "inert" in n.attrs;

const FIELD = /^(input|select|textarea)$/;

/** The accessible name, as far as this site's markup needs it. */
function name(node, byId) {
  const { attrs } = node;
  if (attrs["aria-labelledby"])
    return attrs["aria-labelledby"]
      .split(/\s+/)
      .map((id) => (byId.get(id) ? text(byId.get(id), byId) : ""))
      .join(" ")
      .trim();
  if (attrs["aria-label"]?.trim()) return attrs["aria-label"].trim();
  if (node.tag === "img" || attrs.type === "image")
    return attrs.alt?.trim() ?? "";
  if (/^(submit|reset|button)$/.test(attrs.type ?? "") && node.tag === "input")
    return (attrs.value ?? attrs.type).trim();
  if (FIELD.test(node.tag)) {
    const label =
      byId.labels.get(attrs.id) ?? up(node, (n) => n.tag === "label");
    return (label ? text(label, byId) : "") || attrs.title?.trim() || "";
  }
  return text(node, byId) || attrs.title?.trim() || "";
}
function text(node, byId) {
  return node.kids
    .map((k) => {
      if (typeof k === "string") return k;
      /* a field inside its own label is not part of what the label says */
      return hidden(k) || FIELD.test(k.tag) ? "" : name(k, byId);
    })
    .join("")
    .replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, " ")
    .trim();
}

const FOCUSABLE = (n) =>
  !("disabled" in n.attrs) &&
  n.attrs.type !== "hidden" &&
  (n.attrs.tabindex !== undefined
    ? Number(n.attrs.tabindex) >= 0
    : ("href" in n.attrs && n.tag === "a") ||
      ("controls" in n.attrs && /^(video|audio)$/.test(n.tag)) ||
      /^(button|input|select|textarea|summary|iframe)$/.test(n.tag));
const CONTROL_ROLE =
  /^(button|link|checkbox|switch|tab|menuitem|slider|textbox|application)$/;

function page(file) {
  const fail = (what) => problems.push(`${file}: ${what}`);
  const all = [...walk(parse(readFileSync(join(DIST, file), "utf8")))];
  const tags = (t) => all.filter((n) => n.tag === t);
  const show = (n) =>
    `<${n.tag}${n.attrs.href ? ` href="${n.attrs.href}"` : ""}${n.attrs.class ? ` class="${n.attrs.class.slice(0, 40)}"` : ""}>`;

  const byId = new Map();
  byId.labels = new Map(
    tags("label").map((n) => [n.attrs.for ?? Symbol("around its field"), n]),
  );
  for (const n of all) {
    const { id } = n.attrs;
    if (id === undefined) continue;
    if (byId.has(id)) fail(`id "${id}" is used twice`);
    byId.set(id, n);
  }

  if (!tags("html")[0]?.attrs.lang?.trim()) fail("<html> has no lang");
  /* the svg <title> is a different element with the same name */
  const title = tags("title").find((n) => n.up?.tag === "head");
  if (!title || !text(title, byId)) fail("no <title>");
  if (tags("main").length !== 1) fail(`${tags("main").length} <main>, want 1`);
  const zoom = tags("meta").find((n) => n.attrs.name === "viewport");
  if (
    /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*[0-4]\b/.test(
      zoom?.attrs.content ?? "",
    )
  )
    fail("the viewport stops people zooming");

  const heads = all.filter((n) => /^h[1-6]$/.test(n.tag) && !within(n, hidden));
  const h1 = heads.filter((n) => n.tag === "h1").length;
  if (h1 !== 1) fail(`${h1} <h1>, want exactly 1`);
  let level = 0;
  for (const h of heads) {
    const next = Number(h.tag[1]);
    if (next > level + 1)
      fail(`<${h.tag}> follows <h${level}>, a level is skipped`);
    if (!name(h, byId)) fail(`an empty <${h.tag}>`);
    level = next;
  }

  for (const n of all) {
    const { attrs } = n;
    const buried = within(n, hidden);
    const asleep = within(n, (a) => "inert" in a.attrs || "hidden" in a.attrs);
    if (Number(attrs.tabindex) > 0) fail(`${show(n)} has a positive tabindex`);
    if (n.tag === "img" && attrs.alt === undefined)
      fail(`${show(n)} has no alt`);
    if (n.tag === "svg" && !buried && !name(n, byId))
      fail("an <svg> that is neither named nor aria-hidden");
    /* An image is named by its author, never by what is inside it. */
    if (
      attrs.role === "img" &&
      n.tag !== "svg" /* its <title> counts, and the rule above has it */ &&
      !buried &&
      !(attrs["aria-label"] ?? attrs["aria-labelledby"] ?? attrs.alt)?.trim()
    )
      fail(`${show(n)} is an image with no name`);
    if (FOCUSABLE(n) && buried && !asleep)
      fail(
        `${show(n)} takes focus inside something hidden from screen readers`,
      );
    if ((FOCUSABLE(n) || CONTROL_ROLE.test(attrs.role ?? "")) && !buried) {
      const says = name(n, byId);
      /* a player names its own buttons */
      if (!says && !/^(video|audio)$/.test(n.tag))
        fail(`${show(n)} has no name`);
      const around = up(n.up, (a) => FOCUSABLE(a) && a.tag !== "summary");
      if (around) fail(`${show(n)} is a control inside ${show(around)}`);
      if (/\.pdf$/.test(attrs.href ?? "") && !/pdf/i.test(says))
        fail(`${show(n)} opens a pdf and does not say so`);
    }
    const hash = /^#(?!:~:)([^:]+)/.exec(attrs.href ?? "")?.[1];
    if (n.tag === "a" && hash && !/^top$/i.test(hash)) {
      let id = hash;
      try {
        id = decodeURIComponent(hash);
      } catch {
        /* not encoded, then */
      }
      if (!byId.has(id) && !byId.has(hash))
        fail(`${show(n)} points at nothing`);
    }
    for (const ref of ["aria-labelledby", "aria-describedby", "aria-controls"])
      for (const id of (attrs[ref] ?? "").split(/\s+/).filter(Boolean))
        if (!byId.has(id))
          fail(`${show(n)} ${ref} names "${id}", which is not there`);
  }
}

/* ---- css: the token pairs, in both schemes, at rest and with more contrast ---- */

/** oklch → WCAG relative luminance. Out-of-gamut channels clip, as they do on
 * an sRGB screen. */
function luminance([L, C, h]) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (v) => Math.min(1, Math.max(0, v));
  return (
    0.2126 * clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    0.7152 * clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    0.0722 * clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  );
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** `--color-x` → [light, dark], from whatever block of css it is given. */
function tokens(css) {
  const found = {};
  const oklch = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/g;
  for (const [, key, value] of css.matchAll(/--color-([\w-]+):\s*([^;}]+)/g)) {
    const c = [...value.matchAll(oklch)].map(([, l, pct, chroma, hue]) => [
      pct ? l / 100 : Number(l),
      Number(chroma),
      Number(hue),
    ]);
    if (c.length) found[key] = [c[0], c[1] ?? c[0]];
  }
  return found;
}

/** Every at-rule that starts with `head`, and the css without them. A utility
 * like `contrast-more:underline` makes a block of its own, so one is not all. */
function blocks(css, head) {
  let found = "";
  for (let from; (from = css.search(head)) >= 0;) {
    let depth = 0;
    let end = css.indexOf("{", from);
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}" && --depth === 0) break;
    }
    found += css.slice(from, end + 1);
    css = css.slice(0, from) + css.slice(end + 1);
  }
  return [found, css];
}

/* foreground, background, what it needs. Text is 4.5, a mark is 3. */
const PAIRS = [
  ["foreground", "background", 4.5],
  ["muted-foreground", "background", 4.5],
  ["accent", "background", 4.5],
  ["accent-quiet", "background", 4.5],
  ["on-accent", "accent-mark", 4.5],
];

function contrast(css) {
  const MORE = /@media\s*\(prefers-contrast:\s*more\)/;
  const [asked, others] = blocks(css, MORE);
  const rest = tokens(others);
  const more = { ...rest, ...tokens(asked) };
  if (!Object.keys(tokens(asked)).length)
    problems.push("css: nothing answers prefers-contrast: more");
  const rings = [
    ...css.matchAll(/a:focus-visible[^{]*\{[^}]*?outline:\s*([^;}]+)/g),
  ];
  if (!rings.length) problems.push("css: links have no focus ring");
  if (rings.some(([, how]) => /^(none|0)/.test(how)))
    problems.push("css: something takes the links' focus ring away");

  const table = [];
  for (const [fg, bg, aa] of PAIRS) {
    const row = [`${fg} on ${bg}`.padEnd(32)];
    for (const [set, need, label] of [
      [rest, aa, "at rest"],
      [more, 7, "more contrast"],
    ])
      for (const [i, scheme] of ["light", "dark"].entries()) {
        if (!set[fg] || !set[bg]) {
          problems.push(`css: --color-${set[fg] ? bg : fg} is gone`);
          continue;
        }
        const r = ratio(set[fg][i], set[bg][i]);
        row.push(r.toFixed(2).padStart(6));
        if (r < need)
          problems.push(
            `css: ${fg} on ${bg}, ${scheme}, ${label}: ${r.toFixed(2)}, needs ${need}`,
          );
      }
    table.push(row.join(" "));
  }
  return table;
}

const files = readdirSync(DIST, { recursive: true }).map(String);
const pages = files.filter((f) => f.endsWith(".html"));
if (!pages.length) problems.push(`no html in ${DIST}/. build first`);
for (const f of pages) page(f);
const css = files
  .filter((f) => f === "index.html")
  .map((f) => readFileSync(join(DIST, f), "utf8"))
  .join("\n");
const table = contrast(css);

if (process.argv.includes("--table"))
  console.log(
    `${"contrast".padEnd(32)}  light   dark  +light  +dark\n${table.join("\n")}\n`,
  );
if (problems.length) {
  console.error(`a11y: ${problems.length} to fix\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(
  `a11y: ${pages.length} pages, ${PAIRS.length * 4} contrast pairs, clean`,
);
