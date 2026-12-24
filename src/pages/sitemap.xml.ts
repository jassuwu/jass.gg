import type { APIRoute } from "astro";

import { LAST_TOUCHED } from "@/last-touched";

/**
 * One page, one date. `lastmod` is the footer's stamp, the last commit that
 * touched what ships. Google only uses the field while it keeps being true, so
 * it must never be the build time. No `priority` or `changefreq`: Google
 * ignores both.
 */
export const GET: APIRoute = ({ site }) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${new URL("/", site).href}</loc>
    <lastmod>${LAST_TOUCHED.date.toISOString()}</lastmod>
  </url>
</urlset>
`,
  );
