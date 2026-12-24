import type { APIRoute } from "astro";

import { terminal } from "@/site-text";

/** The other end of `/llms.txt`: the same page a terminal gets, minus the
 * colour codes, for whoever types /humans.txt to see if anyone's home. */
export const GET: APIRoute = async ({ site }) =>
  new Response(await terminal(site!, false));
