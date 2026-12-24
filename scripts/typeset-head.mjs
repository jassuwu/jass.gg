// @ts-check
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** Longer than this and a tag is ground, not plane. */
const WINGSPAN = 100;

/**
 * VIEW SOURCE. The first screenful of the HTML is the first thing another
 * developer checks, and it was a wall.
 *
 * Hardly anything in a <head> cares what order it comes in, and what does is on
 * our side: `<meta charset>` has to be near the top, and it is the shortest tag
 * there is. So the tags are put in order of length, one to a line, and centred, and
 * what comes out is a paper plane pointing up with the charset for a nose. It
 * is the same plane the page prints as (src/styles/print/sheet.css). The note
 * that lives in SOURCE_NOTE used to open <body>, under the whole stylesheet,
 * where nobody met it. It is the right length to be the second row.
 *
 * Not one tag, attribute or word is added or changed. It costs the line breaks
 * and the spaces, about 60 bytes on the wire.
 *
 * It runs last, after the lock, because the lock is the longest line. It can:
 * only whitespace and order change, and only above the stylesheet, where there
 * is no script to hash. Anything in there it doesn't recognise, and it leaves
 * the page exactly as it was.
 *
 * @returns {import("astro").AstroIntegration}
 */
export function typesetHead() {
  return {
    name: "typeset-head",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = await readdir(root, { recursive: true });
        for (const file of files.filter((f) => f.endsWith(".html"))) {
          const html = await readFile(root + file, "utf8");
          const set = typeset(html);
          if (set === html) logger.warn(`${file}: left the head as it was`);
          await writeFile(root + file, set);
        }
      },
    },
  };
}

/** @param {string} html */
export function typeset(html) {
  const [open] = html.match(/^<!doctype html>\s*<html[^>]*>\s*<head>/i) ?? [];
  const style = html.indexOf("<style");
  if (!open || style < 0) return html;

  /** @type {string[]} */
  const tags = [];
  const rest = html
    .slice(open.length, style)
    .replace(/<title>[^<]*<\/title>|<(?:meta|link)\b[^>]*>/g, (tag) => {
      tags.push(tag);
      return "";
    });
  if (rest.trim()) return html;

  let page = html.slice(style);
  page = page.replace(/(<body[^>]*>)\s*(<!--[\s\S]*?-->)/, (_, body, note) => {
    tags.push(note);
    return body;
  });

  /* The sort is stable, so equals stay in the order they were written. */
  tags.sort((a, b) => a.length - b.length);
  const ground = tags.filter((t) => t.length > WINGSPAN);
  const plane = tags.filter((t) => t.length <= WINGSPAN);
  /* Open Graph reads `og:image:width` as being about the last `og:image` it
     saw, so those come after it. They are short, so they are the tail. */
  const detail = (/** @type {string} */ t) => /"og:image:/.test(t);
  const rows = [
    open.slice(0, 15),
    open.slice(15).trim(),
    ...plane.filter((t) => !detail(t)),
    ...plane.filter(detail).reverse(),
    ...ground,
  ];
  const row = (/** @type {string} */ r) =>
    " ".repeat(Math.max(0, Math.round((WINGSPAN - r.length) / 2))) + r;
  return `${rows.map(row).join("\n")}\n${page}`;
}
