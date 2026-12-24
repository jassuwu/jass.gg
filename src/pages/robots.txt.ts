import type { APIRoute } from "astro";

/** Generated so the sitemap's address follows `site:` in astro.config.mjs. */
export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\n\nSitemap: ${new URL("/sitemap.xml", site).href}\n`,
  );
