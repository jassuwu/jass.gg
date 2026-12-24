import type { APIRoute } from "astro";

import { URLS } from "@/constants";

/**
 * RFC 9116. `Expires` is required and should be under a year away, and the
 * point of it is that an abandoned file says so. Each deploy buys another ten
 * months, so it goes stale exactly when the site does.
 */
export const GET: APIRoute = ({ site }) => {
  const expires = new Date();
  expires.setUTCMonth(expires.getUTCMonth() + 10, 1);
  expires.setUTCHours(0, 0, 0, 0);
  return new Response(
    [
      `Contact: ${URLS.EMAIL}`,
      `Expires: ${expires.toISOString()}`,
      "Preferred-Languages: en",
      `Canonical: ${new URL("/.well-known/security.txt", site).href}`,
      "",
    ].join("\n"),
  );
};
