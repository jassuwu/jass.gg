// @ts-check
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { defineConfig } from "astro/config";

import tailwindcss from "@tailwindcss/vite";

import { lockScripts } from "./scripts/lock-scripts.mjs";
import { tightenHtml } from "./scripts/tighten-html.mjs";
import { tightenShaders } from "./scripts/tighten-shaders.mjs";
import { typesetHead } from "./scripts/typeset-head.mjs";

const FILM = "public/demos/mojify.film";
/** The film's address changes when the film does, so nobody is left with an old
 * one for as long as the cache allows. `false` means there is no film. */
const film =
  existsSync(FILM) &&
  `/demos/mojify.film?v=${createHash("sha256").update(readFileSync(FILM)).digest("hex").slice(0, 8)}`;

// https://astro.build/config
export default defineConfig({
  // www, because that is where the site actually answers: Vercel's primary
  // domain is www and the apex 307s to it on every path. A canonical must be
  // the URL the page finally lives at, or every crawler reads a tag that
  // redirects away from itself (and resume.json already said www). If the
  // Vercel primary ever flips to the apex, flip this line with it — the two
  // must always agree, and this comment is the tripwire.
  site: "https://www.jass.gg",

  // Every page carries its own stylesheet. A linked one costs a round trip
  // before anything can be painted, and it saves nothing on the way back: the
  // HTML revalidates either way, and a 304 brings the CSS with it. The whole of
  // it, the body typeface included, fits beside the markup in the first 14 KB a
  // server may send before it has to wait. checks/budget.mjs holds that line.
  build: { inlineStylesheets: "always" },

  // In this order: the lock is a hash of what the first one leaves behind, and
  // the last one only moves tags about in the head, lock included.
  integrations: [tightenHtml(), lockScripts(), typesetHead()],

  vite: {
    plugins: [tailwindcss(), tightenShaders()],
    // vercel.json forwards /quilt/<names>.svg to the deployed quilt service in
    // production; dev and preview need the same door or the quilt act would
    // only ever see its cached card here.
    server: {
      proxy: {
        "^/quilt/[^/]+\\.svg": {
          target: "https://quilt.jass.gg",
          changeOrigin: true,
          rewrite: (path) => path.replace("/quilt/", "/u/"),
        },
      },
    },
    // Whether the mojify row has its film is a fact about this checkout, and
    // a static site should know its own files at build time: the demo module
    // reads this constant and, without the asset, registers nothing — no
    // request at rest, no 404 in anyone's console. Only jass can produce
    // the file (.scratch/mojify-asset-handoff.md); a rebuild is the honest
    // re-probe, and so is restarting dev after dropping it in.
    define: {
      "import.meta.env.MOJIFY_FILM": JSON.stringify(film),
    },
    // onandemo loads lazily, on first dwell. Left alone, Vite's dev optimizer
    // discovers it the first time someone dwells and reloads the whole page
    // mid-act. Pre-bundling it costs nothing in prod (Rollup ignores this) and
    // keeps dev honest.
    optimizeDeps: {
      include: ["onandemo"],
    },
  },
});
