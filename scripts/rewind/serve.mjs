/**
 * THE STUDIO. Step two: every old homepage as one self-contained file, and a
 * table to lay them out on.
 *
 *   REWIND_HIDE='name|name' node scripts/rewind/serve.mjs <workdir> [--port 4444]
 *
 * `/v/<sha>` is that version with its styles, typefaces and pictures folded in
 * and its scripts left out, so nothing it used to talk to hears from it again.
 * `/sheet` lays versions side by side at full size, which is how they get
 * photographed: one screenshot of one big tab is half a dozen pages. Its query:
 *
 *   w, h        the size each page believes the window is
 *   cols        how many across
 *   only        which ones, by name; `chosen` for the ones in chosen.json
 *   from, n     and which of those
 *   zoom        smaller on the table; the page still thinks it is full size
 *
 * WHAT IS TAKEN OUT happens here, before a camera sees it. Where jass has
 * worked came off the site on purpose, so on the versions that said it the
 * letters are swapped for others and then blurred past reading. The shape of
 * the page is still true. The words are gone from the pixels, not hidden.
 *
 * WHAT IS PUT BACK is the day. An old footer printed the date it was built and
 * ran a clock, so a page built again tonight claims to be from tonight. Each
 * one gets the moment of its own commit instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";

const [workdir, ...rest] = process.argv.slice(2);
const flag = (name, or) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? or : rest[i + 1];
};
const PORT = Number(flag("port", 4444));
const CHOSEN = JSON.parse(
  readFileSync(new URL("chosen.json", import.meta.url), "utf8"),
);
const TYPES = {
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
};

/* Whose names to take out. They are not written down here, because that would
   say them again: pass them in, and nothing is served without them. */
const HIDE = process.env.REWIND_HIDE;
if (!HIDE) {
  console.error("REWIND_HIDE is empty. Set it to the names to hide: 'one|two'");
  process.exit(1);
}

/* Runs inside each old page. */
function pose(at, hide) {
  const then = new Date(at);
  const zone = "Asia/Kolkata";
  const day = (d) =>
    d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: zone,
    });
  const texts = (root) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const out = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n);
    return out;
  };
  for (const n of texts(document.body))
    n.data = n.data.replace(day(new Date()), day(then));
  const t = (hour12) =>
    then.toLocaleTimeString("en-IN", {
      timeZone: zone,
      hour: hour12 ? "numeric" : "2-digit",
      minute: "2-digit",
      hour12,
    });
  for (const n of texts(document.body)) {
    n.data = n.data
      .replace(/\d+:\d\d\s[ap]m\s\/\s\d+:\d\d/i, `${t(true)} / ${t(false)}`)
      .replace(/^(\s*)\d+:\d\d\s[ap]m/i, `$1${t(true)}`);
  }

  /* The same nonsense every time, so a line that did not change between two
     versions is still the same line in the photographs. */
  let dice = 11;
  const swap = (n) =>
    (n.data = n.data.replace(/[a-z0-9]/gi, (c) => {
      const from = "nomesuvarcxz";
      dice = (dice * 16807) % 2147483647;
      const to = from[dice % from.length];
      return c === c.toUpperCase() ? to.toUpperCase() : to;
    }));
  for (const h of document.querySelectorAll("h1, h2, h3")) {
    if (!/^\s*work( experiences?)?\s*$/i.test(h.textContent)) continue;
    const box = h.closest("section") ?? h.parentElement;
    for (const n of texts(box)) if (!h.contains(n)) swap(n);
    for (const el of box.children)
      if (!el.contains(h)) el.style.filter = "blur(5px)";
  }
  /* The same facts said in passing: one tagline named his employer, and one
     project named his college. */
  for (const n of texts(document.body)) {
    if (
      !new RegExp(`${hide}|\\bpsgtech\\.edu`, "i").test(
        n.parentElement.closest("p, h1, h2, h3, li")?.textContent ?? "",
      )
    )
      continue;
    if (/psgtech/.test(n.data)) {
      const at = n.data.indexOf("psgtech.edu");
      const word = n.splitText(at);
      word.splitText("psgtech.edu".length);
      swap(word);
      const span = document.createElement("span");
      span.style.filter = "blur(4px)";
      word.replaceWith(span);
      span.append(word);
    } else if (!/psgtech/.test(n.parentElement.textContent)) {
      const line = n.parentElement.closest("p, h1, h2, h3, li");
      if (/college/.test(line.textContent)) continue;
      swap(n);
      line.style.filter = "blur(4px)";
    }
  }
}

