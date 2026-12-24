// @ts-check
import { readFileSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { minifySync } from "vite";

const LAST_SCRIPT =
  /<script type="module" src=(?![\s\S]*<script type="module" src=)/;

/**
 * Three things Astro leaves on the table in the HTML it writes, picked up after
 * the build. All are about round trips, and none changes what a page does.
 *
 * COMMENTS. `is:inline` scripts ship exactly as written, and the one that signs
 * the wordmark has to be inline because it runs before the first paint. Its
 * comments are for whoever edits it, so they stay in the source and come out
 * here: half a kilobyte of the first round trip. It uses the minifier Vite
 * already runs on every other script, and leaves alone anything with a `src`,
 * anything that isn't JavaScript, and anything it can't parse.
 *
 * WATERFALLS. A page script that imports a shared chunk can't say so until it
 * has arrived itself, which is one round trip per level. The HTML can say so
 * straight away, so every chunk the page's own scripts statically import gets
 * a `modulepreload`. Lazy chunks don't: those are nobody's business yet. Low
 * priority, because the fonts asking for the line at the same moment are for
 * something the reader is already looking at. They go right before the last
 * script rather than in the head: the head is for what has to be there first,
 * and nothing here runs until the page is parsed anyway.
 *
 * SCOPE NAMES. `data-astro-cid-qisgtjgl` is how Astro ties a component's styles
 * to its markup, and the wordmark alone says it seventeen times. The styles are
 * in the page with the markup, so `data-0s` does it.
 *
 * @returns {import("astro").AstroIntegration}
 */
export function tightenHtml() {
  return {
    name: "tighten-html",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = await readdir(root, { recursive: true });
        for (const file of files.filter((f) => f.endsWith(".html"))) {
          const html = await readFile(root + file, "utf8");
          const small = html.replace(
            /<!--[\s\S]*?-->|<script((?: type="module")?)>([\s\S]*?)<\/script>/g,
            (whole, type, source) => {
              if (whole.startsWith("<!--")) return whole;
              const { code, errors } = minifySync("inline.js", source, {
                module: Boolean(type),
              });
              if (errors.length || code.includes("</script")) {
                logger.warn(`${file}: left an inline script as it was`);
                return whole;
              }
              return `<script${type}>${code.trim()}</script>`;
            },
          );
          const links = sharedChunks(root, small)
            .map(
              (src) =>
                `<link rel="modulepreload" href="${src}" fetchpriority="low">`,
            )
            .join("");
          await writeFile(
            root + file,
            shortScopes(small.replace(LAST_SCRIPT, `${links}$&`)),
          );
        }
      },
    },
  };
}

/**
 * Only when the page's CSS is all inline, because a linked stylesheet would go
 * on using the long names. The one for paper never names a scope.
 *
 * @param {string} html
 */
export function shortScopes(html) {
  if (/<link[^>]+rel="stylesheet"(?![^>]+media="print")/.test(html))
    return html;
  const names = new Map();
  return html.replace(/data-astro-cid-[a-z0-9]{8}/g, (long) => {
    if (!names.has(long)) names.set(long, `data-${names.size.toString(36)}s`);
    return names.get(long);
  });
}

/**
 * Everything the page's module scripts import statically, at any depth, minus
 * the scripts that already have a tag of their own.
 *
 * @param {string} root
 * @param {string} html
 */
export function sharedChunks(root, html) {
  const own = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(
    (m) => m[1],
  );
  const seen = new Set(own);
  for (const src of seen) {
    const code = readFileSync(root + src.slice(1), "utf8");
    for (const [, path] of code.matchAll(
      /(?:^|[;}\s])(?:import|export)(?:[^"'`();]*?from)?\s*["'`](\.[^"'`]+)["'`]/g,
    ))
      seen.add(new URL(path, `http://x${src}`).pathname);
  }
  return [...seen].slice(own.length);
}
