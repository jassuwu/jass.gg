// @ts-check
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * The half of the Content-Security-Policy that has to be computed.
 *
 * vercel.json sends the policy that says what a page may reach. It can't name
 * the inline scripts, because it is written by hand before the build and a hash
 * is only true of one exact script, so on its own it would have to allow all of
 * them. A browser given two policies obeys both. So the header keeps the outer
 * fence, and each page carries this one line, hashed from its own finished HTML:
 * scripts come from this origin, or they are one of these.
 *
 * WHAT vercel.json ALLOWS, AND WHY, since JSON can't say:
 *
 *   default-src 'none'          anything not named below is refused: frames,
 *                               plugins, a manifest, whatever comes next
 *   script-src 'unsafe-inline'  only so the hashes here get to decide. No eval
 *                               and no other origin either way
 *   style-src 'unsafe-inline'   the stylesheet is in the page, and acts write
 *                               their own <style> and style="" as they play.
 *                               A style can't run code
 *   img-src data: blob:         the onandemo cat's sprites are data: URLs, and
 *                               an act may draw to a canvas and show the result
 *   img-src *.jass.gg           what lets Chrome prefetch a project somebody is
 *                               pressing, since a prefetch needs one directive
 *                               to allow it
 *   connect-src quilt.jass.gg   the quilt row's live graph. It's asked for here,
 *                               at /quilt/, and comes from there
 *   media-src blob:             a clip an act puts together itself
 *   font-src data:              the body typeface is inlined in the stylesheet
 *   worker-src 'self'           mojify decodes its film off the main thread
 *   frame-ancestors *.jass.gg   his own pages may frame this one, nobody else
 *
 * resume.pdf is left out of it: a policy on a PDF is a policy on the browser's
 * PDF viewer. Permissions-Policy is beside it. The camera and the motion
 * sensors are allowed to this origin because mojify and the 404's water ask for
 * them, and the browser still asks the reader. The microphone is not.
 *
 * It must run after everything else that touches the HTML. One changed byte and
 * the script it belongs to doesn't run, which is the idea.
 *
 * @returns {import("astro").AstroIntegration}
 */
export function lockScripts() {
  return {
    name: "lock-scripts",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const root = fileURLToPath(dir);
        const files = await readdir(root, { recursive: true });
        for (const file of files.filter((f) => f.endsWith(".html"))) {
          const html = await readFile(root + file, "utf8");
          const after = /<meta name="viewport"[^>]*>/;
          if (!after.test(html))
            throw new Error(
              `${file}: no viewport meta to put the policy after`,
            );
          await writeFile(
            root + file,
            html.replace(
              after,
              (found) =>
                `${found}<meta http-equiv="content-security-policy" content="${policy(html)}">`,
            ),
          );
        }
      },
    },
  };
}

/** @param {string} html */
export const policy = (html) =>
  ["script-src 'self'", ...hashes(html).map((h) => `'${h}'`)].join(" ");

/**
 * Every inline script a browser would execute. JSON-LD isn't one: it is data,
 * and no policy applies to it. Nor is the word `<script>` inside a comment, and
 * this site has a comment written to be read by people who'd find that funny,
 * so comments are matched first and dropped.
 *
 * @param {string} html
 */
export function hashes(html) {
  const found = [
    ...html.matchAll(
      /<!--[\s\S]*?-->|<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g,
    ),
  ]
    .filter(([whole]) => !whole.startsWith("<!--"))
    .filter(([, attrs]) => !/type="application\/(?:ld\+)?json"/.test(attrs))
    .map(
      ([, , code]) =>
        `sha256-${createHash("sha256").update(code).digest("base64")}`,
    );
  return [...new Set(found)];
}