/* Two typefaces came from Google then. Fetched once, here, and folded in. */
const lent = new Map();
async function lend(url) {
  if (!lent.has(url)) {
    const res = await fetch(url, {
      /* The answer depends on who asks; this is who gets woff2. */
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      },
    });
    lent.set(url, Buffer.from(await res.arrayBuffer()));
  }
  return lent.get(url);
}
async function borrow(text) {
  const [all, url] =
    text.match(
      /@import\s*(?:url\()?"(https:\/\/fonts\.googleapis[^"]+)"\)?;/,
    ) ?? [];
  if (!all) return text;
  let sheet = String(await lend(url));
  /* Latin only: the last face of each run. */
  sheet = [...sheet.matchAll(/\/\* latin \*\/\s*(@font-face\s*{[^}]*})/g)]
    .map((m) => m[1])
    .join("\n");
  for (const [, font] of sheet.matchAll(/url\((https:[^)]+)\)/g))
    sheet = sheet.replaceAll(
      font,
      `data:font/woff2;base64,${(await lend(font)).toString("base64")}`,
    );
  return text.replace(all, "").replace("<style>", `<style>${sheet}`);
}

const versions = () =>
  JSON.parse(readFileSync(join(workdir, "builds.json"), "utf8")).filter((v) =>
    existsSync(join(workdir, "dist", v.sha, "index.html")),
  );

function fold(v) {
  const root = join(workdir, "dist", v.sha);
  const data = (path) => {
    const file = join(root, decodeURIComponent(path.replace(/[?#].*/, "")));
    const type = TYPES[extname(file)];
    if (!type || !file.startsWith(root) || !existsSync(file)) return path;
    return `data:${type};base64,${readFileSync(file).toString("base64")}`;
  };
  const css = (text) =>
    text.replace(
      /url\((["']?)(\/[^"')]+)\1\)/g,
      (_, _q, path) => `url("${data(path)}")`,
    );
  return readFileSync(join(root, "index.html"), "utf8")
    .replace(/<script\b[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]+rel="stylesheet"[^>]*>/g, (tag) => {
      const href = tag.match(/href="([^"]+)"/)[1];
      return `<style>${css(readFileSync(join(root, href), "utf8"))}</style>`;
    })
    .replace(/<link[^>]+rel="(?:preload|icon|modulepreload)"[^>]*>/g, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, css)
    .replace(/\ssrc="(\/[^"]+)"/g, (_, path) => ` src="${data(path)}"`)
    .replace(
      /<\/head>/i,
      `<style>
        *, ::before, ::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important }
        html { scrollbar-width: none }
      </style></head>`,
    )
    .replace(
      /<\/body>/i,
      `<script>(${pose})("${v.at}", ${JSON.stringify(HIDE)})</script></body>`,
    );
}

function sheet(q) {
  const w = Number(q.get("w") ?? 1280);
  const h = Number(q.get("h") ?? 900);
  const cols = Number(q.get("cols") ?? 3);
  const zoom = Number(q.get("zoom") ?? 1);
  const only = (q.get("only") === "chosen" ? CHOSEN : q.get("only"))
    ?.toString()
    .split(",");
  const from = Number(q.get("from") ?? 0);
  const some = versions()
    .filter((v) => !only || only.includes(v.sha))
    .slice(from, from + Number(q.get("n") ?? 200));
  return `<!doctype html><title>sheet</title>
<style>html{color-scheme:light dark}body{margin:0}</style><div></div><script>
/* A closed door, so a screenshot tool does not also read a dozen pages out. */
document.querySelector("div").attachShadow({mode:"closed"}).innerHTML=\`<style>div{display:grid;grid-template-columns:repeat(${cols},${w * zoom}px);grid-auto-rows:${h * zoom}px}iframe{border:0;width:${w}px;height:${h}px;display:block;transform:scale(${zoom});transform-origin:0 0}</style><div>${some.map((v) => `<iframe src="/v/${v.sha}"></iframe>`).join("")}</div>\`</script>`;
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const v = versions().find((x) => url.pathname === `/v/${x.sha}`);
  const body = v
    ? await borrow(fold(v))
    : url.pathname === "/sheet"
      ? sheet(url.searchParams)
      : undefined;
  res.writeHead(body ? 200 : 404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}).listen(PORT, () => console.log(`studio on ${PORT}`));
