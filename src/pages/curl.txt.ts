import type { APIRoute } from "astro";

import { terminal } from "@/site-text";

/** `curl -L jass.gg`. `/` serves this to a terminal (see vercel.json). */
export const GET: APIRoute = async ({ site }) =>
  new Response(await terminal(site!, true));
