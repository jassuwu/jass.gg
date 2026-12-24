/**
 * The page, for everything that reads it without looking at it.
 *
 * Four files say the same things in four formats: `/llms.txt`, `/index.md`,
 * `/curl.txt` and `/humans.txt`. They all come through here, and here reads the
 * content collection the page renders and the words in `src/intro.ts`, so none
 * of them can describe a site that doesn't exist. No words live in this file.
 */
import { getCollection } from "astro:content";

import { SOCIALS, URLS } from "@/constants";
import { CLOSER, CLOSER_ASIDE, INTRO } from "@/intro";
import { LAST_TOUCHED, formatStamp } from "@/last-touched";
import wordmark from "@/wordmark.json";

export async function getSections() {
  const projects = (await getCollection("projects")).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
  const entries = (kind: "thing" | "toy") =>
    projects
      .filter((p) => p.data.kind === kind)
      .map(({ data }) => ({
        name: data.name,
        description: data.description,
        github: data.github,
        /** Where the name goes on the page: the built thing, or its repo. */
        url: data.link ?? data.github,
      }));
  return [
    { id: "things", entries: entries("thing") },
    { id: "toys", entries: entries("toy") },
  ];
}

/**
 * The six links. A machine gets the résumé as data: `resume.json` and the PDF
 * fall out of the same `resume/resume.yaml`, and parsing a PDF when that is
 * sitting beside it is the thing these files exist to avoid.
 */
export const links = (site: URL, reader: "human" | "machine") =>
  SOCIALS.map(({ label, href }) => ({
    label,
    href: new URL(
      href === URLS.RESUME && reader === "machine" ? "/resume.json" : href,
      site,
    ).href,
  }));

const STAMP = `last touched ${formatStamp(LAST_TOUCHED.date)}`;

/** The page in Markdown, top to bottom, in the page's order. */
export async function markdown(site: URL): Promise<string> {
  const sections = await getSections();
  return `${[
    "# jass",
    INTRO,
    `${CLOSER} ${CLOSER_ASIDE}`,
    links(site, "machine")
      .map((l) => `[${l.label}](${l.href})`)
      .join(" · "),
    ...sections.map(
      (s) =>
        `## ${s.id}\n\n${s.entries
          .map((e) => `- [${e.name}](${e.url}): ${e.description}`)
          .join("\n")}`,
    ),
    STAMP,
  ].join("\n\n")}\n`;
}

/* ---- the terminal ---- */

const WIDTH = 80;
const MARGIN = "   ";
/* The page caps its prose short of the full column too, for the same reason. */
const MEASURE = 68;

function wrap(text: string): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines[lines.length - 1] ?? "";
    if (line && line.length + 1 + word.length > MEASURE) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines;
}

/**
 * The page at 80 columns. Every link is a whole URL on the page's own terms, so
 * whatever the terminal does with URLs (click, copy, nothing) works.
 *
 * Colour is the reader's own palette wherever it can be. Plain text is their
 * foreground, muted is `dim`, and only the wordmark names colours, because it
 * brings its own dark edge to be read against (see tools/identity.py).
 */
export async function terminal(site: URL, colour: boolean): Promise<string> {
  const sgr = (code: string) => (text: string) =>
    colour ? `\x1b[${code}m${text}\x1b[0m` : text;
  const bold = sgr("1");
  const dim = sgr("2");
  const sections = await getSections();
  const links_ = links(site, "human");
  const wide = Math.max(...links_.map((l) => l.label.length));

  const blocks = [
    colour ? wordmark.colour : wordmark.plain,
    wrap(INTRO),
    [`${CLOSER} ${dim(CLOSER_ASIDE)}`],
    links_.map(
      (l) => `${l.label.padEnd(wide)}  ${dim(l.href.replace(/^mailto:/, ""))}`,
    ),
    ...sections.flatMap((s) => [
      [dim(s.id)],
      ...s.entries.map((e) => [
        `${bold(e.name)}  ${dim(e.url)}`,
        e.description,
      ]),
    ]),
    [dim(STAMP)],
  ];

  const text = blocks
    .map((lines) => lines.map((l) => (l ? MARGIN + l : l)).join("\n"))
    .join("\n\n");
  /* A line that wraps in an 80-column window is broken, and only this build
     would ever know. */
  for (const line of text.replace(/\x1b\[[\d;]*m/g, "").split("\n"))
    if ([...line].length > WIDTH)
      throw new Error(`the terminal page is wider than ${WIDTH}: ${line}`);
  return `\n${text}\n\n`;
}
