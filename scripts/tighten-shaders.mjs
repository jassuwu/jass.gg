// @ts-check
import { parseSync } from "vite";

/* GLSL, and WGSL for the water. */
const SHADER =
  /\b(?:[iu]?vec[234][fiuh]?|mat[234](?:x[234][fh]?)?|sampler2D|gl_\w+)\b/;

/**
 * A shader is a string, so no minifier touches it, and every one on this site
 * was going out with its notes and its indentation. Notes and spaces only: a
 * line stays a line, because `#define` needs it to be, and nothing round an
 * operator moves, because `a - -b` is not `a--b`.
 *
 * It works on the pieces of a template between its `${}`s, never on the code
 * inside them. A note that starts in one piece and ends in the next is left
 * where it is.
 *
 * @param {string} text
 */
export function tighten(text) {
  const bare = text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*(?=\n)/g, "");
  if (/\/\*|\*\/|\/\//.test(bare)) return text;
  return bare
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n\s*/g, "\n")
    .replace(/\n (?=\S)/g, "\n");
}

/** @returns {import("vite").Plugin} */
export function tightenShaders() {
  return {
    name: "tighten-shaders",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      if (!/\.[cm]?[jt]s(?:\?|$)/.test(id) || !SHADER.test(code)) return;
      const { program } = parseSync(id.replace(/\?.*/, ""), code, {
        lang: "js",
      });
      /** @type {[number, number, string][]} */
      const cuts = [];
      /** @param {any} node */
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === "TemplateLiteral" && node.quasis) {
          const raw = code.slice(node.start, node.end);
          if (SHADER.test(raw) && raw.includes("\n") && !raw.includes("</"))
            for (const { start, end, value } of node.quasis) {
              const at = code.indexOf(value.raw, start);
              if (at < 0 || at + value.raw.length > end + 2) continue;
              const next = tighten(value.raw);
              if (next !== value.raw)
                cuts.push([at, at + value.raw.length, next]);
            }
        }
        for (const key in node)
          if (key !== "parent" && typeof node[key] === "object")
            walk(node[key]);
      };
      walk(program);
      if (!cuts.length) return;
      cuts.sort((a, b) => b[0] - a[0]);
      let out = code;
      for (const [from, to, next] of cuts)
        out = out.slice(0, from) + next + out.slice(to);
      return { code: out, map: null };
    },
  };
}
