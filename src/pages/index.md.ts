import type { APIRoute } from "astro";

import { markdown } from "@/site-text";

/** The homepage in Markdown. `/` serves it to anyone who asks for
 * `text/markdown` first, which is what coding agents do (see vercel.json). */
export const GET: APIRoute = async ({ site }) =>
  new Response(await markdown(site!));
