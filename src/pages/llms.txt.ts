import type { APIRoute } from "astro";

import { CLOSER, CLOSER_ASIDE, INTRO, TAGLINE } from "@/intro";
import { getSections, links } from "@/site-text";

/**
 * `/llms.txt`: the site, in the format an agent reads (llmstxt.org, v2.1). An
 * H1, a summary in a blockquote, prose, then lists of links.
 *
 * The intro says he shepherds agents and is scared of them. A site that then
 * hands a clean machine-readable copy of itself to agents is that sentence
 * landing a second time, and no human ever has to see it happen.
 *
 * It is the whole site in one fetch, so an agent never has to come back for the
 * page. Every sentence is jass's, in the page's order. An entry's name links to
 * the built thing, which is the page's rule (ticket 06). Where that isn't the
 * repo, the repo follows as `source`: the page leaves that step to the site it
 * links to, but an agent asked "how does it work" wants the code.
 *
 * No writing section, matching the page. It comes back with a post.
 */
/* AGENT DRAFT — jass rewrites. The one word in these files that isn't his. */
const SOURCE = "source";

export const GET: APIRoute = async ({ site }) => {
  const sections = await getSections();
  const body = [
    "# jass.gg",
    `> ${TAGLINE}`,
    INTRO,
    `${CLOSER} ${CLOSER_ASIDE}`,
    ...sections.map(
      (s) =>
        `## ${s.id}\n\n${s.entries
          .map(
            (e) =>
              `- [${e.name}](${e.url}): ${e.description}` +
              (e.url === e.github ? "" : ` ([${SOURCE}](${e.github}))`),
          )
          .join("\n")}`,
    ),
    `## elsewhere\n\n${links(site!, "machine")
      .map((l) => `- [${l.label}](${l.href})`)
      .join("\n")}`,
  ].join("\n\n");

  return new Response(`${body}\n`);
};
